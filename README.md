# GeoVox AI — voice-to-geospatial operations

GeoVox turns spoken field reports and commands into verified, geolocated events and routed tasks
on a shared operational map. EDTH Paris 2026, Lysk challenge.

## What's in this repo

| Part | What it is | Stack | Default port |
|---|---|---|---|
| `geovox-ai/` | **Intelligence layer.** Speech transcription, semantic extraction, Python package, benchmarks, and model reports. | Python, FastAPI | — |
| `backend/` | **Backend boundary.** API gateway, shared database schema, Docker deployment, service startup scripts, and OpenAPI specifications. `POST /v1/process-audio` chains the intelligence services. | Python, FastAPI, Docker, Ollama | 8000 (gateway) |
| `geovox-hub-server/` | **Operator console + GeoVox Hub.** Control-room dashboard, plus the central server for the operation network: personnel registry, GPS tracking, voice → incidents and routed tasks, messaging. | Next.js 16, Node, WebSocket, SQLite, MapLibre | 3000 |
| `geovox-responder/` | **Responder app.** Mobile web app for field personnel: talk button, routed tasks, messages to control, GPS sharing. | Next.js 16, MapLibre | 3001 |

`geovox-hub-server/shared/` defines the hub protocol and shared types. The responder imports it
directly (`@geovox/shared/*`).

```
 Operators ──► geovox-hub-server (console + hub, :3000) ◄── wss + REST ── geovox-responder (phones, :3001)
                     │
                     ├── OpenStreetMap: Nominatim · OSRM · Overpass   (geocoding, routing, features)
                     ├── live data: ADS-B · AIS · CelesTrak · TeleGeography
                     └── backend/gateway :8000 → geovox-ai (Whisper + Mistral)
```

## Run the AI services

See `backend/compose.yaml` and `.env.example`:

```bash
docker compose -f backend/compose.yaml up
```

## Run the web apps

Requires Node 22.5+ (the hub uses the built-in `node:sqlite`).

```bash
npm --prefix geovox-hub-server install
npm --prefix geovox-responder install
node scripts/dev-web.mjs          # console + hub on :3000, responder app on :3001
```

