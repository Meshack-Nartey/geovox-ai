"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  type Dispatch,
  type ReactNode,
} from "react";
import { DEFAULT_CENTER, DEFAULT_ZOOM } from "./config";
import { connectHub, loadSession, logout, saveSession, transcribeOnHub, uploadVoice, type HubStatus, type Session } from "./hub-client";

/** The operator console is served by the hub itself, so the hub is same-origin. */
const HUB = "";
import type { ChatMessage, HubMsg, Mission, MissionArea, MissionDraft, MissionStatus, NodeMsg, Person, Task, TaskStatus, TrackPoint } from "./hub-protocol";
import { PROFILES } from "./meta";
import { domainOfEvent } from "@geovox/shared/domains";
import { visiblePlaceNames } from "@geovox/shared/map-hints";
import type {
  Domain,
  EventCategory,
  EventStatus,
  GeoEvent,
  LngLat,
  OperationalProfileId,
  PipelineProgress,
  PipelineStage,
  StageStatus,
} from "./types";

export type BaseStyle = "streets" | "light" | "dark" | "satellite";
export type Tab = "all" | "needs_review" | "verified";
export type PanelTab = "reports" | "missions" | "team" | "comms" | "explore";
export type BBox = [number, number, number, number];

export interface Job {
  report_id: string;
  from_id: string;
  local: boolean; // spoken on this node
  startedAt: number;
  stages: Partial<Record<PipelineStage, { status: StageStatus; detail?: string }>>;
  transcript?: string;
  event_id?: string;
  error?: string;
  finishedAt?: number;
}

export interface Inspect {
  domain: Domain;
  id: string;
  title: string;
  subtitle?: string;
  point: LngLat;
  props: Record<string, unknown>;
}

export interface DomainStatus {
  loading?: boolean;
  error?: string;
  count?: number;
  note?: string;
  live?: string;
  liveError?: string;
}

export interface FlyRequest {
  center: LngLat;
  zoom: number;
  pitch?: number;
  bearing?: number;
  bbox?: BBox;
  nonce: number;
}

export interface PlacePin {
  name: string;
  address?: string;
  point: LngLat;
}

export type GeoState = "off" | "prompt" | "active" | "denied" | "unavailable";

/** Mission being created/edited; `drawing` = clicking the map adds polygon vertices. */
export interface MissionEditor {
  draft: MissionDraft;
  drawing: boolean;
  drawPts: LngLat[];
}

