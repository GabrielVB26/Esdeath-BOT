// Esdeath-BOT — administración de grupos y herramientas de stickers.
// Proyecto derivado de Esdeath-BOT; personalización realizada para Hikaru.

// Baileys 7 es ESM: se carga dinámicamente para conservar el resto del proyecto CommonJS.
let makeWASocket;
let DisconnectReason;
let makeCacheableSignalKeyStore;
let useMultiFileAuthState;
let fetchLatestBaileysVersion;
let downloadContentFromMessage;

async function cargarBaileys() {
  const api = await import('@whiskeysockets/baileys');
  makeWASocket = api.default || api.makeWASocket;
  ({ DisconnectReason, makeCacheableSignalKeyStore, useMultiFileAuthState,
    fetchLatestBaileysVersion, downloadContentFromMessage } = api);
  if (typeof makeWASocket !== 'function' || typeof useMultiFileAuthState !== 'function' ||
      typeof makeCacheableSignalKeyStore !== 'function' || typeof fetchLatestBaileysVersion !== 'function' ||
      typeof downloadContentFromMessage !== 'function' || !DisconnectReason) {
    throw new Error('La instalación de @whiskeysockets/baileys no expone todas las funciones requeridas por Esdeath-BOT.');
  }
}
const fs = require('fs')
const path = require('path')
const { solicitarReinicioEsdeath } = require('./esdeath-restart-manager.cjs');
const AntiSpam = require('./fuction/antispam.js');

// Evita que el monitor de index.js interrumpa una actualización controlada.
globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false;

// Rutas de datos de moderación. Deben existir antes de registrar eventos de WhatsApp.
const moderacionPath = './settings/Grupo/Json/moderacion.json';
const banuserPath = './settings/Grupo/Json/usuarios-baneados.json';
function cargarBaneados(){ const d=cargarJsonSimple(banuserPath,{users:[]}); return new Set(Array.isArray(d.users)?d.users.map(normalizarJid).filter(Boolean):[]); }
function guardarBaneados(set){ guardarJsonSimple(banuserPath,{users:[...set].sort()}); }
function identidadObjetivo(info, groupMembers){ const m=obtenerMencionado(info); if(m) return m; return info?.quoted?.participant || info?.quoted?.participantAlt || info?.message?.extendedTextMessage?.contextInfo?.participant || info?.message?.extendedTextMessage?.contextInfo?.participantAlt || null; }
const mutePath = './settings/Grupo/Json/mute.json';
const antifalsosPath = './settings/Grupo/Json/antifalsos.json';
const antispamPath = './settings/Grupo/Json/antispam.json';
const antilinkAvisosPath = './settings/Grupo/Json/antilink_avisos.json';
const antilink2Path = './settings/Grupo/Json/antilink2.json';
const actividadPath = './settings/Grupo/Json/actividad.json';

for (const [file, initial] of [
  [mutePath, { groups: {} }],
  [antifalsosPath, { groups: {} }],
  [antispamPath, { groups: {} }],
  [antilinkAvisosPath, { groups: {} }],
  [antilink2Path, { groups: {} }],
  [actividadPath, {}]
]) {
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(initial, null, 2));
  }
}
const { Boom } = require('@hapi/boom')
const NodeCache = require("node-cache")
const readline = require("readline")
const PhoneNumber = require('awesome-phonenumber')
const cfonts = require('cfonts');
const pino = require('pino')
const util = require("util")
const speed = require("performance-now");
const mimetype = require('mime-types')
const { exec, spawn, execSync } = require("child_process")
let phoneNumber = "5199999999"; // cambiar número
const axios = require("axios")

//color
const chalk = require('chalk')
const color = (text, color) => { return !color ? chalk.green(text) : chalk.keyword(color)(text) };
 
 //baner
const banner = cfonts.render("ESDEATH| BOT", {
  font: 'pallet',
  align: 'center',
  colors: ["blue"]
})
      
const {getExtension, getRandom } =require('./fuction/settings/fuctions.js')

 //Stickers (Calcomanías digitales)
const { sendVideoAsSticker, sendImageAsSticker } = require('./fuction/sticker/rename.js');
const { sendVideoAsSticker2, sendImageAsSticker2 } = require('./fuction/sticker/rename2.js');

;
 
 //Grupos js
     
           // GAMES
// Los módulos de juegos y economía fueron excluidos de esta edición.


      
    // Menu bot js
const Menu = require ('./settings/Bot/Js/menu.js')
// Sin juegos: el bot se centra en administración y stickers.

 //configurar ggrupos