1. **Operator console** (http://localhost:3000): sign in as `admin`. On first start the hub
   prints a generated password once. Set `GEOVOX_ADMIN_PASSWORD` in
   `geovox-hub-server/.env.local` to choose it instead.
2. **Team → Add field responder:** registers a person and issues a personnel ID (GV-0002) and a
   one-time 6-digit PIN.
3. **Responder app** (http://localhost:3001): the responder signs in with their callsign or ID
   plus the PIN.

**Phones on the LAN** need HTTPS for the microphone and GPS:

```bash
npm --prefix geovox-hub-server run certs    # self-signed cert for localhost + LAN IPs
npm --prefix geovox-hub-server run dev      # https://<ip>:3000
npm --prefix geovox-responder run dev:https # https://<ip>:3001
```

On each phone, accept the certificate warning for both addresses.

### Voice

- **Commands** ("BRAVO-4, go to Gare de Lyon") become tasks. The destination is geocoded in
  OpenStreetMap, and OSRM computes a street route from the unit's live GPS position. The
  responder's phone shows the route and reads the task aloud. The hub re-routes as the unit moves
  and detects arrival.
- **Reports** ("Road flooded near Gare d'Austerlitz") become incidents with an uncertainty radius.
  Low-confidence ones go to operator review.
- **Who may command whom:** only operators can dispatch other units. Responders can route
  themselves, unless the operations room has given them an active task.

## Deploying

| App | Build | Notes |
|---|---|---|
| geovox-hub-server | `npm run build`, then `npm start` | Long-running Node host (WebSockets). Persist `data/`. Set `GEOVOX_ALLOWED_ORIGINS` to the responder app's URL, plus `GEOVOX_ADMIN_*` and `NEXT_PUBLIC_FIELD_URL`. |
| geovox-responder | `NEXT_PUBLIC_HUB_URL=https://<hub> npm run build`, then `npm start` | Any HTTPS host. |

Each app has an `.env.example` and its own README (`geovox-hub-server/README.md` covers the hub
protocol, voice pipeline, map domains and data sources).

## How the AI services and the hub fit together

```
 phone / console ── audio (webm/m4a) ──► hub  POST /hub/api/voice
                                          │
                                          ├─► gateway /v1/transcribe ─► speech   (Whisper large-v3-turbo)
                                          ├─► gateway /v1/incident   ─► semantic (Mistral Large 4 on Hugging Face,
                                          │                                       local Mistral 7B via Ollama as fallback)
                                          └─► OpenStreetMap: Nominatim geocoding · OSRM routing
                                          ▼
                     incident on every map, or a routed task pushed to the unit
```

**Speech.** Devices upload the recorded audio, and the hub sends it to Whisper through the
gateway.
- Whisper gets a spelling prompt:
  - **Callsigns:** all registered callsigns, teammates first.
  - **Place names from the speaker's own map:** each app reads the place names rendered on its map
    (stations, hospitals, rivers, landmarks, streets) and sends them with the audio
    (`shared/map-hints.ts`). This needs no extra network call.
  - **OpenStreetMap landmarks** around the speaker (`src/server/vocab.ts`): fetched from Overpass,
    cached per ~5 km cell, and prefetched on position updates.
- Misheard names are snapped to a visible place name before geocoding when they're at least 80 %
  similar ("Gare de Leon" → Gare de Lyon, "Øpital Sainte-Louis" → Hôpital Saint-Louis).
- Callsign matching accepts spoken-digit homophones inside a callsign ("Bravo for" → `BRAVO-4`,
  "Alpha too" → `ALPHA-2`), but never on their own, so "go to the bridge" isn't read as a callsign.
- Whisper auto-detects the language. Set `GEOVOX_WHISPER_FORCE_LANGUAGE=1` to force each
  device's language setting instead.
- Browser live captions are only a preview, and the fallback if Whisper is unreachable.

**Language.** `POST /v1/incident` on the semantic service returns the incident category,
severity, spatial relation, place spans, command intent and assignee callsign, all JSON-schema
constrained.
- Every incident also gets its **operational environment**: land, maritime, air, space, cyber or
  forest. For example, GPS jamming is space, ransomware is cyber, and a fire in woodland is forest.
  - The keyword fallback infers it too (`inferDomain` in `src/lib/pipeline/extract.ts`).
  - Older incidents derive it from their category.
  - Both apps show it on each incident, and the console's Reports feed can filter by it.
- Guardrails drop any place that isn't in the text and any callsign that isn't registered.
- The existing `/v1/analyze` endpoint is unchanged.

**Which models run.** Keys go in `./.env`, which is git-ignored. Each service tries its
providers in order and falls back automatically.

| Step | 1st | 2nd | Offline fallback |
|---|---|---|---|
| Speech (`geovox-ai/services/speech`) | Groq `whisper-large-v3-turbo` (`GROQ_API_KEY`) | — | local faster-whisper (`WHISPER_MODEL`) |
| Language (`geovox-ai/services/semantic`) | Groq `openai/gpt-oss-120b` (`GROQ_API_KEY`) | Mistral Large 4 on Hugging Face (`HF_TOKEN`, needs credits) | local Mistral 7B via Ollama |

Notes:
- **Groq has no Mistral model.** Mixtral was retired in 03/2025 and Mistral Saba in 07/2025.
  gpt-oss-120b supports structured JSON output and answers in under 1 s.
- **Choosing providers:** `SPEECH_PROVIDER=local` / `LLM_PROVIDER=ollama` force fully offline
  operation, and `LLM_PROVIDER=groq` uses Groq only.
- **Rate limits:** a 429 from Groq pauses it for the `retry-after` time.

Hugging Face details:
- **Hugging Face (primary):** set `HF_TOKEN` to a fine-grained token with "Make calls to
  Inference Providers" ([huggingface.co/settings/tokens](https://huggingface.co/settings/tokens)).
  - Default model: `mistralai/Mistral-Large-4-1T-A52B`, served by Mistral AI as a Hugging Face provider.
    Change it with `HF_MODEL`.
  - Calls go to the OpenAI-compatible router (`https://router.huggingface.co/v1`).
  - If the provider refuses structured output, the JSON schema is put in the prompt instead.
  - Transcripts leave the machine, so this needs internet. It also needs Inference Provider
    credit on the account: pre-paid credits or PRO.
  - A 401, 402 or 403 response, or an unsupported model, pauses Hugging Face for
    `HF_COOLDOWN_S` (default 300 s) and the local model answers instead.
- **Local Ollama (offline fallback):** `mistral:7b-instruct-v0.3-q4_K_M`
  (`ollama pull mistral:7b-instruct-v0.3-q4_K_M`). It's used when Hugging Face fails, or on its
  own with `LLM_PROVIDER=ollama`. Set `LLM_FALLBACK=0` to disable the fallback.
- `GET /health` on the semantic service reports the active provider and the fallback. The hub
  shows the active model on each report's "Language intelligence" step.

**Gateway.** The hub only talks to the gateway (`GEOVOX_AI_URL`, default
`http://127.0.0.1:8000`, which is the port compose publishes).
- New gateway routes: `/v1/status` (per-component health), `/v1/transcribe` and `/v1/incident`.
- `/v1/process-audio` is unchanged.

**Degradation.** Each piece falls back independently:
- Speech: Groq Whisper → local Whisper → Voxtral (`MISTRAL_API_KEY`) → browser captions.
- Language: Groq → Mistral on Hugging Face → local Mistral 7B (Ollama) → Mistral API → rule-based extraction.

The console and the responder sign-in pages both show live engine status.

OpenAPI specs for all three services are in `backend/docs/api/`.
