const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
const start = source.indexOf('function filtrarParticipantesVerificados');
const end = source.indexOf('// AntiFalsos y bienvenida comparten', start);
assert.ok(start >= 0 && end > start, 'No se encontraron los helpers de bienvenida/AntiFalsos');
const context = { Map, Date };
vm.runInNewContext(`${source.slice(start, end)}; globalThis.api = { filtrarParticipantesVerificados, registrarBienvenidaUnaVez, limpiarBienvenidaAlSalir };`, context);
const { filtrarParticipantesVerificados, registrarBienvenidaUnaVez, limpiarBienvenidaAlSalir } = context.api;

const estados = new Map([
  ['permitido@s.whatsapp.net', 'permitido'],
  ['rechazado@s.whatsapp.net', 'no_permitido'],
  ['desconocido@lid', 'sin_verificar']
]);
assert.deepEqual(Array.from(filtrarParticipantesVerificados([...estados.keys()], { activo: true, estados })), ['permitido@s.whatsapp.net']);
assert.deepEqual(Array.from(filtrarParticipantesVerificados(['sin-registro@lid'], { activo: true, estados: new Map() })), []);

const dedupe = new Map();
assert.equal(registrarBienvenidaUnaVez(dedupe, 'grupo|ingreso|usuario', 1000, 30000), true);
assert.equal(registrarBienvenidaUnaVez(dedupe, 'grupo|ingreso|usuario', 2000, 30000), false);
assert.equal(registrarBienvenidaUnaVez(dedupe, 'grupo|ingreso|usuario', 31000, 30000), true);
const reingreso = new Map();
assert.equal(registrarBienvenidaUnaVez(reingreso, 'grupo|ingreso|usuario', 1000, 30000), true);
limpiarBienvenidaAlSalir(reingreso, 'grupo', ['usuario']);
assert.equal(registrarBienvenidaUnaVez(reingreso, 'grupo|ingreso|usuario', 2500, 30000), true);

const cleanStart = source.indexOf('function limpiarDeduplicacionIngreso');
const cleanEnd = source.indexOf('function claveEventoIngreso', cleanStart);
assert.ok(cleanStart >= 0 && cleanEnd > cleanStart);
const cleanContext = { Map };
vm.runInNewContext(`${source.slice(cleanStart, cleanEnd)}; globalThis.clean = limpiarDeduplicacionIngreso;`, cleanContext);
const registros = new Map([['vigente', { expira: 5000 }], ['caducado', { expira: 500 }], ['legacy', 400]]);
cleanContext.clean(registros, 1000);
assert.deepEqual(Array.from(registros.keys()), ['vigente']);

assert.match(source, /const promesa = procesarIngresoAntifalsos\(anu\)/,
  'AntiFalsos debe hacer una sola comprobación, sin rondas de polling');
assert.doesNotMatch(source, /procesarIngresoAntifalsosConReintentos|\[1000, 3000\]/,
  'No debe quedar el retraso de reintentos temporizados');
assert.match(source, /resultadoAntifalsos\?\.metadata/,
  'La bienvenida debe reutilizar los metadatos de AntiFalsos');
assert.match(source, /❄️ \*¡BIENVENIDO\/A AL GRUPO!\* ❄️/);
assert.match(source, /Nos alegra tenerte aquí\./);
assert.match(source, /Te invitamos a leer las normas del grupo para mantener una buena convivencia\./);
assert.match(source, /¡Ahora somos \*\$\{miembros\} integrantes\*! 💙/);
assert.match(source, /nuevosNoIncluidos/, 'El conteo debe incluir nuevos miembros si los metadatos llegan justo antes de actualizarse');
assert.match(source, /No se enviará una cantidad incorrecta/, 'No debe inventar un conteo si faltan metadatos');
assert.match(source, /mentions: \[num\]/);
assert.match(source, /No se pudo enviar la imagen; se enviará el texto/);
assert.match(source, /limpiarBienvenidaAlSalir\(bienvenidasProcesadas, anu\.id, participantes\)/);
console.log('OK: bienvenida aprobada, conteo real, mención, deduplicación, reingreso y AntiFalsos sin polling verificados.');
