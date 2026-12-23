'use strict';

/*
 * Runtime codec ported from wa-sound-sticker/src/wire.js.
 * Original project: https://github.com/alkhrzmy/wa-sound-sticker
 * Original license: MIT. Copyright (c) 2026 Gymnastiar Al K (@alkhrzmy).
 * This file keeps the upstream wire logic in CommonJS form for Esdeath-BOT.
 */

const INSTALLED_SYMBOL = Symbol.for('wa_sound_sticker.wire_installed');
const ATTACHMENT_SYMBOL = Symbol.for('wa_sound_sticker.attachment');
const MAX_PENDING_ENTRIES = 256;
const PENDING_TTL_MS = 10 * 60 * 1000;
const pendingWeak = new WeakMap();
const pendingByEncHash = new Map();

function encodeVarint(value) {
  const parts = [];
  let n = value >>> 0;
  while (n > 0x7f) { parts.push((n & 0x7f) | 0x80); n >>>= 7; }
  parts.push(n);
  return Buffer.from(parts);
}

function decodeVarint(buf, offset) {
  let value = 0, shift = 0, bytes = 0;
  while (offset + bytes < buf.length) {
    const b = buf[offset + bytes];
    value |= (b & 0x7f) << shift;
    bytes += 1;
    if ((b & 0x80) === 0) return { value: value >>> 0, bytes, ok: true };
    shift += 7;
    if (shift > 35) return { value: 0, bytes: 0, ok: false };
  }
  return { value: 0, bytes: 0, ok: false };
}

function scanWireFields(buf) {
  const data = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || []);
  const fields = [];
  let i = 0;
  while (i < data.length) {
    const start = i;
    const tag = decodeVarint(data, i);
    if (!tag.ok) break;
    i += tag.bytes;
    const fieldNum = tag.value >>> 3;
    const wireType = tag.value & 7;
    if (wireType === 0) {
      const v = decodeVarint(data, i);
      if (!v.ok) break;
      i += v.bytes;
      fields.push({ fieldNum, wireType, start, end: i, varintVal: v.value, val: data.subarray(start + tag.bytes, i) });
    } else if (wireType === 1) {
      if (i + 8 > data.length) break;
      const val = data.subarray(i, i + 8); i += 8;
      fields.push({ fieldNum, wireType, start, end: i, val });
    } else if (wireType === 2) {
      const len = decodeVarint(data, i);
      if (!len.ok) break;
      const valStart = i + len.bytes;
      const valEnd = valStart + len.value;
      if (valEnd > data.length) break;
      i = valEnd;
      fields.push({ fieldNum, wireType, start, end: i, val: data.subarray(valStart, valEnd) });
    } else if (wireType === 5) {
      if (i + 4 > data.length) break;
      const val = data.subarray(i, i + 4); i += 4;
      fields.push({ fieldNum, wireType, start, end: i, val });
    } else break;
  }
  return fields;
}

function prunePendingCache() {
  const now = Date.now();
  for (const [key, entry] of pendingByEncHash) if (now - entry.createdAt > PENDING_TTL_MS) pendingByEncHash.delete(key);
  while (pendingByEncHash.size > MAX_PENDING_ENTRIES) pendingByEncHash.delete(pendingByEncHash.keys().next().value);
}

function registerPendingSoundSticker(stickerMessage, attachment) {
  if (!stickerMessage || typeof stickerMessage !== 'object') throw new Error('stickerMessage object is required');
  if (!attachment?.audioBytes || !attachment.audioBytes.length) throw new Error('attachment.audioBytes is required');
  const entry = {
    audioBytes: Buffer.isBuffer(attachment.audioBytes) ? attachment.audioBytes : Buffer.from(attachment.audioBytes),
    premium: attachment.premium ?? 0,
    emojis: attachment.emojis ? String(attachment.emojis) : '',
    createdAt: Date.now(),
  };
  pendingWeak.set(stickerMessage, entry);
  try { Object.defineProperty(stickerMessage, ATTACHMENT_SYMBOL, { value: entry, enumerable: false, configurable: true }); } catch {}
  if (stickerMessage.fileEncSha256) {
    prunePendingCache();
    pendingByEncHash.set(Buffer.from(stickerMessage.fileEncSha256).toString('hex'), entry);
  }
  return entry;
}

