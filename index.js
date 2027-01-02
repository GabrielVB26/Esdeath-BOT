// Esdeath-BOT — administración de grupos y herramientas de stickers.
// Proyecto derivado de Esdeath-BOT; personalización realizada para Hikaru.

// Baileys 7 es ESM: se carga dinámicamente para conservar el resto del proyecto CommonJS.
let makeWASocket;
let DisconnectReason;
let makeCacheableSignalKeyStore;
let useMultiFileAuthState;
let fetchLatestBaileysVersion;
let downloadContentFromMessage;
let downloadMediaMessage;
let proto;
let parsePhoneNumber;

async function cargarBaileys() {
  const api = await import('@whiskeysockets/baileys');
  proto = api.proto;
  require('./fuction/sticker/wa-sound-sticker-wire.cjs').installSoundStickerCodec(proto);
  const phoneApi = await import('awesome-phonenumber');
  parsePhoneNumber = phoneApi.parsePhoneNumber;
  if (typeof parsePhoneNumber !== 'function') throw new Error('awesome-phonenumber no expone parsePhoneNumber.');
  makeWASocket = api.default || api.makeWASocket;
  ({ DisconnectReason, makeCacheableSignalKeyStore, useMultiFileAuthState,
    fetchLatestBaileysVersion, downloadContentFromMessage, downloadMediaMessage } = api);
  if (typeof makeWASocket !== 'function' || typeof useMultiFileAuthState !== 'function' ||
      typeof makeCacheableSignalKeyStore !== 'function' || typeof fetchLatestBaileysVersion !== 'function' ||
      typeof downloadContentFromMessage !== 'function' || typeof downloadMediaMessage !== 'function' || !DisconnectReason) {
    throw new Error('La instalación de @whiskeysockets/baileys no expone todas las funciones requeridas por Esdeath-BOT.');
  }
}
const fs = require('fs')
const path = require('path')
const { Transform } = require('stream');
const { pipeline: pipelineStream } = require('stream/promises');
const { solicitarReinicioEsdeath } = require('./esdeath-restart-manager.cjs');
const AntiSpam = require('./fuction/antispam.js');

// Evita que el monitor de index.js interrumpa una actualización controlada.
globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false;
// Selecciones temporales de stickers para el flujo .saudio -> .audio.
globalThis.__ESDEATH_STICKER_AUDIO_SELECTIONS ||= new Map();

// Rutas de datos de moderación. Deben existir antes de registrar eventos de WhatsApp.
const moderacionPath = './settings/Grupo/Json/moderacion.json';
const banuserPath = './settings/Grupo/Json/usuarios-baneados.json';
function cargarBaneados(){ const d=cargarJsonSimple(banuserPath,{users:[]}); return new Set(Array.isArray(d.users)?d.users.map(normalizarJid).filter(Boolean):[]); }
function guardarBaneados(set){ guardarJsonSimple(banuserPath,{users:[...set].sort()}); }
function identidadObjetivo(info, groupMembers){ const m=obtenerMencionado(info); if(m) return m; return info?.quoted?.participant || info?.quoted?.participantAlt || info?.message?.extendedTextMessage?.contextInfo?.participant || info?.message?.extendedTextMessage?.contextInfo?.participantAlt || null; }
const mutePath = './settings/Grupo/Json/mute.json';
const antifalsosPath = './settings/Grupo/Json/antifalsos.json';
const autoaceptarPath = './settings/Grupo/Json/autoaceptar.json';
const antispamPath = './settings/Grupo/Json/antispam.json';
const antilinkAvisosPath = './settings/Grupo/Json/antilink_avisos.json';
const antilink2Path = './settings/Grupo/Json/antilink2.json';
const actividadPath = './settings/Grupo/Json/actividad.json';

// Registro persistente de mensajes para .delall. Solo guarda claves de WhatsApp
// e identidades; nunca almacena el contenido de los mensajes.
const delAllDir = './settings/Grupo/Json/delall';
const delAllCache = new Map();

function rutaRegistroDelAll(grupo) {
  const nombre = Buffer.from(String(grupo)).toString('hex');
  return path.join(delAllDir, nombre + '.jsonl');
}

function cargarRegistroDelAll(grupo) {
  if (delAllCache.has(grupo)) return delAllCache.get(grupo);
  const archivo = rutaRegistroDelAll(grupo);
  let registros = [];
  try {
    if (fs.existsSync(archivo)) {
      const lineas = fs.readFileSync(archivo, 'utf8').split(/\r?\n/).filter(Boolean);
      registros = lineas.map(linea => {
        try { return JSON.parse(linea); }
        catch (error) {
          console.log('[DELALL] Se omitió una línea de registro dañada:', error?.message || error);
          return null;
        }
      }).filter(registro => registro && registro.id &&
        (Array.isArray(registro.identities) || Array.isArray(registro.identidades)))
        .map(registro => ({
          ...registro,
          identities: Array.isArray(registro.identities) ? registro.identities : registro.identidades
        }));
    }
  } catch (error) {
    console.log('[DELALL] No se pudo leer el registro:', error?.message || error);
  }
  const vistos = new Set();
  registros = registros.filter(registro => {
    if (vistos.has(registro.id)) return false;
    vistos.add(registro.id);
    return true;
  });
  delAllCache.set(grupo, registros);
  return registros;
}
function registrarMensajeDelAll(mensaje) {
  const key = mensaje?.key;
  const grupo = String(key?.remoteJid || '');
  if (!grupo.endsWith('@g.us') || key?.fromMe || !key?.id) return;
  const participante = key.participant || key.participantPn || key.participantLid || key.participantAlt;
  const identidades = [...new Set([
    key.participant, key.participantAlt, key.participantPn, key.participantLid,
    key.senderPn, key.senderLid, key.remoteJidAlt, participante
  ].filter(Boolean).map(normalizarJid))];
  if (!participante || !identidades.length) return;
  const registros = cargarRegistroDelAll(grupo);
  if (registros.some(registro => registro.id === key.id)) return;
  const rawTimestamp = mensaje.messageTimestamp;
  const timestamp = Number(
    rawTimestamp && typeof rawTimestamp.toNumber === 'function'
      ? rawTimestamp.toNumber()
      : (rawTimestamp?.low ?? rawTimestamp)
  ) || Math.floor(Date.now() / 1000);
  const registro = {
    id: String(key.id),
    participant: String(participante),
    participantAlt: key.participantAlt ? String(key.participantAlt) : null,
    identities: identidades,
    timestamp
  };
  try {
    fs.mkdirSync(delAllDir, { recursive: true });
    fs.appendFileSync(rutaRegistroDelAll(grupo), JSON.stringify(registro) + '\n');
    registros.push(registro);
  } catch (error) {
    console.log('[DELALL] No se pudo guardar un mensaje:', error?.message || error);
  }
}

function guardarRegistroDelAll(grupo, registros) {
  const archivo = rutaRegistroDelAll(grupo);
  fs.mkdirSync(delAllDir, { recursive: true });
  const temporal = archivo + '.tmp';
  fs.writeFileSync(temporal, registros.map(registro => JSON.stringify(registro)).join('\n') + (registros.length ? '\n' : ''));
  fs.renameSync(temporal, archivo);
  delAllCache.set(grupo, registros);
}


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
const cfonts = require('cfonts');
const pino = require('pino')
const util = require("util")
const speed = require("performance-now");
const mimetype = require('mime-types')
const { exec, spawn, execSync } = require("child_process")
let phoneNumber = "5199999999"; // cambiar número
const axios = require("axios")

