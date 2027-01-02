'use strict';

// Reaplica los cambios locales del flujo .update y de las tasas después de
// descargar la rama remota. Falla de forma segura si cambia la estructura base.
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(process.cwd(), 'index.js');
let source = fs.readFileSync(file, 'utf8');

// El propio adaptador debe sobrevivir al reemplazo de archivos de .update.
source = source.replace(
  "'esdeath-restart-manager.cjs', 'esdeath-apply-restart-adapter.cjs'",
  "'esdeath-restart-manager.cjs', 'esdeath-apply-restart-adapter.cjs', 'esdeath-apply-update-flow.cjs'"
);
source = source.replace(
  "nombre === 'esdeath-apply-restart-adapter.cjs') continue;",
  "nombre === 'esdeath-apply-restart-adapter.cjs' || nombre === 'esdeath-apply-update-flow.cjs') continue;"
);

const helper = `    const editarMensajeCarga = async (texto) => {
      await detenerAnimacionCarga();
      if (!mensajeCarga?.key) throw new Error('No se pudo conservar el mensaje de estado de la actualización.');
      await sock.sendMessage(from, { text: texto, edit: mensajeCarga.key });
    };
`;
if (!source.includes('const editarMensajeCarga = async (texto)')) {
  const anchor = /    const detenerAnimacionCarga = async \(\) => \{[\s\S]*?\n    \};/;
  if (!anchor.test(source)) throw new Error('No encontré la función que detiene la animación de actualización.');
  source = source.replace(anchor, match => `${match}\n${helper.trimEnd()}`);
}

source = source.replace(/'usdt','paralelo','canal'/g, "'usdt','canal'");
source = source.replace(/'usdt', 'paralelo',/g, "'usdt',");

const oldNoUpdate = /if \(local && local === remoto(?:\s*&&\s*[^)]*)?\) \{\s*await esperarMinimoAnimacion\(\);\s*await detenerAnimacionCarga\(\);\s*await sock\.sendMessage\(from, \{ text: '[^']*YA ESTÁ ACTUALIZADO[^']*', edit: mensajeCarga\.key \}\);\s*return;\s*\}/;
if (oldNoUpdate.test(source)) {
  source = source.replace(oldNoUpdate, `if (local && local === remoto) {
        await esperarMinimoAnimacion();
        await editarMensajeCarga('✅ *ESDEATH-BOT YA ESTÁ ACTUALIZADO*\\n\\nNo hay actualizaciones disponibles. El bot seguirá funcionando sin reiniciarse.');
        return;
      }`);
}
if (!source.includes("await editarMensajeCarga('❄️ *Actualización disponible.*")) {
  const anchor = /if \(local && local === remoto(?:\s*&&\s*[^)]*)?\) \{[\s\S]*?return;\s*\}/;
  if (anchor.test(source)) {
    source = source.replace(anchor, match => `${match}\n\n      await editarMensajeCarga('❄️ *Actualización disponible.*\\n\\nPreparando la nueva versión...');`);
  } else {
    // Este estado es solo informativo; nunca debe cancelar la instalación.
    console.log('[UPDATE] Se omitió el estado opcional de actualización disponible; se continúa con la instalación.');
  }
}

// Una restauración de index.js cambia su fecha de modificación. El monitor
// debe ignorar ese cambio controlado incluso después de liberar mantenimiento.
const watcherOriginal = "fs.watchFile('./index.js', (curr, prev) => {\\n    if (curr.mtime.getTime() !== prev.mtime.getTime()) {\\n        if (globalThis.__ESDEATH_UPDATE_IN_PROGRESS) return;";
const watcherProtegido = watcherOriginal.replace(
  'if (globalThis.__ESDEATH_UPDATE_IN_PROGRESS) return;',
  'if (globalThis.__ESDEATH_UPDATE_IN_PROGRESS || Date.now() < (globalThis.__ESDEATH_IGNORE_INDEX_RELOAD_UNTIL || 0)) return;'
);
if (source.includes(watcherOriginal)) source = source.replace(watcherOriginal, watcherProtegido);