const welkom = JSON.parse(fs.readFileSync('./settings/Grupo/Json/welkom.json')) 
// Antilink: activo por defecto en todos los grupos.
// Se conserva el formato antiguo (array) y las desactivaciones nuevas se guardan en "disabled".
const antilinkPath = './settings/Grupo/Json/antilink.json';
function cargarConfigAntilink() {
  try {
    const raw = JSON.parse(fs.readFileSync(antilinkPath, 'utf8'));
    if (Array.isArray(raw)) return { enabled: raw, disabled: [] };
    return {
      enabled: Array.isArray(raw?.enabled) ? raw.enabled : [],
      disabled: Array.isArray(raw?.disabled) ? raw.disabled : []
    };
  } catch {
    return { enabled: [], disabled: [] };
  }
}
function guardarConfigAntilink(data) {
  fs.mkdirSync(path.dirname(antilinkPath), { recursive: true });
  fs.writeFileSync(antilinkPath, JSON.stringify({
    enabled: [...new Set(data.enabled || [])],
    disabled: [...new Set(data.disabled || [])]
  }, null, 2) + '\n');
}
function antiLinkActivo(grupo) {
  const cfg = cargarConfigAntilink();
  return !cfg.disabled.includes(grupo); // ON de fábrica; solo OFF explícito lo desactiva.
}
function contieneEnlaceWhatsApp(texto = '') {
  const t = String(texto).replace(/[\u200B-\u200D\uFEFF]/g, '').toLowerCase();
  return [
    /(?:https?:\/\/)?(?:www\.)?chat\.whatsapp\.com(?:[\/?#:\s]|$)/i,
    /(?:https?:\/\/)?(?:www\.)?wa\.me(?:[\/?#:\s]|$)/i,
    /(?:https?:\/\/)?(?:www\.)?api\.whatsapp\.com(?:[\/?#:\s]|$)/i,
    /(?:https?:\/\/)?(?:www\.)?whatsapp\.com\/(?:channel|invite|groups?|send)(?:[\/?#:\s]|$)/i
  ].some(re => re.test(t));
}
function antiLink2Activo(grupo) {
  const data = cargarJsonSimple(antilink2Path, { groups: {} });
  return data.groups?.[grupo] === true; // Desactivado por defecto.
}
function establecerAntiLink2(grupo, activo) {
  const data = cargarJsonSimple(antilink2Path, { groups: {} });
  if (!data.groups || typeof data.groups !== 'object') data.groups = {};
  data.groups[grupo] = Boolean(activo);
  guardarJsonSimple(antilink2Path, data);
}
function contieneCualquierEnlace(texto = '') {
  const limpio = String(texto).replace(/[\u200B-\u200D\uFEFF]/g, ' ');
  const candidatos = limpio.match(/(?:https?:\/\/|www\.)[^\s<>]+|(?:^|[\s(])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?::\d{2,5})?(?:[/?#][^\s<>]*)?/ig) || [];
  return candidatos.some(candidato => {
    try {
      const url = new URL(/^https?:\/\//i.test(candidato) ? candidato : `https://${candidato.replace(/^www\./i, 'www.')}`);
      return Boolean(url.hostname && url.hostname.includes('.') && url.hostname.split('.').every(parte => parte.length > 0));
    } catch { return false; }
  });
}
let bngp = JSON.parse(fs.readFileSync('./settings/Grupo/Json/grupo.json'))
// 𝚃𝙸𝙼𝙴
const moment = require("moment-timezone") 
const time = moment.tz('America/Caracas').format('DD/MM HH:mm:ss')
const horap = moment().format('HH')
var timeFt ='Saludos ❄️'
if (horap >= '01' && horap <= '05') {
  timeFt = '𝘽𝙪𝙚𝙣𝙤𝙨 𝙙𝙞𝙖𝙨 ❄️'
} else if (horap >= '05' && horap <= '12') {
  timeFt = '𝘽𝙪𝙚𝙣𝙤𝙨 𝙙𝙞𝙖𝙨 ☀️'
} else if (horap >= '12' && horap <= '18') {
  timeFt = '𝘽𝙪𝙚𝙣𝙖𝙨 𝙩𝙖𝙧𝙙𝙚𝙨 ⛅'
} else if (horap >= '18' && horap <= '23') {
  timeFt = '𝙗𝙪𝙚𝙣𝙖𝙨 𝙣𝙤𝙘𝙝𝙚𝙨 🌑'
}



 //Configuraciones 
var { owner } = require("./settings/settings.json");

// Imágenes oficiales del bot: menú y avisos visuales.
// Se selecciona una al azar para evitar repetir siempre la misma.
const BOT_IMAGES = [
  "https://i.postimg.cc/W3QZX2Gt/IMG-20261024-WA0147.jpg",
  "https://i.postimg.cc/Bvb138pw/038b18063cb2d3beef0da5acc4765177.jpg",
  "https://i.postimg.cc/MGLfpWrb/e5fa8e6922178fe9367dfaa32e814a53.jpg",
  "https://i.postimg.cc/15KgN0jZ/e4d824ad41c4339de6c16d1bcc7d499c.jpg"
];

const getBotImage = () => BOT_IMAGES[Math.floor(Math.random() * BOT_IMAGES.length)];        
const prefixo = ['.', '#', '/', '!', '?', '*', '•']; // Prefijos compatibles



const pairingCode = true;

const useMobile = process.argv.includes("--mobile")
// No forzar el modo TTY/raw: después de un reinicio supervisado, Termux puede
// conservar stdin como flujo heredado sin permitir setRawMode (EIO).
// terminal:false mantiene readline funcional sin cambiar el modo de la terminal.
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false
});
rl.on('error', (error) => {
  console.error('[TERMINAL] Error leyendo la entrada:', error?.message || error);
});
const question = (text) => new Promise((resolve) => rl.question(text, resolve))

function esParticipanteAdministrador(participante) {
  return Boolean(participante && (
    participante.admin === 'admin' || participante.admin === 'superadmin' ||
    participante.isAdmin === true || participante.isSuperAdmin === true
  ));
}

function identidadesDeParticipante(participante) {
  if (!participante) return [];
  const identidades = [participante.id, participante.lid, participante.phoneNumber, participante.jid];
  // Algunas fuentes entregan phoneNumber como número simple y otras como JID.
  for (const valor of identidades.slice()) {
    const texto = String(valor || '').trim();
    if (/^\+?\d{7,15}$/.test(texto)) identidades.push(`${texto.replace(/\D/g, '')}@s.whatsapp.net`);
  }
  return [...new Set(identidades.filter(Boolean))];
}

function getGroupAdmins(participants) {
  const admins = [];
  for (const participante of participants || []) {
    if (!esParticipanteAdministrador(participante)) continue;
    for (const id of identidadesDeParticipante(participante)) {
      if (!admins.includes(id)) admins.push(id);
    }
  }
  return admins;
}

// Estas funciones viven fuera de messages.upsert porque también las usan
// los eventos de solicitudes de ingreso y de participantes.
const removeAccents = (str = '') => String(str).normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Lista blanca por región telefónica ISO. Incluye países americanos
// hispanohablantes, angloparlantes y lusófonos, además de España,
// Portugal, Andorra y Guinea Ecuatorial. PR se incluye como territorio
// hispanohablante asociado al plan +1.
const ANTIFALSOS_PAISES_PERMITIDOS = new Set([
  // América hispanohablante
  'AR','BO','CL','CO','CR','CU','DO','EC','SV','GT','HN','MX','NI','PA','PY','PE','PR','UY','VE',
  // América angloparlante
  'AG','BS','BB','BZ','CA','DM','GD','GY','JM','KN','LC','VC','TT','US',
  // América lusófona
  'BR',
  // Europa y África
  'AD','ES','PT','GQ'
]);

function normalizarJid(jid) {
  const valor = String(jid || '').trim().toLowerCase();
  // Quitar el sufijo de dispositivo sin perder el servidor del JID.
  // Ejemplo: 15551234567:12@s.whatsapp.net -> 15551234567@s.whatsapp.net
  return valor.replace(/:(\d+)(?=@)/, '');
}

function variantesNumeroWhatsApp(numero) {
  const n = String(numero || '').replace(/\D/g, '');
  if (!n) return [];
  const out = new Set([n]);
  // WhatsApp puede representar móviles argentinos como 549... o 54....
  if (n.startsWith('54') && !n.startsWith('549') && n.length >= 11) out.add('549' + n.slice(2));
  if (n.startsWith('549') && n.length >= 12) out.add('54' + n.slice(3));
  return [...out];
}

function mismoNumeroWhatsApp(a, b) {
  const A = new Set(variantesNumeroWhatsApp(a));
  return variantesNumeroWhatsApp(b).some(v => A.has(v));
}

function mismoJid(a, b) {
  return identidadesCoinciden([a], [b]);
}

function cargarJsonSimple(filePath, inicial) {
  try {
    if (!fs.existsSync(filePath)) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(inicial, null, 2) + '\n');
      return JSON.parse(JSON.stringify(inicial));
    }
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (e) {
    console.log(`[ESDEATH JSON] ${filePath}: ${e.message}`);
    return JSON.parse(JSON.stringify(inicial));
  }
}

function guardarJsonSimple(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n');
}

// Las protecciones principales vienen activadas de fábrica.
// Un grupo solo las desactiva cuando guarda explícitamente false.
function funcionActivaPorDefecto(filePath, grupo, defecto = true) {
  const data = cargarJsonSimple(filePath, { groups: {} });
  const valor = data?.groups?.[grupo];
  return typeof valor === 'boolean' ? valor : defecto;
}

// Caché bidireccional PN <-> LID. Baileys 7 usa LID como identidad
// principal en muchos grupos; nunca se debe comparar solo el texto del JID.
const equivalenciasLidPn = new Map();
const consultasIdentidadRecientes = new Map();

function registrarEquivalenciaLidPn(identidadA, identidadB) {
  const a = normalizarJid(identidadA);
  const b = normalizarJid(identidadB);
  if (!a || !b || a === b) return;
  const aEsLid = a.endsWith('@lid');
  const bEsLid = b.endsWith('@lid');
  const aEsPn = a.endsWith('@s.whatsapp.net');
  const bEsPn = b.endsWith('@s.whatsapp.net');
  if (!((aEsLid && bEsPn) || (aEsPn && bEsLid))) return;
  for (const [origen, destino] of [[a, b], [b, a]]) {
    if (!equivalenciasLidPn.has(origen)) equivalenciasLidPn.set(origen, new Set());
    equivalenciasLidPn.get(origen).add(destino);
  }
}

function clavesIdentidadWhatsApp(...identidades) {
  const claves = new Set();
  const pendientes = identidades.flat(Infinity).filter(Boolean).map(normalizarJid);
  while (pendientes.length) {
    const limpio = pendientes.pop();
    if (!limpio || claves.has(limpio)) continue;
    claves.add(limpio);
    if (limpio.endsWith('@s.whatsapp.net')) {
      const numero = limpio.split('@')[0].replace(/\D/g, '');
      for (const variante of variantesNumeroWhatsApp(numero)) claves.add(`${variante}@s.whatsapp.net`);
    }
    for (const alias of equivalenciasLidPn.get(limpio) || []) {
      if (!claves.has(alias)) pendientes.push(alias);
    }
  }
  return claves;
}

function identidadesCoinciden(identidadesA, identidadesB) {
  const a = clavesIdentidadWhatsApp(identidadesA);
  const b = clavesIdentidadWhatsApp(identidadesB);
  for (const clave of a) if (b.has(clave)) return true;
  return false;
}

async function sincronizarMapaIdentidades(sock, identidades = [], participantes = []) {
  const candidatos = [...identidades.flat(Infinity).filter(Boolean)];
  for (const p of participantes || []) {
    const telefono = String(p?.phoneNumber || '').trim();
    const telefonoJid = telefono && !telefono.includes('@')
      ? `${telefono.replace(/\D/g, '')}@s.whatsapp.net`
      : telefono;
    const ids = [p?.id, p?.lid, telefonoJid, p?.jid].filter(Boolean);
    candidatos.push(...ids);
    const pn = ids.find(id => normalizarJid(id).endsWith('@s.whatsapp.net'));
    const lid = ids.find(id => normalizarJid(id).endsWith('@lid'));
    if (pn && lid) registrarEquivalenciaLidPn(lid, pn);
  }
  const unicos = [...new Set(candidatos.map(normalizarJid).filter(Boolean))];
  const pns = unicos.filter(id => id.endsWith('@s.whatsapp.net'));
  const lids = unicos.filter(id => id.endsWith('@lid'));
  const ahora = Date.now();
  for (const lid of lids) {
    if (ahora - (consultasIdentidadRecientes.get(lid) || 0) < 30000) continue;
    consultasIdentidadRecientes.set(lid, ahora);
    try {
      const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(lid);
      if (pn) registrarEquivalenciaLidPn(lid, pn);
    } catch {}
  }
  for (const pn of pns) {
    if (ahora - (consultasIdentidadRecientes.get(pn) || 0) < 30000) continue;
    consultasIdentidadRecientes.set(pn, ahora);
    try {
      const lid = await sock?.signalRepository?.lidMapping?.getLIDForPN?.(pn);
      if (lid) registrarEquivalenciaLidPn(lid, pn);
    } catch {}
  }
  // El propietario está configurado como LID; resolverlo al arrancar permite
  // protegerlo también cuando los metadatos del grupo solo contienen su PN.
  const ownerJid = normalizarJid(owner);
  if (ownerJid.endsWith('@lid')) {
    try {
      const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(ownerJid);
      if (pn) registrarEquivalenciaLidPn(ownerJid, pn);
    } catch {}
  }
}

// Protección permanente del creador: ninguna herramienta de moderación del bot
// puede sancionar, silenciar, expulsar o degradar a la identidad configurada.
function esCreadorIdentidad(...identidades) {
  return identidadesCoinciden(identidades, [owner]);
}

function identidadesPropiasBot(sock) {
  const me = sock?.__esdeathCreds?.me || {};
  return [...new Set([
    me.id, me.lid, sock?.user?.id, sock?.user?.lid,
    sock?.user?.jid, sock?.user?.phoneNumber
  ].filter(Boolean).map(normalizarJid))];
}

function esAdminFlexible(sock, participantes = []) {
  const identidadesBot = identidadesPropiasBot(sock);
  if (!identidadesBot.length) return false;

  // Comparar contra el registro completo del participante evita depender de
  // que Baileys entregue el mismo formato (LID o PN) en ambos objetos.
  return (participantes || []).some(participante =>
    esParticipanteAdministrador(participante) &&
    identidadesCoinciden(identidadesBot, identidadesDeParticipante(participante))
  );
}

function encontrarMiembroBot(sock, participantes = []) {
  const identidadesBot = identidadesPropiasBot(sock);
  if (!identidadesBot.length) return null;
  return (participantes || []).find(participante =>
    identidadesCoinciden(identidadesBot, identidadesDeParticipante(participante))
  ) || null;
}

function obtenerMiembroPorIdentidad(miembros, jid) {
  return (miembros || []).find(p =>
    mismoJid(p?.id, jid) || mismoJid(p?.lid, jid) || mismoJid(p?.phoneNumber, jid)
  );
}

function obtenerMencionado(info) {
  const context = info?.message?.extendedTextMessage?.contextInfo
    || info?.message?.contextInfo
    || null;
  if (context?.mentionedJid?.length) return context.mentionedJid[0];
  if (context?.participant) return context.participant;
  if (context?.participantAlt) return context.participantAlt;
  return null;
}

function obtenerMencionExplicita(info) {
  const context = info?.message?.extendedTextMessage?.contextInfo
    || info?.message?.contextInfo
    || null;
  return context?.mentionedJid?.[0] || null;
}

function obtenerObjetivo(info, argumento, miembros = []) {
  const citado = obtenerMencionado(info);
  if (citado) return citado;
  const mencionado = obtenerMencionExplicita(info);
  if (mencionado) return mencionado;
  const numero = String(argumento || '').replace(/[^0-9]/g, '');
  if (!numero) return null;
  const encontrado = miembros.find(p => [p?.id, p?.lid, p?.phoneNumber].filter(Boolean).some(id => {
    const raw = String(id).split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
    return mismoNumeroWhatsApp(raw, numero);
  }));
  return encontrado?.id || encontrado?.lid || `${numero}@s.whatsapp.net`;
}

function esObjetivoValido(jid) {
  return typeof jid === 'string' && /@(s\.whatsapp\.net|lid)$/.test(jid);
}

function obtenerNumeroRealAntifalsos(identidades = []) {
  const lista = Array.isArray(identidades) ? identidades : [identidades];
  for (const identidad of lista) {
    const valor = String(identidad || '').trim().toLowerCase();
    if (!valor || valor.endsWith('@lid')) continue;
    let numero = '';
    if (valor.endsWith('@s.whatsapp.net')) {
      numero = valor.split('@')[0].split(':')[0].replace(/\D/g, '');
    } else if (/^\+?\d{7,15}$/.test(valor)) {
      numero = valor.replace(/\D/g, '');
    }
    if (numero.length >= 7 && numero.length <= 15) return numero;
  }
  return null;
}

// Devuelve permitido/no permitido/sin verificar. Nunca se deduce un país
// a partir de un LID aislado ni se expulsa cuando no se puede resolver el PN.
function estadoAntifalsosParticipante(jid, participantes = []) {
  const miembro = obtenerMiembroPorIdentidad(participantes, jid);
  const identidades = [jid, ...identidadesDeParticipante(miembro)];
  if (esCreadorIdentidad(...identidades)) return 'permitido';

  // Aprovechar equivalencias PN<->LID ya resueltas por Baileys.
  for (const identidad of [...identidades]) {
    for (const alias of equivalenciasLidPn.get(normalizarJid(identidad)) || []) {
      identidades.push(alias);
    }
  }
  const numero = obtenerNumeroRealAntifalsos(identidades);
  if (!numero) return 'sin_verificar';

  try {
    const parsed = new PhoneNumber(`+${numero}`);
    if (!parsed.isValid()) return 'sin_verificar';
    const region = parsed.getRegionCode();
    if (!region) return 'sin_verificar';
    return ANTIFALSOS_PAISES_PERMITIDOS.has(String(region).toUpperCase())
      ? 'permitido'
      : 'no_permitido';
  } catch {
    return 'sin_verificar';
  }
}

function esParticipanteAntifalso(jid, participantes = []) {
  return estadoAntifalsosParticipante(jid, participantes) === 'no_permitido';
}

function isBotAdminForMetadata(sock, metadata) {
  return esAdminFlexible(sock, metadata?.participants || []);
}

let reconnectAttempts = 0;
let reconnectTimer = null;
const groupMetadataCache = global.__ESDEATH_GROUP_META_CACHE || (global.__ESDEATH_GROUP_META_CACHE = new Map());
const groupMetadataVersions = global.__ESDEATH_GROUP_META_VERSIONS || (global.__ESDEATH_GROUP_META_VERSIONS = new Map());
function versionMetadatosGrupo(jid) {
  return groupMetadataVersions.get(jid) || 0;
}
function guardarMetadatosGrupoSiVigentes(jid, metadata, version = versionMetadatosGrupo(jid)) {
  if (!jid || version !== versionMetadatosGrupo(jid)) return false;
  groupMetadataCache.set(jid, { at: Date.now(), data: metadata });
  return true;
}
function invalidarMetadatosGrupo(jid) {
  if (!jid) return;
  groupMetadataVersions.set(jid, versionMetadatosGrupo(jid) + 1);
  groupMetadataCache.delete(jid);
}

async function startProo() {
  console.clear();
  console.log(banner.string);
  console.log(chalk.cyanBright("❄️Esdeath-BOT"));

  // Estado de sesión. Si una escritura interrumpida dejó creds.json vacío o
  // inválido, recuperamos únicamente una copia local previamente validada.
  const sessionDir = path.resolve('./session');
  const credsPath = path.join(sessionDir, 'creds.json');
  const credsBackupPath = path.join(sessionDir, 'creds.json.esdeath-backup');
  fs.mkdirSync(sessionDir, { recursive: true });
  const esCredencialValida = (filePath) => {
    try {
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return data && data.registered === true && data.me && typeof data.me === 'object';
    } catch {
      return false;
    }
  };
  if (!esCredencialValida(credsPath) && esCredencialValida(credsBackupPath)) {
    const restorePath = `${credsPath}.restore-${process.pid}`;
    fs.copyFileSync(credsBackupPath, restorePath);
    fs.renameSync(restorePath, credsPath);
    console.log(chalk.green('♻️ Credenciales recuperadas desde el respaldo local seguro.'));
  }

  const { state, saveCreds } = await useMultiFileAuthState(sessionDir);
  // Baileys emite creds.update sin esperar la promesa del listener. Serializamos
  // las escrituras y guardamos una copia validada antes de permitir reinicios.
  let saveCredsQueue = Promise.resolve();
  let saveCredsError = null;
  const persistirCredenciales = () => {
    saveCredsQueue = saveCredsQueue.then(async () => {
      await saveCreds();
      if (esCredencialValida(credsPath)) {
        const tempBackup = `${credsBackupPath}.tmp-${process.pid}`;
        fs.copyFileSync(credsPath, tempBackup);
        fs.renameSync(tempBackup, credsBackupPath);
        try { fs.chmodSync(credsBackupPath, 0o600); } catch {}
      }
      saveCredsError = null;
    }).catch((error) => {
      saveCredsError = error;
      console.error('[SESIÓN] No se pudieron guardar las credenciales:', error?.message || error);
    });
    return saveCredsQueue;
  };
  globalThis.__ESDEATH_FLUSH_AUTH_STATE = async () => {
    await saveCredsQueue;
    if (saveCredsError) throw saveCredsError;
  };
  // La consulta de la versión Web puede fallar temporalmente por red/DNS.
  // En ese caso dejamos que Baileys 7.2.1 use su versión integrada, en vez
  // de impedir que el bot arranque por una consulta externa fallida.
  let version;
  try {
    const latest = await fetchLatestBaileysVersion();
    if (Array.isArray(latest?.version) && latest.version.length >= 3) {
      version = latest.version;
    } else {
    }
  } catch (error) {
  }
  const msgRetryCounterCache = new NodeCache();

  // Crear socket
  const socketOptions = {
    logger: pino({ level: "silent" }),
    printQRInTerminal: false, // Desactivado para no mostrar QR
    browser: ["Ubuntu", "Chrome", "20.0.04"],
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "fatal" }))
    },
    markOnlineOnConnect: false,
    generateHighQualityLinkPreview: true,
    cachedGroupMetadata: async (jid) => {
      const cached = groupMetadataCache.get(jid);
      if (cached?.data && Date.now() - cached.at < 5 * 60 * 1000) return cached.data;
      let version = versionMetadatosGrupo(jid);
      try {
        let metadata;
        for (let intento = 0; intento < 2; intento++) {
          metadata = await sock.groupMetadata(jid);
          if (guardarMetadatosGrupoSiVigentes(jid, metadata, version)) return metadata;
          // Hubo un cambio de participantes mientras la consulta estaba en curso.
          // Repetimos una vez para no entregar al socket una respuesta ya obsoleta.
          version = versionMetadatosGrupo(jid);
        }
        return metadata;
      } catch {
        return cached?.data;
      }
    },
    msgRetryCounterCache,
    // Opciones oficiales de Baileys 7.2.x para gestionar reintentos de mensajes.
    enableRecentMessageCache: true,
    maxMsgRetryCount: 5,
    syncFullHistory: false,
  };
  // Solo se sobrescribe la versión cuando la consulta devolvió un valor válido.
  if (version) socketOptions.version = version;
  const sock = makeWASocket(socketOptions);

  // Referencia estable a las credenciales reales de la sesión para comparar
  // el ID propio del bot con los participantes administradores del grupo.
  sock.__esdeathCreds = state.creds;
  await sincronizarMapaIdentidades(sock, [owner, state.creds?.me?.id, state.creds?.me?.lid]);

  // 🟢 Si no hay sesión registrada, generar el código de vinculación de 8 dígitos
  if (!state.creds.registered) {
    let number = await question(
      chalk.blue("❄️ Ingrese el número del dispositivo (con código de país): ")
    );
    rl.close();
    number = number.replace(/[^0-9]/g, "");

    if (!number) {
      console.log(chalk.red("❌ Error lógico: El número es inexistente."));
      process.exit(1);
    }

    console.log(chalk.cyan("⏱️  Solicitando sello de vinculación a los servidores..."));
    try {
      const code = await sock.requestPairingCode(number);
      console.log(chalk.bgBlue.white("❄️ SELLO DE VINCULACIÓN:"), chalk.bold.white(code));
    } catch (err) {
      console.error(chalk.red("❌ La conexion ha sido interrumpida"), err.message);
      process.exit(1);
    }
  }


  // 🔄 Monitorear el estado de conexión
  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect } = update;

    if (connection === "close") {
      const reason = new Boom(lastDisconnect?.error)?.output?.statusCode;
      if (reason === DisconnectReason.loggedOut) {
        console.log(chalk.red("❌ Conexion cortada: Sesión cerrada. Elimine la carpeta 'session' para restaurar la conexión."));
      } else if (reason === DisconnectReason.connectionReplaced) {
        console.log(chalk.yellow("⚠️ La sesión fue abierta en otro dispositivo. Se detiene la reconexión automática para evitar un ciclo de conexiones."));
      } else {
        console.log(chalk.yellow("⚠️ Problemas de conexión: conexión cerrada."));
        // Reconectar dentro del mismo proceso evita que el supervisor de
        // start.sh cree ciclos de procesos y vuelva a abrir la misma sesión.
        if (!reconnectTimer) {
          const wait = Math.min(30000, 1500 * (2 ** Math.min(reconnectAttempts, 5)));
          reconnectAttempts += 1;
          reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            startProo().catch(err => console.error('[RECONEXIÓN] Error al reiniciar:', err));
          }, wait);
        }
      }
    } else if (connection === "open") {
      reconnectAttempts = 0;
      console.log(chalk.blueBright("✅ Esdeath-BOT: Conexión establecida correctamente."));
      exec("rm -rf tmp && mkdir tmp");

      // Aviso posterior al reinicio: se consume únicamente tras reconectar.
      const avisoReinicioPath = path.join(process.cwd(), '.esdeath-restart-notice.json');
      try {
        if (fs.existsSync(avisoReinicioPath)) {
          const aviso = JSON.parse(fs.readFileSync(avisoReinicioPath, 'utf8'));
          if (aviso?.expiresAt && Date.now() > aviso.expiresAt) {
            fs.rmSync(avisoReinicioPath, { force: true });
          } else if (aviso?.chat && aviso?.text) {
            await sock.sendMessage(aviso.chat, { text: aviso.text });
            fs.rmSync(avisoReinicioPath, { force: true });
          } else {
            fs.rmSync(avisoReinicioPath, { force: true });
          }
        }
      } catch (avisoError) {
        console.error('[REINICIO] No se pudo enviar la confirmación; se conservará para el siguiente intento:', avisoError?.message || avisoError);
      }

    }
  });


  // Mantener la caché de grupos sincronizada para reducir consultas repetidas.
  sock.ev.on('groups.update', (updates = []) => {
    for (const update of updates) {
      invalidarMetadatosGrupo(update.id);
    }
  });
  sock.ev.on('group-participants.update', (event) => {
    if (!event?.id) return;
    // No reutilizar metadatos anteriores al cambio de rol. No precargamos aquí:
    // WhatsApp puede entregar el evento antes de que el nuevo rol esté visible.
    // La siguiente consulta del grupo hará una lectura fresca y actualizará la caché.
    invalidarMetadatosGrupo(event.id);
  });

  // Guardar credenciales de forma serializada y con respaldo validado.
  sock.ev.on("creds.update", persistirCredenciales);



    
               // 𝙲𝙾𝙽𝙴𝚇𝙸𝙾𝙽 
        // 𝙱𝙸𝙴𝙽𝚅𝙴𝙽𝙸𝙳𝙰 𝚈 𝙳𝙴𝚂𝙿𝙴𝙳𝙸𝙳𝙰 
// Helpers puros para asegurar que solo los ingresos verificados reciban bienvenida.
function filtrarParticipantesVerificados(participantes, resultado) {
  return (participantes || []).filter(jid => resultado?.estados?.get(jid) === 'permitido');
}

function registrarBienvenidaUnaVez(mapa, clave, ahora = Date.now(), ventana = 30 * 1000) {
  const registro = mapa.get(clave);
  const expira = typeof registro === 'number' ? registro : registro?.expira;
  if (Number.isFinite(expira) && expira > ahora) return false;
  mapa.set(clave, { expira: ahora + ventana });
  return true;
}

// Una salida invalida la deduplicación del ingreso anterior. Así, si la misma
// persona vuelve a entrar incluso pocos segundos después, recibe bienvenida
// otra vez; los eventos duplicados del mismo ingreso siguen filtrándose.
function limpiarBienvenidaAlSalir(mapa, grupo, participantes) {
  for (const jid of participantes || []) {
    mapa.delete(`${grupo}|ingreso|${jid}`);
    // Limpiar claves antiguas por compatibilidad con registros previos.
    mapa.delete(`${grupo}|add|${jid}`);
    mapa.delete(`${grupo}|invite|${jid}`);
    mapa.delete(`${grupo}|join|${jid}`);
  }
}

// AntiFalsos y bienvenida comparten una decisión por ingreso. Si el filtro
// está activo y no puede verificar a alguien, la bienvenida queda en espera.
const antifalsosResultadosIngreso = new WeakMap();
const antifalsosEventosEnCurso = new Map();
const bienvenidasProcesadas = new Map();
const VENTANA_DEDUPLICACION_INGRESO = 30 * 1000;

function limpiarDeduplicacionIngreso(mapa, ahora = Date.now()) {
  for (const [clave, registro] of mapa) {
    const expira = typeof registro === 'number' ? registro : registro?.expira;
    if (!Number.isFinite(expira) || expira <= ahora) mapa.delete(clave);
  }
}

function normalizarParticipantesEvento(anu) {
  return [...new Set((anu?.participants || []).map(p => typeof p === 'string' ? p : (p?.id || p?.lid || p?.phoneNumber)).filter(Boolean))];
}

function claveEventoIngreso(anu) {
  const participantes = normalizarParticipantesEvento(anu).sort();
  return `${anu?.id || ''}|${anu?.action || ''}|${participantes.join(',')}`;
}

async function procesarIngresoAntifalsos(anu) {
  const resultado = { activo: false, estados: new Map(), metadata: null };
  const ingresos = normalizarParticipantesEvento(anu);
  try {
    const cfg = cargarJsonSimple(antifalsosPath, { groups: {} });
    if (cfg.groups?.[anu.id] !== true) return resultado;
    resultado.activo = true;

    // Una consulta fallida o permisos insuficientes no equivalen a permitir.
    const metadata = await sock.groupMetadata(anu.id);
    resultado.metadata = metadata || null;
    if (!metadata || !Array.isArray(metadata.participants) ||
        !await isBotAdminForMetadata(sock, metadata)) {
      for (const jid of ingresos) resultado.estados.set(jid, 'sin_verificar');
      console.log(`[ANTIFALSOS] No se pudo verificar el ingreso en ${anu.id}: metadatos o permisos insuficientes.`);
      return resultado;
    }

    await sincronizarMapaIdentidades(sock, [owner, ...ingresos], metadata.participants);
    const rechazados = [];
    for (const jid of ingresos) {
      if (identidadesCoinciden([jid], identidadesPropiasBot(sock))) {
        resultado.estados.set(jid, 'permitido');
        continue;
      }
      const estado = estadoAntifalsosParticipante(jid, metadata.participants);
      resultado.estados.set(jid, estado);
      if (estado === 'no_permitido') rechazados.push(jid);
    }

    if (rechazados.length) {
      try {
        await sock.groupParticipantsUpdate(anu.id, rechazados, 'remove');
        // Aunque la API no confirme cada expulsión, nunca se da bienvenida a
        // un número ya clasificado como no permitido.
        for (const jid of rechazados) {
          try { await sock.sendMessage(anu.id, { text: '🚫 Número no permitido en este grupo.' }); }
          catch (sendError) { console.log('[ANTIFALSOS] No se pudo enviar el aviso:', sendError?.message || sendError); }
        }
        console.log(`[ANTIFALSOS] Solicitud de eliminación en ${anu.id}: ${rechazados.join(', ')}`);
      } catch (error) {
        console.log('[ANTIFALSOS] No se pudo completar la eliminación:', error?.message || error);
      }
    }
  } catch (error) {
    // Fallo cerrado: todos los participantes de este evento quedan sin verificar.
    if (resultado.activo) {
      for (const jid of ingresos) resultado.estados.set(jid, 'sin_verificar');
    }
    console.log('[ANTIFALSOS] Error durante la comprobación:', error?.message || error);
  }
  return resultado;
}

// AntiFalsos realiza una sola comprobación por evento; si no puede verificar, falla cerrado.
sock.ev.on('group-participants.update', (anu) => {
  if (!['add', 'invite', 'join'].includes(String(anu?.action || '').toLowerCase()) || !anu?.id) return;
  const cfg = cargarJsonSimple(antifalsosPath, { groups: {} });
  if (cfg.groups?.[anu.id] !== true) return;

  limpiarDeduplicacionIngreso(antifalsosEventosEnCurso);
  const clave = claveEventoIngreso(anu);
  const existente = antifalsosEventosEnCurso.get(clave);
  if (existente && existente.expira > Date.now()) {
    antifalsosResultadosIngreso.set(anu, existente.promesa);
    return existente.promesa;
  }
  const promesa = procesarIngresoAntifalsos(anu);
  antifalsosEventosEnCurso.set(clave, {
    promesa,
    expira: Date.now() + VENTANA_DEDUPLICACION_INGRESO
  });
  antifalsosResultadosIngreso.set(anu, promesa);
  return promesa;
});

sock.ev.on('group-participants.update', async (anu) => {
  if (!anu?.id) return;
  const accionEvento = String(anu.action || '').toLowerCase();
  let participantes = normalizarParticipantesEvento(anu);

  if (['remove', 'leave'].includes(accionEvento)) {
    limpiarBienvenidaAlSalir(bienvenidasProcesadas, anu.id, participantes);
    return;
  }
  if (!welkom.includes(anu.id)) return;

  try {
    const accionIngreso = ['add', 'invite', 'join'].includes(accionEvento);
    let resultadoAntifalsos = null;
    if (accionIngreso) {
      const cfg = cargarJsonSimple(antifalsosPath, { groups: {} });
      if (cfg.groups?.[anu.id] === true) {
        // Se espera una sola verificación del evento; no hay rondas de polling.
        // Si no se puede verificar, se mantiene el comportamiento fail-closed.
        const tareaAntifalsos = antifalsosResultadosIngreso.get(anu);
        resultadoAntifalsos = tareaAntifalsos
          ? await tareaAntifalsos
          : await procesarIngresoAntifalsos(anu);
        participantes = filtrarParticipantesVerificados(participantes, resultadoAntifalsos);
      }
    }

    if (accionIngreso || accionEvento === 'promote') {
      limpiarDeduplicacionIngreso(bienvenidasProcesadas);
      participantes = participantes.filter(jid =>
        registrarBienvenidaUnaVez(bienvenidasProcesadas, `${anu.id}|${accionIngreso ? 'ingreso' : anu.action}|${jid}`)
      );
    }
    if (!participantes.length) return;

    // AntiFalsos ya obtuvo metadatos para su verificación. Reutilizarlos evita
    // una segunda consulta y reduce la demora antes del mensaje de bienvenida.
    let metadata = resultadoAntifalsos?.metadata || null;
    if (!metadata) {
      const cache = groupMetadataCache.get(anu.id);
      if (cache?.data && Array.isArray(cache.data.participants) && Date.now() - cache.at < 5 * 60 * 1000) {
        metadata = cache.data;
      } else {
        try {
          const version = versionMetadatosGrupo(anu.id);
          metadata = await sock.groupMetadata(anu.id);
          guardarMetadatosGrupoSiVigentes(anu.id, metadata, version);
        } catch (metadataError) {
          console.log('[BIENVENIDA] No se pudieron consultar los metadatos:', metadataError?.message || metadataError);
        }
      }
    }
    if (accionIngreso && !Array.isArray(metadata?.participants)) {
      console.log('[BIENVENIDA] No se enviará una cantidad incorrecta: no se pudieron obtener los integrantes actuales.');
      return;
    }
    const grupo = metadata?.subject || 'este grupo';
    const listaMiembros = Array.isArray(metadata?.participants) ? metadata.participants : [];
    // Si WhatsApp entrega el evento unos instantes antes de actualizar la lista
    // de metadatos, sumar solo los nuevos participantes que aún no aparezcan.
    const nuevosNoIncluidos = accionIngreso
      ? participantes.filter(jid => !obtenerMiembroPorIdentidad(listaMiembros, jid)).length
      : 0;
    const miembros = listaMiembros.length + nuevosNoIncluidos;

    for (const num of participantes) {
      if (accionIngreso) {
        const bienvenida = `❄️ *¡BIENVENIDO/A AL GRUPO!* ❄️\n\n👤 ¡Hola, @${String(num).split('@')[0]}!\n\n💙 Nos alegra tenerte aquí.\n\n📜 *Te invitamos a leer las normas del grupo para mantener una buena convivencia.*\n\n❄️ ¡Ahora somos *${miembros} integrantes*! 💙`;
        try {
          await sock.sendMessage(anu.id, {
            image: { url: getBotImage() },
            caption: bienvenida,
            mentions: [num]
          });
        } catch (imageError) {
          console.log('[BIENVENIDA] No se pudo enviar la imagen; se enviará el texto:', imageError?.message || imageError);
          await sock.sendMessage(anu.id, { text: bienvenida, mentions: [num] });
        }
      }

      if (accionEvento === 'promote') {
        const reconocimiento = `
❄️ *¡𝐅𝐄𝐋𝐈𝐂𝐈𝐃𝐀𝐃𝐄𝐒 𝐏𝐎𝐑 𝐓𝐔 𝐏𝐑𝐎𝐌𝐎𝐂𝐈Ó𝐍!*\n
🪪 *Integrante:* @${String(num).split('@')[0]}\n🌐 *Grupo:* ${grupo}\n
Ahora formas parte del equipo de administración. ¡Gracias por asumir esta responsabilidad! Te deseamos mucho éxito y contamos con tu apoyo para mantener un ambiente agradable y ordenado. 💙
`;
        try {
          await sock.sendMessage(anu.id, {
            image: { url: getBotImage() },
            caption: reconocimiento,
            mentions: [num]
          });
        } catch (imageError) {
          console.log('[BIENVENIDA] No se pudo enviar la imagen de promoción:', imageError?.message || imageError);
          await sock.sendMessage(anu.id, { text: reconocimiento, mentions: [num] });
        }
      }
    }
  } catch (e) {
    console.log('Error en bienvenida/promoción:', color(e, 'red'));
  }
});
//Bienvenida y despedidas


// AntiSpam integral: evaluación síncrona de cada mensaje antes de cualquier
// consulta de red; metadatos compartidos por grupo; sanciones protegidas por cooldown.
const antispamEstado = new Map();
const antispamEnProceso = new Set();
const antispamCooldown = new Map();
const antispamMensajesProcesados = new Map();
const antispamMetadatosEnCurso = new Map();
const ANTISPAM_VENTANA_MS = AntiSpam.VENTANA_MS;
const ANTISPAM_LIMITE_MENSAJES = AntiSpam.LIMITE_MENSAJES;
const ANTISPAM_VENCIMIENTO_ADVERTENCIA_MS = AntiSpam.VENCIMIENTO_ADVERTENCIA_MS;

function antiSpamActivo(grupo) {
  return funcionActivaPorDefecto(antispamPath, grupo, true);
}
function obtenerDatosAntiSpam() {
  const data = cargarJsonSimple(antispamPath, { groups: {}, warnings: {} });
  if (!data.groups || typeof data.groups !== 'object') data.groups = {};
  if (!data.warnings || typeof data.warnings !== 'object') data.warnings = {};
  return data;
}
function guardarDatosAntiSpam(data) {
  fs.mkdirSync(path.dirname(antispamPath), { recursive: true });
  const temporal = `${antispamPath}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(temporal, antispamPath);
}
function establecerAntiSpam(grupo, activo) {
  const data = obtenerDatosAntiSpam();
  data.groups[grupo] = Boolean(activo);
  guardarDatosAntiSpam(data);
}
function registrarAntiSpam(grupo, usuario, mensaje) {
  const ahora = Date.now();
  const clave = `${grupo}:${normalizarJid(usuario)}`;
  for (const [k, expira] of antispamCooldown) if (expira <= ahora) antispamCooldown.delete(k);
  // Limitar memoria de grupos/usuarios inactivos en procesos de larga duración.
  if (antispamEstado.size > 2000) {
    for (const [k, estado] of antispamEstado) {
      const activo = (estado?.tiempos || []).some(t => ahora - t < AntiSpam.VENTANA_MS)
        || (estado?.duplicados || []).some(item => ahora - item.at < AntiSpam.DUPLICADOS_VENTANA_MS);
      if (!activo) antispamEstado.delete(k);
      if (antispamEstado.size <= 1500) break;
    }
  }
  const cooldownHasta = antispamCooldown.get(clave) || 0;
  if (cooldownHasta > ahora) {
    return { estado: antispamEstado.get(clave) || AntiSpam.crearEstadoActividad(), excedido: false, enCooldown: true };
  }
  const resultado = AntiSpam.evaluarActividad(
    antispamEstado.get(clave) || AntiSpam.crearEstadoActividad(), mensaje, ahora
  );
  antispamEstado.set(clave, resultado.estado);
  if (resultado.excedido) antispamCooldown.set(clave, ahora + AntiSpam.COOLDOWN_MS);
  return resultado;
}
function limpiarAntiSpam(grupo, usuario) {
  const clave = `${grupo}:${normalizarJid(usuario)}`;
  antispamEstado.delete(clave);
  antispamCooldown.delete(clave);
}
function limpiarAntiSpamGrupo(grupo) {
  const base = `${grupo}:`;
  for (const clave of antispamEstado.keys()) if (clave.startsWith(base)) antispamEstado.delete(clave);
  for (const clave of antispamCooldown.keys()) if (clave.startsWith(base)) antispamCooldown.delete(clave);
}
function obtenerAdvertenciaAntiSpam(grupo, usuario) {
  const data = obtenerDatosAntiSpam();
  const clave = normalizarJid(usuario);
  const ahora = Date.now();
  const registro = data.warnings?.[grupo]?.[clave];
  if (!AntiSpam.advertenciaVigente(registro, ahora)) {
    if (registro) {
      delete data.warnings[grupo][clave];
      guardarDatosAntiSpam(data);
    }
    return 0;
  }
  return Math.max(0, Math.min(1, Number(registro.count) || 0));
}
function guardarAdvertenciaAntiSpam(grupo, usuario, count) {
  const data = obtenerDatosAntiSpam();
  const clave = normalizarJid(usuario);
  if (!data.warnings[grupo]) data.warnings[grupo] = {};
  data.warnings[grupo][clave] = {
    count: Math.max(0, Math.min(1, Number(count) || 0)),
    expiresAt: Date.now() + ANTISPAM_VENCIMIENTO_ADVERTENCIA_MS
  };
  guardarDatosAntiSpam(data);
}
function limpiarAdvertenciaAntiSpam(grupo, usuario) {
  const data = obtenerDatosAntiSpam();
  const clave = normalizarJid(usuario);
  if (data.warnings?.[grupo]?.[clave]) {
    delete data.warnings[grupo][clave];
    guardarDatosAntiSpam(data);
  }
}
async function obtenerMetadatosAntiSpam(grupo) {
  const cache = groupMetadataCache.get(grupo);
  if (cache?.data && Array.isArray(cache.data.participants) && Date.now() - cache.at < 5 * 60 * 1000) {
    return cache.data;
  }
  if (antispamMetadatosEnCurso.has(grupo)) return antispamMetadatosEnCurso.get(grupo);
  const tarea = (async () => {
    const version = versionMetadatosGrupo(grupo);
    const metadata = await sock.groupMetadata(grupo);
    guardarMetadatosGrupoSiVigentes(grupo, metadata, version);
    return metadata;
  })();
  antispamMetadatosEnCurso.set(grupo, tarea);
  try { return await tarea; }
  finally { if (antispamMetadatosEnCurso.get(grupo) === tarea) antispamMetadatosEnCurso.delete(grupo); }
}

async function procesarMensajeAntiSpam(info) {
  try {
    if (!info?.message || info.key?.fromMe) return;
    const grupo = String(info.key?.remoteJid || '');
    if (!grupo.endsWith('@g.us') || !antiSpamActivo(grupo) || !AntiSpam.mensajeTieneContenidoDeUsuario(info.message)) return;

    const identidadesEmisor = [...new Set([
      info.key?.participant, info.key?.participantAlt, info.key?.participantPn,
      info.key?.participantLid, info.key?.senderPn, info.key?.senderLid
    ].filter(Boolean))];
    if (!identidadesEmisor.length || esCreadorIdentidad(...identidadesEmisor)) return;

    // Registrar el mensaje antes de consultar metadatos: una ráfaga no se pierde
    // mientras Baileys/WhatsApp tarda en responder a groupMetadata.
    const claveMensaje = `${grupo}:${info.key?.id || ''}`;
    const ahora = Date.now();
    for (const [clave, expira] of antispamMensajesProcesados) if (expira <= ahora) antispamMensajesProcesados.delete(clave);
    if (info.key?.id && antispamMensajesProcesados.has(claveMensaje)) return;
    if (info.key?.id) antispamMensajesProcesados.set(claveMensaje, ahora + 60000);

    const emisorProvisional = identidadesEmisor[0];
    const resultado = registrarAntiSpam(grupo, emisorProvisional, info.message);
    if (!resultado.excedido) return;

    const metadata = await obtenerMetadatosAntiSpam(grupo);
    if (!Array.isArray(metadata?.participants)) return;
    await sincronizarMapaIdentidades(sock, identidadesEmisor, metadata.participants);
    const miembro = identidadesEmisor.map(id => obtenerMiembroPorIdentidad(metadata.participants, id)).find(Boolean);
    if (!miembro) return; // Sin identidad confirmada, nunca se sanciona.

    const identidadesConfirmadas = [...identidadesEmisor, miembro.id, miembro.lid, miembro.phoneNumber].filter(Boolean);
    if (esCreadorIdentidad(...identidadesConfirmadas) || esBotIdentidadAntiSpam(sock, identidadesConfirmadas) || esParticipanteAdministrador(miembro)) {
      for (const identidad of identidadesConfirmadas) limpiarAntiSpam(grupo, identidad);
      return;
    }

    const emisor = miembro.id || miembro.lid || miembro.phoneNumber || emisorProvisional;
    const claveSancion = `${grupo}:${normalizarJid(emisor)}`;
    if (antispamEnProceso.has(claveSancion)) return;
    antispamEnProceso.add(claveSancion);
    try {
      const botEsAdmin = isBotAdminForMetadata(sock, metadata);
      const menciones = [emisor];
      const etiqueta = String(emisor).split('@')[0].split(':')[0];
      if (botEsAdmin && info.key?.id) {
        try {
          await sock.sendMessage(grupo, {
            delete: {
              remoteJid: grupo,
              fromMe: false,
              id: info.key.id,
              participant: info.key.participant || miembro.id || emisor
            }
          });
        } catch (error) {
          console.log('[ANTISPAM] No se pudo eliminar el mensaje excedente:', error?.message || error);
        }
      }

      const previas = obtenerAdvertenciaAntiSpam(grupo, emisor);
      const motivo = resultado.rafaga
        ? `Has enviado más de ${ANTISPAM_LIMITE_MENSAJES} mensajes en ${ANTISPAM_VENTANA_MS / 1000} segundos.`
        : `Has repetido el mismo contenido más de ${AntiSpam.LIMITE_DUPLICADOS} veces en ${AntiSpam.DUPLICADOS_VENTANA_MS / 1000} segundos.`;
      if (previas === 0) {
        guardarAdvertenciaAntiSpam(grupo, emisor, 1);
        await sock.sendMessage(grupo, {
          text: `⚠️ *ANTI-SPAM*\n\n@${etiqueta}, ${motivo}\n\n🔔 Esta es tu primera advertencia. Si reincides durante las próximas 24 horas, podrás ser eliminado del grupo.`,
          mentions: menciones
        });
      } else if (botEsAdmin) {
        await sock.sendMessage(grupo, {
          text: `🚫 *ANTI-SPAM*\n\n@${etiqueta} ha reincidido en una conducta de spam.\n\n⛔ Se procederá a su eliminación del grupo.`,
          mentions: menciones
        });
        await new Promise(resolve => setTimeout(resolve, 500));
        try {
          await sock.groupParticipantsUpdate(grupo, [miembro.id || miembro.phoneNumber || emisor], 'remove');
          limpiarAdvertenciaAntiSpam(grupo, emisor);
          for (const identidad of identidadesConfirmadas) limpiarAntiSpam(grupo, identidad);
        } catch (error) {
          console.log('[ANTISPAM] No se pudo expulsar al participante:', error?.message || error);
          await sock.sendMessage(grupo, {
            text: `⚠️ *ANTI-SPAM*\n\nNo pude expulsar a @${etiqueta}. Comprueba que Esdeath-BOT siga siendo administradora.`,
            mentions: menciones
          });
        }
      } else {
        await sock.sendMessage(grupo, {
          text: `⚠️ *ANTI-SPAM*\n\n@${etiqueta} reincidió, pero necesito ser administradora para expulsarlo.`,
          mentions: menciones
        });
      }
    } finally {
      antispamEnProceso.delete(claveSancion);
    }
  } catch (error) {
    console.log('[ANTISPAM] Error al procesar un mensaje:', error?.message || error);
  }
}
function esBotIdentidadAntiSpam(socket, identidades) {
  return identidadesCoinciden(identidades, identidadesPropiasBot(socket));
}
sock.ev.on('messages.upsert', ({ messages = [], type } = {}) => {
  if (type !== 'notify') return;
  // No serializar el lote detrás de consultas de metadatos; cada mensaje registra
  // su actividad de inmediato y comparte la consulta pendiente del grupo.
  for (const info of messages) void procesarMensajeAntiSpam(info);
});

sock.ev.on('messages.upsert', async m => {
 try {
 const info = m.messages[0]
 if (!info.message) return 
 if (info.key && info.key.remoteJid == "status@broadcast") return
 const altpdf = Object.keys(info.message)
 const type = altpdf[0] == "senderKeyDistributionMessage" ? altpdf[1] == "messageContextInfo" ? altpdf[2] : altpdf[1] : altpdf[0]
const content = JSON.stringify(info.message)
const from = info.key.remoteJid
 // Ignorar todos los mensajes privados sin responder ni procesarlos.
 if (!from || !from.endsWith('@g.us')) return;
 const bodyValue = (type === 'conversation') ? info.message.conversation : (type == 'imageMessage') ? info.message.imageMessage.caption : (type == 'videoMessage') ? info.message.videoMessage.caption : (type == 'extendedTextMessage') ? info.message.extendedTextMessage.text : (type == 'buttonsResponseMessage') ? info.message.buttonsResponseMessage.selectedButtonId : (type == 'listResponseMessage') ? info.message.listResponseMessage.singleSelectReply.selectedRowId : (type == 'templateButtonReplyMessage') ? info.message.templateButtonReplyMessage.selectedId : '';
 const body = String(bodyValue ?? '');

const budyValue = (type === 'conversation') ? info.message.conversation : (type === 'extendedTextMessage') ? info.message.extendedTextMessage.text : '';
const budy = String(budyValue ?? '');

const pesValue = (type === 'conversation' && info.message.conversation) ? info.message.conversation : (type == 'imageMessage') && info.message.imageMessage.caption ? info.message.imageMessage.caption : (type == 'videoMessage') && info.message.videoMessage.caption ? info.message.videoMessage.caption : (type == 'extendedTextMessage') && info.message.extendedTextMessage.text ? info.message.extendedTextMessage.text : '';
const pes = String(pesValue ?? '');

const numerodono = [
  `${owner}`
];


const verificarN = async(sla) => {
const [result] = await sock.onWhatsApp(sla)
if(result == undefined) {
enviar("Este usuário no existe en WhatsApp")
} else {
enviar(`${sla} Número existente en WhatsApp con  id: ${result.jid}`)
}
}
    
// Constantes is — resolución flexible de identidades de WhatsApp.
const isGroup = String(info.key.remoteJid || '').endsWith('@g.us');
const participantIdentities = [
  info.key.participant, info.key.participantAlt, info.key.participantPn, info.key.participantLid
].filter(Boolean);
const remoteIdentities = [info.key.remoteJid, info.key.remoteJidAlt, from].filter(Boolean);
const rawSender = isGroup
  ? (participantIdentities[0] || (info.key.fromMe ? sock.user?.id || sock.__esdeathCreds?.me?.id : '') || '')
  : (info.key.fromMe ? String(sock.user?.id || sock.__esdeathCreds?.me?.id || from) : from);
const senderPhone = String(
  [...participantIdentities, ...remoteIdentities, info.key.senderPn]
    .find(id => String(id).endsWith('@s.whatsapp.net')) || ''
).trim();
const senderLid = String(
  [...participantIdentities, ...remoteIdentities, info.key.senderLid]
    .find(id => String(id).endsWith('@lid')) || ''
).trim();
const __esdeathGroupMetaCache = groupMetadataCache;
let groupMetadata = '';
if (isGroup) {
  const cached = __esdeathGroupMetaCache.get(from);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000 && Array.isArray(cached.data?.participants) && cached.data.participants.length) {
    groupMetadata = cached.data;
  } else {
    try {
      const cacheVersion = versionMetadatosGrupo(from);
      groupMetadata = await sock.groupMetadata(from);
      guardarMetadatosGrupoSiVigentes(from, groupMetadata, cacheVersion);
    } catch (e) {
      groupMetadata = cached?.data || { participants: [] };
    }
  }
}
let groupMembers = isGroup ? (groupMetadata.participants || []) : [];
await sincronizarMapaIdentidades(sock, [
  ...participantIdentities, ...remoteIdentities, info.key.senderPn, info.key.senderLid,
  senderPhone, senderLid, owner
], groupMembers);
let sender = rawSender;
let miembroActual = null;
if (isGroup) {
  miembroActual = obtenerMiembroPorIdentidad(groupMembers, rawSender);
  for (const identity of [info.key.participantAlt, info.key.participantPn, info.key.participantLid]) {
    if (!miembroActual && identity) miembroActual = obtenerMiembroPorIdentidad(groupMembers, identity);
  }
  if (!miembroActual) {
    try {
      const cacheVersion = versionMetadatosGrupo(from);
      const fresh = await sock.groupMetadata(from);
      if (fresh?.participants?.length) {
        groupMetadata = fresh;
        groupMembers = fresh.participants;
        guardarMetadatosGrupoSiVigentes(from, fresh, cacheVersion);
        miembroActual = [rawSender, info.key.participantAlt, info.key.participantPn, info.key.participantLid]
          .filter(Boolean).map(identity => obtenerMiembroPorIdentidad(groupMembers, identity)).find(Boolean);
      }
    } catch {}
  }
  if (miembroActual) sender = miembroActual.id || miembroActual.lid || miembroActual.phoneNumber || miembroActual.jid || rawSender;
}
const groupName = isGroup ? groupMetadata.subject : ''
const groupDesc = isGroup ? groupMetadata.desc : ''
const nome = info.pushName ? info.pushName : ''
const groupAdmins = groupMembers.filter(esParticipanteAdministrador);
const Sadm = isGroup ? getGroupAdmins(groupAdmins) :''
const messagesC = String(pes ?? '').trim().split(/ +/).shift().toLowerCase()
let args = String(body ?? '').trim().split(/ +/).slice(1)
let q = args.join(' ')
let text = args.join(' ')
// MULTIPREFIJO
const prefixes = prefixo.map(prefix => prefix.toLowerCase());
// Los comandos también pueden venir en el caption de una imagen o vídeo.
// Baileys los entrega como imageMessage/videoMessage, no como extendedTextMessage.
const rawBudy = String(budy || ((type === 'imageMessage' || type === 'videoMessage') ? pes : '') || '').trim();
const lowerBudy = rawBudy.toLowerCase();
const usedPrefix = prefixes.find(prefix => lowerBudy.startsWith(prefix));
const hasPrefix = Boolean(usedPrefix);
const isCmd = hasPrefix;
const commandSource = hasPrefix ? rawBudy.slice(usedPrefix.length).trim() : rawBudy;
const commandArgs = commandSource ? commandSource.split(/\s+/) : [];
const comando = removeAccents(commandArgs[0] || '').toLowerCase();
args = commandArgs.slice(1);
q = args.join(' ');
text = q;
  // MULTIPREFIJO
const mentions = (teks, memberr, id) => {
(id == null || id == undefined || id == false) ? sock.sendMessage(from, {text: teks.trim(), mentions: memberr}) : sock.sendMessage(from, {text: teks.trim(), mentions: memberr})}
const quoted = info.quoted ? info.quoted : info
const mime = (quoted.info || quoted).Mimetype || ""
const sleep = async (ms) => {return new Promise(resolve => setTimeout(resolve, ms))}
const pushname = info.pushName ? info.pushName : ''
const isBot = info.key.fromMe ? true : false
const senderNumber = sender.split("@")[0]
const botIdentidades = [sock.user?.id, sock.user?.lid, sock.__esdeathCreds?.me?.id, sock.__esdeathCreds?.me?.lid].filter(Boolean);
const BotNumber = botIdentidades.find(id => String(id).endsWith('@s.whatsapp.net')) || botIdentidades[0] || '';
const esBotIdentidad = (...identidades) => identidadesCoinciden(identidades, botIdentidades);
const senderIdentidades = [
   ...participantIdentities, ...remoteIdentities, info.key.senderPn, info.key.senderLid,
   sender, senderPhone, senderLid, miembroActual?.id, miembroActual?.lid, miembroActual?.phoneNumber
 ].filter(Boolean);
 const isOwner = numerodono.some(ownerId =>
   identidadesCoinciden(senderIdentidades, [ownerId])
 );
 const isGroupAdmins = groupAdmins.some(admin =>
   identidadesCoinciden(senderIdentidades, [admin?.id, admin?.lid, admin?.phoneNumber])
 );
 let miembroBot = encontrarMiembroBot(sock, groupMembers);
 let isBotGroupAdmins = esAdminFlexible(sock, groupMembers);

 // Si el bot no aparece como admin en los metadatos almacenados, consultar una
 // copia fresca una sola vez antes de bloquear comandos por falta de permisos.
 // Esto cubre cambios recientes de rol y metadatos LID/PN aún no sincronizados.
 if (isGroup && isCmd && !isBotGroupAdmins) {
   try {
     const cacheVersion = versionMetadatosGrupo(from);
     const metadataFresca = await sock.groupMetadata(from);
     if (Array.isArray(metadataFresca?.participants) && metadataFresca.participants.length) {
       groupMetadata = metadataFresca;
       groupMembers = metadataFresca.participants;
       groupAdmins.splice(0, groupAdmins.length, ...groupMembers.filter(esParticipanteAdministrador));
       guardarMetadatosGrupoSiVigentes(from, metadataFresca, cacheVersion);
       await sincronizarMapaIdentidades(sock, [
         ...identidadesPropiasBot(sock), ...participantIdentities, ...remoteIdentities, owner
       ], groupMembers);
       miembroBot = encontrarMiembroBot(sock, groupMembers);
       isBotGroupAdmins = esAdminFlexible(sock, groupMembers);
     }
   } catch (error) {
     console.log(`[ADMIN] No se pudieron refrescar los metadatos de ${from}: ${error.message}`);
   }
 }

// Bloqueo global de usuarios del bot.
const bannedUsers = cargarBaneados();
if (bannedUsers.has(normalizarJid(sender)) && !isOwner && comando !== 'desbanuser') return;

// ❄️ MUTE: borra automáticamente cualquier mensaje de usuarios silenciados.
// Solo se aplica en grupos y requiere que Esdeath sea administradora.
if (isGroup && !isBot && !isOwner) {
  const muteData = cargarJsonSimple(mutePath, { groups: {} });
  const muted = muteData.groups?.[from] || [];
  const estaMuteado = muted.some(jid => mismoJid(jid, sender));
  if (estaMuteado) {
    if (isBotGroupAdmins) {
      try {
        await sock.sendMessage(from, {
          delete: { remoteJid: from, fromMe: false, id: info.key.id, participant: sender }
        });
      } catch (e) {
        console.log('No se pudo borrar mensaje de usuario muteado:', e.message);
      }
    }
    return;
  }
}

const isUrl = (url) => { return url.match(new RegExp(/https?:\/\/(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&/=]*)/, 'gi')) }
const deviceType = info.key.id.length > 21 ? 'Android' : info.key.id.substring(0, 2) == '3A' ? 'IPhone' : 'WhatsApp web'
const options = { timeZone: 'America/Lima', hour12: false }
const data = new Date().toLocaleDateString('PE', { ...options, day: '2-digit', month: '2-digit', year: '2-digit' })
const hora = new Date().toLocaleTimeString('PE', options) 

           // Constantes if nuevas
  const iswelkom = isGroup ? welkom.includes(from) : false
const isBanGp = isGroup ? bngp.includes(from) : false
 const isAntiLink = isGroup ? antiLinkActivo(from) : false 
 
 // 🟢 Sistema de encendido/apagado global del bot

const estadoPath = './settings/estadoBot.json'


if (!fs.existsSync(estadoPath)) {
  fs.writeFileSync(estadoPath, JSON.stringify({ activo: true }, null, 2))
}
let botActivo = JSON.parse(fs.readFileSync(estadoPath)).activo
function guardarEstadoBot(estado) {
  fs.writeFileSync(estadoPath, JSON.stringify({ activo: estado }, null, 2))
  botActivo = estado
}

//

//MODO ADMIN 

const modoAdminPath = './settings/Grupo/Json/modo_admin.json';
const modoAdminList = fs.existsSync(modoAdminPath) ? JSON.parse(fs.readFileSync(modoAdminPath)) : [];
const isModoAdmin = isGroup ? modoAdminList.includes(from) : false;

// Estado individual por grupo: bot on/off pausa o reanuda Esdeath solo en este grupo.
const estadoGruposPath = './settings/Grupo/Json/estado_grupos.json';
function cargarEstadoGrupos() {
  try {
    const data = JSON.parse(fs.readFileSync(estadoGruposPath, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch { return {}; }
}
function guardarEstadoGrupos(data) {
  fs.mkdirSync(path.dirname(estadoGruposPath), { recursive: true });
  fs.writeFileSync(estadoGruposPath, JSON.stringify(data || {}, null, 2));
}
const estadoGrupos = cargarEstadoGrupos();
const grupoActivo = !isGroup || estadoGrupos[from] !== false;



 //Funciones nuevas
function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
} 
function DLT_FL(file) {
        try {
            fs.unlinkSync(file);
        } catch (error) {
            return;
        }
    }
    
 const enviar = (texto, opciones = {}) => {
 sock.sendMessage(from, { text: texto, ...opciones }, { quoted: info })
 }
 
             // 𝙽iveles
 // Constantes if
 const isImage = type == "imageMessage"
const isVideo = type == "videoMessage"
const isAudio = type == "audioMessage"
const isSticker = type == "stickerMessage"
const isContact = type == "contactMessage"
const isLocation = type == "locationMessage"
const isProduct = type == "productMessage"
const isMedia = (type === "imageMessage" || type === "videoMessage" || type === "audioMessage") 
typeMessage = body.substr(0, 50).replace(/\n/g, "")
if (isImage) typeMessage = "Image"
else if (isVideo) typeMessage = "Video"
else if (isAudio) typeMessage = "Audio"
else if (isSticker) typeMessage = "Sticker"
else if (isContact) typeMessage = "Contact"
else if (isLocation) typeMessage = "Location"
else if (isProduct) typeMessage = "Product"
const isQuotedMsg = type === "extendedTextMessage" && content.includes("textMessage")
const isQuotedImage = type === "extendedTextMessage" && content.includes("imageMessage")
const isQuotedVideo = type === "extendedTextMessage" && content.includes("videoMessage")
const isQuotedDocument = type === "extendedTextMessage" && content.includes("documentMessage")
const isQuotedAudio = type === "extendedTextMessage" && content.includes("audioMessage")
const isQuotedSticker = type === "extendedTextMessage" && content.includes("stickerMessage")
const isQuotedContact = type === "extendedTextMessage" && content.includes("contactMessage")
const isQuotedLocation = type === "extendedTextMessage" && content.includes("locationMessage")
const isQuotedProduct = type === "extendedTextMessage" && content.includes("productMessage")


const getFileBuffer = async (mediakey, MediaType) => {
const stream = await downloadContentFromMessage(mediakey, MediaType)
let buffer = Buffer.from([])
for await(const chunk of stream) {
buffer = Buffer.concat([buffer, chunk]) }
return buffer}



//funcion para mencionar 

// ===================== ESDEATH-BOT: MODERACIÓN Y ACTIVIDAD =====================

const moderacionInicial = {
  palabras: [
    'idiota', 'imbecil', 'imbécil', 'estupido', 'estúpido', 'estupida', 'estúpida',
    'pendejo', 'pendeja', 'cabron', 'cabrón', 'cabrona', 'mierda', 'puto', 'puta',
    'maricon', 'maricón', 'zorra', 'coño', 'gay'
  ],
  advertencias: {},
  activo: {}
};

function cargarJsonSeguro(path, inicial) {
  try {
    if (!fs.existsSync(path)) {
      fs.writeFileSync(path, JSON.stringify(inicial, null, 2) + '\n');
      return JSON.parse(JSON.stringify(inicial));
    }
    return JSON.parse(fs.readFileSync(path, 'utf8'));
  } catch {
    return JSON.parse(JSON.stringify(inicial));
  }
}

function guardarJsonSeguro(path, data) {
  fs.writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
}

// Registro de actividad para los comandos .fantasmas y .ejecutarfantasmas.
// Cuenta mensajes de miembros en grupos; la información se guarda por lotes.
let actividadCache = null;
let actividadFlushTimer = null;
let actividadDirty = false;

function normalizarIdentidadActividad(jid) {
  return String(jid || '').split(':')[0].trim().toLowerCase();
}

function cargarActividadCache() {
  if (actividadCache) return actividadCache;
  actividadCache = cargarJsonSeguro(actividadPath, {});
  return actividadCache;
}

function programarGuardadoActividad() {
  actividadDirty = true;
  if (actividadFlushTimer) return;
  actividadFlushTimer = setTimeout(() => {
    actividadFlushTimer = null;
    if (!actividadDirty || !actividadCache) return;
    try {
      guardarJsonSeguro(actividadPath, actividadCache);
      actividadDirty = false;
    } catch (e) {
      console.log('[ACTIVIDAD] Error al guardar:', e.message);
    }
  }, 3000);
  actividadFlushTimer.unref?.();
}

function sumarActividad(grupo, key, miembros = []) {
  const data = cargarActividadCache();
  if (!data[grupo]) data[grupo] = {};
  const aliases = new Set([
    key?.participant, key?.participantAlt, key?.participantPn, key?.participantLid,
    key?.senderPn, key?.senderLid, key?.remoteJidAlt
  ].filter(Boolean).map(normalizarIdentidadActividad));
  const miembro = (miembros || []).find(p =>
    [p?.id, p?.lid, p?.phoneNumber].filter(Boolean)
      .map(normalizarIdentidadActividad).some(id => aliases.has(id))
  );
  const usuario = normalizarIdentidadActividad(
    miembro?.id || miembro?.lid || miembro?.phoneNumber ||
    key?.participant || key?.participantAlt || key?.participantPn || key?.participantLid
  );
  if (!usuario) return;
  const anterior = data[grupo][usuario];
  const registro = (anterior && typeof anterior === 'object')
    ? anterior
    : { mensajes: Number(anterior || 0), ultimaActividad: null };
  registro.mensajes = Number(registro.mensajes || 0) + 1;
  registro.ultimaActividad = new Date().toISOString();
  data[grupo][usuario] = registro;
  for (const alias of aliases) {
    if (alias === usuario) continue;
    const previo = data[grupo][alias];
    const previoRegistro = (previo && typeof previo === 'object')
      ? previo
      : { mensajes: Number(previo || 0), ultimaActividad: null };
    previoRegistro.mensajes = Math.max(Number(previoRegistro.mensajes || 0), registro.mensajes);
    previoRegistro.ultimaActividad = registro.ultimaActividad;
    data[grupo][alias] = previoRegistro;
  }
  programarGuardadoActividad();
}

function obtenerActividad(grupo) {
  return cargarActividadCache()[grupo] || {};
}

// El guardado de actividad se realiza por lotes mediante programarGuardadoActividad().
// No registrar listeners de salida dentro de messages.upsert: el bloque se ejecuta
// por cada mensaje y acumularía listeners innecesariamente.

function obtenerRegistroActividad(miembro, actividad) {
  const claves = [miembro?.id, miembro?.lid, miembro?.phoneNumber]
    .filter(Boolean).map(normalizarIdentidadActividad);
  let mensajes = 0;
  let ultimaActividad = null;
  for (const clave of claves) {
    const valor = actividad[clave];
    const registro = valor && typeof valor === 'object'
      ? valor
      : { mensajes: Number(valor || 0), ultimaActividad: null };
    mensajes = Math.max(mensajes, Number(registro.mensajes || 0));
    if (registro.ultimaActividad && (!ultimaActividad || Date.parse(registro.ultimaActividad) > Date.parse(ultimaActividad))) {
      ultimaActividad = registro.ultimaActividad;
    }
  }
  return { mensajes, ultimaActividad };
}

function contarMensajesFantasma(miembro, actividad) {
  return obtenerRegistroActividad(miembro, actividad).mensajes;
}

function formatoUltimaActividad(fecha) {
  if (!fecha) return 'Sin registro anterior';
  const ms = Date.parse(fecha);
  if (!Number.isFinite(ms)) return 'Sin registro anterior';
  return new Intl.DateTimeFormat('es-VE', {
    timeZone: 'America/Caracas', dateStyle: 'short', timeStyle: 'short'
  }).format(new Date(ms));
}

function normalizarTextoModeracion(texto = '') {
  return removeAccents(String(texto))
    .toLowerCase()
    .replace(/[0-9]/g, '')
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function contienePalabraProhibida(texto, palabras) {
  const limpio = normalizarTextoModeracion(texto);
  return palabras.some(palabra => {
    const p = normalizarTextoModeracion(palabra);
    return p && limpio.split(/\s+/).includes(p);
  });
}

function obtenerAdvertencias(grupo, usuario) {
  const data = cargarJsonSeguro(moderacionPath, moderacionInicial);
  return Number(data.advertencias?.[grupo]?.[usuario] || 0);
}

function cambiarAdvertencias(grupo, usuario, cantidad) {
  const data = cargarJsonSeguro(moderacionPath, moderacionInicial);
  if (!data.advertencias[grupo]) data.advertencias[grupo] = {};
  data.advertencias[grupo][usuario] = Math.max(0, Number(cantidad) || 0);
  guardarJsonSeguro(moderacionPath, data);
  return data.advertencias[grupo][usuario];
}


function obtenerTemaTop(texto) {
  return String(texto || 'aleatorio').trim().replace(/\s+/g, ' ') || 'aleatorio';
}

function seleccionarUsuariosAleatorios(participantes, cantidad = 10) {
  const candidatos = [...new Map(
    participantes
      .filter(p => p?.id && !p.id.includes('status@broadcast'))
      .map(p => [p.id, p])
  ).values()];
  for (let i = candidatos.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidatos[i], candidatos[j]] = [candidatos[j], candidatos[i]];
  }
  return candidatos.slice(0, Math.min(cantidad, candidatos.length));
}

// ===================== INTERACCIONES / ESCENAS =====================
// Cada acción tiene frases propias y una etiqueta compatible con una API pública
// de imágenes/GIFs anime. Si la imagen no está disponible, se envía la escena en texto.
//  Time
const runtime = function(seconds) {
    seconds = Number(seconds);
    const days = Math.floor(seconds / (3600 * 24));
    const hours = Math.floor((seconds % (3600 * 24)) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainingSeconds = Math.floor(seconds % 60); // Utilizando Math.floor() para asegurar que los segundos sean enteros
    const parts = [];    
    if (days > 0) {
        parts.push(days + (days === 1 ? " 𝙳𝙸𝙰" : " 𝙳𝙸𝙰𝚂"));
    }
    if (hours > 0) {
        parts.push(hours + (hours === 1 ? " 𝙷𝙾𝚁𝙰" : " 𝙷𝙾𝚁𝙰𝚂"));
    }
    if (minutes > 0) {
        parts.push(minutes + (minutes === 1 ? "  𝙼𝙸𝙽𝚄𝚃𝙾" : " 𝙼𝙸𝙽𝚄𝚃𝙾𝚂"));
    }
   if (remainingSeconds > 0) {
    parts.push(remainingSeconds + (remainingSeconds === 1 ? " 𝚂𝙴𝙶𝚄𝙽𝙳𝙾" : " 𝚂𝙴𝙶𝚄𝙽𝙳𝙾𝚂"));
    }    
    return parts.join(', ');
}

  // Respuesta
     const respuesta = {
  admin: "『 🚫 No eres un Administrador 』",
  botadmin: "『 ⚠️ El bot requiere rango de Administrador para ejecutar esto 』",
  vacio: "『 ❓ Falta información para procesar el reporte 』",
  miowner: "『 ⛔ Solo el creador de Esdeath-BOT tiene acceso a esto. 』",

}


 
   // Verificados
 const SvnC = {key : {participant : '0@s.whatsapp.net'},message : {contactMessage : {displayName : `${pushname}`}}};
 
  // Funciones para crear códigos de 6 Digitos
  
  function generarCodigo() {
    const caracteres = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let codigo = '';
    for (let i = 0; i < 6; i++) {
        const indice = Math.floor(Math.random() * caracteres.length);
        codigo += caracteres.charAt(indice);
    }
    return codigo;
}


 // MENSAJES EN CONSOLA
 
// comando pv
if  (!isGroup && isCmd) console.log( '\n  ╔─━━━━ ', color(' CMD 「 USUARIO 」','blue'), '━━━━─╗','\n',
color(' GRUPO :','blue'),color(groupName,'cyan'),'\n',
color(' NOMBRE :','blue'),color(pushname,'cyan'),'\n',
color(' COMANDO :','blue'),color(comando,'cyan'),'\n',
color(' HORA :','blue'),color(hora,'cyan'),'\n',
color(' DATOS :','blue'),color(data,'cyan'),'\n',color(' ╚─━━━━━━ '),color ('ESDEATH','blue'), '━━━━━─╝')

//pv
if (!isCmd && !isGroup) console.log( '\n  ╔─━━━━━', color(' CHAT 「 BOT 」','blue'), '━━━━━─╗','\n',
color(' GRUPO :','blue'),color(groupName,'cyan'),'\n',
color(' NOMBRE :','blue'),color(pushname,'cyan'),'\n',
color(' MENSAJE :','blue'),color(budy,'cyan'),'\n',
color(' HORA :','blue'),color(hora,'cyan'),'\n',
color(' DATOS :','blue'),color(data,'cyan'),'\n',color(' ╚─━━━━━━━━ '),color ('【✔】 ','blue'), '━━━━━━━━━─╝')

//comando grupo
if (isCmd && isGroup) console.log( '\n  ╔─━━━ ', color('  CMD 「 USUARIO 」','blue'), '━━━─╗','\n',
color(' GRUPO :','blue'),color(groupName,'cyan'),'\n',
color(' NOMBRE :','blue'),color(pushname,'cyan'),'\n',
color(' COMANDO :','blue'),color(comando,'cyan'),'\n',
color(' HORA :','blue'),color(hora,'cyan'),'\n',
color(' DATOS :','blue'),color(data,'cyan'),'\n',color(' ╚─━━━━━━ '),color ('ESDEATH','blue'), '━━━━━─╝')

//mensaje grupo
if (!isCmd && isGroup) console.log( '\n  ╔─━━━━━', color(' CHAT 「 BOT 」','blue'), '━━━━━─╗','\n',
color(' GRUPO :','blue'),color(groupName,'cyan'),'\n',
color(' NOMBRE :','blue'),color(pushname,'cyan'),'\n',
color(' MENSAJE :','blue'),color(budy,'cyan'),'\n',
color(' HORA :','blue'),color(hora,'cyan'),'\n',
color(' DATOS :','blue'),color(data,'cyan'),'\n',color(' ╚─━━━━━━━━━ '),color ('【✔】 ','blue'), '━━━━━━━━━─╝')
// Grupo bloqueado: nadie puede usar comandos allí, excepto el creador
// cuando necesita levantar la restricción.
const comandosDesbloqueoGrupo = ['desbangp', 'desbang', 'desban', 'unban'];
if (isBanGp && !(isOwner && comandosDesbloqueoGrupo.includes(comando))) {
  return;
}
      // Los mensajes privados se ignoran al inicio del evento, sin enviar avisos.\n// INICIO DE COMANDOS
//solo funciona si está activado el bot
// Si el grupo está en modo admin y el usuario no es admin ni owner, se bloquea su acceso
if (isModoAdmin && !isGroupAdmins && !isOwner && !['actualizar','update','upgrade','dolar','canal','canales'].includes(comando)) return;
if (!botActivo && !isOwner && !['actualizar','update','upgrade','canal','canales'].includes(comando)) return

// Si Esdeath está apagada en un grupo, solo bot on puede reactivarla.
if (isGroup && !grupoActivo && !['bot','canal','canales'].includes(comando)) return

  // AntiLink2 tiene prioridad sobre el filtro de WhatsApp: elimina cualquier URL
  // válida y solo advierte; nunca expulsa, aunque el participante reincida.
  if (isGroup && antiLink2Activo(from) && !isGroupAdmins && !isOwner && !isBot && contieneCualquierEnlace(body || budy)) {
    if (!isBotGroupAdmins) {
      await enviar('⚠️ No soy administrador del grupo, así que no puedo aplicar el AntiLink2.');
      return;
    }
    try {
      await sock.sendMessage(from, { delete: { remoteJid: from, fromMe: false, id: info.key.id, participant: info.key.participant || sender } });
    } catch (error) {
      console.log('[ANTILINK2] No se pudo eliminar el mensaje:', error?.message || error);
    }
    await enviar('⚠️ *ADVERTENCIA*\n\n@' + sender.split('@')[0].split(':')[0] + ', no está permitido compartir enlaces en este grupo.', { mentions: [sender] });
    return;
  }

  // ===================== ANTILINK GLOBAL =====================
  // Solo bloquea enlaces de WhatsApp. Redes como YouTube, Facebook,
  // Instagram, TikTok, X y Telegram quedan permitidas.
  if (isGroup && isAntiLink && !isGroupAdmins && !isOwner && !isBot) {
    const textoAntilink = String(body || budy || '');
    if (contieneEnlaceWhatsApp(textoAntilink)) {
      if (!isBotGroupAdmins) {
        await enviar('⚠️ No soy administrador del grupo, así que no puedo aplicar el Antilink.');
        return;
      }
      const avisosData = cargarJsonSimple(antilinkAvisosPath, { groups: {} });
      if (!avisosData.groups) avisosData.groups = {};
      if (!avisosData.groups[from]) avisosData.groups[from] = {};
      const claveAviso = normalizarJid(sender);
      const faltas = Number(avisosData.groups[from][claveAviso] || 0) + 1;
      avisosData.groups[from][claveAviso] = faltas;
      guardarJsonSimple(antilinkAvisosPath, avisosData);

      // Primero se informa y después se elimina/expulsa.
      if (faltas === 1) {
        await enviar(
          `⚠️ *ENLACE NO PERMITIDO*

@${sender.split('@')[0].split(':')[0]}, los enlaces de WhatsApp no están permitidos en este grupo.

🔔 Esta es tu primera advertencia. Si vuelves a enviar otro enlace prohibido, serás eliminado.`,
          { mentions: [sender] }
        );
        try { await sock.sendMessage(from, { delete: { remoteJid: from, fromMe: false, id: info.key.id, participant: sender } }); } catch {}
      } else {
        await enviar(
          `🚫 *ENLACE PROHIBIDO*

@${sender.split('@')[0].split(':')[0]}, has vuelto a enviar un enlace de WhatsApp.

⛔ Segunda advertencia: serás eliminado del grupo.`,
          { mentions: [sender] }
        );
        await new Promise(resolve => setTimeout(resolve, 1200));
        try { await sock.sendMessage(from, { delete: { remoteJid: from, fromMe: false, id: info.key.id, participant: sender } }); } catch {}
        try {
          const miembro = obtenerMiembroPorIdentidad(groupMembers, sender);
          const objetivo = miembro?.id || miembro?.phoneNumber || sender;
          await sock.groupParticipantsUpdate(from, [objetivo], 'remove');
        } catch (err) { console.log('[ANTILINK] Error al expulsar:', err?.message || err); }
        delete avisosData.groups[from][claveAviso];
        guardarJsonSimple(antilinkAvisosPath, avisosData);
      }
      return;
    }
  }

  // Protocolo de Hielo: 3 advertencias antes de expulsar.
  if (isGroup && !isBot && !isGroupAdmins && !isOwner && body) {
    const modData = cargarJsonSeguro(moderacionPath, moderacionInicial);
    if (modData.activo?.[from] === true && modData.palabras?.length && contienePalabraProhibida(body, modData.palabras)) {
      const actual = obtenerAdvertencias(from, sender);
      const siguiente = Math.min(actual + 1, 3);
      cambiarAdvertencias(from, sender, siguiente);

      if (isBotGroupAdmins) {
        try {
          await sock.sendMessage(from, {
            delete: { remoteJid: from, fromMe: false, id: info.key.id, participant: sender }
          });
        } catch {}
      }

      if (siguiente >= 3 && isBotGroupAdmins) {
        try {
          await sock.groupParticipantsUpdate(from, [sender], 'remove');
          await enviar(`❄️ *𝐏𝐔𝐑𝐆𝐀 𝐈𝐌𝐏𝐄𝐑𝐈𝐀𝐋*\n\n@${sender.split('@')[0]} alcanzó *3/3 advertencias* y ha sido expulsado.\n\n*Esdeath:* «Tres oportunidades fueron suficientes.»`, { mentions: [sender] });
        } catch {
          await enviar(`❄️ *𝐏𝐔𝐑𝐆𝐀 𝐈𝐌𝐏𝐄𝐑𝐈𝐀𝐋*\n\n@${sender.split('@')[0]} alcanzó *3/3 advertencias*, pero no pude expulsarlo porque necesito ser administrador.`, { mentions: [sender] });
        }
      } else {
        await enviar(`⚠️ *𝐀𝐃𝐕𝐄𝐑𝐓𝐄𝐍𝐂𝐈𝐀*\n\n@${sender.split('@')[0]}, cuida tu lenguaje.\n*Advertencias: ${siguiente}/3*`, { mentions: [sender] });
      }
    }
  }


  // ===================== ACTUALIZACIÓN SEGURA DESDE GITHUB =====================
  async function actualizarDesdeGitHub() {
    const repoUrl = 'https://github.com/GabrielVB26/Esdeath-BOT.git';
    const cwd = process.cwd();
    const os = require('os');
    const fsPromises = fs.promises;
    const lockPath = path.join(cwd, '.esdeath-update.lock');
    const obtenerInicioProceso = (pid) => {
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
        const cierre = stat.lastIndexOf(')');
        if (cierre < 0) return null;
        // Después de comm, el primer elemento es el campo 3; starttime es el 22.
        return stat.slice(cierre + 1).trim().split(/\s+/)[19] || null;
      } catch { return null; }
    };
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'esdeath-update-'));
    const checkoutDir = path.join(tempRoot, 'checkout');
    const backupDir = path.join(tempRoot, 'backup');
    const preservar = new Set([
      'settings/Grupo/Json', 'settings/settings.json', 'settings/estadoBot.json',
      'session', '.env', 'README.md', '.esdeath-update-commit', '.esdeath-restart-notice.json',
      'esdeath-restart-manager.cjs', 'esdeath-apply-restart-adapter.cjs'
    ]);
    let lockFd = null;
    let lockAcquired = false;
    let backupCreated = false;
    let cambiosAplicados = false;
    let recuperacionExitosa = false;
    let recuperacionIntentada = false;
    let reinicioProgramado = false;
    let animacionTimer = null;
    let mensajeCarga = null;
    let frameCarga = 0;
    let editandoCarga = false;
    const inicioComprobacion = Date.now();
    const esperarMinimoAnimacion = async () => {
      const restante = 5000 - (Date.now() - inicioComprobacion);
      if (restante > 0) await new Promise(resolve => setTimeout(resolve, restante));
    };
    const ejecutarComando = (comando, argumentos, opciones = {}) => new Promise((resolve, reject) => {
      const proceso = spawn(comando, argumentos, { cwd: opciones.cwd || cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      let finalizado = false;
      const timeout = opciones.timeout ? setTimeout(() => { proceso.kill('SIGTERM'); setTimeout(() => proceso.kill('SIGKILL'), 1500).unref?.(); }, opciones.timeout) : null;
      proceso.stdout.on('data', dato => { stdout += dato.toString(); });
      proceso.stderr.on('data', dato => { stderr += dato.toString(); });
      proceso.once('error', error => { if (finalizado) return; finalizado = true; if (timeout) clearTimeout(timeout); reject(error); });
      proceso.once('close', codigo => { if (finalizado) return; finalizado = true; if (timeout) clearTimeout(timeout); if (codigo === 0) resolve({ stdout, stderr }); else reject(new Error(`${comando} terminó con código ${codigo}: ${(stderr || stdout).slice(-3000)}`)); });
    });
    const framesCarga = ['░░░░░░░░░░░░░░░░░░', '████░░░░░░░░░░░░░░', '████████░░░░░░░░░░', '████████████░░░░░░', '████████████████████', '░░░░░░░░░░░░░░░░░░'];
    const textoCarga = () => `❄️ *Comprobando si hay actualizaciones disponibles...*\n\n${framesCarga[frameCarga % framesCarga.length]}`;
    const editarCarga = async () => {
      if (!mensajeCarga || editandoCarga) return;
      editandoCarga = true;
      try { await sock.sendMessage(from, { text: textoCarga(), edit: mensajeCarga.key }); } catch {}
      finally { editandoCarga = false; }
    };

    const esRutaPreservada = (rel) => [...preservar].some(item => rel === item || rel.startsWith(item + path.sep));
    const copiarArbol = (origen, destino, excluir) => {
      fs.mkdirSync(destino, { recursive: true });
      for (const nombre of fs.readdirSync(origen)) {
        if (excluir.has(nombre)) continue;
        fs.cpSync(path.join(origen, nombre), path.join(destino, nombre), {
          recursive: true, force: true, dereference: false
        });
      }
    };
    const limpiarCodigoActual = () => {
      for (const nombre of fs.readdirSync(cwd)) {
        if (nombre === 'node_modules' || nombre === '.esdeath-update.lock' || nombre === 'session' || nombre === '.env' || nombre === 'README.md' || nombre === '.esdeath-update-commit' || nombre === '.esdeath-restart-notice.json' || nombre === 'esdeath-restart-manager.cjs' || nombre === 'esdeath-apply-restart-adapter.cjs') continue;
        if (nombre === 'settings') {
          const settingsDir = path.join(cwd, 'settings');
          if (!fs.existsSync(settingsDir)) continue;
          for (const elemento of fs.readdirSync(settingsDir)) {
            const ruta = path.join(settingsDir, elemento);
            if (elemento === 'settings.json' || elemento === 'estadoBot.json') continue;
            if (elemento === 'Grupo') {
              const grupoDir = path.join(settingsDir, 'Grupo');
              for (const sub of fs.readdirSync(grupoDir)) {
                if (sub === 'Json') continue;
                fs.rmSync(path.join(grupoDir, sub), { recursive: true, force: true });
              }
              continue;
            }
            fs.rmSync(ruta, { recursive: true, force: true });
          }
          continue;
        }
        fs.rmSync(path.join(cwd, nombre), { recursive: true, force: true });
      }
    };
    const copiarCheckout = () => {
      fs.cpSync(checkoutDir, cwd, {
        recursive: true, force: true, dereference: false,
        filter: (src) => {
          const rel = path.relative(checkoutDir, src);
          if (!rel) return true;
          if (rel === 'node_modules' || rel.startsWith('node_modules' + path.sep)) return false;
          if (esRutaPreservada(rel)) return false;
          return true;
        }
      });
    };
    const restaurarRespaldo = () => {
      if (!backupCreated) return;
      limpiarCodigoActual();
      copiarArbol(backupDir, cwd, new Set(['node_modules', '.esdeath-update.lock']));
      cambiosAplicados = false;
    };

    try {
      // La instalación puede venir de un ZIP o de Git. Se compara con el último
      // commit remoto guardado localmente, sin exigir una carpeta .git.
      try {
        lockFd = fs.openSync(lockPath, 'wx');
        fs.writeSync(lockFd, JSON.stringify({ pid: process.pid, processStart: obtenerInicioProceso(process.pid), startedAt: new Date().toISOString() }));
        lockAcquired = true;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        let pidActivo = false;
        try {
          const lockInfo = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
          const pid = Number(lockInfo.pid);
          const ageMs = Date.now() - Date.parse(lockInfo.startedAt || 0);
          if (Number.isInteger(pid) && pid > 0 && Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 20 * 60 * 1000) {
            try {
              process.kill(pid, 0);
              const startActual = obtenerInicioProceso(pid);
              // Un PID reutilizado no debe convertir un bloqueo abandonado en permanente.
              pidActivo = Boolean(startActual && lockInfo.processStart && startActual === lockInfo.processStart);
              // En plataformas sin /proc, se mantiene la comprobación de PID durante un máximo de 20 min.
              if (!startActual && !lockInfo.processStart) pidActivo = true;
            } catch (probeError) {
              if (probeError.code !== 'ESRCH' && probeError.code !== 'EPERM') throw probeError;
              pidActivo = probeError.code === 'EPERM';
            }
          }
        } catch { pidActivo = false; }
        if (pidActivo) return enviar('⏳ Ya hay una actualización en curso. Espera a que termine.');
        fs.rmSync(lockPath, { force: true });
        lockFd = fs.openSync(lockPath, 'wx');
        fs.writeSync(lockFd, JSON.stringify({ pid: process.pid, processStart: obtenerInicioProceso(process.pid), startedAt: new Date().toISOString() }));
        lockAcquired = true;
      }

      mensajeCarga = await sock.sendMessage(from, { text: textoCarga() }, { quoted: info });
      animacionTimer = setInterval(() => { frameCarga++; void editarCarga(); }, 850);
      if (actividadCache && actividadDirty) {
        guardarJsonSeguro(actividadPath, actividadCache);
        actividadDirty = false;
      }
      await ejecutarComando('git', ['--version'], { cwd });
      await ejecutarComando('git', ['clone', '--depth', '1', repoUrl, checkoutDir], {
        cwd: tempRoot, timeout: 240000
      });

      const remoto = (await ejecutarComando('git', ['rev-parse', 'HEAD'], { cwd: checkoutDir })).stdout.trim();
      let local = '';
      try { local = fs.readFileSync(path.join(cwd, '.esdeath-update-commit'), 'utf8').trim(); } catch {}
      if (local && local === remoto) {
        await esperarMinimoAnimacion();
        if (animacionTimer) { clearInterval(animacionTimer); animacionTimer = null; }
        await sock.sendMessage(from, { text: '✅ *ESDEATH-BOT YA ESTÁ ACTUALIZADO*\n\nTienes instalada la última versión disponible.', edit: mensajeCarga.key });
        return;
      }

      // Copia de seguridad del código y datos locales antes de reemplazar archivos.
      fs.mkdirSync(backupDir, { recursive: true });
      copiarArbol(cwd, backupDir, new Set(['node_modules', '.esdeath-update.lock']));
      backupCreated = true;

      // Reemplazar el código desde el clon oficial sin tocar sesiones ni ajustes locales.
      globalThis.__ESDEATH_UPDATE_IN_PROGRESS = true;
      cambiosAplicados = true;
      limpiarCodigoActual();
      copiarCheckout();
      // .update descarga GitHub; reaplicamos el adaptador local para que el
      // reinicio unificado no desaparezca después de una actualización.
      await ejecutarComando(process.execPath, ['esdeath-apply-restart-adapter.cjs'], { cwd, timeout: 30000 });

      await ejecutarComando('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], {
        cwd, timeout: 360000
      });
      await ejecutarComando('npm', ['run', 'check'], { cwd, timeout: 180000 });
      fs.writeFileSync(path.join(cwd, '.esdeath-update-commit'), remoto + '\n', 'utf8');

      if (animacionTimer) { clearInterval(animacionTimer); animacionTimer = null; }
      // Guardar el destino del aviso final: el nuevo proceso lo enviará solo
      // después de que Baileys confirme connection === 'open'.
      const avisoReinicioPath = path.join(cwd, '.esdeath-restart-notice.json');
      fs.writeFileSync(avisoReinicioPath, JSON.stringify({
        chat: from,
        createdAt: new Date().toISOString(),
        expiresAt: Date.now() + 10 * 60 * 1000,
        text: '❄️ *ESDEATH-BOT*\n\n✅ ¡Bot reiniciado correctamente!\n🧊 Conexión restablecida.'
      }), 'utf8');
      await sock.sendMessage(from, { text: '❄️ *ACTUALIZACIÓN DISPONIBLE*\n\n♻️ Iniciando actualización...', edit: mensajeCarga.key });
      // El reinicio se solicita después del finally: primero se cierran el
      // bloqueo y los temporales de actualización, y luego Termux reemplaza
      // este mismo proceso mediante execve sin devolver el prompt.
      reinicioProgramado = true;
      const resultadoReinicio = await solicitarReinicioEsdeath();
      if (!resultadoReinicio.ok) {
        reinicioProgramado = false;
        globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false;
        if (!resultadoReinicio.keepNotice) fs.rmSync(avisoReinicioPath, { force: true });
        const detalle = resultadoReinicio.error || 'No se pudo solicitar el reinicio.';
        const textoError = resultadoReinicio.uncertain ? '⚠️ *NO SE PUDO CONFIRMAR EL REINICIO*\n\n' + detalle + '\n\nNo forcé el apagado del bot. Comprueba el estado en el panel; si el reinicio se completa, la nueva conexión enviará la confirmación.' : '⚠️ *ACTUALIZACIÓN INSTALADA, PERO SIN REINICIO*\n\n' + detalle + '\n\nEl bot permanece encendido. Revisa la configuración del servidor o reinícialo desde el panel.';
        await sock.sendMessage(from, { text: textoError });
      } else if (resultadoReinicio.pending) {
        const desbloquearActualizacion = setTimeout(() => { globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false; }, 60000);
        desbloquearActualizacion.unref?.();
        await sock.sendMessage(from, { text: '⏳ Bot-Hosting aceptó la solicitud. Estoy esperando que el despliegue vuelva a estar disponible.' });
      }
    } catch (e) {
      await esperarMinimoAnimacion();
      console.error('[UPDATE] Error:', e?.stack || e);
      if (backupCreated && cambiosAplicados) {
        recuperacionIntentada = true;
        try {
          restaurarRespaldo();
          await ejecutarComando('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], {
            cwd, timeout: 360000
          });
          await ejecutarComando('npm', ['run', 'check'], { cwd, timeout: 180000 });
          recuperacionExitosa = true;
          globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false;
        } catch (rollbackError) {
          console.error('[UPDATE] También falló la recuperación:', rollbackError?.stack || rollbackError);
        }
      }
      if (animacionTimer) { clearInterval(animacionTimer); animacionTimer = null; }
      let errorText = '❌ *NO SE PUDO COMPLETAR LA ACTUALIZACIÓN*\n\n';
      if (recuperacionExitosa) {
        errorText += '✅ La versión anterior se recuperó correctamente.\n🔒 La sesión y los datos locales se conservaron.\n\nEsdeath-BOT continuará funcionando con la versión anterior.';
      } else if (recuperacionIntentada) {
        errorText += '❌ También falló la recuperación automática.\n\nNo elimines ni reinstales la carpeta del bot. Revisa los registros de Termux antes de realizar otros cambios.';
      } else {
        errorText += 'No se modificaron los archivos del bot porque el error ocurrió antes de aplicar la actualización.\n\nRevisa los registros de Termux.';
      }
      if (mensajeCarga?.key) await sock.sendMessage(from, { text: errorText, edit: mensajeCarga.key }); else await enviar(errorText);
    } finally {
      if (animacionTimer) clearInterval(animacionTimer);
      try { if (lockFd !== null) fs.closeSync(lockFd); } catch {}
      if (lockAcquired) { try { fs.rmSync(lockPath, { force: true }); } catch {} }
      try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
    }

    // Se ejecuta después de limpiar los recursos de actualización. En Termux,
    // execve sustituye el proceso actual; en Bot-Hosting se conserva la API.
    if (reinicioProgramado) {
      const resultadoReinicio = await solicitarReinicioEsdeath();
      if (!resultadoReinicio.ok) {
        reinicioProgramado = false;
        globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false;
        const avisoReinicioPath = path.join(cwd, '.esdeath-restart-notice.json');
        if (!resultadoReinicio.keepNotice) fs.rmSync(avisoReinicioPath, { force: true });
        const detalle = resultadoReinicio.error || 'No se pudo solicitar el reinicio.';
        const textoError = resultadoReinicio.uncertain ? '⚠️ *NO SE PUDO CONFIRMAR EL REINICIO*\n\n' + detalle + '\n\nNo forcé el apagado del bot. Comprueba el estado en el panel; si el reinicio se completa, la nueva conexión enviará la confirmación.' : '⚠️ *ACTUALIZACIÓN INSTALADA, PERO SIN REINICIO*\n\n' + detalle + '\n\nEl bot permanece encendido. Revisa la configuración del servidor o reinícialo desde el panel.';
        await sock.sendMessage(from, { text: textoError });
      } else if (resultadoReinicio.pending) {
        const desbloquearActualizacion = setTimeout(() => { globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false; }, 60000);
        desbloquearActualizacion.unref?.();
        await sock.sendMessage(from, { text: '⏳ Bot-Hosting aceptó la solicitud. Estoy esperando que el despliegue vuelva a estar disponible.' });
      }
    }
  }

  // Los comandos también pueden escribirse sin prefijo.
  // Los mensajes normales caen en default y no generan respuesta.
// Registrar actividad de cada participante para el sistema de fantasmas.
if (isGroup && !isBot) {
  sumarActividad(from, info.key, groupMembers);
}

// ===================== COMANDOS ESDEATH-BOT HABILITADOS =====================
// Solo se ejecutan los comandos de administración, protección y stickers.
// Todo comando que no aparezca aquí queda deshabilitado aunque exista código heredado.
const COMANDOS_ESDEATH_PERMITIDOS = new Set([
  'dolar', 'canal', 'canales', 'salbot', 'link', 'enlace', 'serbot', 'code', 'repositorio', 'update', 'actualizar', 'upgrade', 'seradmin', 'noseradmin', 'banuser', 'desbanuser', 'antispam', 'advertenciasall', 'reiniciaradvertenciasall', 'del', 'abrir', 'cerrar', 'menu', 'help', 'bot', 'botglobal', 'reiniciar', 'infobot', 'ping', 'entra', 'welcome', 'bienvenida', 'bang', 'bangp', 'desbangp', 'desbang', 'desban', 'unban', 'invocar', 'fantasmas', 'ghosts', 'ejecutarfantasmas', 'purga', 'banall', 'anuncio', 'modoadmin', 'etiquetar', 'notify', 'kick', 'ban', 'antilink', 'antilink2', 'toimg', 's', 's2', 'sticker', 'palabras', 'filtro', 'wordfilter', 'mute', 'silenciar', 'unmute', 'desmute', 'desilenciar', 'promote', 'promover', 'demote', 'degradar', 'antifalsos', 'antifake', 'advertir', 'warn', 'advertencias', 'warnings', 'quitaradvertencia', 'delwarn', 'reiniciaradvertencias', 'resetwarn', 'agregarpalabra', 'addword', 'eliminarpalabra', 'delword', 'listaofensivas', 'filterwords'
]);
if (comando && !COMANDOS_ESDEATH_PERMITIDOS.has(comando)) return;

switch(comando) {

// Comandos públicos para compartir las redes oficiales y el repositorio.
case 'canal': case 'canales': {
  return enviar(`╭─〔 📢 VENEBOTS OFICIAL 〕
│
│ ❄️ ¡Síguenos!
│
│ 🌐 Todas nuestras redes, canales,
│ comunidades y repositorios aquí:
│
│ 🔗 https://linktr.ee/venebots_oficial
│
╰────────────`);
}
break;

// Comandos públicos para compartir el proyecto.
case 'serbot': case 'code': case 'repositorio': {
  return enviar(`╭─〔 ❄️ ESDEATH-BOT 〕
│
│ 💻 Repositorio oficial:
│ Entra al enlace y busca el repositorio
│ de Esdeath-BOT. Allí encontrarás todos
│ los detalles para instalar y utilizar
│ el bot.
│
│ ⭐ ¡No olvides dejarnos tu estrella!
│
│ 🔗 https://linktr.ee/venebots_oficial
│
╰────────────`);
}
break;

case 'salbot': {
  if (!isOwner) return enviar(respuesta.miowner);
  if (!isGroup) return enviar('❄️ Este comando solo funciona dentro de un grupo.');
  await enviar('❄️ *ESDEATH-BOT*\n\nPor orden de mi creador, ha llegado el momento de abandonar este grupo.\n\nHa sido un placer compartir con ustedes. Hasta otra ocasión. ❄️');
  await new Promise(resolve => setTimeout(resolve, 700));
  try {
    await sock.groupLeave(from);
  } catch (e) {
    console.error('[SALBOT] No pude abandonar el grupo:', e?.message || e);
    return enviar('⚠️ No pude abandonar el grupo. Inténtalo nuevamente.');
  }
  return;
}
break;

case 'link': case 'enlace': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona dentro de un grupo.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar('⚠️ Necesito ser administrador del grupo para obtener el enlace.');
  try {
    const codigo = await sock.groupInviteCode(from);
    return enviar(`❄️ *ENLACE DEL GRUPO*\n\nhttps://chat.whatsapp.com/${codigo}`);
  } catch (e) {
    console.error('[LINK] No pude obtener el enlace:', e?.message || e);
    return enviar('❌ No pude obtener el enlace de invitación. Comprueba mis permisos de administrador.');
  }
}
break;

