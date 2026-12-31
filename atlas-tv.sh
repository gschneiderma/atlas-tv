#!/usr/bin/env bash
set -euo pipefail

export PATH="/home/gustavo/.nvm/versions/node/v24.22.1/bin:$PATH"
APP_DIR="/home/gustavo/atlas-tv"
CONFIG_DIR="$HOME/.config/atlas-tv"
LOG_FILE="$CONFIG_DIR/engine.log"
PORT="${ATLAS_TV_PORT:-47831}"
URL="http://127.0.0.1:${PORT}"

mkdir -p "$CONFIG_DIR"

if [[ "${1:-}" == "--test-m3u" ]]; then
  shift
  exec node "$APP_DIR/scripts/test-playlist.mjs" "$@"
fi

if [[ "${1:-}" == "--server-only" ]]; then
  exec node "$APP_DIR/server/index.mjs"
fi

if ! curl -sf "${URL}/api/health" >/dev/null 2>&1; then
  nohup node "$APP_DIR/server/index.mjs" >"$LOG_FILE" 2>&1 &
  for _ in $(seq 1 30); do
    if curl -sf "${URL}/api/health" >/dev/null 2>&1; then
      break
    fi
    sleep 0.15
  done
fi

exec /usr/bin/brave-browser \
  --app="$URL" \
  --ozone-platform=x11 \
  --class="com.atlas.tv" \
  --name="com.atlas.tv" \
  --user-data-dir="$CONFIG_DIR/window-profile" \
  --autoplay-policy=no-user-gesture-required \
  --window-size=1440,900 \
  >/dev/null 2>&1 &
