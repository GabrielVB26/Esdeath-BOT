'use strict';

// Reaplica el adaptador después de que .update descargue el código de GitHub.
// Si el formato remoto cambia de forma incompatible, falla de manera segura:
// el actualizador puede restaurar la copia previa en lugar de dejar media versión.
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(process.cwd(), 'index.js');
let source = fs.readFileSync(file, 'utf8');

// Reemplazar el watcher ya registrado en el proceso actual. El index.js en disco
// todavía no está cargado en memoria; sin esto, el watcher antiguo ejecutaría
// process.exit() después de un rollback aunque el archivo ya se haya restaurado.
globalThis.__ESDEATH_IGNORE_INDEX_RELOAD_UNTIL = Date.now() + 60000;
fs.unwatchFile('./index.js');
fs.watchFile('./index.js', (curr, prev) => {
  if (curr.mtime.getTime() !== prev.mtime.getTime()) {
    if (globalThis.__ESDEATH_UPDATE_IN_PROGRESS || Date.now() < (globalThis.__ESDEATH_IGNORE_INDEX_RELOAD_UNTIL || 0)) return;
    console.log('[❗] ¡Atención Esdeath! El archivo Index fue modificado. Reiniciando...');
    process.exit();
  }
});


const importLine = "const { solicitarReinicioEsdeath } = require('./esdeath-restart-manager.cjs');";
if (!source.includes(importLine)) {
  const anchor = "const path = require('path')";
  if (!source.includes(anchor)) throw new Error('No encontré el punto seguro para importar el adaptador de reinicio.');
  source = source.replace(anchor, `${anchor}\n${importLine}`);
}


 // Evitar confirmar la versión antes de que el nuevo proceso recupere WhatsApp.
 const markerWrite = "      fs.writeFileSync(path.join(cwd, '.esdeath-update-commit'), remoto + '\\n', 'utf8');";
 const pendingWrite = "      fs.writeFileSync(path.join(cwd, '.esdeath-update-pending-commit'), remoto + '\\n', 'utf8');";
 if (source.includes(markerWrite)) source = source.replace(markerWrite, pendingWrite);
 else if (!source.includes("'.esdeath-update-pending-commit'), remoto")) {
   throw new Error('No encontré la escritura del identificador de versión para convertirla en pendiente.');
 }
 source = source.replace(
   "'README.md', '.esdeath-update-commit', '.esdeath-restart-notice.json'",
   "'README.md', '.esdeath-update-commit', '.esdeath-update-pending-commit', '.esdeath-restart-notice.json'"
 );
 source = source.replace(
   "nombre === '.esdeath-update-commit' || nombre === '.esdeath-restart-notice.json'",
   "nombre === '.esdeath-update-commit' || nombre === '.esdeath-update-pending-commit' || nombre === '.esdeath-restart-notice.json'"
 );
 const openAnchor = '    } else if (connection === "open") {';
 const promotion = `
      // Confirmar la versión instalada únicamente tras recuperar WhatsApp.
      const marcadorPendientePath = path.join(process.cwd(), '.esdeath-update-pending-commit');
      try {
        if (fs.existsSync(marcadorPendientePath)) {
          const commitPendiente = fs.readFileSync(marcadorPendientePath, 'utf8').trim();
          if (/^[a-f0-9]{40}$/i.test(commitPendiente)) {
            fs.writeFileSync(path.join(process.cwd(), '.esdeath-update-commit'), commitPendiente + '\\n', 'utf8');
            fs.rmSync(marcadorPendientePath, { force: true });
            console.log('[UPDATE] Versión confirmada después de reconectar WhatsApp:', commitPendiente);
          } else {
            console.error('[UPDATE] El identificador pendiente no es válido; se conserva para diagnóstico.');
          }
        }
      } catch (errorMarcador) {
        console.error('[UPDATE] No se pudo confirmar la versión después de reconectar:', errorMarcador?.message || errorMarcador);
      }
`;
 if (!source.includes('const marcadorPendientePath')) {
   if (!source.includes(openAnchor)) throw new Error('No encontré connection=open para confirmar la versión.');
   source = source.replace(openAnchor, openAnchor + promotion);
 }