function lookupPendingAttachment(stickerMessage) {
  if (!stickerMessage || typeof stickerMessage !== 'object') return null;
  if (stickerMessage[ATTACHMENT_SYMBOL]) return stickerMessage[ATTACHMENT_SYMBOL];
  if (pendingWeak.has(stickerMessage)) return pendingWeak.get(stickerMessage);
  if (stickerMessage.fileEncSha256) {
    const key = Buffer.from(stickerMessage.fileEncSha256).toString('hex');
    const entry = pendingByEncHash.get(key);
    if (entry) {
      if (Date.now() - entry.createdAt <= PENDING_TTL_MS) return entry;
      pendingByEncHash.delete(key);
    }
  }
  return null;
}

function cloneMessageOmitting(message, omittedKeys) {
  const rest = Object.create(Object.getPrototypeOf(message) || Object.prototype);
  for (const key of Object.keys(message)) if (!omittedKeys.has(key)) rest[key] = message[key];
  return rest;
}

function installSoundStickerCodec(proto) {
  if (!proto?.Message) throw new Error('Valid Baileys proto.Message is required');
  if (proto.Message[INSTALLED_SYMBOL]) return proto;

  const origEncode = proto.Message.encode;
  const origDecode = proto.Message.decode;
  const hasNativeField134 = Object.prototype.hasOwnProperty.call(proto.Message.prototype || {}, 'audioStickerMessage');
  const hasNativeStickerAudio = Object.prototype.hasOwnProperty.call(proto.Message.StickerMessage?.prototype || {}, 'audioMessage');

  function writeStickerNodeWithAudio(writer, sticker, attachment) {
    writer.uint32((26 << 3) | 2).fork();
    if (hasNativeStickerAudio) {
      const clean = cloneMessageOmitting(sticker, new Set(['premium', 'emojis', 'audioMessage']));
      proto.Message.StickerMessage.encode(clean, writer);
    } else proto.Message.StickerMessage.encode(sticker, writer);
    const premium = attachment?.premium ?? sticker.premium ?? 0;
    const emojis = attachment?.emojis ?? sticker.emojis ?? '';
    const audioBytes = attachment?.audioBytes || (sticker.audioMessage ? proto.Message.AudioMessage.encode(sticker.audioMessage).finish() : null);
    writer.uint32((24 << 3) | 0).uint32(premium >>> 0);
    if (emojis) writer.uint32((25 << 3) | 2).string(String(emojis));
    if (audioBytes?.length) writer.uint32((26 << 3) | 2).bytes(audioBytes);
    writer.ldelim();
  }

  proto.Message.encode = function encodeWithSoundStickers(message, writer) {
    if (message && typeof message === 'object') {
      const attachment = message.stickerMessage ? lookupPendingAttachment(message.stickerMessage) : null;
      if (attachment) {
        const rest = cloneMessageOmitting(message, new Set(['stickerMessage', 'audioStickerMessage']));
        const out = origEncode.call(this, rest, writer);
        out.uint32((134 << 3) | 2).fork();
        out.uint32((1 << 3) | 2).fork();
        writeStickerNodeWithAudio(out, message.stickerMessage, attachment);
        out.ldelim(); out.ldelim();
        return out;
      }
      if (!hasNativeField134 && message.audioStickerMessage?.message?.stickerMessage) {
        const inner = message.audioStickerMessage.message;
        const sticker = inner.stickerMessage;
        const rest = cloneMessageOmitting(message, new Set(['audioStickerMessage']));
        const out = origEncode.call(this, rest, writer);
        out.uint32((134 << 3) | 2).fork();
        out.uint32((1 << 3) | 2).fork();
        const innerRest = cloneMessageOmitting(inner, new Set(['stickerMessage']));
        origEncode.call(this, innerRest, out);
        writeStickerNodeWithAudio(out, sticker, null);
        out.ldelim(); out.ldelim();
        return out;
      }
    }
    return origEncode.call(this, message, writer);
  };

  proto.Message.decode = function decodeWithSoundStickers(reader, length, error) {
    let rawBuf = null, startPos = 0, endPos = 0;
    if (reader instanceof Uint8Array) {
      rawBuf = reader; startPos = 0; endPos = length === undefined ? reader.length : length;
    } else if (reader && reader.buf instanceof Uint8Array) {
      rawBuf = reader.buf; startPos = reader.pos; endPos = length === undefined ? reader.len : reader.pos + length;
    }
    const message = origDecode.call(this, reader, length, error);
    if (rawBuf && endPos <= rawBuf.length && endPos > startPos) {
      const topFields = scanWireFields(rawBuf.subarray(startPos, endPos));
      const field134 = topFields.find(field => field.fieldNum === 134 && field.wireType === 2);
      if (field134) {
        const envelopeFields = scanWireFields(field134.val);
        const field1 = envelopeFields.find(field => field.fieldNum === 1 && field.wireType === 2);
        if (field1) {
          // Deliberately use the patched decoder, matching the upstream implementation.
          const innerMessage = proto.Message.decode(field1.val);
          const innerFields = scanWireFields(field1.val);
          const field26 = innerFields.find(field => field.fieldNum === 26 && field.wireType === 2);
          if (field26 && innerMessage.stickerMessage) {
            for (const stickerField of scanWireFields(field26.val)) {
              if (stickerField.fieldNum === 24 && stickerField.wireType === 0) innerMessage.stickerMessage.premium = stickerField.varintVal;
              else if (stickerField.fieldNum === 25 && stickerField.wireType === 2) innerMessage.stickerMessage.emojis = Buffer.from(stickerField.val).toString('utf8');
              else if (stickerField.fieldNum === 26 && stickerField.wireType === 2 && proto.Message.AudioMessage) {
                innerMessage.stickerMessage.audioMessage = proto.Message.AudioMessage.decode(stickerField.val);
              }
            }
          }
          message.audioStickerMessage = proto.Message.FutureProofMessage
            ? proto.Message.FutureProofMessage.create({ message: innerMessage })
            : { message: innerMessage };
        }
      }
    }
    return message;
  };

  Object.defineProperty(proto.Message, INSTALLED_SYMBOL, { value: true, enumerable: false });
  return proto;
}

