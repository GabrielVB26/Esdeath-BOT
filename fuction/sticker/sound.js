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
const MAX_SECONDS = 30;
const MAX_VALIDATION_SECONDS = 31;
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
  const parts = [];
  const chunkSize = 64 * 1024;
  for (let offset = 0; offset < encrypted.length; offset += chunkSize) {
    const previous = offset === 0 ? iv : encrypted.subarray(offset - 16, offset);
    const chunk = encrypted.subarray(offset, offset + chunkSize);
    parts.push(createHmac('sha256', macKey).update(previous).update(chunk).digest().subarray(0, 10));
  }
  return Buffer.concat(parts);
}

function ejecutarFFmpeg(args, { bin = 'ffmpeg', timeoutMs = 90000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = registrarProceso(spawn(bin, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
      '-threads', '1', '-filter_threads', '1', '-filter_complex_threads', '1', ...args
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

async function obtenerDuracionVideo(input, fallback = MAX_SECONDS) {
  return new Promise(resolve => {
    const child = registrarProceso(spawn('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1', input
    ], { stdio: ['ignore', 'pipe', 'ignore'] }));
    let salida = '';
    let timedOut = false, spawnError = false, killTimer;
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

async function crearWebPAdaptativo(input, output, duracion, ejecutar, maxBytes = MAX_SOUND_BYTES) {
  // Planificador inspirado en DavidRamirez206 y coelhobugado: mide el coste
  // real por fotograma en muestras distribuidas y elige un escalón antes de
  // codificar el vídeo completo. Las mediciones se ejecutan en serie.
  const limiteBytes = Math.max(32 * 1024, maxBytes - 16 * 1024); // reserva para EXIF y el contenedor final.
  // Cada calidad de los perfiles está medida en las muestras. Esto evita
  // estimaciones indefinidas que antes hacían saltar niveles de calidad.
  const calidadLadder = [100, 90, 80, 60, 30, 12];
  // Primero se agota la calidad a 320 px; después se ajustan FPS y resolución.
  // La escalera corta mantiene el análisis rápido incluso en móviles modestos.
  const perfiles = [
    { fps: 15, resolucion: 320, calidad: 100 },
    { fps: 15, resolucion: 320, calidad: 90 },
    { fps: 15, resolucion: 320, calidad: 80 },
    { fps: 15, resolucion: 320, calidad: 60 },
    { fps: 12, resolucion: 320, calidad: 60 },
    { fps: 10, resolucion: 288, calidad: 60 },
    { fps: 10, resolucion: 256, calidad: 30 },
    { fps: 8, resolucion: 224, calidad: 30 },
    { fps: 7, resolucion: 192, calidad: 30 },
    { fps: 6, resolucion: 160, calidad: 30 },
    { fps: 5, resolucion: 128, calidad: 12 },
    { fps: 4, resolucion: 96, calidad: 12 },
    { fps: 3, resolucion: 64, calidad: 12 },
    { fps: 2, resolucion: 64, calidad: 12 },
    { fps: 1, resolucion: 64, calidad: 12 }
  ];
  const compresion = 4;
  const bytesPorFotograma = Object.create(null);
  let analisisCorrecto = false;
  let intentos = 0;
  let perfilFinal = null;
  let bytesFinales = 0;
  const probados = new Set();
  const clavePerfil = p => `${p.fps}:${p.resolucion}:${p.calidad}`;

  const contarFotogramas = archivo => new Promise(resolve => {
    const child = registrarProceso(spawn('ffprobe', [
      '-v', 'error', '-select_streams', 'v:0', '-count_frames',
      '-show_entries', 'stream=nb_read_frames',
      '-of', 'default=noprint_wrappers=1:nokey=1', archivo
    ], { stdio: ['ignore', 'pipe', 'ignore'] }));
    let salida = '';
    let terminado = false;
    const finalizar = valor => {
      if (terminado) return;
      terminado = true;
      clearTimeout(timer);
      resolve(valor);
    };
    let timedOut = false, killTimer;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch {}
      killTimer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL'); } catch {} } }, 800);
      killTimer.unref?.();
    }, 10000);
    child.stdout.on('data', chunk => { if (salida.length < 100) salida += chunk.toString(); });
    child.on('error', () => finalizar(0));
    child.on('close', code => {
      if (killTimer) clearTimeout(killTimer);
      const frames = Number.parseInt(salida.trim(), 10);
      finalizar(!timedOut && code === 0 && Number.isFinite(frames) && frames > 0 ? frames : 0);
    });
  });

  const codificar = async (perfil, destino = output) => {
    try { fs.rmSync(destino, { force: true }); } catch {}
    await ejecutar([
      '-i', input, '-t', String(duracion), '-an',
      '-vf', `fps=${perfil.fps},scale=${perfil.resolucion}:${perfil.resolucion}:flags=bicubic,format=yuv420p`,
      '-loop', '0', '-c:v', 'libwebp', '-lossless', '0',
      '-q:v', String(perfil.calidad), '-compression_level', String(compresion),
      '-threads', '1', destino
    ], 90000);
    return fs.statSync(destino).size;
  };

  // Para clips cortos se prueba primero el perfil de mayor calidad, sin análisis.
  if (duracion <= 6) {
    const directo = perfiles[0];
    bytesFinales = await codificar(directo);
    intentos++;
    probados.add(clavePerfil(directo));
    if (bytesFinales <= limiteBytes) {
      return { bytes: bytesFinales, perfil: directo, intentos, analisisCorrecto: false };
    }
  }

  const sample = `${output}.sample.mkv`;
  const sampleWebp = `${output}.sample-q`;
  try {
    // Tres ventanas de 1 s distribuidas por el vídeo; FFV1 deja una muestra
    // temporal en disco para no volver a decodificar el original por cada calidad.
    const ventanas = duracion <= 3
      ? [{ inicio: 0, fin: duracion }]
      : [0, 1, 2].map(i => {
          const inicio = ((duracion - 1) * (i + 0.5)) / 3;
          return { inicio, fin: inicio + 1 };
        });
    const seleccion = ventanas.map(v =>
      `between(t,${v.inicio.toFixed(3)},${v.fin.toFixed(3)})`
    ).join('+');
    await ejecutar([
      '-i', input, '-t', String(duracion), '-an',
      '-vf', `fps=10,select='${seleccion}',setpts=N/(10*TB),scale=320:320:flags=bicubic,format=yuv420p`,
      '-c:v', 'ffv1', '-level', '3', '-threads', '1', sample
    ], 30000);

    let frames = await contarFotogramas(sample);
    if (!frames) {
      const segundosMuestra = ventanas.reduce((s, v) => s + Math.max(0, v.fin - v.inicio), 0);
      frames = Math.max(1, Math.round(segundosMuestra * 10));
    }

    // Medición real de bytes por fotograma en cada calidad, nunca en paralelo.
    for (const calidad of calidadLadder) {
      const archivo = `${sampleWebp}${calidad}.webp`;
      try {
        await ejecutar([
          '-i', sample, '-an',
          '-vf', 'scale=320:320:flags=bicubic,format=yuv420p',
          '-loop', '0', '-c:v', 'libwebp', '-lossless', '0',
          '-q:v', String(calidad), '-compression_level', String(compresion),
          '-threads', '1', archivo
        ], 20000);
        bytesPorFotograma[calidad] = fs.statSync(archivo).size / frames;
      } finally {
        try { fs.rmSync(archivo, { force: true }); } catch {}
      }
    }
    analisisCorrecto = calidadLadder.every(q => Number.isFinite(bytesPorFotograma[q]) && bytesPorFotograma[q] > 0);
  } catch (_) {
    // El muestreo es orientativo: si falla, se intenta la escalera completa.
    analisisCorrecto = false;
  } finally {
    try { fs.rmSync(sample, { force: true }); } catch {}
    for (const calidad of calidadLadder) {
      try { fs.rmSync(`${sampleWebp}${calidad}.webp`, { force: true }); } catch {}
    }
  }

  // Estima el tamaño a partir del coste por fotograma medido. La resolución
  // menor se estima proporcionalmente; cada codificación completa verifica el dato.
  let indiceInicial = 0;
  if (analisisCorrecto) {
    const encontrado = perfiles.findIndex(perfil => {
      const factor = Math.pow(perfil.resolucion / 320, 1.5);
      const estimado = bytesPorFotograma[perfil.calidad] * factor * perfil.fps * duracion;
      return estimado <= limiteBytes * 0.92;
    });
    indiceInicial = encontrado >= 0 ? encontrado : perfiles.length - 1;
  }

  // Si el perfil calculado no cabe, se baja un escalón cada vez. No se degrada
  // de golpe: se conserva la mejor opción que confirme el tamaño real.
  const maxCodificacionesCompletas = 2;
  let indiceElegido = -1;
  for (let i = indiceInicial; i < perfiles.length && intentos < maxCodificacionesCompletas + (duracion <= 6 ? 1 : 0); i++) {
    const perfil = perfiles[i];
    const key = clavePerfil(perfil);
    if (probados.has(key)) continue;
    probados.add(key);
    const bytes = await codificar(perfil);
    intentos++;
    bytesFinales = bytes;
    if (bytes <= limiteBytes) {
      perfilFinal = perfil;
      indiceElegido = i;
      break;
    }
  }

  // Rescate final: solo se usa si la escalera normal no consiguió un archivo válido.
  const extremo = { fps: 1, resolucion: 64, calidad: 1 };
  if (!perfilFinal && !probados.has(clavePerfil(extremo))) {
    bytesFinales = await codificar(extremo);
    intentos++;
    probados.add(clavePerfil(extremo));
    if (bytesFinales <= limiteBytes) {
      perfilFinal = extremo;
      indiceElegido = perfiles.length;
    }
  }

  if (!perfilFinal) {
    if (bytesFinales <= limiteBytes) perfilFinal = extremo;
    else throw new Error('No se pudo reducir el sticker al límite compatible de WhatsApp.');
  }

  // Si quedó mucho espacio, prueba un único escalón superior (mecanismo de
  // mejora de las referencias). Si no cabe o falla, conserva el WebP ya válido.
  const maxIntentos = maxCodificacionesCompletas + (duracion <= 6 ? 1 : 0);
  if (analisisCorrecto && indiceElegido > 0 && indiceElegido < perfiles.length &&
      bytesFinales < limiteBytes * 0.75 && intentos < maxIntentos) {
    const mejor = perfiles[indiceElegido - 1];
    const upgrade = `${output}.upgrade.webp`;
    try {
      const bytesUpgrade = await codificar(mejor, upgrade);
      intentos++;
      if (bytesUpgrade <= limiteBytes) {
        fs.renameSync(upgrade, output);
        perfilFinal = mejor;
        bytesFinales = bytesUpgrade;
      }
    } catch (_) {
      // El sticker anterior ya es válido; un intento de mejora fallido no lo invalida.
    } finally {
      try { fs.rmSync(upgrade, { force: true }); } catch {}
    }
  }

  if (bytesFinales < 1024) throw new Error('No se pudo generar un WebP válido para el sticker.');
  if (bytesFinales > limiteBytes) throw new Error('No se pudo reducir el sticker al límite compatible de WhatsApp.');
  return { bytes: bytesFinales, perfil: perfilFinal, intentos, analisisCorrecto };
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
  let resultado = { perfil: { resolucion: 320, fps: 15, calidad: 75 }, intentos: 0 };

  try {
    const audioDirecto = Boolean(videoMessage?.__localStickerPath && videoMessage?.__localAudioPath);
    let cacheValida = !audioDirecto && Boolean(cacheDir && fs.existsSync(cachedWebp) && fs.existsSync(cachedOgg) && fs.existsSync(cachedMeta));
    if (audioDirecto) {
      // .audio ya entrega el sticker WebP y el archivo de audio descargado.
      // No se crea un MP4 intermedio ni se vuelve a codificar la imagen: se
      // conserva el sticker original y solo se convierte el audio a Opus.
      fs.copyFileSync(videoMessage.__localStickerPath, webp);
      const duracionOriginal = await obtenerDuracionVideo(videoMessage.__localAudioPath, 0);
      if (!Number.isFinite(duracionOriginal) || duracionOriginal <= 0) {
        throw new Error('No se pudo determinar la duración del audio.');
      }
      duracion = Math.min(MAX_SECONDS, duracionOriginal);
      await ejecutarFFmpeg([
        '-i', videoMessage.__localAudioPath, '-map', '0:a:0', '-vn',
        '-af', 'aresample=48000:async=1:first_pts=0', '-t', String(duracion),
        '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-application', 'voip',
        '-b:a', '32k', '-vbr', 'on', '-frame_duration', '20',
        '-map_metadata', '-1', '-f', 'ogg', ogg
      ], { timeoutMs: 180000 });
      resultado.perfil = { resolucion: 320, fps: 0, calidad: 0 };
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
        if (!Number.isFinite(Number(meta.duracion)) || Number(meta.duracion) <= 0 || total > MAX_SOUND_BYTES || total < 2048) throw new Error('Caché inválida');
        duracion = Number(meta.duracion);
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
      // Se admite una pequeña tolerancia de metadatos; la conversión nunca supera 30 s.
      duracion = Math.min(MAX_SECONDS, duracion);

      const filtroAudio = `aresample=48000:first_pts=0,apad=whole_dur=${duracion}`;
      await ejecutarFFmpeg([
        '-i', input, '-map', '0:a:0', '-vn', '-af', filtroAudio,
        '-t', String(duracion), '-ac', '1', '-ar', '48000',
        '-c:a', 'libopus', '-application', 'voip', '-b:a', '32k',
        '-vbr', 'on', '-frame_duration', '20', '-map_metadata', '-1', '-f', 'ogg', ogg
      ]);

      const audioStat = fs.statSync(ogg);
      const presupuestoWebP = MAX_SOUND_BYTES - audioStat.size;
      if (presupuestoWebP <= 32 * 1024) throw new Error('El audio supera el tamaño disponible para crear el sticker.');
      resultado = await crearWebPAdaptativo(input, webp, duracion, (args, timeoutMs) =>
        ejecutarFFmpeg(args, { timeoutMs: timeoutMs || 90000 }), presupuestoWebP
      );
      await aplicarMetadatosSticker(webp, { packname, author, categories });
      const stickerStat = fs.statSync(webp);
      if (stickerStat.size + audioStat.size > MAX_SOUND_BYTES) throw new Error('El sticker con sonido supera el límite final de 1 MB.');
      if (audioStat.size < 1024 || stickerStat.size < 1024) throw new Error('No se generaron correctamente los archivos multimedia.');

      if (cacheDir) {
        fs.mkdirSync(cacheDir, { recursive: true });
        const tmpWebp = `${cachedWebp}.tmp`, tmpOgg = `${cachedOgg}.tmp`, tmpMeta = `${cachedMeta}.tmp`;
        fs.copyFileSync(webp, tmpWebp);
        fs.copyFileSync(ogg, tmpOgg);
        fs.writeFileSync(tmpMeta, JSON.stringify({ duracion, perfil: resultado.perfil }, null, 2));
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
        sticker: stickerBuffer, mimetype: 'image/webp', isAnimated: true, width: 320, height: 320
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
async function encolarStickerConSonido(sock, chatJid, videoMessage, options = {}) {
  const id = require('crypto').randomUUID();
  const cleanupDir = cola.obtenerDirectorioTrabajo(id);
  const payload = serializar({ chatJid, videoMessage, options, cleanupDir });
  return cola.encolarTrabajoPersistente('sticker-sound', payload, async () => {
    const media = await prepararVideoSonido(videoMessage, cleanupDir);
    return crearStickerConSonido(sock, chatJid, media, options);
  }, { cleanupDir, id });
}

module.exports = { encolarStickerConSonido, encolarStickerConAudio, obtenerEstadoCola, instalarParcheAudio };
