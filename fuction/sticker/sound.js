'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { registrarProceso } = require('./process-registry.cjs');
const { createCipheriv, createHash, createHmac, timingSafeEqual } = require('crypto');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');
let baileysApiPromise;
function cargarBaileys() {
  if (!baileysApiPromise) baileysApiPromise = import('@whiskeysockets/baileys');
  return baileysApiPromise;
}
const webpMux = require('node-webpmux');

const AUDIO_MIMETYPE = 'audio/ogg; codecs=opus';
const MAX_SECONDS = 32;
const MAX_VALIDATION_SECONDS = 32;
const MAX_SOUND_BYTES = 1024 * 1024;
const STICKER_AUDIO_FIELD = 26;
const SOUND_WRAPPER_FIELD = 134;
const FUTURE_PROOF_MESSAGE_FIELD = 1;
const SOUND_STICKER_BYTES = Symbol.for('esdeath.sound-sticker.wrapper');
const PATCHED = Symbol.for('esdeath.sound-sticker.encode-patched');
// Cola compartida con .s: evita conversiones FFmpeg simultáneas.
const cola = require('./processing-queue.cjs');
const { obtenerEstadoCola } = cola;


function varint(value) {
  const bytes = [];
  do {
    let byte = value % 128;
    value = Math.floor(value / 128);
    if (value) byte |= 0x80;
    bytes.push(byte);
  } while (value);
  return Buffer.from(bytes);
}

function lengthField(field, payload) {
  return Buffer.concat([varint(field * 8 + 2), varint(payload.length), payload]);
}

function buildSoundStickerWrapper(proto, sticker, audio) {
  const stickerBytes = Buffer.concat([
    proto.Message.StickerMessage.encode(sticker).finish(),
    lengthField(STICKER_AUDIO_FIELD, proto.Message.AudioMessage.encode(audio).finish())
  ]);
  return lengthField(FUTURE_PROOF_MESSAGE_FIELD, lengthField(26, stickerBytes));
}

function instalarParcheAudio(proto) {
  const Message = proto?.Message;
  if (!Message?.encode || Message.encode[PATCHED]) return;
  const originalEncode = Message.encode;
  const patchedEncode = function (message, writer) {
    const wrapper = message?.[SOUND_STICKER_BYTES];
    if (!wrapper) return originalEncode.call(this, message, writer);
    // stickerMessage se conserva en el objeto para que Baileys identifique el tipo
    // de stanza; el protobuf enviado usa el envoltorio FutureProofMessage del formato sonoro.
    const { stickerMessage: _visibleOnlyToBaileys, ...rest } = message;
    const result = originalEncode.call(this, rest, writer);
    result.uint32(SOUND_WRAPPER_FIELD * 8 + 2).bytes(wrapper);
    return result;
  };
  patchedEncode[PATCHED] = true;
  Message.encode = patchedEncode;
}

async function crearStreamingSidecar(audioBytes, mediaKey, fileEncSha256, getMediaKeys) {
  const { iv, cipherKey, macKey } = await getMediaKeys(Buffer.from(mediaKey), 'audio');
  if (!iv || !cipherKey || !macKey) throw new Error('No se pudieron derivar las claves del audio.');
  const cipher = createCipheriv('aes-256-cbc', cipherKey, iv);
  const encrypted = Buffer.concat([cipher.update(audioBytes), cipher.final()]);
  const mac = createHmac('sha256', macKey).update(iv).update(encrypted).digest().subarray(0, 10);
  const hash = createHash('sha256').update(encrypted).update(mac).digest();
  const expected = Buffer.from(fileEncSha256);
  if (hash.length !== expected.length || !timingSafeEqual(hash, expected)) {
    throw new Error('El audio cifrado no coincide con el archivo subido.');
  }
  // Replica el cálculo de WhatsApp Web: cada bloque cubre 64 KiB más
  // los 16 bytes anteriores, e incluye el MAC final del archivo cifrado.
  const file = Buffer.concat([iv, encrypted, mac]);
  const parts = [];
  const chunkSize = 64 * 1024;
  for (let offset = 0; offset < file.length - iv.length; offset += chunkSize) {
    const block = file.subarray(offset, offset + chunkSize + iv.length);
    parts.push(createHmac('sha256', macKey).update(block).digest().subarray(0, 10));
  }
  return Buffer.concat(parts);
}

