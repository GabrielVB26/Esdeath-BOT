const axios = require("axios")
const fs = require('fs-extra');
const path = require('path');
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
if (stickerData.length > 1024 * 1024) {
  if (!Buffer.isBuffer(buffer)) { try { fs.unlinkSync(buffer); } catch {} }
  throw new Error('El sticker supera el límite final de 1 MB.');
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

if (!buffer || !fs.existsSync(buffer) || fs.statSync(buffer).size > 1024 * 1024) throw new Error('El sticker supera el límite final de 1 MB o no se generó correctamente.');
await sock.sendMessage(from, { sticker: { url: buffer }, ...options }, { quoted })
return buffer;
}

async function prepararImagenDirecta(imageMessage) {
  if (Buffer.isBuffer(imageMessage)) return Buffer.from(imageMessage);
  const api = await import('@whiskeysockets/baileys');
  const stream = await api.downloadContentFromMessage(imageMessage, 'image');
  const chunks = []; let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > 8 * 1024 * 1024) throw new Error('La imagen supera el límite permitido.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}
async function procesarStickerImagenDirecto(sock, chatJid, imageMessage, quoted, options = {}) {
  // Las imágenes estáticas son la excepción: no ocupan ni esperan turno universal.
  const buffer = await prepararImagenDirecta(imageMessage);
  try { return await sendImageAsSticker2(sock, chatJid, buffer, quoted, options); }
  finally { buffer.fill(0); }
}
module.exports = { sendVideoAsSticker2, sendImageAsSticker2, procesarStickerImagenDirecto };