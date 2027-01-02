'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('index.js');
const adapter = read('esdeath-apply-restart-adapter.cjs');
const updateFlowAdapter = read('esdeath-apply-update-flow.cjs');

const start = source.indexOf('async function actualizarDesdeGitHub()');
const end = source.indexOf('// Los comandos también pueden escribirse', start);
assert.ok(start >= 0 && end > start, 'Debe existir el bloque completo de actualización.');
const updater = source.slice(start, end);

const stages = [
  /let textoCargaActual\s*=\s*['"\`][^'"\`]*(?:buscando|actualiz)/i,
  /mensajeCarga\s*=\s*await sock\.sendMessage\(from,\s*\{\s*text:\s*textoCarga\(\)\s*\}/,
  /await editarMensajeCarga\(['"\`][^'"\`]*(?:actualiz|preparando|cambios)/i,
  /await editarMensajeCarga\(['"\`][^'"\`]*(?:instalad|completad)/i,
  /await editarMensajeCarga\(['"\`][^'"\`]*reinici/i,
  /reinicioProgramado\s*=\s*true/
];
let previous = -1;
for (const stage of stages) {
  const match = stage.exec(updater);
  assert.ok(match && match.index > previous, 'Etapa de actualización ausente o fuera de orden: ' + stage);
  previous = match.index;
}

const updateConditionAnchor = /if \(local && local === remoto(?:\s*&&\s*[^)]*)?\) \{[\s\S]*?return;\s*\}/;
assert.match(source, updateConditionAnchor,
  'La comprobación de versión debe admitir condiciones adicionales de sincronización.');
assert.ok(updateFlowAdapter.includes(String.raw`remoto(?:\s*&&\s*[^)]*)?`),
  'El adaptador debe reconocer la condición ampliada de versión.');

assert.ok(updateFlowAdapter.includes('Se omitió el estado opcional de actualización disponible'),
  'La ausencia de un estado informativo no debe cancelar la instalación.');
assert.ok(updateFlowAdapter.includes('ESDEATH_IGNORE_INDEX_RELOAD_UNTIL'),
  'El adaptador debe proteger el monitor durante una restauración.');
assert.ok(updater.includes('globalThis.__ESDEATH_IGNORE_INDEX_RELOAD_UNTIL = Date.now() + 60000'),
  'Un fallo de actualización debe proteger el proceso mientras se restaura index.js.');
const watcherStart = source.indexOf("fs.watchFile('./index.js'");
const watcher = source.slice(watcherStart);
assert.ok(watcherStart >= 0 && watcher.includes('Date.now() < (globalThis.__ESDEATH_IGNORE_INDEX_RELOAD_UNTIL || 0)'),
  'El monitor no debe apagar el bot por el cambio controlado de una restauración.');
assert.ok(source.includes('if (globalThis.__ESDEATH_UPDATE_IN_PROGRESS) return;'),
  'Los mensajes entrantes deben conservar su protección de mantenimiento habitual.');
assert.ok(!updateFlowAdapter.includes('No encontré la comprobación de versión para insertar el estado de actualización disponible.'),
  'La inserción opcional del estado no debe lanzar un error fatal.');

assert.ok(updater.includes('const tiempoMinimoEstado = 5000'));
assert.ok(updater.includes('Date.now() - ultimoCambioEstado'));
assert.ok(updater.includes('await esperar(restanteEstado)'));
assert.ok(updater.includes('}, 5000);'));
assert.ok(updater.includes('local && local === remoto && !dependenciasCambiaron && !helpersCambiaron'));
assert.ok(updater.includes("'.esdeath-dependencies-hash'"));
assert.ok(updater.includes('helpersCambiaron') && updater.includes('hashDependenciasInstaladas'));
assert.ok(updater.includes("if (elemento === 'Grupo') continue"));
assert.ok(!updater.includes('for (const sub of fs.readdirSync(grupoDir))'));
assert.ok(!updater.includes('Bot-Hosting aceptó la solicitud. Estoy esperando'));

assert.match(updater, /chat:\s*from,[\s\S]*?sendNewMessage:\s*true,[\s\S]*?text:\s*['"\`][\s\S]*?ACTUALIZACIÓN COMPLETA/i);
assert.match(source, /else if \(aviso\?\.chat && aviso\?\.text && aviso\?\.sendNewMessage === true\)[\s\S]*?sock\.sendMessage\(aviso\.chat, \{ text: aviso\.text \}\)/);
assert.match(source, /else if \(aviso\?\.chat && aviso\?\.text && aviso\?\.messageKey\)[\s\S]*?edit: aviso\.messageKey/);

// El aviso de error se valida en el adaptador de reinicio, no en .actualizar.
assert.ok(adapter.includes('if (!resultadoReinicio.ok)'));
assert.ok(adapter.includes("[REINICIO] No se pudo completar la solicitud:"));
assert.ok(adapter.includes("require('./esdeath-apply-update-flow.cjs')"));

assert.ok(adapter.includes("fs.unwatchFile('./index.js')"),
  'El adaptador debe reemplazar el watcher antiguo del proceso que ya está en ejecución.');
assert.ok(adapter.includes('globalThis.__ESDEATH_IGNORE_INDEX_RELOAD_UNTIL = Date.now() + 60000'),
  'El watcher en memoria debe recibir protección antes de modificar index.js.');
assert.ok(adapter.includes('Date.now() < (globalThis.__ESDEATH_IGNORE_INDEX_RELOAD_UNTIL || 0)'),
  'El watcher en memoria debe ignorar el cambio provocado por un rollback.');

const preserveStart = updater.indexOf('const preservar = new Set([');
const preserveEnd = updater.indexOf(']);', preserveStart);
assert.ok(preserveStart >= 0 && preserveEnd > preserveStart);
assert.doesNotMatch(updater.slice(preserveStart, preserveEnd),
  /esdeath-restart-manager|esdeath-apply-restart-adapter|esdeath-apply-update-flow/);

const cleanupStart = updater.indexOf('const limpiarCodigoActual');
const cleanupEnd = updater.indexOf('const copiarCheckout', cleanupStart);
assert.ok(cleanupStart >= 0 && cleanupEnd > cleanupStart);
assert.doesNotMatch(updater.slice(cleanupStart, cleanupEnd),
  /nombre === 'esdeath-restart-manager|nombre === 'esdeath-apply-restart-adapter|nombre === 'esdeath-apply-update-flow/);

console.log('OK: UPDATE-FLOW-CHECK v2: estados, reinicio, confirmación y sincronización verificados.');