/** Build an area from drawn vertices (closed ring). */
export function drawnArea(pts: LngLat[], label = "Drawn area"): MissionArea | null {
  if (pts.length < 3) return null;
  const ring = [...pts, pts[0]];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { label, source: "drawn", geometry: { type: "Polygon", coordinates: [ring] }, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
}

export interface State {
  // hub
  creds: Session | null;
  hub: HubStatus;
  me: Person | null;
  personnel: Record<string, Person>;
  tasks: Record<string, Task>;
  messages: ChatMessage[];
  tracks: Record<string, TrackPoint[]>;
  missions: Record<string, Mission>;
  selectedMissionId: string | null;
  missionEditor: MissionEditor | null;
  unread: Record<string, number>; // channel ("all" | "mission:<id>" | person id) → count
  chatWith: string; // "all" | person id
  geo: GeoState;
  shareLocation: boolean;
  placingMe: boolean;
  /** person id being dispatched by clicking a destination on the map */
  dispatchingFor: string | null;
  selectedPersonId: string | null;
  selectedTaskId: string | null;
  // operational picture
  events: GeoEvent[];
  selectedId: string | null;
  hoverId: string | null;
  query: string;
  category: EventCategory | null;
  /** Reports filter by operational environment */
  domainFilter: Domain | null;
  tab: Tab;
  panelTab: PanelTab;
  profile: OperationalProfileId;
  baseStyle: BaseStyle;
  overlays: { uncertainty: boolean; paths: boolean; rejected: boolean; trails: boolean };
  domains: Record<Domain, boolean>;
  domainStatus: Partial<Record<Domain, DomainStatus>>;
  threeD: boolean;
  inspect: Inspect | null;
  place: PlacePin | null;
  fly: FlyRequest | null;
  view: { bbox: BBox; center: LngLat; zoom: number };
  panelOpen: boolean;
  drawerOpen: boolean;
  replay: { active: boolean; t: number; playing: boolean; speed: number };
  correctingId: string | null;
  jobs: Record<string, Job>;
  now: number;
}

type Action =
  | { type: "creds"; creds: Session | null }
  | { type: "hub"; s: HubStatus }
  | { type: "welcome"; m: Extract<HubMsg, { t: "welcome" }> }
  | { type: "person"; p: Person }
  | { type: "track"; id: string; point: TrackPoint }
  | { type: "mission"; m: Mission }
  | { type: "selectMission"; id: string | null }
  | { type: "editor"; e: MissionEditor | null }
  | { type: "editor/patch"; patch: Partial<MissionDraft> }
  | { type: "draw"; on: boolean }
  | { type: "draw/point"; p: LngLat }
  | { type: "draw/undo" }
  | { type: "draw/finish" }
  | { type: "task"; task: Task }
  | { type: "chat"; m: ChatMessage }
  | { type: "chatWith"; id: string }
  | { type: "geo"; s: GeoState }
  | { type: "shareLocation"; on: boolean }
  | { type: "placingMe"; on: boolean }
  | { type: "dispatching"; id: string | null }
  | { type: "selectPerson"; id: string | null }
  | { type: "selectTask"; id: string | null }
  | { type: "events/upsert"; event: GeoEvent }
  | { type: "select"; id: string | null }
  | { type: "hover"; id: string | null }
  | { type: "query"; q: string }
  | { type: "category"; c: EventCategory | null }
  | { type: "domainFilter"; d: Domain | null }
  | { type: "tab"; tab: Tab }
  | { type: "panelTab"; tab: PanelTab }
  | { type: "profile"; p: OperationalProfileId }
  | { type: "baseStyle"; s: BaseStyle }
  | { type: "overlay"; key: keyof State["overlays"]; on: boolean }
  | { type: "domain"; d: Domain; on: boolean }
  | { type: "domainStatus"; d: Domain; s: DomainStatus }
  | { type: "threeD"; on: boolean }
  | { type: "inspect"; i: Inspect | null }
  | { type: "place"; p: PlacePin | null }
  | { type: "fly"; f: Omit<FlyRequest, "nonce"> }
  | { type: "view"; v: State["view"] }
  | { type: "panel"; open: boolean }
  | { type: "drawer"; open: boolean }
  | { type: "replay"; patch: Partial<State["replay"]> }
  | { type: "correcting"; id: string | null }
  | { type: "progress"; ref: string; from_id: string; local: boolean; p: PipelineProgress }
  | { type: "job/remove"; id: string }
  | { type: "tick"; now: number };

const sortDesc = (a: GeoEvent, b: GeoEvent) => b.created_at.localeCompare(a.created_at);
const channelOf = (m: ChatMessage, meId?: string) =>
  m.to === "all" || m.to.startsWith("mission:") ? m.to : m.from_id === "hub" ? "hub" : m.from_id === meId ? m.to : m.from_id;
const clearDetail = { selectedId: null, inspect: null, selectedPersonId: null, selectedTaskId: null };

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "creds":
      return { ...s, creds: a.creds, me: a.creds ? s.me : null };
    case "hub":
      return { ...s, hub: a.s };
    case "welcome":
      return {
        ...s,
        me: a.m.self,
        personnel: Object.fromEntries(a.m.personnel.map((p) => [p.id, p])),
        tasks: Object.fromEntries(a.m.tasks.map((t) => [t.id, t])),
        messages: a.m.messages,
        tracks: a.m.tracks,
        missions: Object.fromEntries((a.m.missions ?? []).map((m) => [m.id, m])),
        events: [...a.m.events].sort(sortDesc),
      };
    case "mission":
      return { ...s, missions: { ...s.missions, [a.m.id]: a.m } };
    case "selectMission":
      return { ...s, ...clearDetail, selectedMissionId: a.id, panelTab: "missions", panelOpen: true };
    case "editor":
      return { ...s, ...clearDetail, missionEditor: a.e, panelTab: a.e ? "missions" : s.panelTab, panelOpen: a.e ? true : s.panelOpen, correctingId: null, dispatchingFor: null, placingMe: false };
    case "editor/patch":
      return s.missionEditor ? { ...s, missionEditor: { ...s.missionEditor, draft: { ...s.missionEditor.draft, ...a.patch } } } : s;
    case "draw":
      return s.missionEditor ? { ...s, missionEditor: { ...s.missionEditor, drawing: a.on, drawPts: a.on ? [] : s.missionEditor.drawPts } } : s;
    case "draw/point":
      return s.missionEditor?.drawing ? { ...s, missionEditor: { ...s.missionEditor, drawPts: [...s.missionEditor.drawPts, a.p] } } : s;
    case "draw/undo":
      return s.missionEditor ? { ...s, missionEditor: { ...s.missionEditor, drawPts: s.missionEditor.drawPts.slice(0, -1) } } : s;
    case "draw/finish": {
      const ed = s.missionEditor;
      if (!ed) return s;
      const area = drawnArea(ed.drawPts);
      return { ...s, missionEditor: { ...ed, drawing: false, drawPts: [], draft: area ? { ...ed.draft, area } : ed.draft } };
    }
    case "person":
      return { ...s, personnel: { ...s.personnel, [a.p.id]: a.p }, me: s.me?.id === a.p.id ? a.p : s.me };
    case "track": {
      const prev = s.tracks[a.id] ?? [];
      const cutoff = Date.now() - 60 * 60_000;
      return { ...s, tracks: { ...s.tracks, [a.id]: [...prev.filter((p) => p[2] >= cutoff), a.point] } };
    }
    case "task":
      return { ...s, tasks: { ...s.tasks, [a.task.id]: a.task } };
    case "chat": {
      if (s.messages.some((m) => m.id === a.m.id)) return s;
      const ch = channelOf(a.m, s.me?.id);
      const reading = s.panelTab === "comms" && s.chatWith === ch && s.panelOpen;
      const mine = a.m.from_id === s.me?.id;
      return {
        ...s,
        messages: [...s.messages, a.m].slice(-500),
        unread: reading || mine ? s.unread : { ...s.unread, [ch]: (s.unread[ch] ?? 0) + 1 },
      };
    }
    case "chatWith":
      return { ...s, chatWith: a.id, unread: { ...s.unread, [a.id]: 0 }, panelTab: "comms", panelOpen: true, ...clearDetail };
    case "geo":
      return { ...s, geo: a.s };
    case "shareLocation":
      return { ...s, shareLocation: a.on };
    case "placingMe":
      return { ...s, placingMe: a.on, correctingId: null, dispatchingFor: null };
    case "dispatching":
      return { ...s, dispatchingFor: a.id, placingMe: false, correctingId: null };
    case "selectPerson":
      return { ...s, ...clearDetail, selectedPersonId: a.id, panelOpen: a.id ? true : s.panelOpen };
    case "selectTask":
      return { ...s, ...clearDetail, selectedTaskId: a.id, panelOpen: a.id ? true : s.panelOpen };
    case "events/upsert": {
      const rest = s.events.filter((e) => e.id !== a.event.id);
      return { ...s, events: [a.event, ...rest].sort(sortDesc) };
    }
    case "select":
      return { ...s, ...clearDetail, selectedId: a.id, panelOpen: a.id ? true : s.panelOpen, correctingId: null };
    case "hover":
      return { ...s, hoverId: a.id };
    case "query":
      return { ...s, ...clearDetail, query: a.q };
    case "category":
      return { ...s, category: a.c, selectedId: null, panelTab: "reports" };
    case "domainFilter":
      return { ...s, domainFilter: a.d, selectedId: null };
    case "tab":
      return { ...s, tab: a.tab };
    case "panelTab":
      return {
        ...s,
        ...clearDetail,
        panelTab: a.tab,
        panelOpen: true,
        unread: a.tab === "comms" ? { ...s.unread, [s.chatWith]: 0 } : s.unread,
      };
    case "profile":
      return { ...s, profile: a.p, category: null };
    case "baseStyle":
      return { ...s, baseStyle: a.s };
    case "overlay":
      return { ...s, overlays: { ...s.overlays, [a.key]: a.on } };
    case "domain":
      return { ...s, domains: { ...s.domains, [a.d]: a.on }, inspect: !a.on && s.inspect?.domain === a.d ? null : s.inspect };
    case "domainStatus": {
      const prev = s.domainStatus[a.d] ?? {};
      return { ...s, domainStatus: { ...s.domainStatus, [a.d]: { live: prev.live, liveError: prev.liveError, ...a.s } } };
    }
    case "threeD":
      return { ...s, threeD: a.on };
    case "inspect":
      return { ...s, ...clearDetail, inspect: a.i, panelOpen: a.i ? true : s.panelOpen };
    case "place":
      return { ...s, place: a.p };
    case "fly":
      return { ...s, fly: { ...a.f, nonce: (s.fly?.nonce ?? 0) + 1 } };
    case "view":
      return { ...s, view: a.v };
    case "panel":
      return { ...s, panelOpen: a.open };
    case "drawer":
      return { ...s, drawerOpen: a.open };
    case "replay":
      return { ...s, replay: { ...s.replay, ...a.patch } };
    case "correcting":
      return { ...s, correctingId: a.id, placingMe: false, dispatchingFor: null };
    case "progress": {
      const prev: Job = s.jobs[a.ref] ?? { report_id: a.ref, from_id: a.from_id, local: a.local, startedAt: Date.now(), stages: {} };
      const done = (a.p.stage === "publish" && a.p.status === "done") || a.p.status === "error";
      const job: Job = {
        ...prev,
        stages: { ...prev.stages, [a.p.stage]: { status: a.p.status, detail: a.p.detail } },
        transcript: a.p.transcript ?? prev.transcript,
        event_id: a.p.event_id ?? prev.event_id,
        error: a.p.status === "error" ? (a.p.detail ?? "Pipeline error") : prev.error,
        finishedAt: done ? Date.now() : prev.finishedAt,
      };
      return { ...s, jobs: { ...s.jobs, [a.ref]: job } };
    }
    case "job/remove": {
      const jobs = { ...s.jobs };
      delete jobs[a.id];
      return { ...s, jobs };
    }
    case "tick":
      return { ...s, now: a.now };
  }
}

