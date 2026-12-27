'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const registry = require('../fuction/sticker/process-registry.cjs');
(async () => {
  const child = registry.registrarProceso(spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: 'ignore' }));
  await new Promise(resolve => setTimeout(resolve, 80));
  const result = await registry.cancelarProcesosActivos({ gracefulMs: 500, forceMs: 1200 });
  assert.equal(result.restantes, 0, 'No deben quedar procesos registrados activos.');
  assert.ok(child.exitCode !== null || child.signalCode !== null, 'Debe esperarse la finalización real del proceso.');
  console.log('OK: registro multimedia espera el cierre real de procesos antes de continuar.');
})().catch(error => { console.error(error); process.exitCode = 1; });
