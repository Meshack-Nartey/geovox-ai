/**
 * Browser client for the GeoVox Hub — used by both the Operator console (same origin as the hub)
 * and the Field app (separate deployment; pass the hub's URL).
 */
import {
  HUB_API,
  HUB_WS_PATH,
  type CreateFieldRequest,
  type CreateFieldResponse,
  type HubMsg,
  type LoginResponse,
  type NodeMsg,
  type Person,
} from "./hub-protocol";

export type AppKind = "operator" | "field";

export interface Session {
  token: string;
  person: Person;
  app: AppKind;
}

const key = (app: AppKind) => `geovox.session.${app}`;

export function loadSession(app: AppKind): Session | null {
  try {
    const raw = localStorage.getItem(key(app));
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(app: AppKind, s: Session | null) {
  try {
    if (s) localStorage.setItem(key(app), JSON.stringify(s));
    else localStorage.removeItem(key(app));
  } catch {}
}

/** "" = same origin (operator console). */
export const normaliseHubUrl = (u: string | undefined) => (u ?? "").replace(/\/$/, "");

async function call<T>(hubUrl: string, path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const res = await fetch(`${hubUrl}${HUB_API}${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  }).catch(() => {
    throw new Error("Can’t reach the GeoVox hub — check the network");
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Hub error ${res.status}`);
  return body;
}

export const loginOperator = (hubUrl: string, username: string, password: string) =>
  call<LoginResponse>(hubUrl, "/auth/operator/login", { body: { username, password } });

export const loginField = (hubUrl: string, login: string, pin: string) => call<LoginResponse>(hubUrl, "/auth/field/login", { body: { login, pin } });

export const logout = (hubUrl: string, token: string) => call<{ ok: boolean }>(hubUrl, "/auth/logout", { method: "POST", token }).catch(() => null);

export const createFieldPerson = (hubUrl: string, token: string, req: CreateFieldRequest) =>
  call<CreateFieldResponse>(hubUrl, "/personnel", { body: req, token });

export const resetPin = (hubUrl: string, token: string, id: string) => call<{ pin: string }>(hubUrl, `/personnel/${id}/pin`, { method: "POST", token });

export const setActive = (hubUrl: string, token: string, id: string, active: boolean) =>
  call<{ person: Person }>(hubUrl, `/personnel/${id}/active`, { body: { active }, token });

/** Hub + AI engine status (public). */
export interface HubHealth {
  ok: boolean;
  online: number;
  ai: { url: string | null; speech: string | null; semantic: string | null };
  fallback: { speech: string; language: string };
}
export async function hubHealth(hubUrl: string): Promise<HubHealth | null> {
  try {
    const r = await fetch(`${hubUrl}${HUB_API}/health`, { signal: AbortSignal.timeout(6000) });
    return r.ok ? ((await r.json()) as HubHealth) : null;
  } catch {
    return null;
  }
}

/**
 * Send a voice report/command to the hub. Audio is transcribed server-side by Whisper (GeoVox AI);
 * `transcript` (browser live captions or typed text) is the fallback. Progress and the result
 * arrive over the WebSocket under the same `ref`.
 */
export async function uploadVoice(
  hubUrl: string,
  token: string,
  p: {
    ref: string;
    audio?: Blob;
    transcript: string;
    language: string;
    view: { bbox: number[]; center: number[] };
    duration_s?: number;
    /** place names visible on the user's map — spelling hints for Whisper */
    hints?: string[];
  },
): Promise<void> {
  const fd = new FormData();
  fd.append("ref", p.ref);
  fd.append("transcript", p.transcript);
  fd.append("language", p.language);
  fd.append("view", JSON.stringify(p.view));
  if (p.duration_s) fd.append("duration_s", String(p.duration_s));
  if (p.hints?.length) fd.append("hints", JSON.stringify(p.hints.slice(0, 60)));
  if (p.audio && p.audio.size > 0) {
    const ext = p.audio.type.includes("mp4") ? "m4a" : p.audio.type.includes("ogg") ? "ogg" : "webm";
    fd.append("audio", p.audio, `report.${ext}`);
  }
  const res = await fetch(`${hubUrl}${HUB_API}/voice`, { method: "POST", body: fd, headers: { Authorization: `Bearer ${token}` } }).catch(() => {
    throw new Error("Can’t reach the GeoVox hub — check the network");
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `Hub error ${res.status}`);
}

export async function transcribeOnHub(hubUrl: string, token: string, audio: Blob, language: string): Promise<string> {
  const fd = new FormData();
  fd.append("audio", audio, "report.webm");
  fd.append("language", language);
  const res = await fetch(`${hubUrl}${HUB_API}/transcribe`, { method: "POST", body: fd, headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (!res?.ok) return "";
  return ((await res.json()) as { transcript?: string }).transcript?.trim() ?? "";
}

export type HubStatus = "connecting" | "online" | "offline";

function wsUrl(hubUrl: string) {
  if (!hubUrl) return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${HUB_WS_PATH}`;
  const u = new URL(hubUrl);
  return `${u.protocol === "https:" ? "wss" : "ws"}://${u.host}${HUB_WS_PATH}`;
}

/** Reconnecting WebSocket to the hub. */
export function connectHub(opts: { hubUrl: string; token: string; onMessage: (m: HubMsg) => void; onStatus: (s: HubStatus) => void }) {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ping: ReturnType<typeof setInterval> | undefined;
  const queue: NodeMsg[] = [];

  const open = () => {
    opts.onStatus("connecting");
    ws = new WebSocket(wsUrl(opts.hubUrl));
    ws.onopen = () => {
      retry = 0;
      ws!.send(JSON.stringify({ t: "hello", token: opts.token } satisfies NodeMsg));
      while (queue.length) ws!.send(JSON.stringify(queue.shift()));
      ping = setInterval(() => ws?.readyState === 1 && ws.send(JSON.stringify({ t: "ping" })), 20_000);
    };
    ws.onmessage = (ev) => {
      try {
        const m = JSON.parse(ev.data) as HubMsg;
        if (m.t === "welcome") opts.onStatus("online");
        if (m.t === "error" && m.fatal) closed = true; // don't reconnect with a revoked session
        opts.onMessage(m);
      } catch (err) {
        console.warn("[geovox] bad hub message", err);
      }
    };
    ws.onclose = () => {
      clearInterval(ping);
      if (closed) return;
      opts.onStatus("offline");
      timer = setTimeout(open, Math.min(10_000, 800 * 2 ** retry++));
    };
    ws.onerror = () => ws?.close();
  };
  open();

  return {
    send(m: NodeMsg) {
      if (ws?.readyState === 1) ws.send(JSON.stringify(m));
      else if (m.t !== "position") queue.push(m); // positions are perishable
    },
    close() {
      closed = true;
      clearTimeout(timer);
      clearInterval(ping);
      ws?.close();
    },
  };
}
