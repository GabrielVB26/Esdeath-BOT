'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const zlib = require('zlib');
const { runFFmpeg } = require('../settings/ffmpeg-runner.js');
const cola = require('./processing-queue.cjs');
const { downloadSoundSticker } = require('./wa-sound-sticker-wire.cjs');

const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 50 * 1024 * 1024;
const MAX_VIDEO_SECONDS = 10 * 60;
const FFPROBE_TIMEOUT_MS = 15000;
const MAX_ANIMATION_FRAMES = 1200;
const MAX_ANIMATION_PIXELS = 1024 * 1024;
const MAX_TEMP_FRAME_BYTES = 250 * 1024 * 1024;

function recorrerMensajes(root, maxDepth = 9) {
  const encontrados = [];
  const vistos = new Set();
  const visitar = (value, depth) => {
    if (!value || typeof value !== 'object' || Buffer.isBuffer(value) || ArrayBuffer.isView(value) || depth > maxDepth || vistos.has(value)) return;
    vistos.add(value);
    encontrados.push(value);
    for (const [key, child] of Object.entries(value)) {
      if (key === 'contextInfo' || key === 'quotedMessage' && depth > 0) continue;
      if (child && typeof child === 'object') visitar(child, depth + 1);
    }
  };
  visitar(root, 0);
  return encontrados;
}

function buscarMedia(root, keys) {
  for (const item of recorrerMensajes(root)) {
    for (const key of keys) {
      if (item[key] && typeof item[key] === 'object') return item[key];
    }
  }
  return null;
}

function buscarAudioDeSticker(root) {
  // El envelope puede llegar ya normalizado o conservarse como
  // audioStickerMessage.message. En ambos casos el AudioMessage pertenece
  // directamente al StickerMessage.
  const sticker = root?.stickerMessage || buscarMedia(root, ['stickerMessage']);
  if (sticker?.audioMessage && typeof sticker.audioMessage === 'object') return sticker.audioMessage;

  const wrapperSticker = root?.audioStickerMessage?.message?.stickerMessage
    || root?.message?.audioStickerMessage?.message?.stickerMessage;
  if (wrapperSticker?.audioMessage && typeof wrapperSticker.audioMessage === 'object') return wrapperSticker.audioMessage;

  // Algunas versiones agregan alias adicionales; recorrerlos sin depender
  // del nombre del wrapper, pero nunca tomar un audio independiente del sticker.
  for (const item of recorrerMensajes(root)) {
    if (item?.stickerMessage?.audioMessage && typeof item.stickerMessage.audioMessage === 'object') {
      return item.stickerMessage.audioMessage;
    }
    if (item?.audioStickerMessage?.message?.stickerMessage?.audioMessage) {
      return item.audioStickerMessage.message.stickerMessage.audioMessage;
    }
  }
  return null;
}

