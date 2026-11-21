# ADR 0001: MongoDB for the cloud Hub, SQLite kept for offline

- Status: proposed
- Date: 2026-11-21

## Context

The Hub stored everything in a local SQLite file. We want the Hub in the cloud
(Railway) with a managed database, and the team chose MongoDB Atlas. The Hub's
database module exposes about 30 synchronous functions used by `hub.ts`,
`rest.ts` and `missions.ts`, including inside WebSocket handlers. The Hub runs
as a single process because live WebSocket connections are held in memory.

## Decision

- Add a MongoDB backend with the same synchronous API: it loads the working set
  into memory at startup, serves reads from memory and writes through to MongoDB
  in order.
- Keep the SQLite backend unchanged; choose the backend with `MONGODB_URI`.
- Store events, tasks, missions and messages as real documents; GPS points as
  GeoJSON with a `2dsphere` index and a TTL index.

## Consequences

- No changes to the Hub's callers, so no risk of a missing `await` in handlers.
- Offline command posts keep working with SQLite and no extra service.
- The Hub must stay a single instance (already true). Running several instances
  later needs shared state (e.g. Redis) and reads from MongoDB instead of memory.
- A crash can lose writes still in the queue (normally milliseconds). Pending
  writes are flushed on SIGTERM/SIGINT.
- Memory holds personnel, sessions, events, tasks, missions, the last 5,000
  messages and 6 h of tracks; fine for a hackathon and early pilots.
