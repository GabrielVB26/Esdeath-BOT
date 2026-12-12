'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { createCipheriv, createHash, createHmac, timingSafeEqual } = require('crypto');
const { pipeline } = require('stream/promises');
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
// Cola única: evita que dos conversiones pesadas compitan por la RAM del servidor.
const cola = [];
let procesando = false;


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
    // Un hilo por etapa y filtros limitados: reduce los picos de RAM/CPU.
    const child = spawn(bin, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
      '-threads', '1', '-filter_threads', '1', '-filter_complex_threads', '1',
      ...args
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      error ? reject(error) : resolve();
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      finish(new Error('La conversión tardó demasiado y fue cancelada.'));
    }, timeoutMs);
    child.stderr.on('data', chunk => {
      if (stderr.length < 12000) stderr += chunk.toString();
    });
    child.on('error', error => finish(new Error(`No se pudo iniciar FFmpeg: ${error.message}`)));
    child.on('close', code => {
      if (code === 0) finish();
      else finish(new Error(`FFmpeg no pudo procesar el vídeo: ${stderr.trim().slice(-500) || `código ${code}`}`));
    });
  });
}

async function obtenerDuracionVideo(input, fallback = MAX_SECONDS) {
  return new Promise(resolve => {
    const child = spawn('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1', input
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    let salida = '';
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      resolve(fallback);
    }, 10000);
    child.stdout.on('data', chunk => { if (salida.length < 100) salida += chunk.toString(); });
    child.on('error', () => { clearTimeout(timer); resolve(fallback); });
    child.on('close', code => {
      clearTimeout(timer);
      const valor = Number.parseFloat(salida.trim());
      resolve(code === 0 && Number.isFinite(valor) && valor > 0 ? valor : fallback);
    });
  });
}

