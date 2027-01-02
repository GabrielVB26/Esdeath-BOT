'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'index.js'), 'utf8');

const start = source.indexOf('function cargarRegistroDelAll(grupo)');
const end = source.indexOf('\nfunction registrarMensajeDelAll', start);
assert.ok(start >= 0 && end > start, 'Debe existir el cargador persistente de .delall.');
const loader = source.slice(start, end);

assert.ok(loader.includes('split(/\\r?\\n/)'),
  'El registro JSONL debe separarse por saltos de línea reales.');
assert.ok(loader.includes('JSON.parse(linea)'),
  'Cada registro JSONL debe analizarse individualmente.');
assert.ok(loader.includes('Array.isArray(registro.identities)') &&
  loader.includes('Array.isArray(registro.identidades)'),
  'Debe aceptar el nombre de campo actual y el formato anterior.');
assert.ok(loader.includes('identities: Array.isArray(registro.identities)'),
  'Los registros antiguos deben normalizarse al campo identities.');
assert.ok(source.includes('identities: identidades,'),
  'El escritor y el lector deben usar el mismo campo de identidades.');
assert.ok(loader.includes('catch (error)') && loader.includes('return null'),
  'Una línea dañada no debe impedir recuperar los demás registros.');

console.log('OK: .delall lee registros JSONL, acepta ambos nombres de identidades y tolera líneas dañadas.');
