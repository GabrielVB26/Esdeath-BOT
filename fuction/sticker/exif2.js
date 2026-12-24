const fs = require('fs')
const { tmpdir } = require("os")
const Crypto = require("crypto")
const { runFFmpeg } = require('../settings/ffmpeg-runner')
const webp = require("node-webpmux")
const path = require("path")


const MAX_STICKER_BYTES = 1024 * 1024;

async function convertToWebpWithinLimit(media, inputExtension, fps) {
    const tmpFileOut = path.join(tmpdir(), `${Crypto.randomBytes(6).readUIntLE(0, 6).toString(36)}.webp`);
    const tmpFileIn = path.join(tmpdir(), `${Crypto.randomBytes(6).readUIntLE(0, 6).toString(36)}.${inputExtension}`);
    const filter = `scale=320:320:flags=lanczos,fps=${fps},pad=0:0:-1:-1:color=white@0.0,split[a][b];[a]palettegen=reserve_transparent=on:transparency_color=ffffff[p];[b][p]paletteuse`;
    try {
        fs.writeFileSync(tmpFileIn, media);

        // Busca la mayor calidad WebP que no supere el límite real de 2 MB.
        let low = 0;
        let high = 100;
        let best = null;

        while (low <= high) {
            const quality = Math.floor((low + high) / 2);
            await runFFmpeg([
                '-i', tmpFileIn,
                '-vcodec', 'libwebp',
                '-quality', String(quality),
                '-compression_level', '6',
                '-vf', filter,
                tmpFileOut
            ]);

            const size = fs.statSync(tmpFileOut).size;
            if (size <= MAX_STICKER_BYTES) {
                best = fs.readFileSync(tmpFileOut);
                low = quality + 1;
            } else {
                high = quality - 1;
            }
        }

        if (!best) {
            throw new Error('No se pudo generar el sticker dentro del límite máximo de 1 MB.');
        }
        return best;
    } finally {
        for (const file of [tmpFileIn, tmpFileOut]) {
            try { fs.unlinkSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
    }
}

async function imageToWebp2(media) {
    const tmpFileOut = path.join(tmpdir(), `${Crypto.randomBytes(6).readUIntLE(0, 6).toString(36)}.webp`);
    const tmpFileIn = path.join(tmpdir(), `${Crypto.randomBytes(6).readUIntLE(0, 6).toString(36)}.jpg`);
    try {
        fs.writeFileSync(tmpFileIn, media);

        // Las fotos son estáticas: una conversión directa evita la búsqueda repetida de calidad.
        const perfiles = [
            { resolucion: 320, calidad: 82 },
            { resolucion: 256, calidad: 68 }
        ];

        for (const perfil of perfiles) {
            await runFFmpeg([
                '-i', tmpFileIn,
                '-frames:v', '1',
                '-vf', `scale=${perfil.resolucion}:${perfil.resolucion}:force_original_aspect_ratio=decrease:flags=fast_bilinear,pad=${perfil.resolucion}:${perfil.resolucion}:(ow-iw)/2:(oh-ih)/2:color=white@0.0,format=yuv420p`,
                '-c:v', 'libwebp',
                '-quality', String(perfil.calidad),
                '-compression_level', '2',
                '-threads', '2',
                '-y', tmpFileOut
            ]);

            const size = fs.statSync(tmpFileOut).size;
            if (size >= 1024 && size <= MAX_STICKER_BYTES) {
                return fs.readFileSync(tmpFileOut);
            }
        }

        throw new Error('No se pudo generar la imagen dentro del límite máximo de 1 MB.');
    } finally {
        for (const file of [tmpFileIn, tmpFileOut]) {
            try { fs.unlinkSync(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
    }
}

async function videoToWebp2(media) {
    return convertToWebpWithinLimit(media, 'mp4', 12);
}

async function writeExifImg2 (media, metadata) {
    let wMedia = await imageToWebp2(media)
    const tmpFileIn = path.join(tmpdir(), `${Crypto.randomBytes(6).readUIntLE(0, 6).toString(36)}.webp`)
    const tmpFileOut = path.join(tmpdir(), `${Crypto.randomBytes(6).readUIntLE(0, 6).toString(36)}.webp`)
    fs.writeFileSync(tmpFileIn, wMedia)

    if (metadata.packname || metadata.author) {
        const img = new webp.Image()
        const json = { "sticker-pack-id": `Esdeath-BOT`, "sticker-pack-name": metadata.packname, "sticker-pack-publisher": metadata.author, "emojis": metadata.categories ? metadata.categories : [""] }
        const exifAttr = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00])
        const jsonBuff = Buffer.from(JSON.stringify(json), "utf-8")
        const exif = Buffer.concat([exifAttr, jsonBuff])
        exif.writeUIntLE(jsonBuff.length, 14, 4)
        await img.load(tmpFileIn)
        fs.unlinkSync(tmpFileIn)
        img.exif = exif
        await img.save(tmpFileOut)
        return tmpFileOut
    }
}

async function writeExifVid2 (media, metadata) {
    let wMedia = await videoToWebp2(media)
    const tmpFileIn = path.join(tmpdir(), `${Crypto.randomBytes(6).readUIntLE(0, 6).toString(36)}.webp`)
    const tmpFileOut = path.join(tmpdir(), `${Crypto.randomBytes(6).readUIntLE(0, 6).toString(36)}.webp`)
    fs.writeFileSync(tmpFileIn, wMedia)

    if (metadata.packname || metadata.author) {
        const img = new webp.Image()
        const json = { "sticker-pack-id": `Esdeath-BOT`, "sticker-pack-name": metadata.packname, "sticker-pack-publisher": metadata.author, "emojis": metadata.categories ? metadata.categories : [""] }
        const exifAttr = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00])
        const jsonBuff = Buffer.from(JSON.stringify(json), "utf-8")
        const exif = Buffer.concat([exifAttr, jsonBuff])
        exif.writeUIntLE(jsonBuff.length, 14, 4)
        await img.load(tmpFileIn)
        fs.unlinkSync(tmpFileIn)
        img.exif = exif
        await img.save(tmpFileOut)
        return tmpFileOut
    }
}

async function writeExif2 (media, metadata) {
    let wMedia = /webp/.test(media.mimetype) ? media.data : /image/.test(media.mimetype) ? await imageToWebp2(media.data) : /video/.test(media.mimetype) ? await videoToWebp2(media.data) : ""
    const tmpFileIn = path.join(tmpdir(), `${Crypto.randomBytes(6).readUIntLE(0, 6).toString(36)}.webp`)
    const tmpFileOut = path.join(tmpdir(), `${Crypto.randomBytes(6).readUIntLE(0, 6).toString(36)}.webp`)
    fs.writeFileSync(tmpFileIn, wMedia)

    if (metadata.packname || metadata.author) {
        const img = new webp.Image()
        const json = { "sticker-pack-id": `Esdeath-BOT`, "sticker-pack-name": metadata.packname, "sticker-pack-publisher": metadata.author, "emojis": metadata.categories ? metadata.categories : [""] }
        const exifAttr = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00])
        const jsonBuff = Buffer.from(JSON.stringify(json), "utf-8")
        const exif = Buffer.concat([exifAttr, jsonBuff])
        exif.writeUIntLE(jsonBuff.length, 14, 4)
        await img.load(tmpFileIn)
        fs.unlinkSync(tmpFileIn)
        img.exif = exif
        await img.save(tmpFileOut)
        return tmpFileOut
    }
}

module.exports = {
imageToWebp2,
videoToWebp2,
writeExifImg2,
writeExifVid2,
writeExif2
};
