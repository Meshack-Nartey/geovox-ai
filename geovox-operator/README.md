# GeoVox operator console

The control-room frontend (Next.js 16 + MapLibre) on port **3000**. It has no server of its own:
everything (sign-in, personnel, missions, live tracking, voice, map data) comes from the backend
hub in `../backend/hub`, which it reaches at `NEXT_PUBLIC_HUB_URL` (default: this host, port 4100).

What operators do here:
- **Reports:** live incident feed with verify / correct / reject, filtered by environment.
- **Missions:** create teams with a leader, set an area of operations (OSM boundary or drawn),
  start / complete / abort, watch the geofence and the timeline.
- **Team:** register field responders (ID + one-time PIN) and dispatch them.
- **Comms:** direct, all-units and per-mission channels.
- **Explore:** land, sea, air, space, cyber and forest map layers.
- **Voice report:** click it or press **V**; speech goes to the hub (Whisper) and becomes an
  incident or a routed task.

```bash
npm install
npm run dev          # http://localhost:3000
npm run dev:https    # https, using the backend's certificates (npm run certs in ../backend/hub)
npm run build && npm start
```

Sign in with the operator username and password (see `../backend/hub/README.md`). Set
`NEXT_PUBLIC_FIELD_URL` to the responder app's URL if it isn't on port 3001 of the same host.
The shared API contract (hub protocol, types) lives in `../shared`.