const initial: State = {
  creds: null,
  hub: "connecting",
  me: null,
  personnel: {},
  tasks: {},
  messages: [],
  tracks: {},
  missions: {},
  selectedMissionId: null,
  missionEditor: null,
  unread: {},
  chatWith: "all",
  geo: "off",
  shareLocation: true,
  placingMe: false,
  dispatchingFor: null,
  selectedPersonId: null,
  selectedTaskId: null,
  events: [],
  selectedId: null,
  hoverId: null,
  query: "",
  category: null,
  domainFilter: null,
  tab: "all",
  panelTab: "reports",
  profile: "civil_protection",
  baseStyle: "streets",
  overlays: { uncertainty: true, paths: true, rejected: false, trails: true },
  domains: { land: false, maritime: false, air: false, space: false, cyber: false, forest: false },
  domainStatus: {},
  threeD: false,
  inspect: null,
  place: null,
  fly: null,
  view: { bbox: [2.27, 48.82, 2.42, 48.88], center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM },
  panelOpen: true,
  drawerOpen: false,
  replay: { active: false, t: 0, playing: false, speed: 60 },
  correctingId: null,
  jobs: {},
  now: 0,
};

/* ------------------------------------------------------------------ */
/* Derived helpers                                                     */
/* ------------------------------------------------------------------ */

