'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'esdeath-audio-queue-check-'));
  const previous = process.cwd();
  try {
    process.chdir(root);
    const queuePath = path.resolve(__dirname, '../fuction/sticker/processing-queue.cjs');
    delete require.cache[queuePath];
    const queue = require(queuePath);
    const order = [];
    for (const type of ['sticker-image', 'sticker-sound', 'sticker-video', 'sticker-sound']) {
      queue.registrarRecuperador(type, async () => {});
    }
    const jobs = [
      ['sticker-image', 's'],
      ['sticker-sound', 's2'],
      ['sticker-video', 'video'],
      ['sticker-sound', 'audio']
    ];
    const pending = jobs.map(([type, label]) => queue.encolarTrabajoPersistente(
      type, { label }, async () => {
        order.push(label);
        await new Promise(resolve => setTimeout(resolve, 15));
      }
    ));
    await Promise.all(pending);
    assert.deepStrictEqual(order, ['s', 's2', 'video', 'audio']);

    const queueSource = fs.readFileSync(queuePath, 'utf8');
    const soundSource = fs.readFileSync(path.resolve(__dirname, '../fuction/sticker/sound.js'), 'utf8');
    const indexSource = fs.readFileSync(path.resolve(__dirname, '../index.js'), 'utf8');
    assert(!queueSource.includes('__ESDEATH_AUDIO_PREPARING'), 'La cola no debe bloquearse por la preparación de audio.');
    assert(soundSource.includes('function encolarStickerConAudio('), 'El audio debe entrar a la cola como trabajo persistente.');
    assert(indexSource.includes('encolarStickerConAudio(sock, from, stickerPath, audioMsg, tipoAudio'), 'El comando .audio debe encolar antes de descargar/procesar el audio.');
    assert(!indexSource.includes('El servidor está creando otro sticker. Espera a que termine para añadir el audio.'), 'El comando .audio no debe rechazar trabajos por cola ocupada.');
    console.log('OK: FIFO compartida y .audio encolado sin rechazos.');
  } finally {
    process.chdir(previous);
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