case 'update': case 'actualizar': case 'upgrade': {
  if (!isOwner && !isGroupAdmins) return enviar(respuesta.admin);
  return actualizarDesdeGitHub();
}
break;

// Consulta de la tasa oficial BCV. Disponible para cualquier participante del grupo.
case 'dolar': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  const amount = Number(args[0] || 1);
  if (!Number.isFinite(amount) || amount <= 0) {
    return enviar('⚠️ Usa .dólar o .dólar 5.');
  }
  try {
    const res = await fetch('https://bcv.today/api/v1/rate.json', {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    const rate = Number(j?.USD);
    if (!Number.isFinite(rate) || rate <= 0) throw new Error('Tasa inválida');

    // Guardar la última consulta sin alterar las demás opciones del bot.
    const settingsPath = './settings/settings.json';
    const settingsData = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    settingsData.tasaCambio = {
      ...(settingsData.tasaCambio || {}),
      usdVes: rate,
      fechaVigencia: j.effective_date || j.date || null,
      ultimaConsulta: new Date().toISOString()
    };
    fs.writeFileSync(settingsPath, JSON.stringify(settingsData, null, 2) + '\n');

    const zona = 'America/Caracas';
    const ahora = new Date();
    const fechaParte = new Intl.DateTimeFormat('es-VE', {
      timeZone: zona, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    }).format(ahora).replace(/^./, m => m.toUpperCase());
    const horaParte = new Intl.DateTimeFormat('es-VE', {
      timeZone: zona, hour: 'numeric', minute: '2-digit', hour12: true
    }).format(ahora);
    const fechaConsulta = `${fechaParte} · ${horaParte}`;
    const conversion = amount === 1
      ? `🇻🇪 1 USD = *${rate.toFixed(2)} Bs.*`
      : `🇻🇪 ${amount.toLocaleString('es-VE')} USD = *${(rate * amount).toFixed(2)} Bs.*`;
    const extra = amount === 1 ? '\n\nPara calcular otra cantidad, usa: *.dólar 5*' : '';
    return enviar(`💵 *DÓLAR BCV*\n\n${conversion}\n\n🕒 ${fechaConsulta}${extra}`);
  } catch (e) {
    console.error('[ESDEATH/DOLAR]', e?.message || e);
    return enviar('⚠️ No pude consultar la tasa BCV en este momento. Inténtalo nuevamente.');
  }
}
break;

//Comandos owner

case 'banuser': {
  if(!isOwner)return enviar(respuesta.miowner); const objetivo=identidadObjetivo(info,groupMembers); if(!objetivo)return enviar('🚫 Responde al mensaje del usuario o menciona a quien quieres bloquear.');
  const m=obtenerMiembroPorIdentidad(groupMembers,objetivo); if (esCreadorIdentidad(objetivo,m?.id,m?.lid,m?.phoneNumber)) return enviar('🛡️ El creador está protegido y no puede ser bloqueado por Esdeath-BOT.'); const baneados=cargarBaneados(); [objetivo,m?.id,m?.lid,m?.phoneNumber].filter(Boolean).forEach(x=>baneados.add(normalizarJid(x))); guardarBaneados(baneados);
  return enviar(`🚫 *USUARIO BLOQUEADO*\n\n@${String(objetivo).split('@')[0].split(':')[0]} ya no podrá utilizar Esdeath.`,{mentions:[objetivo]});
}
break;
case 'desbanuser': {
  if(!isOwner)return enviar(respuesta.miowner); const objetivo=identidadObjetivo(info,groupMembers); if(!objetivo)return enviar('🧊 Responde al mensaje del usuario o menciona a quien quieres desbloquear.');
  const m=obtenerMiembroPorIdentidad(groupMembers,objetivo); const baneados=cargarBaneados(); [objetivo,m?.id,m?.lid,m?.phoneNumber].filter(Boolean).forEach(x=>baneados.delete(normalizarJid(x))); guardarBaneados(baneados);
  return enviar(`🟢 *USUARIO DESBLOQUEADO*\n\n@${String(objetivo).split('@')[0].split(':')[0]} puede volver a utilizar Esdeath.`,{mentions:[objetivo]});
}
break;

  
  
case 'seradmin': {
  if (!isOwner) return enviar(respuesta.miowner);
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isBotGroupAdmins) return enviar('❄️ Primero necesito ser administradora del grupo.');

  const ownerConfigurado = String(owner || '').trim();
  const miembroOwner = (groupMembers || []).find(p => {
    const ids = [p?.id, p?.lid, p?.phoneNumber].filter(Boolean).map(normalizarJid);
    if (!ownerConfigurado) return false;
    const ownerNormalizado = normalizarJid(ownerConfigurado);
    if (ids.includes(ownerNormalizado)) return true;
    // Si settings.json guarda un número y WhatsApp entrega un LID, usamos
    // también phoneNumber/id para encontrar al mismo participante.
    const ownerNumero = ownerNormalizado.split('@')[0].split(':')[0].replace(/\D/g, '');
    if (ownerNumero && ownerNormalizado.endsWith('@s.whatsapp.net')) {
      return ids.some(id => id.endsWith('@s.whatsapp.net') && id.split('@')[0].split(':')[0].replace(/\D/g, '') === ownerNumero);
    }
    return false;
  });

  if (!miembroOwner) return enviar('❄️ No encuentro al creador guardado como owner entre los participantes del grupo.');
  const objetivoOwner = miembroOwner.id || miembroOwner.lid || miembroOwner.phoneNumber;
  if (!objetivoOwner) return enviar('❄️ El creador no tiene un identificador válido para recibir administrador.');
  if (esParticipanteAdministrador(miembroOwner)) return enviar('❄️ Ya tienes administrador, Jefe.');

  try {
    await sock.groupParticipantsUpdate(from, [objetivoOwner], 'promote');
    await enviar(`👑 *Dando admin a mi creador*\n\n@${objetivoOwner.split('@')[0].split(':')[0]}, ahora eres administrador.`, { mentions: [objetivoOwner] });
  } catch (e) {
    console.error('[AUTOADMIN]', e);
    await enviar('❄️ No pude darte administrador. Comprueba que Esdeath tenga administrador en este grupo.');
  }
}
break;