// Si una actualización falla, dar tiempo al monitor para recibir el cambio
// de fecha de index.js sin terminar el proceso que acaba de restaurarse.
const catchOriginal = "    } catch (e) {\n      await esperarMinimoAnimacion();";
const catchProtegido = "    } catch (e) {\n      globalThis.__ESDEATH_IGNORE_INDEX_RELOAD_UNTIL = Date.now() + 60000;\n      await esperarMinimoAnimacion();";
if (source.includes(catchOriginal)) source = source.replace(catchOriginal, catchProtegido);
if (!source.includes("await editarMensajeCarga('❄️ *Aplicando actualización...*")) {
  const anchor = /      \/\/ Copia de seguridad del código y datos locales antes de reemplazar archivos\./;
  if (!anchor.test(source)) throw new Error('No encontré el punto de aplicación para informar su comienzo.');
  source = source.replace(anchor, "      await editarMensajeCarga('❄️ *Aplicando actualización...*\\n\\nIncorporando los archivos de la nueva versión.');\n\n" + '      // Copia de seguridad del código y datos locales antes de reemplazar archivos.');
}

source = source.replace(
  /text: '❄️ \*ESDEATH-BOT\*\\n\\n✅ ¡Bot reiniciado correctamente!\\n🧊 Conexión restablecida\.'/,
  "text: '❄️ *ESDEATH-BOT*\\n\\n✅ *¡Actualización completada correctamente!*\\n🟢 El bot está conectado y funcionando.'"
);
source = source.replace(
  /await sock\.sendMessage\(from, \{ text: '✅ \*ACTUALIZACIÓN APLICADA\*\\n\\n♻️ Solicitando reinicio para aplicar los cambios\.\.\.', edit: mensajeCarga\.key \}\);/,
  "await editarMensajeCarga('✅ *Actualización aplicada correctamente.*\\n\\n♻️ El bot se reiniciará en unos momentos...');"
);

// Mantener los errores dentro del mensaje inicial, sin crear avisos adicionales.
source = source.replace(
  /if \(mensajeCarga\?\.key\) await sock\.sendMessage\(from, \{ text: errorText, edit: mensajeCarga\.key \}\); else await enviar\(errorText\);/,
  "if (mensajeCarga?.key) { try { await sock.sendMessage(from, { text: errorText, edit: mensajeCarga.key }); } catch (errorEdicion) { console.error('[UPDATE] No se pudo editar el mensaje de estado:', errorEdicion?.message || errorEdicion); } } else await enviar(errorText);"
);
source = source.replace(
  /await sock\.sendMessage\(from, \{ text: textoError \}\);/,
  "try { await sock.sendMessage(from, { text: textoError, edit: mensajeCarga.key }); } catch (errorEdicion) { console.error('[UPDATE] No se pudo editar el resultado del reinicio:', errorEdicion?.message || errorEdicion); }"
);
source = source.replace(
  /        await sock\.sendMessage\(from, \{ text: '⏳ Bot-Hosting aceptó la solicitud\. Estoy esperando que el despliegue vuelva a estar disponible\.' \}\);/,
  '        // El mensaje ya informa que el bot se reiniciará; no se envía otro.'
);

