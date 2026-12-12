const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
const start = source.indexOf('function contieneCualquierEnlace');
const end = source.indexOf('\n}', start) + 2;
assert.ok(start >= 0 && end > start, 'No se encontró el detector de enlaces');
const context = { URL };
vm.runInNewContext(`${source.slice(start, end)}; globalThis.detectar = contieneCualquierEnlace;`, context);
const detectar = context.detectar;
for (const texto of [
  'https://youtube.com/watch?v=abc',
  'www.instagram.com/example',
  'tiktok.com/@user/video/123',
  'chat.whatsapp.com/abcdef',
  'www.google.com',
  'ejemplo.org/ruta'
]) assert.equal(detectar(texto), true, `${texto} debe detectarse`);
for (const texto of ['hola a todos', 'usuario@example.com', 'esto no tiene enlaces']) {
  assert.equal(detectar(texto), false, `${texto} no debe detectarse como enlace`);
}
assert.match(source, /return data\.groups\?\.\[grupo\] === true; \/\/ Desactivado por defecto\./);
assert.match(source, /No se permiten enlaces de ningún tipo en este grupo\./);
assert.match(source, /Ya se permiten enlaces, excepto de grupos de WhatsApp\./);
assert.match(source, /No está permitido compartir enlaces en este grupo\./i);
const menu = fs.readFileSync(path.join(__dirname, '..', 'settings/Bot/Js/menu.js'), 'utf8');
assert.match(menu, /\.antilink \(enlace de WhatsApp\)/);
assert.match(menu, /\.antilink2 \(cualquier enlace\)/);
console.log('OK: AntiLink2 detecta enlaces comunes, ignora texto/correos y permanece desactivado por defecto.');
