'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.js'), 'utf8');
const menu = fs.readFileSync(path.join(root, 'settings/Bot/Js/menu.js'), 'utf8');

assert.match(index, /dox:\s*'doxear'/, 'El alias inglés .dox debe apuntar a doxear.');
assert.match(index, /'opinar',\s*'doxear',/, 'doxear debe estar permitido.');
assert.match(index, /case 'doxear':/, 'Debe existir el handler de doxear.');
const doxStart = index.indexOf("case 'doxear':");
const doxEnd = index.indexOf('// Comandos públicos para compartir las redes oficiales y el repositorio.', doxStart);
assert.ok(doxStart >= 0 && doxEnd > doxStart, 'El handler de doxear debe estar completo.');
assert.doesNotMatch(index.slice(doxStart, doxEnd), /quoted:\s*info/,
  'El mensaje inicial debe mostrar únicamente el título y la animación.');
assert.match(index, /framesDoxeo\s*=\s*\[/, 'Debe usar una animación de seis cuadros.');
assert.match(index, /\}, 850\)/, 'La animación debe mantener el intervalo de .actualizar.');
assert.match(index, /198\.51\.100\./, 'La IPv4 debe usar un rango reservado para documentación.');
assert.match(index, /2001:db8:/, 'La IPv6 debe usar el prefijo reservado para documentación.');
assert.match(index, /192\.0\.2\./, 'La puerta de enlace debe ser ficticia.');
assert.match(index, /203\.0\.113\./, 'El DNS debe ser ficticio.');
assert.match(index, /202-555-01/, 'El teléfono debe pertenecer al rango ficticio reservado.');
assert.match(index, /SIMULACIÓN: todos los datos de este informe son ficticios\./,
  'El informe debe dejar claro que todos los datos son simulados.');
assert.match(index, /sock\.sendMessage\(from, \{ text: reporte, mentions: \[objetivo\] \}\)/,
  'El informe debe enviarse en un mensaje independiente.');
assert.doesNotMatch(index, /ISP \/ Operadora|Dispositivo detectado/,
  'No deben aparecer campos de operadora ni dispositivo detectado.');
assert.match(menu, /\*doxear\* - simula un doxeo/, 'El menú debe mostrar doxear con descripción en minúsculas.');
assert.doesNotMatch(menu, /\*dox\*/, 'El alias inglés no debe aparecer en el menú.');
console.log('OK: .doxear usa datos ficticios, alias oculto y animación independiente.');
