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
assert.match(updater, /chat:\s*from,[\s\S]*?sendNewMessage:\s*true,[\s\S]*?text:\s*['"`][\s\S]*?ACTUALIZACIÓN COMPLETA/i,
  'La confirmación final debe guardarse como mensaje nuevo para el mismo grupo.');
const connectionOpen = source.indexOf('connection === "open"');
const avisoStart = source.indexOf('const avisoReinicioPath', connectionOpen);
const avisoEnd = source.indexOf('// Recuperar trabajos después de estabilizar', avisoStart);
assert.ok(connectionOpen >= 0 && avisoStart > connectionOpen && avisoEnd > avisoStart,
  'El aviso de reinicio debe procesarse dentro del evento connection=open.');
const avisoBlock = source.slice(avisoStart, avisoEnd);
const nuevaConfirmacion = avisoBlock.indexOf('sendNewMessage === true');
assert.ok(nuevaConfirmacion >= 0 &&
  avisoBlock.indexOf('sock.sendMessage(aviso.chat, { text: aviso.text })', nuevaConfirmacion) > nuevaConfirmacion,
  'La confirmación de .actualizar debe enviarse como mensaje independiente tras connection=open.');
const siguienteRama = avisoBlock.indexOf('} else if', nuevaConfirmacion);
const ramaConfirmacion = avisoBlock.slice(nuevaConfirmacion, siguienteRama < 0 ? avisoBlock.length : siguienteRama);
assert.doesNotMatch(
  ramaConfirmacion,
  /sock\.sendMessage\(aviso\.chat, \{ text: aviso\.text, edit:/,
  'La confirmación de .actualizar no debe editar el mensaje anterior.'
);
assert.match(source, /else if \(aviso\?\.chat && aviso\?\.text && aviso\?\.messageKey\)[\s\S]*?edit: aviso\.messageKey/,
  'El reinicio manual debe conservar su comportamiento de edición.');
assert.doesNotMatch(updater, /await sock\.sendMessage\(from, \{ text: textoError \}\)/,
  'Los errores del reinicio no deben crear un segundo mensaje.');
assert.doesNotMatch(updater, /Bot-Hosting aceptó la solicitud\. Estoy esperando/,
  'No debe enviarse un mensaje adicional para el estado pendiente.');
assert.ok(adapter.includes("require('./esdeath-apply-update-flow.cjs')"),
  'Los cambios locales deben reaplicarse después de descargar el código remoto.');
assert.ok(source.includes("'esdeath-apply-update-flow.cjs'"),
  'El adaptador de flujo debe conservarse durante .update.');
console.log('OK: .update mantiene un solo mensaje editable, avisa antes del reinicio y confirma en el mismo grupo tras reconectar.');
