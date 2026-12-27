const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');

// La deduplicación y el reingreso se prueban con las funciones reales del bot.
const helperStart = source.indexOf('function registrarBienvenidaUnaVez');
const helperEnd = source.indexOf('const antifalsosEventosEnCurso = new Map();', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'No se encontraron los helpers de bienvenida');
const context = { Map, Date };
vm.runInNewContext(`${source.slice(helperStart, helperEnd)}; globalThis.api = { registrarBienvenidaUnaVez, limpiarBienvenidaAlSalir };`, context);
const { registrarBienvenidaUnaVez, limpiarBienvenidaAlSalir } = context.api;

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

// La bienvenida debe ser independiente de AntiFalsos y no esperar metadatos.
assert.doesNotMatch(source, /filtrarParticipantesVerificados|antifalsosResultadosIngreso/,
  'No deben quedar helpers ni resultados obsoletos que vinculen bienvenida y AntiFalsos');
const welcomeStart = source.indexOf("sock.ev.on('group-participants.update', async (anu) => {");
const welcomeEnd = source.indexOf("\n});", welcomeStart);
assert.ok(welcomeStart >= 0 && welcomeEnd > welcomeStart, 'No se encontró el listener independiente de bienvenida');
const welcomeListener = source.slice(welcomeStart, welcomeEnd);
assert.match(welcomeListener, /const accionIngreso = \['add', 'invite', 'join'\]/);
assert.match(welcomeListener, /registrarBienvenidaUnaVez\(bienvenidasProcesadas/);
assert.doesNotMatch(welcomeListener, /antifalsosResultadosIngreso|procesarIngresoAntifalsos/,
  'La bienvenida no debe consultar ni esperar el resultado de AntiFalsos');
assert.match(welcomeListener, /else if \(!accionIngreso\)/,
  'Los metadatos solo se pueden consultar en el flujo que no es de ingreso');
assert.match(welcomeListener, /if \(accionIngreso\) await new Promise\(resolve => setTimeout\(resolve, 1500\)\)/, 'La bienvenida debe esperar brevemente tras el evento de ingreso');
const sendTitleAt = welcomeListener.indexOf('await sock.sendMessage(anu.id, { text: tituloBienvenida })');
const sendWelcomeAt = welcomeListener.indexOf('await sock.sendMessage(anu.id, { text: bienvenida, mentions: [num] })');
assert.ok(sendTitleAt > 0 && sendWelcomeAt > sendTitleAt, 'El título debe enviarse en un mensaje separado antes del contenido');
assert.match(welcomeListener, /const tituloBienvenida = '❄️ \*¡BIENVENIDO\/A AL GRUPO!\*'/);
assert.match(welcomeListener, /const bienvenida = `👤 ¡Hola, @/);
assert.ok(!welcomeListener.slice(welcomeListener.indexOf('const bienvenida ='), sendWelcomeAt).includes('¡BIENVENIDO/A AL GRUPO!'), 'El contenido no debe repetir el título');
assert.match(welcomeListener, /else if \(!accionIngreso\) \{\s*try \{\s*const version = versionMetadatosGrupo\(anu\.id\);\s*metadata = await sock\.groupMetadata\(anu\.id\);/,
  'La consulta de metadatos debe estar limitada al flujo que no es de ingreso');
assert.ok(welcomeListener.indexOf('else if (!accionIngreso)') < sendWelcomeAt,
  'El flujo de ingreso debe poder llegar al envío sin ejecutar la rama de metadatos');
assert.match(welcomeListener, /const lineaMiembros = miembrosFormato[\s\S]*¡Gracias por formar parte del grupo!/,
  'Debe existir un texto alternativo cuando no se conoce el total de integrantes');
assert.match(welcomeListener, /mentions: \[num\]/);
assert.match(welcomeListener, /limpiarBienvenidaAlSalir\(bienvenidasProcesadas, anu\.id, participantes\)/);
assert.doesNotMatch(welcomeListener, /image: \{ url: getBotImage\(\) \},\s*caption: bienvenida/);

// AntiFalsos conserva su listener y su procesamiento separados.
const antiStart = source.indexOf("sock.ev.on('group-participants.update', (anu) => {");
const antiEnd = source.indexOf("\n});", antiStart);
assert.ok(antiStart >= 0 && antiEnd > antiStart, 'No se encontró el listener de AntiFalsos');
const antiListener = source.slice(antiStart, antiEnd);
assert.match(antiListener, /procesarIngresoAntifalsos\(anu\)/);
assert.match(antiListener, /antifalsosEventosEnCurso/);
assert.match(source, /async function procesarIngresoAntifalsos\(anu\)/);
assert.match(source, /sock\.groupParticipantsUpdate\(anu\.id, rechazados, 'remove'\)/);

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
assert.doesNotMatch(programador.slice(0, programador.indexOf('const timer')), /ejecutarRondaAntiFalsos/,
  'No debe escanear los grupos al iniciar el temporizador');
assert.match(source, /void promesa\.finally\(\(\) => asegurarAntiFalsosProgramado\(anu\.id\)\)/,
  'La programación debe iniciar después de la comprobación inmediata del nuevo ingreso');
assert.match(source, /const region = parsed\?\.regionCode;[\s\S]*?if \(!ANTIFALSOS_PAISES_PERMITIDOS\.has\(String\(region\)\.toUpperCase\(\)\)\) return 'no_permitido'/,
  'Debe rechazar países no permitidos aunque el número no pase la validación local completa');

const linkStart = source.indexOf("case 'link': case 'enlace': {");
const linkEnd = source.indexOf("case 'update':", linkStart);
const linkCase = source.slice(linkStart, linkEnd);
assert.doesNotMatch(linkCase, /isGroupAdmins/);
assert.match(linkCase, /if \(!isBotGroupAdmins\)/);
console.log('OK: bienvenida independiente e inmediata, deduplicación, reingreso y AntiFalsos independiente verificados.');
