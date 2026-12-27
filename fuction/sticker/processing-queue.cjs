'use strict';

// Cola FIFO secuencial con recuperación en disco. Los trabajos se guardan como
// descriptores JSON (nunca como funciones); al reconectar, cada módulo registra
// el recuperador que sabe reconstruir su tarea.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(process.cwd(), 'settings', 'cache', 'sticker-queue');
const jobsDir = path.join(root, 'jobs');
const statePath = path.join(root, 'pending.json');
const trabajos = [];
const trabajosImagen = [];
const imagenesActivas = new Set();
const trabajosS2Rapidos = [];
const trabajosS2Pesados = [];
const activosS2 = new Set();
let procesandoS2Rapida = false;
let procesandoS2Pesada = false;
const MAX_IMAGENES_SIMULTANEAS = 2;
const recuperadores = new Map();
const esperasVacio = new Set();
const esperasActivo = new Set();
let activo = null;
let procesando = false;
let pausada = false;
let aceptando = true;
let contexto = {};

function esperar(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function replacer(_key, value) {
  if (value && value.type === 'Buffer' && Array.isArray(value.data)) return { __esdeathBuffer: Buffer.from(value.data).toString('base64') };
  if (ArrayBuffer.isView(value)) return { __esdeathBuffer: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64') };
  return value;
}
function reviver(_key, value) {
  if (value && typeof value.__esdeathBuffer === 'string') return Buffer.from(value.__esdeathBuffer, 'base64');
  return value;
}
function serializarPayload(value) { return JSON.parse(JSON.stringify(value, replacer), reviver); }
function asegurarDirs() { fs.mkdirSync(jobsDir, { recursive: true }); }
function escribirEstado() {
  asegurarDirs();
  const pendientes = [];
  if (activo?.descriptor) pendientes.push(activo.descriptor);
  for (const t of trabajos) if (t.descriptor) pendientes.push(t.descriptor);
  for (const t of imagenesActivas) if (t.descriptor) pendientes.push(t.descriptor);
  for (const t of trabajosImagen) if (t.descriptor) pendientes.push(t.descriptor);
  for (const t of trabajosS2Rapidos) if (t.descriptor) pendientes.push(t.descriptor);
  for (const t of trabajosS2Pesados) if (t.descriptor) pendientes.push(t.descriptor);
  for (const t of activosS2) if (t.descriptor) pendientes.push(t.descriptor);
  const tmp = `${statePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, updatedAt: Date.now(), jobs: pendientes }, replacer));
  fs.renameSync(tmp, statePath);
}
function limpiarTrabajo(t) {
  if (t?.cleanupDir) { try { fs.rmSync(t.cleanupDir, { recursive: true, force: true }); } catch {} }
}
function resolverVacio() {
  if (activo || trabajos.length || trabajosImagen.length || imagenesActivas.size || trabajosS2Rapidos.length || trabajosS2Pesados.length || activosS2.size) return;
  for (const resolve of esperasVacio) resolve(true);
  esperasVacio.clear();
  escribirEstado();
}
async function ejecutarCola() {
  if (procesando || pausada) return;
  procesando = true;
  try {
    while (trabajos.length && !pausada) {
      const trabajo = trabajos.shift();
      activo = trabajo;
      escribirEstado(); // Si el proceso cae durante la conversión, se reintentará.
      try {
        if (pausada) { trabajos.unshift(trabajo); activo = null; escribirEstado(); break; }
        const resultado = await trabajo.tarea();
        trabajo.resolve?.(resultado);
        limpiarTrabajo(trabajo);
      } catch (error) {
        trabajo.reject?.(error);
        // Un trabajo fallido no se reintenta en bucle; se eliminan sus temporales.
        limpiarTrabajo(trabajo);
        console.error('[STICKER-QUEUE] Trabajo fallido:', error?.message || error);
      } finally {
        activo = null;
        for (const resolve of esperasActivo) resolve(true);
        esperasActivo.clear();
        escribirEstado();
      }
      if (trabajos.length && !pausada) await esperar(300);
    }
  } finally {
    procesando = false;
    resolverVacio();
    if (trabajos.length && !pausada) queueMicrotask(() => void ejecutarCola());
  }
}
function encolarProcesamientoSticker(tarea) {
  if (typeof tarea !== 'function') return Promise.reject(new TypeError('La tarea de sticker no es válida.'));
  return new Promise((resolve, reject) => {
    if (!aceptando) { reject(new Error('Esdeath-BOT está preparando una actualización. Inténtalo cuando termine.')); return; }
    trabajos.push({ tarea, resolve, reject, queuedAt: Date.now(), descriptor: null });
    void ejecutarCola();
  });
}
function encolarTrabajoPersistente(tipo, payload, tarea, opciones = {}) {
  if (typeof tarea !== 'function' || !recuperadores.has(tipo)) {
    if (opciones.cleanupDir) { try { fs.rmSync(opciones.cleanupDir, { recursive: true, force: true }); } catch {} }
    return Promise.reject(new Error(`No hay recuperador registrado para el trabajo ${tipo}.`));
  }
  if (!aceptando) {
    if (opciones.cleanupDir) { try { fs.rmSync(opciones.cleanupDir, { recursive: true, force: true }); } catch {} }
    return Promise.reject(new Error('Esdeath-BOT está preparando una actualización. Inténtalo cuando termine.'));
  }
  const id = opciones.id || crypto.randomUUID();
  const descriptor = { id, type: tipo, payload, queuedAt: Date.now(), cleanupDir: opciones.cleanupDir || null };
  const job = { descriptor, tarea, cleanupDir: opciones.cleanupDir || null, queuedAt: descriptor.queuedAt };
  return new Promise((resolve, reject) => {
    job.resolve = resolve; job.reject = reject;
    trabajos.push(job);
    try { escribirEstado(); } catch (error) { trabajos.pop(); limpiarTrabajo(job); reject(error); return; }
    void ejecutarCola();
  });
}
function encolarTrabajoPersistentePorPeso(tipo, payload, tarea, opciones = {}) {
  if (typeof tarea !== 'function' || !recuperadores.has(tipo)) {
    if (opciones.cleanupDir) { try { fs.rmSync(opciones.cleanupDir, { recursive: true, force: true }); } catch {} }
    return Promise.reject(new Error(`No hay recuperador registrado para el trabajo ${tipo}.`));
  }
  if (!aceptando) {
    if (opciones.cleanupDir) { try { fs.rmSync(opciones.cleanupDir, { recursive: true, force: true }); } catch {} }
    return Promise.reject(new Error('Esdeath-BOT está preparando una actualización. Inténtalo cuando termine.'));
  }
  const lane = opciones.queueLane === 's2-rapida' ? 's2-rapida' : 's2-pesada';
  const id = opciones.id || crypto.randomUUID();
  const descriptor = { id, type: tipo, payload, queuedAt: Date.now(), cleanupDir: opciones.cleanupDir || null, queueLane: lane };
  const job = { descriptor, tarea, cleanupDir: opciones.cleanupDir || null, queuedAt: descriptor.queuedAt, queueLane: lane };
  return new Promise((resolve, reject) => {
    job.resolve = resolve; job.reject = reject;
    const lista = lane === 's2-rapida' ? trabajosS2Rapidos : trabajosS2Pesados;
    lista.push(job);
    try { escribirEstado(); } catch (error) { lista.pop(); limpiarTrabajo(job); reject(error); return; }
    void ejecutarColaS2(lane);
  });
}
async function ejecutarColaS2(lane) {
  const rapida = lane === 's2-rapida';
  if ((rapida ? procesandoS2Rapida : procesandoS2Pesada) || pausada) return;
  if (rapida) procesandoS2Rapida = true; else procesandoS2Pesada = true;
  const lista = rapida ? trabajosS2Rapidos : trabajosS2Pesados;
  try {
    while (lista.length && !pausada) {
      const trabajo = lista.shift();
      let reencolado = false;
      activosS2.add(trabajo);
      escribirEstado();
      try {
        if (pausada) { lista.unshift(trabajo); reencolado = true; activosS2.delete(trabajo); escribirEstado(); break; }
        const resultado = await trabajo.tarea();
        trabajo.resolve?.(resultado);
      } catch (error) {
        trabajo.reject?.(error);
        console.error(`[STICKER-S2-${rapida ? 'RAPIDA' : 'PESADA'}] Trabajo fallido:`, error?.message || error);
      } finally {
        if (!reencolado) limpiarTrabajo(trabajo);
        activosS2.delete(trabajo);
        for (const resolve of esperasActivo) resolve(true);
        esperasActivo.clear();
        escribirEstado();
      }
      if (lista.length && !pausada) await esperar(rapida ? 20 : 60);
    }
  } finally {
    if (rapida) procesandoS2Rapida = false; else procesandoS2Pesada = false;
    resolverVacio();
    if (lista.length && !pausada) queueMicrotask(() => void ejecutarColaS2(lane));
  }
}
function encolarTrabajoImagenPersistente(tipo, payload, tarea, opciones = {}) {
  if (typeof tarea !== 'function' || !recuperadores.has(tipo)) {
    if (opciones.cleanupDir) { try { fs.rmSync(opciones.cleanupDir, { recursive: true, force: true }); } catch {} }
    return Promise.reject(new Error(`No hay recuperador registrado para el trabajo ${tipo}.`));
  }
  if (!aceptando) {
    if (opciones.cleanupDir) { try { fs.rmSync(opciones.cleanupDir, { recursive: true, force: true }); } catch {} }
    return Promise.reject(new Error('Esdeath-BOT está preparando una actualización. Inténtalo cuando termine.'));
  }
  const id = opciones.id || crypto.randomUUID();
  const descriptor = { id, type: tipo, payload, queuedAt: Date.now(), cleanupDir: opciones.cleanupDir || null };
  const job = { descriptor, tarea, cleanupDir: opciones.cleanupDir || null, queuedAt: descriptor.queuedAt };
  return new Promise((resolve, reject) => {
    job.resolve = resolve; job.reject = reject;
    trabajosImagen.push(job);
    try { escribirEstado(); } catch (error) { trabajosImagen.pop(); limpiarTrabajo(job); reject(error); return; }
    void ejecutarImagenesParalelas();
  });
}
function ejecutarImagenesParalelas() {
  if (pausada) return;
  while (trabajosImagen.length && imagenesActivas.size < MAX_IMAGENES_SIMULTANEAS) {
    const trabajo = trabajosImagen.shift();
    imagenesActivas.add(trabajo);
    escribirEstado();
    Promise.resolve().then(() => trabajo.tarea()).then(
      resultado => trabajo.resolve?.(resultado),
      error => {
        trabajo.reject?.(error);
        console.error('[STICKER-IMAGE] Trabajo fallido:', error?.message || error);
      }
    ).finally(() => {
      limpiarTrabajo(trabajo);
      imagenesActivas.delete(trabajo);
      for (const resolve of esperasActivo) resolve(true);
      esperasActivo.clear();
      escribirEstado();
      ejecutarImagenesParalelas();
      resolverVacio();
    });
  }
}
function registrarRecuperador(tipo, handler) {
  if (typeof handler === 'function') recuperadores.set(tipo, handler);
}
function establecerContexto(nuevoContexto = {}) { contexto = { ...contexto, ...nuevoContexto }; }
async function recuperarPendientes(nuevoContexto = {}) {
  establecerContexto(nuevoContexto);
  if (!fs.existsSync(statePath)) return { recuperados: 0 };
  let estado;
  try { estado = JSON.parse(fs.readFileSync(statePath, 'utf8'), reviver); } catch { return { recuperados: 0, error: 'estado ilegible' }; }
  const guardados = Array.isArray(estado.jobs) ? estado.jobs : [];
  let recuperados = 0;
  for (const descriptor of guardados) {
    if (!descriptor?.id || !descriptor?.type || !recuperadores.has(descriptor.type)) continue;
    if (trabajos.some(t => t.descriptor?.id === descriptor.id) || trabajosS2Rapidos.some(t => t.descriptor?.id === descriptor.id) || trabajosS2Pesados.some(t => t.descriptor?.id === descriptor.id) || activo?.descriptor?.id === descriptor.id || [...activosS2].some(t => t.descriptor?.id === descriptor.id)) continue;
    const handler = recuperadores.get(descriptor.type);
    const job = { descriptor, queuedAt: descriptor.queuedAt || Date.now(), cleanupDir: descriptor.cleanupDir || null,
      queueLane: descriptor.queueLane || null, tarea: () => handler(descriptor.payload, contexto) };
    if (descriptor.queueLane === 's2-rapida') trabajosS2Rapidos.push(job);
    else if (descriptor.queueLane === 's2-pesada') trabajosS2Pesados.push(job);
    else trabajos.push(job);
    recuperados++;
  }
  escribirEstado();
  if (recuperados) { void ejecutarCola(); void ejecutarColaS2('s2-rapida'); void ejecutarColaS2('s2-pesada'); }
  return { recuperados };
}
function cerrarEntradaColaSticker() { aceptando = false; return obtenerEstadoCola(); }
function pausarColaSticker() { pausada = true; return obtenerEstadoCola(); }
function reanudarColaSticker() { aceptando = true; pausada = false; void ejecutarCola(); void ejecutarImagenesParalelas(); void ejecutarColaS2('s2-rapida'); void ejecutarColaS2('s2-pesada'); return obtenerEstadoCola(); }
function esperarConjunto(set, condicionCumplida, timeoutMs) {
  if (condicionCumplida()) return Promise.resolve(true);
  return new Promise(resolve => {
    let finalizado = false;
    const terminar = resultado => {
      if (finalizado) return;
      finalizado = true;
      clearTimeout(timer);
      set.delete(notificar);
      resolve(resultado);
    };
    const notificar = () => terminar(true);
    const timer = setTimeout(() => terminar(false), timeoutMs);
    set.add(notificar);
  });
}
function esperarTrabajoActivo(timeoutMs = 120000) {
  return esperarConjunto(esperasActivo, () => !activo && imagenesActivas.size === 0 && activosS2.size === 0, timeoutMs);
}
function esperarColaInactiva(timeoutMs = 120000) {
  return esperarConjunto(esperasVacio, () => !procesando && !activo && !trabajos.length && !trabajosImagen.length && imagenesActivas.size === 0 && !trabajosS2Rapidos.length && !trabajosS2Pesados.length && activosS2.size === 0, timeoutMs);
}
function obtenerEstadoCola() { return { enEspera: trabajos.length, procesando: Boolean(activo), pausada, aceptando, persistentes: trabajos.filter(t => t.descriptor).length + (activo?.descriptor ? 1 : 0) + trabajosS2Rapidos.length + trabajosS2Pesados.length + activosS2.size, imagenesEnEspera: trabajosImagen.length, imagenesActivas: imagenesActivas.size, s2RapidaEnEspera: trabajosS2Rapidos.length, s2PesadaEnEspera: trabajosS2Pesados.length, s2RapidaActiva: [...activosS2].some(t => t.queueLane === 's2-rapida'), s2PesadaActiva: [...activosS2].some(t => t.queueLane === 's2-pesada') }; }
function comprobarMemoria() { return process.memoryUsage().rss; }
function obtenerDirectorioTrabajo(id = crypto.randomUUID()) { asegurarDirs(); const dir = path.join(jobsDir, String(id).replace(/[^a-z0-9_-]/gi, '_')); fs.mkdirSync(dir, { recursive: true }); return dir; }
function limpiarTemporalesAbandonados() {
  asegurarDirs();
  let estado;
  try { estado = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch { return 0; }
  if (!estado || !Array.isArray(estado.jobs)) return 0;
  const guardados = new Set();
  for (const job of estado.jobs) {
    if (!job || typeof job !== 'object') continue;
    const candidato = job.cleanupDir
      ? path.resolve(job.cleanupDir)
      : path.join(jobsDir, String(job.id || '').replace(/[^a-z0-9_-]/gi, '_'));
    // Solo se consideran directorios hijos directos del almacén de trabajos.
    if (path.dirname(candidato) === path.resolve(jobsDir)) guardados.add(path.basename(candidato));
  }
  let eliminados = 0;
  for (const nombre of fs.readdirSync(jobsDir)) {
    if (!guardados.has(nombre)) {
      const candidato = path.join(jobsDir, nombre);
      try {
        const stat = fs.lstatSync(candidato);
        if (stat.isDirectory() || stat.isSymbolicLink()) { fs.rmSync(candidato, { recursive: true, force: true }); eliminados++; }
      } catch {}
    }
  }
  return eliminados;
}

module.exports = { serializarPayload, encolarProcesamientoSticker, encolarTrabajoPersistente, encolarTrabajoPersistentePorPeso, encolarTrabajoImagenPersistente, registrarRecuperador, establecerContexto, recuperarPendientes, obtenerDirectorioTrabajo, limpiarTemporalesAbandonados, obtenerEstadoCola, comprobarMemoria, cerrarEntradaColaSticker, pausarColaSticker, reanudarColaSticker, esperarColaInactiva, esperarTrabajoActivo };
