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

cleanup() { rm -rf "$BACKUP_DIR"; }
rollback() {
  local status=$?
  if [[ "$CHANGED" -eq 1 && -d "$BACKUP_PROJECT" ]]; then
    echo "⚠️ La instalación falló. Restaurando los archivos anteriores..."
    find "$TARGET_DIR" -mindepth 1 -maxdepth 1 ! -name node_modules -exec rm -rf {} +
    cp -a "$BACKUP_PROJECT/." "$TARGET_DIR/"
    (cd "$TARGET_DIR" && npm install --yes --omit=dev --no-audit --no-fund) || true
  fi
  cleanup
  exit "$status"
}
trap rollback ERR
trap cleanup EXIT

if [[ -n "${PREFIX:-}" ]] && command -v pkg >/dev/null 2>&1; then
  pkg install -y git nodejs-lts ffmpeg
else
  command -v node >/dev/null 2>&1 || { echo "Falta Node.js (versión 20 o superior)."; exit 1; }
  command -v npm >/dev/null 2>&1 || { echo "Falta npm."; exit 1; }
  command -v ffmpeg >/dev/null 2>&1 || echo "Aviso: instala ffmpeg para usar todas las funciones de stickers."
fi

if [[ "$SOURCE_DIR" != "$TARGET_DIR" ]]; then
  # Respaldar el proyecto anterior sin copiar node_modules.
  if [[ -d "$TARGET_DIR" ]] && [[ -n "$(find "$TARGET_DIR" -mindepth 1 -maxdepth 1 ! -name node_modules -print -quit)" ]]; then
    tar -C "$TARGET_DIR" --exclude='./node_modules' -cf - . | tar -C "$BACKUP_PROJECT" -xf -
  fi

  # Mantener intactos los datos locales mientras se actualiza el código.
  CHANGED=1
  cp -a "$SOURCE_DIR/." "$TARGET_DIR/"
  for item in "settings/Grupo/Json" "settings/settings.json" "settings/estadoBot.json" "session" ".env" "README.md"; do
    if [[ -e "$BACKUP_PROJECT/$item" ]]; then
      rm -rf "$TARGET_DIR/$item"
      mkdir -p "$TARGET_DIR/$(dirname "$item")"
      cp -a "$BACKUP_PROJECT/$item" "$TARGET_DIR/$item"
    fi
  done
fi

cd "$TARGET_DIR"
npm install --yes --omit=dev --no-audit --no-fund
npm run check
CHANGED=0

echo "❄️ Esdeath-BOT está listo en: $TARGET_DIR"
echo "Inicia con: cd \"$TARGET_DIR\" && node index.js"
