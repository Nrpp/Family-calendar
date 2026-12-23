#!/usr/bin/env bash
# Instalador para Raspberry Pi (probado pensando en Pi 3 con Raspberry Pi OS Bookworm, escritorio).
# Uso:  bash scripts/install-pi.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
USER_NAME="${SUDO_USER:-$USER}"
HOME_DIR="$(getent passwd "$USER_NAME" | cut -d: -f6)"
PORT="${PORT:-3000}"

echo "==> Instalando dependencias del sistema"
sudo apt-get update
sudo apt-get install -y curl unclutter
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
  sudo apt-get install -y nodejs npm
fi
command -v chromium-browser >/dev/null || command -v chromium >/dev/null || sudo apt-get install -y chromium-browser || sudo apt-get install -y chromium
echo "    Node $(node -v)"

echo "==> Instalando dependencias de la app"
cd "$APP_DIR"
npm install --omit=dev --no-audit --no-fund

echo "==> Creando el servicio del servidor (arranca solo al encender)"
sudo tee /etc/systemd/system/family-calendar.service >/dev/null <<EOF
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
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now family-calendar.service

echo "==> Configurando el modo kiosco"
chmod +x "$APP_DIR/scripts/kiosk.sh"
# ~/.config/autostart lo leen tanto X11 (LXDE-pi) como labwc (Wayland) en Raspberry Pi OS
mkdir -p "$HOME_DIR/.config/autostart"
cat > "$HOME_DIR/.config/autostart/family-calendar.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Calendario familiar
Exec=env PORT=${PORT} ${APP_DIR}/scripts/kiosk.sh
X-GNOME-Autostart-enabled=true
EOF
chown -R "$USER_NAME":"$USER_NAME" "$HOME_DIR/.config"

# Pantalla siempre encendida
command -v raspi-config >/dev/null && sudo raspi-config nonint do_blanking 1 || true

if [ "${1:-}" = "--gpu" ]; then
  CFG=/boot/firmware/config.txt; [ -f "$CFG" ] || CFG=/boot/config.txt
  grep -q '^gpu_mem=' "$CFG" || { echo "gpu_mem=128" | sudo tee -a "$CFG" >/dev/null; echo "    gpu_mem=128 añadido a $CFG"; }
fi

IP="$(hostname -I | awk '{print $1}')"
PIN="$(node -e "try{console.log(require('$APP_DIR/data/db.json').settings.pin)}catch(e){console.log('(míralo en la pantalla)')}")"
echo
echo "✅ ¡Listo! Reinicia la Pi (sudo reboot) y el calendario aparecerá solo."
echo "   Mando desde el móvil: http://${IP}:${PORT}/remote/   PIN: ${PIN}"
echo "   (o escanea el QR en la pantalla: Más → Conecta tu móvil)"
