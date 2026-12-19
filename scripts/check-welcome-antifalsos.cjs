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
const cleanEnd = source.indexOf('function normalizarParticipantesEvento', cleanStart);
assert.ok(cleanStart >= 0 && cleanEnd > cleanStart);
const cleanContext = { Map };
vm.runInNewContext(`${source.slice(cleanStart, cleanEnd)}; globalThis.clean = limpiarDeduplicacionIngreso;`, cleanContext);
const registros = new Map([['vigente', { expira: 5000 }], ['caducado', { expira: 500 }], ['legacy', 400]]);
cleanContext.clean(registros, 1000);
assert.deepEqual(Array.from(registros.keys()), ['vigente']);

// Verificación aislada del prefijo nigeriano: se rechaza por código de país
// incluso si el parser no puede validar el resto del número.
const estadoStart = source.indexOf('function estadoAntifalsosParticipante(');
const estadoEnd = source.indexOf('\nfunction esParticipanteAntifalso', estadoStart);
assert.ok(estadoStart >= 0 && estadoEnd > estadoStart);
const estadoContext = {
  obtenerMiembroPorIdentidad: (miembros, jid) => miembros.find(m => m.id === jid || m.phoneNumber === jid),
  identidadesDeParticipante: miembro => [miembro?.id, miembro?.phoneNumber].filter(Boolean),
  esCreadorIdentidad: () => false,
  equivalenciasLidPn: new Map(),
  normalizarJid: value => String(value),
  obtenerNumeroRealAntifalsos: identidades => identidades.map(value => String(value || '')).map(value => value.split('@')[0].replace(/\D/g, '')).find(value => value.length >= 7 && value.length <= 15) || null,
  ANTIFALSOS_PAISES_PERMITIDOS: new Set(['VE', 'US']),
  parsePhoneNumber: () => ({ regionCode: 'NG', valid: false })
};
vm.runInNewContext(`${source.slice(estadoStart, estadoEnd)}; globalThis.estado = estadoAntifalsosParticipante;`, estadoContext);
assert.equal(estadoContext.estado('2348012345678@s.whatsapp.net', []), 'no_permitido');

assert.match(source, /function antifalsosActivo\(grupo\)/);
assert.match(source, /return cfg\.groups\?\.\[grupo\] !== false/,
  'AntiFalsos debe estar activo por defecto y desactivarse solo con false explícito');
assert.match(source, /60 \* 60 \* 1000/, 'Debe existir una ronda automática cada hora');
const programador = source.slice(source.indexOf('function asegurarAntiFalsosProgramado'), source.indexOf('function detenerAntiFalsosProgramado'));
assert.doesNotMatch(programador.slice(0, programador.indexOf('const timer')), /ejecutarRondaAntiFalsos/, 'No debe escanear los grupos al iniciar el temporizador');
assert.match(source, /void promesa\.finally\(\(\) => asegurarAntiFalsosProgramado\(anu\.id\)\)/,
  'La programación debe iniciar después de la comprobación inmediata del nuevo ingreso');
assert.match(source, /const region = parsed\?\.regionCode;[\s\S]*?if \(!ANTIFALSOS_PAISES_PERMITIDOS\.has\(String\(region\)\.toUpperCase\(\)\)\) return 'no_permitido'/,
  'Debe rechazar países no permitidos aunque el número no pase la validación local completa');
assert.match(source, /const bienvenida = `❄️ \*¡BIENVENIDO\/A AL GRUPO!\*/);
assert.doesNotMatch(source, /image: \{ url: getBotImage\(\) \},\s*caption: bienvenida/);
assert.match(source, /mentions: \[num\]/);
assert.match(source, /await sock\.sendMessage\(anu\.id, \{ text: bienvenida, mentions: \[num\] \}\)/);
assert.match(source, /limpiarBienvenidaAlSalir\(bienvenidasProcesadas, anu\.id, participantes\)/);

const linkStart = source.indexOf("case 'link': case 'enlace': {");
const linkEnd = source.indexOf("case 'update':", linkStart);
const linkCase = source.slice(linkStart, linkEnd);
assert.doesNotMatch(linkCase, /isGroupAdmins/);
assert.match(linkCase, /if \(!isBotGroupAdmins\)/);
console.log('OK: AntiFalsos por defecto, rondas cada hora, ingreso inmediato, +234 por región y bienvenida solo texto verificados.');