case 'noseradmin': {
  if (!isOwner) return enviar(respuesta.miowner);
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isBotGroupAdmins) return enviar('❄️ Necesito ser administradora para quitarte el admin.');

  const ownerConfigurado = String(owner || '').trim();
  const miembroOwner = (groupMembers || []).find(p => {
    const ids = [p?.id, p?.lid, p?.phoneNumber].filter(Boolean).map(normalizarJid);
    const ownerNormalizado = normalizarJid(ownerConfigurado);
    if (ids.includes(ownerNormalizado)) return true;
    const ownerNumero = ownerNormalizado.split('@')[0].split(':')[0].replace(/\D/g, '');
    return ownerNumero && ownerNormalizado.endsWith('@s.whatsapp.net') && ids.some(id => id.endsWith('@s.whatsapp.net') && id.split('@')[0].split(':')[0].replace(/\D/g, '') === ownerNumero);
  });

  if (!miembroOwner) return enviar('❄️ No encuentro al creador guardado como owner entre los participantes del grupo.');
  const objetivoOwner = miembroOwner.id || miembroOwner.lid || miembroOwner.phoneNumber;
  if (!objetivoOwner) return enviar('❄️ El creador no tiene un identificador válido.');
  if (!esParticipanteAdministrador(miembroOwner)) return enviar('❄️ Ya no tienes administrador, Jefe.');
  try {
    await sock.groupParticipantsUpdate(from, [objetivoOwner], 'demote');
    await enviar(`🫡 *ADMIN RETIRADO*\n\n@${objetivoOwner.split('@')[0].split(':')[0]}, he retirado tu administrador por tu orden.`, { mentions: [objetivoOwner] });
  } catch (e) {
    console.error('[NOSERADMIN]', e);
    await enviar('❄️ No pude quitarte administrador.');
  }
}
break;

