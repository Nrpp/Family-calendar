#!/usr/bin/env bash
# Prepara la Raspberry para sacar el sonido por un altavoz Bluetooth (p. ej. un Google Home).
#   bash scripts/altavoz.sh          → instala lo necesario (una sola vez)
#   bash scripts/altavoz.sh estado   → comprueba que todo está bien
#   bash scripts/altavoz.sh probar   → hace sonar un pitido por la salida de audio actual
# Después, empareja el altavoz desde el mando: Más → 🔊 Sonidos y altavoz.
set -e
ok()   { printf '  \033[32m✔\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"

pipewire() { command -v wpctl >/dev/null 2>&1 || pgrep -x pipewire >/dev/null 2>&1; }

estado() {
  echo "🔊 Sonido del calendario"
  if ls /sys/class/bluetooth/hci* >/dev/null 2>&1; then ok "Hay Bluetooth"; else warn "No encuentro ningún adaptador Bluetooth"; fi
  if systemctl is-active --quiet bluetooth; then ok "Servicio bluetooth en marcha"; else warn "El servicio bluetooth no está en marcha"; fi
  if pipewire; then ok "Sistema de sonido: PipeWire"; else ok "Sistema de sonido: PulseAudio"; fi
  if command -v pactl >/dev/null; then
    if pactl info >/dev/null 2>&1; then
      ok "Salida por defecto: $(pactl get-default-sink 2>/dev/null || pactl info | sed -n 's/^Default Sink: //p')"
      if pactl list short sinks 2>/dev/null | grep -qi bluez; then ok "Altavoz Bluetooth disponible como salida"; else warn "Ningún altavoz Bluetooth conectado ahora (empareja desde el mando)"; fi
    else warn "No llego al sistema de sonido (¿no hay sesión de escritorio abierta?)"; fi
  else warn "Falta pactl (ejecuta: bash scripts/altavoz.sh)"; fi
}

case "${1:-}" in
  estado) estado; exit 0 ;;
  probar)
    command -v speaker-test >/dev/null || { warn "Falta speaker-test (sudo apt install alsa-utils)"; exit 1; }
    timeout 2 speaker-test -t sine -f 880 -l 1 >/dev/null 2>&1 || true; ok "¿Lo has oído?"; exit 0 ;;
esac

echo "🔊 Preparando el sonido por Bluetooth…"
sudo apt-get update -qq
if pipewire; then
  sudo apt-get install -y bluez pulseaudio-utils libspa-0.2-bluetooth >/dev/null
  ok "PipeWire con Bluetooth"
  systemctl --user restart wireplumber pipewire pipewire-pulse 2>/dev/null || true
else
  sudo apt-get install -y bluez pulseaudio pulseaudio-utils pulseaudio-module-bluetooth >/dev/null
  ok "PulseAudio con Bluetooth"
  pulseaudio -k 2>/dev/null || true; (pulseaudio --start 2>/dev/null || true)
fi
sudo systemctl enable --now bluetooth >/dev/null 2>&1 || true
sudo rfkill unblock bluetooth 2>/dev/null || true
sudo usermod -aG bluetooth "$USER" 2>/dev/null || true
# El servicio del calendario necesita llegar al sonido del escritorio para cambiar la salida
if systemctl cat family-calendar.service >/dev/null 2>&1 && ! systemctl cat family-calendar.service | grep -q XDG_RUNTIME_DIR; then
  sudo mkdir -p /etc/systemd/system/family-calendar.service.d
  printf '[Service]\nEnvironment=XDG_RUNTIME_DIR=/run/user/%s\n' "$(id -u)" | sudo tee /etc/systemd/system/family-calendar.service.d/sonido.conf >/dev/null
  sudo systemctl daemon-reload
  ok "El calendario puede elegir la salida de sonido"
fi
echo
estado
echo
echo "Listo. Reinicia el calendario (bash scripts/calendario.sh reiniciar) y empareja el altavoz desde"
echo "el mando: Más → 🔊 Sonidos y altavoz."