// Sustituir el bloque de tasas completo para eliminar cualquier consulta,
// dato, comando o salida del dólar paralelo y usar el marco del menú.
const ratesStart = source.indexOf('// Tasas de Venezuela: datos públicos con caché de 60 segundos.');
if (ratesStart >= 0) {
  const ratesBreak = source.indexOf('\nbreak;', ratesStart);
  if (ratesBreak < 0) throw new Error('No encontré el final del bloque de tasas para retirar la tasa paralela.');
  const ratesEnd = ratesBreak + '\nbreak;'.length;
  const ratesBlock = "// Tasas de Venezuela: datos públicos con caché de 60 segundos.\ncase 'dolar': case 'bcv': case 'euro': case 'usdt': {\n  if (!isGroup) return enviar('❄️ Este comando solo funciona en grupos.');\n  const amountRaw = String(args[0] || '');\n  const amount = (comando === 'dolar' && !amountRaw) ? 1 : (amountRaw ? parseNumeroVE(amountRaw) : 1);\n  if (!Number.isFinite(amount) || amount <= 0) return enviar('⚠️ Indica una cantidad válida. Ejemplo: *.bcv 25*');\n  try {\n    let cache = globalThis.__ESDEATH_RATES_CACHE;\n    if (!cache || Date.now() - cache.at > 60_000) {\n      const response = await fetch('https://tasabcvhoy.com/wp-json/tasa/v1/latest', { signal: AbortSignal.timeout(10000) });\n      if (!response.ok) throw new Error(`HTTP ${response.status}`);\n      const data = await response.json();\n      if (!data?.rates) throw new Error('Respuesta de tasas incompleta');\n      cache = { at: Date.now(), data };\n      globalThis.__ESDEATH_RATES_CACHE = cache;\n    }\n    const rates = cache.data.rates;\n    const getRate = key => Number(rates?.[key]?.rate);\n    const usd = getRate('bcv_usd'), eur = getRate('bcv_eur'), binance = getRate('binance');\n    const fmt = n => Number(n).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });\n    const fechaBase = new Date(cache.at);\n    const fechaDia = fechaBase.toLocaleDateString('es-VE', { timeZone: 'America/Caracas', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });\n    const fechaHora = fechaBase.toLocaleTimeString('es-VE', { timeZone: 'America/Caracas', hour: 'numeric', minute: '2-digit', hour12: true });\n    const fechaBonita = `${fechaDia.charAt(0).toLocaleUpperCase('es') + fechaDia.slice(1)} · ${fechaHora}`;\n    const plantillas = {\n      dolar: { rate: usd, title: 'DÓLAR BCV', unit: 'USD', emoji: '🇺🇸' },\n      bcv: { rate: usd, title: 'DÓLAR BCV', unit: 'USD', emoji: '🇺🇸' },\n      euro: { rate: eur, title: 'EURO BCV', unit: 'EUR', emoji: '🇪🇺' },\n      usdt: { rate: binance, title: 'USDT BINANCE', unit: 'USDT', emoji: '🟡' }\n    };\n    const tarjeta = (item, cantidad = 1, mostrarAyuda = false) => {\n      if (!Number.isFinite(item.rate) || item.rate <= 0) return `${item.emoji} *${item.title}*\\n\\n⚠️ Tasa no disponible.`;\n      const total = item.rate * cantidad;\n      return `${item.emoji} *${item.title}*\\n\\n🇻🇪 ${fmt(cantidad)} ${item.unit} = *${fmt(total)} Bs.*\\n\\n🕒 ${fechaBonita}${mostrarAyuda ? `\\n\\nPara calcular otra cantidad, usa: *.${comando} 5*` : ''}`;\n    };\n    if (comando === 'dolar' && !amountRaw) {\n      const tasa = item => Number.isFinite(item.rate) && item.rate > 0 ? `Bs. ${fmt(item.rate)}` : 'No disponible';\n      const fechaCorta = fechaBase.toLocaleDateString('es-VE', { timeZone: 'America/Caracas', day: '2-digit', month: '2-digit', year: 'numeric' });\n      return enviar(`╭─〔 💵 *TASAS* 〕\\n│ 🇺🇸 Dólar BCV: ${tasa(plantillas.bcv)}\\n│ 🇪🇺 Euro BCV: ${tasa(plantillas.euro)}\\n│ 🟡 USDT Binance: ${tasa(plantillas.usdt)}\\n│\\n│ 🕒 Actualizado: ${fechaCorta}\\n╰────────────\\n\\n❄️ *Comandos:*\\n.bcv <cantidad>\\n.euro <cantidad>\\n.usdt <cantidad>`);\n    }\n    return enviar(tarjeta(plantillas[comando], amount, true));\n  } catch (e) {\n    console.error(`[ESDEATH/${comando.toUpperCase()}]`, e?.message || e);\n    return enviar('⚠️ No pude consultar las tasas en este momento. Inténtalo nuevamente más tarde.');\n  }\n}\nbreak;";
  source = source.slice(0, ratesStart) + ratesBlock + source.slice(ratesEnd);
}

// Retirar el alias de comando de cualquier lista que todavía lo conserve.
source = source.replace(/,\s*'paralelo'/g, '');
source = source.replace(/'paralelo',\s*/g, '');

const menuFile = path.join(process.cwd(), 'settings', 'Bot', 'Js', 'menu.js');
if (fs.existsSync(menuFile)) {
  const menu = fs.readFileSync(menuFile, 'utf8').replace(/^\s*│ \*paralelo\* - dólar paralelo\r?\n/gm, '');
  fs.writeFileSync(menuFile, menu, 'utf8');
}


