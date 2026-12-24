'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pipeline } = require('stream/promises');
const { spawn } = require('child_process');
const { registrarProceso } = require('./process-registry.cjs');
const webpMux = require('node-webpmux');
let baileysPromise;
const cargarBaileys = () => baileysPromise ||= import('@whiskeysockets/baileys');

const DURACION_MAXIMA = 30;
const cola = require('./processing-queue.cjs');

function ejecutarFFmpeg(args, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const child = registrarProceso(spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-threads', '2',
      '-filter_threads', '2', '-filter_complex_threads', '2', ...args
    ], { stdio: ['ignore', 'ignore', 'pipe'] }));
    let stderr = '', spawnError = null, timedOut = false, killTimer;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch {}
      killTimer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL'); } catch {} } }, 1200);
      killTimer.unref?.();
    }, timeoutMs);
    child.stderr.on('data', chunk => { if (stderr.length < 10000) stderr += chunk.toString().slice(0, 10000 - stderr.length); });
    child.once('error', error => { spawnError = error; });
    child.once('close', code => {
      clearTimeout(timer); if (killTimer) clearTimeout(killTimer);
      if (timedOut) return reject(new Error('La conversión tardó demasiado y fue cancelada después de cerrar FFmpeg.'));
      if (spawnError) return reject(new Error(`No se pudo iniciar FFmpeg: ${spawnError.message}`));
      if (code === 0) return resolve();
      reject(new Error(`FFmpeg no pudo procesar el vídeo: ${stderr.trim().slice(-400) || `código ${code}`}`));
    });
  });
}

async function obtenerDuracionVideo(input, fallback = DURACION_MAXIMA) {
  return new Promise(resolve => {
    const child = registrarProceso(spawn('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1', input
    ], { stdio: ['ignore', 'pipe', 'ignore'] }));
    let salida = '', timedOut = false, spawnError = false, killTimer;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch {}
      killTimer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL'); } catch {} } }, 800);
      killTimer.unref?.();
    }, 4000);
    child.stdout.on('data', chunk => { if (salida.length < 100) salida += chunk.toString(); });
    child.on('error', () => { spawnError = true; });
    child.on('close', code => {
      clearTimeout(timer); if (killTimer) clearTimeout(killTimer);
      const valor = Number.parseFloat(salida.trim());
      resolve(!timedOut && !spawnError && code === 0 && Number.isFinite(valor) && valor > 0 ? valor : fallback);
    });
  });
}

async function crearWebPAdaptativo(input, output, duracion, ejecutar, maxBytes = 1024 * 1024) {
  // Codifica primero con calidad alta. Si excede el presupuesto, calcula un
  // perfil inferior usando el tamaño real; evita análisis y codificaciones de muestra.
  const limiteBytes = Math.max(24 * 1024, maxBytes - 24 * 1024);
  const perfiles = [
    { fps: 15, resolucion: 512, calidad: 76 },
    { fps: 15, resolucion: 512, calidad: 60 },
    { fps: 12, resolucion: 512, calidad: 52 },
    { fps: 12, resolucion: 448, calidad: 45 },
    { fps: 10, resolucion: 384, calidad: 40 },
    { fps: 8, resolucion: 320, calidad: 32 },
    { fps: 6, resolucion: 256, calidad: 24 },
    { fps: 4, resolucion: 160, calidad: 12 },
    { fps: 2, resolucion: 96, calidad: 5 },
    { fps: 1, resolucion: 64, calidad: 1 }
  ];
  const pesoVisual = p => p.fps * Math.pow(p.resolucion / 512, 1.5) * Math.pow(p.calidad / 76, 0.65);
  let perfil = perfiles[0], bytes = 0, intentos = 0, ultimoError = '';
  const probados = new Set();

  while (perfil && intentos < perfiles.length) {
    const clave = `${perfil.fps}-${perfil.resolucion}-${perfil.calidad}`;
    if (probados.has(clave)) break;
    probados.add(clave);
    const temporal = `${output}.${intentos}.tmp.webp`;
    intentos++;
    try {
      fs.rmSync(temporal, { force: true });
      await ejecutar([
        '-i', input, '-t', String(duracion), '-an',
        '-vf', `fps=${perfil.fps},scale=${perfil.resolucion}:${perfil.resolucion}:flags=fast_bilinear,format=yuv420p`,
        '-loop', '0', '-c:v', 'libwebp', '-lossless', '0',
        '-q:v', String(perfil.calidad), '-compression_level', '2',
        '-threads', '2', temporal
      ], 90000);
      bytes = fs.statSync(temporal).size;
      if (bytes >= 1024 && bytes <= limiteBytes) {
        fs.renameSync(temporal, output);
        return { bytes, perfil, intentos, analisisCorrecto: false };
      }
      ultimoError = `el WebP generado ocupó ${bytes} bytes`;
      const pesoObjetivo = pesoVisual(perfil) * Math.min(0.92, (limiteBytes / Math.max(bytes, 1)) * 0.90);
      const indice = perfiles.findIndex(p => p === perfil);
      perfil = perfiles.slice(indice + 1).find(p => pesoVisual(p) <= pesoObjetivo) ||
        perfiles.slice(indice + 1)[0] || null;
    } catch (error) {
      ultimoError = error?.message || String(error);
      const indice = perfiles.findIndex(p => p === perfil);
      perfil = perfiles.slice(indice + 1)[0] || null;
    } finally {
      try { fs.rmSync(temporal, { force: true }); } catch {}
    }
  }
  throw new Error(`No se pudo ajustar el sticker al presupuesto disponible tras ${intentos} intento(s); último tamaño: ${bytes} bytes; último error: ${ultimoError || 'sin resultado'}.`);
}
async function aplicarMetadatos(stickerPath, options = {}) {
  if (!options.packname && !options.author) return;
  const salida = `${stickerPath}.exif.webp`;
  const imagen = new webpMux.Image();
  const json = {
    'sticker-pack-id': 'Esdeath-BOT',
    'sticker-pack-name': options.packname || '',
    'sticker-pack-publisher': options.author || '',
    emojis: Array.isArray(options.categories) ? options.categories : ['']
  };
  const header = Buffer.from([0x49,0x49,0x2A,0x00,0x08,0x00,0x00,0x00,0x01,0x00,0x41,0x57,0x07,0x00,0x00,0x00,0x00,0x00,0x16,0x00,0x00,0x00]);
  const data = Buffer.from(JSON.stringify(json), 'utf8');
  const exif = Buffer.concat([header, data]);
  exif.writeUIntLE(data.length, 14, 4);
  await imagen.load(stickerPath);
  imagen.exif = exif;
  await imagen.save(salida);
  fs.renameSync(salida, stickerPath);
}


