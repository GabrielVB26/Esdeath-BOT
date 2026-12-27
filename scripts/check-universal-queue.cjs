'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

(async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'esdeath-universal-queue-'));
  const previous = process.cwd();
  try {
    process.chdir(temp);
    const queuePath = path.resolve(__dirname, '../fuction/sticker/processing-queue.cjs');
    delete require.cache[queuePath];
    const queue = require(queuePath);
    const order = [];
    let active = 0;
    let maxActive = 0;
    let releaseFirst;
    let firstStarted;
    const started = new Promise(resolve => { firstStarted = resolve; });
    queue.registrarRecuperador('test-video', async () => {});
    queue.registrarRecuperador('test-audio', async () => {});

    const first = queue.encolarTrabajoPersistentePorPeso('test-video', { n: 1 }, async () => {
      active++; maxActive = Math.max(maxActive, active); order.push('pesado'); firstStarted();
      await new Promise(resolve => { releaseFirst = resolve; });
      active--;
    }, { queueLane: 's2-pesada' });
    await started;
    const second = queue.encolarTrabajoPersistentePorPeso('test-video', { n: 2 }, async () => {
      active++; maxActive = Math.max(maxActive, active); order.push('liviano'); await new Promise(r => setTimeout(r, 5)); active--;
    }, { queueLane: 's2-rapida' });
    const third = queue.encolarTrabajoEnCola('test-audio', null, async () => {
      active++; maxActive = Math.max(maxActive, active); order.push('audio'); await new Promise(r => setTimeout(r, 5)); active--;
    }, { queueLane: 'audio', persist: false });
    const fourth = queue.encolarProcesamientoSticker(async () => {
      active++; maxActive = Math.max(maxActive, active); order.push('toimg'); await new Promise(r => setTimeout(r, 5)); active--;
    });

    assert.equal(first.position, 1);
    assert.equal(second.position, 2);
    assert.equal(third.position, 3);
    assert.equal(fourth.position, 4);
    releaseFirst();
    await Promise.all([first, second, third, fourth]);
    assert.deepEqual(order, ['pesado', 'liviano', 'audio', 'toimg']);
    assert.equal(maxActive, 1, 'Nunca debe haber más de un procesamiento multimedia simultáneo.');

    const source = fs.readFileSync(path.resolve(__dirname, '../index.js'), 'utf8');
    const staticSource = fs.readFileSync(path.resolve(__dirname, '../fuction/sticker/rename2.js'), 'utf8');
    assert(source.includes('colaMultimedia.encolarProcesamientoSticker'), '.toimg debe usar la cola universal.');
    assert(!staticSource.includes('processing-queue.cjs'), 'Los stickers estáticos de .s deben permanecer fuera de la cola.');
    console.log('OK: cola universal FIFO, posiciones globales, exclusión mutua y .s estático fuera de la cola.');
  } finally {
    process.chdir(previous);
    fs.rmSync(temp, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