// Mantener íntegra toda la configuración local de los grupos al actualizar.
// La limpieza anterior conservaba solo Json y podía borrar otras carpetas
// pertenecientes a settings/Grupo.
const oldGroupCleanup = `            if (elemento === 'Grupo') {
              const grupoDir = path.join(settingsDir, 'Grupo');
              for (const sub of fs.readdirSync(grupoDir)) {
                if (sub === 'Json') continue;
                fs.rmSync(path.join(grupoDir, sub), { recursive: true, force: true });
              }
              continue;
            }`;
const newGroupCleanup = `            // Toda la carpeta de grupos contiene datos locales; no borrar
            // subcarpetas ni archivos, aunque no estén dentro de Json.
            if (elemento === 'Grupo') continue;`;
if (source.includes(oldGroupCleanup)) source = source.replace(oldGroupCleanup, newGroupCleanup);
else if (!source.includes("if (elemento === 'Grupo') continue;")) throw new Error('No encontré el bloque de limpieza de settings/Grupo para preservarlo.');

const oldStatusHelper = `    const editarMensajeCarga = async (texto) => {
      await detenerAnimacionCarga();
      if (!mensajeCarga?.key) throw new Error('No se pudo conservar el mensaje de estado de la actualización.');
      await sock.sendMessage(from, { text: texto, edit: mensajeCarga.key });
    };`;
const newStatusHelper = `    const tiempoMinimoEstado = 3000;
    let ultimoCambioEstado = 0;
    const editarMensajeCarga = async (texto) => {
      await detenerAnimacionCarga();
      if (!mensajeCarga?.key) throw new Error('No se pudo conservar el mensaje de estado de la actualización.');
      const restanteEstado = tiempoMinimoEstado - (Date.now() - ultimoCambioEstado);
      if (ultimoCambioEstado && restanteEstado > 0) await esperar(restanteEstado);
      await sock.sendMessage(from, { text: texto, edit: mensajeCarga.key });
      ultimoCambioEstado = Date.now();
    };`;
if (source.includes(oldStatusHelper)) source = source.replace(oldStatusHelper, newStatusHelper);
else if (!source.includes('const tiempoMinimoEstado = 3000;')) throw new Error('No encontré el helper de estados para aplicar la pausa de 3 segundos.');

const initialMessage = "mensajeCarga = await sock.sendMessage(from, { text: textoCarga() }, { quoted: info });";
const initialMessageWithTimer = initialMessage + "\n      ultimoCambioEstado = Date.now();";
if (!source.includes(initialMessageWithTimer)) {
  if (!source.includes(initialMessage)) throw new Error('No encontré el envío inicial del mensaje de actualización.');
  source = source.replace(initialMessage, initialMessageWithTimer);
}
// Contar también las actualizaciones de la barra para que ningún cambio visual
// sustituya al anterior antes de que transcurran tres segundos.
source = source.replace(
  "try { await sock.sendMessage(from, { text: textoCarga(), edit: mensajeCarga.key }); } catch {}",
  "try { await sock.sendMessage(from, { text: textoCarga(), edit: mensajeCarga.key }); ultimoCambioEstado = Date.now(); } catch {}"
);
source = source.replace("animacionTimer = setInterval(() => { frameCarga++; void editarCarga(); }, 850);",
  "animacionTimer = setInterval(() => { frameCarga++; void editarCarga(); }, 3000);");
const oldError = `if (mensajeCarga?.key) { try { await sock.sendMessage(from, { text: errorText, edit: mensajeCarga.key }); } catch (errorEdicion) { console.error('[UPDATE] No se pudo editar el mensaje de estado:', errorEdicion?.message || errorEdicion); } } else await enviar(errorText);`;
const newError = `if (mensajeCarga?.key) { try { const restanteEstado = tiempoMinimoEstado - (Date.now() - ultimoCambioEstado); if (ultimoCambioEstado && restanteEstado > 0) await esperar(restanteEstado); await sock.sendMessage(from, { text: errorText, edit: mensajeCarga.key }); ultimoCambioEstado = Date.now(); } catch (errorEdicion) { console.error('[UPDATE] No se pudo editar el mensaje de estado:', errorEdicion?.message || errorEdicion); } } else await enviar(errorText);`;
if (source.includes(oldError)) source = source.replace(oldError, newError);
else if (!source.includes('const restanteEstado = tiempoMinimoEstado - (Date.now() - ultimoCambioEstado);')) throw new Error('No encontré el manejo de errores del actualizador.');

fs.writeFileSync(file, source, 'utf8');
console.log('[UPDATE] Flujo de estados y tasas sin dólar paralelo reaplicados.');
