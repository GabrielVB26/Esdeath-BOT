'use strict';

// Reaplica el adaptador después de que .update descargue el código de GitHub.
// Si el formato remoto cambia de forma incompatible, falla de manera segura:
// el actualizador puede restaurar la copia previa en lugar de dejar media versión.
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(process.cwd(), 'index.js');
let source = fs.readFileSync(file, 'utf8');

const importLine = "const { solicitarReinicioEsdeath } = require('./esdeath-restart-manager.cjs');";
if (!source.includes(importLine)) {
  const anchor = "const path = require('path')";
  if (!source.includes(anchor)) throw new Error('No encontré el punto seguro para importar el adaptador de reinicio.');
  source = source.replace(anchor, `${anchor}\n${importLine}`);
}

const oldNotice = /          if \(aviso\?\.chat && aviso\?\.text\) \{\n            await sock\.sendMessage\(aviso\.chat, \{ text: aviso\.text \}\);\n            fs\.rmSync\(avisoReinicioPath, \{ force: true \}\);\n          \} else \{\n            fs\.rmSync\(avisoReinicioPath, \{ force: true \}\);\n          \}/;
if (oldNotice.test(source)) {
  source = source.replace(oldNotice, `          if (aviso?.expiresAt && Date.now() > aviso.expiresAt) {\n            fs.rmSync(avisoReinicioPath, { force: true });\n          } else if (aviso?.chat && aviso?.text) {\n            await sock.sendMessage(aviso.chat, { text: aviso.text });\n            fs.rmSync(avisoReinicioPath, { force: true });\n          } else {\n            fs.rmSync(avisoReinicioPath, { force: true });\n          }`);
} else if (!source.includes('aviso?.expiresAt')) {
  throw new Error('No encontré el bloque de confirmación posterior a la reconexión.');
}

// El aviso de .update expira si el panel no llega a completar el reinicio.
source = source.replace(
  /        createdAt: new Date\(\)\.toISOString\(\),\n        text: '❄️ \*ESDEATH-BOT\*\\n\\n✅ ¡Bot reiniciado correctamente!\\n🧊 Conexión restablecida\.'/,
  "        createdAt: new Date().toISOString(),\n        expiresAt: Date.now() + 10 * 60 * 1000,\n        text: '❄️ *ESDEATH-BOT*\\n\\n✅ ¡Bot reiniciado correctamente!\\n🧊 Conexión restablecida.'"
);

const updaterPattern = /      reinicioProgramado = true;\n[\s\S]*?(?=    \} catch \(e\) \{)/;
const updaterReplacement = `      reinicioProgramado = true;
      const resultadoReinicio = await solicitarReinicioEsdeath();
      if (!resultadoReinicio.ok) {
        reinicioProgramado = false;
        globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false;
        if (!resultadoReinicio.keepNotice) fs.rmSync(avisoReinicioPath, { force: true });
        const detalle = resultadoReinicio.error || 'No se pudo solicitar el reinicio.';
        const textoError = resultadoReinicio.uncertain ? '⚠️ *NO SE PUDO CONFIRMAR EL REINICIO*\\n\\n' + detalle + '\\n\\nNo forcé el apagado del bot. Comprueba el estado en el panel; si el reinicio se completa, la nueva conexión enviará la confirmación.' : '⚠️ *ACTUALIZACIÓN INSTALADA, PERO SIN REINICIO*\\n\\n' + detalle + '\\n\\nEl bot permanece encendido. Revisa la configuración del servidor o reinícialo desde el panel.';
        await sock.sendMessage(from, { text: textoError });
      } else if (resultadoReinicio.pending) {
        const desbloquearActualizacion = setTimeout(() => { globalThis.__ESDEATH_UPDATE_IN_PROGRESS = false; }, 60000);
        desbloquearActualizacion.unref?.();
        await sock.sendMessage(from, { text: '⏳ Bot-Hosting aceptó la solicitud. Estoy esperando que el despliegue vuelva a estar disponible.' });
      }
`;
if (updaterPattern.test(source)) {
  source = source.replace(updaterPattern, updaterReplacement);
} else if (!source.includes('const resultadoReinicio = await solicitarReinicioEsdeath();')) {
  throw new Error('No encontré el bloque de reinicio de .update para adaptarlo.');
}
source = source.replace(
  "await sock.sendMessage(from, { text: '✅ *ACTUALIZACIÓN INSTALADA*\\n\\n♻️ Esdeath-BOT se reiniciará para aplicar los cambios.', edit: mensajeCarga.key });",
  "await sock.sendMessage(from, { text: '✅ *ACTUALIZACIÓN INSTALADA*\\n\\n♻️ Solicitando reinicio para aplicar los cambios...', edit: mensajeCarga.key });"
);

