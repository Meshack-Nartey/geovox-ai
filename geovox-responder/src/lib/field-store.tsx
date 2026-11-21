"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from "react";
import {
  connectHub,
  loadSession,
  logout,
  normaliseHubUrl,
  saveSession,
  uploadVoice,
  type HubStatus,
  type Session,
} from "@geovox/shared/hub-client";
import type { ChatMessage, HubMsg, Mission, NodeMsg, Person, Task, TaskStatus } from "@geovox/shared/hub-protocol";
import { missionFor } from "@geovox/shared/missions";
import { visiblePlaceNames } from "@geovox/shared/map-hints";
import type { Domain, GeoEvent, LngLat, PipelineProgress } from "@geovox/shared/types";
import type { BaseStyle } from "./mapStyles";

/** A tapped feature from a domain layer (aircraft, vessel, satellite, OSM facility…). */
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

export interface Overlays {
  incidents: boolean;
  team: boolean;
  uncertainty: boolean;
}

const MAP_PREFS = "geovox.mapPrefs";
type MapPrefs = { baseStyle: BaseStyle; overlays: Overlays; domains: Record<Domain, boolean>; threeD: boolean };
const DEFAULT_PREFS: MapPrefs = {
  baseStyle: "streets",
  overlays: { incidents: true, team: true, uncertainty: true },
  domains: { land: false, maritime: false, air: false, space: false, cyber: false, forest: false },
  threeD: false,
};
function loadPrefs(): MapPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(MAP_PREFS) ?? "{}") as Partial<MapPrefs>;
    return { ...DEFAULT_PREFS, ...p, overlays: { ...DEFAULT_PREFS.overlays, ...p.overlays }, domains: { ...DEFAULT_PREFS.domains, ...p.domains } };
  } catch {
    return DEFAULT_PREFS;
  }
}

/** The backend hub (separate deployment). In development: the same host on port 4100. */
export function hubUrl(): string {
  if (process.env.NEXT_PUBLIC_HUB_URL) return normaliseHubUrl(process.env.NEXT_PUBLIC_HUB_URL);
  if (typeof window === "undefined") return "";
  return `${location.protocol}//${location.hostname}:4100`;
}

export type GeoState = "off" | "prompt" | "active" | "denied" | "unavailable";

/** Last visible map area — used to bias geocoding when the device has no GPS fix yet. */
let lastView: { bbox: [number, number, number, number]; center: LngLat } | null = null;
export const setLastView = (v: typeof lastView) => {
  lastView = v;
};
export const ACTIVE: Task["status"][] = ["assigned", "accepted", "en_route"];

interface State {
  session: Session | null;
  hub: HubStatus;
  me: Person | null;
  personnel: Record<string, Person>;
  tasks: Record<string, Task>;
  events: GeoEvent[];
  messages: ChatMessage[];
  /** this unit's own mission (the hub only sends that one) */
  missions: Record<string, Mission>;
  /** bump → the map fits the mission area */
  areaFocus: number;
  unread: number;
  geo: GeoState;
  shareLocation: boolean;
  follow: boolean;
  sheet: "none" | "comms" | "menu" | "mission";
  notice: string | null;
  progress: Record<string, PipelineProgress[]>;
  // map layers (same model as the Operator console)
  baseStyle: BaseStyle;
  overlays: Overlays;
  domains: Record<Domain, boolean>;
  domainStatus: Partial<Record<Domain, DomainStatus>>;
  threeD: boolean;
  inspect: Inspect | null;
  view: { bbox: [number, number, number, number]; center: LngLat; zoom: number };
}

