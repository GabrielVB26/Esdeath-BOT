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
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-threads', '1',
      '-filter_threads', '1', '-filter_complex_threads', '1', ...args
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
    }, 10000);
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
  // Conversión directa: calcula un perfil inicial según el presupuesto real
  // y evita el muestreo y las seis codificaciones de prueba del método anterior.
  const limiteBytes = Math.max(32 * 1024, maxBytes - 16 * 1024);
  const presupuestoRelativo = (limiteBytes / (1024 * 1024)) * (30 / Math.max(1, duracion));
  const factorPresupuesto = Math.max(0.55, Math.min(1, presupuestoRelativo));
  const perfilInicial = {
    fps: Math.max(8, Math.min(15, Math.round(15 * Math.sqrt(factorPresupuesto)))),
    // 512 px aprovecha la resolución habitual de stickers animados de WhatsApp.
    resolucion: 512,
    calidad: Math.max(76, Math.min(90, Math.round(78 + 12 * Math.sqrt(factorPresupuesto))))
  };

  const codificar = async (perfil, destino = output) => {
    try { fs.rmSync(destino, { force: true }); } catch {}
    await ejecutar([
      '-i', input, '-t', String(duracion), '-an',
      '-vf', `fps=${perfil.fps},scale=${perfil.resolucion}:${perfil.resolucion}:flags=bicubic,unsharp=5:5:0.35:3:3:0.0,format=yuv420p`,
      '-loop', '0', '-c:v', 'libwebp', '-lossless', '0',
      '-q:v', String(perfil.calidad), '-compression_level', '2',
      '-threads', '1', destino
    ], 90000);
    return fs.statSync(destino).size;
  };

  // Primera pasada con calidad alta y el presupuesto completo disponible.
  let perfilFinal = perfilInicial;
  let bytesFinales = await codificar(perfilInicial);
  let intentos = 1;

  // Solo si se excede el límite se hace una corrección calculada a partir
  // del exceso real. No se vuelve a codificar para "rellenar" el tamaño.
  if (bytesFinales > limiteBytes) {
    const relacion = limiteBytes / bytesFinales;
    const reduccion = Math.log2(1 / Math.max(0.01, relacion));
    const perfilRespaldo = {
      fps: Math.max(5, Math.min(perfilInicial.fps - 1,
        Math.floor(perfilInicial.fps * Math.sqrt(relacion) * 0.95))),
      resolucion: relacion < 0.45 ? 320 : relacion < 0.75 ? 384 : 512,
      calidad: Math.max(38, Math.min(perfilInicial.calidad - 6,
        Math.round(perfilInicial.calidad - reduccion * 18 - (1 - relacion) * 14)))
    };
    const respaldo = `${output}.retry.webp`;
    try {
      const bytesRespaldo = await codificar(perfilRespaldo, respaldo);
      intentos++;
      if (bytesRespaldo <= limiteBytes) {
        fs.renameSync(respaldo, output);
        perfilFinal = perfilRespaldo;
        bytesFinales = bytesRespaldo;
      }
    } finally {
      try { fs.rmSync(respaldo, { force: true }); } catch {}
    }
  }

  if (bytesFinales < 1024) throw new Error('No se pudo generar un WebP válido para el sticker.');
  if (bytesFinales > limiteBytes) throw new Error('No se pudo reducir el sticker al límite compatible de WhatsApp.');
  return { bytes: bytesFinales, perfil: perfilFinal, intentos, analisisCorrecto: false };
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
