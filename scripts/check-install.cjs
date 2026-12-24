'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const ignoredDirectories = new Set(['.git', 'node_modules', 'session']);
const sourceExtensions = new Set(['.js', '.cjs', '.mjs']);
const files = [];

function collect(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    const relativePath = path.relative(root, fullPath).split(path.sep).join('/');

    if (entry.isDirectory()) {
      if (ignoredDirectories.has(entry.name) || relativePath === 'settings/cache') continue;
      collect(fullPath);
      continue;
    }

    if (entry.isFile() && sourceExtensions.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
}

function run(command, args, label) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: 'pipe'
  });

  if (result.error || result.status !== 0) {
    const details = [result.stderr, result.stdout, result.error?.message]
      .filter(Boolean)
      .join('\n')
      .trim();
    throw new Error(label + (details ? ':\n' + details : ''));
  }
}

const packagePath = path.join(root, 'package.json');
const packageData = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
if (!packageData || typeof packageData !== 'object' || Array.isArray(packageData)) {
  throw new Error('package.json no contiene un objeto JSON válido.');
}

const engineRequirement = packageData.engines?.node;
const minimumNodeVersion = typeof engineRequirement === 'string'
  ? engineRequirement.match(/>=\\s*(\\d+)/)
  : null;
if (minimumNodeVersion && Number(process.versions.node.split('.')[0]) < Number(minimumNodeVersion[1])) {
  throw new Error('La versión de Node.js no cumple el requisito declarado en package.json: ' + engineRequirement);
}

collect(root);
for (const file of files) {
  run(process.execPath, ['--check', file], 'Error de sintaxis en ' + path.relative(root, file));
}

run('bash', ['-n', path.join(root, 'install.sh')], 'Error de sintaxis en install.sh');

console.log('OK: estructura del paquete, sintaxis JavaScript y sintaxis del instalador.');
