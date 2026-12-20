#!/usr/bin/env bash
set -euo pipefail

MODE="electron"
for arg in "$@"; do
  case "$arg" in
    --web|-w)
      MODE="web"
      ;;
    --help|-h)
      cat <<'USAGE'
Usage: ./run.sh [--web]

Starts Techlit AI Studio / AI Movie Studio in development mode.

  --web, -w   Start only the Vite web app and print the local URL.
  (default)   Start Vite (if needed) and launch the Electron desktop app.

Environment:
  PORT             Vite port (default: 5173)
  ELECTRON_EXTRA_ARGS  Extra arguments passed to Electron
USAGE
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (see ./run.sh --help)" >&2
      exit 2
      ;;
  esac
done

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

PORT="${PORT:-5173}"
VITE_URL="http://127.0.0.1:${PORT}/studio.html"
VITE_LOG="logs/vite.log"
VITE_PID=""
ELECTRON_PID=""

cleanup() {
  if [[ -n "$ELECTRON_PID" ]]; then
    kill "$ELECTRON_PID" 2>/dev/null || true
    wait "$ELECTRON_PID" 2>/dev/null || true
  fi
  if [[ -n "$VITE_PID" ]]; then
    kill "$VITE_PID" 2>/dev/null || true
    wait "$VITE_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

if ! command -v node >/dev/null 2>&1; then
  for node_dir in "$HOME/.local/node22/bin" "$HOME/.local/bin" "/usr/local/bin" /opt/node*/bin; do
    if [[ -x "$node_dir/node" ]]; then
      export PATH="$node_dir:$PATH"
      break
    fi
  done
fi
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js not found. Install Node.js 20.19+ or 22.12+ and ensure it is on PATH." >&2
  exit 1
fi

if [[ ! -d node_modules ]]; then
  echo "Installing dependencies..."
  npm ci
fi

node scripts/build-main.js

server_ready() {
  curl --silent --fail --max-time 1 "$VITE_URL" >/dev/null 2>&1
}

if ! server_ready; then
  mkdir -p logs
  echo "Starting Vite on $VITE_URL ..."
  ./node_modules/.bin/vite --host 127.0.0.1 --port "$PORT" --strictPort >"$VITE_LOG" 2>&1 &
  VITE_PID=$!
  for _ in $(seq 1 120); do
    if server_ready; then
      break
    fi
    if ! kill -0 "$VITE_PID" 2>/dev/null; then
      echo "Vite exited before becoming ready. See $VITE_LOG" >&2
      exit 1
    fi
    sleep 0.5
  done
  if ! server_ready; then
    echo "Timed out waiting for Vite at $VITE_URL. See $VITE_LOG" >&2
    exit 1
  fi
fi

if [[ "$MODE" == "web" ]]; then
  echo "Techlit AI Studio web app is running at $VITE_URL"
  if [[ -z "$VITE_PID" ]]; then
    exit 0
  fi
  wait "$VITE_PID"
  exit $?
fi

export ELECTRON_START_URL="$VITE_URL"
ELECTRON_ARGS=()
if [[ "$(uname -s)" == "Linux" ]]; then
  ELECTRON_ARGS+=(--no-sandbox --disable-gpu-sandbox)
fi
if [[ -n "${ELECTRON_EXTRA_ARGS:-}" ]]; then
  read -r -a extra_args <<< "$ELECTRON_EXTRA_ARGS"
  ELECTRON_ARGS+=("${extra_args[@]}")
fi

./node_modules/.bin/electron . "${ELECTRON_ARGS[@]}" &
ELECTRON_PID=$!
wait "$ELECTRON_PID"
