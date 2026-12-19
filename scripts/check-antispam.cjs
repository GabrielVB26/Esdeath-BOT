const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const AntiSpam = require('../fuction/antispam.js');

const tipos = [
  'conversation', 'extendedTextMessage', 'stickerMessage', 'imageMessage',
  'videoMessage', 'audioMessage', 'documentMessage', 'locationMessage',
  'liveLocationMessage', 'contactMessage', 'contactsArrayMessage',
  'reactionMessage', 'pollCreationMessage', 'pollUpdateMessage',
  'buttonsResponseMessage', 'listResponseMessage'
];
for (const tipo of tipos) {
  assert.equal(AntiSpam.mensajeTieneContenidoDeUsuario({ [tipo]: {} }), true, `${tipo} debe contar como un mensaje`);
}
assert.equal(AntiSpam.mensajeTieneContenidoDeUsuario({ protocolMessage: {} }), false);
assert.equal(AntiSpam.mensajeTieneContenidoDeUsuario({ messageContextInfo: {}, senderKeyDistributionMessage: {} }), false);
assert.equal(AntiSpam.mensajeTieneContenidoDeUsuario({ ephemeralMessage: { message: { viewOnceMessageV2: { message: { stickerMessage: {} } } } } }), true);
assert.equal(AntiSpam.mensajeTieneContenidoDeUsuario({ deviceSentMessage: { message: { videoMessage: {} } } }), true);

let estado = AntiSpam.crearEstadoActividad();
for (let i = 0; i < AntiSpam.LIMITE_MENSAJES; i++) {
  const r = AntiSpam.evaluarActividad(estado, { conversation: `mensaje ${i}` }, 1000 + i * 500);
  estado = r.estado;
  assert.equal(r.excedido, false, 'Los primeros seis mensajes se permiten');
}
const septimo = AntiSpam.evaluarActividad(estado, { conversation: 'séptimo mensaje' }, 4000);
assert.equal(septimo.rafaga.cantidad, 7);
assert.equal(septimo.excedido, true, 'El séptimo mensaje debe activar el detector de ráfagas');
assert.equal(septimo.estado.tiempos.length, 0, 'La ventana se limpia después de detectar la infracción');

let repetidos = AntiSpam.crearEstadoActividad();
for (let i = 1; i <= AntiSpam.LIMITE_DUPLICADOS; i++) {
  const r = AntiSpam.evaluarActividad(repetidos, { conversation: 'entra al enlace ahora' }, 1000 + i * 1000);
  repetidos = r.estado;
  assert.equal(r.excedido, false, 'Los primeros tres mensajes idénticos no activan la sanción');
}
const cuarto = AntiSpam.evaluarActividad(repetidos, { conversation: 'entra al enlace ahora' }, 5000);
assert.equal(cuarto.excedido, true, 'El cuarto mensaje idéntico dentro de la ventana activa el detector de repetición');
assert.ok(cuarto.repeticion);

const distinto = AntiSpam.firmaMensaje({ conversation: 'texto distinto' });
const mismo = AntiSpam.firmaMensaje({ extendedTextMessage: { text: '  TEXTO   DISTINTO ' } });
assert.equal(distinto, mismo, 'La normalización debe detectar el mismo texto aunque cambien mayúsculas y espacios');
assert.equal(AntiSpam.firmaMensaje({ imageMessage: {} }), null);
assert.equal(AntiSpam.firmaMensaje({ videoMessage: {} }), null,
  'No se deben marcar medios como duplicados cuando no existe un hash real');

assert.equal(AntiSpam.advertenciaVigente({ count: 1, expiresAt: 5000 }, 4000), true);
assert.equal(AntiSpam.advertenciaVigente({ count: 1, expiresAt: 4000 }, 4000), false);
assert.equal(AntiSpam.advertenciaVigente({ count: 0, expiresAt: 5000 }, 4000), false);

const source = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
assert.match(source, /sock\.ev\.on\('messages\.upsert', \(\{ messages = \[\], type \} = \{\}\) => \{/,
  'AntiSpam debe escuchar los lotes de mensajes en tiempo real');
assert.match(source, /if \(type !== 'notify' \|\| globalThis\.__ESDEATH_UPDATE_IN_PROGRESS\) return/);
assert.match(source, /void procesarMensajeAntiSpam\(info\)/,
  'Los mensajes de un lote no deben bloquearse detrás de una consulta de red anterior');
assert.match(source, /registrarAntiSpam\(grupo, emisorProvisional, info\.message\)/,
  'La actividad debe registrarse antes de consultar metadatos');
assert.match(source, /obtenerMetadatosAntiSpam\(grupo\)/,
  'Las consultas de metadatos deben compartirse por grupo');
assert.match(source, /esParticipanteAdministrador\(miembro\)/,
  'Los administradores deben estar excluidos de las sanciones');
assert.match(source, /guardarAdvertenciaAntiSpam\(grupo, emisor, 1\)/,
  'La primera infracción debe persistirse');
assert.match(source, /ANTISPAM_VENCIMIENTO_ADVERTENCIA_MS/);
assert.match(source, /if \(botEsAdmin\)/, 'La expulsión solo puede intentarse si el bot es administrador');
assert.doesNotMatch(source, /esBotAdminForMetadata/);
assert.match(source, /Se permiten enlaces web\. AntiLink normal sigue protegiendo invitaciones y canales de WhatsApp\./);


// Verificar el registro real y el enfriamiento después de una infracción.
const vm = require('node:vm');
const registrarStart = source.indexOf('function registrarAntiSpam(');
const registrarEnd = source.indexOf('function limpiarAntiSpam(', registrarStart);
assert.ok(registrarStart >= 0 && registrarEnd > registrarStart);
let reloj = 1000;
const runtime = {
  AntiSpam,
  antispamEstado: new Map(),
  antispamCooldown: new Map(),
  normalizarJid: value => String(value),
  Date: { now: () => reloj }
};
vm.runInNewContext(`${source.slice(registrarStart, registrarEnd)}; globalThis.registrar = registrarAntiSpam;`, runtime);
for (let i = 0; i < 6; i++) {
  assert.equal(runtime.registrar('grupo', 'usuario', { conversation: `mensaje ${i}` }).excedido, false);
  reloj += 500;
}
assert.equal(runtime.registrar('grupo', 'usuario', { conversation: 'mensaje final' }).excedido, true);
assert.equal(runtime.registrar('grupo', 'usuario', { conversation: 'otro mensaje' }).enCooldown, true);
reloj += AntiSpam.COOLDOWN_MS;
assert.equal(runtime.registrar('grupo', 'usuario', { conversation: 'nuevo periodo' }).excedido, false);

console.log('OK: AntiSpam: tipos de mensajes, ráfagas, repetición, normalización, persistencia y protecciones verificadas.');
