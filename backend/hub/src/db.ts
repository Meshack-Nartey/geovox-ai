/**
 * GeoVox Hub persistence — picks the storage backend once, at startup:
 *   - MONGODB_URI set   → MongoDB (`./db.mongo.ts`), e.g. Atlas for the cloud deployment
 *   - otherwise         → SQLite (`./db.sqlite.ts`), for local development and offline command posts
 *
 * Both backends export the same synchronous API, so callers (`hub.ts`, `rest.ts`,
 * `missions.ts`) keep using `import * as db from "./db"` unchanged.
 * `initDb()` must finish before those modules are imported (see `index.ts`).
 */
export type { App } from "./db.sqlite";
export { DATA_DIR } from "./data-dir";

type Store = Omit<typeof import("./db.sqlite"), "db">;

let impl: Store | null = null;
let backend: "mongodb" | "sqlite" | null = null;
let shutdown: (() => Promise<void>) | null = null;

export async function initDb(): Promise<"mongodb" | "sqlite"> {
  if (backend) return backend;
  const uri = process.env.MONGODB_URI?.trim();
  if (uri) {
    const mongo = await import("./db.mongo");
    await mongo.init(uri);
    impl = mongo satisfies Store;
    shutdown = mongo.close;
    backend = "mongodb";
  } else {
    impl = await import("./db.sqlite");
    backend = "sqlite";
    console.log("[db] SQLite (set MONGODB_URI to use MongoDB)");
  }
  return backend;
}

/** Flushes pending writes and closes the connection (MongoDB only). */
export async function closeDb() {
  await shutdown?.();
}

const store = (): Store => {
  if (!impl) throw new Error("[db] call initDb() before using the database");
  return impl;
};

/** Forwards a call to the active backend, keeping the backend's exact signature. */
const fwd =
  <K extends keyof Store>(name: K) =>
  ((...args: unknown[]) => (store()[name] as (...a: unknown[]) => unknown)(...args)) as Store[K];

export const newPin = fwd("newPin");
export const createOperator = fwd("createOperator");
export const createFieldPerson = fwd("createFieldPerson");
export const resetPin = fwd("resetPin");
export const setActive = fwd("setActive");
export const operatorCount = fwd("operatorCount");
export const usernameTaken = fwd("usernameTaken");
export const callsignTaken = fwd("callsignTaken");
export const verifyOperator = fwd("verifyOperator");
export const verifyField = fwd("verifyField");
export const createSession = fwd("createSession");
export const getSession = fwd("getSession");
export const deleteSession = fwd("deleteSession");
export const revokeSessions = fwd("revokeSessions");
export const getPerson = fwd("getPerson");
export const listPersonnel = fwd("listPersonnel");
export const touch = fwd("touch");
export const savePosition = fwd("savePosition");
export const recentTracks = fwd("recentTracks");
export const saveEvent = fwd("saveEvent");
export const getEvent = fwd("getEvent");
export const listEvents = fwd("listEvents");
export const newTaskId = fwd("newTaskId");
export const saveTask = fwd("saveTask");
export const getTask = fwd("getTask");
export const listTasks = fwd("listTasks");
export const activeTasksFor = fwd("activeTasksFor");
export const saveMessage = fwd("saveMessage");
export const messagesFor = fwd("messagesFor");
export const newMissionId = fwd("newMissionId");
export const saveMission = fwd("saveMission");
export const listMissions = fwd("listMissions");
export const recentMessages = fwd("recentMessages");
