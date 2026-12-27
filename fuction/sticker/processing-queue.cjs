'use strict';

// Cola universal FIFO: todos los trabajos multimedia comparten un único turno.
// La única excepción es el sticker estático de imagen, que se procesa fuera de aquí.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.join(process.cwd(), 'settings', 'cache', 'sticker-queue');
const jobsDir = path.join(root, 'jobs');
const statePath = path.join(root, 'pending.json');
const trabajos = [];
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
  pendientes.sort((a, b) => (a.queuedAt || 0) - (b.queuedAt || 0));
  const tmp = `${statePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 2, updatedAt: Date.now(), jobs: pendientes }, replacer));
  fs.renameSync(tmp, statePath);
}
function limpiarTrabajo(t) {
  if (t?.cleanupDir) { try { fs.rmSync(t.cleanupDir, { recursive: true, force: true }); } catch {} }
}
function resolverVacio() {
  if (activo || trabajos.length) return;
  for (const resolve of esperasVacio) resolve(true);
  esperasVacio.clear();
  try { escribirEstado(); } catch {}
}
async function ejecutarCola() {
  if (procesando || pausada) return;
  procesando = true;
  try {
    while (trabajos.length && !pausada) {
      const trabajo = trabajos.shift();
      activo = trabajo;
      escribirEstado();
      try {
        if (pausada) { trabajo.suspenderParaActualizacion = false; trabajos.unshift(trabajo); activo = null; escribirEstado(); break; }
        // La tarea incluye conversión y envío a WhatsApp; el turno no se libera antes.
        // La barrera garantiza que el aviso de cola se haya intentado enviar antes del procesamiento.
        if (trabajo.esperarAviso) await trabajo.avisoListo;
        const resultado = await trabajo.tarea();
        trabajo.completado = true;
        trabajo.resolve?.(resultado);
      } catch (error) {
        if (!trabajo.suspenderParaActualizacion) {
          trabajo.reject?.(error);
          console.error('[STICKER-QUEUE] Trabajo fallido:', error?.message || error);
        }
      } finally {
        if (trabajo.suspenderParaActualizacion && trabajo.descriptor && !trabajo.completado) {
          // El trabajo interrumpido vuelve a la cola persistente; se reintentará
          // desde su descriptor después de que el bot se reinicie.
          const handler = recuperadores.get(trabajo.descriptor.type);
          if (handler) {
            trabajo.tarea = () => handler(trabajo.descriptor.payload, contexto);
            trabajo.resolve?.({ suspendido: true });
            trabajo.reject = null;
            trabajo.resolve = null;
            trabajo.esperarAviso = false;
            trabajo.avisoListo = Promise.resolve();
            trabajo.suspenderParaActualizacion = false;
            trabajos.push(trabajo);
            trabajos.sort((a, b) => (a.queuedAt || 0) - (b.queuedAt || 0));
          } else {
            console.error('[STICKER-QUEUE] No existe recuperador para el trabajo interrumpido:', trabajo.descriptor.type);
          }
        } else {
          limpiarTrabajo(trabajo);
        }
        activo = null;
        for (const resolve of esperasActivo) resolve(true);
        esperasActivo.clear();
        escribirEstado();
      }
      if (trabajos.length && !pausada) await esperar(30);
    }
  } finally {
    procesando = false;
    resolverVacio();
    if (trabajos.length && !pausada) queueMicrotask(() => void ejecutarCola());
  }
}
function agregarTrabajo(tarea, descriptor = null, opciones = {}) {
  if (typeof tarea !== 'function') return Promise.reject(new TypeError('La tarea multimedia no es válida.'));
  if (!aceptando) {
    if (opciones.cleanupDir) { try { fs.rmSync(opciones.cleanupDir, { recursive: true, force: true }); } catch {} }
    return Promise.reject(new Error('Esdeath-BOT está preparando una actualización. Inténtalo cuando termine.'));
  }
  const trabajo = {
    tarea, descriptor, cleanupDir: opciones.cleanupDir || descriptor?.cleanupDir || null,
    queuedAt: descriptor?.queuedAt || Date.now(), resolve: null, reject: null
  };
  let liberarAviso;
  trabajo.esperarAviso = opciones.esperarAviso === true;
  trabajo.avisoListo = trabajo.esperarAviso
    ? new Promise(resolve => { liberarAviso = resolve; })
    : Promise.resolve();
  const promise = new Promise((resolve, reject) => {
    trabajo.resolve = resolve;
    trabajo.reject = reject;
    trabajos.push(trabajo);
    try { escribirEstado(); }
    catch (error) { trabajos.pop(); limpiarTrabajo(trabajo); reject(error); liberarAviso?.(); return; }
    void ejecutarCola();
  });
  // Posición calculada al consultarla, no congelada al momento de encolar.
  Object.defineProperty(promise, 'position', {
    enumerable: true,
    get() {
      if (activo === trabajo) return 1;
      const index = trabajos.indexOf(trabajo);
      return index < 0 ? 1 : index + (activo ? 1 : 0) + 1;
    }
  });
  trabajo.liberarAviso = () => { if (liberarAviso) { const liberar = liberarAviso; liberarAviso = null; liberar(); } };
  promise.iniciar = () => trabajo.liberarAviso?.();
  return promise;
}
function encolarProcesamientoSticker(tarea, opciones = {}) { return agregarTrabajo(tarea, null, opciones); }
function encolarTrabajoPersistente(tipo, payload, tarea, opciones = {}) {
  if (!recuperadores.has(tipo)) {
    if (opciones.cleanupDir) { try { fs.rmSync(opciones.cleanupDir, { recursive: true, force: true }); } catch {} }
    return Promise.reject(new Error(`No hay recuperador registrado para el trabajo ${tipo}.`));
  }
  const descriptor = { id: opciones.id || crypto.randomUUID(), type: tipo, payload, queuedAt: Date.now(), cleanupDir: opciones.cleanupDir || null };
  return agregarTrabajo(tarea, descriptor, opciones);
}
// Alias de compatibilidad: todos los tipos se insertan en la misma cola FIFO.
function encolarTrabajoPersistentePorPeso(tipo, payload, tarea, opciones = {}) {
  return encolarTrabajoPersistente(tipo, payload, tarea, opciones);
}
function encolarTrabajoEnCola(tipo, payload, tarea, opciones = {}) {
  if (opciones.persist === false) return agregarTrabajo(tarea, null, opciones);
  return encolarTrabajoPersistente(tipo, payload, tarea, opciones);
}
function encolarTrabajoImagenPersistente(tipo, payload, tarea, opciones = {}) {
  return encolarTrabajoPersistente(tipo, payload, tarea, opciones);
}
function registrarRecuperador(tipo, handler) { if (typeof handler === 'function') recuperadores.set(tipo, handler); }
function establecerContexto(nuevoContexto = {}) { contexto = { ...contexto, ...nuevoContexto }; }
async function recuperarPendientes(nuevoContexto = {}) {
  establecerContexto(nuevoContexto);
  if (!fs.existsSync(statePath)) return { recuperados: 0 };
  let estado;
  try { estado = JSON.parse(fs.readFileSync(statePath, 'utf8'), reviver); }
  catch { return { recuperados: 0, error: 'estado ilegible' }; }
  const guardados = Array.isArray(estado.jobs) ? estado.jobs.slice() : [];
  // Compatibilidad con archivos antiguos: queueLane se ignora y se recupera por
  // queuedAt, reconstruyendo una única secuencia global.
  guardados.sort((a, b) => (a.queuedAt || 0) - (b.queuedAt || 0));
  let recuperados = 0;
  for (const descriptor of guardados) {
    if (!descriptor?.id || !descriptor?.type || !recuperadores.has(descriptor.type)) continue;
    if (trabajos.some(t => t.descriptor?.id === descriptor.id) || activo?.descriptor?.id === descriptor.id) continue;
    const handler = recuperadores.get(descriptor.type);
    trabajos.push({ descriptor, queuedAt: descriptor.queuedAt || Date.now(), cleanupDir: descriptor.cleanupDir || null, tarea: () => handler(descriptor.payload, contexto), resolve: null, reject: null });
    recuperados++;
  }
  escribirEstado();
  if (recuperados) void ejecutarCola();
  return { recuperados };
}
function cerrarEntradaColaSticker() { aceptando = false; return obtenerEstadoCola(); }
function pausarColaSticker() { pausada = true; return obtenerEstadoCola(); }
function prepararActualizacion() {
  // Bloquea nuevas solicitudes y evita que empiece otro trabajo.
  aceptando = false;
  pausada = true;
  if (activo) {
    if (!activo.descriptor) {
      throw new Error('El trabajo multimedia activo no tiene un descriptor recuperable; no se puede interrumpir sin riesgo de perderlo.');
    }
    activo.suspenderParaActualizacion = true;
    // Libera el turno si todavía esperaba que se enviara el aviso de posición.
    activo.liberarAviso?.();
  }
  escribirEstado();
  return obtenerEstadoCola();
}
function reanudarColaSticker() { aceptando = true; pausada = false; void ejecutarCola(); return obtenerEstadoCola(); }
function esperarConjunto(set, condicionCumplida, timeoutMs) {
  if (condicionCumplida()) return Promise.resolve(true);
  return new Promise(resolve => {
    let finalizado = false;
    const terminar = resultado => {
      if (finalizado) return;
      finalizado = true; clearTimeout(timer); set.delete(notificar); resolve(resultado);
    };
    const notificar = () => terminar(true);
    const timer = setTimeout(() => terminar(false), timeoutMs);
    set.add(notificar);
  });
}
function esperarTrabajoActivo(timeoutMs = 120000) { return esperarConjunto(esperasActivo, () => !activo, timeoutMs); }
function esperarColaInactiva(timeoutMs = 120000) { return esperarConjunto(esperasVacio, () => !procesando && !activo && !trabajos.length, timeoutMs); }
function obtenerEstadoCola() {
  return { enEspera: trabajos.length, procesando: Boolean(activo), pausada, aceptando,
    persistentes: trabajos.filter(t => t.descriptor).length + (activo?.descriptor ? 1 : 0),
    colaUniversalEnEspera: trabajos.length, colaUniversalActiva: Boolean(activo),
    s2RapidaEnEspera: 0, s2PesadaEnEspera: 0, s2RapidaActiva: false, s2PesadaActiva: false,
    audioEnEspera: 0, tomp3EnEspera: 0, tomp4EnEspera: 0, colasEspecialesActivas: [] };
}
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
    const candidato = job.cleanupDir ? path.resolve(job.cleanupDir) : path.join(jobsDir, String(job.id || '').replace(/[^a-z0-9_-]/gi, '_'));
    if (path.dirname(candidato) === path.resolve(jobsDir)) guardados.add(path.basename(candidato));
  }
  let eliminados = 0;
  for (const nombre of fs.readdirSync(jobsDir)) {
    if (!guardados.has(nombre)) {
      const candidato = path.join(jobsDir, nombre);
      try { const stat = fs.lstatSync(candidato); if (stat.isDirectory() || stat.isSymbolicLink()) { fs.rmSync(candidato, { recursive: true, force: true }); eliminados++; } } catch {}
    }
  }
  return eliminados;
}

module.exports = { serializarPayload, encolarProcesamientoSticker, encolarTrabajoPersistente, encolarTrabajoPersistentePorPeso, encolarTrabajoEnCola, encolarTrabajoImagenPersistente, registrarRecuperador, establecerContexto, recuperarPendientes, obtenerDirectorioTrabajo, limpiarTemporalesAbandonados, obtenerEstadoCola, comprobarMemoria, cerrarEntradaColaSticker, pausarColaSticker, prepararActualizacion, reanudarColaSticker, esperarColaInactiva, esperarTrabajoActivo };
