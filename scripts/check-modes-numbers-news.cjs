const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');

// Los modos solo bloquean comandos; no deben cortar el flujo de mensajes
// donde se ejecutan las protecciones automáticas del grupo.
assert.match(source, /if \(isCmd\) \{\s*if \(isModoAdmin[\s\S]*?if \(!botActivo[\s\S]*?if \(isGroup && !grupoActivo/,
  'Los modos deben condicionar el bloqueo a mensajes de comando');
const gateStart = source.indexOf('// Los modos limitan el uso de comandos');
const gateEnd = source.indexOf('// Protocolo de Hielo:', gateStart);
assert.ok(gateStart >= 0 && gateEnd > gateStart);
const gate = source.slice(gateStart, gateEnd);
assert.match(gate, /'bcv','euro','usdt','canal','canales','link','enlace'/,
  'Modo Admin debe permitir tasas y enlace a los integrantes');
assert.match(source, /isGroup && !isBot && !isGroupAdmins && !isOwner && body[\s\S]*?contienePalabraProhibida/,
  'El filtro de palabras debe seguir procesando mensajes del grupo');
assert.match(source, /if \(isGroup && !isBot && !isOwner\)[\s\S]*?estaMuteado/,
  'El mute automático debe seguir procesando mensajes del grupo');

// Prueba real del parser de cifras venezolanas extraído del código.
const start = source.indexOf('function parseNumeroVE(');
const end = source.indexOf('\nconst formatoNumeroVE', start);
assert.ok(start >= 0 && end > start);
const context = { Number, String };
vm.runInNewContext(`${source.slice(start, end)}; globalThis.parse = parseNumeroVE;`, context);
for (const [input, expected] of [
  ['1.500', 1500], ['25.000', 25000], ['1.250,50', 1250.5],
  ['0,75', 0.75], ['1.250.000,85', 1250000.85], ['12,5', 12.5]
]) assert.equal(context.parse(input), expected, `Parser incorrecto para ${input}`);
assert.ok(Number.isNaN(context.parse('1.5')), 'No debe interpretar punto decimal al estilo estadounidense');
assert.match(source, /const numeroVE = '\[\+\-\]\?\(\?:\\\\d\{1,3\}/,
  'La calculadora debe aceptar separador de miles y coma decimal');

// Las noticias se limitan a una edición diaria por grupo y mantienen formato ordenado.
assert.match(source, /noticias_diarias\.json/);
assert.match(source, /estadoNoticias\.groups\?\.\[from\] === diaCaracas/);
assert.match(source, /estadoNoticias\.groups\[from\] = diaCaracas/);
assert.ok(source.includes('ESDEATH-BOT · NOTICIAS') && source.includes('NOTICIA ${String(i + 1).padStart'), 'Las noticias deben usar el encabezado actual de Esdeath-BOT y bloques numerados.');
assert.match(source, /const source = get\('source'\) \|\| 'Fuente no identificada'/);
assert.match(source, /score: x\.score \+ Math\.min\(2, x\.fuentes\.size - 1\)/,
  'Las noticias deben ponderar impacto y coincidencia entre fuentes');
assert.match(source, /sort\(\(a,b\) => b\.score - a\.score/,
  'Las noticias deben priorizar relevancia heurística antes de recencia');
const menuStart = source.indexOf("case 'menu':\ncase 'help': {");
const menuEnd = source.indexOf("case 'bot': {", menuStart);
assert.ok(menuStart >= 0 && menuEnd > menuStart);
assert.match(source.slice(menuStart, menuEnd), /await sock\.sendMessage\(from, \{ text: Mnu/);
assert.doesNotMatch(source.slice(source.indexOf("case 'menu':\ncase 'help': {"), source.indexOf("case 'bot': {")), /createReadStream|menu-video\.mp4|MENU_VIDEO_URL/,
  'El menú no debe abrir streams de archivos multimedia que pueden faltar.');

// La protección AntiFalsos no debe alterarse en esta corrección.
assert.match(source, /function antifalsosActivo\(grupo\)/);
assert.match(source, /return cfg\.groups\?\.\[grupo\] !== false/);
console.log('OK: modos y protecciones, parser venezolano, límite diario y formato de noticias, menú seguro y AntiFalsos intacto.');