type Action =
  | { type: "session"; s: Session | null }
  | { type: "hub"; s: HubStatus }
  | { type: "welcome"; m: Extract<HubMsg, { t: "welcome" }> }
  | { type: "person"; p: Person }
  | { type: "mission"; m: Mission }
  | { type: "focusArea" }
  | { type: "task"; task: Task }
  | { type: "event"; e: GeoEvent }
  | { type: "chat"; m: ChatMessage }
  | { type: "geo"; s: GeoState }
  | { type: "share"; on: boolean }
  | { type: "follow"; on: boolean }
  | { type: "sheet"; s: State["sheet"] }
  | { type: "notice"; text: string | null }
  | { type: "progress"; ref: string; p: PipelineProgress }
  | { type: "baseStyle"; s: BaseStyle }
  | { type: "overlay"; key: keyof Overlays; on: boolean }
  | { type: "domain"; d: Domain; on: boolean }
  | { type: "domainStatus"; d: Domain; s: DomainStatus }
  | { type: "threeD"; on: boolean }
  | { type: "inspect"; i: Inspect | null }
  | { type: "view"; v: State["view"] };

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "session":
      return { ...s, session: a.s, me: a.s ? s.me : null };
    case "hub":
      return { ...s, hub: a.s };
    case "welcome":
      return {
        ...s,
        me: a.m.self,
        personnel: Object.fromEntries(a.m.personnel.map((p) => [p.id, p])),
        tasks: Object.fromEntries(a.m.tasks.map((t) => [t.id, t])),
        events: a.m.events,
        messages: a.m.messages,
        missions: Object.fromEntries((a.m.missions ?? []).map((m) => [m.id, m])),
      };
    case "mission":
      return { ...s, missions: { ...s.missions, [a.m.id]: a.m } };
    case "focusArea":
      return { ...s, areaFocus: s.areaFocus + 1, follow: false, sheet: "none", domains: s.domains.space ? { ...s.domains, space: false } : s.domains };
    case "person":
      return { ...s, personnel: { ...s.personnel, [a.p.id]: a.p }, me: s.me?.id === a.p.id ? a.p : s.me };
    case "task":
      return { ...s, tasks: { ...s.tasks, [a.task.id]: a.task } };
    case "event":
      return { ...s, events: [a.e, ...s.events.filter((e) => e.id !== a.e.id)] };
    case "chat":
      if (s.messages.some((m) => m.id === a.m.id)) return s;
      return { ...s, messages: [...s.messages, a.m].slice(-300), unread: s.sheet === "comms" || a.m.from_id === s.me?.id ? s.unread : s.unread + 1 };
    case "geo":
      return { ...s, geo: a.s };
    case "share":
      return { ...s, shareLocation: a.on };
    case "follow":
      return { ...s, follow: a.on };
    case "sheet":
      return { ...s, sheet: a.s, unread: a.s === "comms" ? 0 : s.unread };
    case "notice":
      return { ...s, notice: a.text };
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
      return { ...s, inspect: a.i };
    case "view":
      return { ...s, view: a.v };
    case "progress":
      return { ...s, progress: { ...s.progress, [a.ref]: [...(s.progress[a.ref] ?? []), a.p] } };
  }
}

const initial: State = {
  session: null,
  hub: "connecting",
  me: null,
  personnel: {},
  tasks: {},
  events: [],
  messages: [],
  missions: {},
  areaFocus: 0,
  unread: 0,
  geo: "off",
  shareLocation: true,
  follow: true,
  sheet: "none",
  notice: null,
  progress: {},
  ...DEFAULT_PREFS,
  domainStatus: {},
  inspect: null,
  view: { bbox: [2.25, 48.81, 2.45, 48.9], center: [2.3488, 48.8534], zoom: 13 },
};

export type VoiceResult = { kind: "event"; event_id: string } | { kind: "task"; task_id: string };

interface Ctx {
  state: State;
  dispatch: React.Dispatch<Action>;
  send: (m: NodeMsg) => void;
  signIn: (s: Session) => void;
  signOut: () => void;
  /** audio → hub → Whisper (GeoVox AI); transcript = live captions / typed text (fallback) */
  submitVoice: (p: { transcript: string; audio?: Blob; language: string; durationS?: number }, onRef?: (ref: string) => void) => Promise<VoiceResult>;
  updateTask: (id: string, status: TaskStatus) => void;
  myTask: Task | undefined;
  /** planned/active mission this unit belongs to */
  myMission: Mission | null;
}

