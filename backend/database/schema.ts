/**
 * GeoVox's shared SQLite data contract.
 *
 * The Hub is currently the sole database writer. Both the operator console and
 * responder app access this data through the Hub's REST/WebSocket API, rather
 * than opening the database from their browser deployments.
 */
export const DATABASE_SCHEMA_VERSION = 2;

export const SQLITE_SCHEMA = `
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS personnel (
    id TEXT PRIMARY KEY,
    callsign TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    unit TEXT,
    username TEXT UNIQUE COLLATE NOCASE,
    password_hash TEXT,
    pin_hash TEXT,
    is_admin INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    created_by TEXT,
    last_seen TEXT,
    position TEXT
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    person_id TEXT NOT NULL,
    app TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS positions (
    person_id TEXT NOT NULL,
    lng REAL NOT NULL,
    lat REAL NOT NULL,
    accuracy REAL,
    at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS positions_by_person ON positions(person_id, at);

  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    assignee_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS missions (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    json TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    at TEXT NOT NULL,
    from_id TEXT NOT NULL,
    to_id TEXT NOT NULL,
    json TEXT NOT NULL
  );
`;

/** Identifies the credential split introduced in schema version 2. */
export const REQUIRED_PERSONNEL_COLUMNS = ["pin_hash"] as const;
