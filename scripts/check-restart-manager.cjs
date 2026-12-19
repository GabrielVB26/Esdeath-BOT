'use strict';
const assert = require('node:assert/strict');
const { solicitarReinicioEsdeath } = require('../esdeath-restart-manager.cjs');

(async () => {
  globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
  let request;
  const result = await solicitarReinicioEsdeath({
    env: { BH_API_KEY: 'test-key', BH_DEPLOYMENT_ID: 'test-deployment' },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify({ ok: true, state: 'running' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
  });
  assert.equal(result.ok, true, 'La API debe aceptar el reinicio simulado.');
  assert.equal(result.pending, true, 'La respuesta running no debe confundirse con una reconexión nueva.');
  assert.equal(request.options.method, 'POST');
  assert.equal(JSON.parse(request.options.body).action, 'restart');
  assert.equal(globalThis.__ESDEATH_RESTART_IN_PROGRESS, true);
  globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
  console.log('OK: reinicio Bot-Hosting aceptado queda pendiente hasta confirmar la reconexión.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
