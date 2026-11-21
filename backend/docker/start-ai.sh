#!/bin/sh
# Runs the three AI processes in one container. If any of them exits, the container exits
# so Railway restarts it.
cd "${APP_DIR:-/app}" || exit 1

python -m uvicorn services.speech.main:app --host 127.0.0.1 --port 8001 & SPEECH=$!
python -m uvicorn services.semantic.main:app --host 127.0.0.1 --port 8002 & SEMANTIC=$!
python -m uvicorn gateway.main:app --host 0.0.0.0 --port "${PORT:-8000}" & GATEWAY=$!

trap 'kill $SPEECH $SEMANTIC $GATEWAY 2>/dev/null; exit 143' TERM INT

# POSIX sh has no `wait -n`: poll until one of the children dies.
while kill -0 $SPEECH 2>/dev/null && kill -0 $SEMANTIC 2>/dev/null && kill -0 $GATEWAY 2>/dev/null; do
  sleep 2
done
echo "[start-ai] a process exited, stopping the container" >&2
kill $SPEECH $SEMANTIC $GATEWAY 2>/dev/null
exit 1
