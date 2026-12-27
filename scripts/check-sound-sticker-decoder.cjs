'use strict';
const assert = require('assert');
const {
  installSoundStickerCodec,
  extractSoundStickerInfo,
  downloadSoundSticker,
  scanWireFields
} = require('../fuction/sticker/wa-sound-sticker-wire.cjs');

function varint(value) {
  const out = [];
  do { let b = value & 0x7f; value = Math.floor(value / 128); if (value) b |= 0x80; out.push(b); } while (value);
  return Buffer.from(out);
}
function field(number, bytes) {
  return Buffer.concat([varint(number * 8 + 2), varint(bytes.length), bytes]);
}
const audioBytes = Buffer.concat([
  field(1, Buffer.from('https://example.invalid/audio.ogg')),
  field(2, Buffer.from('audio/ogg; codecs=opus'))
]);
const stickerBytes = Buffer.concat([field(1, Buffer.from('image/webp')), field(26, audioBytes)]);
const innerBytes = field(26, stickerBytes);
const wrapperBytes = field(1, innerBytes);
const wire = field(134, wrapperBytes);

const Message = {
  decode(input, length) {
    let bytes;
    if (input && input.buf instanceof Uint8Array) {
      const start = input.pos || 0;
      const end = length === undefined ? input.len : start + length;
      bytes = Buffer.from(input.buf.subarray(start, end));
      input.pos = end;
    } else {
      bytes = Buffer.from(input);
    }
    const f26 = scanWireFields(bytes).find(item => item.fieldNum === 26 && item.wireType === 2);
    if (f26) return { stickerMessage: Message.StickerMessage.decode(f26.val) };
    return {};
  },
  StickerMessage: {
    decode() { return { isAnimated: true, mimetype: 'image/webp' }; }
  },
  AudioMessage: {
    decode() { return { mimetype: 'audio/ogg; codecs=opus', url: 'https://example.invalid/audio.ogg', seconds: 3 }; }
  },
  FutureProofMessage: { create(value) { return value; } }
};
const proto = { Message };
installSoundStickerCodec(proto);
const decoded = proto.Message.decode(wire);
assert.strictEqual(decoded.audioStickerMessage.message.stickerMessage.audioMessage.mimetype, 'audio/ogg; codecs=opus');
const padded = Buffer.concat([Buffer.from([0, 0, 0]), wire, Buffer.from([0])]);
const reader = { buf: padded, pos: 3, len: 3 + wire.length };
const decodedFromReader = proto.Message.decode(reader, wire.length);
assert.strictEqual(decodedFromReader.audioStickerMessage.message.stickerMessage.audioMessage.mimetype, 'audio/ogg; codecs=opus', 'Debe leer correctamente el segmento de un protobuf Reader con offset.');
const info = extractSoundStickerInfo({ key: { id: 'quoted-id', remoteJid: 'group@g.us' }, message: decoded });
assert.strictEqual(info.hasAudio, true);
assert.strictEqual(info.audioSeconds, 3);
assert.strictEqual(info.isAnimated, true);

let downloadCount = 0;
const fakeBaileys = {
  proto,
  async downloadMediaMessage(message, outputType) {
    assert.strictEqual(outputType, 'buffer');
    assert.strictEqual(message.key.id, 'quoted-id');
    downloadCount += 1;
    return Buffer.from(downloadCount === 1 ? 'webp' : 'ogg');
  }
};
(async () => {
  const downloaded = await downloadSoundSticker(
    { key: { id: 'quoted-id', remoteJid: 'group@g.us' }, message: decoded },
    { baileys: fakeBaileys, downloadOptions: {} }
  );
  assert.strictEqual(downloadCount, 2);
  assert.strictEqual(downloaded.stickerBuffer.toString(), 'webp');
  assert.strictEqual(downloaded.audioBuffer.toString(), 'ogg');
  installSoundStickerCodec(proto);
  console.log('OK: recuperación del envelope field 134, extracción del AudioMessage y descarga separada de sticker/audio.');
})().catch(error => { console.error(error); process.exitCode = 1; });

// A synthetic object round-trip is not proof that an inbound unknown field
// survives the real decoder. The wire hook must remain installed.
const nativeMessage = {
  decode(input) { return {}; },
  AudioMessage: { decode(bytes) { return { mimetype: 'audio/ogg; codecs=opus', url: 'https://example.invalid/audio.ogg' }; } },
  StickerMessage: { decode() { return { mimetype: 'image/webp' }; } },
  FutureProofMessage: { create(value) { return value; } }
};
const nativeProto = { Message: nativeMessage };
const originalNativeDecode = nativeMessage.decode;
installSoundStickerCodec(nativeProto);
assert.notStrictEqual(nativeMessage.decode, originalNativeDecode,
  'Debe interceptar el wire real; un round-trip sintético no puede desactivar la recuperación.');
console.log('OK: el decodificador conserva activo el rescate de field 134 aunque un round-trip sintético parezca nativo.');
