const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');

function extraerFuncion(nombre, siguiente) {
  const start = source.indexOf(`function ${nombre}(`);
  const end = source.indexOf(`\nfunction ${siguiente}(`, start);
  assert.ok(start >= 0 && end > start, `No se encontró ${nombre}`);
  return source.slice(start, end);
}
const detectorStart = source.indexOf('function contieneCualquierEnlace(');
const detectorEnd = source.indexOf('\nlet bngp', detectorStart);
assert.ok(detectorStart >= 0 && detectorEnd > detectorStart);
const detector = source.slice(detectorStart, detectorEnd);
const whatsapp = extraerFuncion('contieneEnlaceWhatsApp', 'antiLink2Activo');
const context = { URL };
vm.runInNewContext(`${detector}\n${whatsapp}\nglobalThis.api = { contieneCualquierEnlace, contieneEnlaceWhatsApp };`, context);
const { contieneCualquierEnlace, contieneEnlaceWhatsApp } = context.api;

for (const texto of [
  'https://youtube.com/watch?v=abc',
  'http://ejemplo.net/ruta',
  'www.instagram.com/example',
  'tiktok.com/@user/video/123',
  'ejemplo.org/ruta',
  'ejemplo.xyz',
  'ejemplo.ve',
  'ejemplo.es',
  'ejemplo.co.uk',
  'sub.ejemplo.app?x=1',
  'ejemplo.museum',
  'https://ejemplo.xn--p1ai'
]) assert.equal(contieneCualquierEnlace(texto), true, `${texto} debe detectarse`);
for (const texto of ['hola a todos', 'usuario@example.com', 'esto no tiene enlaces']) {
  assert.equal(contieneCualquierEnlace(texto), false, `${texto} no debe detectarse como enlace`);
}
for (const texto of [
  'chat.whatsapp.com/abcdef',
  'https://chat.whatsapp.com/abcdef',
  'whatsapp.com/channel/0029ABC',
  'https://www.whatsapp.com/channel/0029ABC',
  'wa.me/123456789'
]) assert.equal(contieneEnlaceWhatsApp(texto), true, `${texto} debe ser enlace de WhatsApp`);

assert.match(source, /return data\.groups\?\.\[grupo\] === true; \/\/ Desactivado por defecto\./);
assert.match(source, /!contieneEnlaceWhatsApp\(body \|\| budy\) && contieneCualquierEnlace\(body \|\| budy\)/,
  'AntiLink2 no debe interceptar invitaciones ni canales de WhatsApp');
assert.match(source, /sock\.sendMessage\(from, \{ text: '⚠️ \*ADVERTENCIA\*/,
  'El aviso de AntiLink2 debe enviarse como mensaje independiente');
assert.match(source, /delete: \{ remoteJid: from, fromMe: false, id: info\.key\.id/);
assert.match(source, /function antiLinkActivo\(grupo\)/);
assert.ok(source.includes('whatsapp\\.com\\/(?:channel|invite'), 'Debe reconocer canales e invitaciones de WhatsApp');
const normalStart = source.indexOf('// ===================== ANTILINK GLOBAL');
const normalEnd = source.indexOf('// Protocolo de Hielo:', normalStart);
const normalBlock = source.slice(normalStart, normalEnd);
assert.match(normalBlock, /sock\.sendMessage\(from, \{ delete:/, 'AntiLink debe borrar el mensaje original');
assert.match(normalBlock, /await sock\.sendMessage\(from, \{\s*text: `⚠️ \*ENLACE NO PERMITIDO\*/,
  'AntiLink debe mandar un aviso independiente');
assert.doesNotMatch(normalBlock, /await enviar\(/, 'AntiLink no debe responder/citar el mensaje con el enlace');
assert.ok(normalBlock.indexOf('delete:') < normalBlock.indexOf('ENLACE NO PERMITIDO'),
  'El mensaje con el enlace debe eliminarse antes de enviar el aviso');
const menu = fs.readFileSync(path.join(__dirname, '..', 'settings/Bot/Js/menu.js'), 'utf8');
assert.match(menu, /\*antilink\* - bloquea enlaces/);
assert.match(menu, /\*antilink2\* - bloquea otros enlaces/);
console.log('OK: AntiLink y AntiLink2 separan WhatsApp/web, reconocen dominios y no citan el mensaje eliminado.');
