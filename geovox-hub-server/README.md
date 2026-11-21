# GeoVox — Operations dashboard + Hub server

One Node process serves the **dashboard** (Next.js) and the **GeoVox Hub**. The hub is the central
node of the operation network:

- **Personnel registry.** Each person registers once and gets an ID (`GV-0001`, …) and a token.
- **Live tracking.** Every connected device streams its GPS position. The hub stores tracks and
  sends updates to every node.
- **Voice to the server.** Speech is processed on the hub:
  - **Commands** become routed tasks. For example, "BRAVO-4, go to Gare de Lyon" geocodes Gare de
    Lyon in OpenStreetMap and computes a street route (OSRM) from BRAVO-4's live position.
    BRAVO-4's device shows the route and reads the task aloud.
  - **Reports** become geolocated incidents on everyone's map.
- **Messaging between nodes.** Direct and broadcast messages, task updates (accept, en route,
  arrived), and incident review are all relayed and saved by the hub.
- **Re-routing.** The hub re-routes as a unit moves, and marks the task arrived within 40 m.
- **Missions.** Operators group responders into a mission (Missions tab):
  - **Team:** pick members from registered responders and name a team leader. Each responder is
    on at most one planned/active mission; adding them to another moves them.
  - **Area of operations:** search a named region and get its OpenStreetMap boundary (e.g.
    "Ukraine", an oblast, a city), or draw a polygon on the map.
  - **Status and timeline:** planned → active → completed / aborted. Every change, membership
    move, geofence crossing and incident in the mission is logged.
  - **Geofence:** while a mission is active, a member who leaves the area is flagged on the
    console, warned on their device, and announced in the team channel.
  - **Team channel:** `mission:<id>`, for members and operators.
  - **Compartmentalised:** a field device only receives its own mission's people, incidents,
    tasks, messages and mission data. Unassigned responders only see other unassigned ones.
    Operators see everything.
  - **Leader tasking:** the team leader can task their own members, by voice or on the map.

There is **no dummy data**. Personnel, positions, incidents, tasks and messages only come from
people using the system. Map layers come from live public APIs.

## Run

See the repo README (`../README.md`) for running both apps and the sign-in flow. This app
is the **Operator console and the GeoVox Hub**. Operators sign in with a username and password,
and register field responders, who get an ID + PIN for the separate responder app (`../geovox-responder`).

| Script | What it does |
|---|---|
| `npm run dev` | console + hub (custom Next server) on :3000 |
| `npm run build` / `npm start` | production build / run |
| `npm run certs` | self-signed TLS cert (`certificates/`) for LAN phones |

Hub data lives in `data/geovox.db` (SQLite). Delete it to reset the operation.

## Voice

Click **Voice report** or press **V**. It listens immediately and stops after about 2 s of silence.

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

Defined in `src/lib/hub-protocol.ts`. WebSocket endpoint: `/hub/ws`.

| node → hub | hub → node |
|---|---|
| `hello {id, token}` | `welcome {self, personnel, events, tasks, messages, tracks, missions}` (filtered per device) |
| `position {point, accuracy_m, heading, speed_mps, source}` | `person {person}`, `track {id, point}` |
| `voice {ref, transcript, language, view}` | `progress {ref, from_id, progress}`, `voice.result {ref, kind, event_id \| task_id}` |
| `task.create {assignee_id, destination}`, `task.update {id, status}` | `task {task}` (with `route` GeoJSON, distance, duration) |
| `chat {to: "all" \| personId \| "mission:<id>", text}` | `chat {message}` |
| `mission.save {ref, mission}`, `mission.status {id, status}` (operators) | `mission {mission}`, `mission.saved {ref, id}` |
| `event.verify / event.reject / event.correct` | `event {event}` |

REST endpoints under `/hub/api` (full list in `server/rest.ts`):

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
- **Cross-origin callers** (the Field app) must be listed in `GEOVOX_ALLOWED_ORIGINS`.

## Map domains (data gateway, `src/app/api`)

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
gateway caches responses in `.cache/` and throttles Nominatim to 1 request/s. For anything beyond
a demo, point `NOMINATIM_URL`, `OSRM_URL`, `OSRM_FOOT_URL` and `OVERPASS_URLS` at self-hosted
instances (see `.env.example`).

## Code map

```
server/index.ts      custom server: Next + hub on one port, HTTPS if certs exist
server/hub.ts        connections, presence, tracking, voice → task/event, routing, relay
server/missions.ts   missions: membership, status, geofence, per-device visibility
server/commands.ts   callsign matching + command detection
server/db.ts         SQLite persistence (personnel, positions, events, tasks, messages, missions)
server/rest.ts       /hub/api endpoints
src/server/          OSM clients, pipeline (Nominatim/OSRM), Mistral, domain providers
src/lib/store.tsx    client state; hub connection; GPS sharing
src/components/      map, panels (Reports / Missions / Team / Comms / Explore), voice dock, task banner
```

## Security notes (prototype)

- Passwords and PINs are stored as scrypt hashes, and session tokens as SHA-256 hashes.
- Logins are rate-limited (8 attempts / 5 min).
- Field devices can't perform operator actions.
- Before a real deployment, add operator SSO (OIDC is in the PRD stack) and serve everything over
  HTTPS with real certificates.
