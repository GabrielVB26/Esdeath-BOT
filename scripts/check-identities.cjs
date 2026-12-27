const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'index.js'), 'utf8');
const start = source.indexOf('function esParticipanteAdministrador');
const end = source.indexOf('let reconnectAttempts', start);
assert.ok(start >= 0 && end > start, 'No se encontró el bloque de identidad y permisos');

function normalizarJid(jid) {
  return String(jid || '').trim().toLowerCase().replace(/:(\d+)(?=@)/, '');
}
function variantesNumeroWhatsApp(numero) {
  const n = String(numero || '').replace(/\D/g, '');
  if (!n) return [];
  const out = new Set([n]);
  if (n.startsWith('54') && !n.startsWith('549') && n.length >= 11) out.add('549' + n.slice(2));
  if (n.startsWith('549') && n.length >= 12) out.add('54' + n.slice(3));
  return [...out];
}

const context = {
  normalizarJid,
  variantesNumeroWhatsApp,
  owner: '13770336251990@lid',
  Map, Set, String, Date, Boolean, Number, Array
};
vm.runInNewContext(
  `${source.slice(start, end)}\nglobalThis.__api = { esParticipanteAdministrador, identidadesDeParticipante, getGroupAdmins, registrarEquivalenciaLidPn, identidadesCoinciden, sincronizarMapaIdentidades, esAdminFlexible, encontrarMiembroBot, isBotAdminForMetadata, esCreadorIdentidad };`,
  context
);
const api = context.__api;

(async () => {
  // Un participante LID + phoneNumber PN debe reconocerse como administrador del bot.
  const botSocket = {
    __esdeathCreds: { me: { id: '15551234567@s.whatsapp.net', lid: '13770336251990@lid' } },
    user: { id: '15551234567@s.whatsapp.net', lid: '13770336251990@lid' },
    signalRepository: { lidMapping: {
      async getPNForLID(lid) { return lid === '13770336251990@lid' ? '15551234567@s.whatsapp.net' : undefined; },
      async getLIDForPN(pn) { return pn === '15551234567@s.whatsapp.net' ? '13770336251990@lid' : undefined; }
    }}
  };
  const metadataLid = { participants: [
    { id: '13770336251990@lid', phoneNumber: '15551234567@s.whatsapp.net', admin: 'admin' },
    { id: '15559876543@s.whatsapp.net', admin: null }
  ]};
  assert.equal(api.isBotAdminForMetadata(botSocket, metadataLid), true,
    'Debe reconocer al bot cuando el grupo presenta su LID y PN alternativo');
  assert.ok(api.encontrarMiembroBot(botSocket, metadataLid.participants),
    'Debe localizar el registro propio del bot');

  // También debe reconocer formatos PN directos y banderas booleanas de admin.
  const botPnOnly = { user: { id: '15551234567@s.whatsapp.net' } };
  assert.equal(api.isBotAdminForMetadata(botPnOnly, { participants: [
    { id: '15551234567@s.whatsapp.net', isAdmin: true }
  ]}), true, 'Debe aceptar el indicador isAdmin de forma compatible');

  // No debe confundir al bot con otro administrador del grupo.
  assert.equal(api.isBotAdminForMetadata(botPnOnly, { participants: [
    { id: '15550000000@s.whatsapp.net', admin: 'superadmin' },
    { id: '15551234567@s.whatsapp.net', admin: null }
  ]}), false, 'No debe considerar administrador al bot si solo otro miembro lo es');

  // Los JID con sufijo de dispositivo deben conservar el servidor.
  assert.equal(normalizarJid('15551234567:12@s.whatsapp.net'), '15551234567@s.whatsapp.net');

  // La caché LID/PN y la protección del creador siguen funcionando.
  api.registrarEquivalenciaLidPn('13770336251990@lid', '15559990000@s.whatsapp.net');
  assert.equal(api.identidadesCoinciden(['13770336251990@lid'], ['15559990000@s.whatsapp.net']), true);
  assert.equal(api.esCreadorIdentidad('13770336251990@lid'), true);
  assert.equal(api.identidadesCoinciden(['11111111111@lid'], ['15559990000@s.whatsapp.net']), false);

  const admins = api.getGroupAdmins(metadataLid.participants);
  assert.ok(admins.includes('13770336251990@lid'));
  assert.ok(admins.includes('15551234567@s.whatsapp.net'));

  console.log('OK: permisos admin LID/PN, detección propia, falsos positivos y protección del creador verificados.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
