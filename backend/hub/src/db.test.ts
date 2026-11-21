/**
 * Persistence parity tests: the same scenario runs against the SQLite backend (real file)
 * and the MongoDB backend (against an in-memory stand-in for the `mongodb` driver),
 * including a restart to check that MongoDB data is reloaded.
 *
 *   npm run test:db
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, mock } from "node:test";

/* ------------------------- in-memory `mongodb` stand-in ------------------------- */

type Doc = Record<string, unknown>;
const server = new Map<string, Map<string, Doc>>(); // collection name → _id → document
let autoId = 0;
/** Number of upcoming writes that fail with a network error (simulates an Atlas blip). */
let failWrites = 0;
const maybeFail = () => {
  if (failWrites > 0) {
    failWrites--;
    throw new Error("connection reset");
  }
};

const matches = (d: Doc, filter: Doc) =>
  Object.entries(filter).every(([k, v]) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const ops = v as Record<string, number>;
      if ("$gt" in ops) return (d[k] as number) > ops.$gt;
      if ("$gte" in ops) return (d[k] as number) >= ops.$gte;
    }
    return d[k] === v;
  });

function collection(name: string) {
  const docs = server.get(name) ?? server.set(name, new Map()).get(name)!;
  const clone = (d: Doc) => structuredClone(d);
  return {
    createIndex: async () => "ok",
    find(filter: Doc = {}) {
      let rows = [...docs.values()].filter((d) => matches(d, filter)).map(clone);
      const cursor = {
        sort(spec: Record<string, 1 | -1>) {
          const [[k, dir]] = Object.entries(spec);
          rows.sort((a, b) => ((a[k] as number) > (b[k] as number) ? dir : -dir));
          return cursor;
        },
        limit(n: number) {
          rows = rows.slice(0, n);
          return cursor;
        },
        toArray: async () => rows,
      };
      return cursor;
    },
    async insertOne(d: Doc) {
      maybeFail();
      const id = String(d._id ?? `oid${++autoId}`);
      if (docs.has(id)) throw new Error("E11000 duplicate key");
      docs.set(id, clone({ ...d, _id: id }));
    },
    async replaceOne(f: { _id: string }, d: Doc) {
      maybeFail();
      docs.set(f._id, clone({ ...d, _id: f._id }));
    },
    async updateOne(f: { _id: string }, u: { $set: Doc }) {
      const d = docs.get(f._id);
      if (d) Object.assign(d, clone(u.$set));
    },
    async deleteOne(f: { _id: string }) {
      docs.delete(f._id);
    },
    async deleteMany(f: Doc) {
      for (const [id, d] of docs) if (matches(d, f)) docs.delete(id);
    },
  };
}

class FakeMongoClient {
  async connect() {}
  async close() {}
  db(name = "test") {
    return { databaseName: name, collection };
  }
}

mock.module("mongodb", { namedExports: { MongoClient: FakeMongoClient } });

/* ---------------------------------- scenario ---------------------------------- */

type Store = Omit<typeof import("./db.sqlite"), "db">;
const online = () => false;

