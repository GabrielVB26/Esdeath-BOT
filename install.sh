#!/usr/bin/env bash
set -Eeuo pipefail

SOURCE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TARGET_DIR="${1:-$SOURCE_DIR}"
mkdir -p "$TARGET_DIR"
TARGET_DIR="$(cd "$TARGET_DIR" && pwd)"
BACKUP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/esdeath-install-backup.XXXXXX")"
BACKUP_PROJECT="$BACKUP_DIR/project"
mkdir -p "$BACKUP_PROJECT"
CHANGED=0
BACKUP_READY=0
KEEP_BACKUP=0

cleanup() {
  if [[ "$KEEP_BACKUP" -eq 0 ]]; then
    rm -rf -- "$BACKUP_DIR"
  fi
}

rollback() {
  local status=$?
  trap - ERR

  if [[ "$CHANGED" -eq 1 ]]; then
    if [[ "$BACKUP_READY" -eq 1 ]]; then
      echo "⚠️ La instalación no pudo completarse. Recuperando la versión anterior..."
      find "$TARGET_DIR" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf -- {} +
      if tar -C "$BACKUP_PROJECT" -cf - . | tar -C "$TARGET_DIR" -xf -; then
        echo "⚠️ La actualización falló, pero la versión anterior se recuperó correctamente."
        echo "❄️ Iniciando Esdeath-BOT con la versión anterior..."
        exit 0
      fi

      KEEP_BACKUP=1
      echo "❌ No se pudo completar la recuperación."
      echo "⚠️ Conservé la copia de recuperación en: $BACKUP_DIR"
      echo "No elimines esa carpeta hasta recuperar tus datos."
      exit 1
    else
      echo "❌ La instalación falló antes de crear la copia de seguridad."
      echo "No se modificó la instalación anterior."
    fi
  fi

  exit "$status"
}
trap rollback ERR
trap cleanup EXIT

if [[ -n "${PREFIX:-}" ]] && command -v pkg >/dev/null 2>&1; then
  pkg install -y git nodejs-lts ffmpeg >/dev/null
else
  command -v node >/dev/null 2>&1 || { echo "❌ Falta Node.js (versión 22.18.0 o superior)."; exit 1; }
  command -v npm >/dev/null 2>&1 || { echo "❌ Falta npm."; exit 1; }
  command -v ffmpeg >/dev/null 2>&1 || true
fi

# Validar la versión de Node y la sintaxis del paquete nuevo antes de modificar el destino.
node "$SOURCE_DIR/scripts/check-install.cjs"

INSTALL_HAS_NODE_MODULES=0
if [[ -d "$TARGET_DIR/node_modules" ]]; then
  INSTALL_HAS_NODE_MODULES=1
fi
DEPENDENCIES_CHANGED=1

if [[ "$SOURCE_DIR" != "$TARGET_DIR" ]]; then
  # Copia completa del destino, incluidas dependencias, para poder restaurarlas
  # si npm install o la comprobación final fallan. El repositorio Git se conserva.
  tar -C "$TARGET_DIR" --exclude='./.git' -cf - . | tar -C "$BACKUP_PROJECT" -xf -
  BACKUP_READY=1

  if [[ "$INSTALL_HAS_NODE_MODULES" -eq 1 ]]; then
    if [[ -f "$BACKUP_PROJECT/package.json" && -f "$SOURCE_DIR/package.json" && -f "$BACKUP_PROJECT/package-lock.json" && -f "$SOURCE_DIR/package-lock.json" ]] && cmp -s "$BACKUP_PROJECT/package.json" "$SOURCE_DIR/package.json" && cmp -s "$BACKUP_PROJECT/package-lock.json" "$SOURCE_DIR/package-lock.json"; then
      DEPENDENCIES_CHANGED=0
    elif [[ ! -f "$BACKUP_PROJECT/package-lock.json" && ! -f "$SOURCE_DIR/package-lock.json" && -f "$BACKUP_PROJECT/package.json" && -f "$SOURCE_DIR/package.json" ]] && cmp -s "$BACKUP_PROJECT/package.json" "$SOURCE_DIR/package.json"; then
      DEPENDENCIES_CHANGED=0
    fi
  fi

  CHANGED=1
  find "$TARGET_DIR" -mindepth 1 -maxdepth 1 ! -name node_modules ! -name .git -exec rm -rf -- {} +
  tar -C "$SOURCE_DIR" --exclude='./.git' --exclude='./node_modules' -cf - . | tar -C "$TARGET_DIR" -xf -

  # Conservar únicamente datos locales; README y código auxiliar se actualizan desde el repositorio.
  for item in "settings/Grupo/Json" "settings/cache" "settings/settings.json" "settings/estadoBot.json" "session" ".env" ".esdeath-update-commit"; do
    if [[ -e "$BACKUP_PROJECT/$item" ]]; then
      rm -rf "$TARGET_DIR/$item"
      mkdir -p "$TARGET_DIR/$(dirname "$item")"
      cp -a "$BACKUP_PROJECT/$item" "$TARGET_DIR/$item"
    fi
  done
fi

cd "$TARGET_DIR"
if [[ "$INSTALL_HAS_NODE_MODULES" -eq 0 || "$DEPENDENCIES_CHANGED" -eq 1 ]]; then
  npm install --yes --omit=dev --no-audit --no-fund >/dev/null
else
  echo "❄️ Conservando las dependencias existentes."
fi
npm run check:install >/dev/null
CHANGED=0

echo "✅ Instalación/actualización completada."
echo "❄️ Iniciando Esdeath-BOT..."