const noticeBlock = /      try \{\n        if \(fs\.existsSync\(avisoReinicioPath\)\) \{[\s\S]*?\n      \} catch \(avisoError\) \{/;
const retryNoticeBlock = `      try {
        if (fs.existsSync(avisoReinicioPath)) {
          const aviso = JSON.parse(fs.readFileSync(avisoReinicioPath, 'utf8'));
          if (aviso?.expiresAt && Date.now() > aviso.expiresAt) {
            fs.rmSync(avisoReinicioPath, { force: true });
          } else if (aviso?.chat && aviso?.text && aviso?.sendNewMessage === true) {
            let enviado = false;
            for (let intento = 1; intento <= 3 && !enviado; intento++) {
              try {
                await sock.sendMessage(aviso.chat, { text: aviso.text });
                enviado = true;
              } catch (errorEnvio) {
                if (intento === 3) throw errorEnvio;
                await new Promise(resolve => setTimeout(resolve, 2000));
              }
            }
            if (enviado) fs.rmSync(avisoReinicioPath, { force: true });
          } else if (aviso?.chat && aviso?.text && aviso?.messageKey) {
            let editado = false;
            for (let intento = 1; intento <= 3 && !editado; intento++) {
              try {
                await sock.sendMessage(aviso.chat, { text: aviso.text, edit: aviso.messageKey });
                editado = true;
              } catch (errorEnvio) {
                if (intento === 3) throw errorEnvio;
                await new Promise(resolve => setTimeout(resolve, 2000));
              }
            }
            if (editado) fs.rmSync(avisoReinicioPath, { force: true });
          } else if (aviso?.chat && aviso?.text) {
            await sock.sendMessage(aviso.chat, { text: aviso.text });
            fs.rmSync(avisoReinicioPath, { force: true });
          } else {
            fs.rmSync(avisoReinicioPath, { force: true });
          }
        }
      } catch (avisoError) {`;
if (noticeBlock.test(source)) source = source.replace(noticeBlock, retryNoticeBlock);
else if (!source.includes('let enviado = false;')) throw new Error('No encontré el bloque de confirmación posterior a la reconexión.');

// El aviso de .update expira si el panel no llega a completar el reinicio.
source = source.replace(
  /        createdAt: new Date\(\)\.toISOString\(\),\n        text: '❄️ \*ESDEATH-BOT\*\\n\\n✅ ¡Bot reiniciado correctamente!\\n🧊 Conexión restablecida\.'/,
  "        createdAt: new Date().toISOString(),\n        expiresAt: Date.now() + 24 * 60 * 60 * 1000,\n        text: '❄️ *ESDEATH-BOT*\\n\\n✅ ¡Bot reiniciado correctamente!\\n🧊 Conexión restablecida.'"
);

const updaterPattern = /      reinicioProgramado = true;\n[\s\S]*?(?=    \} catch \(e\) \{)/;
const updaterReplacement = `      // El reinicio se ejecuta una sola vez, después del finally,
      // cuando ya se liberaron el bloqueo y los archivos temporales.
      reinicioProgramado = true;
`;
if (updaterPattern.test(source)) {
  source = source.replace(updaterPattern, updaterReplacement);
} else if (!source.includes('reinicioProgramado = true;')) {
  throw new Error('No encontré el punto seguro de reinicio de .update.');
}

source = source.replace(
  "await sock.sendMessage(from, { text: '❄️ *ACTUALIZACIÓN DISPONIBLE*\\n\\n♻️ Iniciando actualización...', edit: mensajeCarga.key });",
  "await sock.sendMessage(from, { text: '✅ *ACTUALIZACIÓN INSTALADA*\\n\\n♻️ Solicitando reinicio para aplicar los cambios...', edit: mensajeCarga.key });"
);

const restartPattern = /case 'reiniciar': \{[\s\S]*?\n\}break;/;
const restartReplacement = `case 'reiniciar': {
  if (!isOwner) return enviar(respuesta.miowner);
  // Esperar a que WhatsApp confirme el envío antes de reemplazar el proceso.
  const mensajeReinicio = await sock.sendMessage(from, { text: '❄️ *Por órdenes del creador, voy a reiniciar mi presencia...*' }, { quoted: info });
  console.log('[REINICIO] Solicitud del creador.');

  const avisoReinicioPath = path.join(process.cwd(), '.esdeath-restart-notice.json');
  fs.writeFileSync(avisoReinicioPath, JSON.stringify({
    chat: from,
    messageKey: mensajeReinicio.key,
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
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
require('./esdeath-apply-update-flow.cjs');
console.log('[REINICIO] Adaptador aplicado.');
