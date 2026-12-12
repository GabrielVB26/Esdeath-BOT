import assert from 'node:assert/strict';
import * as baileys from '@whiskeysockets/baileys';

const requiredFunctions = [
  'default',
  'DisconnectReason',
  'makeCacheableSignalKeyStore',
  'useMultiFileAuthState',
  'fetchLatestBaileysVersion',
  'downloadContentFromMessage',
  'prepareWAMessageMedia',
  'generateWAMessageFromContent',
  'getMediaKeys'
];

for (const name of requiredFunctions) {
  assert.ok(baileys[name], `Falta la exportación requerida de Baileys 7: ${name}`);
}

assert.equal(typeof (baileys.default || baileys.makeWASocket), 'function', 'No se encontró makeWASocket');
assert.equal(typeof baileys.proto?.Message?.encode, 'function', 'proto.Message.encode no está disponible');
assert.equal(typeof baileys.proto?.Message?.AudioMessage?.create, 'function', 'AudioMessage.create no está disponible');
assert.equal(typeof baileys.proto?.Message?.AudioMessage?.encode, 'function', 'AudioMessage.encode no está disponible');
assert.equal(typeof baileys.proto?.Message?.StickerMessage?.encode, 'function', 'StickerMessage.encode no está disponible');

console.log('OK: Baileys 7 carga y expone las APIs utilizadas por Esdeath-BOT.');
