/**
 * Missions: teams of personnel with an area of operations (AO).
 *  - one active mission per soldier (planned or active) — assigning moves them
 *  - a team leader may task their own team members
 *  - geofence: members leaving / re-entering the AO are detected on every position update
 *  - compartmentalisation: field devices only see their own mission (see `visibility` below)
 */
import type { ChatMessage, Mission, MissionArea, MissionDraft, MissionLogEntry, MissionStatus, Person, Task } from "@geovox/shared/hub-protocol";
import type { GeoEvent, LngLat } from "@geovox/shared/types";
import * as db from "./db";

const missions = new Map<string, Mission>(db.listMissions().map((m) => [m.id, m]));
const OPEN: MissionStatus[] = ["planned", "active"];

export const allMissions = () => [...missions.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
export const getMission = (id: string) => missions.get(id) ?? null;

/** The planned/active mission a person belongs to (at most one). */
export function missionOf(personId: string): Mission | null {
  for (const m of missions.values()) if (OPEN.includes(m.status) && m.member_ids.includes(personId)) return m;
  return null;
}

function persist(m: Mission) {
  m.updated_at = new Date().toISOString();
  missions.set(m.id, m);
  db.saveMission(m);
}

function log(m: Mission, actor: string, kind: MissionLogEntry["kind"], text: string) {
  m.log.push({ at: new Date().toISOString(), actor, kind, text });
  if (m.log.length > 500) m.log.splice(0, m.log.length - 500);
}

/* --------------------------------- geometry -------------------------------- */

function inRing(p: LngLat, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inPolygon(p: LngLat, rings: number[][][]): boolean {
  if (!rings.length || !inRing(p, rings[0])) return false;
  return !rings.slice(1).some((hole) => inRing(p, hole)); // holes
}
export function inArea(p: LngLat, area: MissionArea | null): boolean {
  if (!area) return true; // no AO set → nothing to fence
  const [w, s, e, n] = area.bbox;
  if (p[0] < w || p[0] > e || p[1] < s || p[1] > n) return false;
  const g = area.geometry;
  return g.type === "Polygon" ? inPolygon(p, g.coordinates) : g.coordinates.some((poly) => inPolygon(p, poly));
}

export function validArea(a: MissionArea | null | undefined): MissionArea | null {
  if (!a) return null;
  const g = a.geometry;
  if (!g || (g.type !== "Polygon" && g.type !== "MultiPolygon")) throw new Error("Area must be a polygon");
  const pts = (g.type === "Polygon" ? g.coordinates.flat() : g.coordinates.flat(2)) as number[][];
  if (pts.length < 4 || pts.length > 60_000) throw new Error("Area polygon is empty or too detailed");
  if (!pts.every((q) => Number.isFinite(q[0]) && Number.isFinite(q[1]) && Math.abs(q[0]) <= 180 && Math.abs(q[1]) <= 90)) throw new Error("Invalid coordinates");
  const xs = pts.map((q) => q[0]);
  const ys = pts.map((q) => q[1]);
  return {
    label: String(a.label || "Area of operations").slice(0, 120),
    source: a.source === "osm" ? "osm" : "drawn",
    osm: a.osm,
    geometry: g,
    bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
  };
}

/* ------------------------------ create / update ----------------------------- */

export interface SaveResult {
  mission: Mission;
  /** other missions that lost members because of this save */
  touched: Mission[];
}

export function saveDraft(d: MissionDraft, by: Person, personById: (id: string) => Person | null): SaveResult {
  const name = String(d.name ?? "").trim().slice(0, 80);
  if (!name) throw new Error("Mission name is required");
  const area = validArea(d.area);
  const members = [...new Set((d.member_ids ?? []).filter((id) => personById(id)?.role === "field"))];
  const leader = d.leader_id && members.includes(d.leader_id) ? d.leader_id : null;
  const now = new Date().toISOString();
  const callsign = (id: string) => personById(id)?.callsign ?? id;

  let m: Mission;
  const existing = d.id ? missions.get(d.id) : undefined;
  if (d.id && !existing) throw new Error("Unknown mission");
  if (existing) {
    if (!OPEN.includes(existing.status)) throw new Error(`Mission is ${existing.status} — it can't be edited`);
    m = structuredClone(existing);
    if (m.name !== name || (m.objective ?? "") !== (d.objective ?? "")) log(m, by.callsign, "edited", "Name / objective updated");
    if (JSON.stringify(m.area?.geometry) !== JSON.stringify(area?.geometry)) log(m, by.callsign, "area", `Area of operations: ${area?.label ?? "none"}`);
    for (const id of members.filter((x) => !m.member_ids.includes(x))) log(m, by.callsign, "member_added", `${callsign(id)} joined the team`);
    for (const id of m.member_ids.filter((x) => !members.includes(x))) log(m, by.callsign, "member_removed", `${callsign(id)} left the team`);
    if (m.leader_id !== leader) log(m, by.callsign, "leader", leader ? `${callsign(leader)} is team leader` : "No team leader");
    m.name = name;
    m.objective = d.objective?.trim().slice(0, 600) || undefined;
    m.area = area;
    m.member_ids = members;
    m.leader_id = leader;
  } else {
    m = {
      id: db.newMissionId(),
      name,
      objective: d.objective?.trim().slice(0, 600) || undefined,
      status: "planned",
      area,
      member_ids: members,
      leader_id: leader,
      outside_ids: [],
      created_by: by.id,
      created_at: now,
      updated_at: now,
      started_at: null,
      ended_at: null,
      log: [],
    };
    log(m, by.callsign, "created", `Mission created${area ? ` · area: ${area.label}` : ""}`);
    for (const id of members) log(m, by.callsign, "member_added", `${callsign(id)} joined the team`);
    if (leader) log(m, by.callsign, "leader", `${callsign(leader)} is team leader`);
  }

  // One active mission per soldier: moving someone here removes them from their other mission.
  const touched: Mission[] = [];
  for (const other of missions.values()) {
    if (other.id === m.id || !OPEN.includes(other.status)) continue;
    const moved = other.member_ids.filter((id) => members.includes(id));
    if (!moved.length) continue;
    const o = structuredClone(other);
    o.member_ids = o.member_ids.filter((id) => !moved.includes(id));
    o.outside_ids = o.outside_ids.filter((id) => !moved.includes(id));
    if (o.leader_id && moved.includes(o.leader_id)) o.leader_id = null;
    for (const id of moved) log(o, by.callsign, "member_removed", `${callsign(id)} reassigned to ${name}`);
    persist(o);
    touched.push(o);
  }

  m.outside_ids = m.outside_ids.filter((id) => members.includes(id));
  persist(m);
  return { mission: m, touched };
}

const TRANSITIONS: Record<MissionStatus, MissionStatus[]> = {
  planned: ["active", "aborted"],
  active: ["completed", "aborted"],
  completed: [],
  aborted: [],
};

export function setStatus(id: string, status: MissionStatus, by: Person): Mission {
  const m0 = missions.get(id);
  if (!m0) throw new Error("Unknown mission");
  if (!TRANSITIONS[m0.status].includes(status)) throw new Error(`Can't go from ${m0.status} to ${status}`);
  const m = structuredClone(m0);
  m.status = status;
  const now = new Date().toISOString();
  if (status === "active") m.started_at = now;
  if (status === "completed" || status === "aborted") {
    m.ended_at = now;
    m.outside_ids = [];
  }
  log(m, by.callsign, "status", `Mission ${status}`);
  persist(m);
  return m;
}

export function note(missionId: string, actor: string, kind: MissionLogEntry["kind"], text: string): Mission | null {
  const m0 = missions.get(missionId);
  if (!m0) return null;
  const m = structuredClone(m0);
  log(m, actor, kind, text);
  persist(m);
  return m;
}

/* ---------------------------------- geofence -------------------------------- */

/** Returns the transition (if any) after a member's position update. Only active missions are fenced. */
export function geofence(p: Person): { mission: Mission; exited: boolean } | null {
  const m0 = missionOf(p.id);
  if (!m0 || m0.status !== "active" || !m0.area || !p.position) return null;
  const inside = inArea(p.position.point, m0.area);
  const wasOutside = m0.outside_ids.includes(p.id);
  if (inside === !wasOutside) return null;
  const m = structuredClone(m0);
  m.outside_ids = inside ? m.outside_ids.filter((id) => id !== p.id) : [...m.outside_ids, p.id];
  log(m, "hub", inside ? "geofence_enter" : "geofence_exit", `${p.callsign} ${inside ? "re-entered" : "is outside"} the area of operations (${m.area!.label})`);
  persist(m);
  return { mission: m, exited: !inside };
}

/** Active mission whose AO contains a point (for incidents reported by operators / unassigned units). */
export function missionAt(point: LngLat): Mission | null {
  for (const m of missions.values()) if (m.status === "active" && m.area && inArea(point, m.area)) return m;
  return null;
}

/* -------------------------------- visibility -------------------------------- */

export interface Viewer {
  id: string;
  operator: boolean;
  missionId: string | null;
}

export function viewerFor(personId: string, app: db.App | null, role: Person["role"] | undefined): Viewer {
  return { id: personId, operator: app === "operator" && role === "operator", missionId: missionOf(personId)?.id ?? null };
}

/** Field users see their own mission (or, if unassigned, the unassigned pool) plus operators. */
export function canSeePerson(v: Viewer, p: Person): boolean {
  if (v.operator || p.id === v.id || p.role === "operator") return true;
  return (missionOf(p.id)?.id ?? null) === v.missionId;
}
export function canSeeEvent(v: Viewer, e: GeoEvent): boolean {
  if (v.operator) return true;
  return (e.mission_id ?? null) === v.missionId;
}
export function canSeeTask(v: Viewer, t: Task, person: (id: string) => Person | null): boolean {
  if (v.operator || t.assignee_id === v.id || t.issued_by_id === v.id) return true;
  const a = person(t.assignee_id);
  return !!a && a.role !== "operator" && canSeePerson(v, a);
}
export function canSeeMission(v: Viewer, m: Mission): boolean {
  return v.operator || m.id === v.missionId;
}
export function canSeeMessage(v: Viewer, msg: ChatMessage, person: (id: string) => Person | null): boolean {
  if (msg.from_id === v.id || msg.to === v.id) return true;
  if (msg.to.startsWith("mission:")) return v.operator || msg.to === `mission:${v.missionId}`;
  if (msg.to === "all") {
    if (v.operator) return true;
    const sender = msg.from_id === "hub" ? null : person(msg.from_id);
    if (!sender || sender.role === "operator") return true; // operations-room broadcasts reach everyone
    return v.missionId === null && missionOf(sender.id) === null; // unassigned ↔ unassigned only
  }
  return false; // others' direct messages
}
