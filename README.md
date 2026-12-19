<h1 align="center">❄️ Esdeath-BOT</h1>

<p align="center"><b>Bot de WhatsApp para administrar grupos, proteger comunidades y crear stickers.</b></p>

<p align="center"><img src="https://i.postimg.cc/W3QZX2Gt/IMG-20261024-WA0147.jpg" width="260" alt="Esdeath-BOT" /></p>

## ❄️ Funciones principales

- Administración y protección de grupos.
- AntiLink, AntiSpam y AntiFalsos.
- Advertencias, mute, expulsiones y detector de fantasmas.
- Stickers desde imágenes y vídeos, incluidos stickers con sonido.
- Menú multimedia con vídeo y respaldo mediante imágenes.
- Actualizaciones desde GitHub.

## 📲 INSTALACIÓN EN TERMUX

### 1. Descargar Termux

- [Google Play Store](https://play.google.com/store/apps/details?id=com.termux)
- [F-Droid](https://f-droid.org/packages/com.termux/)

### 2. Instalar o actualizar Esdeath-BOT

Abre Termux, copia el comando completo y ejecútalo. Detectará si ya tienes Esdeath-BOT: si existe, actualizará el proyecto conservando la sesión y los datos locales; si no existe, lo instalará desde cero.

```bash
pkg update -y && pkg upgrade -y && pkg install -y git nodejs-lts ffmpeg termux-tools && termux-wake-lock && if [ -d "$HOME/Esdeath-BOT" ]; then TMP_DIR="$(mktemp -d "$HOME/Esdeath-BOT-update.XXXXXX")" && git clone https://github.com/GabrielVB26/Esdeath-BOT.git "$TMP_DIR/source" && bash "$TMP_DIR/source/install.sh" "$HOME/Esdeath-BOT" && rm -rf "$TMP_DIR" && cd "$HOME/Esdeath-BOT" && termux-wake-lock && node index.js; else git clone https://github.com/GabrielVB26/Esdeath-BOT.git "$HOME/Esdeath-BOT" && cd "$HOME/Esdeath-BOT" && bash install.sh && termux-wake-lock && node index.js; fi
```

### 3. Vincular WhatsApp

Cuando Esdeath-BOT lo solicite, introduce tu número con el código de país. Después, aparecerá un código de vinculación de 8 dígitos.

Introduce ese código en WhatsApp desde **Dispositivos vinculados → Vincular un dispositivo → Vincular con número de teléfono**.

Si ya tienes una sesión válida guardada, se utilizará esa sesión.

## 🔋 MANTENER TERMUX ACTIVO

El comando de instalación activa `termux-wake-lock`. Para evitar que Android cierre Termux:

1. Abre Ajustes → Aplicaciones → Termux → Batería.
2. Selecciona **Sin restricciones**.
3. En Samsung, agrega Termux a **Aplicaciones nunca inactivas**.
4. No fuerces el cierre de Termux mientras el bot esté funcionando.

## 🔄 SI EL BOT SE DETIENE O REINICIAS EL TELÉFONO

Abre Termux y ejecuta:

```bash
termux-wake-lock && cd ~/Esdeath-BOT && node index.js
```

Después de reiniciar el teléfono, debes abrir Termux y ejecutar ese comando. El inicio automático al encender Android requiere configurar Termux:Boot por separado.

## ⏹️ DETENER EL BOT

Presiona **CTRL + C** en Termux.

## ❄️ ACTUALIZACIÓN AUTOMÁTICA

Actualiza Esdeath-BOT directamente desde WhatsApp, sin necesidad de acceder a Termux.

**Pasos:**
1. Entra en un grupo donde esté el bot.
2. Si eres administrador, envía `.update` o `.actualizar`.

**¿Qué hará el bot?**
- Buscará actualizaciones disponibles.
- Descargará e instalará la nueva versión.
- Se reiniciará automáticamente.

🔒 **Permisos:** Solo administradores del grupo y el creador pueden ejecutar esta función.

❄️ Durante el proceso, el bot podría dejar de responder temporalmente hasta que se reinicie.

## 📢 REDES OFICIALES

Encuentra todas nuestras redes sociales, canales, comunidades y repositorios en un solo lugar:

https://linktr.ee/venebots_oficial

<p align="center"><b>Hecho en Venezuela</b></p>