case 'antispam': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);
  const valor = String(args[0] || '').toLowerCase();
  if (!['on','off'].includes(valor)) return enviar(`🛡️ *USO:* .antispam on | .antispam off`);
  const activo = valor === 'on';
  establecerAntiSpam(from, activo);
  limpiarAntiSpamGrupo(from);
  return enviar(activo
    ? '🟢 *ANTI-SPAM ACTIVADO*\n\nEsdeath contará todos los mensajes por igual y detectará envíos excesivos.'
    : '🔴 *ANTI-SPAM DESACTIVADO*');
}
break;

case 'advertenciasall': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const data = cargarJsonSeguro(moderacionPath, moderacionInicial);
  const grupo = data.advertencias?.[from] || {};
  const entradas = Object.entries(grupo).filter(([, n]) => Number(n) > 0);
  if (!entradas.length) return enviar('⚠️ *ADVERTENCIAS*\n\nNo hay personas con advertencias en este grupo.');
  const menciones = entradas.map(([jid]) => jid);
  const texto = entradas.map(([jid,n],i) => `${i+1}. @${jid.split('@')[0]} — *${n}*`).join('\n');
  return enviar(`⚠️ *ADVERTENCIAS DEL GRUPO*\n\n${texto}`, { mentions: menciones });
}
break;

