#!/usr/bin/env bash
# Instalador para Raspberry Pi (pensado para Pi 3 con Raspberry Pi OS Bookworm, escritorio).
#
# Uso:  bash scripts/install-pi.sh [opciones]
#   --gpu                  reserva 128 MB de memoria para la GPU (recomendado en Pi 3)
#   --arranque=no          no arranca nada solo al encender (lo inicias tú cuando quieras)
#   --arranque=servidor    al encender arranca solo el servidor (el mando funciona, la pantalla no se abre)
#   --arranque=todo        al encender arranca el servidor y abre el calendario a pantalla completa
# Sin --arranque, el instalador te lo pregunta. Se puede cambiar después con scripts/calendario.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
USER_NAME="${SUDO_USER:-$USER}"
HOME_DIR="$(getent passwd "$USER_NAME" | cut -d: -f6)"
PORT="${PORT:-3000}"
GPU=no; BOOT=""
for a in "$@"; do
  case "$a" in
    --gpu) GPU=si ;;
    --arranque=*) BOOT="${a#--arranque=}" ;;
    *) echo "Opción desconocida: $a"; exit 1 ;;
  esac
done

MM=no
if [ -d "$HOME_DIR/MagicMirror" ] || pgrep -f MagicMirror >/dev/null 2>&1; then MM=si; fi

if [ -z "$BOOT" ]; then
  echo "¿Qué quieres que arranque solo al encender la Raspberry?"
  echo "  1) Nada: lo inicio yo cuando quiera"
  echo "  2) Solo el servidor: el mando del móvil funciona, pero la pantalla sigue con lo que tengas (p. ej. MagicMirror)"
  echo "  3) Todo: servidor + calendario a pantalla completa"
  if [ "$MM" = si ]; then DEF=1; echo "  (He detectado MagicMirror: por defecto no toco el arranque)"; else DEF=3; fi
  ans=""
  read -r -p "Elige [1-3] (por defecto $DEF): " ans </dev/tty || true
  case "${ans:-$DEF}" in 1) BOOT=no ;; 2) BOOT=servidor ;; *) BOOT=todo ;; esac
fi
case "$BOOT" in no|servidor|todo) ;; *) echo "--arranque debe ser no, servidor o todo"; exit 1 ;; esac

echo "==> Instalando dependencias del sistema"
sudo apt-get update
# fonts-noto-color-emoji: sin ella Raspberry Pi OS no muestra los emojis (salen cuadrados o en blanco)
sudo apt-get install -y curl unclutter fonts-noto-color-emoji fonts-noto-core bluez libcap2-bin
# libvips-tools: achica las fotos al tamaño de la pantalla (el pase de fotos va fluido en la Pi 3)
sudo apt-get install -y libvips-tools || true
fc-cache -f >/dev/null 2>&1 || true
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  sudo apt-get install -y nodejs npm
fi
command -v chromium-browser >/dev/null || command -v chromium >/dev/null || sudo apt-get install -y chromium-browser || sudo apt-get install -y chromium
echo "    Node $(node -v)"

echo "==> Instalando dependencias de la app"
cd "$APP_DIR"
npm install --omit=dev --no-audit --no-fund
chmod +x "$APP_DIR/scripts/"*.sh

echo "==> Creando el servicio del servidor"
sudo tee /etc/systemd/system/family-calendar.service >/dev/null <<UNIT
[Unit]
Description=Calendario familiar Liquid Glass
After=network-online.target
Wants=network-online.target

[Service]
User=${USER_NAME}
WorkingDirectory=${APP_DIR}
Environment=PORT=${PORT}
Environment=NODE_ENV=production
ExecStart=$(command -v node) ${APP_DIR}/server/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload

# Crea la base de datos (y el PIN) sin dejar nada en marcha
[ -f "$APP_DIR/data/db.json" ] || node -e "require('$APP_DIR/server/store').load()" >/dev/null

echo "==> Arranque al encender: $BOOT"
ctl() { HOME="$HOME_DIR" PORT="$PORT" bash "$APP_DIR/scripts/calendario.sh" "$@" >/dev/null; }
case "$BOOT" in
  no)       ctl arranque no todo ;;
  servidor) ctl arranque no pantalla; ctl arranque si servidor; sudo systemctl start family-calendar.service ;;
  todo)     ctl arranque si todo ;;
esac

if [ "$GPU" = si ]; then
  CFG=/boot/firmware/config.txt; [ -f "$CFG" ] || CFG=/boot/config.txt
  grep -q '^gpu_mem=' "$CFG" || { echo "gpu_mem=128" | sudo tee -a "$CFG" >/dev/null; echo "    gpu_mem=128 añadido a $CFG"; }
fi

IP="$(hostname -I | awk '{print $1}')"
PIN="$(node -e "try{console.log(require('$APP_DIR/data/db.json').settings.pin)}catch(e){console.log('(míralo en la pantalla)')}")"
echo
echo "✅ Instalado."
case "$BOOT" in
  todo)     echo "   Reinicia la Pi (sudo reboot) y el calendario aparecerá solo." ;;
  servidor) echo "   El servidor ya está en marcha y arrancará al encender. Para ver la pantalla: bash scripts/calendario.sh iniciar" ;;
  no)       echo "   No arranca solo. Para usarlo: bash scripts/calendario.sh iniciar   (y 'parar' para cerrarlo)" ;;
esac
if [ "$MM" = si ] && [ "$BOOT" = todo ]; then
  echo "   ⚠️  MagicMirror también arranca al encender: desactívalo (p. ej. 'pm2 delete MagicMirror && pm2 save') para que no se peleen por la pantalla."
fi
echo "   Mando desde el móvil: http://${IP}:${PORT}/remote/   PIN: ${PIN}"
echo "   Cambiar el arranque más tarde: bash scripts/calendario.sh arranque si|no [servidor|pantalla|todo]"
