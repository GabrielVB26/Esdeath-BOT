'use strict';
const assert=require('node:assert/strict');
const {STYLES,transformar,catalogo}=require('../fuction/settings/font-transform.cjs');
assert.equal(STYLES.length,10);
assert.equal(catalogo().length,10);
assert.equal(transformar('Hola 123!',1),'𝐇𝐨𝐥𝐚 123!');
assert.equal(transformar('Árbol 😀',8),'Áｒｂｏｌ\u3000😀');
assert.throws(()=>transformar('hola',0),/FUENTE_INVALIDA/);
console.log('OK: diez fuentes Unicode y validación de selección.');
