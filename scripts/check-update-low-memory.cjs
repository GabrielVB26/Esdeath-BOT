'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
const start = index.indexOf('async function actualizarDesdeGitHub()');
const end = index.indexOf('// Los comandos también pueden escribirse', start);
if (start < 0 || end < 0) throw new Error('No se encontró el actualizador.');
const updater = index.slice(start, end);
const llamadaNpm = updater.includes("await ejecutarComando('npm',");
if (llamadaNpm && (!updater.includes('if (dependenciasCambiaron)') ||
    !updater.includes('nodeModulesBackupPath') ||
    !updater.includes("'--maxsockets=1'"))) {
  throw new Error('Las dependencias solo pueden sincronizarse si cambian los manifiestos y con respaldo recuperable.');
}
if (!updater.includes("nombre === 'node_modules'") || !updater.includes("rel === 'node_modules'")) throw new Error('Debe conservar node_modules al reemplazar los archivos del repositorio.');
if (updater.includes('nodeModulesStagingPath') || updater.includes('nodeModulesAnteriorPath')) throw new Error('No debe intercambiar carpetas de dependencias.');
if (!updater.includes("['clone', '--depth', '1'")) throw new Error('Debe usar clon superficial.');
if (!updater.includes("['rev-parse', 'HEAD']")) throw new Error('Falta verificar el commit descargado.');
if (updater.includes('codeload.github.com') || updater.includes('source.tar.gz')) throw new Error('No debe usar codeload/tarball.');
if (!updater.includes('prepararActualizacion()') || !updater.includes('esperarTrabajoActivo')) throw new Error('Debe preparar la cola y esperar el trabajo activo.');
if (!updater.includes('estadoColaPersistida') || !updater.includes('persistentes')) throw new Error('Debe conservar trabajos persistentes pendientes.');
if (!updater.includes('textoCargaActual') || !updater.includes('editarMensajeCarga')) throw new Error('Debe mantener estados de actualización editables.');
if (!updater.includes('copiarCheckout()') || !updater.includes('limpiarCodigoActual()')) throw new Error('Debe reemplazar el código local por el contenido del repositorio.');
if (!updater.includes('validarSintaxis(checkoutDir)')) throw new Error('Debe validar el checkout descargado antes de considerarlo instalado.');
if (!updater.includes('copiarRespaldoActualizable(cwd, backupDir)')) throw new Error('El respaldo no debe duplicar node_modules ni los datos locales preservados.');
if (!updater.includes("'.esdeath-update-pending-commit'")) throw new Error('Debe conservar la versión pendiente hasta reconectar WhatsApp.');
if (!updater.includes('helpersCambiaron') || !updater.includes('hashDependenciasInstaladas')) {
  throw new Error('Debe detectar helpers antiguos y dependencias todavía no sincronizadas aunque el commit coincida.');
}
if (!updater.includes("'.esdeath-dependencies-hash'")) {
  throw new Error('Debe conservar el marcador de dependencias instaladas.');
}
console.log('OK: .update conserva node_modules y solo sincroniza dependencias si cambian los manifiestos, con recuperación.');
