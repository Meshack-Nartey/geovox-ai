# Database

`schema.ts` is the single source of truth for GeoVox's persistent SQLite schema. The hub
(`../hub`) applies it at startup and is the only writer. Both frontends reach the data through
the hub's authenticated REST and WebSocket APIs; they never open the database themselves.

- Runtime data lives in `../data/` (git-ignored): `geovox.db` (+ WAL files) and the data-gateway
  cache in `../data/cache/`. Override with `GEOVOX_DB` (file) or `GEOVOX_DATA_DIR` (folder).
- The AI services (`../services`, `../gateway`) are stateless; they return results to the hub.