//color
const chalk = require('./fuction/settings/chalk-compat.cjs')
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
const { procesarStickerImagenDirecto } = require('./fuction/sticker/rename2.js');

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
  // Reconoce protocolos, www y dominios desnudos con cualquier TLD válido
  // sintácticamente (incluidos ccTLD, nuevos gTLD y punycode), sin confundir
  // direcciones de correo con enlaces.
  const patron = /(?:https?:\/\/|www\.)[^\s<>]+|(?<![\w@.-])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})(?::\d{1,5})?(?:[/?#][^\s<>]*)?/giu;
  const candidatos = limpio.match(patron) || [];
  return candidatos.some(candidato => {
    const sinPuntuacion = candidato.replace(/[),.!?;:'”’]+$/g, '');
    try {
      const url = new URL(/^https?:\/\//i.test(sinPuntuacion) ? sinPuntuacion : `https://${sinPuntuacion}`);
      const hostname = url.hostname.toLowerCase();
      return hostname.includes('.') && hostname.split('.').every(parte =>
        parte.length > 0 && parte.length <= 63 && /^[a-z0-9-]+$/i.test(parte) &&
        !parte.startsWith('-') && !parte.endsWith('-')
      );
    } catch { return false; }
  });
}
let bngp = JSON.parse(fs.readFileSync('./settings/Grupo/Json/grupo.json'))
// 𝚃𝙸𝙼𝙴
const moment = require("moment-timezone") 
const time = moment.tz('America/Caracas').format('DD/MM HH:mm:ss')
const horap = moment.tz('America/Caracas').format('HH')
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
  // Nigeria (+234) no forma parte de la lista blanca. Este respaldo evita que
  // una respuesta incompleta del parser deje pasar esos números conocidos.
  if (numero.startsWith('234')) return 'no_permitido';

  try {
    if (typeof parsePhoneNumber !== 'function') return 'sin_verificar';
    const parsed = parsePhoneNumber(`+${numero}`);
    const region = parsed?.regionCode;
    if (!region) return 'sin_verificar';
    // La región basta para rechazar países fuera de la lista blanca. Así un
    // número +234 (Nigeria) no queda sin clasificar solo por formato/validez.
    if (!ANTIFALSOS_PAISES_PERMITIDOS.has(String(region).toUpperCase())) return 'no_permitido';
    return parsed?.valid === true ? 'permitido' : 'sin_verificar';
  } catch {
    return 'sin_verificar';
  }
}

function esParticipanteAntifalso(jid, participantes = []) {
  return estadoAntifalsosParticipante(jid, participantes) === 'no_permitido';
}

// AntiFalsos queda activado por defecto en todos los grupos. Solo un false
// explícito guardado por .antifalsos off desactiva la protección.
function antifalsosActivo(grupo) {
  const cfg = cargarJsonSimple(antifalsosPath, { groups: {} });
  return cfg.groups?.[grupo] !== false;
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

  // AntiFalsos no realiza un escaneo al conectar. La primera ronda se programa
  // para dentro de una hora; los nuevos ingresos siguen verificándose al instante.
  const antifalsosTimers = new Map();
  const antifalsosEscaneos = new Map();
  async function ejecutarRondaAntiFalsos(grupo) {
    if (!antifalsosActivo(grupo)) return { omitido: true };
    const enCurso = antifalsosEscaneos.get(grupo);
    if (enCurso) return enCurso;
    const tarea = (async () => {
      try {
        const metadata = await sock.groupMetadata(grupo);
        if (!antifalsosActivo(grupo)) return { omitido: true };
        if (!Array.isArray(metadata?.participants) || !await isBotAdminForMetadata(sock, metadata)) {
          console.log(`[ANTIFALSOS] No se pudo revisar ${grupo}: faltan metadatos o permisos de administrador.`);
          return { revisados: 0, sinPermisos: true };
        }
        const participantes = metadata.participants;
        await sincronizarMapaIdentidades(sock, [owner], participantes);
        const rechazados = [];
        let permitidos = 0;
        let sinVerificar = 0;
        for (const miembro of participantes) {
          const jid = miembro?.id || miembro?.lid || miembro?.phoneNumber || miembro?.jid;
          if (!jid) { sinVerificar++; continue; }
          if (identidadesCoinciden(identidadesDeParticipante(miembro), identidadesPropiasBot(sock))) {
            permitidos++;
            continue;
          }
          const estado = estadoAntifalsosParticipante(jid, participantes);
          if (estado === 'no_permitido') rechazados.push(miembro?.id || miembro?.phoneNumber || jid);
          else if (estado === 'permitido') permitidos++;
          else sinVerificar++;
        }
        let eliminados = 0;
        if (rechazados.length && antifalsosActivo(grupo)) {
          try {
            const lote = [...new Set(rechazados)];
            const resultado = await sock.groupParticipantsUpdate(grupo, lote, 'remove');
            if (Array.isArray(resultado) && resultado.some(item => item && item.status !== undefined)) {
              eliminados = resultado.filter(item => Number(item?.status) === 200).length;
            } else eliminados = lote.length;
          } catch (error) {
            console.log('[ANTIFALSOS] Falló una ronda de eliminación:', error?.message || error);
          }
        }
        console.log(`[ANTIFALSOS] Ronda en ${grupo}: ${participantes.length} revisados, ${permitidos} permitidos, ${eliminados} eliminados, ${sinVerificar} sin verificar.`);
        return { revisados: participantes.length, permitidos, eliminados, sinVerificar };
      } catch (error) {
        console.log('[ANTIFALSOS] Error en ronda periódica:', error?.message || error);
        return { error };
      }
    })();
    antifalsosEscaneos.set(grupo, tarea);
    try { return await tarea; }
    finally { if (antifalsosEscaneos.get(grupo) === tarea) antifalsosEscaneos.delete(grupo); }
  }
  function asegurarAntiFalsosProgramado(grupo) {
    if (!grupo || !antifalsosActivo(grupo) || antifalsosTimers.has(grupo)) return;
    const timer = setInterval(() => {
      if (!antifalsosActivo(grupo)) {
        clearInterval(timer);
        antifalsosTimers.delete(grupo);
        return;
      }
      void ejecutarRondaAntiFalsos(grupo);
    }, 60 * 60 * 1000);
    timer.unref?.();
    antifalsosTimers.set(grupo, timer);
  }
  function detenerAntiFalsosProgramado(grupo) {
    const timer = antifalsosTimers.get(grupo);
    if (timer) clearInterval(timer);
    antifalsosTimers.delete(grupo);
  }

  // AutoAceptar es independiente de AntiFalsos y reutiliza su lista blanca.
  const autoaceptarTimers = new Map();
  const autoaceptarColas = new Map();
  const autoaceptarSolicitudesEnCurso = new Set();
  const esperarAutoAceptar = ms => new Promise(resolve => setTimeout(resolve, ms));

  function autoAceptarActivo(grupo) {
    const cfg = cargarJsonSimple(autoaceptarPath, { groups: {} });
    return cfg.groups?.[grupo] === true;
  }

  async function procesarSolicitudAutoAceptar(grupo, solicitud) {
    if (!autoAceptarActivo(grupo)) return;
    const jid = solicitud?.jid || solicitud?.participant || solicitud?.participantPn || solicitud?.phoneNumber;
    if (!jid) {
      console.log('[AUTOACEPTAR] Solicitud sin identificador; no se pudo procesar.');
      return;
    }
    const clave = `${grupo}|${jid}`;
    if (autoaceptarSolicitudesEnCurso.has(clave)) return;
    autoaceptarSolicitudesEnCurso.add(clave);
    try {
      const metadata = await sock.groupMetadata(grupo);
      if (!autoAceptarActivo(grupo) || !await isBotAdminForMetadata(sock, metadata)) {
        console.log(`[AUTOACEPTAR] No se procesó ${jid}: faltan permisos de administrador.`);
        return;
      }
      const identidad = solicitud?.phoneNumber || solicitud?.participantPn || solicitud?.phone_number || jid;
      const estado = estadoAntifalsosParticipante(identidad, []);
      const accion = estado === 'permitido' ? 'approve' : 'reject';
      const resultado = await sock.groupRequestParticipantsUpdate(grupo, [jid], accion);
      const correcto = !Array.isArray(resultado) || resultado.some(item => String(item?.status) === '200');
      console.log(`[AUTOACEPTAR] ${jid}: ${accion}, resultado ${correcto ? 'correcto' : 'no confirmado'}.`);
    } catch (error) {
      console.log('[AUTOACEPTAR] No se pudo procesar una solicitud:', error?.message || error);
    } finally {
      autoaceptarSolicitudesEnCurso.delete(clave);
    }
  }

  function encolarSolicitudesAutoAceptar(grupo, solicitudes = []) {
    const anterior = autoaceptarColas.get(grupo) || Promise.resolve();
    const tarea = anterior.catch(() => {}).then(async () => {
      for (let indice = 0; indice < solicitudes.length; indice++) {
        if (!autoAceptarActivo(grupo)) break;
        await procesarSolicitudAutoAceptar(grupo, solicitudes[indice]);
        if (indice < solicitudes.length - 1) await esperarAutoAceptar(3000);
      }
    });
    autoaceptarColas.set(grupo, tarea);
    void tarea.finally(() => {
      if (autoaceptarColas.get(grupo) === tarea) autoaceptarColas.delete(grupo);
    }).catch(() => {});
    return tarea;
  }

  async function revisarSolicitudesAutoAceptar(grupo) {
    if (!autoAceptarActivo(grupo)) return;
    try {
      const solicitudes = await sock.groupRequestParticipantsList(grupo);
      if (Array.isArray(solicitudes) && solicitudes.length) {
        await encolarSolicitudesAutoAceptar(grupo, solicitudes);
      }
    } catch (error) {
      console.log('[AUTOACEPTAR] No se pudieron consultar solicitudes pendientes:', error?.message || error);
    }
  }

  function asegurarAutoAceptarProgramado(grupo) {
    if (!grupo || !autoAceptarActivo(grupo) || autoaceptarTimers.has(grupo)) return;
    const timer = setInterval(() => {
      if (!autoAceptarActivo(grupo)) {
        clearInterval(timer);
        autoaceptarTimers.delete(grupo);
        return;
      }
      void revisarSolicitudesAutoAceptar(grupo);
    }, 24 * 60 * 60 * 1000);
    timer.unref?.();
    autoaceptarTimers.set(grupo, timer);
  }

  function detenerAutoAceptarProgramado(grupo) {
    const timer = autoaceptarTimers.get(grupo);
    if (timer) clearInterval(timer);
    autoaceptarTimers.delete(grupo);
  }

  sock.ev.on('group.join-request', event => {
    if (!event?.id || event.action !== 'created' || !autoAceptarActivo(event.id)) return;
    void encolarSolicitudesAutoAceptar(event.id, [{
      jid: event.participant,
      participantPn: event.participantPn
    }]);
  });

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
      for (const timer of antifalsosTimers.values()) clearInterval(timer);
      antifalsosTimers.clear();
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
      // La versión solo se confirma cuando el proceso nuevo recupera WhatsApp.
      const marcadorPendientePath = path.join(process.cwd(), '.esdeath-update-pending-commit');
      try {
        if (fs.existsSync(marcadorPendientePath)) {
          const commitPendiente = fs.readFileSync(marcadorPendientePath, 'utf8').trim();
          if (/^[a-f0-9]{40}$/i.test(commitPendiente)) {
            fs.writeFileSync(path.join(process.cwd(), '.esdeath-update-commit'), commitPendiente + '\n', 'utf8');
            fs.rmSync(marcadorPendientePath, { force: true });
            console.log('[UPDATE] Versión confirmada después de reconectar WhatsApp:', commitPendiente);
          } else {
            console.error('[UPDATE] Identificador pendiente no válido; se conserva para diagnóstico.');
          }
        }
      } catch (errorMarcador) {
        console.error('[UPDATE] No se pudo confirmar la versión tras reconectar:', errorMarcador?.message || errorMarcador);
      }
      console.log(chalk.blueBright("✅ Esdeath-BOT: Conexión establecida correctamente."));
      exec("rm -rf tmp && mkdir tmp");

      // Al conectar solo se registra el ciclo horario; no se analiza ningún
      // participante durante el arranque. Los ingresos nuevos se revisan al instante.
      try {
        const gruposParticipantes = await sock.groupFetchAllParticipating();
        for (const jid of Object.keys(gruposParticipantes || {})) {
          if (!jid.endsWith('@g.us')) continue;
          asegurarAntiFalsosProgramado(jid);
          if (autoAceptarActivo(jid)) {
            asegurarAutoAceptarProgramado(jid);
            void revisarSolicitudesAutoAceptar(jid);
          }
        }
      } catch (error) {
        console.log('[ANTIFALSOS] No se pudieron cargar todos los grupos al conectar:', error?.message || error);
      }

      // Aviso posterior al reinicio: se consume únicamente tras reconectar.
      const avisoReinicioPath = path.join(process.cwd(), '.esdeath-restart-notice.json');
      try {
        if (fs.existsSync(avisoReinicioPath)) {
          const aviso = JSON.parse(fs.readFileSync(avisoReinicioPath, 'utf8'));
          if (aviso?.expiresAt && Date.now() > aviso.expiresAt) {
            fs.rmSync(avisoReinicioPath, { force: true });
          } else if (aviso?.chat && aviso?.text && aviso?.sendNewMessage === true) {
            await sock.sendMessage(aviso.chat, { text: aviso.text });
            fs.rmSync(avisoReinicioPath, { force: true });
          } else if (aviso?.chat && aviso?.text && aviso?.messageKey) {
            let editado = false;
            for (let intento = 1; intento <= 3 && !editado; intento++) {
              try {
                await sock.sendMessage(aviso.chat, { text: aviso.text, edit: aviso.messageKey });
                editado = true;
              } catch (errorEnvio) {
                if (intento === 3) throw errorEnvio;
                await new Promise(resolve => setTimeout(resolve, 2000));
              }
            }
            if (editado) fs.rmSync(avisoReinicioPath, { force: true });
          } else if (aviso?.chat && aviso?.text) {
            // Compatibilidad con avisos antiguos que no guardaban la clave del mensaje.
            await sock.sendMessage(aviso.chat, { text: aviso.text });
            fs.rmSync(avisoReinicioPath, { force: true });
          } else {
            fs.rmSync(avisoReinicioPath, { force: true });
          }
        }
      } catch (avisoError) {
        console.error('[REINICIO] No se pudo enviar la confirmación; se conservará para el siguiente intento:', avisoError?.message || avisoError);
      }

      // Recuperar trabajos después de estabilizar la conexión y enviar el aviso.
      // Así evitamos iniciar FFmpeg al mismo tiempo que se cargan los grupos.
      try {
        const colaPersistente = require('./fuction/sticker/processing-queue.cjs');
        require('./fuction/sticker/video-optimized.js');
        require('./fuction/sticker/sound.js');
        require('./fuction/sticker/rename2.js');
        require('./fuction/sticker/media-convert.cjs');
        colaPersistente.limpiarTemporalesAbandonados();
        const recuperacion = await colaPersistente.recuperarPendientes({ sock });
        if (recuperacion.recuperados) console.log(`[STICKER-QUEUE] ${recuperacion.recuperados} trabajo(s) pendiente(s) recuperado(s).`);
      } catch (errorCola) {
        console.error('[STICKER-QUEUE] No se pudieron recuperar todos los trabajos:', errorCola?.message || errorCola);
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
// Helpers para deduplicar bienvenidas y permitir saludos en cada reingreso.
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

// AntiFalsos mantiene su deduplicación independiente de la bienvenida.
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
    if (!antifalsosActivo(anu.id)) return resultado;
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

    if (rechazados.length && antifalsosActivo(anu.id)) {
      try {
        await sock.groupParticipantsUpdate(anu.id, rechazados, 'remove');
        // La bienvenida se gestiona en un listener independiente;
        // AntiFalsos solo aplica la expulsión y envía este aviso.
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
  if (!antifalsosActivo(anu.id)) return;
  limpiarDeduplicacionIngreso(antifalsosEventosEnCurso);
  const clave = claveEventoIngreso(anu);
  const existente = antifalsosEventosEnCurso.get(clave);
  if (existente && existente.expira > Date.now()) {
    return existente.promesa;
  }
  const promesa = procesarIngresoAntifalsos(anu);
  antifalsosEventosEnCurso.set(clave, {
    promesa,
    expira: Date.now() + VENTANA_DEDUPLICACION_INGRESO
  });
  // Arrancar el temporizador después de verificar al nuevo integrante para
  // evitar que la ronda general compita con la comprobación inmediata.
  void promesa.finally(() => asegurarAntiFalsosProgramado(anu.id)).catch(() => {});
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
    // La bienvenida es independiente de AntiFalsos: todos los ingresos
    // reciben el saludo, aunque la verificación no pueda completarse.

    if (accionIngreso || accionEvento === 'promote') {
      limpiarDeduplicacionIngreso(bienvenidasProcesadas);
      participantes = participantes.filter(jid =>
        registrarBienvenidaUnaVez(bienvenidasProcesadas, `${anu.id}|${accionIngreso ? 'ingreso' : anu.action}|${jid}`)
      );
    }
    if (!participantes.length) return;

    // Para ingresos, la bienvenida no espera consultas de red: se envía
    // inmediatamente usando el propio evento. Los metadatos solo se consultan
    // para promociones, que necesitan el nombre del grupo.
    let metadata = null;
    const cache = groupMetadataCache.get(anu.id);
    if (cache?.data && Array.isArray(cache.data.participants) && Date.now() - cache.at < 5 * 60 * 1000) {
      metadata = cache.data;
    } else if (!accionIngreso) {
      try {
        const version = versionMetadatosGrupo(anu.id);
        metadata = await sock.groupMetadata(anu.id);
        guardarMetadatosGrupoSiVigentes(anu.id, metadata, version);
      } catch (metadataError) {
        console.log('[BIENVENIDA] No se pudieron consultar los metadatos:', metadataError?.message || metadataError);
      }
    }
    const grupo = metadata?.subject || 'este grupo';
    const listaMiembros = Array.isArray(metadata?.participants) ? metadata.participants : [];
    const nuevosNoIncluidos = accionIngreso && listaMiembros.length
      ? participantes.filter(jid => !obtenerMiembroPorIdentidad(listaMiembros, jid)).length
      : 0;
    const miembros = listaMiembros.length ? listaMiembros.length + nuevosNoIncluidos : null;
    const miembrosFormato = miembros === null ? null : miembros.toLocaleString('es-VE');

    // Dar tiempo a WhatsApp para reflejar el ingreso antes de publicar la bienvenida.
    if (accionIngreso) await new Promise(resolve => setTimeout(resolve, 1500));

    for (const num of participantes) {
      if (accionIngreso) {
        const welcomeTextPath = './settings/Grupo/Json/welcome-text.json';
        let welcomeConfig = {};
        try { welcomeConfig = JSON.parse(fs.readFileSync(welcomeTextPath, 'utf8')); } catch {}
        const fraseNormas = String(welcomeConfig[anu.id] || '📜 Te invitamos a leer las normas del grupo para mantener una buena convivencia.');
        const lineaMiembros = miembrosFormato
          ? `\n\n❄️ ¡Ahora somos *${miembrosFormato} integrantes*! 💙`
          : `\n\n❄️ ¡Gracias por formar parte del grupo! 💙`;
        const tituloBienvenida = '❄️ *¡BIENVENIDO/A AL GRUPO!*';
        const bienvenida = `👤 ¡Hola, @${String(num).split('@')[0]}!\n\n💙 Nos alegra tenerte aquí.\n\n*${fraseNormas}*${lineaMiembros}`;
        await sock.sendMessage(anu.id, { text: tituloBienvenida });
        await sock.sendMessage(anu.id, { text: bienvenida, mentions: [num] });
      }

      if (accionEvento === 'promote') {
        const reconocimiento = `╭─〔 👑 *NUEVO ADMIN* 〕
│
│ 🎉 *¡Felicidades!*
│ @${String(num).split('@')[0]}
│
│ Has recibido el rango de
│ *administrador del grupo*.
│
│ 🏷️ *Grupo:*
│ ${grupo}
│
│ Gracias por asumir
│ esta responsabilidad.
│
╰─ ❄️ *¡Cuenta con Esdeath!*`;
        await sock.sendMessage(anu.id, { text: reconocimiento, mentions: [num] });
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
  if (type !== 'notify' || globalThis.__ESDEATH_UPDATE_IN_PROGRESS) return;
  // No serializar el lote detrás de consultas de metadatos; cada mensaje registra
  // su actividad de inmediato y comparte la consulta pendiente del grupo.
  for (const info of messages) void procesarMensajeAntiSpam(info);
});

sock.ev.on('messages.upsert', async m => {
 try {
 if (globalThis.__ESDEATH_UPDATE_IN_PROGRESS) return;
 // Guardar el objeto original de cada sticker recibido antes de procesar
 // comandos. El quotedMessage de WhatsApp puede omitir el audio del sticker.
 const cacheStickersEntrantes = require('./fuction/sticker/inbound-sticker-cache.cjs');
 for (const mensajeEntrante of (Array.isArray(m?.messages) ? m.messages : [])) {
   try { registrarMensajeDelAll(mensajeEntrante); }
   catch (registroError) { console.log('[DELALL] Error registrando mensaje:', registroError?.message || registroError); }

   try { cacheStickersEntrantes.guardarMensajeSticker(mensajeEntrante); }
   catch { /* La caché es auxiliar; no debe interrumpir la recepción de mensajes. */ }
 }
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
const comandoOriginal = removeAccents(commandArgs[0] || '').toLowerCase();
// Alias ingleses internos: se normalizan al comando original antes de permisos,
// bloqueos y ejecución. No se registran en el menú ni duplican funciones.
const ALIAS_INGLES = Object.freeze({
  feedback: 'opinar',
  reportar: 'opinar',
  dox: 'doxear',
  dollar: 'dolar',
  calculate: 'calcular',
  news: 'noticias',
  channel: 'canal',
  channels: 'canales',
  leavegroup: 'salbot',
  getlink: 'link',
  repository: 'serbot',
  makeadmin: 'seradmin',
  removeadmin: 'noseradmin',
  unbanuser: 'desbanuser',
  allwarnings: 'advertenciasall',
  resetallwarnings: 'reiniciaradvertenciasall',
  delete: 'del',
  deleteall: 'delall',
  open: 'abrir',
  close: 'cerrar',
  groupbot: 'bot',
  globalbot: 'botglobal',
  restart: 'reiniciar',
  botinfo: 'infobot',
  info: 'infobot',
  purge: 'purga',
  join: 'entra',
  rules: 'editwelcome',
  welcome: 'bienvenida',
  blockgroup: 'bang',
  unblockgroup: 'desban',
  summon: 'invocar',
  executeghosts: 'ejecutarfantasmas',
  purgeghosts: 'purga',
  announce: 'anuncio',
  adminmode: 'modoadmin',
  notifyadmins: 'etiquetar',
  tagall: 'tag',
  toimage: 'toimg',
  sticker2: 's2',
  stickerwithaudio: 'saudio',
  muteuser: 'mute',
  unmuteuser: 'unmute',
  fakecheck: 'antifalsos',
  removewarn: 'quitaradvertencia',
  resetwarnings: 'reiniciaradvertencias',
  addword: 'agregarpalabra',
  removeword: 'eliminarpalabra',
  badwords: 'listaofensivas',
  words: 'palabras',
  kickall: 'banall',
  rank: 'top',
  autoapprove: 'autoaceptar',
  clearall: 'delall',
  convertmp3: 'tomp3',
  convertmp4: 'tomp4',
  stickerfromvideo: 's2',
  audiofromsticker: 'saudio'
});
const comando = ALIAS_INGLES[comandoOriginal] || comandoOriginal;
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
// Interpreta números con formato venezolano: punto para miles y coma decimal.
function parseNumeroVE(valor) {
  const texto = String(valor ?? '').trim().replace(/\s+/g, '');
  if (!texto) return NaN;
  const valido = /^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$/;
  if (!valido.test(texto)) return NaN;
  return Number(texto.replace(/\./g, '').replace(',', '.'));
}
const formatoNumeroVE = (valor, maxDecimales = 2) => Number(valor).toLocaleString('es-VE', { maximumFractionDigits: maxDecimales });

const deviceType = info.key.id.length > 21 ? 'Android' : info.key.id.substring(0, 2) == '3A' ? 'IPhone' : 'WhatsApp web'
const options = { timeZone: 'America/Caracas', hour12: false }
const data = new Date().toLocaleDateString('es-VE', { ...options, day: '2-digit', month: '2-digit', year: '2-digit' })
const hora = new Date().toLocaleTimeString('es-VE', options) 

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
 return sock.sendMessage(from, { text: texto, ...opciones }, { quoted: info })
 }
 // El puesto se informa una sola vez al entrar; no se crean temporizadores
 // ni ediciones periódicas por cada grupo/trabajo.
 const enviarAvisoCola = async (trabajo, crearTexto) => {
   return enviar(crearTexto(trabajo.position || 1));
 };
 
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


const getFileBuffer = async (mediakey, MediaType, maxBytes = 20 * 1024 * 1024) => {
  const stream = await downloadContentFromMessage(mediakey, MediaType);
  const chunks = [];
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > maxBytes) throw new Error('El archivo supera el límite permitido para proteger la memoria del servidor.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
};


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
  }, 5000);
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
// Los mensajes privados se ignoran al inicio del evento, sin enviar avisos.\n// Los modos se aplican después de las cuatro protecciones prioritarias.

  // AntiLink2 gestiona dominios web normales. Los enlaces de grupos/canales
  // de WhatsApp se reservan para AntiLink, que conserva sus advertencias.
  if (isGroup && antiLink2Activo(from) && !isGroupAdmins && !isOwner && !isBot &&
      !contieneEnlaceWhatsApp(body || budy) && contieneCualquierEnlace(body || budy)) {
    if (!isBotGroupAdmins) {
      await sock.sendMessage(from, { text: '⚠️ No soy administrador del grupo, así que no puedo aplicar el AntiLink2.' });
      return;
    }
    try {
      await sock.sendMessage(from, { delete: { remoteJid: from, fromMe: false, id: info.key.id, participant: info.key.participant || sender } });
    } catch (error) {
      console.log('[ANTILINK2] No se pudo eliminar el mensaje:', error?.message || error);
    }
    await sock.sendMessage(from, { text: '⚠️ *ADVERTENCIA*\n\n@' + sender.split('@')[0].split(':')[0] + ', no está permitido compartir enlaces en este grupo.', mentions: [sender] });
    return;
  }

  // ===================== ANTILINK GLOBAL =====================
  // Solo bloquea enlaces de WhatsApp. Redes como YouTube, Facebook,
  // Instagram, TikTok, X y Telegram quedan permitidas.
  if (isGroup && isAntiLink && !isGroupAdmins && !isOwner && !isBot) {
    const textoAntilink = String(body || budy || '');
    if (contieneEnlaceWhatsApp(textoAntilink)) {
      if (!isBotGroupAdmins) {
        await sock.sendMessage(from, { text: '⚠️ No soy administrador del grupo, así que no puedo aplicar el Antilink.' });
        return;
      }
      const avisosData = cargarJsonSimple(antilinkAvisosPath, { groups: {} });
      if (!avisosData.groups) avisosData.groups = {};
      if (!avisosData.groups[from]) avisosData.groups[from] = {};
      const claveAviso = normalizarJid(sender);
      const faltas = Number(avisosData.groups[from][claveAviso] || 0) + 1;
      avisosData.groups[from][claveAviso] = faltas;
      guardarJsonSimple(antilinkAvisosPath, avisosData);

      // Primero se elimina el enlace; el aviso se envía suelto, nunca citado.
      try { await sock.sendMessage(from, { delete: { remoteJid: from, fromMe: false, id: info.key.id, participant: info.key.participant || sender } }); }
      catch (deleteError) { console.log('[ANTILINK] No se pudo borrar el enlace:', deleteError?.message || deleteError); }
      if (faltas === 1) {
        await sock.sendMessage(from, {
          text: `⚠️ *ENLACE NO PERMITIDO*\n\n@${sender.split('@')[0].split(':')[0]}, los enlaces de WhatsApp no están permitidos en este grupo.\n\n🔔 Esta es tu primera advertencia. Si vuelves a enviar otro enlace prohibido, serás eliminado.`,
          mentions: [sender]
        });
      } else {
        await sock.sendMessage(from, {
          text: `🚫 *ENLACE PROHIBIDO*\n\n@${sender.split('@')[0].split(':')[0]}, has vuelto a enviar un enlace de WhatsApp.\n\n⛔ Segunda advertencia: serás eliminado del grupo.`,
          mentions: [sender]
        });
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

  // Los modos limitan el uso de comandos, pero nunca detienen las
  // protecciones automáticas que analizan mensajes del grupo.
  // AntiLink, AntiLink2, AntiSpam, mute, filtros y moderación siguen activos
  // aunque el bot esté en Admin, Global Off o Off para ese grupo.
  const comandosDesbloqueoGrupo = ['desbangp', 'desbang', 'desban', 'unban'];
  if (isBanGp && !(isOwner && comandosDesbloqueoGrupo.includes(comando))) return;
  if (isCmd) {
    if (isModoAdmin && !isGroupAdmins && !isOwner && !['actualizar','update','upgrade','dolar','bcv','euro','usdt','canal','canales','link','enlace'].includes(comando)) return;
    if (!botActivo && !isOwner && !['actualizar','update','upgrade','canal','canales'].includes(comando)) return;
    if (isGroup && !grupoActivo && !['bot','canal','canales'].includes(comando)) return;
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
        await enviar(`⚠️ *𝐀𝐃𝐕𝐄𝐑𝐓𝐄𝐍𝐂𝐈𝐀*\n\n@${sender.split('@')[0]}, cuida tu lenguaje.\n*Advertencias: ${formatoNumeroVE(siguiente, 0)}/3*`, { mentions: [sender] });
      }
    }
  }


  // ===================== ACTUALIZACIÓN SEGURA DESDE GITHUB =====================
  async function actualizarDesdeGitHub() {
    const cwd = process.cwd();
    const os = require('os');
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
      'settings/Grupo', 'settings/cache', 'settings/settings.json', 'settings/estadoBot.json',
      'session', '.env', 'README.md', '.esdeath-update-commit', '.esdeath-update-pending-commit', '.esdeath-restart-notice.json', '.esdeath-dependencies-hash',
    ]);
    let lockFd = null;
    let lockAcquired = false;
    let backupCreated = false;
    let cambiosAplicados = false;
    let recuperacionExitosa = false;
    let recuperacionIntentada = false;
    let reinicioProgramado = false;
    let dependenciasCambiaron = false;
    let dependenciasHashRemoto = '';
    let helpersCambiaron = false;
    let nodeModulesBackupPath = null;
    let nodeModulesBackedUp = false;
    let animacionTimer = null;
    let mensajeCarga = null;
    let frameCarga = 0;
    let editandoCarga = false;
    let textoCargaActual = '🔎 *BUSCANDO NUEVAS ACTUALIZACIONES*';
    let inicioBusqueda = 0;
    const inicioComprobacion = Date.now();
    const esperar = (ms) => new Promise(resolve => setTimeout(resolve, ms));
    const esperarMinimoAnimacion = async () => {
      const inicio = inicioBusqueda || inicioComprobacion;
      const restante = 5000 - (Date.now() - inicio);
      if (restante > 0) await esperar(restante);
    };
    const ejecutarComando = (comando, argumentos, opciones = {}) => new Promise((resolve, reject) => {
      const proceso = spawn(comando, argumentos, { cwd: opciones.cwd || cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      let finalizado = false;
      const timeout = opciones.timeout ? setTimeout(() => { proceso.kill('SIGTERM'); setTimeout(() => proceso.kill('SIGKILL'), 1500).unref?.(); }, opciones.timeout) : null;
      // Nunca acumular la salida completa de Git/tar: en alojamientos pequeños
      // los buffers de diagnóstico también forman parte del límite de memoria.
      proceso.stdout.on('data', dato => { if (stdout.length < 16000) stdout += dato.toString().slice(0, 16000 - stdout.length); });
      proceso.stderr.on('data', dato => { if (stderr.length < 16000) stderr += dato.toString().slice(0, 16000 - stderr.length); });
      proceso.once('error', error => { if (finalizado) return; finalizado = true; if (timeout) clearTimeout(timeout); reject(error); });
      proceso.once('close', codigo => { if (finalizado) return; finalizado = true; if (timeout) clearTimeout(timeout); if (codigo === 0) resolve({ stdout, stderr }); else reject(new Error(`${comando} terminó con código ${codigo}: ${(stderr || stdout).slice(-3000)}`)); });
    });
    const framesCarga = ['░░░░░░░░░░░░░░░░░░', '████░░░░░░░░░░░░░░', '████████░░░░░░░░░░', '████████████░░░░░░', '████████████████████', '░░░░░░░░░░░░░░░░░░'];
    const textoCarga = () => textoCargaActual + '\n\n' + framesCarga[frameCarga % framesCarga.length];
    const editarCarga = async () => {
      if (!mensajeCarga || editandoCarga) return;
      editandoCarga = true;
      try { await sock.sendMessage(from, { text: textoCarga(), edit: mensajeCarga.key }); ultimoCambioEstado = Date.now(); } catch {}
      finally { editandoCarga = false; }
    };
    const detenerAnimacionCarga = async () => {
      if (animacionTimer) { clearInterval(animacionTimer); animacionTimer = null; }
      while (editandoCarga) await new Promise(resolve => setTimeout(resolve, 40));
    };
    const tiempoMinimoEstado = 5000;
    let ultimoCambioEstado = 0;
    const editarMensajeCarga = async (texto) => {
      await detenerAnimacionCarga();
      if (!mensajeCarga?.key) throw new Error('No se pudo conservar el mensaje de estado de la actualización.');
      const restanteEstado = tiempoMinimoEstado - (Date.now() - ultimoCambioEstado);
      if (ultimoCambioEstado && restanteEstado > 0) await esperar(restanteEstado);
      await sock.sendMessage(from, { text: texto, edit: mensajeCarga.key });
      ultimoCambioEstado = Date.now();
    };

    const esRutaPreservada = (rel) => [...preservar].some(item => rel === item || rel.startsWith(item + path.sep));
    // Respaldar únicamente archivos que .update va a reemplazar; los datos locales
    // protegidos no se duplican en /tmp ni aumentan innecesariamente el uso de disco.
    const copiarRespaldoActualizable = (origen, destino, relBase = '') => {
      fs.mkdirSync(destino, { recursive: true });
      for (const entrada of fs.readdirSync(origen, { withFileTypes: true })) {
        const rel = relBase ? path.join(relBase, entrada.name) : entrada.name;
        if (entrada.name === 'node_modules' || entrada.name === '.esdeath-update.lock' ||
            esRutaPreservada(rel)) continue;
        const origenArchivo = path.join(origen, entrada.name);
        const destinoArchivo = path.join(destino, entrada.name);
        if (entrada.isDirectory()) {
          fs.mkdirSync(destinoArchivo, { recursive: true });
          copiarRespaldoActualizable(origenArchivo, destinoArchivo, rel);
        } else {
          fs.cpSync(origenArchivo, destinoArchivo, { force: true, dereference: false });
        }
      }
    };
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
        if (nombre === 'node_modules' || nombre === '.esdeath-update.lock' || nombre === 'session' || nombre === '.env' || nombre === 'README.md' || nombre === '.esdeath-update-commit' || nombre === '.esdeath-update-pending-commit' || nombre === '.esdeath-restart-notice.json' || nombre === '.esdeath-dependencies-hash') continue;
        if (nombre === 'settings') {
          const settingsDir = path.join(cwd, 'settings');
          if (!fs.existsSync(settingsDir)) continue;
          for (const elemento of fs.readdirSync(settingsDir)) {
            const ruta = path.join(settingsDir, elemento);
            if (elemento === 'settings.json' || elemento === 'estadoBot.json' || elemento === 'cache') continue;
            // Toda la carpeta de grupos contiene datos locales; no borrar
            // subcarpetas ni archivos, aunque no estén dentro de Json.
            if (elemento === 'Grupo') continue;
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
          if (rel === 'node_modules' || rel.startsWith('node_modules' + path.sep) || rel === '.git' || rel.startsWith('.git' + path.sep)) return false;
          if (esRutaPreservada(rel)) return false;
          return true;
        }
      });
    };
    const restaurarRespaldo = () => {
      if (!backupCreated) return;
      limpiarCodigoActual();
      copiarArbol(backupDir, cwd, new Set(['node_modules', '.esdeath-update.lock']));
      fs.rmSync(path.join(cwd, '.esdeath-update-pending-commit'), { force: true });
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

      globalThis.__ESDEATH_UPDATE_IN_PROGRESS = true;
      mensajeCarga = await sock.sendMessage(from, { text: textoCarga() }, { quoted: info });
      ultimoCambioEstado = Date.now();
      inicioBusqueda = Date.now();
      animacionTimer = setInterval(() => { frameCarga++; void editarCarga(); }, 5000);

      // Modo de mantenimiento prioritario: detener el trabajo activo, conservar
      // su descriptor junto con los pendientes y reservar el proceso para actualizar.
      const colaStickersUpdate = require('./fuction/sticker/processing-queue.cjs');
      const estadoColaInicial = colaStickersUpdate.prepararActualizacion();
      const estadoColaPersistida = colaStickersUpdate.obtenerEstadoCola();
      if (estadoColaPersistida.persistentes < estadoColaPersistida.enEspera + (estadoColaPersistida.procesando ? 1 : 0)) {
        throw new Error('Hay trabajos multimedia sin descriptor recuperable; se canceló la actualización para no perder solicitudes.');
      }
      // Detener FFmpeg/FFprobe del trabajo activo. La cola lo conserva y lo
      // reintentará después del reinicio mediante su recuperador persistente.
      const registroProcesos = require('./fuction/sticker/process-registry.cjs');
      const procesosMultimediaAntes = registroProcesos.obtenerCantidadProcesosActivos();
      const resultadoCierreProcesos = procesosMultimediaAntes
        ? await registroProcesos.cancelarProcesosActivos({ gracefulMs: 300, forceMs: 1200 })
        : { cancelados: 0, restantes: 0 };
      const procesosMultimediaCancelados = resultadoCierreProcesos.cancelados;
      if (resultadoCierreProcesos.restantes) throw new Error('Quedaron procesos multimedia activos; se canceló la actualización para no reemplazar archivos mientras siguen abiertos.');
      const trabajoActivoDetenido = await colaStickersUpdate.esperarTrabajoActivo(30000);
      if (!trabajoActivoDetenido) throw new Error('El trabajo multimedia no pudo detenerse de forma segura; la actualización se canceló y las solicitudes permanecen guardadas.');
      const estadoColaPersistidaFinal = colaStickersUpdate.obtenerEstadoCola();
      const resultadoCola = { cancelados: estadoColaInicial.procesando ? 1 : 0, conservados: estadoColaPersistidaFinal.enEspera };
      if (estadoColaPersistidaFinal.persistentes < estadoColaPersistidaFinal.enEspera) throw new Error('Hay trabajos pendientes sin descriptor persistente; se canceló la actualización para no perderlos.');
      for (const timer of antifalsosTimers.values()) clearInterval(timer);
      antifalsosTimers.clear();
      if (globalThis.__ESDEATH_STICKER_AUDIO_SELECTIONS instanceof Map) {
        for (const seleccion of globalThis.__ESDEATH_STICKER_AUDIO_SELECTIONS.values()) {
          if (seleccion?.timer) clearTimeout(seleccion.timer);
          if (seleccion?.path) { try { fs.rmSync(path.dirname(seleccion.path), { recursive: true, force: true }); } catch {} }
        }
        globalThis.__ESDEATH_STICKER_AUDIO_SELECTIONS.clear();
      }
      globalThis.__ESDEATH_AUDIO_PREPARING = false;
      if (typeof global.gc === 'function') global.gc();
      await new Promise(resolve => setImmediate(resolve));
      const memoriaAntesUpdate = process.memoryUsage().rss;
      console.log(`[UPDATE] Modo mantenimiento: ${resultadoCola.conservados} trabajos pendientes conservados en disco; FFmpeg/FFprobe residuales cerrados: ${procesosMultimediaCancelados}.`);
      if (actividadCache && actividadDirty) {
        guardarJsonSeguro(actividadPath, actividadCache);
        actividadDirty = false;
      }
      // Clon superficial del repositorio oficial: reduce transferencia y evita
      // cargar el historial completo. Git escribe directamente en disco.
      // Reintentar una vez ante cortes transitorios de red o respuestas
      // interrumpidas de GitHub. Cada intento usa un directorio limpio.
      let errorDescarga = null;
      for (let intentoDescarga = 1; intentoDescarga <= 2; intentoDescarga++) {
        try {
          fs.rmSync(checkoutDir, { recursive: true, force: true });
          await ejecutarComando('git', ['clone', '--depth', '1', '--branch', 'main',
            'https://github.com/GabrielVB26/Esdeath-BOT.git', checkoutDir], {
            cwd: tempRoot, timeout: 180000
          });
          errorDescarga = null;
          break;
        } catch (errorGit) {
          errorDescarga = errorGit;
          console.error(`[UPDATE] Falló la descarga de GitHub (intento ${intentoDescarga}/2):`, errorGit?.message || errorGit);
          if (intentoDescarga < 2) await esperar(2500);
        }
      }
      if (errorDescarga) {
        throw new Error(`No se pudo descargar el repositorio desde GitHub después de 2 intentos: ${errorDescarga.message || errorDescarga}`);
      }
      const remotoResultado = await ejecutarComando('git', ['rev-parse', 'HEAD'], {
        cwd: checkoutDir, timeout: 15000
      });
      const remoto = String(remotoResultado.stdout || '').trim();
      if (!/^[a-f0-9]{40}$/i.test(remoto)) throw new Error('Git no devolvió un identificador válido de la versión.');
      // Comparar el código auxiliar y el estado real de las dependencias.
      // Esto permite completar una actualización iniciada por una versión antigua
      // del actualizador, que no copiaba los helpers ni registraba el estado de npm.
      const hashManifiestos = directorio => {
        const crypto = require('node:crypto');
        const hash = crypto.createHash('sha256');
        for (const nombre of ['package.json', 'package-lock.json']) {
          const archivo = path.join(directorio, nombre);
          hash.update(nombre);
          hash.update(fs.existsSync(archivo) ? fs.readFileSync(archivo) : '<missing>');
        }
        return hash.digest('hex');
      };
      dependenciasHashRemoto = hashManifiestos(checkoutDir);
      let hashDependenciasInstaladas = '';
      try {
        hashDependenciasInstaladas = fs.readFileSync(path.join(cwd, '.esdeath-dependencies-hash'), 'utf8').trim();
      } catch {}
      dependenciasCambiaron =
        hashDependenciasInstaladas !== dependenciasHashRemoto ||
        !fs.existsSync(path.join(cwd, 'node_modules'));
      helpersCambiaron = [
        'esdeath-restart-manager.cjs',
        'esdeath-apply-restart-adapter.cjs',
        'esdeath-apply-update-flow.cjs'
      ].some(nombre => {
        const localPath = path.join(cwd, nombre);
        const remotoPath = path.join(checkoutDir, nombre);
        if (!fs.existsSync(localPath) || !fs.existsSync(remotoPath)) return fs.existsSync(localPath) !== fs.existsSync(remotoPath);
        return !fs.readFileSync(localPath).equals(fs.readFileSync(remotoPath));
      });
      if (!fs.existsSync(path.join(checkoutDir, 'package.json')) || !fs.existsSync(path.join(checkoutDir, 'index.js'))) {
        throw new Error('El paquete descargado no contiene una versión válida de Esdeath-BOT.');
      }
      let local = '';
      try { local = fs.readFileSync(path.join(cwd, '.esdeath-update-commit'), 'utf8').trim(); } catch {}
      if (local && local === remoto && !dependenciasCambiaron && !helpersCambiaron) {
        await esperarMinimoAnimacion();
        await editarMensajeCarga('☑️ *TODO ESTÁ ACTUALIZADO*\n\nYa tienes la versión más reciente del bot.');
        await esperar(5000);
        return;
      }

      await esperarMinimoAnimacion();
      await editarMensajeCarga('📦 *DESCARGA COMPLETADA Y VERIFICADA*\n\nLa nueva versión se descargó correctamente.');
      await esperar(1200);

      await editarMensajeCarga('🛡️ *PREPARANDO LA ACTUALIZACIÓN*\n\nEstoy creando el respaldo de los archivos que cambiarán...');
      await esperar(800);

      // Copia de seguridad del código y datos locales antes de reemplazar archivos.
      fs.mkdirSync(backupDir, { recursive: true });
      copiarRespaldoActualizable(cwd, backupDir);
      backupCreated = true;
      console.log('[UPDATE] Respaldo selectivo creado correctamente.');
      await editarMensajeCarga('⚙️ *ACTUALIZANDO EL BOT*\n\nAplicando los archivos de la nueva versión...');

      // Reemplazar el código desde el clon oficial sin tocar sesiones ni ajustes locales.
      globalThis.__ESDEATH_UPDATE_IN_PROGRESS = true;
      cambiosAplicados = true;
      limpiarCodigoActual();
      copiarCheckout();

      // .update descarga GitHub; reaplicamos el adaptador local para que el
      // reinicio unificado no desaparezca después de una actualización.
      const adaptadorReinicioPath = path.join(cwd, 'esdeath-apply-restart-adapter.cjs');
      delete require.cache[require.resolve(adaptadorReinicioPath)];
      require(adaptadorReinicioPath);

      await editarMensajeCarga('🔍 *VERIFICANDO LA ACTUALIZACIÓN*\n\nComprobando los archivos y la compatibilidad...');
      // No ejecutar instaladores ni pruebas pesadas durante la actualización activa.
      // Validar sintaxis del checkout y del index.js adaptado, sin crear otro Node.
      const vm = require('node:vm');
      const validarSintaxis = (directorio) => {
        for (const entrada of fs.readdirSync(directorio, { withFileTypes: true })) {
          if (entrada.name === 'node_modules' || entrada.name === '.git') continue;
          const archivo = path.join(directorio, entrada.name);
          if (entrada.isDirectory()) validarSintaxis(archivo);
          else if (entrada.isFile() && /\.(?:js|cjs)$/i.test(entrada.name)) {
            new vm.Script(fs.readFileSync(archivo, 'utf8'), { filename: archivo });
          }
        }
      };
      console.log('[UPDATE] Validando sintaxis del checkout descargado...');
      validarSintaxis(checkoutDir);
      // El adaptador modifica el index.js instalado; validar también la versión final.
      new vm.Script(fs.readFileSync(path.join(cwd, 'index.js'), 'utf8'), {
        filename: path.join(cwd, 'index.js')
      });
      console.log('[UPDATE] Ejecutando verificaciones específicas del actualizador...');
      require(path.join(cwd, 'scripts', 'check-release-sync.cjs'));
      require(path.join(cwd, 'scripts', 'check-update-restart.cjs'));
      require(path.join(cwd, 'scripts', 'check-update-flow-messages.cjs'));
      require(path.join(cwd, 'scripts', 'check-delall.cjs'));
      require(path.join(cwd, 'scripts', 'check-update-low-memory.cjs'));

      // npm solo se ejecuta si cambiaron los manifiestos. El node_modules anterior
      // se renombra para poder restaurarlo íntegramente si la instalación falla.
      if (dependenciasCambiaron) {
        const nodeModulesPath = path.join(cwd, 'node_modules');
        nodeModulesBackupPath = path.join(tempRoot, 'node_modules-backup');
        if (fs.existsSync(nodeModulesPath)) {
          fs.renameSync(nodeModulesPath, nodeModulesBackupPath);
          nodeModulesBackedUp = true;
        }
        try {
          console.log('[UPDATE] Cambiaron las dependencias; instalando la versión del repositorio.');
          await ejecutarComando('npm', [
            'install', '--omit=dev', '--no-audit', '--no-fund',
            '--prefer-offline', '--maxsockets=1'
          ], { cwd, timeout: 240000 });
        } catch (errorNpm) {
          fs.rmSync(nodeModulesPath, { recursive: true, force: true });
          if (nodeModulesBackedUp && fs.existsSync(nodeModulesBackupPath)) {
            fs.renameSync(nodeModulesBackupPath, nodeModulesPath);
            nodeModulesBackedUp = false;
          }
          throw new Error('No se pudieron sincronizar las dependencias; se restauraron las anteriores. ' + (errorNpm?.message || errorNpm));
        }
      }
      fs.writeFileSync(path.join(cwd, '.esdeath-update-pending-commit'), remoto + '\n', 'utf8');

      // Guardar el destino del aviso final: el nuevo proceso lo enviará solo
      // después de que Baileys confirme connection === 'open'.
      const avisoReinicioPath = path.join(cwd, '.esdeath-restart-notice.json');
      fs.writeFileSync(avisoReinicioPath, JSON.stringify({
        chat: from,
        messageKey: mensajeCarga.key,
        sendNewMessage: true,
        createdAt: new Date().toISOString(),
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
        text: '❄️ *ACTUALIZACIÓN COMPLETA*\n\n⚔️ Esdeath-BOT lista.'
      }), 'utf8');
      // Confirmar la instalación y dejar tiempo para leer el resultado.
      await editarMensajeCarga('📥 *ACTUALIZACIÓN INSTALADA CORRECTAMENTE*');
      await esperar(5000);
      // Detener y quitar la animación antes del reinicio real.
      // La confirmación de funcionamiento llegará en un mensaje nuevo al reconectar.
      await detenerAnimacionCarga();
      await editarMensajeCarga('♻️ *REINICIANDO EL BOT*');
      if (nodeModulesBackedUp && nodeModulesBackupPath) {
        fs.rmSync(nodeModulesBackupPath, { recursive: true, force: true });
        nodeModulesBackedUp = false;
      }

      // El destino de la confirmación final queda guardado antes de reiniciar.
      // El proceso nuevo la enviará en este mismo grupo tras reconectar WhatsApp.
      reinicioProgramado = true;
    } catch (e) {
      globalThis.__ESDEATH_IGNORE_INDEX_RELOAD_UNTIL = Date.now() + 60000;
      await esperarMinimoAnimacion();
      console.error('[UPDATE] Error:', e?.stack || e);
      if (nodeModulesBackedUp && nodeModulesBackupPath && fs.existsSync(nodeModulesBackupPath)) {
        try {
          fs.rmSync(path.join(cwd, 'node_modules'), { recursive: true, force: true });
          fs.renameSync(nodeModulesBackupPath, path.join(cwd, 'node_modules'));
          nodeModulesBackedUp = false;
          console.log('[UPDATE] Dependencias anteriores restauradas.');
        } catch (errorDependencias) {
          console.error('[UPDATE] No se pudieron restaurar las dependencias anteriores:', errorDependencias?.stack || errorDependencias);
        }
      }
      if (backupCreated && cambiosAplicados) {
        recuperacionIntentada = true;
        try {
          restaurarRespaldo();
          // Las dependencias no se modifican durante una actualización en caliente;
          // restaurar archivos no requiere reinstalar paquetes.
          recuperacionExitosa = true;
          globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false;
        } catch (rollbackError) {
          console.error('[UPDATE] También falló la recuperación:', rollbackError?.stack || rollbackError);
        }
      }
      await detenerAnimacionCarga();
      if (!reinicioProgramado) {
        try { fs.rmSync(path.join(cwd, '.esdeath-restart-notice.json'), { force: true }); } catch {}
        try { fs.rmSync(path.join(cwd, '.esdeath-update-pending-commit'), { force: true }); } catch {}
      }
      let errorText = '❌ *NO SE PUDO COMPLETAR LA ACTUALIZACIÓN*\n\n📋 Motivo: ' + (e?.message || 'Error desconocido.');
      if (recuperacionExitosa) {
        errorText += '\n\n✅ Se restauró la versión anterior. El bot continuará funcionando con ella.';
      } else if (recuperacionIntentada) {
        errorText += '\n\n⚠️ También falló la restauración automática. Revisa los registros antes de realizar otros cambios.';
      } else {
        errorText += '\n\nℹ️ No se modificaron los archivos del bot.';
      }
      if (mensajeCarga?.key) { try { const restanteEstado = tiempoMinimoEstado - (Date.now() - ultimoCambioEstado); if (ultimoCambioEstado && restanteEstado > 0) await esperar(restanteEstado); await sock.sendMessage(from, { text: errorText, edit: mensajeCarga.key }); ultimoCambioEstado = Date.now(); } catch (errorEdicion) { console.error('[UPDATE] No se pudo editar el mensaje de estado:', errorEdicion?.message || errorEdicion); } } else await enviar(errorText);
    } finally {
      if (animacionTimer) clearInterval(animacionTimer);
      try { if (lockFd !== null) fs.closeSync(lockFd); } catch {}
      if (lockAcquired) { try { fs.rmSync(lockPath, { force: true }); } catch {} }
      try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
      if (!reinicioProgramado) {
        globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false;
        try { require('./fuction/sticker/processing-queue.cjs').reanudarColaSticker(); } catch {}
        // Si la actualización falla o no hay cambios, recuperar los ciclos
        // horarios que se detuvieron al entrar en mantenimiento.
        try {
          const gruposActivos = await sock.groupFetchAllParticipating();
          for (const jid of Object.keys(gruposActivos || {})) {
            if (jid.endsWith('@g.us') && antifalsosActivo(jid)) asegurarAntiFalsosProgramado(jid);
          }
        } catch (errorAntiFalsos) {
          console.log('[ANTIFALSOS] No se pudieron reanudar todos los temporizadores tras la actualización:', errorAntiFalsos?.message || errorAntiFalsos);
        }
      }
    }

    // Registrar qué manifiestos quedaron instalados solo después de confirmar
    // que el código nuevo está listo para reiniciar. Si hubo rollback, no se marca.
    if (reinicioProgramado && dependenciasCambiaron) {
      try {
                fs.writeFileSync(path.join(cwd, '.esdeath-dependencies-hash'), dependenciasHashRemoto + '\n', 'utf8');
      } catch (errorHash) {
        console.error('[UPDATE] No se pudo guardar el estado de dependencias:', errorHash?.message || errorHash);
      }
    }

    // Se ejecuta después de limpiar los recursos de actualización. En Termux,
    // execve sustituye el proceso actual; en Bot-Hosting se conserva la API.
    if (reinicioProgramado) {
      const resultadoReinicio = await solicitarReinicioEsdeath();
      if (!resultadoReinicio.ok) {
        reinicioProgramado = false;
        globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false;
        try { require('./fuction/sticker/processing-queue.cjs').reanudarColaSticker(); } catch {}
        const avisoReinicioPath = path.join(cwd, '.esdeath-restart-notice.json');
        if (!resultadoReinicio.keepNotice) fs.rmSync(avisoReinicioPath, { force: true });
        const detalle = resultadoReinicio.error || 'El servidor no confirmó el reinicio.';
        const textoError = resultadoReinicio.uncertain
          ? '⚠️ Actualización aplicada correctamente.\n\n❌ No se pudo confirmar el reinicio del servidor.\n\n📋 Motivo: ' + detalle + '\n\nComprueba el estado del bot antes de reiniciarlo manualmente.'
          : '⚠️ Actualización aplicada correctamente.\n\n❌ El servidor no pudo reiniciar el bot.\n\n📋 Motivo: ' + detalle + '\n\nReinicia el bot manualmente desde el panel.';
        try { await sock.sendMessage(from, { text: textoError }); } catch (errorEdicion) { console.error('[UPDATE] No se pudo enviar el resultado del reinicio:', errorEdicion?.message || errorEdicion); }
      } else if (resultadoReinicio.pending) {
        const desbloquearActualizacion = setTimeout(() => {
          globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false;
          try { require('./fuction/sticker/processing-queue.cjs').reanudarColaSticker(); } catch {}
        }, 60000);
        desbloquearActualizacion.unref?.();
        // El mensaje ya informa que el bot se reiniciará; no se envía otro.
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
  'opinar', 'doxear', 'dolar', 'bcv', 'euro', 'usdt', 'calcular', 'noticias', 'editwelcome', 'saudio', 'audio', 'tomp3', 'tomp4', 'canal', 'canales', 'salbot', 'link', 'enlace', 'serbot', 'code', 'repositorio', 'update', 'actualizar', 'upgrade', 'seradmin', 'noseradmin', 'banuser', 'desbanuser', 'antispam', 'advertenciasall', 'reiniciaradvertenciasall', 'del', 'delall', 'abrir', 'cerrar', 'menu', 'help', 'bot', 'botglobal', 'reiniciar', 'infobot', 'ping', 'pin', 'entra', 'welcome', 'bienvenida', 'bang', 'bangp', 'desbangp', 'desbang', 'desban', 'unban', 'invocar', 'top', 'rank', 'autoaceptar', 'autoapprove', 'fantasmas', 'ghosts', 'ejecutarfantasmas', 'purga', 'banall', 'anuncio', 'modoadmin', 'etiquetar', 'notify', 'kick', 'ban', 'antilink', 'antilink2', 'tag', 'fuente', 'font', 'toimg', 's', 's2', 'sticker', 'palabras', 'filtro', 'wordfilter', 'mute', 'silenciar', 'unmute', 'desmute', 'desilenciar', 'promote', 'promover', 'demote', 'degradar', 'antifalsos', 'antifake', 'advertir', 'warn', 'advertencias', 'warnings', 'quitaradvertencia', 'delwarn', 'reiniciaradvertencias', 'resetwarn', 'agregarpalabra', 'addword', 'eliminarpalabra', 'delword', 'listaofensivas', 'filterwords'
]);
if (comando && !COMANDOS_ESDEATH_PERMITIDOS.has(comando)) return;

switch(comando) {

// Buzón público de opiniones y reportes.
case 'opinar': {
  return enviar(`❄️ *OPINA SOBRE ESDEATH-BOT*

Comparte tus ideas, sugerencias, comentarios o reporta errores aquí:

https://whispermeter.com/feedback/5JZU4AOE67

❤️ ¡Tu opinión nos ayuda a mejorar!`);
}
break;

// Simulación recreativa: no consulta ni revela datos reales del objetivo.
case 'doxear': {
  if (!isGroup) return enviar('Este comando solo funciona en grupos.');
  const objetivo = obtenerObjetivo(info, null, groupMembers);
  if (!esObjetivoValido(objetivo)) return enviar('Menciona a un usuario o responde a su mensaje.');

  const framesDoxeo = [
    '░░░░░░░░░░░░░░░░░░',
    '████░░░░░░░░░░░░░░',
    '████████░░░░░░░░░░',
    '████████████░░░░░░',
    '████████████████████',
    '░░░░░░░░░░░░░░░░░░'
  ];
  const tituloDoxeo = '*INICIANDO DOXEO*';
  let frameDoxeo = 0;
  let editandoDoxeo = false;
  const mensajeDoxeo = await sock.sendMessage(
    from,
    { text: tituloDoxeo + '\n\n' + framesDoxeo[frameDoxeo] }
  );
  const animacionDoxeo = setInterval(() => {
    if (editandoDoxeo) return;
    frameDoxeo = (frameDoxeo + 1) % framesDoxeo.length;
    editandoDoxeo = true;
    void sock.sendMessage(from, {
      text: tituloDoxeo + '\n\n' + framesDoxeo[frameDoxeo],
      edit: mensajeDoxeo.key
    }).catch(error => {
      console.error('[DOXEO] No se pudo actualizar la animación:', error?.message || error);
    }).finally(() => {
      editandoDoxeo = false;
    });
  }, 850);

  try {
    await new Promise(resolve => setTimeout(resolve, 5000));
  } finally {
    clearInterval(animacionDoxeo);
    while (editandoDoxeo) await new Promise(resolve => setTimeout(resolve, 40));
  }

  const aleatorio = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  const elegir = valores => valores[aleatorio(0, valores.length - 1)];
  const miembroObjetivo = groupMembers.find(p => p?.id === objetivo || p?.lid === objetivo);
  const numeroObjetivo = obtenerNumeroRealAntifalsos([
    objetivo,
    miembroObjetivo?.phoneNumber,
    miembroObjetivo?.id
  ]) || '';
  const codigosPais = [
    ['593', 'Ecuador'], ['591', 'Bolivia'], ['595', 'Paraguay'], ['598', 'Uruguay'],
    ['58', 'Venezuela'], ['57', 'Colombia'], ['55', 'Brasil'], ['54', 'Argentina'],
    ['56', 'Chile'], ['52', 'México'], ['51', 'Perú'], ['34', 'España'],
    ['81', 'Japón'], ['44', 'Reino Unido'], ['33', 'Francia'], ['49', 'Alemania'],
    ['1', 'Estados Unidos/Canadá']
  ];
  const codigoPais = codigosPais.find(([codigo]) => numeroObjetivo.startsWith(codigo));
  const pais = codigoPais?.[1] || 'No disponible';
  const telefono = codigoPais && numeroObjetivo
    ? '+' + codigoPais[0] + ' ' + '•'.repeat(Math.max(3, numeroObjetivo.length - codigoPais[0].length - 3))
      + numeroObjetivo.slice(-3)
    : 'No disponible';
  const latitud = (Math.random() * 180 - 90).toFixed(4);
  const longitud = (Math.random() * 360 - 180).toFixed(4);
  const coordenadas = Math.abs(Number(latitud)).toFixed(4) + '° ' + (Number(latitud) >= 0 ? 'N' : 'S')
    + ', ' + Math.abs(Number(longitud)).toFixed(4) + '° ' + (Number(longitud) >= 0 ? 'E' : 'O');
  const ipv4 = '198.51.100.' + aleatorio(1, 254);
  const ipv6 = '2001:db8:' + aleatorio(0, 65535).toString(16) + ':'
    + aleatorio(0, 65535).toString(16) + '::'
    + aleatorio(0, 65535).toString(16) + ':'
    + aleatorio(0, 65535).toString(16);
  const puertaEnlace = '192.0.2.' + aleatorio(1, 254);
  const dns = '203.0.113.' + aleatorio(1, 254);
  const mac = '02:' + Array.from({ length: 5 }, () => aleatorio(0, 255).toString(16).padStart(2, '0')).join(':').toUpperCase();
  const puertosDisponibles = [53, 80, 443, 3000, 5222, 8080, 8443, 8888];
  const puertos = [];
  while (puertos.length < 3) {
    const puerto = elegir(puertosDisponibles);
    if (!puertos.includes(puerto)) puertos.push(puerto);
  }
  puertos.sort((a, b) => a - b);
  const saltos = aleatorio(3, 9);
  const etiquetaObjetivo = objetivo.split('@')[0].split(':')[0];

  const reporte = [
    '*DOXEO COMPLETADO*',
    '',
    'Objetivo: @' + etiquetaObjetivo,
    'Estado: Conexión establecida',
    'IPv4: ' + ipv4,
    'IPv6: ' + ipv6,
    'País: ' + pais,
    'Coordenadas aprox.: ' + coordenadas,
    'Teléfono vinculado: ' + telefono,
    'Puerta de enlace: ' + puertaEnlace,
    'DNS primario: ' + dns,
    'Puertos: ' + puertos.join(', '),
    'MAC: ' + mac,
    'Saltos de red: ' + saltos + ' nodos',
    '',
    'Estado del análisis: COMPLETADO'
  ].join('\n');

  await sock.sendMessage(from, { text: reporte, mentions: [objetivo] });
}
break;

// Comandos públicos para compartir las redes oficiales y el repositorio.
case 'canal': case 'canales': {
  return enviar(`╭─〔 ❄️ *ESDEATH-BOT* 〕
│
│ ❄️ *¡Síguenos!*
│
│ Encuentra nuestras redes.
│
│ Canales y comunidades.
│
│ Todo en un solo lugar.
│
╰────────────────────

🔗 https://linktr.ee/venebots_oficial`);
}
break;

// Comandos públicos para compartir el proyecto.
case 'serbot': case 'code': case 'repositorio': {
  return enviar(`╭─〔 ❄️ *ESDEATH-BOT* 〕
│
│ 💻 *REPOSITORIO OFICIAL*
│
│ ¿Quieres instalar el bot?
│
│ Visita nuestro repositorio.
│ Usa los comandos de Termux.
│ ¡Disfruta de Esdeath-BOT!
│
│ ⭐ ¡Déjanos tu estrella!
│
╰────────────────────
🔗 https://linktr.ee/venebots_oficial`);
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

// Tasas de Venezuela: datos públicos con caché de 60 segundos.
case 'dolar': case 'bcv': case 'euro': case 'usdt': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  const amountRaw = String(args[0] || '');
  const amount = (comando === 'dolar' && !amountRaw) ? 1 : (amountRaw ? parseNumeroVE(amountRaw) : 1);
  if (!Number.isFinite(amount) || amount <= 0) return enviar('⚠️ Indica una cantidad válida. Ejemplo: *.bcv 25*');
  try {
    let cache = globalThis.__ESDEATH_RATES_CACHE;
    if (!cache || Date.now() - cache.at > 60_000) {
      const response = await fetch('https://tasabcvhoy.com/wp-json/tasa/v1/latest', { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!data?.rates) throw new Error('Respuesta de tasas incompleta');
      cache = { at: Date.now(), data };
      globalThis.__ESDEATH_RATES_CACHE = cache;
    }
    const rates = cache.data.rates;
    const getRate = key => Number(rates?.[key]?.rate);
    const usd = getRate('bcv_usd'), eur = getRate('bcv_eur'), binance = getRate('binance');
    const fmt = n => Number(n).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const fechaBase = new Date(cache.at);
    const fechaDia = fechaBase.toLocaleDateString('es-VE', { timeZone: 'America/Caracas', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const fechaHora = fechaBase.toLocaleTimeString('es-VE', { timeZone: 'America/Caracas', hour: 'numeric', minute: '2-digit', hour12: true });
    const fechaBonita = `${fechaDia.charAt(0).toLocaleUpperCase('es') + fechaDia.slice(1)} · ${fechaHora}`;
    const plantillas = {
      dolar: { rate: usd, title: 'DÓLAR BCV', unit: 'USD', emoji: '🇺🇸' },
      bcv: { rate: usd, title: 'DÓLAR BCV', unit: 'USD', emoji: '🇺🇸' },
      euro: { rate: eur, title: 'EURO BCV', unit: 'EUR', emoji: '🇪🇺' },
      usdt: { rate: binance, title: 'USDT BINANCE', unit: 'USDT', emoji: '🟡' }
    };
    const tarjeta = (item, cantidad = 1, mostrarAyuda = false) => {
      if (!Number.isFinite(item.rate) || item.rate <= 0) return `${item.emoji} *${item.title}*\n\n⚠️ Tasa no disponible.`;
      const total = item.rate * cantidad;
      return `${item.emoji} *${item.title}*\n\n🇻🇪 ${fmt(cantidad)} ${item.unit} = *${fmt(total)} Bs.*\n\n🕒 ${fechaBonita}${mostrarAyuda ? `\n\nPara calcular otra cantidad, usa: *.${comando} 5*` : ''}`;
    };
    if (comando === 'dolar' && !amountRaw) {
      const tasa = item => Number.isFinite(item.rate) && item.rate > 0 ? `Bs. ${fmt(item.rate)}` : 'No disponible';
      const fechaCorta = fechaBase.toLocaleDateString('es-VE', { timeZone: 'America/Caracas', day: '2-digit', month: '2-digit', year: 'numeric' });
      return enviar(`╭─〔 💵 *TASAS* 〕\n│ 🇺🇸 Dólar BCV: ${tasa(plantillas.bcv)}\n│ 🇪🇺 Euro BCV: ${tasa(plantillas.euro)}\n│ 🟡 USDT Binance: ${tasa(plantillas.usdt)}\n│\n│ 🕒 Actualizado: ${fechaCorta}\n╰────────────\n\n❄️ *Comandos:*\n.bcv <cantidad>\n.euro <cantidad>\n.usdt <cantidad>`);
    }
    return enviar(tarjeta(plantillas[comando], amount, true));
  } catch (e) {
    console.error(`[ESDEATH/${comando.toUpperCase()}]`, e?.message || e);
    return enviar('⚠️ No pude consultar las tasas en este momento. Inténtalo nuevamente más tarde.');
  }
}
break;

case 'calcular': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  const expresion = args.join(' ').trim();
  const numeroVE = '[+-]?(?:\\d{1,3}(?:\\.\\d{3})+|\\d+)(?:,\\d+)?';
  const match = expresion.match(new RegExp(`^(${numeroVE})\\s*([+x/\\-])\\s*(${numeroVE})$`, 'i'));
  if (!match) return enviar('🧮 Usa una operación básica. Ejemplos:\n.calcular 1.500 + 2.000\n.calcular 12,5 x 8\n.calcular 20 / 4');
  const a = parseNumeroVE(match[1]), op = match[2].toLowerCase(), b = parseNumeroVE(match[3]);
  if (op === '/' && b === 0) return enviar('⚠️ No se puede dividir entre cero.');
  const result = op === '+' ? a + b : op === '-' ? a - b : op === 'x' ? a * b : a / b;
  const fmt = n => Number(n).toLocaleString('es-VE', { maximumFractionDigits: 8 });
  return enviar(`🧮 *CALCULADORA*\n\n${fmt(a)} ${op} ${fmt(b)} = *${fmt(result)}*`);
}
break;

case 'noticias': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  const archivoNoticiasDiarias = './settings/Grupo/Json/noticias_diarias.json';
  const diaCaracas = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const estadoNoticias = cargarJsonSimple(archivoNoticiasDiarias, { groups: {} });
  if (estadoNoticias.groups?.[from] === diaCaracas) {
    return enviar('📰 *RESUMEN DIARIO*\n\nEste grupo ya recibió sus noticias de hoy.\n\n❄️ Vuelve mañana para consultar la próxima edición.');
  }
  if (globalThis.__ESDEATH_NEWS_LOCKS?.has(from)) return enviar('⏳ Estoy preparando las noticias para este grupo. Espera un momento.');
  globalThis.__ESDEATH_NEWS_LOCKS ||= new Set();
  globalThis.__ESDEATH_NEWS_LOCKS.add(from);
  try {
    const feeds = [
      'https://news.google.com/rss/search?q=Venezuela+cuando:1d&hl=es-419&gl=VE&ceid=VE:es-419',
      'https://news.google.com/rss?hl=es-419&gl=US&ceid=US:es-419'
    ];
    const decodificar = texto => {
      let limpio = String(texto || '').replace(/<!\[CDATA\[|\]\]>/g, '');
      for (let i = 0; i < 3; i++) {
        limpio = limpio
          .replace(/&nbsp;|&#160;|&#x0*a0;/gi, '  ')
          .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
          .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
          .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
          .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
          .replace(/&amp;/gi, '&');
      }
      return limpio.replace(/<[^>]*>/g, ' ').replace(/[\t\r\n]+/g, ' ').trim();
    };
    const normalizarTexto = texto => String(texto || '').toLocaleLowerCase('es')
      .normalize('NFD').replace(/\p{Diacritic}/gu, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const quitarPrefijo = (texto, prefijo) => {
      const original = String(texto || '').trim();
      const buscado = String(prefijo || '').trim();
      if (!original || !buscado) return original;
      if (normalizarTexto(original.slice(0, buscado.length)) !== normalizarTexto(buscado)) return original;
      const siguiente = original.charAt(buscado.length);
      if (siguiente && /[\p{L}\p{N}]/u.test(siguiente)) return original;
      return original.slice(buscado.length).replace(/^[\s\-–—:|·.,;]+/, '').trim();
    };
    const limpiarResumen = (resumenOriginal, tituloOriginal, fuenteOriginal) => {
      // Google Noticias puede concatenar varios resultados dentro de una descripción.
      // Los dobles espacios de &nbsp;&nbsp; separan esos fragmentos.
      const partes = String(resumenOriginal || '').split(/\s{2,}/).map(x => x.trim()).filter(Boolean);
      let resumen = partes[0] || '';
      resumen = quitarPrefijo(resumen, tituloOriginal);
      resumen = quitarPrefijo(resumen, fuenteOriginal);
      resumen = resumen.replace(/\s+/g, ' ').trim();
      resumen = resumen.replace(/ver más títulos y perspectivas en google noticias\.?$/i, '').trim();
      const normalizado = normalizarTexto(resumen);
      if (!resumen || normalizado === normalizarTexto(tituloOriginal) ||
          normalizado === normalizarTexto(fuenteOriginal) ||
          normalizado.startsWith(normalizarTexto(fuenteOriginal) + ' ')) return '';
      return resumen;
    };
    const limpiarTitular = (tituloOriginal, fuenteOriginal) => {
      let titulo = String(tituloOriginal || '').trim();
      const fuente = String(fuenteOriginal || '').trim();
      if (fuente && normalizarTexto(titulo.slice(-fuente.length)) === normalizarTexto(fuente)) {
        titulo = titulo.slice(0, -fuente.length).replace(/[\s\-–—:|·.,]+$/, '').trim();
      }
      return titulo;
    };
    const resultados = [];
    for (const url of feeds) {
      const r = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'Esdeath-BOT/1.0' } });
      if (!r.ok) continue;
      const xml = await r.text();
      for (const item of xml.match(/<item>[\s\S]*?<\/item>/gi) || []) {
        const get = tag => decodificar((item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i')) || [,''])[1]);
        const source = get('source') || 'Fuente no identificada';
        const title = limpiarTitular(get('title'), source);
        const summary = limpiarResumen(get('description'), title, source).slice(0, 220);
        const pubDate = Date.parse(get('pubDate'));
        const age = Number.isFinite(pubDate) ? Date.now() - pubDate : Infinity;
        if (!title || age > 36 * 3600_000 || age < -5 * 60_000) continue;
        const t = title.toLocaleLowerCase('es').normalize('NFD').replace(/\p{Diacritic}/gu, '');
        let score = 0;
        const grupos = [
          [/estado de emergencia|declaratoria de emergencia|catastrofe|colapso|crisis humanitaria|desastre natural|alerta nacional/, 6],
          [/terremoto|sismo|huracan|inundacion|incendio forestal|epidemia|pandemia|guerra|conflicto armado|ataque/, 5],
          [/presidente|gobierno|eleccion|electoral|congreso|parlamento|corte suprema|constitucional|onu|union europea|sanciones|tratado/, 3],
          [/economia|inflacion|petroleo|energia|combustible|banco central|deuda|default|desempleo|migracion|frontera/, 2],
          [/venezuela|internacional|mundial|nacional|acuerdo|investigacion|detenido|renuncia|dimision|reforma/, 1]
        ];
        for (const [regex, puntos] of grupos) if (regex.test(t)) score += puntos;
        if (/opinion|columna|horoscopo|receta|famosos|viral|curiosidad|entretenimiento|resultado deportivo|fichaje|partido de futbol/.test(t)) score -= 5;
        if (Number.isFinite(pubDate)) score += Math.max(0, 1 - age / (36 * 3600_000));
        if (score > 0) resultados.push({ title, summary, source, pubDate, score });
      }
    }
    const agrupadas = new Map();
    for (const noticia of resultados) {
      const clave = noticia.title.toLocaleLowerCase('es').replace(/\s+-\s+[^-]+$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      const previa = agrupadas.get(clave);
      if (!previa) agrupadas.set(clave, { ...noticia, fuentes: new Set([noticia.source]) });
      else {
        previa.fuentes.add(noticia.source);
        if (noticia.score > previa.score) Object.assign(previa, { title: noticia.title, summary: noticia.summary || previa.summary, pubDate: noticia.pubDate || previa.pubDate, score: noticia.score });
      }
    }
    const unique = [...agrupadas.values()].map(x => ({ ...x, score: x.score + Math.min(2, x.fuentes.size - 1) * 1.5 }))
      .sort((a,b) => b.score - a.score || (b.pubDate || 0) - (a.pubDate || 0)).slice(0, 5);
    if (!unique.length) {
      await enviar('📰 *NOTICIAS DE HOY*\n\nNo encontré noticias importantes recientes para esta edición.\n\n❄️ Vuelve mañana para consultar la próxima edición.');
      estadoNoticias.groups ||= {};
      estadoNoticias.groups[from] = diaCaracas;
      guardarJsonSimple(archivoNoticiasDiarias, estadoNoticias);
      return;
    }
    const fechaEdicion = new Date().toLocaleDateString('es-VE', { timeZone: 'America/Caracas', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const bloques = unique.map((x, i) => {
      const titulo = String(x.title || '').trim();
      const resumen = String(x.summary || '').trim();
      const fuentes = [...x.fuentes].slice(0, 2).join(' · ');
      return [
        `*${String(i + 1).padStart(2, '0')} · ${titulo}*`,
        resumen ? `\n📝 ${resumen}` : '',
        `\n_🗞️ ${fuentes}_`
      ].filter(Boolean).join('\n');
    });
    const mensaje = `📰 *ESDEATH-BOT | NOTICIAS*
📅 ${fechaEdicion.charAt(0).toLocaleUpperCase('es') + fechaEdicion.slice(1)}

${bloques.join('\n\n')}

❄️ _Edición diaria · Máximo 5 noticias_`;
    await enviar(mensaje);
    estadoNoticias.groups ||= {};
    estadoNoticias.groups[from] = diaCaracas;
    guardarJsonSimple(archivoNoticiasDiarias, estadoNoticias);
  } catch (e) {
    console.error('[NOTICIAS]', e?.message || e);
    return enviar('⚠️ No pude preparar las noticias en este momento. Inténtalo nuevamente más tarde.');
  } finally {
    globalThis.__ESDEATH_NEWS_LOCKS.delete(from);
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

case 'delall': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);

  const objetivo = obtenerObjetivo(info, args[0], groupMembers);
  if (!esObjetivoValido(objetivo)) return enviar('⚠️ *Responde a un mensaje o etiqueta a un usuario.*');

  const ctx = info?.message?.extendedTextMessage?.contextInfo
    || info?.message?.contextInfo || null;
  const idAncla = ctx?.stanzaId ? String(ctx.stanzaId) : null;
  const registros = cargarRegistroDelAll(from);
  const coincidencias = registros.map((registro, indice) => ({ registro, indice }))
    .filter(({ registro }) => identidadesCoinciden(registro.identities, [objetivo]));

  let limite = registros.length - 1;
  if (idAncla) {
    const indiceAncla = registros.findIndex(registro =>
      registro.id === idAncla &&
      identidadesCoinciden(registro.identities, [objetivo])
    );
    if (indiceAncla < 0) {
      return enviar('⚠️ *No hay mensajes registrados desde ese mensaje hacia atrás.*');
    }
    limite = indiceAncla;
  }

  const pendientes = coincidencias
    .filter(({ indice }) => indice <= limite)
    .sort((a, b) => b.indice - a.indice);
  if (!pendientes.length) return enviar('⚠️ *No hay mensajes para limpiar.*');

  // Mensajes independientes: el aviso inicial permanece en el chat.
  await sock.sendMessage(from, { text: '🧹 *Limpiando mensajes...*' });
  const eliminados = new Set();
  for (const { registro } of pendientes) {
    try {
      await sock.sendMessage(from, {
        delete: {
          remoteJid: from,
          fromMe: false,
          id: registro.id,
          participant: registro.participant
        }
      });
      eliminados.add(registro.id);
    } catch (error) {
      console.log('[DELALL] No se pudo eliminar un mensaje:', error?.message || error);
    }
    await sleep(650);
  }

  if (eliminados.size) {
    const restantes = registros.filter(registro => !eliminados.has(registro.id));
    try { guardarRegistroDelAll(from, restantes); }
    catch (error) { console.log('[DELALL] No se pudo actualizar el registro:', error?.message || error); }
  }
  await sock.sendMessage(from, { text: '🧹 *Limpieza completa*' });
  return;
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
    try {
      await sock.sendMessage(from, { react: { text: '✅', key: info.key } });
    } catch (reactionError) {
      console.log('[DEL] No se pudo reaccionar al comando:', reactionError?.message || reactionError);
    }
    return;
  } catch (e) {
    return enviar('❌ No pude eliminar ese mensaje.');
  }
}
break;

case 'tag': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  let miembrosTag = groupMembers;
  if (!Array.isArray(miembrosTag) || !miembrosTag.length) {
    try { miembrosTag = (await sock.groupMetadata(from)).participants || []; }
    catch { return enviar('⚠️ No pude obtener la lista de miembros del grupo.'); }
  }
  const mencionesTag = [...new Set(miembrosTag
    .map(p => p?.id || p?.lid || p?.phoneNumber)
    .filter(j => typeof j === 'string' && j.includes('@')) )];
  if (!mencionesTag.length) return enviar('⚠️ No pude obtener las menciones del grupo.');
  const contextInfoTag={mentionedJid:mencionesTag};
  const ctxTag=info?.message?.extendedTextMessage?.contextInfo
    ||info?.message?.imageMessage?.contextInfo||info?.message?.videoMessage?.contextInfo
    ||info?.message?.documentMessage?.contextInfo||null;
  const quotedTag=ctxTag?.quotedMessage||null;
  if (q.trim()) {
    await sock.sendMessage(from,{text:q.trim(),contextInfo:contextInfoTag});
    return;
  }
  if (!quotedTag) return enviar('❄️ Usa .tag texto o responde a un mensaje.');
  const unwrapTag=message=>{
    let m=message;
    while(m&&(m.ephemeralMessage?.message||m.viewOnceMessage?.message||m.viewOnceMessageV2?.message||m.viewOnceMessageV2Extension?.message)){
      m=m.ephemeralMessage?.message||m.viewOnceMessage?.message||m.viewOnceMessageV2?.message||m.viewOnceMessageV2Extension?.message;
    }
    return m||{};
  };
  const quotedMessageTag=unwrapTag(quotedTag);
  const textTag=quotedMessageTag.conversation||quotedMessageTag.extendedTextMessage?.text;
  if(typeof textTag==='string'&&textTag.length){
    await sock.sendMessage(from,{text:textTag,contextInfo:contextInfoTag});
    return;
  }
  const mediaTypesTag=[['imageMessage','image'],['videoMessage','video'],['audioMessage','audio'],['stickerMessage','sticker'],['documentMessage','document']];
  const mediaEntryTag=mediaTypesTag.find(([key])=>quotedMessageTag[key]);
  if(!mediaEntryTag) return enviar('⚠️ Ese tipo de mensaje no se puede reenviar con .tag.');
  const [mediaKeyTag,mediaTypeTag]=mediaEntryTag;
  const mediaTag=quotedMessageTag[mediaKeyTag];
  try{
    const mediaBufferTag=await getFileBuffer(mediaTag,mediaTypeTag);
    const payloadTag={[mediaTypeTag]:mediaBufferTag,contextInfo:contextInfoTag};
    if(mediaTypeTag==='video'){payloadTag.gifPlayback=Boolean(mediaTag.gifPlayback);if(mediaTag.caption)payloadTag.caption=mediaTag.caption;}
    if(mediaTypeTag==='image'&&mediaTag.caption)payloadTag.caption=mediaTag.caption;
    if(mediaTypeTag==='audio'){payloadTag.ptt=Boolean(mediaTag.ptt);payloadTag.mimetype=mediaTag.mimetype||'audio/mpeg';}
    if(mediaTypeTag==='document'){payloadTag.mimetype=mediaTag.mimetype;payloadTag.fileName=mediaTag.fileName||'archivo';}
    await sock.sendMessage(from,payloadTag);
  }catch(errorTag){
    console.error('[TAG] No se pudo reenviar el contenido citado:',errorTag?.message||errorTag);
    return enviar('⚠️ No pude reenviar ese contenido. Inténtalo nuevamente.');
  }
}
break;

case 'fuente': case 'font': {
  const fuentes=require('./fuction/settings/font-transform.cjs');
  if(!args.length){
    const filas=fuentes.catalogo('Esdeath-BOT').map(f=> '│ '+f.numero+'. '+f.muestra).join('\n');
    return enviar('╭─〔 ❄️ *FUENTES* 〕\n'+filas+'\n╰────────────────────\nEjemplo: .fuente 3 Hola mundo');
  }
  const numero=Number(args[0]),contenido=args.slice(1).join(' ');
  if(!Number.isInteger(numero)||numero<1||numero>10) return enviar('❄️ Selecciona una fuente del 1 al 10. Usa .fuente para ver la lista.');
  if(!contenido) return enviar('❄️ Escribe el texto que quieres transformar. Ejemplo: .fuente 3 Hola mundo.');
  try{return enviar(fuentes.transformar(contenido,numero));}
  catch(error){console.error('[FUENTE] Error:',error?.message||error);return enviar('⚠️ No pude transformar ese texto.');}
}
break;

case 'abrir': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);
  try { await sock.groupSettingUpdate(from,'not_announcement'); try { await sock.sendMessage(from,{react:{text:'🔓',key:info.key}}); } catch(e){ console.error('[ABRIR] Reacción no enviada:',e?.message||e); } return; }
  catch { return enviar('❌ No pude abrir el grupo.'); }
}
break;

case 'cerrar': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);
  try { await sock.groupSettingUpdate(from,'announcement'); try { await sock.sendMessage(from,{react:{text:'🔒',key:info.key}}); } catch(e){ console.error('[CERRAR] Reacción no enviada:',e?.message||e); } return; }
  catch { return enviar('❌ No pude cerrar el grupo.'); }
}
break;

case 'menu':
case 'help': {
    // El menú se envía como texto para que la ausencia de archivos multimedia
    // o una descarga externa nunca provoque un ReadStream con error no controlado.
    const Mnu = Menu();
    try {
      await sock.sendMessage(from, { text: Mnu, mentions: [sender] }, { quoted: info });
    } catch (menuError) {
      console.error('[MENU] No se pudo enviar el menú:', menuError?.stack || menuError);
      try { await sock.sendMessage(from, { text: Mnu, mentions: [sender] }); }
      catch (fallbackError) { console.error('[MENU] Falló el envío alternativo:', fallbackError?.message || fallbackError); }
    }

    // Sticker sonoro fijo del menú: se descarga/procesa una vez y se reutiliza
    // desde settings/cache incluso después de reiniciar el bot.
    try {
      const cacheDir = path.join(process.cwd(), 'settings', 'cache', 'sound-stickers', 'menu-audio-v3');
      const cacheCompleta = ['sticker.webp', 'audio.ogg', 'meta.json'].every(nombre => fs.existsSync(path.join(cacheDir, nombre)));
      const sourceDir = path.join(process.cwd(), 'settings', 'cache');
      const sourcePath = path.join(sourceDir, 'menu-audio-source-v3.mp4');
      if (!cacheCompleta && !fs.existsSync(sourcePath)) {
        if (!globalThis.__ESDEATH_MENU_AUDIO_DOWNLOAD) {
          globalThis.__ESDEATH_MENU_AUDIO_DOWNLOAD = (async () => {
            fs.mkdirSync(sourceDir, { recursive: true });
            const response = await fetch('https://cdn.rapidfile.cc/8wcYQX7u7M/lv_0_20261228183555.mp4', {
              signal: AbortSignal.timeout(90000), headers: { 'User-Agent': 'Esdeath-BOT' }
            });
            if (!response.ok || !response.body) throw new Error(`No se pudo descargar el vídeo del menú (HTTP ${response.status}).`);
            let total = 0;
            const limitar = new Transform({ transform(chunk, enc, cb) {
              total += chunk.length;
              if (total > 30 * 1024 * 1024) return cb(new Error('El vídeo del menú supera 30 MB.'));
              cb(null, chunk);
            }});
            const temporal = `${sourcePath}.tmp`;
            await pipelineStream(require('node:stream').Readable.fromWeb(response.body), limitar, fs.createWriteStream(temporal, { flags: 'w' }));
            if (total < 1024) throw new Error('El vídeo del menú llegó vacío o incompleto.');
            fs.renameSync(temporal, sourcePath);
          })().finally(() => { globalThis.__ESDEATH_MENU_AUDIO_DOWNLOAD = null; });
        }
        await globalThis.__ESDEATH_MENU_AUDIO_DOWNLOAD;
      }
      const { encolarStickerConSonido } = require('./fuction/sticker/sound');
      await encolarStickerConSonido(sock, from, { __localPath: sourcePath, seconds: 32 }, {
        quoted: info,
        seconds: 32,
        cacheKey: 'menu-audio-v3',
        packname: `❄️ Esdeath-BOT\n👤 Solicitado por: ${String(pushname || nome || senderNumber || 'Usuario').replace(/[\r\n]+/g, ' ').trim().slice(0, 60)}`
      });
    } catch (audioMenuError) {
      console.error('[MENU/AUDIO] No se pudo enviar el sticker sonoro:', audioMenuError?.stack || audioMenuError);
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
  // Guardar el destino para enviar una confirmación nueva al recuperar la conexión.
  const mensajeReinicio = await sock.sendMessage(from, { text: '❄️ *Por órdenes del creador, voy a reiniciar mi presencia...*' }, { quoted: info });
  console.log('[REINICIO] Solicitud del creador.');

  const avisoReinicioPath = path.join(process.cwd(), '.esdeath-restart-notice.json');
  fs.writeFileSync(avisoReinicioPath, JSON.stringify({
    chat: from,
    messageKey: mensajeReinicio.key,
    sendNewMessage: true,
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
    text: '❄️ *ESDEATH-BOT*\n\n✅ ¡Bot reiniciado correctamente!\n🧊 Conexión restablecida.'
  }), 'utf8');

  const resultadoReinicio = await solicitarReinicioEsdeath();
  if (!resultadoReinicio.ok) {
    if (!resultadoReinicio.keepNotice) fs.rmSync(avisoReinicioPath, { force: true });
    console.error('[REINICIO] No se pudo completar la solicitud:', resultadoReinicio.error || 'Error desconocido');
    return sock.sendMessage(from, { text: '⚠️ *NO SE PUDO SOLICITAR EL REINICIO*\n\n' + (resultadoReinicio.error || 'Error desconocido') + '\n\nEl bot permanece encendido. Puedes reiniciarlo desde el panel.', edit: mensajeReinicio.key });
  }
  if (resultadoReinicio.pending) {
    return sock.sendMessage(from, { text: '⏳ *REINICIO SOLICITADO*\n\nBot-Hosting aceptó la solicitud. Esperando que WhatsApp confirme la reconexión...', edit: mensajeReinicio.key });
  }
  return;
}
break;


//información 

case 'infobot': case 'ping': case 'pin': {
let timestamp = speed()
let latensi = speed() - timestamp
uptime = process.uptime()
const horaCaracas = moment.tz('America/Caracas');
const horaEstado = `${horaCaracas.format('hh:mm A')} 🇻🇪`;
const fechaEstado = horaCaracas.format('DD/MM/YY');
const diasActiva = Math.floor(uptime / 86400);
const horasActiva = Math.floor((uptime % 86400) / 3600);
const minutosActiva = Math.floor((uptime % 3600) / 60);
const partesActiva = [];
if (diasActiva) partesActiva.push(`${diasActiva} d`);
if (horasActiva) partesActiva.push(`${horasActiva} h`);
if (minutosActiva || partesActiva.length === 0) partesActiva.push(`${minutosActiva} min`);
const tiempoActivoEstado = partesActiva.join(', ');
botinfo = `
╭─〔 ❄️ *ESDEATH-BOT* 〕
│
│ ⏰ Hora: ${horaEstado}
│ 📅 Fecha: ${fechaEstado}
│ ⚡ Velocidad: ${latensi.toLocaleString('es-VE', { minimumFractionDigits: 4, maximumFractionDigits: 4 })} ms
│ ⏳ Activa: ${tiempoActivoEstado}
│ 💾 Memoria: ${(process.memoryUsage().heapUsed / 1024 / 1024).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MB
│
╰─ ❄️ *Lista para ayudarte*
`
await sock.sendMessage(from, { text: botinfo }, { quoted: info })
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

case 'editwelcome': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const welcomeTextPath = './settings/Grupo/Json/welcome-text.json';
  const defaultText = '📜 Te invitamos a leer las normas del grupo para mantener una buena convivencia.';
  let config = {};
  try { config = JSON.parse(fs.readFileSync(welcomeTextPath, 'utf8')); } catch {}
  const current = String(config[from] || defaultText);
  const value = args.join(' ').trim();
  if (!value) return enviar(`📝 *TEXTO DE NORMAS ACTUAL*\n\n${current}\n\nPara cambiarlo: *.editwelcome nuevo texto*\nPara restaurarlo: *.editwelcome reset*`);
  if (value.toLowerCase() === 'reset') {
    delete config[from];
    fs.mkdirSync(path.dirname(welcomeTextPath), { recursive: true });
    fs.writeFileSync(welcomeTextPath, JSON.stringify(config, null, 2) + '\n');
    return enviar('🟢 Se restauró la frase original de las normas.');
  }
  if (value.length > 300) return enviar('⚠️ La frase no puede superar los 300 caracteres.');
  config[from] = value.replace(/[\r\n]+/g, ' ').trim();
  fs.mkdirSync(path.dirname(welcomeTextPath), { recursive: true });
  fs.writeFileSync(welcomeTextPath, JSON.stringify(config, null, 2) + '\n');
  return enviar(`🟢 *FRASE ACTUALIZADA*\n\n${config[from]}`);
}
break;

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
    return enviar('🟢 *BIENVENIDA ACTIVADA*\n\nEsdeath dará la bienvenida a los nuevos integrantes. Personaliza la frase de las normas con *.editwelcome*.');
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
    return `│ ${formatoNumeroVE(indice + 1, 0)}. @${numero}`;
  });

  const texto = `╭─〔 *📢 INVOCACIÓN* 〕
│ ❄️ *Aparezcan todos.*
│ 👥 *Total:* ${formatoNumeroVE(miembros.length, 0)}
╰────────────

╭─〔 *👥 MIEMBROS* 〕
${filas.join('\n')}
╰────────────`;

  await sock.sendMessage(from, { text: texto, mentions: menciones }, { quoted: info });
  break;
}

case 'top': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!q.trim()) return enviar('⚠️ *FALTA UN TEMA*\n\nEjemplo: .top amigos');
  const tema = obtenerTemaTop(q).slice(0, 60);
  const seleccionados = seleccionarUsuariosAleatorios(groupMembers, 10);
  if (!seleccionados.length) return enviar('❄️ No hay miembros disponibles para crear el top.');
  const filas = seleccionados.map((miembro, indice) =>
    `│ ${indice + 1}. @${String(miembro.id).split('@')[0].split(':')[0]}`
  ).join('\n');
  return sock.sendMessage(from, {
    text: `╭─〔 🏆 *TOP 10* 〕
│
│ 🎯 *Tema:* ${tema}
│
${filas}
╰────────────────────`,
    mentions: seleccionados.map(miembro => miembro.id)
  }, { quoted: info });
}
break;

case 'fantasmas': case 'ghosts': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  const limite = parseNumeroVE(args[0]);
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
    return enviar(`❄️ *REVISIÓN DE FANTASMAS*\n\nNo encontré miembros con menos de *${formatoNumeroVE(limite, 0)} mensajes*.`);
  }

  const fantasmasVisibles = fantasmas.slice(0, 20).map((p, i) => {
    const miembro = obtenerMiembroPorIdentidad(groupMembers, p.id);
    const aliasTelefono = [...(equivalenciasLidPn.get(normalizarJid(p.id)) || [])];
    const numero = obtenerNumeroRealAntifalsos([
      miembro?.phoneNumber, miembro?.id, miembro?.lid, p.id, ...aliasTelefono
    ]) || String(p.id).split('@')[0].split(':')[0];
    const jidMencion = /^\d+$/.test(String(numero))
      ? `${numero}@s.whatsapp.net`
      : p.id;
    return {
      linea: `│ ${formatoNumeroVE(i + 1, 0)}. @${numero} · ${formatoNumeroVE(p.mensajes, 0)}`,
      jidMencion
    };
  });
  const lista = fantasmasVisibles.map(p => p.linea).join('\\n');
  const texto = `╭─〔 👻 *FANTASMAS* 〕
│
│ 👥 *Miembros encontrados:*
│ ${formatoNumeroVE(fantasmas.length, 0)}
│
│ 📊 *Límite de actividad:*
│ Menos de ${formatoNumeroVE(limite, 0)}
╰────────────────────

*MIEMBROS DETECTADOS*
${lista}${fantasmas.length > 20 ? `\n│ … y ${formatoNumeroVE(fantasmas.length - 20, 0)} más.` : ''}

│
│ 🧹 *Para expulsarlos:*
│ *.ejecutarfantasmas ${formatoNumeroVE(limite, 0)}*`;
  return sock.sendMessage(from, {
    text: texto,
    mentions: fantasmasVisibles.map(p => p.jidMencion)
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
    return enviar(`╭─〔 ❄️ *LIMPIEZA DE FANTASMAS* 〕
│
│ 👻 *Expulsados:*
│ ${formatoNumeroVE(ids.length, 0)}
│
│ 📊 *Criterio:*
│ Menos de ${formatoNumeroVE(limite, 0)} mensajes
│
╰────────────────────
❄️ *La limpieza ha finalizado.*`);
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
  if (!ids.length) return enviar(`╭─〔 🚫 *BANALL* 〕
│
│ No hay participantes para expulsar.
│
│ 🛡️ Administradores protegidos
│ 👑 Creador protegido
│ 🤖 Bot protegido
╰────────────────────`);

  try {
    await sock.groupParticipantsUpdate(from, ids, 'remove');
    return enviar(`╭─〔 🚫 *BANALL* 〕
│
│ 👥 Expulsados: ${formatoNumeroVE(ids.length, 0)}
│ 🛡️ Administradores protegidos
│ 👑 Creador protegido
│ 🤖 Bot protegido
╰────────────────────
❄️ *Limpieza completada.*`);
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
    : '🔗 *ANTILINK2 DESACTIVADO*\n\nSe permiten enlaces web. AntiLink normal sigue protegiendo invitaciones y canales de WhatsApp.');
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
    const colaMultimedia = require('./fuction/sticker/processing-queue.cjs');
    const stickerCitado = info.message.extendedTextMessage.contextInfo.quotedMessage.stickerMessage;
    const trabajoImagen = colaMultimedia.encolarProcesamientoSticker(async () => {
      const buff = await getFileBuffer(stickerCitado, 'sticker', 5 * 1024 * 1024);
      await sock.sendMessage(from, { image: buff, caption: '❄️ *Imagen convertida*' }, { quoted: info });
    }, { esperarAviso: true });
    try { await enviarAvisoCola(trabajoImagen, posicion => `❄️ *Convirtiendo sticker a imagen...*${posicion > 1 ? `\n(Puesto ${formatoNumeroVE(posicion, 0)})` : ''}`); }
    catch (error) { console.error('[COLA] No se pudo enviar el aviso de .toimg:', error?.message || error); }
    finally { trabajoImagen.iniciar?.(); }
    await trabajoImagen;
  } catch {
    return enviar('⚠️ No pude convertir ese sticker. Asegúrate de que sea un sticker estático.');
  }
}
break;

case 'saudio': {
  const ctx = info.message?.extendedTextMessage?.contextInfo;
  const stickerMsg = ctx?.quotedMessage?.stickerMessage;
  if (!stickerMsg) {
    return enviar('⚠️ Responde a un sticker con `.saudio` para seleccionarlo.');
  }
  const selectionKey = `${from}:${sender}`;
  const selections = globalThis.__ESDEATH_STICKER_AUDIO_SELECTIONS;
  const anterior = selections.get(selectionKey);
  if (anterior?.timer) clearTimeout(anterior.timer);
  if (anterior?.path) { try { fs.rmSync(anterior.path, { force: true }); } catch {} }
  let stickerPath;
  try {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'esdeath-sticker-select-'));
    stickerPath = path.join(dir, 'sticker.webp');
    const stickerBuffer = await getFileBuffer(stickerMsg, 'sticker', 5 * 1024 * 1024);
    if (!stickerBuffer?.length || stickerBuffer.length > 5 * 1024 * 1024) throw new Error('Sticker vacío o demasiado grande.');
    fs.writeFileSync(stickerPath, stickerBuffer, { flag: 'wx' });
    stickerBuffer.fill(0);
    const timer = setTimeout(() => {
      const actual = selections.get(selectionKey);
      if (actual?.path === stickerPath) selections.delete(selectionKey);
      try { fs.rmSync(path.dirname(stickerPath), { recursive: true, force: true }); } catch {}
    }, 10 * 60 * 1000);
    timer.unref?.();
    selections.set(selectionKey, { path: stickerPath, timer, createdAt: Date.now() });
    return enviar('✅ Ahora responde a un audio o nota de voz con `.audio` para añadirlo al sticker.');
  } catch (error) {
    if (stickerPath) { try { fs.rmSync(path.dirname(stickerPath), { recursive: true, force: true }); } catch {} }
    console.error('[SAUDIO/SELECCION]', error?.stack || error);
    return enviar('❌ No se pudo seleccionar el sticker. Inténtalo nuevamente.');
  }
}
break;

