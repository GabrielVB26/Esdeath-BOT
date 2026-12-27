'use strict';
const assert = require('assert');
const {
  buscarMedia,
  buscarAudioDeSticker,
  recorrerMensajes,
  analizarWebPAnimado
} = require('../fuction/sticker/media-convert.cjs');

const audio = { mimetype: 'audio/ogg; codecs=opus', mediaKey: Buffer.from([1, 2, 3]) };
const sticker = { isAnimated: true, mimetype: 'image/webp', audioMessage: audio };
const quoted = {
  audioStickerMessage: {
    message: { stickerMessage: sticker }
  }
};
assert.strictEqual(buscarMedia(quoted, ['stickerMessage']), sticker);
assert.strictEqual(buscarMedia(quoted, ['audioMessage']), audio);
assert.strictEqual(buscarAudioDeSticker(quoted), audio);
assert(recorrerMensajes(quoted).length < 20, 'El recorrido debe ignorar los bytes binarios.');
assert.strictEqual(buscarMedia({ imageMessage: {} }, ['videoMessage']), null);
assert.strictEqual(buscarAudioDeSticker({ stickerMessage: { isAnimated: true }, audioMessage: audio }), null,
  'No debe asociar un audio suelto a un sticker que no lo contiene.');

function chunk(tag, data) {
  const header = Buffer.alloc(8);
  header.write(tag, 0, 4, 'ascii');
  header.writeUInt32LE(data.length, 4);
  return Buffer.concat([header, data, data.length & 1 ? Buffer.from([0]) : Buffer.alloc(0)]);
}
const anim = chunk('ANIM', Buffer.alloc(6));
const frame = Buffer.alloc(16);
frame.writeUIntLE(125, 12, 3);
const anmf = chunk('ANMF', frame);
const chunks = Buffer.concat([anim, anmf]);
const webp = Buffer.alloc(12);
webp.write('RIFF', 0, 4, 'ascii');
webp.write('WEBP', 8, 4, 'ascii');
const validWebp = Buffer.concat([webp, chunks]);
validWebp.writeUInt32LE(validWebp.length - 8, 4);
assert.deepStrictEqual(analizarWebPAnimado(validWebp), { frames: 1, durationMs: 125, durationSeconds: 0.125 });
assert.throws(() => analizarWebPAnimado(Buffer.from('not-webp')), /WebP válido/);
console.log('OK: estructura nativa de sticker con sonido, asociación segura del audio y validación de WebP animado.');
