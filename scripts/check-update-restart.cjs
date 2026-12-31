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

const fullCheckPath = path.join(root, 'scripts', 'check-update-installation.cjs');
if (!fs.existsSync(fullCheckPath)) {
  throw new Error('.update debe incluir la verificación completa de instalación.');
}
const fullCheckCall = updater.indexOf('check-update-installation.cjs');
const pendingMarkerWrite = updater.indexOf("fs.writeFileSync(path.join(cwd, '.esdeath-update-pending-commit')");
const restartAuthorization = updater.indexOf('reinicioProgramado = true;');
if (fullCheckCall < 0 || pendingMarkerWrite < fullCheckCall || restartAuthorization < pendingMarkerWrite) {
  throw new Error('La instalación completa debe verificarse antes de guardar la versión pendiente y autorizar el reinicio.');
}
if (!restartManager.includes("data.state === 'offline'") || !restartManager.includes("action: 'start'") || !restartManager.includes("resultadoFinal.state !== 'running'") || !restartManager.includes('waitSeconds: 30')) {
  throw new Error('El reinicio en Bot-Hosting debe comprobar el estado final del despliegue y dar margen a su estabilización.');
}


if (!restartAdapter.includes("'.esdeath-update-pending-commit'), remoto")) {
  throw new Error('.update no debe confirmar el commit remoto antes de reiniciar.');
}
if (!restartAdapter.includes('const marcadorPendientePath') || !restartAdapter.includes('connection === "open"')) {
  throw new Error('La versión pendiente debe confirmarse solo después de reconectar WhatsApp.');
}
if (!restartAdapter.includes("'.esdeath-update-pending-commit'")) {
  throw new Error('El archivo de versión pendiente debe conservarse durante el reemplazo de archivos.');
}


const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const startScript = fs.readFileSync(path.join(root, 'start.sh'), 'utf8');

// Bot-Hosting: la API debe tener prioridad y nunca debe intentar execve local.
const hostingBranch = restartManager.indexOf('if (esBotHosting)');
const supervisorBranch = restartManager.indexOf("if (env.ESDEATH_SUPERVISOR === '1')");
const termuxBranch = restartManager.indexOf('const esTermux = Boolean(');
if (hostingBranch < 0 || supervisorBranch < 0 || termuxBranch < 0 ||
    !(hostingBranch < supervisorBranch && supervisorBranch < termuxBranch)) {
  throw new Error('El enrutamiento de reinicio debe priorizar Bot-Hosting, luego el supervisor y finalmente Termux directo.');
}

// Termux directo: reemplazar el proceso actual conserva la terminal y evita
// dejar procesos huérfanos. El runtime declarado debe incluir execve.
const termuxCode = restartManager.slice(termuxBranch);
if (!termuxCode.includes("env.TERMUX_VERSION") ||
    !termuxCode.includes("env.PREFIX || '').includes('/com.termux/')") ||
    !termuxCode.includes('typeof process.execve !== \'function\'') ||
    !termuxCode.includes('process.execve(process.execPath, argumentos, { ...env })') ||
    !termuxCode.includes('process.argv.slice(1)')) {
  throw new Error('El reinicio directo de Termux debe detectar su entorno y reemplazar el mismo proceso mediante execve.');
}
if (!String(packageJson.engines?.node || '').startsWith('>=22.')) {
  throw new Error('La versión mínima de Node.js debe estar declarada para incluir el soporte requerido por execve.');
}

// Si se inicia con start.sh, el supervisor debe reiniciar al recibir código 0.
if (!startScript.includes('export ESDEATH_SUPERVISOR=1') ||
    !startScript.includes('node index.js') ||
    !startScript.includes('if [ "$code" -eq 0 ]')) {
  throw new Error('El modo start.sh debe activar el supervisor y reiniciar tras una salida controlada.');
}

console.log('OK: .update contempla Bot-Hosting, Termux directo y start.sh; además verifica la confirmación tras reconectar WhatsApp.');
