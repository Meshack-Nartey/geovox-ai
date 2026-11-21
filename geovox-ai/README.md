# GeoVox AI

The intelligence layer for GeoVox. It contains the reusable Python package, speech
recognition service, semantic extraction service, model evaluation tools, and their
results.

## Layout

- `src/geovox_ai/` — installable Python package.
- `services/speech/` — Whisper transcription service.
- `services/semantic/` — language and incident-extraction service.
- `benchmarks/` — repeatable model benchmarks.
- `reports/` — benchmark output and pipeline reports.

The gateway that exposes these services, Docker setup, and API specifications live
in the sibling `../backend/` directory.

## Local development

From the repository root, install this package with `uv sync --directory geovox-ai`.
Start the complete stack with `backend/scripts/start_services.sh`, or run the
containerized stack with `docker compose -f backend/compose.yaml up`.
