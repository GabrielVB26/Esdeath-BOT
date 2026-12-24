'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const pkg = JSON.parse(read('package.json'));
const install = read('install.sh');
const index = read('index.js');
const newsCheck = read('scripts/check-modes-numbers-news.cjs');

assert.match(install, /npm run check/, 'La instalación de Termux debe ejecutar la suite de comprobaciones.');
assert.match(pkg.scripts?.check || '', /scripts\/check-release-sync\.cjs/,
  'La suite de Termux debe incluir la comprobación compartida de compatibilidad.');

const start = index.indexOf('async function actualizarDesdeGitHub()');
const end = index.indexOf('// Los comandos también pueden escribirse', start);
assert.ok(start >= 0 && end > start, 'Debe existir el actualizador de WhatsApp.');
const updater = index.slice(start, end);
assert.match(updater, /require\(path\.join\(cwd, 'scripts', 'check-release-sync\.cjs'\)\)/,
  'La actualización desde WhatsApp debe ejecutar la misma comprobación compartida.');
assert.ok(updater.indexOf('validarSintaxis(cwd)') < updater.indexOf("require(path.join(cwd, 'scripts', 'check-release-sync.cjs'))"),
  'Primero debe validarse la sintaxis y después la compatibilidad compartida.');

assert.ok(newsCheck.includes('NOTICIA ${String(i + 1).padStart'),
  'La prueba de noticias debe verificar la estructura numerada.');
assert.ok(!newsCheck.includes('ESDEATH-BOT · NOTICIAS'),
  'La prueba no debe depender de un texto estético exacto del encabezado.');

console.log('OK: Termux y WhatsApp ejecutan la misma comprobación de compatibilidad; los encabezados estéticos no bloquean actualizaciones.');
