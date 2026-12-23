'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
const adapter = fs.readFileSync(path.join(root, 'esdeath-apply-restart-adapter.cjs'), 'utf8');
const updaterStart = source.indexOf('async function actualizarDesdeGitHub()');
const updaterEnd = source.indexOf('// Los comandos también pueden escribirse', updaterStart);
assert.ok(updaterStart >= 0 && updaterEnd > updaterStart, 'Debe existir el bloque completo de actualización.');
const updater = source.slice(updaterStart, updaterEnd);
const stages = [
  "const textoCarga = () => '❄️ Buscando actualizaciones...",
  "await editarMensajeCarga('☑️ *ESDEATH-BOT ESTÁ AL DÍA*",
  "await editarMensajeCarga('❄️ *Actualización disponible.*",
  "await editarMensajeCarga('❄️ *Aplicando actualización...*",
  "await editarMensajeCarga('✅ Actualización aplicada correctamente.",
  'const resultadoReinicio = await solicitarReinicioEsdeath()'
];
let previous = -1;
for (const stage of stages) {
  const at = updater.indexOf(stage);
  assert.ok(at > previous, `Etapa ausente o fuera de orden: ${stage}`);
  previous = at;
}
assert.match(updater, /mensajeCarga = await sock\.sendMessage\(from, \{ text: textoCarga\(\) \}/,
  'La comprobación debe crear un único mensaje inicial.');
assert.match(updater, /await editarMensajeCarga\(/,
  'Los estados deben editar el mensaje inicial.');
assert.match(updater, /chat: from,[\s\S]*?text: '❄️ \*ESDEATH-BOT\*[\s\S]*?Actualización completada\./,
  'La confirmación final debe guardar el mismo grupo de la solicitud.');
assert.match(source, /else if \(connection === "open"\)[\s\S]*?sock\.sendMessage\(aviso\.chat, \{ text: aviso\.text, edit: aviso\.messageKey \}\)/,
  'La confirmación final solo se envía después de connection=open.');
assert.doesNotMatch(updater, /await sock\.sendMessage\(from, \{ text: textoError \}\)/,
  'Los errores del reinicio no deben crear un segundo mensaje.');
assert.doesNotMatch(updater, /Bot-Hosting aceptó la solicitud\. Estoy esperando/,
  'No debe enviarse un mensaje adicional para el estado pendiente.');
assert.match(adapter, /require\('\.\/esdeath-apply-update-flow\.cjs'\)/,
  'Los cambios locales deben reaplicarse después de descargar el código remoto.');
assert.match(source, /'esdeath-apply-update-flow\.cjs'/,
  'El adaptador de flujo debe conservarse durante .update.');
console.log('OK: .update mantiene un solo mensaje editable, avisa antes del reinicio y confirma en el mismo grupo tras reconectar.');
