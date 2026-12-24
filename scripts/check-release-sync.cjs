'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const pkg = JSON.parse(read('package.json'));
const install = read('install.sh');

assert.match(install, /npm run check:install/,
  'El instalador debe ejecutar la comprobación general no dependiente de nombres internos.');
assert.equal(pkg.scripts?.['check:install'], 'node scripts/check-install.cjs',
  'Debe existir la comprobación general usada por Termux.');
assert.ok(fs.existsSync(path.join(root, 'scripts', 'check-install.cjs')),
  'No se encontró el comprobador general de instalación.');

console.log('OK: Termux utiliza comprobaciones generales que no dependen de nombres, mensajes ni estructura interna del bot.');
