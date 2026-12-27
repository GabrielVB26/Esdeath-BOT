'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { convertirYEnviar } = require('../fuction/sticker/media-convert.cjs');

function ejecutar(bin, args) {
  const result = spawnSync(bin, args, { encoding: 'utf8', timeout: 60000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${bin}: ${result.stderr || result.stdout}`);
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'esdeath-media-test-'));
  try {
    const videoPath = path.join(dir, 'video.mp4');
    const webpPath = path.join(dir, 'sticker.webp');
    const audioPath = path.join(dir, 'sound.ogg');
    ejecutar(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000',
      '-t', '2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', videoPath
    ]);
    ejecutar(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y', '-i', videoPath,
      '-t', '2', '-an', '-vf', 'fps=10', '-c:v', 'libwebp_anim', '-loop', '0', '-q:v', '55', webpPath
    ]);
    ejecutar(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y', '-i', videoPath,
      '-vn', '-c:a', 'libopus', '-b:a', '48k', audioPath
    ]);

    const files = {
      video: fs.readFileSync(videoPath),
      sticker: fs.readFileSync(webpPath),
      audio: fs.readFileSync(audioPath)
    };
    const sent = [];
    const sock = { async sendMessage(_jid, payload) { sent.push(payload); } };
    const getFileBuffer = async (media, type) => {
      if (type === 'video') return Buffer.from(files.video);
      if (type === 'sticker') return Buffer.from(files.sticker);
      if (type === 'audio') return Buffer.from(files.audio);
      throw new Error(`Tipo inesperado: ${type}`);
    };

    await convertirYEnviar({ tipo: 'tomp3', quotedMessage: { videoMessage: {} }, getFileBuffer, sock, chatJid: 'test@s.whatsapp.net' });
    assert.strictEqual(sent.at(-1)?.audio?.length > 0, true, '.tomp3 debe enviar un mensaje de audio.');
    assert.strictEqual(sent.at(-1)?.document, undefined, '.tomp3 no debe enviarse como documento.');
    assert.strictEqual(sent.at(-1)?.mimetype, 'audio/mpeg');
    assert.strictEqual(sent.at(-1)?.ptt, false, '.tomp3 debe ser audio normal, no nota de voz.');

    const stickerWithAudio = { isAnimated: true, audioMessage: { url: 'https://example.invalid/audio.ogg', mimetype: 'audio/ogg; codecs=opus', mediaKey: Buffer.from([1, 2, 3]) } };
    const quotedSoundMessage = { audioStickerMessage: { message: { stickerMessage: stickerWithAudio } } };
    const quotedWAMessage = { key: { id: 'sound-sticker-test', remoteJid: 'test@s.whatsapp.net' }, message: quotedSoundMessage };
    const baileys = { async downloadMediaMessage(_message, _type) {
      return Buffer.from(_message.message.stickerMessage ? files.sticker : files.audio);
    } };
    await convertirYEnviar({ tipo: 'tomp3', quotedMessage: quotedSoundMessage, quotedWAMessage, baileys, getFileBuffer, sock, chatJid: 'test@s.whatsapp.net' });
    assert.strictEqual(sent.at(-1)?.mimetype, 'audio/mpeg', '.tomp3 debe extraer el sidecar de audio del sticker.');

    let tieneWebpmux = true;
    try { require('node-webpmux'); } catch { tieneWebpmux = false; }
    if (tieneWebpmux) {
      await convertirYEnviar({ tipo: 'tomp4', quotedMessage: quotedSoundMessage, quotedWAMessage, baileys, getFileBuffer, sock, chatJid: 'test@s.whatsapp.net' });
      assert.strictEqual(sent.at(-1)?.mimetype, 'video/mp4', '.tomp4 debe enviar MP4.');
      assert.strictEqual(sent.at(-1)?.video?.length > 0, true);
      const mp4Path = path.join(dir, 'resultado.mp4');
      fs.writeFileSync(mp4Path, sent.at(-1).video);
      const probe = spawnSync(process.env.FFPROBE_PATH || 'ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', mp4Path], { encoding: 'utf8' });
      assert.strictEqual(probe.status, 0, 'FFprobe debe poder leer el MP4 generado.');
      assert.match(probe.stdout, /audio/, '.tomp4 debe conservar la pista de audio del sticker.');
    }

    console.log(`OK: conversiones reales locales .tomp3 (vídeo y sticker sonoro) con FFmpeg/FFprobe${tieneWebpmux ? ' y .tomp4 con node-webpmux' : '; .tomp4 omitido porque node-webpmux no está instalado en este entorno'}; envío simulado sin WhatsApp.`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error?.stack || error);
  process.exitCode = 1;
});
