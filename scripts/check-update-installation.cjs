'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lockPath = path.join(root, 'package-lock.json');
if (!fs.existsSync(lockPath)) throw new Error('Falta package-lock.json; no se puede verificar la instalación de dependencias.');
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
if (!lock.packages || !lock.packages['']) throw new Error('package-lock.json no contiene el manifiesto raíz de dependencias.');
const declared = pkg.dependencies || {};
const locked = lock.packages[''].dependencies || {};
for (const [name, range] of Object.entries(declared)) {
  if (locked[name] !== range) {
    throw new Error('package-lock.json no coincide con package.json para la dependencia ' + name + '.');
  }
  const lockEntry = lock.packages['node_modules/' + name];
  if (!lockEntry || !lockEntry.version) {
    throw new Error('package-lock.json no contiene una versión bloqueada para ' + name + '.');
  }
  let resolved;
  try {
    resolved = require.resolve(name, { paths: [root] });
  } catch (error) {
    throw new Error('Dependencia no instalada o no resoluble: ' + name + '. ' + (error.message || error));
  }
  let directory = path.dirname(resolved);
  let installed = null;
  while (directory.startsWith(root)) {
    const manifest = path.join(directory, 'package.json');
    if (fs.existsSync(manifest)) {
      try {
        const data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
        if (data.name && data.version) { installed = data; break; }
      } catch {}
    }
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  if (!installed) throw new Error('No se pudo identificar la versión instalada de ' + name + '.');
  if (installed.version !== lockEntry.version) {
    throw new Error('Versión instalada incorrecta para ' + name + ': hay ' + installed.version + ' y se requiere ' + lockEntry.version + '.');
  }
}
for (const name of Object.keys(locked)) {
  if (!(name in declared)) throw new Error('package-lock.json contiene una dependencia raíz no declarada: ' + name + '.');
}

const requirement = String(pkg.engines?.node || '');
const minimum = requirement.match(/^>=\\s*(\\d+)\\.(\\d+)\\.(\\d+)$/);
if (!minimum) throw new Error('No se pudo interpretar la versión mínima de Node.js: ' + requirement);
const current = process.versions.node.split('.').map(Number);
const required = minimum.slice(1).map(Number);
if (current[0] < required[0] ||
    (current[0] === required[0] && current[1] < required[1]) ||
    (current[0] === required[0] && current[1] === required[1] && current[2] < required[2])) {
  throw new Error('Node.js ' + process.versions.node + ' no cumple el mínimo ' + requirement + '.');
}

async function verifyBaileys() {
  const api = await import('@whiskeysockets/baileys');
  const requiredFunctions = [
    'useMultiFileAuthState', 'makeCacheableSignalKeyStore',
    'fetchLatestBaileysVersion', 'downloadContentFromMessage',
    'downloadMediaMessage'
  ];
  const missing = requiredFunctions.filter(name => typeof api[name] !== 'function');
  if (typeof (api.default || api.makeWASocket) !== 'function') missing.push('makeWASocket');
  if (!api.DisconnectReason || !api.proto) missing.push('DisconnectReason/proto');
  if (missing.length) throw new Error('Baileys no ofrece la API requerida: ' + missing.join(', ') + '.');
}
function run(script, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root, encoding: 'utf8', stdio: 'pipe', timeout: 120000, maxBuffer: 2 * 1024 * 1024
  });
  if (result.error || result.status !== 0) {
    const detail = [result.stderr, result.stdout, result.error?.message]
      .filter(Boolean).join('\\n').trim();
    throw new Error(path.relative(root, script) + ' falló' +
      (result.signal ? ' por señal ' + result.signal : ' (código ' + result.status + ')') +
      (detail ? ':\\n' + detail : ''));
  }
}
(async () => {
  run(path.join(root, 'scripts', 'check-install.cjs'));
  await verifyBaileys();
  const checkCommand = pkg.scripts?.check;
  if (typeof checkCommand !== 'string' || !checkCommand.trim()) {
    throw new Error('package.json no define la batería completa de comprobaciones.');
  }
  const scripts = [...checkCommand.matchAll(/(?:^|&&|\\s)node\\s+(scripts\\/[^\\s&]+)/g)]
    .map(match => match[1]);
  if (!scripts.length) throw new Error('No se pudieron identificar las pruebas registradas en package.json.');
  const unique = [...new Set(scripts)];
  for (const relative of unique) {
    const target = path.resolve(root, relative);
    if (!target.startsWith(root + path.sep) || !fs.existsSync(target)) {
      throw new Error('No existe una prueba declarada en package.json: ' + relative + '.');
    }
    run(target);
    process.stdout.write('OK: ' + relative + '\\n');
  }
  process.stdout.write('OK: dependencias, Baileys y ' + unique.length + ' pruebas del proyecto verificadas.\\n');
})().catch(error => {
  process.stderr.write('[UPDATE CHECK] ' + (error.stack || error.message || error) + '\\n');
  process.exitCode = 1;
});
