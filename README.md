# GeoVox AI — voice-to-geospatial operations

GeoVox turns spoken field reports and commands into verified, geolocated events and routed tasks
on a shared operational map. EDTH Paris 2026, Lysk challenge.

## What's in this repo

| Part | What it is | Stack | Default port |
|---|---|---|---|
| `backend/` | **Everything server-side.** The hub (`backend/hub`: auth, personnel registry, live tracking, missions, voice → incidents and routed tasks, messaging, data gateway, SQLite data), the AI services (speech, semantic, gateway) with Docker and OpenAPI specs, and the database schema. | Node + WebSocket + SQLite, Python + FastAPI, Docker, Ollama | 4100 (hub), 8000 (AI gateway) |
| `geovox-operator/` | **Operator console.** Control-room frontend: reports, missions, team, comms, map layers. No server of its own; it talks to the hub. | Next.js 16, MapLibre | 3000 |
| `geovox-responder/` | **Responder app.** Mobile web app for field personnel: talk button, routed tasks, mission briefing, messages, GPS sharing. | Next.js 16, MapLibre | 3001 |
| `shared/` | **API contract.** Hub protocol, types and helpers shared by the backend and both frontends (`@geovox/shared/*`). | TypeScript | — |

```
 Operators ──► geovox-operator (:3000) ──┐
                                           ├── REST + WebSocket + /api ──► backend/hub (:4100)
 Responders ─► geovox-responder  (:3001) ──┘                                   │
                                                                               ├── SQLite (backend/data)
                                                                               ├── OpenStreetMap: Nominatim · OSRM · Overpass
                                                                               ├── live data: ADS-B · AIS · CelesTrak · TeleGeography
                                                                               └── backend/gateway :8000 → speech + semantic (Whisper, LLM)
```

## Run

Requires Node 22.5+ (the hub uses the built-in `node:sqlite`) and, for the AI services, Python 3.12.

```bash
# 1. AI services (speech :8001, semantic :8002, gateway :8000)
docker compose -f backend/compose.yaml up        # or: cd backend && uv sync && scripts/start_services.sh

# 2. hub + both frontends
npm --prefix backend/hub install
npm --prefix geovox-operator install
npm --prefix geovox-responder install
node scripts/dev-web.mjs        # hub :4100, operator console :3000, responder :3001
```

Keys and settings go in a git-ignored `.env` at the repo root (see `.env.example`).

