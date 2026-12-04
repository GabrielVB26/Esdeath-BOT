'use strict';

const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

function getFFmpegBinary() {
  return process.env.FFMPEG_PATH || process.env.FFmpeg_PATH || 'ffmpeg';
}

async function runFFmpeg(args, options = {}) {
  const binary = getFFmpegBinary();
  try {
    await execFileAsync(binary, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
      timeout: options.timeoutMs || 90000,
      maxBuffer: options.maxBuffer || 8 * 1024 * 1024,
      windowsHide: true
    });
  } catch (error) {
    const detail = (error.stderr || error.message || 'Error desconocido').toString().trim();
    if (error.code === 'ENOENT') {
      throw new Error('FFmpeg no está instalado o no se encuentra en PATH. Instálalo y vuelve a intentarlo.');
    }
    throw new Error(`FFmpeg no pudo procesar el archivo: ${detail}`, { cause: error });
  }
}

module.exports = { runFFmpeg };
