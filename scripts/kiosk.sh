#!/usr/bin/env bash
# Abre la pantalla del calendario en Chromium a pantalla completa (modo kiosco).
PORT="${PORT:-3000}"
URL="http://localhost:${PORT}/display/?kiosk=1&pi=1"

# Espera a que el servidor esté listo
for i in $(seq 1 60); do
  curl -fs "http://localhost:${PORT}/api/session" >/dev/null && break
  sleep 1
done

# Sin salvapantallas ni ahorro de energía del sistema (el calendario tiene los suyos)
xset s off 2>/dev/null; xset -dpms 2>/dev/null; xset s noblank 2>/dev/null
command -v unclutter >/dev/null && (unclutter -idle 1 -root >/dev/null 2>&1 &)

BROWSER="$(command -v chromium-browser || command -v chromium)"
# Evita el aviso de "Chromium no se cerró correctamente"
PREFS="$HOME/.config/chromium/Default/Preferences"
[ -f "$PREFS" ] && sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' "$PREFS"
# Desactiva el traductor en las preferencias (las opciones de línea de comandos ya no bastan)
if [ -f "$PREFS" ] && command -v python3 >/dev/null; then
  python3 - "$PREFS" <<'PY' || true
import json, sys
p = sys.argv[1]; d = json.load(open(p))
d.setdefault("translate", {})["enabled"] = False
d.setdefault("translate_blocked_languages", [])
for l in ("es", "en"):
    if l not in d["translate_blocked_languages"]: d["translate_blocked_languages"].append(l)
d.setdefault("intl", {})["accept_languages"] = "es-ES,es"
json.dump(d, open(p, "w"))
PY
fi

exec "$BROWSER" "$URL" \
  --kiosk --noerrdialogs --disable-infobars --no-first-run \
  --disable-session-crashed-bubble --disable-translate --disable-features=Translate,TranslateUI \
  --lang=es-ES --accept-lang=es-ES,es \
  --overscroll-history-navigation=0 --disable-pinch \
  --autoplay-policy=no-user-gesture-required \
  --enable-gpu-rasterization --ignore-gpu-blocklist \
  --check-for-update-interval=31536000 \
  --password-store=basic