function ejecutarFFmpeg(args, { bin = 'ffmpeg', timeoutMs = 90000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = registrarProceso(spawn(bin, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
      '-threads', '2', '-filter_threads', '2', '-filter_complex_threads', '2', ...args
    ], { stdio: ['ignore', 'ignore', 'pipe'] }));
    let stderr = '', spawnError = null, timedOut = false, killTimer = null;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch {}
      killTimer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL'); } catch {} } }, 1200);
      killTimer.unref?.();
    }, timeoutMs);
    child.stderr.on('data', chunk => { if (stderr.length < 12000) stderr += chunk.toString().slice(0, 12000 - stderr.length); });
    child.once('error', error => { spawnError = error; });
    child.once('close', code => {
      clearTimeout(timer); if (killTimer) clearTimeout(killTimer);
      if (timedOut) return reject(new Error('La conversión tardó demasiado y fue cancelada después de cerrar FFmpeg.'));
      if (spawnError) return reject(new Error(`No se pudo iniciar FFmpeg: ${spawnError.message}`));
      if (code === 0) return resolve();
      reject(new Error(`FFmpeg no pudo procesar el vídeo: ${stderr.trim().slice(-500) || `código ${code}`}`));
    });
  });
}

function ajustarDuracionWebPAlAudio(stickerPath, duracionAudio) {
  const objetivoMs = Math.round(Number(duracionAudio) * 1000);
  if (!Number.isFinite(objetivoMs) || objetivoMs < 1 || objetivoMs > MAX_VALIDATION_SECONDS * 1000) {
    throw new Error('La duración final del audio no es válida para sincronizar el sticker.');
  }
  const buffer = fs.readFileSync(stickerPath);
  try {
    if (buffer.length < 30 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') {
      throw new Error('El sticker seleccionado no es un WebP válido.');
    }
    const riffEnd = Math.min(buffer.length, buffer.readUInt32LE(4) + 8);
    const frames = [];
    let offset = 12, totalMs = 0;
    while (offset + 8 <= riffEnd) {
      const tag = buffer.toString('ascii', offset, offset + 4);
      const size = buffer.readUInt32LE(offset + 4);
      const dataStart = offset + 8, dataEnd = dataStart + size;
      if (dataEnd > riffEnd) throw new Error('El sticker contiene un bloque incompleto.');
      if (tag === 'ANMF') {
        if (size < 16) throw new Error('El sticker contiene un fotograma inválido.');
        const delay = buffer.readUIntLE(dataStart + 12, 3);
        frames.push({ offset: dataStart + 12, delay });
        totalMs += delay;
      }
      offset = dataEnd + (size & 1);
    }
    if (!frames.length || totalMs <= 0) throw new Error('El sticker no contiene fotogramas animados válidos.');
    let delta = objetivoMs - totalMs;
    if (delta > 0) {
      const last = frames[frames.length - 1];
      const next = last.delay + delta;
      if (next > 0xffffff) throw new Error('La duración final del sticker supera el límite del formato WebP.');
      buffer.writeUIntLE(next, last.offset, 3);
    } else if (delta < 0) {
      let restante = -delta;
      for (let i = frames.length - 1; i >= 0 && restante > 0; i--) {
        const frame = frames[i];
        const reducible = Math.max(0, frame.delay - 1);
        const quitar = Math.min(reducible, restante);
        buffer.writeUIntLE(frame.delay - quitar, frame.offset, 3);
        restante -= quitar;
      }
      if (restante > 0) throw new Error('No se pudo ajustar la duración de la animación sin eliminar fotogramas.');
    }
    fs.writeFileSync(stickerPath, buffer);
    return objetivoMs / 1000;
  } finally {
    buffer.fill(0);
  }
}

async function comprobarSincronizacionSticker(stickerPath, audioPath) {
  const duracionSticker = obtenerDuracionWebP(stickerPath);
  // Medir el final real de los paquetes Opus evita falsos desfases por la
  // duración declarada del contenedor OGG. Se usa la misma tolerancia que
  // en la validación de la pista original, sin recortar ni rellenar audio.
  const duracionAudio = await obtenerDuracionPistaAudio(audioPath);
  if (!Number.isFinite(duracionAudio) || duracionAudio <= 0 || Math.abs(duracionSticker - duracionAudio) > 0.15) {
    throw new Error('El audio y la animación no quedaron sincronizados; vuelve a intentarlo.');
  }
  return duracionSticker;
}