case 'audio': {
  const ctx = info.message?.extendedTextMessage?.contextInfo;
  const audioMsg = ctx?.quotedMessage?.audioMessage || ctx?.quotedMessage?.documentMessage;
  const documentMime = String(ctx?.quotedMessage?.documentMessage?.mimetype || '').toLowerCase();
  const documentName = String(ctx?.quotedMessage?.documentMessage?.fileName || '').toLowerCase();
  const documentIsAudio = documentMime.startsWith('audio/') || /\.(mp3|m4a|aac|ogg|opus|wav|flac|amr)$/i.test(documentName);
  if (!ctx?.quotedMessage?.audioMessage && !(ctx?.quotedMessage?.documentMessage && documentIsAudio)) {
    return enviar('⚠️ Responde a un audio o nota de voz con `.audio`.');
  }
  const selectionKey = `${from}:${sender}`;
  const selections = globalThis.__ESDEATH_STICKER_AUDIO_SELECTIONS;
  const selected = selections.get(selectionKey);
  if (!selected?.path || !fs.existsSync(selected.path) || Date.now() - selected.createdAt > 10 * 60 * 1000) {
    if (selected?.timer) clearTimeout(selected.timer);
    if (selected?.path) { try { fs.rmSync(path.dirname(selected.path), { recursive: true, force: true }); } catch {} }
    selections.delete(selectionKey);
    return enviar('⚠️ Primero selecciona un sticker con `.saudio`.');
  }

  const { encolarStickerConAudio, obtenerEstadoCola } = require('./fuction/sticker/sound');
  let tempDir;
  try {
    tempDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'esdeath-audio-select-'));
    const stickerPath = path.join(tempDir, 'sticker.webp');
    fs.copyFileSync(selected.path, stickerPath);
    const tipoAudio = ctx.quotedMessage.documentMessage ? 'document' : 'audio';
    const packname = `❄️ Esdeath-BOT\n👤 Solicitado por: ${pushname}`;
    const trabajoAudio = encolarStickerConAudio(sock, from, stickerPath, audioMsg, tipoAudio, {
      quoted: info, seconds: 32, packname, esperarAviso: true
    });
    try {
      await enviarAvisoCola(trabajoAudio, posicion => `❄️ *Creando sticker con sonido...*${posicion > 1 ? `\n(Puesto ${formatoNumeroVE(posicion, 0)})` : ''}`);
    } catch (error) { console.error('[COLA] No se pudo enviar el aviso de .audio:', error?.message || error); }
    finally { trabajoAudio.iniciar?.(); }
    await trabajoAudio;
    if (selected.timer) clearTimeout(selected.timer);
    selections.delete(selectionKey);
    try { fs.rmSync(path.dirname(selected.path), { recursive: true, force: true }); } catch {}
  } catch (error) {
    console.error('[AUDIO]', error?.stack || error);
    if (/supera el límite final de 1 MB|supera el tamaño disponible|no se pudo reducir el sticker al límite/i.test(String(error?.message || ''))) {
      return enviar('❌ El sticker supera el límite de 1 MB.');
    }
    return enviar('❌ No se pudo añadir el audio al sticker. Inténtalo nuevamente.');
  } finally {
    if (tempDir) { try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {} }
  }
}
break;

