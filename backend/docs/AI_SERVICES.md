# GeoVox AI services

The intelligence layer for GeoVox. It contains the reusable Python package, speech
recognition service, semantic extraction service, model evaluation tools, and their
results.

## Layout

- `src/geovox_ai/` — installable Python package.
- `services/speech/` — Whisper transcription service.
- `services/semantic/` — language and incident-extraction service.
- `benchmarks/` — repeatable model benchmarks.
- `reports/` — benchmark output and pipeline reports.

The gateway (`gateway/`), Docker setup, and API specifications sit next to them in `backend/`.

## Local development

From `backend/`, install with `uv sync`. Start the complete stack with
`scripts/start_services.sh`, or run the containerized stack with
`docker compose -f compose.yaml up`.