function obtenerDuracionWebP(stickerPath) {
  const buffer = fs.readFileSync(stickerPath);
  try {
    if (buffer.length < 30 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') {
      throw new Error('El sticker seleccionado no es un WebP válido.');
    }
    const riffSize = buffer.readUInt32LE(4);
    if (riffSize + 8 > buffer.length) throw new Error('El sticker seleccionado está incompleto.');
    let offset = 12, frames = 0, durationMs = 0, animated = false;
    const end = Math.min(buffer.length, riffSize + 8);
    while (offset + 8 <= end) {
      const tag = buffer.toString('ascii', offset, offset + 4);
      const size = buffer.readUInt32LE(offset + 4);
      const dataStart = offset + 8;
      const dataEnd = dataStart + size;
      if (dataEnd > end) throw new Error('El sticker contiene un bloque incompleto.');
      if (tag === 'ANIM') animated = true;
      if (tag === 'ANMF') {
        if (size < 16) throw new Error('El sticker contiene un fotograma inválido.');
        frames++;
        durationMs += buffer.readUIntLE(dataStart + 12, 3);
      }
      offset = dataEnd + (size & 1);
    }
    const duration = durationMs / 1000;
    if (!animated || !frames || !Number.isFinite(duration) || duration <= 0) {
      throw new Error('El sticker seleccionado no contiene una animación con duración válida.');
    }
    return duration;
  } finally {
    buffer.fill(0);
  }
}

async function obtenerDuracionPistaAudio(input) {
  return new Promise((resolve, reject) => {
    const child = registrarProceso(spawn('ffprobe', [
      '-v', 'error', '-select_streams', 'a:0', '-show_packets',
      '-show_entries', 'packet=pts_time,dts_time,duration_time',
      '-of', 'json', input
    ], { stdio: ['ignore', 'pipe', 'ignore'] }));
    let salida = '', spawnError = null, timedOut = false, killTimer;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch {}
      killTimer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL'); } catch {} } }, 800);
      killTimer.unref?.();
    }, 6000);
    child.stdout.on('data', chunk => {
      if (salida.length + chunk.length > 4 * 1024 * 1024) {
        try { child.kill('SIGTERM'); } catch {}
        return;
      }
      salida += chunk.toString();
    });
    child.once('error', error => { spawnError = error; });
    child.once('close', code => {
      clearTimeout(timer); if (killTimer) clearTimeout(killTimer);
      if (timedOut) return reject(new Error('FFprobe tardó demasiado al analizar la pista de audio.'));
      if (spawnError) return reject(new Error(`No se pudo iniciar FFprobe: ${spawnError.message}`));
      if (code !== 0) return reject(new Error('No se pudo analizar la pista de audio original.'));
      try {
        const packets = JSON.parse(salida).packets || [];
        let inicio = Infinity, final = -Infinity;
        for (const packet of packets) {
          const pts = Number(packet.pts_time ?? packet.dts_time);
          const dur = Number(packet.duration_time);
          if (!Number.isFinite(pts)) continue;
          inicio = Math.min(inicio, pts);
          final = Math.max(final, pts + (Number.isFinite(dur) && dur > 0 ? dur : 0));
        }
        const duration = final - inicio;
        if (!Number.isFinite(duration) || duration <= 0) {
          return reject(new Error('La pista de audio original no contiene paquetes con duración válida.'));
        }
        resolve(duration);
      } catch {
        reject(new Error('FFprobe devolvió datos inválidos para la pista de audio.'));
      }
    });
  });
}

