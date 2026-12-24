'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const pkg = JSON.parse(read('package.json'));
const install = read('install.sh');

const npmScript = install.match(/npm\s+run\s+([A-Za-z0-9:_-]+)/);
assert.ok(npmScript, 'El instalador debe ejecutar una comprobación registrada en package.json.');

const scriptName = npmScript[1];
const scriptCommand = pkg.scripts?.[scriptName];
assert.equal(typeof scriptCommand, 'string',
  'La comprobación invocada por el instalador debe existir en package.json.');
assert.ok(scriptCommand.trim(), 'La comprobación de instalación no puede estar vacía.');

const referencedScript = scriptCommand.match(/(?:^|\s)node\s+([^\s&]+)/);
if (referencedScript) {
  assert.ok(fs.existsSync(path.resolve(root, referencedScript[1])),
    'No se encontró el archivo ejecutado por la comprobación de instalación.');
}

console.log('OK: el instalador y package.json mantienen conectada la comprobación de instalación.');
