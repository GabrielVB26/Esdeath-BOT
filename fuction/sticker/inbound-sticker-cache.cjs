'use strict';

// Conserva temporalmente el mensaje original recibido por Baileys. El
// quotedMessage que WhatsApp adjunta a una respuesta puede omitir el audio
// adicional de un sticker con sonido (field 134 / StickerMessage field 26).
const MAX_ENTRIES = 500;
const TTL_MS = 20 * 60 * 1000;
const entries = new Map();

function contieneSticker(message) {
  const vistos = new Set();
  const pendientes = [{ value: message, depth: 0 }];
  while (pendientes.length) {
    const { value, depth } = pendientes.pop();
    if (!value || typeof value !== 'object' || Buffer.isBuffer(value) || depth > 8 || vistos.has(value)) continue;
    vistos.add(value);
    if (value.stickerMessage || value.audioStickerMessage) return true;
    for (const [key, child] of Object.entries(value)) {
      if (key === 'contextInfo' || key === 'quotedMessage') continue;
      if (child && typeof child === 'object') pendientes.push({ value: child, depth: depth + 1 });
    }
  }
  return false;
}

function clave(jid, id) {
  return jid && id ? `${String(jid)}\u0000${String(id)}` : null;
}

function limpiarExpirados(now = Date.now()) {
  for (const [key, entry] of entries) {
    if (now - entry.savedAt > TTL_MS) entries.delete(key);
  }
}

function guardarMensajeSticker(message) {
  const jid = message?.key?.remoteJid;
  const id = message?.key?.id;
  const key = clave(jid, id);
  if (!key || !String(jid).endsWith('@g.us') || !message?.message || !contieneSticker(message.message)) return false;
  limpiarExpirados();
  // Reinsertar actualiza el orden FIFO y conserva el objeto original de Baileys,
  // incluidos los campos protobuf que no aparecen en quotedMessage.
  entries.delete(key);
  entries.set(key, { message, savedAt: Date.now() });
  while (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value);
  return true;
}

function obtenerMensajeSticker(jid, id) {
  const key = clave(jid, id);
  if (!key) return null;
  const entry = entries.get(key);
  if (!entry) return null;
  if (Date.now() - entry.savedAt > TTL_MS) {
    entries.delete(key);
    return null;
  }
  // Refresca el orden FIFO, sin extender el tiempo de vida original.
  entries.delete(key);
  entries.set(key, entry);
  return entry.message;
}

function limpiarCache() { entries.clear(); }
function obtenerEstadoCache() { limpiarExpirados(); return { size: entries.size, maxEntries: MAX_ENTRIES, ttlMs: TTL_MS }; }

module.exports = { guardarMensajeSticker, obtenerMensajeSticker, limpiarCache, obtenerEstadoCache };