async function crearSticker(sock, chatJid, videoMessage, options = {}) {
  const { downloadContentFromMessage } = await cargarBaileys();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esdeath-s-video-'));
  const input = path.join(dir, 'entrada.mp4');
  const output = path.join(dir, 'sticker.webp');
  try {
    if (videoMessage?.__localPath) {
      await fs.promises.copyFile(videoMessage.__localPath, input, fs.constants.COPYFILE_EXCL);
    } else {
      const stream = await downloadContentFromMessage(videoMessage, 'video');
      await pipeline(stream, fs.createWriteStream(input, { flags: 'wx' }));
    }
    const inputStat = fs.statSync(input);
    if (!inputStat.size) throw new Error('No se pudo descargar el vídeo.');

    const duracion = await obtenerDuracionVideo(input, DURACION_MAXIMA);
    // Margen técnico de 31 s para diferencias de metadatos; se procesa como máximo 30 s.
    if (!Number.isFinite(duracion) || duracion <= 0 || duracion > 31) {
      throw new Error('El vídeo debe durar 30 segundos o menos.');
    }
    const resultado = await crearWebPAdaptativo(input, output, Math.min(duracion, 30), ejecutarFFmpeg);
    await aplicarMetadatos(output, options);
    const generado = fs.statSync(output);
    if (generado.size > 1024 * 1024) throw new Error('El sticker supera el límite final de 1 MB después de añadir los metadatos.');
    const sticker = fs.readFileSync(output);
    const { quoted, ...stickerOptions } = options;
    try {
      await sock.sendMessage(chatJid, { sticker, ...stickerOptions }, { quoted });
    } finally {
      sticker.fill(0);
    }
    console.log(`[S] Sticker listo: ${generado.size} bytes; ${resultado.perfil.resolucion}px; ${resultado.perfil.fps} FPS; calidad ${resultado.perfil.calidad}; ${resultado.intentos} conversión(es) completa(s).`);
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

const serializar = cola.serializarPayload;
async function prepararVideo(videoMessage, inputPath) {
  const { downloadContentFromMessage } = await cargarBaileys();
  if (videoMessage?.__localPath) await fs.promises.copyFile(videoMessage.__localPath, inputPath, fs.constants.COPYFILE_EXCL);
  else {
    const stream = await downloadContentFromMessage(videoMessage, 'video');
    await pipeline(stream, fs.createWriteStream(inputPath, { flags: 'wx' }));
  }
  const stat = await fs.promises.stat(inputPath);
  if (!stat.size) throw new Error('El vídeo está vacío.');
  return { __localPath: inputPath };
}
cola.registrarRecuperador('sticker-video', async (payload, contexto) => {
  if (!contexto?.sock) throw new Error('WhatsApp aún no está conectado para recuperar el sticker.');
  const persisted = payload.videoMessage?.__localPath ? payload.videoMessage : await prepararVideo(payload.videoMessage, payload.inputPath);
  return crearSticker(contexto.sock, payload.chatJid, persisted, payload.options || {});
});
async function encolarStickerVideo(sock, chatJid, videoMessage, options = {}) {
  const id = require('crypto').randomUUID();
  const cleanupDir = cola.obtenerDirectorioTrabajo(id);
  const inputPath = path.join(cleanupDir, 'video.mp4');
  const payload = serializar({ chatJid, videoMessage, inputPath, options });
  return cola.encolarTrabajoPersistente('sticker-video', payload, async () => {
    const persisted = await prepararVideo(videoMessage, inputPath);
    return crearSticker(sock, chatJid, persisted, options);
  }, { id, cleanupDir });
}

module.exports = { encolarStickerVideo };