case 'reiniciaradvertenciasall': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const data = cargarJsonSeguro(moderacionPath, moderacionInicial);
  if (data.advertencias?.[from]) data.advertencias[from] = {};
  guardarJsonSeguro(moderacionPath, data);
  return enviar('🧹 *ADVERTENCIAS REINICIADAS*\n\nSe eliminaron todas las advertencias registradas de este grupo.');
}
break;

case 'del': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const ctx = info?.message?.extendedTextMessage?.contextInfo;
  if (!ctx?.stanzaId) return enviar('🗑️ Responde al mensaje que quieres eliminar usando `.del`.');
  const mensajePropioDelBot = Boolean(ctx.fromMe) || esBotIdentidad(ctx.participant, ctx.participantAlt);
  if (!isBotGroupAdmins && !mensajePropioDelBot) return enviar(respuesta.botadmin);
  try {
    await sock.sendMessage(from, { delete: { remoteJid: from, fromMe: mensajePropioDelBot, id: ctx.stanzaId, participant: mensajePropioDelBot ? undefined : (ctx.participant || ctx.participantAlt || undefined) } });
    return;
  } catch (e) {
    return enviar('❌ No pude eliminar ese mensaje.');
  }
}
break;

case 'abrir': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);
  try { await sock.groupSettingUpdate(from, 'not_announcement'); return enviar('🔓 *GRUPO ABIERTO*\n\nTodos los participantes pueden enviar mensajes nuevamente.'); }
  catch { return enviar('❌ No pude abrir el grupo.'); }
}
break;

case 'cerrar': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);
  try { await sock.groupSettingUpdate(from, 'announcement'); return enviar('🔒 *GRUPO CERRADO*\n\nSolo los administradores pueden enviar mensajes.'); }
  catch { return enviar('❌ No pude cerrar el grupo.'); }
}
break;