case 'tomp3':
case 'tomp4': {
  const quotedContext = info.message?.extendedTextMessage?.contextInfo;
  const quotedMessage = quotedContext?.quotedMessage;
  const tipo = comando;
  // Permitir .tomp3 como texto del propio vídeo (caption), además del modo
  // tradicional respondiendo a un vídeo o sticker.
  const mediaEnMensajeActual = tipo === 'tomp3'
    ? (info.message?.videoMessage ? info : null)
    : null;
  const mensajeObjetivo = quotedMessage || mediaEnMensajeActual?.message || null;
  const quotedWAMessageFallback = quotedMessage ? {
    key: {
      remoteJid: from,
      id: quotedContext?.stanzaId,
      participant: quotedContext?.participant,
      fromMe: false
    },
    message: quotedMessage
  } : (mediaEnMensajeActual ? {
    ...mediaEnMensajeActual,
    key: { ...mediaEnMensajeActual.key, remoteJid: from }
  } : null);
  const cacheStickersEntrantes = require('./fuction/sticker/inbound-sticker-cache.cjs');
  const mensajeOriginalEnCache = quotedMessage
    ? cacheStickersEntrantes.obtenerMensajeSticker(from, quotedContext?.stanzaId)
    : null;
  const quotedWAMessage = mensajeOriginalEnCache || quotedWAMessageFallback;
  const uso = {
    tomp3: '❄️ Envía un vídeo o responde a un vídeo o sticker con sonido para extraer su audio.',
    tomp4: '❄️ Responde a un sticker animado con `.tomp4`.'
  };
  if (!mensajeObjetivo) return enviar(uso[tipo]);

  const { encolarConversion, convertirYEnviar, buscarMedia } = require('./fuction/sticker/media-convert.cjs');
  const mensajeCompleto = mensajeOriginalEnCache?.message || mensajeObjetivo;
  const esVideo = Boolean(buscarMedia(mensajeCompleto, ['videoMessage']));
  const esSticker = Boolean(buscarMedia(mensajeCompleto, ['stickerMessage']));
  if (tipo === 'tomp3' && !esVideo && !esSticker) return enviar(uso.tomp3);
  if (tipo === 'tomp4' && !esSticker) return enviar(uso.tomp4);

  const opcionesConversion = { tipo, quotedMessage: mensajeCompleto, quotedWAMessage, getFileBuffer, baileys: { proto, downloadMediaMessage }, sock, chatJid: from, quoted: info };

  if (tipo === 'tomp3') {
    // Ejecutar fuera del ciclo del mensaje: no entra en la cola universal ni
    // mantiene ocupado el listener mientras descarga, convierte y envía el MP3.
    try { await enviar('❄️ *Extrayendo audio...*'); }
    catch (error) { console.error('[TOMP3] No se pudo enviar el aviso inicial:', error?.message || error); }
    setImmediate(() => {
      void convertirYEnviar(opcionesConversion).catch(async error => {
        const mensaje = String(error?.message || error);
        console.error('[TOMP3]', error?.stack || error);
        let aviso = '❄️ No se pudo extraer el audio. Inténtalo nuevamente.';
        if (mensaje === 'NO_VIDEO' || mensaje === 'NO_STICKER' || mensaje === 'NO_VIDEO_OR_STICKER' || mensaje === 'NO_QUOTED_MESSAGE_KEY') aviso = uso.tomp3;
        else if (mensaje === 'NO_AUDIO' || mensaje === 'NO_AUDIO_TRACK') aviso = '❄️ No se encontró audio en el contenido.';
        try { await sock.sendMessage(from, { text: aviso }, { quoted: info }); }
        catch (envioError) { console.error('[TOMP3] No se pudo enviar el aviso de error:', envioError?.message || envioError); }
      });
    });
    return;
  }

  try {
    const trabajoConversion = encolarConversion({ ...opcionesConversion, esperarAviso: true });
    try {
      await enviarAvisoCola(trabajoConversion, posicion => `❄️ *Convirtiendo a vídeo...*${posicion > 1 ? `\n(Puesto ${formatoNumeroVE(posicion, 0)})` : ''}`);
    } catch (error) { console.error('[COLA] No se pudo enviar el aviso de .tomp4:', error?.message || error); }
    finally { trabajoConversion.iniciar?.(); }
    await trabajoConversion;
  } catch (error) {
    const mensaje = String(error?.message || error);
    console.error('[TOMP4]', error?.stack || error);
    if (mensaje === 'NO_VIDEO' || mensaje === 'NO_STICKER') return enviar(uso.tomp4);
    if (mensaje === 'NO_AUDIO' || mensaje === 'NO_AUDIO_TRACK') return enviar('❄️ No se encontró audio en el contenido.');
    if (/no contiene una animación WebP válida|no contiene fotogramas animados decodificables/i.test(mensaje)) return enviar('⚠️ El sticker no es animado.');
    return enviar('⚠️ *NO SE PUDO CONVERTIR EL STICKER*');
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
  if (Number(video.seconds) > 32) return enviar('❄️ El vídeo con sonido debe durar 30 segundos o menos.');

  try {
    const { encolarStickerConSonido, obtenerEstadoColaS2 } = require('./fuction/sticker/sound');
    const pack = `❄️ Esdeath-BOT\n👤 Solicitado por: ${pushname}`;
    const trabajoS2 = encolarStickerConSonido(sock, from, video, {
      quoted: info, seconds: Math.max(1, Number(video.seconds) || 32), packname: pack, esperarAviso: true
    });
    try {
      await enviarAvisoCola(trabajoS2, posicion => `❄️ *Creando sticker con sonido...*${posicion > 1 ? `\n(Puesto ${formatoNumeroVE(posicion, 0)})` : ''}`);
    } catch (error) { console.error('[COLA] No se pudo enviar el aviso de .s2:', error?.message || error); }
    finally { trabajoS2.iniciar?.(); }
    await trabajoS2;

  } catch (error) {
    console.error('[S2] Error:', error?.stack || error);
    const detalle = String(error?.message || error || 'Error desconocido');
    if (/matches no streams|does not contain any stream|stream map .*matches no streams|no contiene paquetes con duración válida/i.test(detalle)) {
      await enviar('⚠️ *EL VÍDEO NO TIENE SONIDO*\n\nResponde a un vídeo con audio para poder crear el sticker.');
    } else {
      await enviar('⚠️ *NO SE PUDO CREAR EL STICKER CON SONIDO*\n\nNo fue posible procesar el vídeo. Comprueba que tenga audio y vuelve a intentarlo.');
    }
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
    try {
      await enviar('❄️ *Creando sticker...*');
      const encmediaa = await procesarStickerImagenDirecto(sock, from, boij2, info, { packname:pack});
      await DLT_FL(encmediaa)
      // La imagen convertida se entrega directamente como sticker.
    } finally {
      owgi = null;
    }
    
  } else if(boij && boij.seconds <= 32){
    try {
      const { encolarStickerVideo } = require('./fuction/sticker/video-optimized')
      const trabajoVideo = encolarStickerVideo(sock, from, boij, { quoted: info, packname: pack, esperarAviso: true });
      try { await enviarAvisoCola(trabajoVideo, posicion => `❄️ *Creando sticker...*${posicion > 1 ? `\n(Puesto ${formatoNumeroVE(posicion, 0)})` : ''}`); }
      catch (error) { console.error('[COLA] No se pudo enviar el aviso de .s:', error?.message || error); }
      finally { trabajoVideo.iniciar?.(); }
      await trabajoVideo
    } catch (error) {
      console.error('[S] Error al crear sticker de vídeo:', error?.stack || error)
      await enviar('⚠️ *NO SE PUDO CREAR EL STICKER*\n\nNo fue posible procesar la imagen o el vídeo. Inténtalo nuevamente.')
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

case 'autoaceptar': case 'autoapprove': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);

  const valor = String(args[0] || '').toLowerCase();
  const config = cargarJsonSimple(autoaceptarPath, { groups: {} });
  if (!config.groups || typeof config.groups !== 'object') config.groups = {};

  if (valor === 'on') {
    config.groups[from] = true;
    guardarJsonSimple(autoaceptarPath, config);
    asegurarAutoAceptarProgramado(from);
    void revisarSolicitudesAutoAceptar(from);
    return enviar('🛡️ *AUTOACEPTAR ACTIVADO*\n\nSe aceptarán las solicitudes de números permitidos y se rechazarán las demás. Revisión automática cada 24 horas.');
  }
  if (valor === 'off') {
    config.groups[from] = false;
    guardarJsonSimple(autoaceptarPath, config);
    detenerAutoAceptarProgramado(from);
    return enviar('🛡️ *AUTOACEPTAR DESACTIVADO*');
  }
  return enviar('❄️ Usa .autoaceptar on o .autoaceptar off.');
}
break;

case 'antifalsos': case 'antifake': {
  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');
  if (!isGroupAdmins && !isOwner) return enviar(respuesta.admin);
  if (!isBotGroupAdmins) return enviar(respuesta.botadmin);

  const valor = String(args[0] || '').toLowerCase();
  const antiData = cargarJsonSimple(antifalsosPath, { groups: {} });
  if (!antiData.groups || typeof antiData.groups !== 'object') antiData.groups = {};

  if (valor === 'on') {
    const yaActivo = antiData.groups[from] !== false;
    antiData.groups[from] = true;
    guardarJsonSimple(antifalsosPath, antiData);
    asegurarAntiFalsosProgramado(from);
    void ejecutarRondaAntiFalsos(from);
    return enviar(yaActivo
      ? '🛡️ *ANTIFALSOS ACTIVO*\n\nLos nuevos integrantes se revisan al instante y se realiza una ronda general inmediata y cada hora.'
      : '🛡️ *ANTIFALSOS ACTIVADO*\n\nLos nuevos integrantes se revisan al instante y se realiza una ronda general ahora y cada hora.');
  }
  if (valor === 'off') {
    antiData.groups[from] = false;
    guardarJsonSimple(antifalsosPath, antiData);
    detenerAntiFalsosProgramado(from);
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
  await enviar(`⚠️ *𝐀𝐃𝐕𝐄𝐑𝐓𝐄𝐍𝐂𝐈𝐀𝐒*\n\n@${objetivo.split('@')[0]} tiene *${formatoNumeroVE(cantidad, 0)}/3* advertencias.`, { mentions: [objetivo] });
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
        if (globalThis.__ESDEATH_UPDATE_IN_PROGRESS || Date.now() < (globalThis.__ESDEATH_IGNORE_INDEX_RELOAD_UNTIL || 0)) return;
        console.log(color('  [❗] ¡Atención Esdeath! El archivo Index fue modificado. Reiniciando...',"blue"));
        process.exit()
    }
})
