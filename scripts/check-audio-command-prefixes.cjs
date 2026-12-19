'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
const match = index.match(/const prefixo = (\[[^;]+\]);/);
if (!match) throw new Error('No se encontró la lista de prefijos.');
const prefixes = Function(`return ${match[1]}`)();
const parse = message => {
  const lower = String(message).trim().toLowerCase();
  const prefix = prefixes.find(item => lower.startsWith(item.toLowerCase()));
  const source = prefix ? lower.slice(prefix.length).trim() : lower;
  return source.split(/\s+/)[0];
};
for (const message of ['.audio', '#audio', '/audio', 'audio', '.saudio', '#saudio', '/saudio', 'saudio']) {
  const expected = message.toLowerCase().endsWith('saudio') ? 'saudio' : 'audio';
  if (parse(message) !== expected) throw new Error(`No se reconoce el comando: ${message}`);
}
console.log('OK: audio y saudio aceptan prefijos . # / y también se pueden escribir sin prefijo.');