function analizarWebPAnimado(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 30 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') {
    throw new Error('El archivo del sticker no es un WebP válido.');
  }
  const riffSize = buffer.readUInt32LE(4);
  if (riffSize + 8 > buffer.length) throw new Error('El WebP del sticker está incompleto.');
  let offset = 12;
  let frames = 0;
  let durationMs = 0;
  let tieneAnim = false;
  const end = Math.min(buffer.length, riffSize + 8);
  while (offset + 8 <= end) {
    const tag = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > end) throw new Error('El WebP del sticker contiene un bloque incompleto.');
    if (tag === 'ANIM') tieneAnim = true;
    if (tag === 'ANMF') {
      if (size < 16) throw new Error('El WebP contiene un fotograma animado inválido.');
      frames++;
      durationMs += buffer.readUIntLE(dataStart + 12, 3);
    }
    offset = dataEnd + (size & 1);
  }
  if (!tieneAnim || frames < 1) throw new Error('El sticker no contiene una animación WebP válida.');
  return { frames, durationMs, durationSeconds: durationMs > 0 ? durationMs / 1000 : 0 };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const name = Buffer.from(type, 'ascii');
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  name.copy(out, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function codificarPngRgba(width, height, rgba) {
  const stride = width * 4;
  const scanlines = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    scanlines[row] = 0;
    rgba.copy(scanlines, row + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(scanlines, { level: 3 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function componerFrame(canvas, source, canvasWidth, canvasHeight, frame) {
  const width = Number(frame.width);
  const height = Number(frame.height);
  // WebP almacena los offsets ANMF en unidades de dos píxeles.
  const x = (Number(frame.x) || 0) * 2;
  const y = (Number(frame.y) || 0) * 2;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      x < 0 || y < 0 || x + width > canvasWidth || y + height > canvasHeight ||
      source.length !== width * height * 4) {
    throw new Error('El sticker contiene un fotograma con dimensiones inválidas.');
  }
  for (let sy = 0; sy < height; sy++) {
    for (let sx = 0; sx < width; sx++) {
      const si = (sy * width + sx) * 4;
      const di = ((y + sy) * canvasWidth + (x + sx)) * 4;
      const sa = source[si + 3];
      if (frame.blend === false || sa === 255) {
        source.copy(canvas, di, si, si + 4);
      } else if (sa > 0) {
        const da = canvas[di + 3];
        const outA = sa + Math.round(da * (255 - sa) / 255);
        if (outA > 0) {
          for (let c = 0; c < 3; c++) {
            canvas[di + c] = Math.round((source[si + c] * sa + canvas[di + c] * da * (255 - sa) / 255) / outA);
          }
          canvas[di + 3] = outA;
        }
      }
    }
  }
}

function limpiarRectangulo(canvas, canvasWidth, frame, bgColor) {
  // WebP almacena los offsets ANMF en unidades de dos píxeles.
  const x = (Number(frame.x) || 0) * 2;
  const y = (Number(frame.y) || 0) * 2;
  const width = Number(frame.width);
  const height = Number(frame.height);
  for (let py = y; py < y + height; py++) {
    for (let px = x; px < x + width; px++) {
      const offset = (py * canvasWidth + px) * 4;
      canvas[offset] = bgColor[0];
      canvas[offset + 1] = bgColor[1];
      canvas[offset + 2] = bgColor[2];
      canvas[offset + 3] = bgColor[3];
    }
  }
}

async function extraerFramesWebP(input, dir) {
  let WebP;
  try { WebP = require('node-webpmux'); }
  catch { throw new Error('La dependencia node-webpmux no está disponible para procesar stickers animados.'); }
  const image = new WebP.Image();
  await image.load(input);
  if (!image.hasAnim || !Array.isArray(image.frames) || !image.frames.length) {
    throw new Error('El sticker no contiene fotogramas animados decodificables.');
  }
  if (image.frames.length > MAX_ANIMATION_FRAMES) throw new Error('El sticker contiene demasiados fotogramas para procesarlo de forma segura.');
  const width = Number(image.width);
  const height = Number(image.height);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > MAX_ANIMATION_PIXELS) {
    throw new Error('Las dimensiones del sticker superan el límite de procesamiento.');
  }
  await WebP.Image.initLib();
  const bg = Array.isArray(image.anim?.bgColor) ? image.anim.bgColor : [0, 0, 0, 0];
  const canvas = Buffer.alloc(width * height * 4);
  for (let i = 0; i < canvas.length; i += 4) {
    canvas[i] = bg[0] || 0;
    canvas[i + 1] = bg[1] || 0;
    canvas[i + 2] = bg[2] || 0;
    canvas[i + 3] = bg[3] || 0;
  }
  const concatEntries = [];
  let totalDurationMs = 0;
  let totalFrameBytes = 0;
  for (let i = 0; i < image.frames.length; i++) {
    const frame = image.frames[i];
    const decoded = await image.getFrameData(i);
    const rgba = Buffer.from(decoded.buffer, decoded.byteOffset, decoded.byteLength);
    componerFrame(canvas, rgba, width, height, frame);
    const delay = Math.max(10, Number(frame.delay) || 100);
    const framePath = path.join(dir, `frame-${String(i).padStart(5, '0')}.png`);
    const pngFrame = codificarPngRgba(width, height, canvas);
    totalFrameBytes += pngFrame.length;
    if (totalFrameBytes > MAX_TEMP_FRAME_BYTES) {
      pngFrame.fill(0);
      throw new Error('Los fotogramas descomprimidos superan el límite temporal de 250 MB.');
    }
    try { await fs.promises.writeFile(framePath, pngFrame, { flag: 'wx' }); } finally { pngFrame.fill(0); }
    concatEntries.push(`file '${framePath.replace(/'/g, "'\\''")}'`, 'option framerate 1000', `duration ${(delay / 1000).toFixed(3)}`);
    totalDurationMs += delay;
    if (frame.dispose) limpiarRectangulo(canvas, width, frame, bg);
  }
  // El concat demuxer necesita repetir la última imagen para respetar su duración.
  const lastPath = path.join(dir, `frame-${String(image.frames.length - 1).padStart(5, '0')}.png`);
  concatEntries.push(`file '${lastPath.replace(/'/g, "'\\''")}'`, 'option framerate 1000');
  const concatPath = path.join(dir, 'frames.txt');
  await fs.promises.writeFile(concatPath, concatEntries.join('\n') + '\n', 'utf8');
  return { concatPath, durationSeconds: totalDurationMs / 1000, frames: image.frames.length, width, height };
}

function consultarStreams(file) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.FFPROBE_PATH || 'ffprobe', [
      '-v', 'error', '-show_entries',
      'format=duration:stream=codec_type,duration,nb_frames,avg_frame_rate,r_frame_rate',
      '-of', 'json', file
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '', stderr = '', spawnError = null, timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGKILL'); } catch {}
    }, FFPROBE_TIMEOUT_MS);
    child.stdout.on('data', chunk => { if (stdout.length < 100000) stdout += chunk.toString(); });
    child.stderr.on('data', chunk => { if (stderr.length < 4000) stderr += chunk.toString(); });
    child.once('error', error => { spawnError = error; });
    child.once('close', code => {
      clearTimeout(timer);
      if (spawnError) return reject(new Error(`No se pudo iniciar FFprobe: ${spawnError.message}`));
      if (timedOut) return reject(new Error('FFprobe superó el tiempo permitido al analizar el archivo.'));
      if (code !== 0) return reject(new Error(stderr.trim() || 'No se pudo analizar el archivo multimedia.'));
      try { resolve(JSON.parse(stdout)); } catch { reject(new Error('FFprobe devolvió información no válida.')); }
    });
  });
}

