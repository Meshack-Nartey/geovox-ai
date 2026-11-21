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

## Storage backends

The Hub picks its backend once, at startup (`geovox-hub-server/server/db.ts`):

| `MONGODB_URI` | Backend | Use for |
|---|---|---|
| set | MongoDB (`server/db.mongo.ts`) | the cloud deployment (MongoDB Atlas) |
| not set | SQLite (`server/db.sqlite.ts`, schema in `schema.ts`) | local development and offline command posts |

Both export the same synchronous API, so the rest of the Hub does not change.
The MongoDB backend loads its working set into memory at startup and writes
every change through to MongoDB in order. This is safe because the Hub runs as
a single process (it holds the live WebSocket connections).

MongoDB collections: `personnel`, `sessions` (TTL on expiry), `positions`
(GeoJSON point with a `2dsphere` index, TTL after `GEOVOX_POSITION_TTL_DAYS`,
default 7), `events`, `tasks`, `missions`, `messages`.

| Variable | Default | Meaning |
|---|---|---|
| `MONGODB_URI` | — | Atlas connection string, e.g. `mongodb+srv://user:password@cluster.mongodb.net/geovox` |
| `MONGODB_DB` | database in the URI, else `geovox` | database name |
| `GEOVOX_POSITION_TTL_DAYS` | `7` | how long GPS track history is kept |

Never commit the connection string: set it in the host's environment variables.
Run the persistence tests with `npm --prefix geovox-hub-server run test:db`.
See `backend/docs/adr/0001-mongodb-hub-persistence.md` for why.
