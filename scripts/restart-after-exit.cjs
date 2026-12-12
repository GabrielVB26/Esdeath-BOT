'use strict';

// Supervisor para instalaciones iniciadas directamente con `node index.js`.
// Espera a que el proceso anterior libere la sesión antes de iniciar start.sh.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const parentPid = Number(process.argv[2]);
const cwd = process.cwd();
const startScript = path.join(cwd, 'start.sh');

if (!Number.isInteger(parentPid) || parentPid <= 0 || !fs.existsSync(startScript)) {
  process.exit(1);
}

function sigueVivo(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

(async () => {
  const limite = Date.now() + 120000;
  while (sigueVivo(parentPid) && Date.now() < limite) {
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  if (sigueVivo(parentPid)) process.exit(1);

  const shell = process.env.PREFIX ? 'bash' : (process.env.SHELL || '/bin/bash');
  // Mantener el proceso dentro de la misma terminal/PTY (Termux y VPS).
  // No usar detached ni unref: la consola debe seguir mostrando los registros.
  const child = spawn(shell, [startScript], {
    cwd,
    detached: false,
    stdio: 'inherit',
    env: { ...process.env, ESDEATH_SUPERVISOR: '1' }
  });
  child.once('error', error => {
    console.error('[REINICIO] No se pudo iniciar start.sh:', error?.message || error);
    process.exitCode = 1;
  });
})().catch(() => process.exit(1));