function unwrapSoundStickerMessage(message) {
  let current = message;
  for (let i = 0; i < 8 && current && typeof current === 'object'; i += 1) {
    let next = current.deviceSentMessage?.message
      ?? current.ephemeralMessage?.message
      ?? current.viewOnceMessage?.message
      ?? current.viewOnceMessageV2?.message;

    // audioStickerMessage.message is a FutureProofMessage in Baileys' schema.
    // Its actual Message payload is one level deeper: .message.stickerMessage.
    if (!next && current.audioStickerMessage?.message) {
      const futureProof = current.audioStickerMessage.message;
      next = futureProof?.message && typeof futureProof.message === 'object'
        ? futureProof.message
        : futureProof;
    }
    if (!next) break;
    current = next;
  }
  return current;
}

function extractSoundStickerInfo(messageOrMessage) {
  const root = messageOrMessage?.message || messageOrMessage;
  const unwrapped = unwrapSoundStickerMessage(root);
  const sticker = unwrapped?.stickerMessage;
  if (!sticker) return null;
  const audio = sticker.audioMessage || null;
  return {
    stickerMessage: sticker,
    audioMessage: audio,
    hasAudio: Boolean(audio && (audio.url || audio.directPath)),
    isAnimated: Boolean(sticker.isAnimated),
    emojis: sticker.emojis || null,
    premium: sticker.premium ?? null,
    audioSeconds: audio?.seconds ?? null,
    audioMimetype: audio?.mimetype || null,
  };
}

async function downloadSoundSticker(message, options = {}, ctx = undefined) {
  const baileys = options.baileys || await import('@whiskeysockets/baileys');
  const { proto, downloadMediaMessage } = baileys;
  installSoundStickerCodec(proto);
  const info = extractSoundStickerInfo(message);
  if (!info) throw new Error('NO_STICKER');
  const stickerBuffer = await downloadMediaMessage(
    { key: message.key, message: { stickerMessage: info.stickerMessage } },
    'buffer', options.downloadOptions || {}, ctx,
  );
  let audioBuffer = null;
  if (info.hasAudio) {
    audioBuffer = await downloadMediaMessage(
      { key: message.key, message: { audioMessage: info.audioMessage } },
      'buffer', options.downloadOptions || {}, ctx,
    );
  }
  return {
    stickerBuffer, audioBuffer,
    emojis: info.emojis, isAnimated: info.isAnimated,
    audioSeconds: info.audioSeconds, audioMimetype: info.audioMimetype,
    stickerMessage: info.stickerMessage, audioMessage: info.audioMessage,
    unwrappedMessage: unwrapSoundStickerMessage(message.message || message),
  };
}

module.exports = {
  encodeVarint, decodeVarint, scanWireFields,
  installSoundStickerCodec, registerPendingSoundSticker,
  extractSoundStickerInfo, unwrapSoundStickerMessage, downloadSoundSticker,
};
