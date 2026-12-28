'use strict';

const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
const adapter = fs.readFileSync(path.join(root, 'esdeath-apply-restart-adapter.cjs'), 'utf8');
const restartManager = fs.readFileSync(path.join(root, 'esdeath-restart-manager.cjs'), 'utf8');
const restartAdapter = fs.readFileSync(path.join(root, 'esdeath-apply-restart-adapter.cjs'), 'utf8');

const start = index.indexOf('async function actualizarDesdeGitHub()');
const end = index.indexOf('// Los comandos también pueden escribirse', start);
if (start < 0 || end < 0) throw new Error('No se encontró el bloque completo del actualizador.');
const updater = index.slice(start, end);
const calls = updater.match(/solicitarReinicioEsdeath\(\)/g) || [];
if (calls.length !== 1) throw new Error(`.update debe solicitar un solo reinicio; se encontraron ${calls.length}.`);
if (updater.indexOf('solicitarReinicioEsdeath()') < updater.indexOf('} finally {')) {
  throw new Error('El reinicio de .update debe ejecutarse después de liberar el bloqueo y los temporales.');
}

const patternStart = adapter.indexOf('const updaterPattern =');
const patternEnd = adapter.indexOf('const restartPattern =', patternStart);
if (patternStart < 0 || patternEnd < 0) throw new Error('No se encontró la adaptación del actualizador.');
const updaterAdapter = adapter.slice(patternStart, patternEnd);
if (updaterAdapter.includes('const resultadoReinicio = await solicitarReinicioEsdeath();')) {
  throw new Error('El adaptador no debe insertar una solicitud anticipada de reinicio.');
}
if (!updaterAdapter.includes('reinicioProgramado = true;')) {
  throw new Error('El adaptador debe conservar el reinicio único después de la limpieza.');
}

if (!updater.includes('intentoDescarga <= 2')) {
  throw new Error('.update debe reintentar una descarga de GitHub interrumpida.');
}
if (!restartManager.includes("data.state !== 'running'") || !restartManager.includes('waitSeconds: 30')) {
  throw new Error('El reinicio en Bot-Hosting debe comprobar el estado final del despliegue y dar margen a su estabilización.');
}


if (!restartAdapter.includes("'.esdeath-update-pending-commit'), remoto")) {
  throw new Error('.update no debe confirmar el commit remoto antes de reiniciar.');
}
if (!restartAdapter.includes('const marcadorPendientePath') || !restartAdapter.includes("connection === \\"open\\"")) {
  throw new Error('La versión pendiente debe confirmarse solo después de reconectar WhatsApp.');
}
if (!restartAdapter.includes("'.esdeath-update-pending-commit'")) {
  throw new Error('El archivo de versión pendiente debe conservarse durante el reemplazo de archivos.');
}

console.log('OK: .update reintenta descargas y verifica que Bot-Hosting deje el despliegue en ejecución.');
