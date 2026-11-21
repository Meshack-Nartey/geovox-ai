# GeoVox backend

Everything server-side lives here: the hub, the AI services, the data, and the deployment files.

```
backend/
  hub/        Node hub: REST /hub/api, WebSocket /hub/ws, data gateway /api  (port 4100)
  gateway/    Python FastAPI AI gateway used by the hub                      (port 8000)
  services/   speech (Whisper) and semantic (language model) services       (ports 8001, 8002)
  database/   SQLite schema (single source of truth)
  data/       runtime data: geovox.db, API cache  (git-ignored)
  models/     local model weights, e.g. Whisper     (git-ignored)
  docker/     service images and pinned requirements
  docs/       OpenAPI specs (docs/api) and AI service notes
  scripts/    service startup, CUDA setup, evaluation helpers
  benchmarks/ reports/   model benchmarks and their output
  compose.yaml           container stack: gateway, speech, semantic, Ollama
  pyproject.toml         Python project (uv)
```

The frontends (`../geovox-hub-server`, `../geovox-responder`) only talk to the hub over
HTTP and WebSocket. `../shared` holds the API contract they share with the hub.

## Run

```bash
# hub (Node 22.5+)
cd hub && npm install && npm run dev

# AI services (Python 3.12, from this folder)
uv sync
scripts/start_services.sh          # speech :8001, semantic :8002, gateway :8000
# or, containerised:
docker compose -f compose.yaml up
```

Python modules are rooted here, so run them from `backend/`:
`python -m uvicorn services.speech.main:app`, `services.semantic.main:app`, `gateway.main:app`.
See the repository README for the model providers (Groq, Hugging Face, local Ollama).
