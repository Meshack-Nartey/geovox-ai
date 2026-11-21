/**
 * GeoVox Hub — the central node of the operation network.
 *
 *  • Registry: every person gets an id (GV-0001…) + token; nodes authenticate with `hello`.
 *  • Tracking: nodes stream GPS positions; the hub stores tracks and fans updates out to all nodes.
 *  • Voice: transcripts are processed here. Commands ("BRAVO-4, go to Gare de Lyon") become tasks
 *    with a street route from the assignee's live position (OSRM); other speech becomes events.
 *  • Relay: node-to-node chat (direct or broadcast), task assignment/updates and event review.
 */
import type { IncomingMessage } from "node:http";
import WebSocket from "ws";
import { missionChannel, type ChatMessage, type HubMsg, type Mission, type NodeMsg, type Person, type Position, type Task, type TaskStatus } from "@geovox/shared/hub-protocol";
import type { GeoEvent, LngLat, PipelineProgress } from "@geovox/shared/types";
import { aiIncident, aiRepair, aiToExtraction, whisperTranscribe } from "@/server/ai";
import { mistralEnabled, voxtralTranscribe } from "@/server/mistral";
import { analyzeReport, geocodeDestination } from "@/server/pipeline";
import { nominatimReverse, osrmRoute } from "@/server/osm";
import { placeVocab, prefetchPlaceVocab, whisperPrompt } from "@/server/vocab";
import { parseCommand } from "./commands";
import * as db from "./db";
import * as missions from "./missions";

type Conn = { ws: WebSocket; personId: string | null; app: db.App | null; alive: boolean };

const conns = new Set<Conn>();
const isOnline = (id: string) => [...conns].some((c) => c.personId === id && c.ws.readyState === WebSocket.OPEN);

const POSITION_FRESH_MS = 15 * 60_000;
const ARRIVAL_M = 40;
const REROUTE_AFTER_MS = 30_000;
const REROUTE_MOVED_M = 60;

/* ---------------------------------- utils ---------------------------------- */

function send(c: Conn, m: HubMsg) {
  if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(m));
}
const person = (id: string) => db.getPerson(id, isOnline);
const personnel = () => db.listPersonnel(isOnline);

/* ---- compartmentalisation: field devices only receive their own mission's traffic ---- */

function viewerOf(personId: string, app: db.App | null): missions.Viewer {
  return missions.viewerFor(personId, app, person(personId)?.role);
}
function visibleTo(v: missions.Viewer, m: HubMsg): boolean {
  if (v.operator) return true;
  switch (m.t) {
    case "person":
      return missions.canSeePerson(v, m.person);
    case "track": {
      const p = person(m.id);
      return !!p && missions.canSeePerson(v, p);
    }
    case "event":
      return missions.canSeeEvent(v, m.event);
    case "task":
      return missions.canSeeTask(v, m.task, person);
    case "chat":
      return missions.canSeeMessage(v, m.message, person);
    case "mission":
      return missions.canSeeMission(v, m.mission);
    case "progress": {
      const p = person(m.from_id);
      return !!p && missions.canSeePerson(v, p);
    }
    default:
      return true;
  }
}
function broadcast(m: HubMsg) {
  const s = JSON.stringify(m);
  for (const c of conns) {
    if (!c.personId || c.ws.readyState !== WebSocket.OPEN) continue;
    if (visibleTo(viewerOf(c.personId, c.app), m)) c.ws.send(s);
  }
}
function sendTo(personId: string, m: HubMsg) {
  for (const c of conns) if (c.personId === personId) send(c, m);
}

/** Everything one device is allowed to see — sent on connect and after mission membership changes. */
function snapshot(personId: string, app: db.App | null): Extract<HubMsg, { t: "welcome" }> {
  const v = viewerOf(personId, app);
  return {
    t: "welcome",
    self: person(personId)!,
    personnel: personnel().filter((p) => missions.canSeePerson(v, p)),
    events: db.listEvents().filter((e) => missions.canSeeEvent(v, e)),
    tasks: db.listTasks().filter((t) => missions.canSeeTask(v, t, person)),
    messages: db
      .recentMessages()
      .filter((msg) => missions.canSeeMessage(v, msg, person))
      .slice(-200),
    tracks: Object.fromEntries(
      Object.entries(db.recentTracks(Date.now() - 60 * 60_000)).filter(([id]) => {
        const p = person(id);
        return !!p && missions.canSeePerson(v, p);
      }),
    ),
    missions: missions.allMissions().filter((x) => missions.canSeeMission(v, x)),
  };
}
/** Field devices get a fresh snapshot (their mission / teammates may have changed). */
function resyncField() {
  for (const c of conns) if (c.personId && c.app === "field") send(c, snapshot(c.personId, c.app));
}
function publishMission(mx: Mission) {
  broadcast({ t: "mission", mission: mx });
}
export function visiblePersonnel(personId: string, app: db.App) {
  const v = viewerOf(personId, app);
  return personnel().filter((p) => missions.canSeePerson(v, p));
}
export function visibleEvents(personId: string, app: db.App) {
  const v = viewerOf(personId, app);
  return db.listEvents().filter((e) => missions.canSeeEvent(v, e));
}

