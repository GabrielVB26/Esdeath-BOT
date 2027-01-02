'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('index.js');
const adapter = read('esdeath-apply-restart-adapter.cjs');

const start = source.indexOf('async function actualizarDesdeGitHub()');
const end = source.indexOf('// Los comandos también pueden escribirse', start);
assert.ok(start >= 0 && end > start, 'Debe existir el bloque completo de actualización.');
const updater = source.slice(start, end);

// Los estados deben conservar su orden y permitir leer cada mensaje.
const stages = [
  /let textoCargaActual\\s*=\\s*['"`][^'"`]*(?:buscando|actualiz)/i,
  /mensajeCarga\\s*=\\s*await sock\\.sendMessage\\(from,\\s*\\{\\s*text:\\s*textoCarga\\(\\)\\s*\\}/,
  /await editarMensajeCarga\\(['"`][^'"`]*(?:actualiz|preparando|cambios)/i,
  /await editarMensajeCarga\\(['"`][^'"`]*(?:instalad|completad)/i,
  /await editarMensajeCarga\\(['"`][^'"`]*reinici/i,
  /reinicioProgramado\\s*=\\s*true/
];
let previous = -1;
for (const stage of stages) {
  const match = stage.exec(updater);
  assert.ok(match && match.index > previous, 'Etapa de actualización ausente o fuera de orden: ' + stage);
  previous = match.index;
}

assert.ok(updater.includes('const tiempoMinimoEstado = 5000'));
assert.ok(updater.includes('Date.now() - ultimoCambioEstado'));
assert.ok(updater.includes('await esperar(restanteEstado)'));
assert.ok(updater.includes('}, 5000);'));
assert.ok(updater.includes('local && local === remoto && !dependenciasCambiaron && !helpersCambiaron'),
  'Un commit ya marcado no debe impedir completar la sincronización pendiente.');
assert.ok(updater.includes("'.esdeath-dependencies-hash'"),
  'Debe conservar el marcador de dependencias instaladas.');
assert.ok(updater.includes('helpersCambiaron') && updater.includes('hashDependenciasInstaladas'),
  'Debe detectar helpers y dependencias pendientes de una actualización antigua.');
assert.ok(updater.includes("if (elemento === 'Grupo') continue"));
assert.ok(!updater.includes('for (const sub of fs.readdirSync(grupoDir))'));
assert.ok(!updater.includes('Bot-Hosting aceptó la solicitud. Estoy esperando'));

assert.match(updater, /chat:\\s*from,[\\s\\S]*?sendNewMessage:\\s*true,[\\s\\S]*?text:\\s*['"`][\\s\\S]*?ACTUALIZACIÓN COMPLETA/i,
  'La confirmación final debe guardarse para el mismo grupo.');
assert.match(source, /else if \\(aviso\\?\\.chat && aviso\\?\\.text && aviso\\?\\.sendNewMessage === true\\)[\\s\\S]*?sock\\.sendMessage\\(aviso\\.chat, \\{ text: aviso\\.text \\}\\)/,
  'La confirmación debe enviarse tras recuperar WhatsApp.');
assert.match(source, /else if \\(aviso\\?\\.chat && aviso\\?\\.text && aviso\\?\\.messageKey\\)[\\s\\S]*?edit: aviso\\.messageKey/,
  'El reinicio manual debe conservar la edición de su mensaje original.');

// La condición de error pertenece al adaptador de reinicio, no al bloque .actualizar.
assert.match(adapter, /if \\(!resultadoReinicio\\.ok\\)[\\s\\S]*?console\\.error\\(\\'[[]REINICIO[]] No se pudo completar la solicitud:'/,
  'El adaptador debe registrar los errores reales cuando falla una solicitud de reinicio.');
assert.ok(adapter.includes("require('./esdeath-apply-update-flow.cjs')"));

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