1. **Operator console** (http://localhost:3000): sign in as `admin`. On first start the hub
   prints a generated password once. Set `GEOVOX_ADMIN_PASSWORD` in `.env` to choose it instead.
2. **Team → Add field responder:** registers a person and issues a personnel ID (GV-0002) and a
   one-time 6-digit PIN.
3. **Responder app** (http://localhost:3001): the responder signs in with their callsign or ID
   plus the PIN.

All runtime data (database, API cache) is in `backend/data/`, and local model weights in
`backend/models/`; both are git-ignored.

**Phones on the LAN** need HTTPS for the microphone and GPS:

```bash
npm --prefix backend/hub run certs          # self-signed cert for localhost + LAN IPs
npm --prefix backend/hub run dev            # https://<ip>:4100
npm --prefix geovox-operator run dev:https   # https://<ip>:3000
npm --prefix geovox-responder run dev:https    # https://<ip>:3001
```

On each phone, accept the certificate warning for all three addresses.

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

| Part | Build | Notes |
|---|---|---|
| backend/hub | `npm install`, then `npm start` | Long-running Node host (WebSockets). Persist `backend/data/`. Set `GEOVOX_ALLOWED_ORIGINS` to the two frontend URLs, plus `GEOVOX_ADMIN_*` and `GEOVOX_AI_URL`. |
| backend AI services | `docker compose -f backend/compose.yaml up` | GPU recommended for local Whisper; Groq and Hugging Face are optional cloud providers. |
| geovox-operator | `NEXT_PUBLIC_HUB_URL=https://<hub> NEXT_PUBLIC_FIELD_URL=https://<responder> npm run build`, then `npm start` | Any HTTPS host. |
| geovox-responder | `NEXT_PUBLIC_HUB_URL=https://<hub> npm run build`, then `npm start` | Any HTTPS host. |

`backend/hub/README.md` covers the hub protocol, REST endpoints, missions, map data sources and
code map.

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
  - **OpenStreetMap landmarks** around the speaker (`backend/hub/src/server/vocab.ts`): fetched from Overpass,
    cached per ~5 km cell, and prefetched on position updates.
- Misheard names are snapped to a visible place name before geocoding when they're at least 80 %
  similar ("Gare de Leon" → Gare de Lyon, "Øpital Sainte-Louis" → Hôpital Saint-Louis).
- Callsign matching accepts spoken-digit homophones inside a callsign ("Bravo for" → `BRAVO-4`,
  "Alpha too" → `ALPHA-2`), but never on their own, so "go to the bridge" isn't read as a callsign.
- The spelling hint sent to Whisper is kept short (at most 6 callsigns and 10 nearby places, 220
  characters): a long list of names makes Whisper copy their style and invent names on short clips.
  Set `GEOVOX_WHISPER_PROMPT=0` on the hub to send no hint at all.
- Places far from the map still work: the semantic service returns a corrected spelling for a
  misheard name ("Gal-Lau-Flandre" → "Gare Lille-Flandres, Lille"), which is geocoded without the
  40 km limit that applies to uncorrected names.
- Transcript repair: after Whisper, the language model fixes misheard command words and place
  names ("Brought me to Galleau, Flandre" → "Route me to Lille-Flandres") using the known callsigns
  and nearby places (`POST /v1/repair`). The browser's live captions of the same audio are passed
  as a second opinion: the two recognisers make different mistakes (Whisper "Gochang" vs captions
  "Belgium"). Guardrails keep the original if the fix adds or drops too
  much. The report shows "· corrected" when it was applied; `GEOVOX_TRANSCRIPT_REPAIR=0` turns it off.
- Segments Whisper invents for silence or noise (low confidence, repetition loops, stock
  subtitle phrases) are dropped before the transcript is used (`services/speech/hallucination.py`).
- Whisper auto-detects the language. Set `GEOVOX_WHISPER_FORCE_LANGUAGE=1` to force each
  device's language setting instead (recommended for short clips and accented speech).
- Browser live captions are only a preview, and the fallback if Whisper is unreachable.

**Language.** `POST /v1/incident` on the semantic service returns the incident category,
severity, spatial relation, place spans, command intent and assignee callsign, all JSON-schema
constrained.
- Every incident also gets its **operational environment**: land, maritime, air, space, cyber or
  forest. For example, GPS jamming is space, ransomware is cyber, and a fire in woodland is forest.
  - The keyword fallback infers it too (`inferDomain` in `backend/hub/src/lib/pipeline/extract.ts`).
  - Older incidents derive it from their category.
  - Both apps show it on each incident, and the console's Reports feed can filter by it.
- Guardrails drop any place that isn't in the text and any callsign that isn't registered.
- The existing `/v1/analyze` endpoint is unchanged.

**Which models run.** Keys go in `./.env`, which is git-ignored. Each service tries its
providers in order and falls back automatically.

| Step | 1st | 2nd | Offline fallback |
|---|---|---|---|
| Speech (`backend/services/speech`) | Groq `whisper-large-v3-turbo` (`GROQ_API_KEY`) | — | local faster-whisper (`WHISPER_MODEL`) |
| Language (`backend/services/semantic`) | Groq `openai/gpt-oss-120b` (`GROQ_API_KEY`) | Mistral Large 4 on Hugging Face (`HF_TOKEN`, needs credits) | local Mistral 7B via Ollama |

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

**AI gateway** (`backend/gateway`). The hub only talks to it (`GEOVOX_AI_URL`, default
`http://127.0.0.1:8000`, which is the port compose publishes).
- New gateway routes: `/v1/status` (per-component health), `/v1/transcribe` and `/v1/incident`.
- `/v1/process-audio` is unchanged.

**Degradation.** Each piece falls back independently:
- Speech: Groq Whisper → local Whisper → Voxtral (`MISTRAL_API_KEY`) → browser captions.
- Language: Groq → Mistral on Hugging Face → local Mistral 7B (Ollama) → Mistral API → rule-based extraction.

The console and the responder sign-in pages both show live engine status.

OpenAPI specs for all three services are in `backend/docs/api/`.
