'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const ignoredDirectories = new Set(['.git', 'node_modules', 'session']);
const sourceExtensions = new Set(['.js', '.cjs', '.mjs']);
const files = [];
const installer = fs.readFileSync(path.join(root, 'install.sh'), 'utf8');

if (!installer.includes('"settings/Grupo"') || installer.includes('"settings/Grupo/Json"')) {
  throw new Error('El instalador debe conservar la carpeta completa settings/Grupo, no solo Json.');
}

function collect(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    const relativePath = path.relative(root, fullPath).split(path.sep).join('/');

    if (entry.isDirectory()) {
      if (ignoredDirectories.has(entry.name) || relativePath === 'settings/cache' || relativePath === 'settings/Grupo/Json') continue;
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
      .join('\\n')
      .trim();
    throw new Error(label + (details ? ':\\n' + details : ''));
  }
}

const packagePath = path.join(root, 'package.json');
const packageData = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
if (!packageData || typeof packageData !== 'object' || Array.isArray(packageData)) {
  throw new Error('package.json no contiene un objeto JSON válido.');
}

const engineRequirement = packageData.engines?.node;
const minimumNodeVersion = typeof engineRequirement === 'string'
  ? engineRequirement.match(/^>=\\s*(\\d+)\\.(\\d+)\\.(\\d+)$/)
  : null;
if (!minimumNodeVersion) {
  throw new Error('El requisito engines.node debe declarar una versión mínima exacta, por ejemplo >=22.18.0.');
}
const currentNode = process.versions.node.split('.').map(Number);
const requiredNode = minimumNodeVersion.slice(1).map(Number);
const isNodeTooOld = currentNode[0] < requiredNode[0]
  || (currentNode[0] === requiredNode[0] && currentNode[1] < requiredNode[1])
  || (currentNode[0] === requiredNode[0] && currentNode[1] === requiredNode[1] && currentNode[2] < requiredNode[2]);
if (isNodeTooOld) {
  throw new Error('Node.js ' + process.versions.node + ' no cumple el mínimo requerido: ' + engineRequirement);
}

collect(root);
for (const file of files) {
  run(process.execPath, ['--check', file], 'Error de sintaxis en ' + path.relative(root, file));
}

run('bash', ['-n', path.join(root, 'install.sh')], 'Error de sintaxis en install.sh');

console.log('OK: versión de Node.js, estructura del paquete, sintaxis JavaScript y sintaxis del instalador.');
