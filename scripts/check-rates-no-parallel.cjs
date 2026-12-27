'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
const menu = fs.readFileSync(path.join(root, 'settings', 'Bot', 'Js', 'menu.js'), 'utf8');
const start = source.indexOf('// Tasas de Venezuela: datos públicos con caché de 60 segundos.');
const end = source.indexOf('\nbreak;', start) + '\nbreak;'.length;
assert.ok(start >= 0 && end > start, 'Debe existir el bloque de tasas.');
const rates = source.slice(start, end);
assert.doesNotMatch(rates, /paralelo/i, 'El bloque de tasas no debe consultar ni mostrar dólar paralelo.');
assert.match(rates, /getRate\('bcv_usd'\)/);
assert.match(rates, /getRate\('bcv_eur'\)/);
assert.match(rates, /getRate\('binance'\)/);
assert.match(rates, /╭─〔 💵 \*TASAS\* 〕[\s\S]*?╰────────────/,
  'La tarjeta de tasas debe usar exactamente el marco corto del menú.');
assert.match(rates, /\.bcv <cantidad>[\s\S]*?\.euro <cantidad>[\s\S]*?\.usdt <cantidad>/);
assert.doesNotMatch(source, /case 'paralelo'/i, 'El comando paralelo debe quedar deshabilitado.');
assert.doesNotMatch(menu, /paralelo/i, 'El menú no debe mencionar el dólar paralelo.');
assert.doesNotMatch(source.slice(source.indexOf('const COMANDOS_ESDEATH_PERMITIDOS'), source.indexOf(']')), /paralelo/i,
  'El alias paralelo no debe permanecer en la lista de comandos permitidos.');
console.log('OK: solo BCV, Euro y USDT; sin comando, consulta ni salida de dólar paralelo; marco igual al menú.');
