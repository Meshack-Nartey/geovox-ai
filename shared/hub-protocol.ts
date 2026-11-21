/**
 * GeoVox Hub protocol — shared by the hub server (server/) and every node (browser client).
 *
 *   node ──WS──▶ hub : hello, position, voice, chat, task.*, event.*
 *   hub ──WS──▶ node : welcome, person, event, task, chat, progress, voice.result
 *
 * Node-to-node traffic (chat, task assignment, position updates) is relayed and persisted by the hub.
 */
import type { GeoEvent, LngLat, PipelineProgress } from "./types";

export type Role = "operator" | "field";

export interface Position {
  point: LngLat;
  accuracy_m?: number;
  heading?: number | null;
  speed_mps?: number | null;
  at: string; // ISO
  source: "gps" | "manual";
}

export interface Person {
  id: string; // e.g. "GV-0007"
  callsign: string; // e.g. "BRAVO-4"
  name: string;
  role: Role;
  unit?: string;
  /** operators only */
  username?: string;
  is_admin?: boolean;
  /** deactivated personnel can't sign in */
  active: boolean;
  online: boolean;
  last_seen: string | null;
  position?: Position | null;
  created_at: string;
}

export type TaskStatus = "assigned" | "accepted" | "en_route" | "arrived" | "declined" | "cancelled";

export interface Route {
  geometry: GeoJSON.LineString;
  distance_m: number;
  duration_s: number;
  profile: "driving" | "foot";
  origin: LngLat;
  computed_at: string;
}

export interface Task {
  id: string;
  created_at: string;
  updated_at: string;
  assignee_id: string;
  issued_by_id: string;
  status: TaskStatus;
  /** what was said / typed */
  instruction: string;
  destination: { point: LngLat; label: string; osm?: { type: string; id: number; name: string } };
  route?: Route | null;
  /** why there is no route yet (e.g. assignee has no position) */
  route_note?: string;
  event_id?: string | null;
  /** mission of the assignee when the task was issued */
  mission_id?: string | null;
}

/* -------------------------------- missions -------------------------------- */

export type MissionStatus = "planned" | "active" | "completed" | "aborted";

/** Area of operations: an OpenStreetMap boundary (e.g. "Ukraine") or a polygon drawn by the operator. */
export interface MissionArea {
  label: string;
  source: "osm" | "drawn";
  osm?: { type: string; id: number; kind?: string };
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon;
  bbox: [number, number, number, number];
}

export interface MissionLogEntry {
  at: string;
  actor: string; // callsign or "hub"
  kind: "created" | "status" | "member_added" | "member_removed" | "leader" | "area" | "edited" | "geofence_exit" | "geofence_enter" | "task" | "incident";
  text: string;
}

export interface Mission {
  id: string;
  name: string;
  objective?: string;
  status: MissionStatus;
  area: MissionArea | null;
  member_ids: string[];
  leader_id: string | null;
  /** members currently outside the area of operations (geofence) */
  outside_ids: string[];
  created_by: string;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  ended_at: string | null;
  log: MissionLogEntry[];
}

/** What the console sends to create (no id) or update a mission. */
export interface MissionDraft {
  id?: string;
  name: string;
  objective?: string;
  area: MissionArea | null;
  member_ids: string[];
  leader_id: string | null;
}

/** Chat channel id for a mission's team: members + operators. */
export const missionChannel = (missionId: string) => `mission:${missionId}`;

export interface ChatMessage {
  id: string;
  at: string;
  from_id: string;
  /** "all" (broadcast) or a person id (direct) */
  to: string;
  text: string;
  kind: "text" | "voice" | "system";
  task_id?: string | null;
}

export type TrackPoint = [number, number, number]; // lng, lat, epoch ms

/* ------------------------------- node → hub ------------------------------- */

export type View = { bbox: [number, number, number, number]; center: LngLat };

export type NodeMsg =
  /** first message on every connection: the session token from /auth/{operator|field}/login */
  | { t: "hello"; token: string }
  | { t: "position"; point: LngLat; accuracy_m?: number; heading?: number | null; speed_mps?: number | null; source: Position["source"] }
  | { t: "voice"; ref: string; transcript: string; language: string; view: View; duration_s?: number }
  | { t: "event.verify"; id: string; note?: string }
  | { t: "event.reject"; id: string; note?: string }
  | { t: "event.correct"; id: string; point: LngLat }
  | { t: "task.create"; assignee_id: string; destination: Task["destination"]; instruction?: string; event_id?: string }
  | { t: "task.update"; id: string; status: TaskStatus }
  /** "all", a person id, or a mission channel ("mission:<id>") */
  | { t: "chat"; to: string; text: string }
  /** operators: create (no id) or update a mission, incl. members, leader and area */
  | { t: "mission.save"; ref?: string; mission: MissionDraft }
  | { t: "mission.status"; id: string; status: MissionStatus }
  | { t: "ping" };

/* ------------------------------- hub → node ------------------------------- */

export type HubMsg =
  | {
      t: "welcome";
      self: Person;
      personnel: Person[];
      events: GeoEvent[];
      tasks: Task[];
      messages: ChatMessage[];
      tracks: Record<string, TrackPoint[]>;
      /** operators: all missions; field users: only their own */
      missions: Mission[];
    }
  | { t: "error"; message: string; ref?: string; fatal?: boolean }
  | { t: "person"; person: Person }
  | { t: "track"; id: string; point: TrackPoint }
  | { t: "event"; event: GeoEvent }
  | { t: "task"; task: Task }
  | { t: "chat"; message: ChatMessage }
  | { t: "progress"; ref: string; from_id: string; progress: PipelineProgress }
  | { t: "voice.result"; ref: string; kind: "event" | "task"; event_id?: string; task_id?: string }
  | { t: "mission"; mission: Mission }
  | { t: "mission.saved"; ref?: string; id: string }
  | { t: "pong" };

/* ------------------------------- REST shapes ------------------------------ */

/**
 * Authentication — each app has its own login:
 *   Operator console: POST /hub/api/auth/operator/login {username, password}
 *   Field app:        POST /hub/api/auth/field/login    {login: personnel id or callsign, pin}
 * Both return a session token, sent as `Authorization: Bearer <token>` (REST) or in `hello` (WS).
 * Field responders are registered by operators (POST /hub/api/personnel) and receive a one-time PIN.
 */
export interface OperatorLoginRequest {
  username: string;
  password: string;
}
export interface FieldLoginRequest {
  login: string; // GV-0007 or BRAVO-4
  pin: string;
}
export interface LoginResponse {
  token: string;
  person: Person;
  app: "operator" | "field";
}
export interface CreateFieldRequest {
  name: string;
  callsign: string;
  unit?: string;
}
export interface CreateFieldResponse {
  person: Person;
  /** one-time PIN — show it to the operator once; it is stored hashed */
  pin: string;
}
export interface CreateOperatorRequest {
  username: string;
  password: string;
  name: string;
  callsign: string;
  unit?: string;
  is_admin?: boolean;
}

export const HUB_WS_PATH = "/hub/ws";
export const HUB_API = "/hub/api";
