'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('index.js');
const adapter = read('esdeath-apply-restart-adapter.cjs');
const updaterStart = source.indexOf('async function actualizarDesdeGitHub()');
const updaterEnd = source.indexOf('// Los comandos también pueden escribirse', updaterStart);
assert.ok(updaterStart >= 0 && updaterEnd > updaterStart, 'Debe existir el bloque completo de actualización.');
const updater = source.slice(updaterStart, updaterEnd);
const updateBlock = updater;

// Validar la estructura del flujo, no frases, emojis ni textos estéticos concretos.
const stages = [
  /let textoCargaActual\s*=\s*['"`][^'"`]*(?:buscando|actualiz)/i,
  /mensajeCarga\s*=\s*await sock\.sendMessage\(from,\s*\{\s*text:\s*textoCarga\(\)\s*\}/,
  /await editarMensajeCarga\(['"`][^'"`]*(?:actualiz|preparando|cambios)/i,
  /await editarMensajeCarga\(['"`][^'"`]*(?:instalad|completad)/i,
  /await editarMensajeCarga\(['"`][^'"`]*reinici/i,
  /reinicioProgramado\s*=\s*true/
];
let previous = -1;
for (const stage of stages) {
  const match = stage.exec(updater);
  assert.ok(match && match.index > previous, 'Etapa de actualización ausente o fuera de orden: ' + stage);
  previous = match.index;
}
assert.match(updater, /await editarMensajeCarga\(/,
  'Los estados deben editar el mensaje inicial.');
assert.match(updater, /chat:\s*from,[\s\S]*?sendNewMessage:\s*true,[\s\S]*?text:\s*['"`][\s\S]*?ACTUALIZACIÓN COMPLETA/i,
  'La confirmación final debe guardarse como mensaje nuevo para el mismo grupo.');
assert.match(source, /else if \(aviso\?\.chat && aviso\?\.text && aviso\?\.sendNewMessage === true\)[\s\S]*?sock\.sendMessage\(aviso\.chat, \{ text: aviso\.text \}\)/,
  'La confirmación de .actualizar debe enviarse como mensaje independiente tras connection=open.');
assert.match(source, /else if \(aviso\?\.chat && aviso\?\.text && aviso\?\.messageKey\)[\s\S]*?edit: aviso\.messageKey/,
  'El reinicio manual debe conservar su comportamiento de edición.');
assert.match(adapter, /if \(!resultadoReinicio\.ok\)[\s\S]*?console\.error\('\[REINICIO\] No se pudo completar la solicitud:'/,
  'El adaptador debe registrar los errores reales de solicitud de reinicio sin exigir una estructura antigua en el bloque de actualización.');
assert.doesNotMatch(updater, /Bot-Hosting aceptó la solicitud\. Estoy esperando/,
  'No debe enviarse un mensaje adicional para el estado pendiente.');
assert.ok(adapter.includes("require('./esdeath-apply-update-flow.cjs')"),
  'Los cambios locales deben reaplicarse después de descargar el código remoto.');
assert.ok(updateBlock.includes('require(adaptadorReinicioPath)'),
  'El adaptador actualizado debe reaplicarse después de copiar los archivos del repositorio.');
const preserveStart = updateBlock.indexOf('const preservar = new Set([');
const preserveEnd = updateBlock.indexOf(']);', preserveStart);
const preserveBlock = updateBlock.slice(preserveStart, preserveEnd);
assert.ok(preserveStart >= 0 && preserveEnd > preserveStart);
assert.doesNotMatch(preserveBlock, /esdeath-restart-manager|esdeath-apply-restart-adapter|esdeath-apply-update-flow/);
const cleanupStart = updateBlock.indexOf('const limpiarCodigoActual');
const cleanupEnd = updateBlock.indexOf('const copiarCheckout', cleanupStart);
const cleanupBlock = updateBlock.slice(cleanupStart, cleanupEnd);
assert.doesNotMatch(cleanupBlock, /nombre === 'esdeath-restart-manager|nombre === 'esdeath-apply-restart-adapter|nombre === 'esdeath-apply-update-flow/,
  'Los helpers deben reemplazarse con los archivos actuales del repositorio.');

console.log('OK: .update mantiene un solo mensaje editable, avisa antes del reinicio y confirma en el mismo grupo tras reconectar.');


const updateStart = source.indexOf('async function actualizarDesdeGitHub()');
const updateEnd = source.indexOf('// Los comandos también pueden escribirse', updateStart);
assert.ok(updateBlock.includes('const tiempoMinimoEstado = 5000'));
assert.ok(updateBlock.includes('Date.now() - ultimoCambioEstado'));
assert.ok(updateBlock.includes('await esperar(restanteEstado)'));
assert.ok(updateBlock.includes('}, 5000);'));
assert.ok(updateBlock.includes('local && local === remoto && !dependenciasCambiaron && !helpersCambiaron'),
  'Un commit ya marcado no debe impedir sincronizar helpers o dependencias que quedaron pendientes.');
assert.ok(updateBlock.includes("'.esdeath-dependencies-hash'"),
  'El estado de dependencias instaladas debe sobrevivir a futuras actualizaciones.');

assert.ok(updateBlock.includes('ultimoCambioEstado = Date.now();'));
assert.ok(updateBlock.includes("if (elemento === 'Grupo') continue"));
assert.ok(!updateBlock.includes('for (const sub of fs.readdirSync(grupoDir))'));
console.log('OK: .update conserva íntegra settings/Grupo y separa los cambios de estado por al menos 5 segundos.');
