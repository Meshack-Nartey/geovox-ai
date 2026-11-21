/**
 * GeoVox Hub persistence — MongoDB (Atlas in the cloud, or a local mongod).
 *
 * Same API as `./db.sqlite.ts`, so the Hub's callers stay synchronous:
 *  - `init()` connects, creates indexes and loads the working set into memory;
 *  - reads are served from memory;
 *  - every write updates memory first, then is persisted to MongoDB through an
 *    ordered write queue (failures are logged, never thrown into a request).
 *
 * This is safe because the Hub already runs as a single process (live WebSocket
 * connections are held in memory), so it is the only writer.
 */
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";
import { MongoClient, type Collection, type Db, type Document } from "mongodb";
import type { ChatMessage, Mission, Person, Position, Role, Task, TrackPoint } from "@geovox/shared/hub-protocol";
import type { GeoEvent } from "@geovox/shared/types";

/* ---------------------------------- config --------------------------------- */

/** Position history older than this is deleted by MongoDB (TTL index). Default: 7 days. */
const POSITION_TTL_S = Number(process.env.GEOVOX_POSITION_TTL_DAYS || 7) * 24 * 3600;
/** Position history kept in memory for live tracks. */
const TRACK_MEMORY_MS = 6 * 3600_000;
/** Messages kept in memory (the Hub only ever reads the most recent ones). */
const MESSAGE_MEMORY = 5000;

/* ---------------------------------- state ---------------------------------- */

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
  created_by?: string | null;
  last_seen: string | null;
  position: string | null;
};
type SessionRow = { person_id: string; app: App; created_at: number; expires_at: number };

const people = new Map<string, PersonRow>();
const sessions = new Map<string, SessionRow>();
const tracks = new Map<string, TrackPoint[]>();
const events = new Map<string, GeoEvent>();
const tasks = new Map<string, Task>();
const missions = new Map<string, Mission>();
let messages: ChatMessage[] = [];

let client: MongoClient | null = null;
let mdb: Db | null = null;
const col = <T extends Document = Document>(name: string): Collection<T> => {
  if (!mdb) throw new Error("[db] MongoDB is not initialised: call initDb() first");
  return mdb.collection<T>(name);
};

/* ------------------------------- write queue ------------------------------- */

/** Retries per write (with backoff) before it is given up and logged. */
const RETRY_DELAYS_MS = [500, 2000, 5000];
/** Above this many queued writes, new GPS track points are dropped (the latest position is still saved). */
const MAX_PENDING = Number(process.env.GEOVOX_DB_MAX_PENDING || 10_000);

let queue: Promise<unknown> = Promise.resolve();
let pending = 0;
let dropped = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withRetry(what: string, op: () => Promise<unknown>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await op();
    } catch (e) {
      const msg = (e as Error).message;
      // A duplicate key or validation error will fail the same way again: don't retry it.
      const permanent = /E11000|duplicate key|validation/i.test(msg);
      if (permanent || attempt >= RETRY_DELAYS_MS.length) {
        console.error(`[db] MongoDB write failed (${what}) after ${attempt + 1} attempt(s), data kept in memory only:`, msg);
        return;
      }
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
}

/**
 * Persists in call order. Each write is retried with backoff; one that still fails is logged and the queue moves on.
 * `droppable` writes (GPS track points) are skipped while the queue is over MAX_PENDING, so an Atlas outage
 * cannot grow the queue without limit from phones that keep reporting.
 */
function persist(what: string, op: () => Promise<unknown>, opts: { droppable?: boolean } = {}) {
  if (opts.droppable && pending >= MAX_PENDING) {
    if (dropped++ % 1000 === 0) console.warn(`[db] MongoDB write queue full (${pending}); dropping track points (${dropped} so far)`);
    return;
  }
  pending++;
  queue = queue.then(() => withRetry(what, op)).finally(() => pending--);
}

/** Waits for queued writes (used on shutdown). */
export async function flush() {
  while (pending > 0) await queue;
}

/** Number of writes waiting for MongoDB (for health checks and tests). */
export const pendingWrites = () => pending;

/* ---------------------------------- setup ---------------------------------- */

const lc = (s: string | null | undefined) => (s ? s.toLowerCase() : null);
const personDoc = (r: PersonRow) => ({ ...r, _id: r.id, callsign_lc: lc(r.callsign), username_lc: lc(r.username) });
const withoutId = <T>(d: Document): T => {
  const { _id, ...rest } = d;
  void _id;
  return rest as T;
};

