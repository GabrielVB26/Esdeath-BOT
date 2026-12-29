'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

/**
 * Un solo enrutador de reinicio para los dos comandos (.update y .reiniciar).
 * - Bot-Hosting: solicita el reinicio a la API oficial del panel.
 * - Termux directo: usa el supervisor en primer plano.
 * - start.sh: sale con código 0 para que su bucle vuelva a iniciar el bot.
 */
async function solicitarReinicioEsdeath(options = {}) {
  const env = options.env || process.env;
  const cwd = options.cwd || process.cwd();
  const spawnImpl = options.spawnImpl || spawn;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const exitImpl = options.exitImpl || ((code) => process.exit(code));
  const setTimeoutImpl = options.setTimeoutImpl || setTimeout;

  if (globalThis.__ESDEATH_RESTART_IN_PROGRESS) {
    return { ok: false, busy: true, error: 'Ya hay un reinicio en curso.' };
  }
  globalThis.__ESDEATH_RESTART_IN_PROGRESS = true;

  // No reiniciar mientras Baileys tenga escrituras de autenticación pendientes.
  // Esto evita truncar creds.json si el creador reinicia justo tras creds.update.
  let flushTimeout;
  if (typeof globalThis.__ESDEATH_FLUSH_AUTH_STATE === 'function') {
    try {
      await Promise.race([
        globalThis.__ESDEATH_FLUSH_AUTH_STATE(),
        new Promise((_, reject) => {
          flushTimeout = setTimeoutImpl(
            () => reject(new Error('Las credenciales siguen guardándose; inténtalo de nuevo en unos segundos.')),
            15000
          );
        })
      ]);
    } catch (error) {
      if (flushTimeout) clearTimeout(flushTimeout);
      globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
      return {
        ok: false,
        keepNotice: false,
        error: `Reinicio cancelado para proteger la sesión de WhatsApp: ${error?.message || error}`
      };
    }
  }
  if (flushTimeout) clearTimeout(flushTimeout);

  const apiKey = env.BH_API_KEY || env.BH_KEY;
  const deploymentId = env.BH_DEPLOYMENT_ID;
  const esBotHosting = Boolean(
    env.P_SERVER_UUID || env.BOT_HOSTING === '1' || apiKey || deploymentId
  );

  // Bot-Hosting siempre se atiende antes de ESDEATH_SUPERVISOR: no se debe
  // lanzar start.sh dentro del contenedor ni apagar el proceso por cuenta propia.
  if (esBotHosting) {
    if (!apiKey || !deploymentId) {
      globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
      return {
        ok: false,
        keepNotice: false,
        error: 'Faltan BH_API_KEY y BH_DEPLOYMENT_ID en las variables de entorno de Bot-Hosting.'
      };
    }
    if (typeof fetchImpl !== 'function') {
      globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
      return { ok: false, keepNotice: false, error: 'Esta versión de Node.js no dispone de fetch.' };
    }

    const controller = new AbortController();
    // El panel espera a que el proceso se estabilice y devuelve su estado final.
    // Damos margen adicional al tiempo de espera interno para evitar falsos timeouts.
    const timeout = setTimeoutImpl(() => controller.abort(), 45000);
    try {
      const response = await fetchImpl(
        `https://bot-hosting.net/api/v1/deployments/${encodeURIComponent(deploymentId)}/power`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ action: 'restart', waitSeconds: 30 }),
          signal: controller.signal
        }
      );
      let data = {};
      try { data = await response.json(); } catch {}

      if (!response.ok || data?.ok !== true) {
        globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
        const detail = data?.error || data?.message || data?.hint || `HTTP ${response.status}`;
        return { ok: false, keepNotice: false, error: `Bot-Hosting rechazó el reinicio: ${detail}` };
      }

      // "ok" solo confirma que el panel aceptó la orden. También comprobamos
      // el estado que devuelve tras esperar a que el proceso se estabilice.
      let resultadoFinal = data;
      // Si el reinicio aceptado deja el despliegue offline, intentar iniciarlo
      // una sola vez para no abandonar el servidor apagado.
      if (data.state === 'offline') {
        console.error('[REINICIO] El reinicio terminó offline; solicitando un arranque de recuperación.');
        const controllerInicio = new AbortController();
        const timeoutInicio = setTimeoutImpl(() => controllerInicio.abort(), 45000);
        try {
          const respuestaInicio = await fetchImpl(
            `https://bot-hosting.net/api/v1/deployments/${encodeURIComponent(deploymentId)}/power`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({ action: 'start', waitSeconds: 30 }),
              signal: controllerInicio.signal
            }
          );
          let datosInicio = {};
          try { datosInicio = await respuestaInicio.json(); } catch {}
          if (respuestaInicio.ok && datosInicio?.ok === true) resultadoFinal = datosInicio;
          else {
            const detalleInicio = datosInicio?.error || datosInicio?.message || `HTTP ${respuestaInicio.status}`;
            throw new Error(detalleInicio);
          }
        } catch (errorInicio) {
          globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
          console.error('[REINICIO] Falló el arranque de recuperación:', errorInicio?.message || errorInicio);
          return {
            ok: false,
            keepNotice: true,
            error: `El reinicio dejó el despliegue offline y tampoco se pudo iniciar automáticamente: ${errorInicio?.message || errorInicio}`
          };
        } finally {
          clearTimeout(timeoutInicio);
        }
      }

      if (resultadoFinal.state !== 'running') {
        globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
        const detalleEstado = resultadoFinal.state || 'desconocido';
        const detalle = resultadoFinal.hint || 'El panel no confirmó que el proceso haya vuelto a ejecutarse.';
        console.error('[REINICIO] Bot-Hosting no confirmó un despliegue running.', {
          state: detalleEstado,
          logs: Array.isArray(resultadoFinal.logs) ? resultadoFinal.logs.slice(-12) : []
        });
        return {
          ok: false,
          keepNotice: true,
          error: `Bot-Hosting no pudo dejar el despliegue en ejecución (estado "${detalleEstado}"). ${detalle}`
        };
      }

      // "running" todavía no garantiza que WhatsApp haya conectado; el aviso
      // final se confirma desde connection=open en el proceso nuevo.
      const unlock = setTimeoutImpl(() => { globalThis.__ESDEATH_RESTART_IN_PROGRESS = false; }, 60000);
      unlock?.unref?.();
      return {
        ok: true,
        pending: true,
        keepNotice: true,
        state: data.state,
        error: data.hint || 'Bot-Hosting reinició el proceso; falta confirmar la conexión de WhatsApp.'
      };
    } catch (error) {
      // Un corte de red durante el POST es ambiguo: el panel pudo haber iniciado
      // el reinicio antes de que el contenedor perdiera la conexión. Conservamos
      // el aviso con vencimiento para que el proceso nuevo lo confirme si arranca.
      globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
      return {
        ok: false,
        uncertain: true,
        keepNotice: true,
        error: `No se pudo confirmar la respuesta de Bot-Hosting: ${error?.message || error}`
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  // Si start.sh ya supervisa el proceso, basta salir: su bucle lo levantará.
  if (env.ESDEATH_SUPERVISOR === '1') {
    setTimeoutImpl(() => exitImpl(0), 900);
    return { ok: true, mode: 'supervisor' };
  }

  // Instalación iniciada directamente con `node index.js` dentro de Termux.
  // execve reemplaza este mismo proceso por el nuevo Node: el shell de Termux
  // sigue esperando al mismo PID y nunca recupera el prompt entre reinicios.
  // Así no se crea un proceso huérfano ni una segunda instancia supervisora.
  const esTermux = Boolean(
    env.TERMUX_VERSION || String(env.PREFIX || '').includes('/com.termux/')
  );
  if (esTermux) {
    if (typeof process.execve !== 'function') {
      globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
      return {
        ok: false,
        keepNotice: false,
        error: 'Tu versión de Node.js no admite el reinicio en primer plano. Actualiza Node.js en Termux a una versión 22.16 o superior.'
      };
    }
    try {
      const argumentos = [process.execPath, ...process.argv.slice(1)];
      process.execve(process.execPath, argumentos, { ...env });
      // execve no debe regresar cuando tiene éxito.
      throw new Error('execve terminó inesperadamente sin reemplazar el proceso.');
    } catch (error) {
      globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
      return {
        ok: false,
        keepNotice: false,
        error: `No se pudo reiniciar Esdeath-BOT en la misma terminal: ${error?.message || error}`
      };
    }
  }

  globalThis.__ESDEATH_RESTART_IN_PROGRESS = false;
  return {
    ok: false,
    keepNotice: false,
    error: 'No pude identificar Termux ni Bot-Hosting. Inicia el bot con start.sh o configura las variables de Bot-Hosting.'
  };
}

module.exports = { solicitarReinicioEsdeath };