// Mantener el texto solicitado en futuras actualizaciones.
source = source.replace(
  "await sock.sendMessage(from, { text: '✅ *ACTUALIZACIÓN INSTALADA*\\n\\n♻️ Solicitando reinicio para aplicar los cambios...', edit: mensajeCarga.key });",
  "await sock.sendMessage(from, { text: '❄️ *ACTUALIZACIÓN DISPONIBLE*\\n\\n♻️ Iniciando actualización...', edit: mensajeCarga.key });"
);

const restartPattern = /case 'reiniciar': \{[\s\S]*?\n\}break;/;
const restartReplacement = `case 'reiniciar': {
  if (!isOwner) return enviar(respuesta.miowner);
  // Esperar a que WhatsApp confirme el envío antes de reemplazar el proceso.
  await sock.sendMessage(from, { text: '❄️ *Por órdenes del creador, voy a reiniciar mi presencia...*' }, { quoted: info });
  console.log('[REINICIO] Solicitud del creador.');

  const avisoReinicioPath = path.join(process.cwd(), '.esdeath-restart-notice.json');
  fs.writeFileSync(avisoReinicioPath, JSON.stringify({
    chat: from,
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + 10 * 60 * 1000,
    text: '❄️ *ESDEATH-BOT*\\n\\n✅ ¡Bot reiniciado correctamente!\\n🧊 Conexión restablecida.'
  }), 'utf8');

  const resultadoReinicio = await solicitarReinicioEsdeath();
  if (!resultadoReinicio.ok) {
    if (!resultadoReinicio.keepNotice) fs.rmSync(avisoReinicioPath, { force: true });
    console.error('[REINICIO] No se pudo completar la solicitud:', resultadoReinicio.error || 'Error desconocido');
    const detalle = resultadoReinicio.error || 'Error desconocido';
    if (resultadoReinicio.uncertain) return enviar('⚠️ *NO SE PUDO CONFIRMAR EL REINICIO*\\n\\n' + detalle + '\\n\\nNo forcé el apagado del bot. Comprueba el estado en el panel. Si el reinicio se completa, la nueva conexión enviará la confirmación.');
    return enviar('⚠️ *NO SE PUDO SOLICITAR EL REINICIO*\\n\\n' + detalle + '\\n\\nEl bot permanece encendido. Puedes reiniciarlo desde el panel.');
  }
  if (resultadoReinicio.pending) {
    return enviar('⏳ *REINICIO SOLICITADO*\\n\\nBot-Hosting aceptó la solicitud, pero todavía no confirmó que el despliegue volvió a estar activo.');
  }
  return;
}
break;`;
if (restartPattern.test(source)) {
  source = source.replace(restartPattern, restartReplacement);
} else if (!source.includes('const resultadoReinicio = await solicitarReinicioEsdeath();')) {
  throw new Error('No encontré el comando .reiniciar para adaptarlo.');
}

fs.writeFileSync(file, source, 'utf8');
console.log('[REINICIO] Adaptador aplicado.');
