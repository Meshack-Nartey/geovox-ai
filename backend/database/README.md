# Database

`schema.ts` is the single source of truth for GeoVox's persistent SQLite schema. The hub
(`../hub`) applies it at startup and is the only writer. Both frontends reach the data through
the hub's authenticated REST and WebSocket APIs; they never open the database themselves.

- Runtime data lives in `../data/` (git-ignored): `geovox.db` (+ WAL files) and the data-gateway
  cache in `../data/cache/`. Override with `GEOVOX_DB` (file) or `GEOVOX_DATA_DIR` (folder).
- The AI services (`../services`, `../gateway`) are stateless; they return results to the hub.

## Storage backends

The hub picks its backend once, at startup (`../hub/src/db.ts`):

| `MONGODB_URI` | Backend | Use for |
|---|---|---|
| set | MongoDB (`../hub/src/db.mongo.ts`) | the cloud deployment (MongoDB Atlas) |
| not set | SQLite (`../hub/src/db.sqlite.ts`, schema in `schema.ts`) | local development and offline command posts |

Both export the same synchronous API, so the rest of the hub does not change. The MongoDB
backend loads its working set into memory at startup and writes every change through to
MongoDB in order: each write is retried with backoff, GPS track points are dropped first if
the queue backs up (over `GEOVOX_DB_MAX_PENDING`, default 10,000), and pending writes are
flushed on shutdown for up to 8 s. This relies on the hub running as a single process (it
holds the live WebSocket connections and numbers personnel `GV-0001`, `GV-0002`, …).

MongoDB collections: `personnel`, `sessions` (TTL on expiry), `positions` (GeoJSON point with
a `2dsphere` index, TTL after `GEOVOX_POSITION_TTL_DAYS`, default 7), `events`, `tasks`,
`missions`, `messages`. Callsigns and usernames are unique ignoring case, like the
`COLLATE NOCASE` columns in `schema.ts`.

| Variable | Default | Meaning |
|---|---|---|
| `MONGODB_URI` | none | Atlas connection string, e.g. `mongodb+srv://user:password@cluster.mongodb.net/geovox` |
| `MONGODB_DB` | the database in the URI, else `geovox` | database name |
| `GEOVOX_POSITION_TTL_DAYS` | `7` | how long GPS track history is kept in MongoDB |
| `GEOVOX_DB_MAX_PENDING` | `10000` | queued writes above which new track points are dropped |

Never commit the connection string: locally put it in the repo-root `.env` (git-ignored, loaded
by `npm run dev`), in the cloud in the host's environment variables. Tests:
`npm --prefix backend/hub run test:db`. Decision record: `../docs/adr/0001-mongodb-hub-persistence.md`.