async function crearWebPAdaptativo(input, output, duracion, ejecutar, maxBytes = MAX_SOUND_BYTES) {
  // Planificador inspirado en DavidRamirez206 y coelhobugado: mide el coste
  // real por fotograma en muestras distribuidas y elige un escalón antes de
  // codificar el vídeo completo. Las mediciones se ejecutan en serie.
  const limiteBytes = Math.max(32 * 1024, maxBytes - 16 * 1024); // reserva para EXIF y el contenedor final.
  const calidadLadder = [75, 60, 45, 30, 20, 12, 6, 2];
  // Escalera adaptada a nuestro máximo de 320 px y 30 segundos. Primero se
  // intenta conservar resolución/calidad; luego se equilibra fluidez y tamaño.
  const perfiles = [
    { fps: 15, resolucion: 320, calidad: 75 },
    { fps: 15, resolucion: 320, calidad: 60 },
    { fps: 12, resolucion: 320, calidad: 45 },
    { fps: 10, resolucion: 288, calidad: 45 },
    { fps: 10, resolucion: 256, calidad: 30 },
    { fps: 8, resolucion: 224, calidad: 30 },
    { fps: 7, resolucion: 192, calidad: 20 },
    { fps: 6, resolucion: 160, calidad: 20 },
    { fps: 5, resolucion: 128, calidad: 12 },
    { fps: 4, resolucion: 96, calidad: 12 },
    { fps: 3, resolucion: 64, calidad: 6 },
    { fps: 2, resolucion: 64, calidad: 6 },
    { fps: 1, resolucion: 64, calidad: 2 }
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
    const child = spawn('ffprobe', [
      '-v', 'error', '-select_streams', 'v:0', '-count_frames',
      '-show_entries', 'stream=nb_read_frames',
      '-of', 'default=noprint_wrappers=1:nokey=1', archivo
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    let salida = '';
    let terminado = false;
    const finalizar = valor => {
      if (terminado) return;
      terminado = true;
      clearTimeout(timer);
      resolve(valor);
    };
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      finalizar(0);
    }, 10000);
    child.stdout.on('data', chunk => { if (salida.length < 100) salida += chunk.toString(); });
    child.on('error', () => finalizar(0));
    child.on('close', code => {
      const frames = Number.parseInt(salida.trim(), 10);
      finalizar(code === 0 && Number.isFinite(frames) && frames > 0 ? frames : 0);
    });
  });

  const codificar = async (perfil, destino = output) => {
    try { fs.rmSync(destino, { force: true }); } catch {}
    await ejecutar([
      '-i', input, '-t', String(duracion), '-an',
      '-vf', `fps=${perfil.fps},scale=${perfil.resolucion}:${perfil.resolucion}:flags=fast_bilinear,format=yuv420p`,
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
      '-vf', `fps=10,select='${seleccion}',setpts=N/(10*TB),scale=320:320:flags=fast_bilinear,format=yuv420p`,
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
          '-vf', 'scale=320:320:flags=fast_bilinear,format=yuv420p',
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
  const maxCodificacionesCompletas = 4;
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

async function aplicarMetadatosSticker(stickerPath, { packname, author, categories } = {}) {
  if (!packname && !author) return;
  const salida = `${stickerPath}.exif.webp`;
  const imagen = new webpMux.Image();
  const json = {
    'sticker-pack-id': 'Esdeath-BOT',
    'sticker-pack-name': packname || '',
    'sticker-pack-publisher': author || '',
    emojis: Array.isArray(categories) ? categories : ['']
  };
  const exifHeader = Buffer.from([
    0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ]);
  const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
  const exif = Buffer.concat([exifHeader, jsonBuffer]);
  exif.writeUIntLE(jsonBuffer.length, 14, 4);
  await imagen.load(stickerPath);
  imagen.exif = exif;
  await imagen.save(salida);
  fs.renameSync(salida, stickerPath);
}

async function descargarVideoADisco(videoMessage, destino, downloadContentFromMessage) {
  const stream = await downloadContentFromMessage(videoMessage, 'video');
  await pipeline(stream, fs.createWriteStream(destino, { flags: 'wx' }));
  const stat = fs.statSync(destino);
  if (!stat.size) throw new Error('No se pudo descargar el vídeo.');
  // Límite preventivo para no aceptar archivos enormes en un servidor pequeño.
  if (stat.size > 80 * 1024 * 1024) throw new Error('El vídeo supera el límite de 80 MB para proteger el servidor.');
}


async function crearStickerConSonido(sock, chatJid, videoMessage, { quoted, seconds = MAX_SECONDS, packname, author, categories } = {}) {
  const { prepareWAMessageMedia, generateWAMessageFromContent, proto, downloadContentFromMessage, getMediaKeys } = await cargarBaileys();
  instalarParcheAudio(proto);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esdeath-s2-'));
  const input = path.join(dir, 'entrada.mp4');
  const ogg = path.join(dir, 'audio.ogg');
  const webp = path.join(dir, 'sticker.webp');

  try {
    // El vídeo se descarga directamente a disco; nunca se concatena en RAM.
    await descargarVideoADisco(videoMessage, input, downloadContentFromMessage);
    // La duración del mensaje de WhatsApp está expresada en segundos enteros;
    // no se usa para cortar el medio porque puede omitir la fracción final.
    // FFprobe obtiene la duración real del archivo descargado con precisión decimal.
    const duracion = await obtenerDuracionVideo(input, 0);
    if (!Number.isFinite(duracion) || duracion <= 0) {
      throw new Error('No se pudo determinar la duración real del vídeo.');
    }
    if (duracion > MAX_VALIDATION_SECONDS) {
      throw new Error('El vídeo con sonido debe durar 30 segundos o menos.');
    }

    // Audio OGG/Opus mono a 48 kHz, compatible con el formato de audio del sticker.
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
    const resultado = await crearWebPAdaptativo(input, webp, duracion, (args, timeoutMs) =>
      ejecutarFFmpeg(args, { timeoutMs: timeoutMs || 90000 }), presupuestoWebP
    );
    await aplicarMetadatosSticker(webp, { packname, author, categories });
    const stickerStat = fs.statSync(webp);
    if (stickerStat.size + audioStat.size > MAX_SOUND_BYTES) throw new Error('El sticker con sonido supera el límite final de 1 MB.');
    if (audioStat.size < 1024 || stickerStat.size < 1024) {
      throw new Error('No se generaron correctamente los archivos multimedia.');
    }
    console.log(`[S2] Sticker listo: ${stickerStat.size} bytes; ${resultado.perfil.resolucion}px; ${resultado.perfil.fps} FPS; calidad ${resultado.perfil.calidad}; ${resultado.intentos} conversión(es) completa(s).`);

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
      const own = sock.user || sock.__esdeathCreds?.me || {};
      const userJid = chatJid.endsWith('@lid') && own.lid ? own.lid : (own.id || sock.user?.id);
      const message = generateWAMessageFromContent(chatJid, { stickerMessage: sticker }, { quoted, userJid });
      if (!message.message || !message.key?.id) throw new Error('No se pudo construir el mensaje del sticker.');
      message.message[SOUND_STICKER_BYTES] = buildSoundStickerWrapper(proto, sticker, audio);
      instalarParcheAudio(proto);
      await sock.relayMessage(chatJid, message.message, { messageId: message.key.id });
    } finally {
      audioBuffer.fill(0);
      stickerBuffer.fill(0);
    }
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

async function ejecutarCola() {
  if (procesando) return;
  procesando = true;
  try {
    while (cola.length) {
      const trabajo = cola.shift();
      try {
        await crearStickerConSonido(trabajo.sock, trabajo.chatJid, trabajo.videoMessage, trabajo.options);
        trabajo.resolve();
      } catch (error) {
        trabajo.reject(error);
      }
      // Pequeño respiro entre trabajos, sin introducir esperas largas.
      if (cola.length) await new Promise(resolve => setTimeout(resolve, 250));
    }
  } finally {
    procesando = false;
    if (cola.length) void ejecutarCola();
  }
}

function encolarStickerConSonido(sock, chatJid, videoMessage, options = {}) {
  return new Promise((resolve, reject) => {
    cola.push({ sock, chatJid, videoMessage, options, resolve, reject });
    void ejecutarCola();
  });
}

function obtenerEstadoCola() {
  return { enEspera: cola.length, procesando };
}

module.exports = { encolarStickerConSonido, obtenerEstadoCola, instalarParcheAudio };
