# GeoVox Responder

Mobile web app for field personnel. It connects to the GeoVox Hub (`../geovox-hub-server`).

- **Sign in** with your callsign or personnel ID plus the PIN issued by an operator.
- **Talk, four ways:**
  - **hold** the mic for push-to-talk (release sends);
  - **tap** it for hands-free (stops by itself when you pause);
  - **long-press anywhere on the map**;
  - press **V** on a keyboard (tap toggles, hold is push-to-talk, Esc cancels).
- **What happens to speech:** the audio goes to the hub and is transcribed by Whisper (GeoVox
  AI). Reports become incidents, and "navigate to …" becomes a route for yourself.
- **Tasks:** commands from the operations room arrive as tasks. The route is drawn, the phone
  reads the task aloud, and you can Accept, mark Arrived, or Decline.
- **Live GPS** goes to the hub, and the screen stays awake while you're on duty.
- **Missions:** when an operator assigns you to a mission, the top bar shows it. Tap it for the
  briefing: objective, area, team and leader.
  - The area of operations is outlined on the map.
  - While the mission is active, leaving the area turns on a red warning with a voice alert.
  - You only see your own team, plus the operations room.
  - A team leader can task their members by voice ("ALPHA-2, go to the bridge").
- **Messages** to control, plus your mission's team channel (or all units if you're not on a
  mission).
- **Installable** as an app (web manifest).

## Run

```bash
npm install
npm run dev            # http://localhost:3001 — expects the hub on the same host at :3000
npm run dev:https      # https, using the hub's certificates (run `npm run certs` in ../geovox-hub-server)
```

Configuration (`.env.example`): `NEXT_PUBLIC_HUB_URL` is the hub's URL in production. In dev it
defaults to the same host, port 3000.

The hub only accepts this app's origin if it's listed in `GEOVOX_ALLOWED_ORIGINS` on the hub.
