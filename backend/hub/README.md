# GeoVox backend hub

The central server of the operation network, as one Node process (default port **4100**). It
owns all data, and both frontends are clients of it:

- **REST** under `/hub/api`: sign-in, personnel, events, voice upload.
- **WebSocket** `/hub/ws`: the live node network (positions, tasks, chat, missions).
- **Data gateway** under `/api`: OSM search and boundaries, live map layers.
- **Persistence:** SQLite in `../data/geovox.db` (schema in `../database/schema.ts`).

It features:

- **Personnel registry.** Each person registers once and gets an ID (`GV-0001`, …) and a token.
- **Live tracking.** Every connected device streams its GPS position. The hub stores tracks and
  sends updates to every node.
- **Voice to the server.** Speech is processed on the hub:
  - **Commands** become routed tasks. For example, "BRAVO-4, go to Gare de Lyon" geocodes Gare de
    Lyon in OpenStreetMap and computes a street route (OSRM) from BRAVO-4's live position.
  - **Reports** become geolocated incidents on everyone's map.
- **Messaging between nodes.** Direct and broadcast messages, task updates (accept, en route,
  arrived), and incident review are all relayed and saved by the hub.
- **Re-routing.** The hub re-routes as a unit moves, and marks the task arrived within 40 m.
- **Missions.** Operators group responders into a mission:
  - **Team:** members and a team leader. Each responder is on at most one planned/active mission.
  - **Area of operations:** an OpenStreetMap boundary (e.g. "Ukraine") or a drawn polygon.
  - **Status and timeline:** planned → active → completed / aborted, with every change logged.
  - **Geofence:** a member leaving the area of an active mission is flagged to operators, the
    member and the team channel.
  - **Team channel** `mission:<id>`, and **compartmentalisation**: a field device only receives
    its own mission's people, incidents, tasks, messages and mission data.
  - **Leader tasking:** the team leader can task their own members.

There is **no dummy data**. Personnel, positions, incidents, tasks and messages only come from
people using the system. Map layers come from live public APIs.

## Run

Requires Node 22.5+ (the hub uses the built-in `node:sqlite`).

```bash
npm install
npm run dev          # http://localhost:4100 (restarts on changes)
npm run certs        # self-signed TLS cert for localhost + LAN IPs, then restart
npm run typecheck && npm run lint
```

On first start the hub creates an `admin` operator and prints a generated password once. Set
`GEOVOX_ADMIN_PASSWORD` (in the repo-root `.env`, which `npm run dev` loads) to choose it instead.

| Variable | Purpose |
|---|---|
| `PORT` | listen port (default 4100) |
| `GEOVOX_ALLOWED_ORIGINS` | comma-separated frontend origins (operator console, responder) |
| `GEOVOX_DATA_DIR` / `GEOVOX_DB` | data folder (default `../data`) / database file |
| `MONGODB_URI` | MongoDB Atlas connection string; when set, the hub uses MongoDB instead of SQLite (see `../database/README.md`) |
| `GEOVOX_AI_URL` | the AI gateway (default `http://127.0.0.1:8000`) |
| `GEOVOX_ADMIN_USERNAME` / `GEOVOX_ADMIN_PASSWORD` | first admin operator |
| `MISTRAL_API_KEY`, `FIRMS_MAP_KEY` | optional: Voxtral/Mistral fallback, NASA FIRMS fires |
| `NOMINATIM_URL`, `OSRM_URL`, `OSRM_FOOT_URL`, `OVERPASS_URLS` | self-hosted OSM services |

To reset the operation, stop the hub and delete `../data/geovox.db*`.

## Voice

Clicking **Voice report** (or pressing **V**) in either app records audio, which the hub transcribes
with Whisper (see the root README for the speech and language providers).

- **Commands** (become routed tasks):
  - "go / proceed / head / navigate / respond / dispatch / send … to …"
  - French: "allez à", "rendez-vous à"
  - German: "fahren Sie zu"
  - Name a callsign to command another unit; without one, the route is for you. Add "on foot" for
    a walking route.
- **Reports** (become incidents): anything else, e.g. "Road flooded near Gare d'Austerlitz". The
  hub searches near the speaker's GPS position first.
- **Callsigns** are matched the way speech engines write them: "Bravo four", "bravo 4", "BRAVO-4".
- **Speech-to-text:** Chrome, Edge and Safari stream live captions. Other browsers fall back to
  Mistral Voxtral on the hub (`MISTRAL_API_KEY`).

Operators can also dispatch without speaking: the **Dispatch** button on an incident, or
**Team → person → Dispatch** and then click a destination on the map.

## Hub protocol