/** Connects to MONGODB_URI, creates indexes and loads the working set. */
export async function init(uri: string) {
  client = new MongoClient(uri, { appName: "geovox-hub", serverSelectionTimeoutMS: 10_000 });
  await client.connect();
  mdb = client.db(process.env.MONGODB_DB || undefined); // database from the URI path, else "test"
  if (mdb.databaseName === "test" && !process.env.MONGODB_DB) mdb = client.db("geovox");

  await Promise.all([
    col("personnel").createIndex({ callsign_lc: 1 }, { unique: true }),
    col("personnel").createIndex({ username_lc: 1 }, { unique: true, partialFilterExpression: { username_lc: { $type: "string" } } }),
    col("sessions").createIndex({ person_id: 1 }),
    col("sessions").createIndex({ expires: 1 }, { expireAfterSeconds: 0 }),
    col("positions").createIndex({ person_id: 1, at: -1 }),
    col("positions").createIndex({ at_date: 1 }, { expireAfterSeconds: POSITION_TTL_S }),
    col("positions").createIndex({ loc: "2dsphere" }),
    col("events").createIndex({ created_at: -1 }),
    col("tasks").createIndex({ assignee_id: 1, created_at: -1 }),
    col("missions").createIndex({ created_at: -1 }),
    col("messages").createIndex({ at: -1 }),
    col("messages").createIndex({ to: 1, at: -1 }),
  ]);

  // Start from an empty cache so a re-initialisation never duplicates data.
  for (const cache of [people, sessions, tracks, events, tasks, missions]) cache.clear();
  messages = [];

  const now = Date.now();
  const [p, s, t, e, k, m, msg] = await Promise.all([
    col("personnel").find().toArray(),
    col("sessions").find({ expires_at: { $gt: now } }).toArray(),
    col("positions").find({ at: { $gte: now - TRACK_MEMORY_MS } }).sort({ at: 1 }).toArray(),
    col("events").find().toArray(),
    col("tasks").find().toArray(),
    col("missions").find().toArray(),
    col("messages").find().sort({ at: -1 }).limit(MESSAGE_MEMORY).toArray(),
  ]);
  for (const d of p) {
    const { callsign_lc, username_lc, ...row } = withoutId<PersonRow & { callsign_lc: string; username_lc: string | null }>(d);
    void callsign_lc;
    void username_lc;
    people.set(row.id, row);
  }
  for (const d of s) sessions.set(String(d._id), withoutId<SessionRow & { expires: Date }>(d));
  for (const d of t) (tracks.get(d.person_id) ?? tracks.set(d.person_id, []).get(d.person_id)!).push([d.lng, d.lat, d.at]);
  for (const d of e) events.set(String(d._id), withoutId<GeoEvent>(d));
  for (const d of k) tasks.set(String(d._id), withoutId<Task>(d));
  for (const d of m) missions.set(String(d._id), withoutId<Mission>(d));
  messages = msg.map((d) => withoutId<ChatMessage>(d)).reverse();

  setInterval(pruneTracks, 10 * 60_000).unref();

  console.log(
    `[db] MongoDB "${mdb.databaseName}": ${people.size} personnel, ${events.size} events, ${tasks.size} tasks, ${missions.size} missions, ${messages.length} messages`,
  );
}

export async function close() {
  await flush();
  await client?.close();
}

/** Reads return copies, like rows decoded from SQLite: mutating one never changes the cache unsaved. */
const copy = <T>(v: T): T => (v === null ? v : structuredClone(v));

