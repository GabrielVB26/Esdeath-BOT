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

async function crearWebPAdaptativo(input, output, duracion, ejecutar) {
  // Planificador inspirado en DavidRamirez206 y coelhobugado: mide el coste
  // real por fotograma en muestras distribuidas y elige un escalón antes de
  // codificar el vídeo completo. Las mediciones se ejecutan en serie.
  const limiteBytes = 1024 * 1024 - 16 * 1024; // reserva para EXIF y el contenedor final.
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
