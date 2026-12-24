const axios = require("axios")
const fs = require('fs-extra');
const path = require('path');
const cola = require('./processing-queue.cjs');
const {
imageToWebp2,
videoToWebp2,
writeExifImg2,
writeExifVid2
} = require('./exif2');
const getBuffer = (url, options) => new Promise(async (resolve, reject) => {
          options ? options : {}
          await axios({ method: "get", url, headers: { "DNT": 1, "Upgrade-Insecure-Request": 1 }, ...options, responseType: "arraybuffer" }).then((res) => {
            resolve(res.data)
          }).catch(reject)
        })

const sendImageAsSticker2 = async (sock, from, path, quoted, options = {}) => {
let buff = Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await (await getBuffer(path)) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0);
 let buffer;
 if (options && (options.packname || options.author)) {
buffer = await writeExifImg2(buff, options);
} else {
buffer = await imageToWebp2(buff);
}

const stickerData = Buffer.isBuffer(buffer) ? buffer : fs.readFileSync(buffer);
if (stickerData.length > 5 * 1024 * 1024) {
  if (!Buffer.isBuffer(buffer)) { try { fs.unlinkSync(buffer); } catch {} }
  throw new Error('El sticker supera el límite final de 5 MB.');
}
await sock.sendMessage(from, { sticker: stickerData, ...options }, { quoted });
return buffer;
};



const sendVideoAsSticker2 = async (sock, from, path, quoted, options = {}) => {
let buff = Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await (await getBuffer(path)) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0);
 let buffer;
 if (options && (options.packname || options.author)) {
buffer = await writeExifVid2(buff, options);
} else {
buffer = await videoToWebp2(buff);
}

if (!buffer || !fs.existsSync(buffer) || fs.statSync(buffer).size > 5 * 1024 * 1024) throw new Error('El sticker supera el límite final de 5 MB o no se generó correctamente.');
await sock.sendMessage(from, { sticker: { url: buffer }, ...options }, { quoted })
return buffer;
}

const serializar = cola.serializarPayload;
async function prepararImagen(payload) {
  if (payload.inputPath && fs.existsSync(payload.inputPath)) return fs.readFileSync(payload.inputPath);
  const api = await import('@whiskeysockets/baileys');
  const stream = await api.downloadContentFromMessage(payload.imageMessage, 'image');
  const chunks = []; let total = 0;
  for await (const chunk of stream) { total += chunk.length; if (total > 8 * 1024 * 1024) throw new Error('La imagen supera el límite permitido.'); chunks.push(chunk); }
  return Buffer.concat(chunks, total);
}
cola.registrarRecuperador('sticker-image', async (payload, contexto) => {
  if (!contexto?.sock) throw new Error('WhatsApp aún no está conectado para recuperar el sticker.');
  const buffer = await prepararImagen(payload);
  try { return await sendImageAsSticker2(contexto.sock, payload.chatJid, buffer, payload.quoted, payload.options || {}); }
  finally { buffer.fill(0); }
});
async function encolarStickerImagen(sock, chatJid, imageMessage, quoted, options = {}) {
  const id = require('crypto').randomUUID();
  const cleanupDir = cola.obtenerDirectorioTrabajo(id);
  const inputPath = path.join(cleanupDir, 'imagen.bin');
  const payload = serializar({ chatJid, imageMessage: Buffer.isBuffer(imageMessage) ? null : imageMessage, inputPath: Buffer.isBuffer(imageMessage) ? inputPath : null, quoted, options });
  return cola.encolarTrabajoPersistente('sticker-image', payload, async () => {
    let imageBuffer;
    if (Buffer.isBuffer(imageMessage)) { imageBuffer = imageMessage; fs.writeFileSync(inputPath, imageBuffer); }
    else { imageBuffer = await prepararImagen(payload); fs.writeFileSync(inputPath, imageBuffer); }
    try { return await sendImageAsSticker2(sock, chatJid, imageBuffer, quoted, options); }
    finally { imageBuffer.fill(0); }
  }, { id, cleanupDir });
}
module.exports = { sendVideoAsSticker2, sendImageAsSticker2, encolarStickerImagen };