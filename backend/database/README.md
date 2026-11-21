# Shared database

`schema.ts` is the single source of truth for GeoVox's persistent SQLite
schema. The Hub applies it at startup, then exposes shared operational state to
both product clients:

- `geovox-hub-server` is the trusted database writer and API host.
- `geovox-responder` reads and writes operational state through the Hub's
  authenticated REST and WebSocket APIs.
- `geovox-ai` is stateless with respect to operations; it returns intelligence
  results to the Hub gateway.

Set `GEOVOX_DB` on the Hub to choose the shared SQLite database file. The
current default remains `geovox-hub-server/data/geovox.db` for backwards
compatibility with existing deployments.
