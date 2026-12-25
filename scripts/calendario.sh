#!/usr/bin/env bash
# Control del calendario familiar en la Raspberry Pi.
#
#   bash scripts/calendario.sh iniciar             Arranca el servidor y abre la pantalla ahora
#   bash scripts/calendario.sh parar               Cierra la pantalla y para el servidor
#   bash scripts/calendario.sh reiniciar           Para y vuelve a arrancar (servidor y pantalla)
#   bash scripts/calendario.sh actualizar          Descarga la última versión (git pull) y reinicia
#   bash scripts/calendario.sh estado              Muestra qué está en marcha y qué arranca al encender
#   bash scripts/calendario.sh triggercmd          Pasa las órdenes de voz al agente de TRIGGERcmd (Google Home)
#   bash scripts/calendario.sh arranque si [qué]   Que arranque solo al encender la Pi
#   bash scripts/calendario.sh arranque no [qué]   Que NO arranque solo al encender la Pi
#
#   [qué] = servidor | pantalla | todo   (por defecto: todo)
#   - servidor: el calendario funciona en segundo plano (el mando del móvil va, la pantalla no se abre)
#   - pantalla: además abre el calendario a pantalla completa (sustituye a MagicMirror u otro programa)
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-3000}"
SERVICE=family-calendar.service
DESKTOP="$HOME/.config/autostart/family-calendar.desktop"

have_service() { systemctl list-unit-files "$SERVICE" >/dev/null 2>&1 && systemctl cat "$SERVICE" >/dev/null 2>&1; }

