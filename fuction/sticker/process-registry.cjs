'use strict';
const procesos = new Set();
function registrarProceso(proceso) {
  if (!proceso || typeof proceso.kill !== 'function') return proceso;
  procesos.add(proceso);
  const liberar = () => procesos.delete(proceso);
  proceso.once('close', liberar);
  proceso.once('error', liberar);
  return proceso;
}
function obtenerCantidadProcesosActivos() { return procesos.size; }
function esperarCierre(proceso, timeoutMs) {
  if (!proceso || proceso.exitCode !== null || proceso.signalCode !== null) return Promise.resolve(true);
  return new Promise(resolve => {
    let terminado = false;
    const fin = () => { if (terminado) return; terminado = true; clearTimeout(timer); resolve(true); };
    proceso.once('close', fin);
    proceso.once('exit', fin);
    const timer = setTimeout(() => { if (terminado) return; terminado = true; resolve(false); }, timeoutMs);
  });
}
async function cancelarProcesosActivos(opciones = {}) {
  const gracefulMs = opciones.gracefulMs ?? 1500;
  const forceMs = opciones.forceMs ?? 2500;
  let cancelados = 0;
  for (const proceso of [...procesos]) {
    if (proceso.exitCode !== null || proceso.signalCode !== null) { procesos.delete(proceso); continue; }
    try { proceso.kill('SIGTERM'); cancelados++; } catch {}
    if (!(await esperarCierre(proceso, gracefulMs))) {
      try { proceso.kill('SIGKILL'); } catch {}
      await esperarCierre(proceso, forceMs);
    }
    if (proceso.exitCode !== null || proceso.signalCode !== null) procesos.delete(proceso);
  }
  return { cancelados, restantes: procesos.size };
}
module.exports = { registrarProceso, obtenerCantidadProcesosActivos, cancelarProcesosActivos };