function duracionDeStreams(info, tipo = 'format') {
  const candidates = tipo === 'video'
    ? (info.streams || []).filter(stream => stream.codec_type === 'video').map(stream => Number(stream.duration))
    : (info.streams || []).filter(stream => stream.codec_type === 'audio').map(stream => Number(stream.duration));
  candidates.push(Number(info.format?.duration));
  return candidates.find(value => Number.isFinite(value) && value > 0) || 0;
}

async function guardarMedia(media, mediaType, getFileBuffer, destination) {
  const buffer = await getFileBuffer(media, mediaType, MAX_INPUT_BYTES);
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_INPUT_BYTES) {
    if (Buffer.isBuffer(buffer)) buffer.fill(0);
    throw new Error('El archivo está vacío o supera el límite preventivo de 20 MB.');
  }
  try {
    await fs.promises.writeFile(destination, buffer, { flag: 'wx' });
  } finally {
    buffer.fill(0);
  }
}

async function guardarBuffer(buffer, destination) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_INPUT_BYTES) {
    if (Buffer.isBuffer(buffer)) buffer.fill(0);
    throw new Error('El archivo multimedia está vacío o supera el límite preventivo de 20 MB.');
  }
  try {
    await fs.promises.writeFile(destination, buffer, { flag: 'wx' });
  } finally {
    buffer.fill(0);
  }
}

