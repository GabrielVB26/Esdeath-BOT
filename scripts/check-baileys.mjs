import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import * as baileys from '@whiskeysockets/baileys';

// Estas APIs sí son exportaciones del paquete y se consumen directamente
// desde index.js o fuction/sticker/sound.js.
const requiredExports = [
  'DisconnectReason',
  'makeCacheableSignalKeyStore',
  'useMultiFileAuthState',
  'fetchLatestBaileysVersion',
  'downloadContentFromMessage',
  'prepareWAMessageMedia',
  'generateWAMessageFromContent',
  'getMediaKeys',
  'proto'
];

for (const name of requiredExports) {
  assert.ok(baileys[name], `Falta la exportación requerida de Baileys 7: ${name}`);
}

const makeWASocket = baileys.default || baileys.makeWASocket;
assert.equal(typeof makeWASocket, 'function', 'No se encontró makeWASocket');

assert.equal(typeof baileys.useMultiFileAuthState, 'function', 'useMultiFileAuthState no está disponible');
assert.equal(typeof baileys.makeCacheableSignalKeyStore, 'function', 'makeCacheableSignalKeyStore no está disponible');
assert.equal(typeof baileys.fetchLatestBaileysVersion, 'function', 'fetchLatestBaileysVersion no está disponible');
assert.equal(typeof baileys.downloadContentFromMessage, 'function', 'downloadContentFromMessage no está disponible');
assert.equal(typeof baileys.prepareWAMessageMedia, 'function', 'prepareWAMessageMedia no está disponible');
assert.equal(typeof baileys.generateWAMessageFromContent, 'function', 'generateWAMessageFromContent no está disponible');
assert.equal(typeof baileys.getMediaKeys, 'function', 'getMediaKeys no está disponible');

assert.equal(typeof baileys.proto?.Message?.encode, 'function', 'proto.Message.encode no está disponible');
assert.equal(typeof baileys.proto?.Message?.AudioMessage?.create, 'function', 'AudioMessage.create no está disponible');
assert.equal(typeof baileys.proto?.Message?.AudioMessage?.encode, 'function', 'AudioMessage.encode no está disponible');
assert.equal(typeof baileys.proto?.Message?.StickerMessage?.encode, 'function', 'StickerMessage.encode no está disponible');

// Baileys 7.3.1 conserva la decodificación de forma nativa audioStickerMessage (134) y
// StickerMessage.audioMessage (26); no parchear protobuf ni node_modules.
const soundStickerWire = baileys.proto.Message.encode({
  audioStickerMessage: {
    message: {
      stickerMessage: {
        mimetype: 'image/webp',
        isAnimated: true,
        audioMessage: { mimetype: 'audio/ogg; codecs=opus', seconds: 5 }
      }
    }
  }
}).finish();
const soundStickerDecoded = baileys.proto.Message.decode(soundStickerWire);
assert.ok(soundStickerDecoded.audioStickerMessage?.message?.stickerMessage?.audioMessage,
  'Baileys no conserva el audioStickerMessage/audioMessage de forma nativa');

// groupFetchAllParticipating NO es una exportación del módulo: es un método
// del socket creado por makeWASocket. Comprobamos su uso en el código del bot
// sin exigir erróneamente que aparezca en el namespace de exportaciones.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const indexSource = readFileSync(resolve(root, 'index.js'), 'utf8');
assert.match(
  indexSource,
  /sock\.groupFetchAllParticipating\s*\(/,
  'No se encontró la llamada al método groupFetchAllParticipating del socket en index.js'
);

console.log('OK: Baileys 7 expone las APIs utilizadas por Esdeath-BOT. groupFetchAllParticipating se trata correctamente como método del socket.');