case 'menu':
case 'help': {

    const Mnu = Menu();

    // El vídeo es siempre la opción principal. Las imágenes se usan únicamente
    // si el envío del vídeo falla por un problema del enlace o del proveedor.
    const MENU_VIDEO_URL = 'https://cdn.rapidfile.cc/4Yw87EOc5v/e944c5e94556c70ebf9902c80d5f9725~2.mp4';
    try {
      await sock.sendMessage(from, {
        video: { url: MENU_VIDEO_URL },
        mimetype: 'video/mp4',
        caption: Mnu,
        mentions: [sender]
      }, { quoted: info });
    } catch (videoError) {
      console.error('[MENU] Falló el vídeo; usando imagen de respaldo:', videoError?.message || videoError);
      await sock.sendMessage(from, {
        image: { url: getBotImage() },
        caption: Mnu,
        mentions: [sender]
      }, { quoted: info });
    }
}
break;

case 'bot': {
  if (!isGroup) return enviar('❄️ En privado, usa *menu* o *ping*.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const estado = String(args[0] || '').toLowerCase();
  if (!['on','off'].includes(estado)) return enviar('❄️ Usa *bot on* para activar Esdeath en este grupo o *bot off* para desactivarla.');
  const estados = cargarEstadoGrupos();
  if (estado === 'on') {
    if (estados[from] !== false) return enviar('🟢 *ESDEATH YA ESTÁ ACTIVA EN ESTE GRUPO*');
    estados[from] = true;
    guardarEstadoGrupos(estados);
    return enviar('🟢 *ESDEATH ACTIVADA*\n\nVolveré a responder normalmente en este grupo.');
  }
  if (estados[from] === false) return enviar('🔴 *ESDEATH YA ESTÁ DESACTIVADA EN ESTE GRUPO*');
  estados[from] = false;
  guardarEstadoGrupos(estados);
  return enviar('🔴 *ESDEATH DESACTIVADA EN ESTE GRUPO*\n\nUsa *bot on* para reactivarla.');
}
break;

case 'botglobal': {
  if (!isOwner) return enviar(respuesta.miowner);
  const estado = String(args[0] || '').toLowerCase();
  if (!['on','off'].includes(estado)) return enviar('❄️ Usa *botglobal on* o *botglobal off*.');
  if (estado === 'on') {
    if (botActivo) return enviar('🟢 *BOT GLOBAL YA ESTÁ ACTIVO*');
    guardarEstadoBot(true);
    return enviar('🟢 *BOT GLOBAL ACTIVADO*\n\nEsdeath vuelve a estar disponible en todos los grupos.');
  }
  if (!botActivo) return enviar('🔴 *BOT GLOBAL YA ESTÁ DESACTIVADO*');
  guardarEstadoBot(false);
  return enviar('🔴 *BOT GLOBAL DESACTIVADO*\n\nEsdeath dejará de procesar comandos hasta que uses *botglobal on*.');
}
break;


case 'reiniciar': {
  if (!isOwner) return enviar(respuesta.miowner);
  // Esperar a que WhatsApp confirme el envío antes de reemplazar el proceso.
  await sock.sendMessage(from, { text: '❄️ *Por órdenes del creador, voy a reiniciar mi presencia...*' }, { quoted: info });
  console.log('[REINICIO] Solicitud del creador.');

  const avisoReinicioPath = path.join(process.cwd(), '.esdeath-restart-notice.json');
  fs.writeFileSync(avisoReinicioPath, JSON.stringify({
    chat: from,
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + 10 * 60 * 1000,
    text: '❄️ *ESDEATH-BOT*\n\n✅ ¡Bot reiniciado correctamente!\n🧊 Conexión restablecida.'
  }), 'utf8');

  const resultadoReinicio = await solicitarReinicioEsdeath();
  if (!resultadoReinicio.ok) {
    if (!resultadoReinicio.keepNotice) fs.rmSync(avisoReinicioPath, { force: true });
    console.error('[REINICIO] No se pudo completar la solicitud:', resultadoReinicio.error || 'Error desconocido');
    return enviar('⚠️ *NO SE PUDO SOLICITAR EL REINICIO*\n\n' + (resultadoReinicio.error || 'Error desconocido') + '\n\nEl bot permanece encendido. Puedes reiniciarlo desde el panel.');
  }
  if (resultadoReinicio.pending) {
    return enviar('⏳ *REINICIO SOLICITADO*\n\nBot-Hosting aceptó la solicitud, pero todavía no confirmó que el despliegue volvió a estar activo.');
  }
  return;
}
break;


//información 

case 'infobot': case 'ping': {
let timestamp = speed()
let latensi = speed() - timestamp
uptime = process.uptime()
botinfo = `
╔═【 ❄️ 𝑬𝒔𝒕𝒂𝒅𝒐 𝒅𝒆 𝒍𝒂 𝑺𝒆𝒅𝒆 】═╗
⏰  𝐇𝐎𝐑𝐀 »  ${time}
📅  𝐅𝐄𝐂𝐇𝐀 »  ${data}
🤖  *BOT* »  Esdeath
⚡  𝐕𝐄𝐋𝐎𝐂𝐈𝐃𝐀𝐃 »  ${latensi.toFixed(4)} ms
⏳  𝐆𝐔𝐀𝐑𝐃𝐈𝐀 »  ${runtime(uptime)}
💾  𝐄𝐍𝐄𝐑𝐆𝐈́𝐀 »  ${(process.memoryUsage().heapUsed / 1024 / 1024).toFixed(2)}MB
❄️  𝐄𝐒𝐓𝐀𝐃𝐎 »  Lista para la batalla
╰─────────
`
sock.sendMessage(from, { image: { url: getBotImage() }, caption: botinfo }, { quoted: info })
}
break 

case 'entra': {
  if (!isOwner) return enviar(respuesta.miowner);
  const enlace = String(args[0] || '').trim();
  const match = enlace.match(/chat\.whatsapp\.com\/([A-Za-z0-9_-]+)/i);
  if (!match) return enviar('❄️ Usa *entra + enlace de invitación de WhatsApp*.');
  try {
    await sock.groupAcceptInvite(match[1]);
    return enviar('🟢 *ESDEATH ENTRÓ AL GRUPO*\n\nLa invitación fue aceptada correctamente.');
  } catch (e) {
    console.error('[ESDEATH/ENTRA]', e?.message || e);
    return enviar('❌ No pude aceptar esa invitación. El enlace puede haber expirado o WhatsApp puede estar rechazándolo.');
  }
}
break;


//AJUSTES DEL GRUPO

case 'welcome':
case 'bienvenida': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar('❄️ Necesito ser administrador del grupo para gestionar las bienvenidas.');
  const opcion = String(args[0] || '').toLowerCase();
  if (!['on','off'].includes(opcion)) return enviar('❄️ Usa *welcome on* para activar o *welcome off* para desactivar.');
  if (opcion === 'on') {
    if (welkom.includes(from)) return enviar('🟢 *La bienvenida ya está activada en este grupo.*');
    welkom.push(from);
    fs.writeFileSync('./settings/Grupo/Json/welkom.json', JSON.stringify([...new Set(welkom)], null, 2));
    return enviar('🟢 *BIENVENIDA ACTIVADA*\n\nEsdeath dará la bienvenida a los nuevos integrantes.');
  }
  if (!welkom.includes(from)) return enviar('🔴 *La bienvenida ya está desactivada en este grupo.*');
  const indice = welkom.indexOf(from);
  welkom.splice(indice, 1);
  fs.writeFileSync('./settings/Grupo/Json/welkom.json', JSON.stringify(welkom, null, 2));
  return enviar('🔴 *BIENVENIDA DESACTIVADA*\n\nEsdeath dejará de enviar bienvenidas automáticas.');
}
break

case 'bang':
case 'bangp': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isOwner) return enviar('❄️ Solo el creador puede bloquear este grupo.');

  const JsonGp = './settings/Grupo/Json/grupo.json';
  if (bngp.includes(from)) return enviar('🔴 *Este grupo ya está bloqueado.*');
  bngp.push(from);
  bngp = [...new Set(bngp)];
  fs.writeFileSync(JsonGp, JSON.stringify(bngp, null, 2));
  return enviar('🔴 *GRUPO BLOQUEADO*\n\nEsdeath dejará de responder en este grupo hasta que el creador quite la restricción.');
}
break

case 'desbangp':
case 'desbang':
case 'desban':
case 'unban': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isOwner) return enviar('❄️ Solo el creador puede levantar esta restricción.');

  const JsonGp = './settings/Grupo/Json/grupo.json';
  if (!bngp.includes(from)) return enviar('🟢 *Este grupo no está bloqueado.*');
  bngp = bngp.filter(g => g !== from);
  fs.writeFileSync(JsonGp, JSON.stringify(bngp, null, 2));
  return enviar('🟢 *RESTRICCIÓN LEVANTADA*\n\nEsdeath vuelve a estar disponible en este grupo.');
}
break

case 'invocar': {
  if (!isGroup) return enviar('❄️ Esta técnica solo funciona dentro de los grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);

  const miembros = Array.isArray(groupMembers) ? groupMembers : [];
  if (!miembros.length) return enviar('❄️ No pude obtener la lista de miembros del grupo.');

  const menciones = [];
  const filas = miembros.map((miembro, indice) => {
    const jid = miembro?.id || miembro?.lid || miembro?.phoneNumber;
    if (!jid) return `│ ${indice + 1}. Identificador no disponible`;
    menciones.push(jid);
    const numero = String(jid).split('@')[0].split(':')[0];
    return `│ ${indice + 1}. @${numero}`;
  });

  const texto = `╭─〔 *📢 INVOCACIÓN* 〕
│ ❄️ *Aparezcan todos.*
│ 👥 *Total:* ${miembros.length}
╰────────────

╭─〔 *👥 MIEMBROS* 〕
${filas.join('\n')}
╰────────────`;

  await sock.sendMessage(from, { text: texto, mentions: menciones }, { quoted: info });
  break;
}

case 'fantasmas': case 'ghosts': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const limite = Number(args[0]);
  if (!Number.isInteger(limite) || limite < 0) {
    return enviar('❄️ Usa `.fantasmas <cantidad>`. Ejemplo: `.fantasmas 10`.');
  }

  const actividad = obtenerActividad(from);
  const fantasmas = groupMembers
    .filter(p => p?.id && !esParticipanteAdministrador(p) && !esCreadorIdentidad(p.id, p.lid, p.phoneNumber) && !String(p.id).includes('status@broadcast'))
    .map(p => {
      const registro = obtenerRegistroActividad(p, actividad);
      return { id: p.id, mensajes: registro.mensajes, ultimaActividad: registro.ultimaActividad };
    })
    .filter(p => p.mensajes < limite)
    .sort((a, b) => a.mensajes - b.mensajes);

  if (!fantasmas.length) {
    return enviar(`❄️ *REVISIÓN DE FANTASMAS*\n\nNo encontré miembros con menos de *${limite} mensajes*.`);
  }

  const lista = fantasmas.slice(0, 40)
    .map((p, i) => `│ ${i + 1}. @${String(p.id).split('@')[0]} — ${p.mensajes} mensaje(s)\n│    Última actividad: ${formatoUltimaActividad(p.ultimaActividad)}`)
    .join('\n');
  const texto = `╭─〔 *👻 FANTASMAS* 〕
│ ❄️ *REVISIÓN DE ACTIVIDAD*
│ Umbral: *${limite} mensajes*
│ Encontrados: *${fantasmas.length}*
╰────────────

${lista}${fantasmas.length > 40 ? `\n\n… y ${fantasmas.length - 40} más.` : ''}

Usa *.ejecutarfantasmas ${limite}* para expulsar a los miembros encontrados.`;
  return sock.sendMessage(from, {
    text: texto,
    mentions: fantasmas.slice(0, 40).map(p => p.id)
  }, { quoted: info });
}
break;

case 'ejecutarfantasmas': case 'purga': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const limite = Number(args[0]);
  if (!Number.isInteger(limite) || limite < 0) {
    return enviar('❄️ Usa `.ejecutarfantasmas <cantidad>`. Ejemplo: `.ejecutarfantasmas 10`.');
  }
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);

  const actividad = obtenerActividad(from);
  const objetivos = groupMembers.filter(p =>
    p?.id && !esParticipanteAdministrador(p) && !esCreadorIdentidad(p.id, p.lid, p.phoneNumber) && !String(p.id).includes('status@broadcast') &&
    contarMensajesFantasma(p, actividad) < limite
  );

  if (!objetivos.length) return enviar('❄️ No hay fantasmas que expulsar con ese límite.');

  // Evitar enviar identificadores duplicados y limitar la acción a participantes normales.
  const ids = [...new Set(objetivos.map(p => p.id))];
  try {
    await sock.groupParticipantsUpdate(from, ids, 'remove');
    return enviar(`╭─〔 *❄️ PURGA DE FANTASMAS* 〕
│ 👻 Eliminados: *${ids.length}*
│ 📊 Límite: menos de *${limite} mensajes*
╰────────────

❄️ *La limpieza ha terminado.*`);
  } catch (e) {
    console.log('[FANTASMAS] No se pudo completar la purga:', e?.message || e);
    return enviar('⚠️ No pude completar la purga. Comprueba que sigo siendo administrador y que tengo permisos para expulsar miembros.');
  }
}
break;

case 'anuncio':{
if(!isGroup) return enviar('Esta técnica de comunicación solo es válida dentro de los grupos')
if(!isGroupAdmins && !isOwner) return enviar('Solo los Administradores o el creador pueden emitir anuncios generales.') 
if(!q) return enviar('Debe proporcionar el mensaje para el anuncio.')
men = []
num = 0
teks = `
❄️ ❝ *AVISO DE LOS ADMINISTRADORES* ❞
 👉 ❝ ${q} ❞ 👈 
\n`
for(let m of groupMembers){
num +=1 
teks += `• [${num.toString()}] @${m.id.split('@')[0]}\n`
men.push(m.id)
}
mentions(teks,men,true)
}
break 

case 'modoadmin': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const estado = String(args[0] || '').toLowerCase();
  if (!['on','off'].includes(estado)) return enviar('❄️ Usa *modoadmin on* para limitar los comandos a administradores o *modoadmin off* para permitirlos a todos.');
  const JsonModoAdmin = './settings/Grupo/Json/modo_admin.json';
  let modoAdmin = cargarJsonSimple(JsonModoAdmin, []);
  if (!Array.isArray(modoAdmin)) modoAdmin = [];
  if (estado === 'on') {
    if (modoAdmin.includes(from)) return enviar('🟢 *MODO ADMIN YA ESTÁ ACTIVADO*');
    modoAdmin.push(from);
    guardarJsonSimple(JsonModoAdmin, [...new Set(modoAdmin)]);
    return enviar('🟢 *MODO ADMIN ACTIVADO*\n\nSolo los administradores podrán usar los comandos del grupo.');
  }
  if (!modoAdmin.includes(from)) return enviar('🔴 *MODO ADMIN YA ESTÁ DESACTIVADO*');
  modoAdmin = modoAdmin.filter(g => g !== from);
  guardarJsonSimple(JsonModoAdmin, modoAdmin);
  return enviar('🔴 *MODO ADMIN DESACTIVADO*\n\nLos miembros vuelven a tener acceso a los comandos permitidos.');
}
break;

case 'etiquetar' :
case 'notify' :
  if(!isGroupAdmins && !isOwner) return enviar("Solo los Administradores o el creador pueden convocar a las filas de esta manera.")
  if(!isGroup) return enviar('Esta acción no puede ejecutarse en un chat privado.')
  if(!q) return enviar('Debe escribir el mensaje para que los Administradores notifiquen a las filas.')
  
  var group = await sock.groupMetadata(from)
  var member = group['participants']
  var mem = []
  member.map(async adm => {
    mem.push(adm.id.replace('c.us', 's.whatsapp.net'))
  })
  
  var optionshidetag = {
    text : `❄️ *NOTIFICACIÓN DE LOS ADMINISTRADORES:*\n\n${q}`,
    contextInfo: { mentionedJid: mem },
    quoted: info
  }
  sock.sendMessage(from, optionshidetag)
break


case 'banall': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar('❄️ Solo los administradores o el creador pueden vaciar el grupo.');
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);

  // Consultar participantes actuales para no actuar sobre una lista antigua.
  let participantesActuales;
  try {
    const metadataActual = await sock.groupMetadata(from);
    participantesActuales = Array.isArray(metadataActual?.participants) ? metadataActual.participants : [];
    if (!participantesActuales.length) return enviar('⚠️ No pude obtener la lista actual de participantes. No se realizó ningún cambio.');
    groupMetadata = metadataActual;
    groupMembers = participantesActuales;
    await sincronizarMapaIdentidades(sock, [...identidadesPropiasBot(sock), owner], participantesActuales);
  } catch (e) {
    console.log('[BANALL] No se pudieron actualizar los participantes:', e?.message || e);
    return enviar('⚠️ No pude consultar los participantes actuales. No se realizó ningún cambio.');
  }

  // Se conservan todos los administradores, el creador y el propio bot.
  const objetivos = participantesActuales.filter(p =>
    p?.id &&
    !esParticipanteAdministrador(p) &&
    !esCreadorIdentidad(p.id, p.lid, p.phoneNumber, p.jid) &&
    !esBotIdentidad(p.id, p.lid, p.phoneNumber, p.jid) &&
    !String(p.id).includes('status@broadcast')
  );
  const ids = [...new Set(objetivos.map(p => p.id))];
  if (!ids.length) return enviar(`❄️ *BANALL*\n\nNo hay participantes normales que expulsar. Los administradores, el creador y el bot están protegidos.`);

  try {
    await sock.groupParticipantsUpdate(from, ids, 'remove');
    return enviar(`╭─〔 ❄️ *BANALL* 〕
│ 🧹 Participantes procesados: *${ids.length}*
│ 🛡️ Administradores protegidos
│ 👑 Creador protegido
│ 🤖 Bot protegido
╰────────────

❄️ *La limpieza del grupo ha finalizado.*`);
  } catch (e) {
    console.log('[BANALL] No se pudo completar la limpieza:', e?.message || e);
    return enviar('⚠️ No pude completar la limpieza. Comprueba que sigo siendo administrador y que tengo permisos para expulsar participantes.');
  }
}
break;

case 'kick' :
case 'ban' :{
if (!isGroup) return  
if(!isGroupAdmins && !isOwner) return enviar('Solo los Administradores o el creador pueden expulsar a un integrante.')
if(!isBotGroupAdmins) return enviar (respuesta.botadmin)
let mentioned = obtenerObjetivo(info, args[0], groupMembers);

if (!mentioned) return enviar("⚠️ Debe etiquetar a un integrante para ser eliminado por mi.");

const miembroObjetivo = obtenerMiembroPorIdentidad(groupMembers, mentioned);
if (esBotIdentidad(mentioned) || esCreadorIdentidad(mentioned, miembroObjetivo?.id, miembroObjetivo?.lid, miembroObjetivo?.phoneNumber)) return enviar('🛡️ El creador está protegido: no puedo expulsarlo.');
await sock.groupParticipantsUpdate(from, [mentioned] , 'remove')
enviar(`❄️ El objetivo ha sido eliminado por mi bajo las órdenes del admin.`)
}
break 
     
case 'antilink2': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);
  const valor = String(args[0] || '').toLowerCase();
  if (!['on', 'off'].includes(valor)) return enviar('❄️ Usa *antilink2 on* para activar o *antilink2 off* para desactivar.');
  const activar = valor === 'on';
  establecerAntiLink2(from, activar);
  return enviar(activar
    ? '🔗 *ANTILINK2 ACTIVADO*\n\nNo se permiten enlaces de ningún tipo en este grupo.'
    : '🔗 *ANTILINK2 DESACTIVADO*\n\nYa se permiten enlaces, excepto de grupos de WhatsApp.');
}
break;

