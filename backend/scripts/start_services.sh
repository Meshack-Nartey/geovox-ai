#!/usr/bin/env bash

set -eo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

cd "$ROOT"

source .venv/bin/activate
source backend/scripts/setup_cuda.sh

LOG_DIR="$ROOT/backend/logs"
mkdir -p "$LOG_DIR"

PIDS=()

cleanup() {
    echo "Stopping GeoVox AI services..."

    for pid in "${PIDS[@]}"; do
        kill "$pid" 2>/dev/null || true
    done

    wait || true
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "================================="
echo " Starting GeoVox AI Infrastructure"
echo "================================="

if ! curl -fsS \
    http://127.0.0.1:11434/api/tags \
    >/dev/null; then

    echo "Ollama is unavailable."
    echo "Run: sudo systemctl start ollama"
    exit 1
fi

echo "Starting Speech Engine..."

PYTHONPATH="$ROOT/geovox-ai" python -m uvicorn services.speech.main:app \
    --host 127.0.0.1 \
    --port 8001 \
    > "$LOG_DIR/speech.log" 2>&1 &

PIDS+=("$!")

echo "Starting Semantic Engine..."

PYTHONPATH="$ROOT/geovox-ai" python -m uvicorn services.semantic.main:app \
    --host 127.0.0.1 \
    --port 8002 \
    > "$LOG_DIR/semantic.log" 2>&1 &

PIDS+=("$!")

echo "Starting AI Gateway..."

PYTHONPATH="$ROOT:$ROOT/geovox-ai" python -m uvicorn backend.gateway.main:app \
    --host 127.0.0.1 \
    --port 8000 \
    > "$LOG_DIR/gateway.log" 2>&1 &

PIDS+=("$!")

echo "Waiting for services..."

READY=false

for i in $(seq 1 60); do

    if curl -fsS \
        --max-time 2 \
        http://127.0.0.1:8000/health \
        >/dev/null 2>&1; then

        READY=true
        break
    fi

    sleep 2
done

if [ "$READY" != "true" ]; then
    echo "Startup failed. Inspect backend/logs/."
    exit 1
fi

echo "================================="
echo " GeoVox AI is operational"
echo "================================="
echo "Gateway:  http://127.0.0.1:8000"
echo "Speech:   http://127.0.0.1:8001"
echo "Semantic: http://127.0.0.1:8002"
echo "Docs:     http://127.0.0.1:8000/docs"
echo "================================="
echo "Press Ctrl+C to stop services."

wait -n