export function statusAt(e: GeoEvent, t: number): EventStatus {
  let st: EventStatus = e.status;
  let found = false;
  for (const a of e.audit) {
    if (new Date(a.at).getTime() > t) break;
    if (a.status) {
      st = a.status;
      found = true;
    }
  }
  return found ? st : e.status;
}

export function eventAt(e: GeoEvent, t: number | null): GeoEvent {
  return t == null ? e : { ...e, status: statusAt(e, t) };
}

/** Events after the feed filters; `ignoreDomain` gives the counts for the environment chips. */
export function useVisibleEvents(ignoreDomain = false): GeoEvent[] {
  const { state: s } = useGeoVox();
  const domain = ignoreDomain ? null : s.domainFilter;
  return useMemo(() => {
    const t = s.replay.active ? s.replay.t : null;
    const cats = new Set(PROFILES[s.profile].categories);
    const q = s.query.trim().toLowerCase();
    return s.events
      .filter((e) => t == null || new Date(e.created_at).getTime() <= t)
      .map((e) => eventAt(e, t))
      .filter((e) => cats.has(e.category))
      .filter((e) => !s.category || e.category === s.category)
      .filter((e) => !domain || domainOfEvent(e) === domain)
      .filter((e) => s.overlays.rejected || e.status !== "rejected")
      .filter(
        (e) =>
          !q ||
          e.title.toLowerCase().includes(q) ||
          e.report.transcript.toLowerCase().includes(q) ||
          e.report.reporter.callsign.toLowerCase().includes(q) ||
          e.location.label.toLowerCase().includes(q),
      );
  }, [s.events, s.replay.active, s.replay.t, s.profile, s.category, domain, s.overlays.rejected, s.query]);
}

