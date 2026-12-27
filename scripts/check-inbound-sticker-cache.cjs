'use strict';

const assert = require('node:assert/strict');
const cache = require('../fuction/sticker/inbound-sticker-cache.cjs');

cache.limpiarCache();
const jid = '120363000000000000@g.us';
const original = {
  key: { remoteJid: jid, id: 'SOUND-STICKER-1', participant: '5210000000000@s.whatsapp.net' },
  message: {
    audioStickerMessage: {
      message: {
        message: {
          stickerMessage: {
            url: 'https://example.invalid/sticker',
            audioMessage: { url: 'https://example.invalid/audio', mimetype: 'audio/ogg; codecs=opus' }
          }
        }
      }
    }
  }
};

assert.equal(cache.guardarMensajeSticker(original), true, 'debe guardar el mensaje original con wrapper de audioStickerMessage');
assert.equal(cache.obtenerMensajeSticker(jid, 'SOUND-STICKER-1'), original, 'debe devolver el mismo objeto original, no el quotedMessage reconstruido');
assert.equal(cache.obtenerMensajeSticker(jid, 'OTRO-ID'), null, 'no debe devolver mensajes con otro ID');

const quotedOnly = {
  key: { remoteJid: jid, id: 'PLAIN-STICKER-1' },
  message: { stickerMessage: { url: 'https://example.invalid/plain.webp' } }
};
assert.equal(cache.guardarMensajeSticker(quotedOnly), true, 'también debe conservar stickers normales sin alterar su contenido');
assert.equal(cache.obtenerMensajeSticker(jid, 'PLAIN-STICKER-1'), quotedOnly);

const stickerCreadoPorElBot = {
  key: { remoteJid: jid, id: 'OWN-SOUND-STICKER-1', fromMe: true },
  message: { stickerMessage: {
    url: 'https://example.invalid/own-sticker',
    audioMessage: { url: 'https://example.invalid/own-audio', directPath: '/own-audio', mediaKey: Buffer.from([1, 2, 3]) }
  } }
};
assert.equal(cache.guardarMensajeSticker(stickerCreadoPorElBot), true, 'debe guardar también los stickers sonoros enviados por el propio bot');
assert.equal(cache.obtenerMensajeSticker(jid, 'OWN-SOUND-STICKER-1'), stickerCreadoPorElBot, 'debe recuperar el AudioMessage completo del sticker creado por el bot');

const privateMessage = {
  key: { remoteJid: '5210000000000@s.whatsapp.net', id: 'PRIVATE-1' },
  message: { stickerMessage: {} }
};
assert.equal(cache.guardarMensajeSticker(privateMessage), false, 'no debe cachear mensajes privados');

cache.limpiarCache();
assert.equal(cache.obtenerEstadoCache().size, 0);
console.log('OK: caché temporal recupera stickers recibidos y creados por el bot, conserva el AudioMessage y excluye chats privados.');
