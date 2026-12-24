#!/usr/bin/env bash
# Prepara el Bluetooth de la Raspberry para saber quién está en casa.
#   bash scripts/bluetooth.sh          → instala y da permisos (una sola vez)
#   bash scripts/bluetooth.sh estado   → comprueba que todo está bien
set -e
ok()   { printf '  \033[32m✔\033[0m %s\n' "$1"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$1"; }

estado() {
  echo "📡 Bluetooth del calendario"
  if ls /sys/class/bluetooth/hci* >/dev/null 2>&1; then ok "Hay Bluetooth en esta máquina"; else warn "No encuentro ningún adaptador Bluetooth"; fi
  if command -v bluetoothctl >/dev/null; then ok "BlueZ instalado ($(bluetoothctl --version))"; else warn "Falta BlueZ"; fi
  if systemctl is-active --quiet bluetooth; then ok "Servicio bluetooth en marcha"; else warn "El servicio bluetooth no está en marcha"; fi
  if command -v l2ping >/dev/null && getcap "$(command -v l2ping)" 2>/dev/null | grep -q cap_net_raw; then ok "l2ping puede hacer ping sin ser root"; else warn "l2ping sin permisos (se usará otro método más lento)"; fi
  if command -v rfkill >/dev/null && rfkill list bluetooth 2>/dev/null | grep -qi "blocked: yes"; then warn "El Bluetooth está bloqueado (rfkill)"; fi
}

if [ "${1:-}" = "estado" ]; then estado; exit 0; fi

echo "📡 Preparando el Bluetooth…"
sudo apt-get update -qq
sudo apt-get install -y bluez libcap2-bin rfkill >/dev/null
sudo systemctl enable --now bluetooth >/dev/null 2>&1 || true
sudo rfkill unblock bluetooth 2>/dev/null || true
# Permiso para hacer «ping» por Bluetooth sin ejecutar el calendario como root
for b in l2ping hcitool; do
  p="$(command -v $b || true)"
  [ -n "$p" ] && sudo setcap 'cap_net_raw,cap_net_admin+eip' "$p" && ok "Permisos para $b"
done
sudo usermod -aG bluetooth "$USER" 2>/dev/null || true
bluetoothctl power on >/dev/null 2>&1 || true
echo
estado
echo
echo "Listo. Reinicia el calendario (bash scripts/calendario.sh parar && bash scripts/calendario.sh iniciar)"
echo "y en el mando entra en Más → 📡 ¿Quién está en casa? → Vincular un móvil."