const uid = (prefix: string) => `${prefix}_${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;

/* -------------------------------- personnel -------------------------------- */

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

const savePerson = (r: PersonRow) =>
  persist(`personnel ${r.id}`, () => col("personnel").replaceOne({ _id: r.id as never }, personDoc(r), { upsert: true }));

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
  return `GV-${String(people.size + 1).padStart(4, "0")}`;
}

/** Same guarantees as the `UNIQUE COLLATE NOCASE` callsign/username columns in backend/database/schema.ts. */
function assertUnique(callsign: string, username: string | null) {
  if (callsignTaken(callsign)) throw new Error(`callsign ${callsign} is already registered`);
  if (username && usernameTaken(username)) throw new Error(`username ${username} is already taken`);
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
  assertUnique(p.callsign, p.username);
  const r: PersonRow = {
    id: nextId(),
    callsign: p.callsign,
    name: p.name,
    role: "operator",
    unit: p.unit ?? null,
    username: p.username,
    password_hash: hashSecret(p.password),
    pin_hash: null,
    is_admin: p.is_admin ? 1 : 0,
    active: 1,
    created_at: new Date().toISOString(),
    created_by: p.created_by ?? null,
    last_seen: null,
    position: null,
  };
  people.set(r.id, r);
  savePerson(r);
  return toPerson(r, false);
}

/** Registers a field responder; returns the one-time PIN (shown once, to the issuing operator). */
export function createFieldPerson(p: { name: string; callsign: string; unit?: string; created_by: string }): { person: Person; pin: string } {
  assertUnique(p.callsign, null);
  const pin = newPin();
  const r: PersonRow = {
    id: nextId(),
    callsign: p.callsign,
    name: p.name,
    role: "field",
    unit: p.unit ?? null,
    username: null,
    password_hash: null,
    pin_hash: hashSecret(pin),
    is_admin: 0,
    active: 1,
    created_at: new Date().toISOString(),
    created_by: p.created_by,
    last_seen: null,
    position: null,
  };
  people.set(r.id, r);
  savePerson(r);
  return { person: toPerson(r, false), pin };
}

export function resetPin(id: string): string | null {
  const r = people.get(id);
  if (!r || r.role !== "field") return null;
  const pin = newPin();
  r.pin_hash = hashSecret(pin);
  savePerson(r);
  revokeSessions(id);
  return pin;
}

export function setActive(id: string, active: boolean) {
  const r = people.get(id);
  if (!r) return;
  r.active = active ? 1 : 0;
  savePerson(r);
  if (!active) revokeSessions(id);
}

export const operatorCount = () => [...people.values()].filter((r) => r.role === "operator").length;
export const usernameTaken = (u: string) => [...people.values()].some((r) => lc(r.username) === lc(u));
export const callsignTaken = (callsign: string) => [...people.values()].some((r) => lc(r.callsign) === lc(callsign));

export function verifyOperator(username: string, password: string): PersonRow | null {
  const r = [...people.values()].find((p) => p.role === "operator" && lc(p.username) === lc(username));
  return r && r.active && verifySecret(password, r.password_hash) ? { ...r } : null;
}

/** Field login by personnel id (GV-0007) or callsign (BRAVO-4) + PIN. */
export function verifyField(idOrCallsign: string, pin: string): PersonRow | null {
  const key = idOrCallsign.trim();
  const r = [...people.values()].find((p) => p.role === "field" && (p.id === key.toUpperCase() || lc(p.callsign) === lc(key)));
  return r && r.active && verifySecret(pin, r.pin_hash) ? { ...r } : null;
}

/* -------------------------------- sessions -------------------------------- */

export type App = "operator" | "field";
const SESSION_TTL_MS = 7 * 24 * 3600_000;
const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex");

export function createSession(personId: string, app: App): string {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const s: SessionRow = { person_id: personId, app, created_at: now, expires_at: now + SESSION_TTL_MS };
  const id = tokenHash(token);
  sessions.set(id, s);
  persist(`session ${personId}`, () => col("sessions").insertOne({ _id: id as never, ...s, expires: new Date(s.expires_at) }));
  return token;
}

export function getSession(token: string): { person: PersonRow; app: App } | null {
  const s = sessions.get(tokenHash(token));
  if (!s || s.expires_at < Date.now()) return null;
  const person = people.get(s.person_id);
  if (!person || !person.active) return null;
  return { person: { ...person }, app: s.app };
}

export function deleteSession(token: string) {
  const id = tokenHash(token);
  sessions.delete(id);
  persist("session delete", () => col("sessions").deleteOne({ _id: id as never }));
}
export function revokeSessions(personId: string) {
  for (const [id, s] of sessions) if (s.person_id === personId) sessions.delete(id);
  persist(`sessions revoke ${personId}`, () => col("sessions").deleteMany({ person_id: personId }));
}

export function getPerson(id: string, online: (id: string) => boolean): Person | null {
  const r = people.get(id);
  return r ? toPerson(r, online(id)) : null;
}

export function listPersonnel(online: (id: string) => boolean): Person[] {
  return [...people.values()]
    .sort((a, b) => a.callsign.toLowerCase().localeCompare(b.callsign.toLowerCase()))
    .map((r) => toPerson(r, online(r.id)));
}

export function touch(id: string) {
  const r = people.get(id);
  if (!r) return;
  r.last_seen = new Date().toISOString();
  persist(`touch ${id}`, () => col("personnel").updateOne({ _id: id as never }, { $set: { last_seen: r.last_seen } }));
}

/** Saves the latest position; appends to the track if it moved ≥ 8 m or ≥ 10 s passed. */
export function savePosition(id: string, pos: Position): TrackPoint | null {
  const r = people.get(id);
  if (r) {
    r.position = JSON.stringify(pos);
    r.last_seen = pos.at;
    persist(`position ${id}`, () => col("personnel").updateOne({ _id: id as never }, { $set: { position: r.position, last_seen: r.last_seen } }));
  }
  const at = Date.parse(pos.at);
  const track = tracks.get(id) ?? tracks.set(id, []).get(id)!;
  const last = track[track.length - 1];
  const moved = last ? Math.hypot((pos.point[0] - last[0]) * 71_000, (pos.point[1] - last[1]) * 111_000) : Infinity;
  if (last && moved < 8 && at - last[2] < 10_000) return null;
  const point: TrackPoint = [pos.point[0], pos.point[1], at];
  track.push(point);
  while (track.length && track[0][2] < Date.now() - TRACK_MEMORY_MS) track.shift();
  persist(
    `track ${id}`,
    () =>
      col("positions").insertOne({
      person_id: id,
      lng: point[0],
      lat: point[1],
      accuracy: pos.accuracy_m ?? null,
      at,
      at_date: new Date(at),
      loc: { type: "Point", coordinates: [point[0], point[1]] },
    }),
    { droppable: true },
  );
  return point;
}

/** Drops in-memory track points older than TRACK_MEMORY_MS, including for people who stopped reporting. */
function pruneTracks() {
  const cutoff = Date.now() - TRACK_MEMORY_MS;
  for (const [id, track] of tracks) {
    const keep = track.filter((p) => p[2] >= cutoff);
    if (keep.length) tracks.set(id, keep);
    else tracks.delete(id);
  }
}

export function recentTracks(sinceMs: number): Record<string, TrackPoint[]> {
  pruneTracks();
  const out: Record<string, TrackPoint[]> = {};
  for (const [id, track] of tracks) {
    const pts = track.filter((p) => p[2] >= sinceMs);
    if (pts.length) out[id] = pts;
  }
  return out;
}

/* ---------------------------------- events --------------------------------- */

export function saveEvent(e: GeoEvent) {
  const doc = structuredClone(e);
  events.set(e.id, structuredClone(e));
  persist(`event ${e.id}`, () => col("events").replaceOne({ _id: e.id as never }, doc, { upsert: true }));
}
export const getEvent = (id: string) => copy(events.get(id) ?? null);
export const listEvents = (limit = 500) =>
  [...events.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit).map(copy);

/* ---------------------------------- tasks ---------------------------------- */

export function newTaskId() {
  return uid("tsk");
}
export function saveTask(t: Task) {
  const doc = structuredClone(t);
  tasks.set(t.id, structuredClone(t));
  persist(`task ${t.id}`, () => col("tasks").replaceOne({ _id: t.id as never }, doc, { upsert: true }));
}
export const getTask = (id: string) => copy(tasks.get(id) ?? null);
export const listTasks = (limit = 300) => [...tasks.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit).map(copy);
export const activeTasksFor = (personId: string) =>
  listTasks().filter((t) => t.assignee_id === personId && ["assigned", "accepted", "en_route"].includes(t.status));

/* --------------------------------- messages -------------------------------- */

export function saveMessage(m: Omit<ChatMessage, "id" | "at">): ChatMessage {
  const msg: ChatMessage = { ...m, id: uid("msg"), at: new Date().toISOString() };
  messages.push(structuredClone(msg));
  if (messages.length > MESSAGE_MEMORY) messages = messages.slice(-MESSAGE_MEMORY);
  const doc = structuredClone(msg);
  persist(`message ${msg.id}`, () => col("messages").insertOne({ _id: msg.id as never, ...doc }));
  return msg;
}

/** Broadcasts + direct messages visible to `personId`. */
export function messagesFor(personId: string, limit = 200): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (let i = messages.length - 1; i >= 0 && out.length < limit; i--) {
    const m = messages[i];
    if (m.to === "all" || m.to === personId || m.from_id === personId) out.push(m);
  }
  return out.reverse().map(copy);
}

/* --------------------------------- missions -------------------------------- */

export const newMissionId = () => uid("msn");
export function saveMission(m: Mission) {
  const doc = structuredClone(m);
  missions.set(m.id, structuredClone(m));
  persist(`mission ${m.id}`, () => col("missions").replaceOne({ _id: m.id as never }, doc, { upsert: true }));
}
export const listMissions = () => [...missions.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(copy);

/** Most recent messages (newest last), for per-viewer filtering. */
export function recentMessages(limit = 600): ChatMessage[] {
  return messages.slice(-limit).map(copy);
}