const C = createContext<Ctx | null>(null);
export const useField = () => {
  const c = useContext(C);
  if (!c) throw new Error("useField outside provider");
  return c;
};

const speak = (text: string) => {
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 1.05;
    window.speechSynthesis.speak(u);
  } catch {}
};

export function FieldProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial, (s) => ({ ...s, ...loadPrefs(), session: loadSession("field") }));
  const ref = useRef(state);
  useEffect(() => {
    ref.current = state;
  });
  const hub = useRef<ReturnType<typeof connectHub> | null>(null);
  const pending = useRef(new Map<string, { resolve: (r: VoiceResult) => void; reject: (e: Error) => void }>());

  const signOut = useCallback(() => {
    const s = ref.current.session;
    if (s) logout(hubUrl(), s.token);
    saveSession("field", null);
    dispatch({ type: "session", s: null });
  }, []);

  /* remember map layer choices on this device */
  useEffect(() => {
    try {
      const p: MapPrefs = { baseStyle: state.baseStyle, overlays: state.overlays, domains: state.domains, threeD: state.threeD };
      localStorage.setItem(MAP_PREFS, JSON.stringify(p));
    } catch {}
  }, [state.baseStyle, state.overlays, state.domains, state.threeD]);

  /* hub connection */
  const token = state.session?.token;
  useEffect(() => {
    if (!token) return;
    const conn = connectHub({
      hubUrl: hubUrl(),
      token,
      onStatus: (s) => dispatch({ type: "hub", s }),
      onMessage: (m) => {
        const me = ref.current.me;
        switch (m.t) {
          case "welcome":
            return dispatch({ type: "welcome", m });
          case "error":
            if (m.ref) {
              pending.current.get(m.ref)?.reject(new Error(m.message));
              pending.current.delete(m.ref);
            } else dispatch({ type: "notice", text: m.message });
            if (m.fatal) {
              saveSession("field", null);
              dispatch({ type: "session", s: null });
              dispatch({ type: "notice", text: m.message });
            }
            return;
          case "person":
            return dispatch({ type: "person", p: m.person });
          case "mission": {
            const prev = ref.current.missions[m.mission.id];
            dispatch({ type: "mission", m: m.mission });
            if (!me || !m.mission.member_ids.includes(me.id)) return;
            const nowOut = m.mission.status === "active" && m.mission.outside_ids.includes(me.id);
            const wasOut = !!prev && prev.status === "active" && prev.outside_ids.includes(me.id);
            if (nowOut && !wasOut) {
              navigator.vibrate?.([300, 120, 300, 120, 300]);
              speak(`Warning. You have left the mission area, ${m.mission.area?.label ?? ""}.`);
            } else if (!nowOut && wasOut) speak("You are back inside the mission area.");
            if (prev && prev.status !== m.mission.status) {
              if (m.mission.status === "active") speak(`Mission ${m.mission.name} is now active.`);
              navigator.vibrate?.(150);
            }
            return;
          }
          case "event":
            return dispatch({ type: "event", e: m.event });
          case "task": {
            const isNew = !ref.current.tasks[m.task.id];
            dispatch({ type: "task", task: m.task });
            if (isNew && me && m.task.assignee_id === me.id && m.task.issued_by_id !== me.id) {
              const by = ref.current.personnel[m.task.issued_by_id]?.callsign ?? "Control";
              const r = m.task.route;
              speak(`New task from ${by}. Go to ${m.task.destination.label}.${r ? ` ${(r.distance_m / 1000).toFixed(1)} kilometres, about ${Math.max(1, Math.round(r.duration_s / 60))} minutes.` : ""}`);
              navigator.vibrate?.([200, 100, 200]);
              dispatch({ type: "follow", on: true });
            }
            return;
          }
          case "chat":
            if (m.message.from_id !== me?.id && m.message.kind !== "voice") navigator.vibrate?.(80);
            return dispatch({ type: "chat", m: m.message });
          case "progress":
            if (m.from_id === me?.id) dispatch({ type: "progress", ref: m.ref, p: m.progress });
            return;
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
    hub.current = conn;
    return () => {
      conn.close();
      hub.current = null;
    };
  }, [token]);

  /* GPS → hub */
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
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        dispatch({ type: "geo", s: "active" });
        const p: LngLat = [pos.coords.longitude, pos.coords.latitude];
        const now = Date.now();
        const moved = last ? Math.hypot((p[0] - last.p[0]) * 71_000, (p[1] - last.p[1]) * 111_000) : Infinity;
        if (last && moved < 4 && now - last.t < 10_000) return;
        last = { p, t: now };
        hub.current?.send({
          t: "position",
          point: p,
          accuracy_m: Math.round(pos.coords.accuracy),
          heading: Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
          speed_mps: Number.isFinite(pos.coords.speed) ? pos.coords.speed : null,
          source: "gps",
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) dispatch({ type: "geo", s: "denied" });
        else if (!last || Date.now() - last.t > 60_000) dispatch({ type: "geo", s: "unavailable" });
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [meId, state.shareLocation]);

  /* Keep the screen awake while on duty */
  useEffect(() => {
    if (!meId) return;
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    const acquire = () => nav.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    acquire();
    const onVis = () => document.visibilityState === "visible" && acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      lock?.release().catch(() => {});
    };
  }, [meId]);

  const send = useCallback((m: NodeMsg) => hub.current?.send(m), []);
  const signIn = useCallback((s: Session) => {
    saveSession("field", s);
    dispatch({ type: "session", s });
    dispatch({ type: "notice", text: null });
  }, []);

  const submitVoice = useCallback((p: { transcript: string; audio?: Blob; language: string; durationS?: number }, onRef?: (ref: string) => void) => {
    const r = `f_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    onRef?.(r);
    const me = ref.current.me;
    const c: LngLat | undefined = me?.position?.point;
    const view: { bbox: [number, number, number, number]; center: LngLat } = c
      ? { bbox: [c[0] - 0.05, c[1] - 0.04, c[0] + 0.05, c[1] + 0.04], center: c }
      : (lastView ?? { bbox: [2.25, 48.81, 2.45, 48.9], center: [2.3488, 48.8534] });
    return new Promise<VoiceResult>((resolve, reject) => {
      if (!hub.current) return reject(new Error("Not connected to the hub"));
      pending.current.set(r, { resolve, reject });
      const s = ref.current.session;
      if (p.audio && s) {
        uploadVoice(hubUrl(), s.token, {
          ref: r,
          audio: p.audio,
          transcript: p.transcript,
          language: p.language,
          view,
          duration_s: p.durationS,
          hints: visiblePlaceNames(),
        }).catch((e: Error) => {
          pending.current.delete(r);
          reject(e);
        });
      } else {
        hub.current.send({ t: "voice", ref: r, transcript: p.transcript, language: p.language, duration_s: p.durationS, view });
      }
      setTimeout(() => {
        if (pending.current.delete(r)) reject(new Error("The hub didn’t answer in time"));
      }, 90_000);
    });
  }, []);

  const updateTask = useCallback((id: string, status: TaskStatus) => send({ t: "task.update", id, status }), [send]);

  const myTask = useMemo(
    () =>
      Object.values(state.tasks)
        .filter((t) => t.assignee_id === state.me?.id && ACTIVE.includes(t.status))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))[0],
    [state.tasks, state.me?.id],
  );

  const myMission = useMemo(() => missionFor(state.missions, state.me?.id), [state.missions, state.me?.id]);

  const value = useMemo(
    () => ({ state, dispatch, send, signIn, signOut, submitVoice, updateTask, myTask, myMission }),
    [state, send, signIn, signOut, submitVoice, updateTask, myTask, myMission],
  );
  return <C.Provider value={value}>{children}</C.Provider>;
}