function scenario(db: Store) {
  const admin = db.createOperator({ username: "Admin", password: "s3cret-pass", name: "Duty officer", callsign: "OPS-1", is_admin: true });
  assert.equal(admin.id, "GV-0001");
  assert.equal(db.operatorCount(), 1);
  assert.ok(db.usernameTaken("admin"), "usernames are case-insensitive");
  assert.ok(db.verifyOperator("ADMIN", "s3cret-pass"));
  assert.equal(db.verifyOperator("admin", "wrong"), null);

  const { person: bravo, pin } = db.createFieldPerson({ name: "Ama", callsign: "BRAVO-4", created_by: admin.id });
  assert.equal(bravo.id, "GV-0002");
  assert.match(pin, /^\d{6}$/);
  assert.ok(db.callsignTaken("bravo-4"), "callsigns are case-insensitive");
  assert.throws(() => db.createFieldPerson({ name: "Dup", callsign: "bravo-4", created_by: admin.id }));
  assert.ok(db.verifyField("gv-0002", pin), "login by personnel id");
  assert.ok(db.verifyField("Bravo-4", pin), "login by callsign");
  assert.equal(db.verifyField("BRAVO-4", "000000" === pin ? "111111" : "000000"), null);

  const token = db.createSession(bravo.id, "field");
  assert.equal(db.getSession(token)?.person.id, bravo.id);
  db.setActive(bravo.id, false);
  assert.equal(db.getSession(token), null, "deactivating revokes sessions");
  db.setActive(bravo.id, true);
  const pin2 = db.resetPin(bravo.id)!;
  assert.ok(db.verifyField("BRAVO-4", pin2));
  assert.equal(db.verifyField("BRAVO-4", pin), null, "old PIN no longer works");
  const live = db.createSession(bravo.id, "field");

  const at = Date.now();
  const p = (dx: number, dt: number) => ({ point: [2.35 + dx, 48.85] as [number, number], accuracy_m: 5, at: new Date(at + dt).toISOString(), source: "gps" as const });
  assert.ok(db.savePosition(bravo.id, p(0, 0)));
  assert.equal(db.savePosition(bravo.id, p(0.00001, 1000)), null, "tiny move within 10 s is not added to the track");
  assert.ok(db.savePosition(bravo.id, p(0.001, 2000)));
  assert.equal(db.recentTracks(at - 1000)[bravo.id].length, 2);
  assert.ok(db.getPerson(bravo.id, online)?.position);

  const event = { id: "evt_1", created_at: new Date(at).toISOString(), title: "Road flooded" } as unknown as Parameters<Store["saveEvent"]>[0];
  db.saveEvent(event);
  const read = db.getEvent("evt_1") as unknown as { title: string };
  read.title = "changed without saving";
  assert.equal((db.getEvent("evt_1") as unknown as { title: string }).title, "Road flooded", "reads are copies");
  assert.equal(db.listEvents().length, 1);

  const task = { id: db.newTaskId(), assignee_id: bravo.id, status: "assigned", created_at: new Date(at).toISOString() } as unknown as Parameters<Store["saveTask"]>[0];
  db.saveTask(task);
  assert.equal(db.activeTasksFor(bravo.id).length, 1);
  db.saveTask({ ...task, status: "arrived" } as typeof task);
  assert.equal(db.activeTasksFor(bravo.id).length, 0);
  assert.equal(db.getTask(task.id)?.status, "arrived");

  db.saveMessage({ from_id: admin.id, to: "all", text: "radio check" } as unknown as Parameters<Store["saveMessage"]>[0]);
  db.saveMessage({ from_id: admin.id, to: bravo.id, text: "go to the bridge" } as unknown as Parameters<Store["saveMessage"]>[0]);
  db.saveMessage({ from_id: admin.id, to: "GV-0099", text: "not for bravo" } as unknown as Parameters<Store["saveMessage"]>[0]);
  assert.equal(db.messagesFor(bravo.id).length, 2);
  assert.equal(db.recentMessages().length, 3);

  const mission = { id: db.newMissionId(), name: "Seine", created_at: new Date(at).toISOString(), member_ids: [bravo.id], status: "active" } as unknown as Parameters<Store["saveMission"]>[0];
  db.saveMission(mission);
  assert.equal(db.listMissions().length, 1);
  assert.deepEqual(db.listPersonnel(online).map((x) => x.callsign), ["BRAVO-4", "OPS-1"]);
  return { bravo, pin2, live };
}

/* ----------------------------------- tests ----------------------------------- */

describe("SQLite backend", () => {
  it("passes the persistence scenario", async () => {
    process.env.GEOVOX_DB = path.join(mkdtempSync(path.join(tmpdir(), "geovox-")), "test.db");
    const sqlite = await import("./db.sqlite");
    scenario(sqlite);
  });
});

describe("MongoDB backend", () => {
  it("passes the persistence scenario and reloads everything after a restart", async () => {
    const first = await import("./db.mongo");
    await first.init("mongodb://fake/geovox");
    const { bravo, pin2, live } = scenario(first);
    await first.close();

    assert.equal(server.get("personnel")?.size, 2, "personnel persisted");
    assert.equal(server.get("positions")?.size, 2, "track points persisted");
    const stored = server.get("positions")!.values().next().value as { loc: { type: string }; at_date: Date };
    assert.equal(stored.loc.type, "Point", "GeoJSON point for the 2dsphere index");
    assert.ok(stored.at_date instanceof Date, "Date field for the TTL index");

    // Restart: init() empties the in-memory cache, then rebuilds it from the database only.
    const again = first;
    await again.init("mongodb://fake/geovox");
    assert.equal(again.operatorCount(), 1);
    assert.ok(again.verifyField("BRAVO-4", pin2), "PIN survives restart");
    assert.equal(again.getSession(live)?.person.id, bravo.id, "session survives restart");
    assert.equal(again.getEvent("evt_1")?.id, "evt_1");
    assert.equal(again.listTasks().length, 1);
    assert.equal(again.messagesFor(bravo.id).length, 2);
    assert.equal(again.listMissions().length, 1);
    assert.equal(again.recentTracks(0)[bravo.id].length, 2);
    assert.equal(again.createFieldPerson({ name: "New", callsign: "ALPHA-2", created_by: "GV-0001" }).person.id, "GV-0003");
    await again.flush();

    // A write that fails twice (network blip) is retried and still reaches the database.
    failWrites = 2;
    again.createFieldPerson({ name: "Retry", callsign: "CHARLIE-1", created_by: "GV-0001" });
    await again.flush();
    assert.ok([...server.get("personnel")!.values()].some((d) => d.callsign === "CHARLIE-1"), "retried write persisted");
    assert.equal(again.pendingWrites(), 0);
    await again.close();
  });
});