server_start() {
  if have_service; then sudo systemctl start "$SERVICE"
  else (cd "$APP_DIR" && PORT="$PORT" nohup node "$APP_DIR/server/index.js" >/tmp/family-calendar.log 2>&1 &)
  fi
}
server_stop() {
  if have_service; then sudo systemctl stop "$SERVICE"; fi
  pkill -f "$APP_DIR/server/index.js" 2>/dev/null || true
}
screen_open() {
  if [ -z "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then export DISPLAY=:0; fi
  nohup env PORT="$PORT" "$APP_DIR/scripts/kiosk.sh" >/dev/null 2>&1 &
}
screen_close() { pkill -f "scripts/kiosk.sh" 2>/dev/null || true; sleep 1; pkill -f "localhost:${PORT}/display" 2>/dev/null || true; }

autostart_server() {
  have_service || { echo "El servicio no está instalado: ejecuta primero scripts/install-pi.sh"; exit 1; }
  if [ "$1" = si ]; then sudo systemctl enable "$SERVICE" >/dev/null 2>&1; else sudo systemctl disable "$SERVICE" >/dev/null 2>&1; fi
}
autostart_screen() {
  if [ "$1" = si ]; then
    mkdir -p "$(dirname "$DESKTOP")"
    cat > "$DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=Calendario familiar
Exec=env PORT=${PORT} ${APP_DIR}/scripts/kiosk.sh
X-GNOME-Autostart-enabled=true
EOF
    # Pantalla siempre encendida (solo si el calendario ocupa la pantalla)
    command -v raspi-config >/dev/null && sudo raspi-config nonint do_blanking 1 || true
  else
    rm -f "$DESKTOP"
  fi
}

status() {
  local run="no" boot="no" scr="no" sboot="no"
  curl -fs "http://localhost:${PORT}/api/session" >/dev/null 2>&1 && run="sí"
  have_service && systemctl is-enabled --quiet "$SERVICE" 2>/dev/null && boot="sí"
  pgrep -f "localhost:${PORT}/display" >/dev/null 2>&1 && scr="sí"
  [ -f "$DESKTOP" ] && sboot="sí"
  echo "Servidor  · en marcha: $run · arranca al encender: $boot"
  echo "Pantalla  · abierta:   $scr · se abre al encender: $sboot"
  if [ -d "$HOME/MagicMirror" ] || pgrep -f MagicMirror >/dev/null 2>&1; then
    echo "MagicMirror detectado. Si activas el arranque de la pantalla del calendario, desactiva el de MagicMirror (p. ej. 'pm2 delete MagicMirror && pm2 save')."
  fi
  [ "$run" = "sí" ] && echo "Mando: http://$(hostname -I | awk '{print $1}'):${PORT}/remote/"
  return 0
}

start_all() {
    # El ahorro de energía del WiFi de la Pi pierde los avisos de red (mDNS) que usa Google Home: se apaga
    if command -v iw >/dev/null && ip link show wlan0 >/dev/null 2>&1; then sudo -n iw dev wlan0 set power_save off 2>/dev/null || true; fi
    if command -v fc-list >/dev/null && ! fc-list | grep -qi "emoji"; then
      echo "Aviso: falta la fuente de emojis. Instálala con: sudo apt install fonts-noto-color-emoji"
    fi
    # Tras un «git pull» puede haber librerías nuevas: se instalan solas si faltan
    if ! (cd "$APP_DIR" && node -e "require('ws');require('qrcode-svg');require('web-push')" 2>/dev/null); then
      echo "Instalando librerías nuevas…"; (cd "$APP_DIR" && npm install --omit=dev --no-audit --no-fund)
    fi
    # Google Home (Matter): opcional y grande; si falla, el resto del calendario funciona igual
    if ! (cd "$APP_DIR" && node -e "require.resolve('@matter/main')" 2>/dev/null); then
      echo "Instalando la parte de Google Home (puede tardar unos minutos la primera vez)…"
      (cd "$APP_DIR" && npm install --omit=dev --no-audit --no-fund) || echo "Aviso: no se pudo instalar la parte de Google Home. El resto funciona igual."
    fi
    server_start; screen_open
}

case "${1:-estado}" in
  iniciar)   start_all; echo "Calendario iniciado." ;;
  parar)     screen_close; server_stop; echo "Calendario parado." ;;
  reiniciar) echo "Reiniciando…"; screen_close; server_stop; sleep 1; start_all; echo "Calendario reiniciado. ✔" ;;
  actualizar)
    echo "Descargando la última versión…"
    (cd "$APP_DIR" && git pull --ff-only) || { echo "No se pudo actualizar (¿sin Internet o cambios locales?). No he tocado nada."; exit 1; }
    # Herramienta para achicar las fotos del pase (una sola vez)
    if ! command -v vipsthumbnail >/dev/null && ! command -v convert >/dev/null; then
      echo "Instalando libvips-tools para que el pase de fotos vaya fluido…"
      sudo apt-get install -y libvips-tools >/dev/null 2>&1 || { sudo apt-get update >/dev/null 2>&1 && sudo apt-get install -y libvips-tools >/dev/null 2>&1; } || echo "Aviso: no se pudo instalar. Hazlo a mano: sudo apt install libvips-tools"
    fi
    exec bash "$APP_DIR/scripts/calendario.sh" reiniciar ;;  # con la versión recién descargada del script
  estado)  status ;;
  triggercmd)
    if [ ! -d /usr/share/triggercmdagent ] && ! sudo -n test -d /root/.TRIGGERcmdData 2>/dev/null && [ ! -d "$HOME/.TRIGGERcmdData" ]; then
      echo "No encuentro el agente de TRIGGERcmd. Instálalo primero (en triggercmd.com → Instructions → Raspberry Pi) y conéctalo con tu cuenta."; exit 1
    fi
    sudo -n systemctl is-active --quiet triggercmdagent 2>/dev/null || echo "Aviso: el agente no parece estar en marcha (sudo systemctl status triggercmdagent)."
    r=""; for i in $(seq 1 20); do r="$(curl -s -m 20 "http://127.0.0.1:${PORT}/api/voice-sync")" && break; r=""; [ "$i" = 1 ] && echo "Esperando a que arranque el calendario…"; sleep 3; done
    [ -n "$r" ] || { echo "El calendario no está en marcha. Arráncalo con: bash scripts/calendario.sh iniciar"; exit 1; }
    node -e 'const s=JSON.parse(process.argv[1]); if (s.error) { console.log("⚠️  " + s.error); process.exit(1); } console.log("✔ " + s.n + " órdenes guardadas en " + s.file + ". En un minuto salen en TRIGGERcmd y en Google Home.")' "$r" ;;
  arranque)
    mode="${2:-}"; what="${3:-todo}"
    [ "$mode" = si ] || [ "$mode" = no ] || { echo "Uso: $0 arranque si|no [servidor|pantalla|todo]"; exit 1; }
    case "$what" in
      servidor) autostart_server "$mode"; [ "$mode" = no ] && autostart_screen no ;;
      pantalla) autostart_screen "$mode"; [ "$mode" = si ] && autostart_server si ;;
      todo)     autostart_server "$mode"; autostart_screen "$mode" ;;
      *) echo "Elige: servidor, pantalla o todo"; exit 1 ;;
    esac
    status ;;
  *) sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//' ;;
esac
