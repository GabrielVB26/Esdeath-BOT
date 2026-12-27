'use strict';

const { createHash } = require('node:crypto');

// Límites conservadores: se toleran seis mensajes en siete segundos.
// Además se detecta repetición literal de texto sin contar dos veces un mismo evento.
const VENTANA_MS = 7000;
const LIMITE_MENSAJES = 6;
const DUPLICADOS_VENTANA_MS = 20000;
const LIMITE_DUPLICADOS = 3;
const COOLDOWN_MS = 10000;
const VENCIMIENTO_ADVERTENCIA_MS = 24 * 60 * 60 * 1000;

const ENVOLTURAS = [
  'ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2',
  'viewOnceMessageV2Extension', 'documentWithCaptionMessage',
  'editedMessage', 'deviceSentMessage'
];
const METADATOS = new Set([
  'messageContextInfo', 'senderKeyDistributionMessage',
  'deviceSentMessage', 'protocolMessage'
]);
const TIPOS_MEDIA = new Set([
  'imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'
]);

function desenvolverMensaje(message) {
  let contenido = message;
  for (let i = 0; i < 8 && contenido && typeof contenido === 'object'; i++) {
    const envoltura = ENVOLTURAS.find(k => contenido[k]?.message);
    if (!envoltura) break;
    contenido = contenido[envoltura].message;
  }
  return contenido && typeof contenido === 'object' ? contenido : null;
}

function mensajeTieneContenidoDeUsuario(message) {
  const contenido = desenvolverMensaje(message);
  if (!contenido) return false;
  return Object.entries(contenido).some(([tipo, valor]) => !METADATOS.has(tipo) && valor != null);
}

function normalizarTexto(texto) {
  return String(texto || '').normalize('NFKC').toLocaleLowerCase('es').replace(/\s+/g, ' ').trim();
}

function firmaMensaje(message) {
  const contenido = desenvolverMensaje(message);
  if (!contenido) return null;
  for (const [tipo, valor] of Object.entries(contenido)) {
    if (!valor || METADATOS.has(tipo)) continue;
    let texto = '';
    if (tipo === 'conversation') texto = valor;
    else if (tipo === 'extendedTextMessage') texto = valor.text;
    const limpio = normalizarTexto(texto);
    if ((tipo === 'conversation' || tipo === 'extendedTextMessage') && limpio.length >= 3) {
      return createHash('sha256').update(`texto:${limpio}`).digest('hex');
    }

    // Para archivos multimedia solo se compara el hash real, nunca solo el tipo
    // ni el texto de un caption, evitando falsos positivos entre archivos distintos.
    if (TIPOS_MEDIA.has(tipo) && valor.fileSha256) {
      return createHash('sha256').update(`${tipo}:`).update(Buffer.from(valor.fileSha256)).digest('hex');
    }
  }
  return null;
}

function crearEstadoActividad() {
  return { tiempos: [], duplicados: [] };
}

function evaluarActividad(estadoPrevio, message, ahora = Date.now(), config = {}) {
  const ventanaMs = Number.isFinite(config.ventanaMs) ? config.ventanaMs : VENTANA_MS;
  const limiteMensajes = Number.isFinite(config.limiteMensajes) ? config.limiteMensajes : LIMITE_MENSAJES;
  const duplicadosVentanaMs = Number.isFinite(config.duplicadosVentanaMs) ? config.duplicadosVentanaMs : DUPLICADOS_VENTANA_MS;
  const limiteDuplicados = Number.isFinite(config.limiteDuplicados) ? config.limiteDuplicados : LIMITE_DUPLICADOS;
  const estado = estadoPrevio && typeof estadoPrevio === 'object' ? estadoPrevio : crearEstadoActividad();
  estado.tiempos = (Array.isArray(estado.tiempos) ? estado.tiempos : []).filter(t => Number.isFinite(t) && ahora - t < ventanaMs);
  estado.tiempos.push(ahora);

  const firma = firmaMensaje(message);
  estado.duplicados = (Array.isArray(estado.duplicados) ? estado.duplicados : [])
    .filter(item => item && item.firma && Number.isFinite(item.at) && ahora - item.at < duplicadosVentanaMs);
  let repeticion = null;
  if (firma) {
    estado.duplicados.push({ firma, at: ahora });
    const cantidad = estado.duplicados.reduce((n, item) => n + (item.firma === firma ? 1 : 0), 0);
    if (cantidad > limiteDuplicados) repeticion = { firma, cantidad };
  }

  const rafaga = estado.tiempos.length > limiteMensajes
    ? { cantidad: estado.tiempos.length, ventanaMs }
    : null;
  const excedido = Boolean(rafaga || repeticion);
  if (excedido) {
    // Evita que una sola secuencia continua produzca una sanción por cada mensaje.
    estado.tiempos = [];
    estado.duplicados = [];
  }
  return { estado, excedido, rafaga, repeticion, cantidad: estado.tiempos.length };
}

function advertenciaVigente(registro, ahora = Date.now()) {
  return Boolean(registro && Number(registro.count) > 0 && Number(registro.expiresAt) > ahora);
}

module.exports = {
  VENTANA_MS,
  LIMITE_MENSAJES,
  DUPLICADOS_VENTANA_MS,
  LIMITE_DUPLICADOS,
  COOLDOWN_MS,
  VENCIMIENTO_ADVERTENCIA_MS,
  desenvolverMensaje,
  mensajeTieneContenidoDeUsuario,
  firmaMensaje,
  crearEstadoActividad,
  evaluarActividad,
  advertenciaVigente
};