export const ACTIVE_TASK: Task["status"][] = ["assigned", "accepted", "en_route"];

/** The current task for a person (newest active). */
export function activeTaskFor(tasks: Record<string, Task>, personId: string | undefined): Task | undefined {
  if (!personId) return;
  return Object.values(tasks)
    .filter((t) => t.assignee_id === personId && ACTIVE_TASK.includes(t.status))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
}

/* ------------------------------------------------------------------ */
/* Provider                                                            */
/* ------------------------------------------------------------------ */

export interface VoiceInput {
  transcript?: string;
  audio?: Blob;
  durationS?: number;
  language: string;
}
export type VoiceResult = { kind: "event"; event_id: string } | { kind: "task"; task_id: string };

interface Ctx {
  state: State;
  dispatch: Dispatch<Action>;
  send: (m: NodeMsg) => void;
  /** Speak/type a report or command; resolves when the hub has created the event/task. */
  submitVoice: (p: VoiceInput, onRef?: (ref: string) => void) => Promise<VoiceResult>;
  transcribe: (audio: Blob, language: string) => Promise<string>;
  verify: (id: string, note?: string) => void;
  reject: (id: string, note?: string) => void;
  correct: (id: string, point: LngLat) => void;
  setMyPosition: (point: LngLat) => void;
  updateTask: (id: string, status: TaskStatus) => void;
  /** Create/update a mission; resolves with its id. */
  saveMission: (d: MissionDraft) => Promise<string>;
  setMissionStatus: (id: string, status: MissionStatus) => void;
  signOut: () => void;
  signIn: (c: Session) => void;
}

const GeoVoxContext = createContext<Ctx | null>(null);

export function useGeoVox() {
  const c = useContext(GeoVoxContext);
  if (!c) throw new Error("useGeoVox outside provider");
  return c;
}

