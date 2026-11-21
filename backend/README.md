# GeoVox backend

This directory owns the backend boundary around the AI intelligence layer:

- `gateway/` — FastAPI edge service used by the hub and responder clients.
- `database/` — shared operational database schema, owned by the backend.
- `docker/` — service images and pinned service requirements.
- `compose.yaml` — local container stack (gateway, speech, semantic, Ollama).
- `scripts/` — local service startup and CUDA setup.
- `docs/api/` — OpenAPI specifications.

The speech and semantic implementations are deliberately kept in `../geovox-ai/`.
This makes the intelligence layer independently testable while the backend remains
the deployment and API integration boundary.

Run from the repository root:

```bash
docker compose -f backend/compose.yaml up
# or
backend/scripts/start_services.sh
```
