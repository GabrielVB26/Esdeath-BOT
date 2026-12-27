'use strict';
const { spawn } = require('child_process');
const { registrarProceso } = require('../sticker/process-registry.cjs');
function getFFmpegBinary() { return process.env.FFMPEG_PATH || process.env.FFmpeg_PATH || 'ffmpeg'; }
function runFFmpeg(args, options = {}) {
  return new Promise((resolve, reject) => {
    const binary = getFFmpegBinary();
    const child = registrarProceso(spawn(binary, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-threads', '1', ...args], {
      stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true
    }));
    let stderr = '', spawnError = null, timedOut = false, killTimer;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill('SIGTERM'); } catch {}
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) { try { child.kill('SIGKILL'); } catch {} }
      }, 1200);
      killTimer.unref?.();
    }, options.timeoutMs || 90000);
    child.stderr.on('data', chunk => { if (stderr.length < 8000) stderr += chunk.toString().slice(0, 8000 - stderr.length); });
    child.once('error', error => { spawnError = error; });
    child.once('close', code => {
      clearTimeout(timer); if (killTimer) clearTimeout(killTimer);
      if (timedOut) return reject(new Error('FFmpeg superó el tiempo permitido y terminó de cerrarse antes de liberar la cola.'));
      if (spawnError) return reject(spawnError.code === 'ENOENT'
        ? new Error('FFmpeg no está instalado o no se encuentra en PATH. Instálalo y vuelve a intentarlo.')
        : new Error(`No se pudo iniciar FFmpeg: ${spawnError.message}`));
      if (code === 0) return resolve();
      reject(new Error(`FFmpeg no pudo procesar el archivo: ${stderr.trim().slice(-2000) || `código ${code}`}`));
    });
  });
}

module.exports = { runFFmpeg };
