/**
 * GeoVox Hub persistence — SQLite via Node's built-in `node:sqlite` (no native deps).
 * Tables: personnel, positions (track history), events, tasks, messages.
 * Swap for PostgreSQL/PostGIS later by re-implementing this module.
 */
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { ChatMessage, Mission, Person, Position, Role, Task, TrackPoint } from "../src/lib/hub-protocol";
import type { GeoEvent } from "../src/lib/types";

const DB_PATH = process.env.GEOVOX_DB || path.join(process.cwd(), "data", "geovox.db");
mkdirSync(path.dirname(DB_PATH), { recursive: true });

function open(): DatabaseSync {
  const d = new DatabaseSync(DB_PATH);
  // Schema v2 (separate operator/field credentials). Move an older file aside instead of mutating it.
  const cols = d.prepare("PRAGMA table_info(personnel)").all() as { name: string }[];
  if (cols.length && !cols.some((c) => c.name === "pin_hash")) {
    d.close();
    const aside = `${DB_PATH}.v1-${Date.now()}`;
    renameSync(DB_PATH, aside);
    console.warn(`[hub] old database schema moved to ${aside}`);
    return new DatabaseSync(DB_PATH);
  }
  return d;
}

export const db = open();
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS personnel (
    id TEXT PRIMARY KEY,
    callsign TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,                  -- 'operator' | 'field'
    unit TEXT,
    username TEXT UNIQUE COLLATE NOCASE, -- operators only
    password_hash TEXT,                  -- operators only (scrypt)
    pin_hash TEXT,                       -- field responders only (scrypt)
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
    app TEXT NOT NULL,                   -- 'operator' | 'field'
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
  CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, assignee_id TEXT NOT NULL, created_at TEXT NOT NULL, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS missions (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY, at TEXT NOT NULL, from_id TEXT NOT NULL, to_id TEXT NOT NULL, json TEXT NOT NULL
  );
`);

const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;

/* -------------------------------- personnel -------------------------------- */

type PersonRow = {
  id: string;
  callsign: string;
  name: string;
  role: Role;
  unit: string | null;
  username: string | null;
  password_hash: string | null;
  pin_hash: string | null;
  is_admin: number;
  active: number;
  created_at: string;
  last_seen: string | null;
  position: string | null;
};

const toPerson = (r: PersonRow, online: boolean): Person => ({
  id: r.id,
  callsign: r.callsign,
  name: r.name,
  role: r.role,
  unit: r.unit ?? undefined,
  username: r.username ?? undefined,
  is_admin: !!r.is_admin,
  active: !!r.active,
  online,
  last_seen: r.last_seen,
  position: r.position ? (JSON.parse(r.position) as Position) : null,
  created_at: r.created_at,
});

const getRow = (id: string) => db.prepare("SELECT * FROM personnel WHERE id = ?").get(id) as PersonRow | undefined;

/* ------------------------------ credentials ------------------------------ */

function hashSecret(secret: string): string {
  const salt = randomBytes(16);
  return ["scrypt", salt.toString("base64"), scryptSync(secret, salt, 32).toString("base64")].join("$");
}

function verifySecret(secret: string, stored: string | null): boolean {
  if (!stored) return false;
  const [, salt, hash] = stored.split("$");
  if (!salt || !hash) return false;
  const want = Buffer.from(hash, "base64");
  const got = scryptSync(secret, Buffer.from(salt, "base64"), want.length);
  return timingSafeEqual(want, got);
}

export const newPin = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

function nextId(): string {
  const n = (db.prepare("SELECT COUNT(*) AS n FROM personnel").get() as { n: number }).n + 1;
  return `GV-${String(n).padStart(4, "0")}`;
}

export function createOperator(p: {
  username: string;
  password: string;
  name: string;
  callsign: string;
  unit?: string;
  is_admin?: boolean;
  created_by?: string;
}): Person {
  const id = nextId();
  db.prepare(
    "INSERT INTO personnel (id, callsign, name, role, unit, username, password_hash, is_admin, created_at, created_by) VALUES (?, ?, ?, 'operator', ?, ?, ?, ?, ?, ?)",
  ).run(id, p.callsign, p.name, p.unit ?? null, p.username, hashSecret(p.password), p.is_admin ? 1 : 0, new Date().toISOString(), p.created_by ?? null);
  return toPerson(getRow(id)!, false);
}

/** Registers a field responder; returns the one-time PIN (shown once, to the issuing operator). */
export function createFieldPerson(p: { name: string; callsign: string; unit?: string; created_by: string }): { person: Person; pin: string } {
  const id = nextId();
  const pin = newPin();
  db.prepare("INSERT INTO personnel (id, callsign, name, role, unit, pin_hash, created_at, created_by) VALUES (?, ?, ?, 'field', ?, ?, ?, ?)").run(
    id,
    p.callsign,
    p.name,
    p.unit ?? null,
    hashSecret(pin),
    new Date().toISOString(),
    p.created_by,
  );
  return { person: toPerson(getRow(id)!, false), pin };
}

export function resetPin(id: string): string | null {
  const r = getRow(id);
  if (!r || r.role !== "field") return null;
  const pin = newPin();
  db.prepare("UPDATE personnel SET pin_hash = ? WHERE id = ?").run(hashSecret(pin), id);
  revokeSessions(id);
  return pin;
}

export function setActive(id: string, active: boolean) {
  db.prepare("UPDATE personnel SET active = ? WHERE id = ?").run(active ? 1 : 0, id);
  if (!active) revokeSessions(id);
}

export const operatorCount = () => (db.prepare("SELECT COUNT(*) AS n FROM personnel WHERE role = 'operator'").get() as { n: number }).n;
export const usernameTaken = (u: string) => !!db.prepare("SELECT 1 FROM personnel WHERE username = ?").get(u);
export const callsignTaken = (callsign: string) => !!db.prepare("SELECT 1 FROM personnel WHERE callsign = ?").get(callsign);

export function verifyOperator(username: string, password: string): PersonRow | null {
  const r = db.prepare("SELECT * FROM personnel WHERE username = ? AND role = 'operator'").get(username) as PersonRow | undefined;
  return r && r.active && verifySecret(password, r.password_hash) ? r : null;
}

/** Field login by personnel id (GV-0007) or callsign (BRAVO-4) + PIN. */
export function verifyField(idOrCallsign: string, pin: string): PersonRow | null {
  const key = idOrCallsign.trim();
  const r = db.prepare("SELECT * FROM personnel WHERE (id = ? OR callsign = ?) AND role = 'field'").get(key.toUpperCase(), key) as PersonRow | undefined;
  return r && r.active && verifySecret(pin, r.pin_hash) ? r : null;
}

/* -------------------------------- sessions -------------------------------- */

export type App = "operator" | "field";
const SESSION_TTL_MS = 7 * 24 * 3600_000;
const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex");

export function createSession(personId: string, app: App): string {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  db.prepare("INSERT INTO sessions (token_hash, person_id, app, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").run(
    tokenHash(token),
    personId,
    app,
    now,
    now + SESSION_TTL_MS,
  );
  return token;
}

export function getSession(token: string): { person: PersonRow; app: App } | null {
  const s = db.prepare("SELECT person_id, app, expires_at FROM sessions WHERE token_hash = ?").get(tokenHash(token)) as
    | { person_id: string; app: App; expires_at: number }
    | undefined;
  if (!s || s.expires_at < Date.now()) return null;
  const person = getRow(s.person_id);
  if (!person || !person.active) return null;
  return { person, app: s.app };
}

export function deleteSession(token: string) {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash(token));
}
export function revokeSessions(personId: string) {
  db.prepare("DELETE FROM sessions WHERE person_id = ?").run(personId);
}

export function getPerson(id: string, online: (id: string) => boolean): Person | null {
  const r = getRow(id);
  return r ? toPerson(r, online(id)) : null;
}

export function listPersonnel(online: (id: string) => boolean): Person[] {
  return (db.prepare("SELECT * FROM personnel ORDER BY callsign").all() as PersonRow[]).map((r) => toPerson(r, online(r.id)));
}

export function touch(id: string) {
  db.prepare("UPDATE personnel SET last_seen = ? WHERE id = ?").run(new Date().toISOString(), id);
}

/** Saves the latest position; appends to the track if it moved ≥ 8 m or ≥ 10 s passed. */
export function savePosition(id: string, pos: Position): TrackPoint | null {
  db.prepare("UPDATE personnel SET position = ?, last_seen = ? WHERE id = ?").run(JSON.stringify(pos), pos.at, id);
  const at = Date.parse(pos.at);
  const last = db.prepare("SELECT lng, lat, at FROM positions WHERE person_id = ? ORDER BY at DESC LIMIT 1").get(id) as
    | { lng: number; lat: number; at: number }
    | undefined;
  const moved = last ? Math.hypot((pos.point[0] - last.lng) * 71_000, (pos.point[1] - last.lat) * 111_000) : Infinity;
  if (last && moved < 8 && at - last.at < 10_000) return null;
  db.prepare("INSERT INTO positions (person_id, lng, lat, accuracy, at) VALUES (?, ?, ?, ?, ?)").run(
    id,
    pos.point[0],
    pos.point[1],
    pos.accuracy_m ?? null,
    at,
  );
  return [pos.point[0], pos.point[1], at];
}

export function recentTracks(sinceMs: number): Record<string, TrackPoint[]> {
  const rows = db.prepare("SELECT person_id, lng, lat, at FROM positions WHERE at >= ? ORDER BY at").all(sinceMs) as {
    person_id: string;
    lng: number;
    lat: number;
    at: number;
  }[];
  const out: Record<string, TrackPoint[]> = {};
  for (const r of rows) (out[r.person_id] ??= []).push([r.lng, r.lat, r.at]);
  return out;
}

/* ---------------------------------- events --------------------------------- */

export function saveEvent(e: GeoEvent) {
  db.prepare("INSERT INTO events (id, created_at, json) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json").run(
    e.id,
    e.created_at,
    JSON.stringify(e),
  );
}
export const getEvent = (id: string) => {
  const r = db.prepare("SELECT json FROM events WHERE id = ?").get(id) as { json: string } | undefined;
  return r ? (JSON.parse(r.json) as GeoEvent) : null;
};
export const listEvents = (limit = 500) =>
  (db.prepare("SELECT json FROM events ORDER BY created_at DESC LIMIT ?").all(limit) as { json: string }[]).map((r) => JSON.parse(r.json) as GeoEvent);

/* ---------------------------------- tasks ---------------------------------- */

export function newTaskId() {
  return uid("tsk");
}
export function saveTask(t: Task) {
  db.prepare(
    "INSERT INTO tasks (id, assignee_id, created_at, json) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json",
  ).run(t.id, t.assignee_id, t.created_at, JSON.stringify(t));
}
export const getTask = (id: string) => {
  const r = db.prepare("SELECT json FROM tasks WHERE id = ?").get(id) as { json: string } | undefined;
  return r ? (JSON.parse(r.json) as Task) : null;
};
export const listTasks = (limit = 300) =>
  (db.prepare("SELECT json FROM tasks ORDER BY created_at DESC LIMIT ?").all(limit) as { json: string }[]).map((r) => JSON.parse(r.json) as Task);
export const activeTasksFor = (personId: string) =>
  listTasks().filter((t) => t.assignee_id === personId && ["assigned", "accepted", "en_route"].includes(t.status));

/* --------------------------------- messages -------------------------------- */

export function saveMessage(m: Omit<ChatMessage, "id" | "at">): ChatMessage {
  const msg: ChatMessage = { ...m, id: uid("msg"), at: new Date().toISOString() };
  db.prepare("INSERT INTO messages (id, at, from_id, to_id, json) VALUES (?, ?, ?, ?, ?)").run(msg.id, msg.at, msg.from_id, msg.to, JSON.stringify(msg));
  return msg;
}

/** Broadcasts + direct messages visible to `personId`. */
export function messagesFor(personId: string, limit = 200): ChatMessage[] {
  return (
    db
      .prepare("SELECT json FROM messages WHERE to_id = 'all' OR to_id = ? OR from_id = ? ORDER BY at DESC LIMIT ?")
      .all(personId, personId, limit) as { json: string }[]
  )
    .map((r) => JSON.parse(r.json) as ChatMessage)
    .reverse();
}

/* --------------------------------- missions -------------------------------- */

export const newMissionId = () => uid("msn");
export function saveMission(m: Mission) {
  db.prepare("INSERT INTO missions (id, created_at, json) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json").run(
    m.id,
    m.created_at,
    JSON.stringify(m),
  );
}
export const listMissions = () =>
  (db.prepare("SELECT json FROM missions ORDER BY created_at DESC").all() as { json: string }[]).map((r) => JSON.parse(r.json) as Mission);

/** Most recent messages (newest last), for per-viewer filtering. */
export function recentMessages(limit = 600): ChatMessage[] {
  return (db.prepare("SELECT json FROM messages ORDER BY at DESC LIMIT ?").all(limit) as { json: string }[])
    .map((r) => JSON.parse(r.json) as ChatMessage)
    .reverse();
}
