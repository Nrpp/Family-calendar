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

FLAGS=(--kiosk --noerrdialogs --disable-infobars --no-first-run --disable-session-crashed-bubble --disable-translate --disable-features=Translate,TranslateUI --lang=es-ES --accept-lang=es-ES,es --overscroll-history-navigation=0 --disable-pinch --autoplay-policy=no-user-gesture-required --enable-gpu-rasterization --ignore-gpu-blocklist --check-for-update-interval=31536000 --password-store=basic)

# El navegador va en segundo plano y este script lo vigila: si se cierra, se cuelga o se queda en blanco
# (la Pi 3 se queda sin memoria y el sistema cierra la página), lo vuelve a abrir.
# ⚡ Modo rendimiento (Ajustes del móvil): Chromium con menos procesos y sin tareas de fondo
PERF_FLAGS=(--renderer-process-limit=1 --disable-background-networking --disable-component-update --disable-sync --disable-extensions --disable-default-apps --disable-smooth-scrolling --disable-breakpad --disk-cache-size=33554432)
perf_now() { curl -s -m 3 "http://localhost:${PORT}/api/perf" 2>/dev/null | head -c 1; }
start_browser() {
  PERF="$(perf_now)"; local extra=(); [ "$PERF" = 1 ] && extra=("${PERF_FLAGS[@]}")
  "$BROWSER" "$URL" "${FLAGS[@]}" "${extra[@]}" >/dev/null 2>&1 & BPID=$!
}
stop_browser() { kill "$BPID" 2>/dev/null; sleep 3; pkill -f "localhost:${PORT}/display" 2>/dev/null; sleep 1; }
trap 'stop_browser; exit 0' TERM INT
start_browser
sleep "${KIOSK_GRACE:-150}"
while true; do
  sleep "${KIOSK_EVERY:-30}"
  p="$(perf_now)"
  if [ -n "$p" ] && [ "$p" != "${PERF:-0}" ]; then
    echo "$(date '+%F %T') modo rendimiento $( [ "$p" = 1 ] && echo activado || echo desactivado ): reabro la pantalla" >> /tmp/family-calendar-kiosk.log
    stop_browser; start_browser; continue
  fi
  if ! kill -0 "$BPID" 2>/dev/null; then
    echo "$(date '+%F %T') la pantalla se cerró: la vuelvo a abrir" >> /tmp/family-calendar-kiosk.log
    start_browser; sleep "${KIOSK_GRACE:-150}"; continue
  fi
  # Segundos desde que la pantalla dio señales de vida (-1 = el servidor no contesta: no se toca nada)
  age="$(curl -fs --max-time 5 "http://localhost:${PORT}/api/display-alive" 2>/dev/null || echo -1)"
  case "$age" in ''|*[!0-9-]*) age=-1 ;; esac
  if [ "$age" -gt "${KIOSK_MAXAGE:-150}" ]; then
    echo "$(date '+%F %T') la pantalla no responde (${age} s): la reinicio" >> /tmp/family-calendar-kiosk.log
    stop_browser; start_browser; sleep "${KIOSK_GRACE:-150}"
  fi
done