case 'antilink': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar('Solo los Administradores pueden gestionar las barreras del sector.');
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);

  const valor = String(args[0] || '').toLowerCase();
  if (!['on', 'off'].includes(valor)) {
    return enviar('❄️ Usa *antilink on* para activar o *antilink off* para desactivar.');
  }

  const activar = valor === 'on';
  const cfg = cargarConfigAntilink();
  cfg.enabled = cfg.enabled || [];
  cfg.disabled = cfg.disabled || [];

  if (activar) {
    cfg.disabled = cfg.disabled.filter(g => g !== from);
    if (!cfg.enabled.includes(from)) cfg.enabled.push(from);
    guardarConfigAntilink(cfg);
    return enviar('🟢 *ANTILINK ACTIVADO*\n\nEsdeath eliminará y expulsará a quien envíe enlaces de WhatsApp o enlaces prohibidos.');
  }

  if (!cfg.disabled.includes(from)) cfg.disabled.push(from);
  guardarConfigAntilink(cfg);
  return enviar('🔴 *ANTILINK DESACTIVADO*\n\nLa protección contra enlaces queda desactivada en este grupo.');
}
break;

case 'toimg': {
  if (!isQuotedSticker) return enviar('❄️ Responde a un sticker estático para convertirlo en imagen.');
  try {
    const buff = await getFileBuffer(info.message.extendedTextMessage.contextInfo.quotedMessage.stickerMessage, 'sticker');
    await sock.sendMessage(from, { image: buff, caption: '❄️ *CONVERSIÓN COMPLETADA*' }, { quoted: info });
  } catch {
    return enviar('⚠️ No pude convertir ese sticker. Asegúrate de que sea un sticker estático.');
  }
}
break;

case 's2': {
  const quotedMessage = info.message?.extendedTextMessage?.contextInfo?.quotedMessage;
  const unwrapMedia = (message) => {
    if (!message) return null;
    return message.videoMessage
      || message.viewOnceMessageV2?.message?.videoMessage
      || message.viewOnceMessage?.message?.videoMessage
      || message.viewOnceMessageV2Extension?.message?.videoMessage
      || null;
  };
  const video = unwrapMedia(info.message) || unwrapMedia(quotedMessage);

  if (!video) {
    return enviar('❄️ Envía o responde a un vídeo con sonido de máximo 30 segundos.');
  }
  if (!video.seconds || Number(video.seconds) <= 0) {
    return enviar('⚠️ No pude determinar la duración del vídeo. Intenta enviarlo nuevamente.');
  }
  if (Number(video.seconds) > 30) return enviar('❄️ El vídeo con sonido debe durar 30 segundos o menos.');

  try {
    const { encolarStickerConSonido, obtenerEstadoCola } = require('./fuction/sticker/sound');
    const estado = obtenerEstadoCola();
    const posicion = estado.enEspera + (estado.procesando ? 1 : 0) + 1;
    if (posicion > 1) {
      await enviar(`❄️ *SOLICITUD EN COLA*\n\nTu sticker con sonido ocupa el puesto *${posicion}*. Se procesará automáticamente cuando termine el anterior.`);
    } else {
      await enviar('❄️ *Creando sticker con sonido, espera un momento...*');
    }

    const pack = `❄️ Esdeath-BOT\n👤 Solicitado por: ${pushname}`;
    await encolarStickerConSonido(sock, from, video, {
      quoted: info,
      seconds: Math.min(30, Math.max(1, Number(video.seconds) || 30)),
      packname: pack
    });

  } catch (error) {
    console.error('[S2] Error:', error?.stack || error);
    const detalle = String(error?.message || error || 'Error desconocido').slice(0, 220);
    await enviar(`⚠️ *NO SE PUDO CREAR EL STICKER CON SONIDO*\n\n${detalle}\n\nComprueba que el vídeo tenga audio y vuelve a intentarlo.`);
  }
}
break;

case 's':
case 'sticker':


  // Primero detectamos si hay un mensaje citado
  var RSM = info.message?.extendedTextMessage?.contextInfo?.quotedMessage
  
  // Modificado: Ahora el bot mira el mensaje actual ANTES que el citado para permitir enviar foto + s
  var boij2 = info.message?.imageMessage || info.message?.viewOnceMessageV2?.message?.imageMessage || info.message?.viewOnceMessage?.message?.imageMessage || RSM?.imageMessage || RSM?.viewOnceMessageV2?.message?.imageMessage || RSM?.viewOnceMessage?.message?.imageMessage
  var boij = info.message?.videoMessage || info.message?.viewOnceMessageV2?.message?.videoMessage || info.message?.viewOnceMessage?.message?.videoMessage || RSM?.videoMessage || RSM?.viewOnceMessageV2?.message?.videoMessage || RSM?.viewOnceMessage?.message?.videoMessage

  var pack = `❄️ Esdeath-BOT\n👤 Solicitado por: ${pushname}`

  if(boij2){
    enviar(`❄️ *Creando sticker, espera un momento...*`)
    owgi = await getFileBuffer(boij2, 'image')
    let encmediaa = await sendImageAsSticker2(sock, from, owgi, info, { packname:pack})
    await DLT_FL(encmediaa)
    
  } else if(boij && boij.seconds <= 30){
    try {
      await enviar(`❄️ *Creando sticker, espera un momento...*`)
      const { encolarStickerVideo } = require('./fuction/sticker/video-optimized')
      await encolarStickerVideo(sock, from, boij, { quoted: info, packname: pack })
    } catch (error) {
      console.error('[S] Error al crear sticker de vídeo:', error?.stack || error)
      const detalle = String(error?.message || error || 'Error desconocido').slice(0, 180)
      await enviar(`⚠️ No pude crear el sticker de vídeo.

${detalle}`)
    }
    
  } else {
    return enviar(`❄️ Envía o responde a una imagen o vídeo de máximo 30 segundos.`)
  }
break

//Nesecita clave API ////
case 'palabras': case 'filtro': case 'wordfilter': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const valor = String(args[0] || '').toLowerCase();
  if (!['on','off'].includes(valor)) return enviar('❄️ Usa *palabras on* para activar o *palabras off* para desactivar.');
  const data = cargarJsonSeguro(moderacionPath, moderacionInicial);
  if (!data.activo) data.activo = {};
  data.activo[from] = valor === 'on';
  guardarJsonSeguro(moderacionPath, data);
  await enviar(`❄️ *FILTRO DE PALABRAS ${valor === 'on' ? 'ACTIVADO' : 'DESACTIVADO'}*`);
}
break;


case 'mute': case 'silenciar': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);

  const objetivo = obtenerObjetivo(info, args[0], groupMembers);
  if (!esObjetivoValido(objetivo)) return enviar('❄️ Responde al mensaje del usuario o usa .mute @usuario / .mute número.');
  const miembro = obtenerMiembroPorIdentidad(groupMembers, objetivo);
  if (objetivo === sender || esBotIdentidad(objetivo) || esCreadorIdentidad(objetivo, miembro?.id, miembro?.lid, miembro?.phoneNumber)) return enviar('🛡️ El creador está protegido y no puede ser silenciado.');
  if (esParticipanteAdministrador(miembro)) return enviar('❄️ No puedo silenciar a un administrador. Primero quítale el admin.');

  const dataMute = cargarJsonSimple(mutePath, { groups: {} });
  if (!dataMute.groups[from]) dataMute.groups[from] = [];
  const idsMute = [objetivo, miembro?.lid].filter(Boolean);
  for (const id of idsMute) {
    if (!dataMute.groups[from].some(jid => mismoJid(jid, id))) dataMute.groups[from].push(id);
  }
  guardarJsonSimple(mutePath, dataMute);

  await enviar(`🔇 *MUTE ACTIVADO*\n\n@${objetivo.split('@')[0].split(':')[0]} quedará silenciado y sus mensajes serán eliminados automáticamente mientras Esdeath sea administradora.`, { mentions: [objetivo] });
}
break;

case 'unmute': case 'desmute': case 'desilenciar': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);

  const objetivo = obtenerObjetivo(info, args[0], groupMembers);
  if (!esObjetivoValido(objetivo)) return enviar('❄️ Responde al mensaje del usuario o usa .unmute @usuario / .unmute número.');

  const dataMute = cargarJsonSimple(mutePath, { groups: {} });
  const lista = dataMute.groups[from] || [];
  const miembroObjetivo = obtenerMiembroPorIdentidad(groupMembers, objetivo);
  const idsObjetivo = [objetivo, miembroObjetivo?.id, miembroObjetivo?.lid].filter(Boolean);
  dataMute.groups[from] = lista.filter(jid => !idsObjetivo.some(id => mismoJid(jid, id)));
  guardarJsonSimple(mutePath, dataMute);

  await enviar(`🔊 *MUTE DESACTIVADO*\n\n@${objetivo.split('@')[0].split(':')[0]} ya puede enviar mensajes normalmente.`, { mentions: [objetivo] });
}
break;

case 'promote': case 'promover': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);

  const objetivo = obtenerObjetivo(info, args[0], groupMembers);
  if (!esObjetivoValido(objetivo)) return enviar('❄️ Responde al mensaje o usa .promote @usuario / .promote número.');
  try {
    await sock.groupParticipantsUpdate(from, [objetivo], 'promote');
    await enviar(`🛡️ *ADMIN OTORGADO*\n\n@${objetivo.split('@')[0].split(':')[0]} ahora es administrador.`, { mentions: [objetivo] });
  } catch (e) {
    await enviar(`❄️ No pude dar administrador a ese usuario.\n\n${e.message || 'WhatsApp rechazó la operación.'}`);
  }
}
break;

case 'demote': case 'degradar': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);

  const objetivo = obtenerObjetivo(info, args[0], groupMembers);
  if (!esObjetivoValido(objetivo)) return enviar('❄️ Responde al mensaje o usa .demote @usuario / .demote número.');
  const miembroObjetivo = obtenerMiembroPorIdentidad(groupMembers, objetivo);
  if (esBotIdentidad(objetivo) || objetivo === sender || esCreadorIdentidad(objetivo, miembroObjetivo?.id, miembroObjetivo?.lid, miembroObjetivo?.phoneNumber)) return enviar('🛡️ El creador está protegido y no puedo quitarle el administrador.');

  try {
    await sock.groupParticipantsUpdate(from, [objetivo], 'demote');
    await enviar(`🛡️ *ADMIN RETIRADO*\n\n@${objetivo.split('@')[0].split(':')[0]} ya no es administrador.`, { mentions: [objetivo] });
  } catch (e) {
    await enviar(`❄️ No pude quitarle el administrador a ese usuario.\n\n${e.message || 'WhatsApp rechazó la operación.'}`);
  }
}
break;

case 'antifalsos': case 'antifake': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);

  const valor = String(args[0] || '').toLowerCase();
  const antiData = cargarJsonSimple(antifalsosPath, { groups: {}, initialScanDone: {} });
  if (!antiData.groups || typeof antiData.groups !== 'object') antiData.groups = {};
  if (!antiData.initialScanDone || typeof antiData.initialScanDone !== 'object') antiData.initialScanDone = {};

  if (valor === 'on') {
    const yaEstabaActivo = antiData.groups[from] === true;
    if (yaEstabaActivo && antiData.initialScanDone[from]) {
      return enviar('🛡️ *ANTIFALSOS YA ESTABA ACTIVADO*\n\n❄️ No se repitió el análisis general.');
    }
    antiData.groups[from] = true;
    guardarJsonSimple(antifalsosPath, antiData);
    await enviar('🛡️ *ANTIFALSOS ACTIVADO*\n\n❄️ Se comprobarán los números de los nuevos participantes.');

    // El análisis general se ejecuta una sola vez por grupo, en su primera
    // activación. Repetir .on o reactivarlo después de .off no lo repite.
    if (!antiData.initialScanDone[from]) {
      try {
        const metadata = await sock.groupMetadata(from);
        if (!await isBotAdminForMetadata(sock, metadata)) {
          return enviar(respuesta.botadmin);
        }
        const participantes = metadata.participants || [];
        await sincronizarMapaIdentidades(sock, [owner], participantes);

        const eliminables = [];
        let permitidos = 0;
        let sinVerificar = 0;
        for (const participante of participantes) {
          const jid = participante?.id || participante?.lid || participante?.phoneNumber;
          if (!jid) { sinVerificar++; continue; }
          if (identidadesCoinciden(identidadesDeParticipante(participante), identidadesPropiasBot(sock))) {
            permitidos++;
            continue;
          }
          const estado = estadoAntifalsosParticipante(jid, participantes);
          if (estado === 'no_permitido') eliminables.push(jid);
          else if (estado === 'permitido') permitidos++;
          else sinVerificar++;
        }

        let eliminados = 0;
        let eliminacionCompleta = true;
        if (eliminables.length) {
          try {
            const lote = [...new Set(eliminables)];
            const resultado = await sock.groupParticipantsUpdate(from, lote, 'remove');
            const traeEstados = Array.isArray(resultado) && resultado.some(item => item && item.status !== undefined);
            eliminados = traeEstados
              ? resultado.filter(item => Number(item?.status) === 200).length
              : lote.length;
            eliminacionCompleta = eliminados === lote.length;
          } catch (error) {
            eliminacionCompleta = false;
            console.log('[ANTIFALSOS] No se pudo completar la eliminación inicial:', error.message);
          }
        }

        if (eliminacionCompleta) antiData.initialScanDone[from] = true;
        guardarJsonSimple(antifalsosPath, antiData);
        let resumen = `🛡️ *REVISIÓN ANTIFALSOS FINALIZADA*\n\n👥 Participantes revisados: ${participantes.length}\n✅ Números permitidos: ${permitidos}\n🚫 Números eliminados: ${eliminados}`;
        if (sinVerificar) resumen += `\n⚠️ Números sin verificar: ${sinVerificar}`;
        if (!eliminacionCompleta) resumen += '\n⚠️ No se pudieron eliminar todos los números no permitidos. Ejecuta .antifalsos on para reintentar.';
        await enviar(resumen);
      } catch (error) {
        console.log('[ANTIFALSOS] Error en el análisis inicial:', error.message);
        return enviar('❄️ No se pudo completar el análisis inicial. Puedes volver a ejecutar .antifalsos on para intentarlo nuevamente.');
      }
    }
    return;
  }
  if (valor === 'off') {
    antiData.groups[from] = false;
    guardarJsonSimple(antifalsosPath, antiData);
    return enviar('🛡️ *ANTIFALSOS DESACTIVADO*');
  }
  return enviar('❄️ Usa .antifalsos on o .antifalsos off.');
}
break;

case 'advertir': case 'warn': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const objetivo = obtenerObjetivo(info, args[0], groupMembers);
  if (!objetivo) return enviar('❄️ Menciona a un usuario o responde a su mensaje para advertirlo.');
  if (esCreadorIdentidad(objetivo, obtenerMiembroPorIdentidad(groupMembers, objetivo)?.id, obtenerMiembroPorIdentidad(groupMembers, objetivo)?.lid)) return enviar('🛡️ El creador está protegido y no puede recibir advertencias del bot.');
  const actual = obtenerAdvertencias(from, objetivo);
  const nuevo = Math.min(3, actual + 1);
  cambiarAdvertencias(from, objetivo, nuevo);
  await enviar(`⚠️ *𝐀𝐃𝐕𝐄𝐑𝐓𝐄𝐍𝐂𝐈𝐀*\n\n@${objetivo.split('@')[0]} tiene *${nuevo}/3* advertencias.\n\n*Esdeath:* «La próxima decisión será más severa.»`, { mentions: [objetivo] });
}
break;

case 'advertencias': case 'warnings': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  const objetivo = obtenerMencionado(info) || sender;
  const cantidad = obtenerAdvertencias(from, objetivo);
  await enviar(`⚠️ *𝐀𝐃𝐕𝐄𝐑𝐓𝐄𝐍𝐂𝐈𝐀𝐒*\n\n@${objetivo.split('@')[0]} tiene *${cantidad}/3* advertencias.`, { mentions: [objetivo] });
}
break;

case 'quitaradvertencia': case 'delwarn': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const objetivo = obtenerObjetivo(info, args[0], groupMembers);
  if (!objetivo) return enviar('❄️ Menciona a un usuario o responde a su mensaje.');
  if (esCreadorIdentidad(objetivo, obtenerMiembroPorIdentidad(groupMembers, objetivo)?.id, obtenerMiembroPorIdentidad(groupMembers, objetivo)?.lid)) return enviar('🛡️ El creador está protegido frente a las sanciones del bot.');
  const nuevo = Math.max(0, obtenerAdvertencias(from, objetivo) - 1);
  cambiarAdvertencias(from, objetivo, nuevo);
  await enviar(`❄️ Se eliminó una advertencia a @${objetivo.split('@')[0]}. Ahora tiene *${nuevo}/3*.`, { mentions: [objetivo] });
}
break;

case 'reiniciaradvertencias': case 'resetwarn': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const objetivo = obtenerObjetivo(info, args[0], groupMembers);
  if (!objetivo) return enviar('❄️ Menciona a un usuario o responde a su mensaje.');
  if (esCreadorIdentidad(objetivo, obtenerMiembroPorIdentidad(groupMembers, objetivo)?.id, obtenerMiembroPorIdentidad(groupMembers, objetivo)?.lid)) return enviar('🛡️ El creador está protegido frente a las sanciones del bot.');
  cambiarAdvertencias(from, objetivo, 0);
  await enviar(`❄️ Las advertencias de @${objetivo.split('@')[0]} han sido reiniciadas.`, { mentions: [objetivo] });
}
break;

case 'agregarpalabra': case 'addword': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const palabra = normalizarTextoModeracion(q);
  if (!palabra) return enviar('❄️ Escribe una palabra para añadir.');
  const data = cargarJsonSeguro(moderacionPath, moderacionInicial);
  if (!data.palabras.includes(palabra)) data.palabras.push(palabra);
  guardarJsonSeguro(moderacionPath, data);
  await enviar(`❄️ La palabra *${palabra}* ha sido añadida a la Protocolo de Hielo.`);
}
break;

case 'eliminarpalabra': case 'delword': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const palabra = normalizarTextoModeracion(q);
  const data = cargarJsonSeguro(moderacionPath, moderacionInicial);
  data.palabras = data.palabras.filter(p => p !== palabra);
  guardarJsonSeguro(moderacionPath, data);
  await enviar(`❄️ La palabra *${palabra || 'indicada'}* ha sido eliminada del filtro.`);
}
break;

case 'listaofensivas': case 'filterwords': {
  if (!isGroup && !isOwner) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const data = cargarJsonSeguro(moderacionPath, moderacionInicial);
  await enviar(`❄️ *𝐏𝐀𝐋𝐀𝐁𝐑𝐀𝐒 𝐕𝐈𝐆𝐈𝐋𝐀𝐃𝐀𝐒*\n\n${data.palabras.map((p, i) => `${i + 1}. ${p}`).join('\n')}`);
}
break;

// Los mensajes o comandos no habilitados se ignoran.
default:
  break;

} // Cierre del switch principal

} catch (e) {
    e = String(e)
    if (!e.includes("this.isZero") && !e.includes("Could not find MIME for Buffer <null>") && !e.includes("Cannot read property 'conversation' of null") && !e.includes("Cannot read property 'contextInfo' of undefined") && !e.includes("Cannot set property 'mtype' of undefined") && !e.includes("jid is not defined")) {
        console.log('Error detectado por Esdeath-BOT: %s', color(e, 'red'))
    }
}

})
}

/////////// MONITOREO DEL ARCHIVO
// Iniciar los limpiadores de cooldown una sola vez.
// Antes estaban dentro de messages.upsert y podían crear intervalos repetidos por cada mensaje.

cargarBaileys()
  .then(() => startProo())
  .catch(error => {
    console.error('[BAILEYS] No se pudo iniciar la biblioteca:', error?.stack || error);
    process.exitCode = 1;
  });

fs.watchFile('./index.js', (curr, prev) => {
    if (curr.mtime.getTime() !== prev.mtime.getTime()) {
        if (globalThis.__ESDEATH_UPDATE_IN_PROGRESS) return;
        console.log(color('  [❗] ¡Atención Esdeath! El archivo Index fue modificado. Reiniciando...',"blue"));
        process.exit()
    }
})
