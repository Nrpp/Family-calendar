#!/usr/bin/env bash
# Túnel de Cloudflare para usar el MANDO desde fuera de casa (la pantalla sigue siendo solo de casa).
#
#   bash scripts/tunel-cloudflare.sh TOKEN     instala cloudflared y conecta el túnel (arranca solo al encender)
#   bash scripts/tunel-cloudflare.sh estado    dice si el túnel está funcionando
#   bash scripts/tunel-cloudflare.sh quitar    desconecta el túnel y lo quita del arranque
#
# El TOKEN sale del panel de Cloudflare al crear el túnel (mira el README, «Usarlo fuera de casa»).
set -euo pipefail

case "${1:-}" in
  ""|-h|--help|ayuda)
    sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  estado)
    if systemctl is-active --quiet cloudflared 2>/dev/null; then echo "✅ Túnel funcionando"; else echo "⛔ El túnel no está funcionando"; fi
    exit 0 ;;
  quitar)
    sudo cloudflared service uninstall 2>/dev/null || true
    echo "Túnel quitado. El mando vuelve a funcionar solo en la WiFi de casa."; exit 0 ;;
esac

TOKEN="$1"
# El panel da el comando entero («sudo cloudflared service install eyJ...»): aceptamos también eso
TOKEN="${TOKEN##* }"
if [ "${#TOKEN}" -lt 40 ]; then echo "Eso no parece un token de Cloudflare (es un texto largo que empieza por eyJ)."; exit 1; fi

if ! command -v cloudflared >/dev/null; then
  echo "==> Instalando cloudflared"
  sudo mkdir -p --mode=0755 /usr/share/keyrings
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
  echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" | sudo tee /etc/apt/sources.list.d/cloudflared.list >/dev/null
  sudo apt-get update && sudo apt-get install -y cloudflared
fi

echo "==> Conectando el túnel"
sudo cloudflared service uninstall >/dev/null 2>&1 || true
sudo cloudflared service install "$TOKEN"
sleep 3
if systemctl is-active --quiet cloudflared; then
  echo "✅ Túnel conectado. Arranca solo cada vez que se enciende la Raspberry."
else
  echo "⚠️  El túnel no ha arrancado. Mira el motivo con: sudo journalctl -u cloudflared -n 30"
fi

PIN="$(node -e "try{console.log(require('$(cd "$(dirname "$0")/.." && pwd)/data/db.json').settings.pin)}catch(e){console.log('')}" 2>/dev/null || true)"
if [ "${#PIN}" -lt 6 ]; then
  echo
  echo "⚠️  Tu PIN tiene menos de 6 cifras. Desde fuera de casa el mando pide uno de 6 o más:"
  echo "    cámbialo en el móvil (Más → Ajustes → PIN) estando en la WiFi de casa."
fi