const speak = (text: string) => {
  try {
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch {}
};

export function GeoVoxProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial, (s) => ({ ...s, now: Date.now(), creds: loadSession("operator") }));
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });
  const hubRef = useRef<ReturnType<typeof connectHub> | null>(null);
  const pending = useRef(new Map<string, { resolve: (r: VoiceResult) => void; reject: (e: Error) => void }>());
  const pendingMission = useRef(new Map<string, { resolve: (id: string) => void; reject: (e: Error) => void }>());

  useEffect(() => {
    const id = setInterval(() => dispatch({ type: "tick", now: Date.now() }), 15_000);
    return () => clearInterval(id);
  }, []);

  /* ---------------------------- hub connection ---------------------------- */
  const credsKey = state.creds?.token ?? null;
  useEffect(() => {
    const creds = stateRef.current.creds;
    if (!creds) return;
    const conn = connectHub({
      hubUrl: HUB,
      token: creds.token,
      onStatus: (s) => dispatch({ type: "hub", s }),
      onMessage: (m) => {
        const me = stateRef.current.me;
        switch (m.t) {
          case "welcome":
            return dispatch({ type: "welcome", m });
          case "error":
            if (m.fatal) {
              saveSession("operator", null);
              dispatch({ type: "creds", creds: null });
            }
            if (m.ref) {
              pending.current.get(m.ref)?.reject(new Error(m.message));
              pending.current.delete(m.ref);
              pendingMission.current.get(m.ref)?.reject(new Error(m.message));
              pendingMission.current.delete(m.ref);
            }
            return console.warn("[hub]", m.message);
          case "mission":
            return dispatch({ type: "mission", m: m.mission });
          case "mission.saved":
            if (m.ref) {
              pendingMission.current.get(m.ref)?.resolve(m.id);
              pendingMission.current.delete(m.ref);
            }
            return;
          case "person":
            return dispatch({ type: "person", p: m.person });
          case "track":
            return dispatch({ type: "track", id: m.id, point: m.point });
          case "event":
            return dispatch({ type: "events/upsert", event: m.event });
          case "task": {
            const prev = stateRef.current.tasks[m.task.id];
            dispatch({ type: "task", task: m.task });
            // Announce new tasks to the assignee, out loud
            if (!prev && me && m.task.assignee_id === me.id && m.task.issued_by_id !== me.id) {
              const by = stateRef.current.personnel[m.task.issued_by_id]?.callsign ?? "Control";
              const r = m.task.route;
              speak(
                `New task from ${by}. Go to ${m.task.destination.label}.` +
                  (r ? ` ${(r.distance_m / 1000).toFixed(1)} kilometres, about ${Math.max(1, Math.round(r.duration_s / 60))} minutes.` : ""),
              );
            }
            return;
          }
          case "chat":
            return dispatch({ type: "chat", m: m.message });
          case "progress":
            return dispatch({ type: "progress", ref: m.ref, from_id: m.from_id, local: m.from_id === me?.id, p: m.progress });
          case "voice.result": {
            const p = pending.current.get(m.ref);
            pending.current.delete(m.ref);
            if (m.kind === "event" && m.event_id) p?.resolve({ kind: "event", event_id: m.event_id });
            else if (m.kind === "task" && m.task_id) p?.resolve({ kind: "task", task_id: m.task_id });
            return;
          }
        }
      },
    });
    hubRef.current = conn;
    return () => {
      conn.close();
      hubRef.current = null;
    };
  }, [credsKey]);

  const send = useCallback((m: NodeMsg) => hubRef.current?.send(m), []);

  /* ------------------------------ GPS sharing ------------------------------ */
  const meId = state.me?.id;
  useEffect(() => {
    if (!meId || !state.shareLocation) {
      dispatch({ type: "geo", s: "off" });
      return;
    }
    if (!("geolocation" in navigator)) {
      dispatch({ type: "geo", s: "unavailable" });
      return;
    }
    dispatch({ type: "geo", s: "prompt" });
    let last: { p: LngLat; t: number } | null = null;
    let centered = false;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        dispatch({ type: "geo", s: "active" });
        const p: LngLat = [pos.coords.longitude, pos.coords.latitude];
        const now = Date.now();
        const moved = last ? Math.hypot((p[0] - last.p[0]) * 71_000, (p[1] - last.p[1]) * 111_000) : Infinity;
        if (last && moved < 5 && now - last.t < 15_000) return;
        last = { p, t: now };
        hubRef.current?.send({
          t: "position",
          point: p,
          accuracy_m: Math.round(pos.coords.accuracy),
          heading: Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
          speed_mps: Number.isFinite(pos.coords.speed) ? pos.coords.speed : null,
          source: "gps",
        });
        if (!centered) {
          centered = true;
          dispatch({ type: "fly", f: { center: p, zoom: Math.max(stateRef.current.view.zoom, 14) } });
        }
      },
      (err) => {
        // A transient timeout after a good fix shouldn't flip the indicator; permission loss should.
        if (err.code === err.PERMISSION_DENIED) dispatch({ type: "geo", s: "denied" });
        else if (!last || Date.now() - last.t > 60_000) dispatch({ type: "geo", s: "unavailable" });
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [meId, state.shareLocation]);

  /* ----------------------------- auto-dismiss jobs ----------------------------- */
  useEffect(() => {
    const done = Object.values(state.jobs).filter((j) => j.finishedAt);
    if (!done.length) return;
    const t = setTimeout(() => done.forEach((j) => dispatch({ type: "job/remove", id: j.report_id })), 6000);
    return () => clearTimeout(t);
  }, [state.jobs]);

  /* -------------------------------- actions -------------------------------- */
  const submitVoice = useCallback((p: VoiceInput, onRef?: (ref: string) => void) => {
    const ref = `v_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    onRef?.(ref);
    const v = stateRef.current.view;
    return new Promise<VoiceResult>((resolve, reject) => {
      if (!hubRef.current) return reject(new Error("Not connected to the GeoVox hub"));
      pending.current.set(ref, { resolve, reject });
      const view = { bbox: v.bbox, center: v.center };
      const creds = stateRef.current.creds;
      if (p.audio && creds) {
        // Audio goes to the hub → Whisper (GeoVox AI); live captions travel along as the fallback.
        uploadVoice(HUB, creds.token, {
          ref,
          audio: p.audio,
          transcript: p.transcript ?? "",
          language: p.language,
          view,
          duration_s: p.durationS,
          hints: visiblePlaceNames(),
        }).catch(
          (e: Error) => {
            pending.current.delete(ref);
            reject(e);
          },
        );
      } else {
        hubRef.current.send({ t: "voice", ref, transcript: p.transcript ?? "", language: p.language, view, duration_s: p.durationS });
      }
      setTimeout(() => {
        if (pending.current.has(ref)) {
          pending.current.delete(ref);
          reject(new Error("The hub didn’t answer in time"));
        }
      }, 90_000);
    });
  }, []);

  const transcribe = useCallback(async (audio: Blob, language: string) => {
    const c = stateRef.current.creds;
    return c ? transcribeOnHub(HUB, c.token, audio, language) : "";
  }, []);

  const verify = useCallback((id: string, note?: string) => send({ t: "event.verify", id, note }), [send]);
  const reject = useCallback((id: string, note?: string) => send({ t: "event.reject", id, note }), [send]);
  const correct = useCallback(
    (id: string, point: LngLat) => {
      send({ t: "event.correct", id, point });
      dispatch({ type: "correcting", id: null });
    },
    [send],
  );
  const setMyPosition = useCallback(
    (point: LngLat) => {
      send({ t: "position", point, source: "manual", accuracy_m: 25 });
      dispatch({ type: "placingMe", on: false });
    },
    [send],
  );
  const updateTask = useCallback((id: string, status: TaskStatus) => send({ t: "task.update", id, status }), [send]);
  const saveMission = useCallback(
    (d: MissionDraft) =>
      new Promise<string>((resolve, reject) => {
        if (!hubRef.current) return reject(new Error("Not connected to the GeoVox hub"));
        const ref = `m_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        pendingMission.current.set(ref, { resolve, reject });
        hubRef.current.send({ t: "mission.save", ref, mission: d });
        setTimeout(() => {
          if (!pendingMission.current.has(ref)) return;
          pendingMission.current.delete(ref);
          reject(new Error("The hub didn’t answer in time"));
        }, 15_000);
      }),
    [],
  );
  const setMissionStatus = useCallback((id: string, status: MissionStatus) => send({ t: "mission.status", id, status }), [send]);
  const signOut = useCallback(() => {
    const c = stateRef.current.creds;
    if (c) logout(HUB, c.token);
    saveSession("operator", null);
    dispatch({ type: "creds", creds: null });
  }, []);
  const signIn = useCallback((c: Session) => {
    saveSession("operator", c);
    dispatch({ type: "creds", creds: c });
  }, []);

  const value = useMemo(
    () => ({ state, dispatch, send, submitVoice, transcribe, verify, reject, correct, setMyPosition, updateTask, saveMission, setMissionStatus, signOut, signIn }),
    [state, send, submitVoice, transcribe, verify, reject, correct, setMyPosition, updateTask, saveMission, setMissionStatus, signOut, signIn],
  );
  return <GeoVoxContext.Provider value={value}>{children}</GeoVoxContext.Provider>;
}