Defined in `../../shared/hub-protocol.ts` (shared with both frontends). WebSocket endpoint: `/hub/ws`.

| node → hub | hub → node |
|---|---|
| `hello {id, token}` | `welcome {self, personnel, events, tasks, messages, tracks, missions}` (filtered per device) |
| `position {point, accuracy_m, heading, speed_mps, source}` | `person {person}`, `track {id, point}` |
| `voice {ref, transcript, language, view}` | `progress {ref, from_id, progress}`, `voice.result {ref, kind, event_id \| task_id}` |
| `task.create {assignee_id, destination}`, `task.update {id, status}` | `task {task}` (with `route` GeoJSON, distance, duration) |
| `chat {to: "all" \| personId \| "mission:<id>", text}` | `chat {message}` |
| `mission.save {ref, mission}`, `mission.status {id, status}` (operators) | `mission {mission}`, `mission.saved {ref, id}` |
| `event.verify / event.reject / event.correct` | `event {event}` |

REST endpoints under `/hub/api` (full list in `src/rest.ts`):

- **Sign-in:**
  - `POST /auth/operator/login {username, password}`
  - `POST /auth/field/login {login, pin}`
  - Both return a session token. Send it as `Authorization: Bearer <token>` on REST calls and in
    the WebSocket `hello`.
- **Personnel (operator only):**
  - `POST /personnel` registers a responder and returns a one-time PIN.
  - `POST /personnel/:id/pin` resets the PIN.
  - `POST /personnel/:id/active` revokes or restores access.
  - `POST /operators` adds an operator (admin only).
- `GET /personnel`, `GET /events`, `POST /transcribe`, `GET /health`.
- **Cross-origin callers** (operator console, responder app) must be listed in
  `GEOVOX_ALLOWED_ORIGINS`. In development any host on ports 3000 and 3001 is allowed.

## Map domains (data gateway, `src/api/gateway.ts`)

| Domain | Live data |
|---|---|
| Land | Emergency facilities (Overpass), landmarks, 3D buildings (OpenMapTiles) |
| Maritime | AIS vessels (Digitraffic, Baltic), OpenSeaMap seamarks, rescue stations (Overpass) |
| Air | ADS-B aircraft (adsb.lol, OpenSky fallback), heliports (Overpass) |
| Space | Sentinel, Galileo and ISS orbits (CelesTrak, SGP4 in the browser), next pass over the area |
| Cyber | Submarine cables (TeleGeography), data centres, exchanges, masts (Overpass) |
| Forest | Woodland, fire-fighting resources (Overpass), active fires (NASA FIRMS, `FIRMS_MAP_KEY`) |

Mission areas come from `GET /api/osm/area?q=…`, which returns Nominatim boundaries simplified
for geofencing.

Geocoding is Nominatim and routing is OSRM (car: router.project-osrm.org; foot: FOSSGIS). The
gateway caches responses in `../data/cache/` and throttles Nominatim to 1 request/s. For anything beyond
a demo, point `NOMINATIM_URL`, `OSRM_URL`, `OSRM_FOOT_URL` and `OVERPASS_URLS` at self-hosted
instances (see the root `.env.example`).

## Code map

```
src/index.ts         HTTP(S) server, WebSocket upgrade, CORS, routing
src/hub.ts           connections, presence, tracking, voice → task/event, routing, relay
src/missions.ts      missions: membership, status, geofence, per-device visibility
src/commands.ts      callsign matching + command detection
src/db.ts            SQLite persistence (uses ../database/schema.ts)
src/rest.ts          /hub/api endpoints
src/api/gateway.ts   /api data gateway
src/server/          OSM clients, pipeline (Nominatim/OSRM), AI client, domain providers, place vocabulary
src/lib/pipeline/    keyword extraction fallback and environment inference
```

## Security notes (prototype)

- Passwords and PINs are stored as scrypt hashes, and session tokens as SHA-256 hashes.
- Logins are rate-limited (8 attempts / 5 min).
- Field devices can't perform operator actions.
- Before a real deployment, add operator SSO (OIDC is in the PRD stack) and serve everything over
  HTTPS with real certificates.

## Docker / Railway

`Dockerfile` builds the hub from the **repo root** (it needs `shared/` and `backend/database/`):

```bash
docker build -f backend/hub/Dockerfile -t geovox-hub .
docker run -p 4100:4100 -e MONGODB_URI=... -e GEOVOX_ADMIN_PASSWORD=... geovox-hub
```

On Railway, keep the service's root directory at the repo root and set the variable
`RAILWAY_DOCKERFILE_PATH=backend/hub/Dockerfile`. Railway provides `PORT` and HTTPS.