async function convertirYEnviar({ tipo, quotedMessage, quotedWAMessage, getFileBuffer, baileys, sock, chatJid, quoted }) {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'esdeath-media-'));
  const input = path.join(dir, tipo === 'tomp4' ? 'sticker.webp' : 'entrada');
  const audioInput = path.join(dir, 'audio-sidecar');
  const output = path.join(dir, tipo === 'tomp4' ? 'Esdeath-BOT.mp4' : 'Esdeath-BOT.mp3');
  try {
    let media;
    let audio = null;
    let mediaType;
    let animacion = null;

    if (tipo === 'tomp3' && buscarMedia(quotedMessage, ['videoMessage'])) {
      media = buscarMedia(quotedMessage, ['videoMessage']);
      mediaType = 'video';
      await guardarMedia(media, mediaType, getFileBuffer, input);
    } else {
      // .tomp3 también acepta stickers sonoros. Siempre prioriza el mensaje
      // original cacheado, porque quotedMessage puede omitir el AudioMessage.
      media = buscarMedia(quotedWAMessage?.message || quotedMessage, ['stickerMessage']);
      if (!media) throw new Error(tipo === 'tomp3' ? 'NO_VIDEO_OR_STICKER' : 'NO_STICKER');
      if (!quotedWAMessage?.key?.id || !quotedWAMessage?.key?.remoteJid) throw new Error('NO_QUOTED_MESSAGE_KEY');

      const soundSticker = await downloadSoundSticker(quotedWAMessage, { baileys: baileys || {}, downloadOptions: {} });
      if (tipo === 'tomp4') {
        // .tomp4 necesita el WebP animado como entrada; el audio del sticker
        // es una pista independiente y debe guardarse en su propio archivo.
        if (!soundSticker.stickerBuffer?.length) throw new Error('NO_STICKER');
        await guardarBuffer(soundSticker.stickerBuffer, input);
        if (soundSticker.audioBuffer?.length) {
          audio = soundSticker.audioMessage;
          await guardarBuffer(soundSticker.audioBuffer, audioInput);
        }
      } else {
        // .tomp3 extrae únicamente la pista de audio del sticker.
        if (!soundSticker.audioBuffer?.length) throw new Error('NO_AUDIO');
        audio = soundSticker.audioMessage;
        await guardarBuffer(soundSticker.audioBuffer, input);
      }
      soundSticker.audioBuffer?.fill(0);
      soundSticker.stickerBuffer?.fill(0);
    }
    if (tipo === 'tomp4') {
      const webpBuffer = await fs.promises.readFile(input);
      try { animacion = analizarWebPAnimado(webpBuffer); } finally { webpBuffer.fill(0); }
      if (animacion.durationSeconds > MAX_VIDEO_SECONDS) throw new Error('El sticker supera los 10 minutos.');
    }

    const info = tipo === 'tomp4' ? null : await consultarStreams(input);
    const streams = Array.isArray(info?.streams) ? info.streams : [];
    const duracion = tipo === 'tomp4' ? animacion.durationSeconds : duracionDeStreams(info, 'audio');
    if (tipo === 'tomp3' && !streams.some(stream => stream.codec_type === 'audio')) throw new Error('NO_AUDIO_TRACK');
    if (tipo !== 'tomp4' && (!Number.isFinite(duracion) || duracion <= 0)) throw new Error('La duración del archivo no es válida.');
    if (tipo !== 'tomp4' && duracion > MAX_VIDEO_SECONDS) throw new Error('El archivo supera los 10 minutos.');

    if (tipo === 'tomp3') {
      await runFFmpeg([
        '-i', input, '-map', '0:a:0', '-vn', '-sn', '-dn',
        '-map_metadata', '-1', '-c:a', 'libmp3lame', '-q:a', '3',
        '-id3v2_version', '3', output
      ], { timeoutMs: 120000 });
    } else {
      const frames = await extraerFramesWebP(input, dir);
      let duracionAudio = 0;
      if (audio) {
        const audioInfo = await consultarStreams(audioInput);
        if (!(audioInfo.streams || []).some(stream => stream.codec_type === 'audio')) throw new Error('NO_AUDIO');
        duracionAudio = duracionDeStreams(audioInfo, 'audio');
        if (!duracionAudio) throw new Error('No se pudo determinar la duración del audio del sticker.');
      }
      if (frames.durationSeconds > MAX_VIDEO_SECONDS) throw new Error('El sticker supera los 10 minutos.');
      // Mantener toda la animación. Si el audio es más corto, se completa con silencio;
      // si es más largo, se ajusta al tiempo total del sticker sin cortar fotogramas.
      const args = ['-f', 'concat', '-safe', '0', '-i', frames.concatPath];
      if (audio) args.push('-i', audioInput);
      args.push('-map', '0:v:0', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-fps_mode', 'vfr');
      if (audio) args.push('-map', '1:a:0', '-af', 'apad', '-c:a', 'aac', '-b:a', '128k');
      else args.push('-an');
      // Un frame final repetido permite que el último intervalo también se escriba.
      args.push('-t', (frames.durationSeconds + 0.001).toFixed(3), '-movflags', '+faststart', output);
      await runFFmpeg(args, { timeoutMs: 180000 });
    }

    const stat = await fs.promises.stat(output);
    if (!stat.size || stat.size > MAX_OUTPUT_BYTES) throw new Error('El archivo convertido supera el límite de 50 MB.');
    const salidaInfo = await consultarStreams(output);
    const salidaStreams = Array.isArray(salidaInfo.streams) ? salidaInfo.streams : [];
    if (tipo === 'tomp4') {
      if (!salidaStreams.some(stream => stream.codec_type === 'video')) throw new Error('La conversión no produjo una pista de vídeo válida.');
      if (audio && !salidaStreams.some(stream => stream.codec_type === 'audio')) throw new Error('No se pudo conservar el audio del sticker en el MP4.');
    } else if (!salidaStreams.some(stream => stream.codec_type === 'audio')) {
      throw new Error('La conversión no produjo una pista de audio válida.');
    }

    const result = await fs.promises.readFile(output);
    try {
      if (tipo === 'tomp4') {
        await sock.sendMessage(chatJid, { video: result, mimetype: 'video/mp4', fileName: 'Esdeath-BOT.mp4' }, { quoted });
      } else {
        await sock.sendMessage(chatJid, { audio: result, mimetype: 'audio/mpeg', ptt: false, fileName: 'Esdeath-BOT.mp3' }, { quoted });
      }
    } finally {
      result.fill(0);
    }
    return { ok: true, conAudio: Boolean(audio), frames: animacion?.frames || null };
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}

cola.registrarRecuperador('media-tomp4', async (payload, contexto) => {
  if (!contexto?.sock) throw new Error('WhatsApp aún no está conectado para recuperar la conversión.');
  const baileys = await import('@whiskeysockets/baileys');
  return convertirYEnviar({ ...payload, sock: contexto.sock, baileys });
});

function encolarConversion(opciones) {
  const tipo = opciones.tipo === 'tomp4' ? 'tomp4' : 'tomp3';
  const { esperarAviso = false, ...opcionesConversion } = opciones;
  if (tipo === 'tomp4') {
    // .tomp4 guarda solo los datos serializables necesarios para reconstruir
    // la conversión después de un reinicio; el socket y Baileys se recuperan al conectar.
    const payload = {
      tipo,
      quotedMessage: opcionesConversion.quotedMessage,
      quotedWAMessage: opcionesConversion.quotedWAMessage,
      chatJid: opcionesConversion.chatJid,
      quoted: opcionesConversion.quoted
    };
    return cola.encolarTrabajoPersistente('media-tomp4', payload,
      () => convertirYEnviar(opcionesConversion), { esperarAviso });
  }
  // .tomp3 permanece fuera de la cola y no se persiste como trabajo pendiente.
  return cola.encolarTrabajoEnCola(`media-${tipo}`, null,
    () => convertirYEnviar(opcionesConversion), { persist: false, esperarAviso });
}

module.exports = {
  encolarConversion,
  buscarMedia,
  buscarAudioDeSticker,
  recorrerMensajes,
  analizarWebPAnimado,
  extraerFramesWebP,
  duracionDeStreams,
  convertirYEnviar
};