function obtenerDuracionVideo(input, fallback = 0) {
  return new Promise(resolve => {
    const child = registrarProceso(spawn('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration:stream=duration',
      '-of', 'json', input
    ], { stdio: ['ignore', 'pipe', 'ignore'] }));
    let salida = '';
    let timedOut = false, spawnError = false, killTimer;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch {}
      killTimer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL'); } catch {} } }, 800);
      killTimer.unref?.();
    }, 4000);
    child.stdout.on('data', chunk => { if (salida.length < 4096) salida += chunk.toString(); });
    child.on('error', () => { spawnError = true; });
    child.on('close', code => {
      clearTimeout(timer); if (killTimer) clearTimeout(killTimer);
      let duraciones = [];
      try {
        const datos = JSON.parse(salida);
        duraciones = [
          datos?.format?.duration,
          ...(Array.isArray(datos?.streams) ? datos.streams.map(stream => stream?.duration) : [])
        ].map(Number).filter(valor => Number.isFinite(valor) && valor > 0);
      } catch {}
      const valor = duraciones.length ? Math.max(...duraciones) : fallback;
      resolve(!timedOut && !spawnError && code === 0 ? valor : fallback);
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

function leerVarint(buffer, state) {
  let value = 0n;
  let shift = 0n;
  while (state.offset < buffer.length) {
    const byte = buffer[state.offset++];
    value |= BigInt(byte & 0x7f) << shift;
    if (!(byte & 0x80)) return Number(value);
    shift += 7n;
    if (shift > 63n) throw new Error('Protobuf inválido: varint demasiado largo.');
  }
  throw new Error('Protobuf inválido: varint incompleto.');
}

async function aplicarMetadatosSticker(stickerPath, { packname, author, categories, soundSha256 } = {}) {
  const salida = `${stickerPath}.exif.webp`;
  const imagen = new webpMux.Image();
  await imagen.load(stickerPath);

  // Conserva los metadatos existentes del sticker y actualiza únicamente los
  // campos solicitados. sound-sha256 debe corresponder SIEMPRE al audio nuevo:
  // WhatsApp lo usa para vincular el WebP con la pista Opus sin cifrar.
  const json = {
    'sticker-pack-id': 'Esdeath-BOT',
    'sticker-pack-name': '',
    'sticker-pack-publisher': '',
    emojis: ['']
  };
  try {
    const exifAnterior = Buffer.isBuffer(imagen.exif) ? imagen.exif : Buffer.from(imagen.exif || []);
    if (exifAnterior.length > 22) {
      const texto = exifAnterior.subarray(22).toString('utf8').replace(/\0+$/g, '').trim();
      if (texto.startsWith('{')) Object.assign(json, JSON.parse(texto));
    }
  } catch (error) {
    console.warn('[S2] No se pudieron conservar todos los metadatos EXIF anteriores:', error?.message || error);
  }
  if (packname !== undefined) json['sticker-pack-name'] = packname || '';
  if (author !== undefined) json['sticker-pack-publisher'] = author || '';
  if (Array.isArray(categories)) json.emojis = categories;
  if (soundSha256) json['sound-sha256'] = soundSha256;

  const exifHeader = Buffer.from([
    0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ]);
  const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
  const exif = Buffer.concat([exifHeader, jsonBuffer]);
  exif.writeUIntLE(jsonBuffer.length, 14, 4);
  imagen.exif = exif;
  await imagen.save(salida);
  fs.renameSync(salida, stickerPath);
}

async function descargarVideoADisco(videoMessage, destino, downloadContentFromMessage) {
  if (videoMessage?.__localPath) {
    fs.copyFileSync(videoMessage.__localPath, destino);
  } else {
    const stream = await downloadContentFromMessage(videoMessage, 'video');
    await pipeline(stream, fs.createWriteStream(destino, { flags: 'wx' }));
  }
  const stat = fs.statSync(destino);
  if (!stat.size) throw new Error('No se pudo descargar el vídeo.');
}


async function crearStickerConSonido(sock, chatJid, videoMessage, { quoted, seconds = MAX_SECONDS, packname, author, categories, cacheKey } = {}) {
  const { prepareWAMessageMedia, generateWAMessageFromContent, proto, downloadContentFromMessage, getMediaKeys } = await cargarBaileys();
  instalarParcheAudio(proto);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esdeath-s2-'));
  const input = path.join(dir, 'entrada.mp4');
  const ogg = path.join(dir, 'audio.ogg');
  const webp = path.join(dir, 'sticker.webp');

  const safeCacheKey = cacheKey ? String(cacheKey).replace(/[^a-z0-9_-]/gi, '_').slice(0, 80) : null;
  const cacheDir = safeCacheKey ? path.join(process.cwd(), 'settings', 'cache', 'sound-stickers', safeCacheKey) : null;
  const cachedWebp = cacheDir ? path.join(cacheDir, 'sticker.webp') : null;
  const cachedOgg = cacheDir ? path.join(cacheDir, 'audio.ogg') : null;
  const cachedMeta = cacheDir ? path.join(cacheDir, 'meta.json') : null;
  let duracion = 0;
  let resultado = { perfil: { resolucion: 512, fps: 15, calidad: 82 }, intentos: 0 };

  try {
    const audioDirecto = Boolean(videoMessage?.__localStickerPath && videoMessage?.__localAudioPath);
    let cacheValida = !audioDirecto && Boolean(cacheDir && fs.existsSync(cachedWebp) && fs.existsSync(cachedOgg) && fs.existsSync(cachedMeta));
    if (audioDirecto) {
      // .audio ya entrega el sticker WebP y el archivo de audio descargado.
      // No se crea un MP4 intermedio ni se vuelve a codificar la imagen: se
      // conserva el sticker original y solo se convierte el audio a Opus.
      fs.copyFileSync(videoMessage.__localStickerPath, webp);
      const duracionOriginal = await obtenerDuracionPistaAudio(videoMessage.__localAudioPath);
      if (duracionOriginal > MAX_VALIDATION_SECONDS) {
        throw new Error('El audio seleccionado debe durar 30 segundos o menos.');
      }
      duracion = obtenerDuracionWebP(webp);
      if (duracion > MAX_VALIDATION_SECONDS) {
        throw new Error('La animación seleccionada debe durar 30 segundos o menos.');
      }
      // Las duraciones de audio y WebP pueden diferir ligeramente por la
      // temporización de paquetes y los metadatos del contenedor. La duración
      // final se alinea después con el Opus codificado, sin rechazar clips cortos.
      await ejecutarFFmpeg([
        '-i', videoMessage.__localAudioPath, '-map', '0:a:0', '-vn',
        '-af', 'asetpts=PTS-STARTPTS,aresample=48000',
        '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-application', 'voip',
        '-b:a', '32k', '-vbr', 'on', '-frame_duration', '20',
        '-map_metadata', '-1', '-f', 'ogg', ogg
      ], { timeoutMs: 7000 });
      resultado.perfil = { resolucion: 320, fps: 0, calidad: 0 };
      const duracionAudioCodificada = await obtenerDuracionPistaAudio(ogg);
      if (duracionAudioCodificada > MAX_VALIDATION_SECONDS) {
        throw new Error('El audio convertido debe durar 30 segundos o menos.');
      }
      ajustarDuracionWebPAlAudio(webp, duracionAudioCodificada);
      duracion = await comprobarSincronizacionSticker(webp, ogg);
      const audioStat = fs.statSync(ogg);
      const stickerStat = fs.statSync(webp);
      if (audioStat.size < 1024 || stickerStat.size < 1024) {
        throw new Error('No se generaron correctamente los archivos multimedia.');
      }
      if (audioStat.size + stickerStat.size > MAX_SOUND_BYTES) {
        throw new Error('El sticker con sonido supera el límite final de 1 MB.');
      }
    }
    if (cacheValida) {
      try {
        const meta = JSON.parse(fs.readFileSync(cachedMeta, 'utf8'));
        const total = fs.statSync(cachedWebp).size + fs.statSync(cachedOgg).size;
        if (meta.audioMode !== 3 || !Number.isFinite(Number(meta.duracion)) || Number(meta.duracion) <= 0 || total > MAX_SOUND_BYTES || total < 2048) throw new Error('Caché inválida');
        duracion = await comprobarSincronizacionSticker(cachedWebp, cachedOgg);
        resultado.perfil = meta.perfil || resultado.perfil;
        fs.copyFileSync(cachedWebp, webp);
        fs.copyFileSync(cachedOgg, ogg);
        console.log(`[S2] Reutilizando sticker sonoro en caché: ${safeCacheKey}`);
      } catch (cacheError) {
        console.warn('[S2] Caché inválida; se volverá a generar:', cacheError?.message || cacheError);
        fs.rmSync(cacheDir, { recursive: true, force: true });
        cacheValida = false;
      }
    }
    if (!cacheValida && !audioDirecto) {
      // El vídeo se descarga directamente a disco; nunca se concatena en RAM.
      await descargarVideoADisco(videoMessage, input, downloadContentFromMessage);
      duracion = await obtenerDuracionVideo(input, 0);
      if (!Number.isFinite(duracion) || duracion <= 0) throw new Error('No se pudo determinar la duración real del vídeo.');
      if (duracion > MAX_VALIDATION_SECONDS) throw new Error('El vídeo con sonido debe durar 30 segundos o menos.');
      // Se conserva la duración real completa dentro del margen de validación.

      const duracionAudioOrigen = await obtenerDuracionPistaAudio(input);
      if (duracionAudioOrigen > MAX_VALIDATION_SECONDS) throw new Error('La pista de audio del vídeo debe durar 30 segundos o menos.');
      // No rechazar vídeos cortos por diferencias entre la duración del
      // contenedor y el último paquete de audio. Se conserva el Opus completo
      // y se alinea la animación con la pista codificada más adelante.
      await ejecutarFFmpeg([
        '-i', input, '-map', '0:a:0', '-vn',
        '-af', 'asetpts=PTS-STARTPTS,aresample=48000',
        '-ac', '1', '-ar', '48000',
        '-c:a', 'libopus', '-application', 'voip', '-b:a', '32k',
        '-vbr', 'on', '-frame_duration', '20', '-map_metadata', '-1', '-f', 'ogg', ogg
      ], { timeoutMs: 7000 });

      const audioStat = fs.statSync(ogg);
      const duracionAudioCodificada = await obtenerDuracionPistaAudio(ogg);
      if (!Number.isFinite(duracionAudioCodificada) || duracionAudioCodificada <= 0 || duracionAudioCodificada > MAX_VALIDATION_SECONDS) {
        throw new Error('La duración del audio convertido no es válida; el máximo permitido es 30 segundos.');
      }
      const presupuestoWebP = MAX_SOUND_BYTES - audioStat.size;
      if (presupuestoWebP <= 32 * 1024) throw new Error('El audio supera el tamaño disponible para crear el sticker.');
      // Igual que el proyecto de referencia: la pista Opus final determina la
      // duración objetivo del WebP, no la duración aproximada del contenedor MP4.
      const pesoOriginal = fs.statSync(input).size;
      resultado = await crearWebPAdaptativo(input, webp, duracionAudioCodificada, (args, timeoutMs) =>
        ejecutarFFmpeg(args, { timeoutMs: timeoutMs || 90000 }), presupuestoWebP, true, { pesoOriginal }
      );
      if (duracionAudioCodificada > MAX_VALIDATION_SECONDS) {
        throw new Error('El audio convertido debe durar 30 segundos o menos.');
      }
      ajustarDuracionWebPAlAudio(webp, duracionAudioCodificada);
      duracion = await comprobarSincronizacionSticker(webp, ogg);
      const audioAjustadoStat = fs.statSync(ogg);
      await aplicarMetadatosSticker(webp, { packname, author, categories });
      const stickerStat = fs.statSync(webp);
      if (stickerStat.size + audioAjustadoStat.size > MAX_SOUND_BYTES) throw new Error('El sticker con sonido supera el límite final de 1 MB.');
      if (audioAjustadoStat.size < 1024 || stickerStat.size < 1024) throw new Error('No se generaron correctamente los archivos multimedia.');

      if (cacheDir) {
        fs.mkdirSync(cacheDir, { recursive: true });
        const tmpWebp = `${cachedWebp}.tmp`, tmpOgg = `${cachedOgg}.tmp`, tmpMeta = `${cachedMeta}.tmp`;
        fs.copyFileSync(webp, tmpWebp);
        fs.copyFileSync(ogg, tmpOgg);
        fs.writeFileSync(tmpMeta, JSON.stringify({ audioMode: 3, duracion, perfil: resultado.perfil }, null, 2));
        fs.renameSync(tmpWebp, cachedWebp);
        fs.renameSync(tmpOgg, cachedOgg);
        fs.renameSync(tmpMeta, cachedMeta);
      }
      console.log(`[S2] Sticker listo: ${stickerStat.size} bytes; ${resultado.perfil.resolucion}px; ${resultado.perfil.fps} FPS; calidad ${resultado.perfil.calidad}; ${resultado.intentos} conversión(es) completa(s).`);
    }

    const audioStat = fs.statSync(ogg);
    const stickerStat = fs.statSync(webp);
    if (stickerStat.size + audioStat.size > MAX_SOUND_BYTES) throw new Error('El sticker con sonido supera el límite final de 1 MB.');

    // Al reemplazar el sonido, el hash EXIF anterior queda obsoleto. Se calcula
    // sobre el Ogg/Opus sin cifrar y se escribe en el WebP antes de subir ambos.
    const audioParaHash = fs.readFileSync(ogg);
    const soundSha256 = createHash('sha256').update(audioParaHash).digest('base64');
    audioParaHash.fill(0);
    await aplicarMetadatosSticker(webp, { packname, author, categories, soundSha256 });
    const stickerFinalStat = fs.statSync(webp);
    if (stickerFinalStat.size + audioStat.size > MAX_SOUND_BYTES) throw new Error('El sticker con sonido supera el límite final de 1 MB.');

    // Los únicos búferes en RAM son los dos archivos finales, ya pequeños y acotados.
    const audioBuffer = fs.readFileSync(ogg);
    const stickerBuffer = fs.readFileSync(webp);
    try {
      const uploadOptions = { upload: sock.waUploadToServer };
      const uploadedAudio = await prepareWAMessageMedia({
        audio: audioBuffer, mimetype: AUDIO_MIMETYPE, seconds: 1
      }, uploadOptions);
      const uploadedSticker = await prepareWAMessageMedia({
        sticker: stickerBuffer, mimetype: 'image/webp', isAnimated: true, width: resultado.perfil.resolucion, height: resultado.perfil.resolucion
      }, uploadOptions);

      const audio = uploadedAudio.audioMessage;
      if (!audio?.mediaKey || !audio?.fileEncSha256) throw new Error('No se pudo preparar el audio para WhatsApp.');
      audio.mimetype = AUDIO_MIMETYPE;
      // El campo protobuf es entero: redondear hacia arriba evita declarar
      // una duración menor que la pista Opus y que algún cliente la corte antes.
      audio.seconds = Math.ceil(duracion);
      audio.ptt = false;
      audio.streamingSidecar = await crearStreamingSidecar(audioBuffer, audio.mediaKey, audio.fileEncSha256, getMediaKeys);

      const sticker = uploadedSticker.stickerMessage;
      sticker.isAnimated = true;
      sticker.width = resultado.perfil.resolucion;
      sticker.height = resultado.perfil.resolucion;
      // Mantener también el AudioMessage en el objeto original en memoria.
      // El audio se serializa en el campo wire 26, pero los comandos posteriores
      // necesitan recuperar sus claves multimedia desde el mensaje citado.
      sticker.audioMessage = audio;
      const own = sock.user || sock.__esdeathCreds?.me || {};
      const userJid = chatJid.endsWith('@lid') && own.lid ? own.lid : (own.id || sock.user?.id);
      const message = generateWAMessageFromContent(chatJid, { stickerMessage: sticker }, { quoted, userJid });
      if (!message.message || !message.key?.id) throw new Error('No se pudo construir el mensaje del sticker.');
      message.message[SOUND_STICKER_BYTES] = buildSoundStickerWrapper(proto, sticker, audio);
      instalarParcheAudio(proto);
      // Los mensajes salientes del bot no llegan por messages.upsert en todos
      // los casos. Guardarlos aquí permite que .tomp3 y .tomp4 recuperen el
      // sticker completo al responderlo, igual que con stickers recibidos.
      require('./inbound-sticker-cache.cjs').guardarMensajeSticker(message);
      await sock.relayMessage(chatJid, message.message, { messageId: message.key.id });
    } finally {
      audioBuffer.fill(0);
      stickerBuffer.fill(0);
    }
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

const serializar = cola.serializarPayload;
async function ejecutarAudioDesdeMensaje(sock, chatJid, payload, cleanupDir) {
  const { downloadContentFromMessage } = await cargarBaileys();
  const audioPath = path.join(cleanupDir, 'audio');
  const stream = await downloadContentFromMessage(payload.audioMessage, payload.audioType);
  let bytes = 0;
  const limite = new Transform({
    transform(chunk, encoding, callback) {
      bytes += chunk.length;
      if (bytes > 20 * 1024 * 1024) return callback(new Error('El audio supera el límite preventivo de 20 MB.'));
      callback(null, chunk);
    }
  });
  await pipeline(stream, limite, fs.createWriteStream(audioPath, { flags: 'wx' }));
  if (!bytes) throw new Error('El audio está vacío.');
  return crearStickerConSonido(sock, chatJid, {
    __localStickerPath: payload.stickerPath,
    __localAudioPath: audioPath
  }, payload.options || {});
}

async function prepararVideoSonido(videoMessage, cleanupDir) {
  if (videoMessage?.__localStickerPath && videoMessage?.__localAudioPath) {
    const stickerPath = path.join(cleanupDir, 'sticker.webp');
    const audioPath = path.join(cleanupDir, 'audio');
    await fs.promises.copyFile(videoMessage.__localStickerPath, stickerPath, fs.constants.COPYFILE_EXCL);
    await fs.promises.copyFile(videoMessage.__localAudioPath, audioPath, fs.constants.COPYFILE_EXCL);
    return { __localStickerPath: stickerPath, __localAudioPath: audioPath };
  }

  // Los vídeos locales (como el recurso fijo del menú) ya están descargados.
  // Validarlos y conservar su ruta evita pedirle a Baileys que descargue un
  // mensaje que en realidad es solo un objeto con __localPath.
  if (videoMessage?.__localPath) {
    const stat = await fs.promises.stat(videoMessage.__localPath);
    if (!stat.isFile() || !stat.size) {
      throw new Error('El archivo multimedia local está vacío.');
    }
    return { __localPath: videoMessage.__localPath };
  }

  const { downloadContentFromMessage } = await cargarBaileys();
  const videoPath = path.join(cleanupDir, 'video.mp4');
  const stream = await downloadContentFromMessage(videoMessage, 'video');
  await pipeline(stream, fs.createWriteStream(videoPath, { flags: 'wx' }));
  const stat = await fs.promises.stat(videoPath);
  if (!stat.size) throw new Error('El archivo multimedia está vacío.');
  return { __localPath: videoPath };
}
cola.registrarRecuperador('sticker-sound', async (payload, contexto) => {
  if (!contexto?.sock) throw new Error('WhatsApp aún no está conectado para recuperar el sticker con sonido.');
  if (payload.audioMessage && payload.stickerPath) {
    if (!fs.existsSync(payload.stickerPath) && payload.sourceStickerPath && fs.existsSync(payload.sourceStickerPath)) await fs.promises.copyFile(payload.sourceStickerPath, payload.stickerPath, fs.constants.COPYFILE_EXCL);
    return ejecutarAudioDesdeMensaje(contexto.sock, payload.chatJid, payload, payload.cleanupDir);
  }
  const media = payload.videoMessage?.__localPath || payload.videoMessage?.__localStickerPath
    ? payload.videoMessage : await prepararVideoSonido(payload.videoMessage, payload.cleanupDir);
  return crearStickerConSonido(contexto.sock, payload.chatJid, media, payload.options || {});
});
async function encolarStickerConAudio(sock, chatJid, stickerPath, audioMessage, audioType, options = {}) {
  const id = require('crypto').randomUUID();
  const cleanupDir = cola.obtenerDirectorioTrabajo(id);
  const stickerPersistente = path.join(cleanupDir, 'sticker.webp');
  const payload = serializar({ chatJid, stickerPath: stickerPersistente, sourceStickerPath: stickerPath, audioMessage, audioType, options, cleanupDir });
  return cola.encolarTrabajoPersistente('sticker-sound', payload, async () => {
    await fs.promises.copyFile(stickerPath, stickerPersistente, fs.constants.COPYFILE_EXCL);
    return ejecutarAudioDesdeMensaje(sock, chatJid, payload, cleanupDir);
  }, { cleanupDir, id });
}
function obtenerPesoVideoBytes(videoMessage) {
  try {
    if (videoMessage?.__localPath) return fs.statSync(videoMessage.__localPath).size;
  } catch {}
  const raw = videoMessage?.fileLength;
  const valor = raw && typeof raw.toNumber === 'function' ? raw.toNumber() : Number(raw);
  return Number.isFinite(valor) && valor >= 0 ? valor : null;
}
function obtenerEstadoColaS2(videoMessage) {
  const peso = typeof videoMessage === 'number' ? videoMessage : obtenerPesoVideoBytes(videoMessage);
  const rapida = peso !== null && peso <= MAX_SOUND_BYTES;
  const estado = obtenerEstadoCola();
  return rapida
    ? { enEspera: estado.s2RapidaEnEspera, procesando: estado.s2RapidaActiva, peso, cola: 'rapida' }
    : { enEspera: estado.s2PesadaEnEspera, procesando: estado.s2PesadaActiva, peso, cola: 'pesada' };
}
async function encolarStickerConSonido(sock, chatJid, videoMessage, options = {}) {
  const id = require('crypto').randomUUID();
  const cleanupDir = cola.obtenerDirectorioTrabajo(id);
  const payload = serializar({ chatJid, videoMessage, options, cleanupDir });
  const peso = obtenerPesoVideoBytes(videoMessage);
  const queueLane = peso !== null && peso <= MAX_SOUND_BYTES ? 's2-rapida' : 's2-pesada';
  return cola.encolarTrabajoPersistentePorPeso('sticker-sound', payload, async () => {
    const media = await prepararVideoSonido(videoMessage, cleanupDir);
    return crearStickerConSonido(sock, chatJid, media, options);
  }, { cleanupDir, id, queueLane });
}

module.exports = { encolarStickerConSonido, encolarStickerConAudio, obtenerEstadoCola, obtenerEstadoColaS2, obtenerPesoVideoBytes, instalarParcheAudio };