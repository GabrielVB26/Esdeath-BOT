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

async function obtenerDuracionVideo(input, fallback = 0) {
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

function obtenerFPSVideo(input, fallback = 15) {
  return new Promise(resolve => {
    const child = registrarProceso(spawn('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate,r_frame_rate', '-of', 'json', input], { stdio: ['ignore', 'pipe', 'ignore'] }));
    let salida = '', spawnError = false, timedOut = false, killTimer;
    const timer = setTimeout(() => {
      timedOut = true; try { child.kill('SIGTERM'); } catch {}
      killTimer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL'); } catch {} } }, 800);
      killTimer.unref?.();
    }, 4000);
    child.stdout.on('data', chunk => { if (salida.length < 4096) salida += chunk.toString(); });
    child.on('error', () => { spawnError = true; });
    child.on('close', code => {
      clearTimeout(timer); if (killTimer) clearTimeout(killTimer);
      let fps = fallback;
      try {
        const stream = JSON.parse(salida)?.streams?.[0] || {};
        for (const rate of [stream.avg_frame_rate, stream.r_frame_rate]) {
          const [num, den] = String(rate || '').split('/').map(Number);
          const candidate = num / den;
          if (Number.isFinite(candidate) && candidate > 0) { fps = candidate; break; }
        }
      } catch {}
      resolve(!timedOut && !spawnError && code === 0 ? Math.max(1, Math.min(60, Math.round(fps))) : fallback);
    });
  });
}

async function crearWebPAdaptativo(input, output, duracion, ejecutar, maxBytes = 1024 * 1024, modoSonido = false, opciones = {}) {
  // El presupuesto ya descuenta el audio en .s2. Se reserva un margen pequeño
  // para EXIF y el hash de sonido que se agregan después de la conversión.
  const margenBytes = Math.max(16 * 1024, Math.min(32 * 1024, Math.floor(maxBytes * 0.04)));
  const objetivoBytes = Math.floor((maxBytes - margenBytes) * 0.97);
  if (objetivoBytes < 1024) {
    throw new Error('No hay espacio suficiente para generar el WebP dentro del límite disponible.');
  }

  const segundos = Math.max(1, Math.min(32, Number(duracion) || 30));
  let pesoOriginal = Number(opciones?.pesoOriginal);
  if (!Number.isFinite(pesoOriginal) || pesoOriginal <= 0) {
    try { pesoOriginal = fs.statSync(input).size; } catch { pesoOriginal = 0; }
  }
  const videoPesado = pesoOriginal > 1024 * 1024;
  const fpsOriginal = await obtenerFPSVideo(input, 15);

  // Livianos: una conversión estándar primero. Pesados: iniciar con un perfil
  // moderado para evitar gastar tiempo en una salida que casi seguro excederá
  // el presupuesto. En ambos casos, la adaptación se basa en el tamaño real.
  let perfil = {
    fps: Math.min(fpsOriginal, videoPesado ? 20 : 30),
    resolucion: videoPesado ? 448 : 512,
    calidad: videoPesado ? 78 : 82
  };

  const maxIntentos = 3;
  const timeoutMs = Math.min(14000, Math.max(8000, 5000 + Math.round(segundos * 300)));
  const perfilesVistos = new Set();
  let ultimoError = '';
  let ultimoBytes = 0;

  for (let intento = 0; intento < maxIntentos; intento++) {
    const firma = `${perfil.fps}/${perfil.resolucion}/${perfil.calidad}`;
    if (perfilesVistos.has(firma)) break;
    perfilesVistos.add(firma);
    const temporal = `${output}.${intento}.tmp.webp`;
    let generado = false;

    try {
      fs.rmSync(temporal, { force: true });
      await ejecutar([
        '-i', input, '-t', String(segundos), '-an',
        '-vf', `setpts=PTS-STARTPTS,fps=${perfil.fps},scale=${perfil.resolucion}:${perfil.resolucion}:flags=bicubic,format=yuv420p`,
        '-loop', '0', '-c:v', 'libwebp', '-lossless', '0',
        '-q:v', String(perfil.calidad), '-compression_level', '2',
        '-threads', '2', temporal
      ], timeoutMs);

      ultimoBytes = fs.statSync(temporal).size;
      generado = ultimoBytes >= 1024;
      if (!generado) throw new Error(`WebP inválido o demasiado pequeño: ${ultimoBytes} bytes`);

      if (ultimoBytes <= objetivoBytes) {
        fs.renameSync(temporal, output);
        return {
          bytes: ultimoBytes,
          perfil: { ...perfil },
          intentos: perfilesVistos.size,
          analisisCorrecto: true,
          objetivoBytes
        };
      }

      // Ajuste proporcional real: la raíz cúbica distribuye la reducción entre
      // FPS y resolución. Evita los pequeños cambios que provocaban seis
      // conversiones consecutivas sin acercarse al límite.
      const relacion = objetivoBytes / ultimoBytes;
      const factor = Math.max(0.52, Math.min(0.88, Math.cbrt(relacion) * 0.90));
      const siguiente = { ...perfil };
      const fpsMinimo = 12;
      if (siguiente.fps > fpsMinimo) {
        siguiente.fps = Math.max(fpsMinimo, Math.floor(siguiente.fps * factor));
      }
      if (siguiente.resolucion > 256) {
        siguiente.resolucion = Math.max(
          256,
          Math.floor((siguiente.resolucion * factor) / 16) * 16
        );
      }
      if (siguiente.fps === perfil.fps &&
          siguiente.resolucion === perfil.resolucion) {
        siguiente.calidad = Math.max(58, siguiente.calidad - 10);
        if (siguiente.fps > 10) siguiente.fps = Math.max(10, siguiente.fps - 2);
      }
      if (siguiente.fps === perfil.fps &&
          siguiente.resolucion === perfil.resolucion &&
          siguiente.calidad === perfil.calidad) break;
      perfil = siguiente;
    } catch (error) {
      ultimoError = error?.message || String(error);
      // Un timeout indica que el perfil actual es demasiado costoso. El
      // siguiente intento reduce carga de forma clara, no en pasos de 64px.
      if (!generado) {
        const siguiente = { ...perfil };
        siguiente.fps = Math.max(10, Math.floor(siguiente.fps * 0.78));
        siguiente.resolucion = Math.max(
          256,
          Math.floor((siguiente.resolucion * 0.78) / 16) * 16
        );
        siguiente.calidad = Math.max(60, siguiente.calidad - 6);
        if (siguiente.fps === perfil.fps &&
            siguiente.resolucion === perfil.resolucion &&
            siguiente.calidad === perfil.calidad) break;
        perfil = siguiente;
      }
    } finally {
      try { fs.rmSync(temporal, { force: true }); } catch {}
    }
  }

  throw new Error(
    `No se pudo ajustar el sticker al límite tras ${perfilesVistos.size} conversiones; último tamaño válido: ${ultimoBytes} bytes; último error: ${ultimoError || 'el resultado superó el presupuesto disponible'}.`
  );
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

    const duracion = await obtenerDuracionVideo(input, 0);
    // Margen técnico para diferencias de metadatos; se conserva toda la duración real aceptada.
    if (!Number.isFinite(duracion) || duracion <= 0 || duracion > 32) {
      throw new Error('El vídeo debe durar 30 segundos o menos.');
    }
    const resultado = await crearWebPAdaptativo(input, output, duracion, ejecutarFFmpeg);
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