function distM(a: LngLat, b: LngLat) {
  const r = Math.PI / 180;
  const h = Math.sin(((b[1] - a[1]) * r) / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}
function around([x, y]: LngLat, m: number): [number, number, number, number] {
  const dy = m / 111_320;
  const dx = m / (111_320 * Math.cos((y * Math.PI) / 180));
  return [x - dx, y - dy, x + dx, y + dy];
}
const fresh = (p?: Person | null) => !!p?.position && Date.now() - Date.parse(p.position.at) < POSITION_FRESH_MS;
const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
const mins = (s: number) => `${Math.max(1, Math.round(s / 60))} min`;

function system(to: string, text: string, task_id?: string) {
  const msg = db.saveMessage({ from_id: "hub", to, text, kind: "system", task_id: task_id ?? null });
  deliver(msg);
}
function deliver(msg: ChatMessage) {
  if (msg.to === "all" || msg.to.startsWith("mission:")) broadcast({ t: "chat", message: msg });
  else {
    sendTo(msg.to, { t: "chat", message: msg });
    if (msg.from_id !== msg.to && msg.from_id !== "hub") sendTo(msg.from_id, { t: "chat", message: msg });
  }
}

/** Geofence a member after a position update (or mission start): alert team channel + the unit. */
function checkFence(p: Person) {
  const fence = missions.geofence(p);
  if (!fence) return;
  const { mission: mx, exited } = fence;
  publishMission(mx);
  const label = mx.area?.label ?? "the area of operations";
  system(missionChannel(mx.id), exited ? `⚠ ${p.callsign} is OUTSIDE the area of operations (${label})` : `${p.callsign} is back inside ${label}`);
  if (exited) system(p.id, `⚠ You are outside your mission area (${label}). Return to the area or contact control.`);
}

/** Team leader of the mission both people belong to? */
function leads(leader: Person, member: Person): boolean {
  const mx = missions.missionOf(member.id);
  return !!mx && mx.leader_id === leader.id && mx.member_ids.includes(leader.id) && member.id !== leader.id;
}

/* ---------------------------------- tasks ---------------------------------- */

async function routeTask(task: Task, assignee: Person | null, profile?: "driving" | "foot"): Promise<Task> {
  const prof = profile ?? task.route?.profile ?? "driving";
  if (!assignee?.position) {
    return { ...task, route: null, route_note: "Waiting for the unit’s position — the route appears once it shares GPS" };
  }
  const origin = assignee.position.point;
  const r = await osrmRoute(origin, task.destination.point, prof).catch(() => null);
  if (!r) return { ...task, route: null, route_note: "No street route found to this destination" };
  return {
    ...task,
    route_note: undefined,
    route: { geometry: r.geometry, distance_m: r.distance_m, duration_s: r.duration_s, profile: prof, origin, computed_at: new Date().toISOString() },
  };
}

async function createTask(p: {
  assignee: Person;
  issuer: Person;
  destination: Task["destination"];
  instruction: string;
  profile?: "driving" | "foot";
  event_id?: string | null;
}): Promise<Task> {
  const now = new Date().toISOString();
  // one active task per unit: a new command supersedes the previous one
  for (const old of db.activeTasksFor(p.assignee.id)) {
    const cancelled = { ...old, status: "cancelled" as const, updated_at: now };
    db.saveTask(cancelled);
    broadcast({ t: "task", task: cancelled });
  }
  let task: Task = {
    id: db.newTaskId(),
    created_at: now,
    updated_at: now,
    assignee_id: p.assignee.id,
    issued_by_id: p.issuer.id,
    status: "assigned",
    instruction: p.instruction,
    destination: p.destination,
    event_id: p.event_id ?? null,
    mission_id: missions.missionOf(p.assignee.id)?.id ?? null,
  };
  task = await routeTask(task, person(p.assignee.id), p.profile);
  db.saveTask(task);
  broadcast({ t: "task", task });

  const summary = task.route
    ? `${km(task.route.distance_m)} · ${mins(task.route.duration_s)} ${task.route.profile === "foot" ? "on foot" : "by road"}`
    : (task.route_note ?? "");
  const self = p.assignee.id === p.issuer.id;
  const msg = db.saveMessage({
    from_id: p.issuer.id,
    to: p.assignee.id,
    text: self ? `Navigate to ${task.destination.label} — ${summary}` : `${p.instruction}\n→ ${task.destination.label} — ${summary}`,
    kind: "voice",
    task_id: task.id,
  });
  deliver(msg);
  return task;
}

async function updateTask(id: string, status: TaskStatus, by: Person) {
  const t = db.getTask(id);
  if (!t) return;
  if (by.id !== t.assignee_id && by.id !== t.issued_by_id && by.role !== "operator") return;
  if (!["assigned", "accepted", "en_route"].includes(t.status) && status !== "cancelled") return; // closed tasks stay closed
  const next: Task = { ...t, status, updated_at: new Date().toISOString() };
  db.saveTask(next);
  broadcast({ t: "task", task: next });
  const assignee = person(t.assignee_id);
  if (t.issued_by_id !== by.id) system(t.issued_by_id, `${by.callsign} ${status.replace("_", " ")}: ${t.destination.label}`, t.id);
  else if (assignee && assignee.id !== by.id) system(assignee.id, `Task ${status}: ${t.destination.label}`, t.id);
}

/** Called on every position update: arrival detection + periodic re-routing. */
async function trackTasks(p: Person) {
  if (!p.position) return;
  for (const t of db.activeTasksFor(p.id)) {
    const d = distM(p.position.point, t.destination.point);
    if (d <= ARRIVAL_M) {
      const arrived: Task = { ...t, status: "arrived", updated_at: new Date().toISOString() };
      db.saveTask(arrived);
      broadcast({ t: "task", task: arrived });
      system(t.issued_by_id, `${p.callsign} arrived at ${t.destination.label}`, t.id);
      continue;
    }
    const r = t.route;
    const stale = !r || Date.now() - Date.parse(r.computed_at) > REROUTE_AFTER_MS;
    const moved = !r || distM(r.origin, p.position.point) > REROUTE_MOVED_M;
    if (stale && moved) {
      const next = await routeTask({ ...t, updated_at: new Date().toISOString(), status: t.status === "assigned" ? t.status : "en_route" }, p);
      db.saveTask(next);
      broadcast({ t: "task", task: next });
    }
  }
}

/* ---------------------------------- voice ---------------------------------- */

export interface VoiceIntake {
  ref: string;
  /** browser live captions (preview / fallback) or typed text */
  transcript: string;
  language: string;
  view: { bbox: [number, number, number, number]; center: LngLat };
  duration_s?: number;
  /** place names visible on the speaker's map (Whisper spelling hints) */
  hints?: string[];
  /** recorded audio — transcribed by Whisper (GeoVox AI) when available */
  audio?: { blob: Blob; filename: string };
}

type Reply = (m: HubMsg) => void;

async function handleVoice(reply: Reply, speaker: Person, app: db.App | null, m: VoiceIntake) {
  const progress = (p: Omit<PipelineProgress, "report_id">) =>
    broadcast({ t: "progress", ref: m.ref, from_id: speaker.id, progress: { report_id: m.ref, ...p } });
  const fail = (message: string) => reply({ t: "error", ref: m.ref, message });
  const all = personnel();

  /* ---- 1. intake + speech-to-text: Whisper › Voxtral (Mistral API) › browser captions ---- */
  progress({ stage: "upload", status: "done", detail: m.audio ? `${(m.duration_s ?? 0).toFixed(1)} s audio` : "text" });
  let transcript = m.transcript.trim().slice(0, 2000);
  const captions = transcript; // the browser's live captions, kept as a second opinion for the repair step
  let language = m.language;
  let sttLabel = m.audio ? "browser captions" : "typed";
  // Known place names near the speaker: what their map shows + OSM landmarks (cached).
  const where = fresh(speaker) ? speaker.position!.point : m.view.center;
  const nearby = await placeVocab(where, m.hints?.length ? 300 : 1500); // don't wait long if the map gave hints
  const placeHints = [...new Set([...(m.hints ?? []), ...nearby])];
  if (m.audio) {
    progress({ stage: "transcribe", status: "running", detail: "Whisper (GeoVox AI speech)" });
    // Spelling hints: the speaker's own team callsigns + a few places around them (short: long prompts
    // make Whisper hallucinate). GEOVOX_WHISPER_PROMPT=0 sends no hint at all (also useful to rule the
    // hint out when testing accuracy).
    const teamIds = missions.missionOf(speaker.id)?.member_ids ?? [speaker.id];
    const callsigns = [speaker.id, ...teamIds.filter((id) => id !== speaker.id)]
      .map((id) => all.find((p) => p.id === id)?.callsign)
      .filter((c): c is string => !!c);
    const prompt = process.env.GEOVOX_WHISPER_PROMPT === "0" ? undefined : whisperPrompt(callsigns, placeHints);
    // Let Whisper detect the spoken language (cross-border teams); force the device's setting only if configured.
    const hint = process.env.GEOVOX_WHISPER_FORCE_LANGUAGE === "1" ? language : undefined;
    const w = await whisperTranscribe(m.audio.blob, m.audio.filename, hint, prompt);
    if (w?.text) {
      transcript = w.text.slice(0, 2000);
      language = w.language || language;
      sttLabel = `${/whisper/i.test(w.model) ? w.model : `Whisper ${w.model}`} · ${w.language} · ${w.inference_time.toFixed(1)} s`;
      // Whisper mishears accented speech and place names ("Brought me to Galleau, Flandre"): let the
      // language model fix misheard command words and names. GEOVOX_TRANSCRIPT_REPAIR=0 turns this off.
      if (process.env.GEOVOX_TRANSCRIPT_REPAIR !== "0") {
        const allCallsigns = [...new Set([...callsigns, ...all.map((p) => p.callsign)])];
        const fixed = await aiRepair(transcript, language, allCallsigns, placeHints, captions);
        if (fixed?.changed) {
          console.log(`[hub] transcript repaired: "${transcript}" (captions: "${captions}") -> "${fixed.text}"`);
          transcript = fixed.text.slice(0, 2000);
          sttLabel += " · corrected";
        }
      }
    } else if (!transcript && mistralEnabled()) {
      transcript = ((await voxtralTranscribe(m.audio.blob, language).catch(() => "")) ?? "").slice(0, 2000);
      if (transcript) sttLabel = "Voxtral (Mistral API)";
    }
  }
  if (!transcript) {
    progress({ stage: "transcribe", status: "error", detail: "No speech was recognised" });
    return fail(m.audio ? "No speech engine could transcribe that — check that GeoVox AI (Whisper) is running, or try again." : "No speech was recognised");
  }
  progress({ stage: "transcribe", status: "done", detail: sttLabel, transcript });

  /* ---- 2. language intelligence: GeoVox AI semantic (Mistral 7B) › rules ---- */
  const cmd = parseCommand(transcript, speaker, all);
  const ai = await aiIncident(transcript, language, all.map((p) => p.callsign));
  const aiAssignee = ai?.assignee_callsign ? (all.find((p) => p.callsign.toUpperCase() === ai.assignee_callsign!.toUpperCase()) ?? null) : null;
  const aiExtraction = ai ? aiToExtraction(ai, transcript) : undefined;
  const engine = ai ? (ai.model.includes("(") ? ai.model : `${ai.model} (GeoVox AI)`) : undefined;
  const isCommand = cmd.isCommand || ai?.intent === "command";
  const assigneeNamed = cmd.assignee ?? (aiAssignee && aiAssignee.id !== speaker.id ? aiAssignee : null);
  const mask = cmd.mask;

  // Search near the speaker when they are tracked, else in the operator's map view.
  const speakerView = fresh(speaker) ? { bbox: around(speaker.position!.point, 5000), center: speaker.position!.point } : m.view;

  if (isCommand) {
    // Field responders can only route themselves; dispatching other units is an operator action.
    // …except a mission's team leader, who may task members of their own team.
    const leaderOk = app !== "operator" && !!assigneeNamed && leads(speaker, assigneeNamed);
    if (app !== "operator" && !leaderOk && (assigneeNamed || cmd.dispatchVerb)) {
      progress({ stage: "extract", status: "error", detail: "Only operators (or the team leader) can dispatch other units" });
      return fail(
        assigneeNamed
          ? `Only the operations room${missions.missionOf(speaker.id)?.leader_id === speaker.id ? "" : " or your team leader"} can task ${assigneeNamed.callsign}. Nothing was sent as a task.`
          : "Only the operations room can dispatch other units. Nothing was sent as a task.",
      );
    }
    // A responder's own "navigate to …" must not override a task from the operations room.
    if (app !== "operator" && !assigneeNamed) {
      const assigned = db.activeTasksFor(speaker.id).find((t) => t.issued_by_id !== speaker.id);
      if (assigned) {
        const by = person(assigned.issued_by_id)?.callsign ?? "control";
        progress({ stage: "extract", status: "error", detail: "Active task from the operations room" });
        return fail(`You have an active task from ${by} (${assigned.destination.label}). Mark it arrived or decline it before routing yourself elsewhere.`);
      }
    }
    const assignee = assigneeNamed ?? speaker;
    progress({
      stage: "extract",
      status: "done",
      detail: `${engine ?? "rules"} · command → ${assignee.callsign}${assignee.id === speaker.id ? " (self)" : ""}`,
    });
    progress({ stage: "geocode", status: "running", detail: "Finding destination in OpenStreetMap" });

    const target = person(assignee.id);
    const view = fresh(target) ? { bbox: around(target!.position!.point, 8000), center: target!.position!.point } : speakerView;
    const dest = await geocodeDestination(transcript, language, view, mask, aiExtraction?.places, placeHints);
    if (!dest) {
      progress({ stage: "geocode", status: "error", detail: "No destination found in OpenStreetMap" });
      return fail(`I heard “${transcript}” but couldn’t find the destination in OpenStreetMap — name a street, landmark or address.`);
    }
    progress({ stage: "geocode", status: "done", detail: dest.label });

    const linked = db.listEvents(100).find((e) => e.status !== "rejected" && distM(e.location.point, dest.point) < 300);
    progress({ stage: "score", status: "running", detail: "OSRM street route" });
    const task = await createTask({
      assignee: target ?? assignee,
      issuer: speaker,
      destination: { point: dest.point, label: dest.label, osm: dest.osm },
      instruction: transcript,
      profile: cmd.profile,
      event_id: linked?.id ?? null,
    });
    progress({
      stage: "score",
      status: "done",
      detail: task.route ? `${km(task.route.distance_m)} · ${mins(task.route.duration_s)}` : (task.route_note ?? "no route"),
    });
    progress({ stage: "publish", status: "done", detail: `task → ${assignee.callsign}` });
    return reply({ t: "voice.result", ref: m.ref, kind: "task", task_id: task.id });
  }

  // Incident report
  try {
    const event = await analyzeReport(
      {
        transcript,
        language,
        translation: aiExtraction?.translation,
        callsign: speaker.callsign,
        unit: speaker.unit,
        duration_s: m.duration_s,
        view: speakerView,
        mask,
        reporter_id: speaker.id,
        extraction: aiExtraction,
        engine,
        intakeReported: true,
        placeHints,
      },
      progress,
    );
    // Tag the incident with the reporter's mission, or the active mission whose area it falls in.
    event.mission_id = missions.missionOf(speaker.id)?.id ?? missions.missionAt(event.location.point)?.id ?? null;
    db.saveEvent(event);
    broadcast({ t: "event", event });
    if (event.mission_id) {
      const mx = missions.note(event.mission_id, speaker.callsign, "incident", `${speaker.callsign} reported ${event.category} at ${event.location.label}`);
      if (mx) publishMission(mx);
    }
    reply({ t: "voice.result", ref: m.ref, kind: "event", event_id: event.id });
  } catch (e) {
    fail((e as Error).message);
  }
}

/** Voice uploaded over REST (audio for Whisper). Results go to all of the speaker's devices. */
export function voiceUpload(personId: string, app: db.App, intake: VoiceIntake) {
  const speaker = person(personId);
  if (!speaker) return;
  const reply: Reply = (msg) => sendTo(personId, msg);
  handleVoice(reply, speaker, app, intake).catch((e) => reply({ t: "error", ref: intake.ref, message: (e as Error).message }));
}

/* --------------------------------- events ---------------------------------- */

function mutateEvent(id: string, by: Person, entry: Pick<GeoEvent["audit"][number], "action" | "status" | "note">, patch: Partial<GeoEvent> = {}) {
  const e = db.getEvent(id);
  if (!e) return null;
  const at = new Date().toISOString();
  const next: GeoEvent = { ...e, ...patch, status: entry.status ?? e.status, updated_at: at, audit: [...e.audit, { ...entry, at, actor: by.callsign }] };
  db.saveEvent(next);
  broadcast({ t: "event", event: next });
  return next;
}

/* ------------------------------- connections ------------------------------- */

export function attach(ws: WebSocket, req: IncomingMessage) {
  const c: Conn = { ws, personId: null, app: null, alive: true };
  conns.add(c);
  ws.on("pong", () => (c.alive = true));

  ws.on("message", async (raw) => {
    let m: NodeMsg;
    try {
      m = JSON.parse(String(raw)) as NodeMsg;
    } catch {
      return send(c, { t: "error", message: "bad message" });
    }

    if (m.t === "hello") {
      const s = db.getSession(String(m.token ?? ""));
      if (!s) return send(c, { t: "error", message: "Session expired or revoked — sign in again", fatal: true });
      const row = s.person;
      c.personId = row.id;
      c.app = s.app;
      db.touch(row.id);
      const self = person(row.id)!;
      send(c, snapshot(row.id, c.app));
      broadcast({ t: "person", person: self });
      console.log(`[hub] ${self.callsign} (${self.id}) connected via ${s.app} app from ${req.socket.remoteAddress}`);
      return;
    }
    if (m.t === "ping") return send(c, { t: "pong" });

    if (!c.personId) return send(c, { t: "error", message: "say hello first", fatal: true });
    const me = person(c.personId);
    if (!me) return;
    const operator = c.app === "operator" && me.role === "operator";
    const deny = (what: string) => send(c, { t: "error", message: `${what} is limited to the operations room` });

    switch (m.t) {
      case "position": {
        if (!Array.isArray(m.point) || m.point.length !== 2 || !m.point.every(Number.isFinite)) return;
        const pos: Position = {
          point: m.point,
          accuracy_m: m.accuracy_m,
          heading: m.heading ?? null,
          speed_mps: m.speed_mps ?? null,
          at: new Date().toISOString(),
          source: m.source === "manual" ? "manual" : "gps",
        };
        const tp = db.savePosition(me.id, pos);
        prefetchPlaceVocab(pos.point); // warm the Whisper place-name hints for this area
        const updated = person(me.id)!;
        broadcast({ t: "person", person: updated });
        if (tp) broadcast({ t: "track", id: me.id, point: tp });
        trackTasks(updated).catch((e) => console.warn("[hub] reroute failed", e));
        checkFence(updated);
        return;
      }
      case "voice":
        return void handleVoice((msg) => send(c, msg), me, c.app, m).catch((e) => send(c, { t: "error", ref: m.ref, message: (e as Error).message }));
      case "chat": {
        const text = String(m.text ?? "").trim().slice(0, 2000);
        if (!text) return;
        let to: string | null = m.to === "all" || person(m.to) ? m.to : null;
        if (m.to.startsWith("mission:")) {
          const mx = missions.getMission(m.to.slice(8));
          const member = mx && missions.missionOf(me.id)?.id === mx.id;
          to = mx && (operator || member) ? m.to : null;
        }
        if (!to) return send(c, { t: "error", message: "Unknown recipient" });
        // A field unit on a mission talks to its team, not the whole network.
        if (!operator && to === "all") {
          const mx = missions.missionOf(me.id);
          if (mx) to = missionChannel(mx.id);
        }
        if (!operator && to !== "all" && !to.startsWith("mission:")) {
          const target = person(to);
          if (!target || !missions.canSeePerson(viewerOf(me.id, c.app), target)) return send(c, { t: "error", message: "That unit is not on your mission" });
        }
        return deliver(db.saveMessage({ from_id: me.id, to, text, kind: "text" }));
      }
      case "task.create": {
        const assignee = person(m.assignee_id);
        if (!assignee) return send(c, { t: "error", message: "Unknown unit" });
        if (!operator && assignee.id !== me.id && !leads(me, assignee)) return deny("Dispatching other units");
        await createTask({
          assignee,
          issuer: me,
          destination: m.destination,
          instruction: m.instruction ?? `${me.callsign}: proceed to ${m.destination.label}`,
          event_id: m.event_id ?? null,
        });
        return;
      }
      case "task.update":
        return void updateTask(m.id, m.status, me);
      case "mission.save": {
        if (!operator) return deny("Planning missions");
        try {
          const before = m.mission.id ? missions.getMission(m.mission.id) : null;
          const { mission: mx, touched } = missions.saveDraft(m.mission, me, person);
          for (const o of touched) publishMission(o);
          publishMission(mx);
          resyncField();
          const added = mx.member_ids.filter((id) => !before?.member_ids.includes(id));
          for (const id of added)
            system(id, `You are assigned to mission ${mx.name}${mx.area ? ` · area: ${mx.area.label}` : ""}${mx.leader_id === id ? " · you are team leader" : ""}`);
          for (const id of before?.member_ids.filter((x) => !mx.member_ids.includes(x)) ?? []) system(id, `You were removed from mission ${mx.name}`);
          if (before && before.leader_id !== mx.leader_id && mx.leader_id && !added.includes(mx.leader_id)) system(mx.leader_id, `You are now team leader of ${mx.name}`);
          send(c, { t: "mission.saved", ref: m.ref, id: mx.id });
        } catch (e) {
          send(c, { t: "error", ref: m.ref, message: (e as Error).message });
        }
        return;
      }
      case "mission.status": {
        if (!operator) return deny("Changing mission status");
        try {
          const mx = missions.setStatus(m.id, m.status, me);
          publishMission(mx);
          const verb = { active: "is now ACTIVE", completed: "is complete", aborted: "was ABORTED", planned: "is planned" }[mx.status];
          system(missionChannel(mx.id), `Mission ${mx.name} ${verb}${mx.status === "active" && mx.area ? ` — stay inside ${mx.area.label}` : ""}`);
          if (mx.status !== "active") resyncField(); // ended missions release their members
          else
            for (const id of mx.member_ids) {
              const p = person(id);
              if (p) checkFence(p);
            }
        } catch (e) {
          send(c, { t: "error", message: (e as Error).message });
        }
        return;
      }
      case "event.verify":
        if (!operator) return deny("Verifying incidents");
        mutateEvent(m.id, me, { action: "verified", status: "verified", note: m.note });
        return;
      case "event.reject":
        if (!operator) return deny("Rejecting incidents");
        mutateEvent(m.id, me, { action: "rejected", status: "rejected", note: m.note });
        return;
      case "event.correct": {
        if (!operator) return deny("Correcting incident locations");
        const e = db.getEvent(m.id);
        if (!e) return;
        const place = await nominatimReverse(m.point[1], m.point[0]).catch(() => null);
        const label = `Operator-placed · ${place?.name || place?.display_name?.split(",")[0] || e.location.label}`;
        mutateEvent(
          m.id,
          me,
          { action: "corrected", status: "verified", note: `Moved to ${m.point[1].toFixed(5)}, ${m.point[0].toFixed(5)}` },
          { confidence: Math.max(e.confidence, 0.95), location: { ...e.location, point: m.point, radius_m: 40, resolution: "exact", label } },
        );
        return;
      }
    }
  });

  ws.on("close", () => {
    conns.delete(c);
    if (c.personId && !isOnline(c.personId)) {
      db.touch(c.personId);
      const p = person(c.personId);
      if (p) broadcast({ t: "person", person: p });
    }
  });
}

// Heartbeat: drop dead sockets so presence stays accurate
setInterval(() => {
  for (const c of conns) {
    if (!c.alive) {
      c.ws.terminate();
      continue;
    }
    c.alive = false;
    try {
      c.ws.ping();
    } catch {}
  }
}, 20_000).unref();

export const stats = () => ({ connections: conns.size, online: personnel().filter((p) => p.online).length });
export { personnel as listPersonnel };

/** Re-read a person from the DB; optionally broadcast the update to every node. */
export function refreshPerson(id: string, announce = false): Person | null {
  const p = person(id);
  if (p && announce) broadcast({ t: "person", person: p });
  return p;
}

/** Disconnect every device of a person (PIN reset, access revoked). */
export function kick(personId: string, reason: string) {
  for (const c of conns) {
    if (c.personId !== personId) continue;
    send(c, { t: "error", message: reason, fatal: true });
    c.ws.close(4001, "revoked");
  }
}
