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
assert.match(updater, /chat:\s*from,[\s\S]*?messageKey:\s*mensajeCarga\.key,[\s\S]*?text:\s*['"`][\s\S]*?ACTUALIZACIÓN COMPLETA/i,
  'La confirmación final debe guardarse para el mismo grupo y mensaje.');
assert.match(source, /else if \(connection === "open"\)[\s\S]*?sock\.sendMessage\(aviso\.chat, \{ text: aviso\.text, edit: aviso\.messageKey \}\)/,
  'La confirmación final solo se envía después de connection=open.');
assert.doesNotMatch(updater, /await sock\.sendMessage\(from, \{ text: textoError \}\)/,
  'Los errores del reinicio no deben crear un segundo mensaje.');
assert.doesNotMatch(updater, /Bot-Hosting aceptó la solicitud\. Estoy esperando/,
  'No debe enviarse un mensaje adicional para el estado pendiente.');
assert.ok(adapter.includes("require('./esdeath-apply-update-flow.cjs')"),
  'Los cambios locales deben reaplicarse después de descargar el código remoto.');
assert.ok(source.includes("'esdeath-apply-update-flow.cjs'"),
  'El adaptador de flujo debe conservarse durante .update.');
console.log('OK: .update mantiene un solo mensaje editable, avisa antes del reinicio y confirma en el mismo grupo tras reconectar.');
