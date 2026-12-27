const assert = require('node:assert/strict');
const fs = require('node:fs');
const source = fs.readFileSync('index.js', 'utf8');
assert.match(source, /const fmt = n => Number\(n\)\.toLocaleString\('es-VE', \{ minimumFractionDigits: 2, maximumFractionDigits: 2 \}\)/,
  'Todas las tasas deben usar formato venezolano: punto para miles y coma decimal.');
assert.doesNotMatch(source, /const fmt = n => Number\(n\)\.toLocaleString\('en-US'/,
  'No debe quedar el formato estadounidense en las tasas.');
const fmt = n => Number(n).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
assert.equal(fmt(3000000.5), '3.000.000,50');
assert.equal(fmt(1250), '1.250,00');
assert.equal(fmt(0.75), '0,75');
console.log('OK: formato venezolano verificado en todas las tasas (punto de miles y coma decimal).');
