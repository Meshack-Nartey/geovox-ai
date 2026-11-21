/**
 * Hub REST API under /hub/api. Two separate sign-ins:
 *
 *   POST /auth/operator/login   {username, password}   → {token, person, app:"operator"}   (Operator console)
 *   POST /auth/field/login      {login, pin}           → {token, person, app:"field"}      (Field app)
 *   POST /auth/logout           (auth)
 *   GET  /auth/me               (auth)                  → {person, app}
 *
 *   GET  /personnel             (auth)                  → Person[]
 *   POST /personnel             (operator)  {name, callsign, unit?}        → {person, pin}  one-time PIN
 *   POST /personnel/:id/pin     (operator)                                  → {pin}          reset PIN
 *   POST /personnel/:id/active  (operator)  {active:boolean}
 *   POST /operators             (admin)     {username, password, name, callsign, unit?, is_admin?}
 *   GET  /events                (auth)
 *   POST /voice                 (auth, multipart: audio?, transcript?, language, ref, view, duration_s)
 *                                → 202 {ref}; progress + result arrive over the WebSocket (Whisper via GeoVox AI)
 *   POST /transcribe            (auth, multipart audio)  [Mistral Voxtral, needs MISTRAL_API_KEY]
 *   GET  /health
 *
 * Auth header: `Authorization: Bearer <session token>`.
 * Cross-origin callers (operator console, responder app) must be in GEOVOX_ALLOWED_ORIGINS.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { CreateFieldRequest, CreateOperatorRequest, FieldLoginRequest, LoginResponse, OperatorLoginRequest } from "@geovox/shared/hub-protocol";
import { mistralEnabled, voxtralTranscribe } from "@/server/mistral";
import * as db from "./db";
import { aiStatus, speechLabel } from "@/server/ai";
import { kick, listPersonnel, refreshPerson, stats, visibleEvents, visiblePersonnel, voiceUpload } from "./hub";

const MAX_BODY = 12 * 1024 * 1024;
const CALLSIGN_RE = /^[A-Z0-9][A-Z0-9 -]{1,19}$/;
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/i;

/* ---------------------------------- CORS ---------------------------------- */

const ALLOWED = (process.env.GEOVOX_ALLOWED_ORIGINS || "http://localhost:3000,https://localhost:3000,http://localhost:3001,https://localhost:3001")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const dev = process.env.NODE_ENV !== "production";

/** Frontend origins allowed to call the hub (operator console, responder). In dev, any host on their ports (LAN phones). */
export function originAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true; // same-origin navigations / non-browser clients
  try {
    const o = new URL(origin);
    if (host && o.host === host) return true; // same origin
    if (ALLOWED.includes(origin)) return true;
    if (dev && [process.env.OPERATOR_PORT || "3000", process.env.FIELD_PORT || "3001"].includes(o.port)) return true;
  } catch {}
  return false;
}

function cors(req: IncomingMessage, res: ServerResponse): boolean {
  const origin = req.headers.origin;
  if (!originAllowed(origin, req.headers.host)) return false;
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Max-Age", "600");
  }
  return true;
}

/* --------------------------------- helpers -------------------------------- */

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const ch of req) {
    size += (ch as Buffer).length;
    if (size > MAX_BODY) throw new Error("body too large");
    chunks.push(ch as Buffer);
  }
  return Buffer.concat(chunks);
}
const readJson = async <T>(req: IncomingMessage) => JSON.parse((await readBody(req)).toString() || "{}") as Partial<T>;

const bearer = (req: IncomingMessage) => /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? null;
function session(req: IncomingMessage) {
  const t = bearer(req);
  return t ? db.getSession(t) : null;
}

// Simple login throttle: 8 attempts / 5 min per IP+login
const attempts = new Map<string, { n: number; until: number }>();
function throttled(key: string): boolean {
  const now = Date.now();
  const a = attempts.get(key);
  if (!a || a.until < now) {
    attempts.set(key, { n: 1, until: now + 5 * 60_000 });
    return false;
  }
  a.n++;
  return a.n > 8;
}

/* ---------------------------------- routes --------------------------------- */

export async function handleRest(req: IncomingMessage, res: ServerResponse) {
  if (!cors(req, res)) return json(res, 403, { error: "Origin not allowed" });
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }
  const url = new URL(req.url ?? "/", "http://hub");
  const route = url.pathname.replace(/^\/hub\/api/, "");
  const ip = req.socket.remoteAddress ?? "?";

  try {
    if (req.method === "GET" && route === "/health") {
      const ai = await aiStatus();
      return json(res, 200, {
        ok: true,
        ...stats(),
        ai: {
          url: ai.url,
          speech: ai.speech ? speechLabel(ai.speech) : null,
          semantic: ai.semantic ? ai.semantic.model : null,
        },
        fallback: { speech: "browser captions", language: mistralEnabled() ? "Mistral API" : "rules" },
      });
    }

    /* ----------------------------- sign-in ----------------------------- */
    if (req.method === "POST" && route === "/auth/operator/login") {
      const b = await readJson<OperatorLoginRequest>(req);
      const username = String(b.username ?? "").trim();
      if (throttled(`op:${ip}:${username}`)) return json(res, 429, { error: "Too many attempts — wait a few minutes" });
      const row = db.verifyOperator(username, String(b.password ?? ""));
      if (!row) return json(res, 401, { error: "Wrong username or password" });
      const token = db.createSession(row.id, "operator");
      const body: LoginResponse = { token, person: refreshPerson(row.id)!, app: "operator" };
      return json(res, 200, body);
    }
    if (req.method === "POST" && route === "/auth/field/login") {
      const b = await readJson<FieldLoginRequest>(req);
      const login = String(b.login ?? "").trim();
      if (throttled(`field:${ip}:${login.toUpperCase()}`)) return json(res, 429, { error: "Too many attempts — wait a few minutes" });
      const row = db.verifyField(login, String(b.pin ?? "").trim());
      if (!row) return json(res, 401, { error: "Wrong ID/callsign or PIN — ask your operator to check or reset it" });
      const token = db.createSession(row.id, "field");
      const body: LoginResponse = { token, person: refreshPerson(row.id)!, app: "field" };
      return json(res, 200, body);
    }

    const s = session(req);
    if (!s) return json(res, 401, { error: "Not signed in" });
    const me = s.person;
    const isOperator = s.app === "operator" && me.role === "operator";

    if (req.method === "POST" && route === "/auth/logout") {
      db.deleteSession(bearer(req)!);
      return json(res, 200, { ok: true });
    }
    if (req.method === "GET" && route === "/auth/me") return json(res, 200, { person: refreshPerson(me.id), app: s.app });
    if (req.method === "GET" && route === "/personnel") return json(res, 200, isOperator ? listPersonnel() : visiblePersonnel(me.id, s.app));
    if (req.method === "GET" && route === "/events") return json(res, 200, visibleEvents(me.id, s.app));

    /* ------------------------- personnel admin ------------------------- */
    if (req.method === "POST" && route === "/personnel") {
      if (!isOperator) return json(res, 403, { error: "Operators only" });
      const b = await readJson<CreateFieldRequest>(req);
      const name = String(b.name ?? "").trim().slice(0, 60);
      const callsign = String(b.callsign ?? "").trim().toUpperCase();
      if (!name) return json(res, 400, { error: "Name is required" });
      if (!CALLSIGN_RE.test(callsign)) return json(res, 400, { error: "Callsign: 2–20 letters, digits, spaces or dashes (e.g. BRAVO-4)" });
      if (db.callsignTaken(callsign)) return json(res, 409, { error: `${callsign} is already registered` });
      const out = db.createFieldPerson({ name, callsign, unit: String(b.unit ?? "").trim().slice(0, 60) || undefined, created_by: me.id });
      refreshPerson(out.person.id, true);
      console.log(`[hub] ${me.callsign} registered ${callsign} as ${out.person.id}`);
      return json(res, 201, out);
    }
    const pinM = /^\/personnel\/([A-Z0-9-]+)\/pin$/.exec(route);
    if (req.method === "POST" && pinM) {
      if (!isOperator) return json(res, 403, { error: "Operators only" });
      const pin = db.resetPin(pinM[1]);
      if (!pin) return json(res, 404, { error: "Unknown field responder" });
      kick(pinM[1], "Your PIN was reset — sign in again");
      return json(res, 200, { pin });
    }
    const actM = /^\/personnel\/([A-Z0-9-]+)\/active$/.exec(route);
    if (req.method === "POST" && actM) {
      if (!isOperator) return json(res, 403, { error: "Operators only" });
      if (actM[1] === me.id) return json(res, 400, { error: "You can’t deactivate yourself" });
      const b = await readJson<{ active: boolean }>(req);
      db.setActive(actM[1], !!b.active);
      if (!b.active) kick(actM[1], "Your access was revoked by an operator");
      return json(res, 200, { person: refreshPerson(actM[1], true) });
    }
    if (req.method === "POST" && route === "/operators") {
      if (!isOperator || !me.is_admin) return json(res, 403, { error: "Admins only" });
      const b = await readJson<CreateOperatorRequest>(req);
      const username = String(b.username ?? "").trim();
      const password = String(b.password ?? "");
      const callsign = String(b.callsign ?? "").trim().toUpperCase();
      const name = String(b.name ?? "").trim().slice(0, 60);
      if (!USERNAME_RE.test(username)) return json(res, 400, { error: "Username: 3–32 letters, digits, . _ -" });
      if (password.length < 10) return json(res, 400, { error: "Password must be at least 10 characters" });
      if (!name || !CALLSIGN_RE.test(callsign)) return json(res, 400, { error: "Name and a valid callsign are required" });
      if (db.usernameTaken(username)) return json(res, 409, { error: "Username already exists" });
      if (db.callsignTaken(callsign)) return json(res, 409, { error: `${callsign} is already registered` });
      const person = db.createOperator({ username, password, name, callsign, unit: b.unit, is_admin: !!b.is_admin, created_by: me.id });
      refreshPerson(person.id, true);
      return json(res, 201, { person });
    }

    if (req.method === "POST" && route === "/voice") {
      const body = await readBody(req);
      const form = await new Request("http://hub/x", {
        method: "POST",
        headers: { "content-type": req.headers["content-type"] ?? "" },
        body: new Uint8Array(body),
      }).formData();
      const ref = String(form.get("ref") ?? "").slice(0, 64);
      if (!/^[\w-]{4,64}$/.test(ref)) return json(res, 400, { error: "ref required" });
      let view: { bbox: [number, number, number, number]; center: [number, number] };
      try {
        view = JSON.parse(String(form.get("view") ?? ""));
        if (view.bbox.length !== 4 || view.center.length !== 2 || ![...view.bbox, ...view.center].every(Number.isFinite)) throw 0;
      } catch {
        return json(res, 400, { error: "view {bbox, center} required" });
      }
      const audio = form.get("audio");
      const transcript = String(form.get("transcript") ?? "");
      if (!(audio instanceof Blob) && !transcript.trim()) return json(res, 400, { error: "audio or transcript required" });
      let hints: string[] = [];
      try {
        const raw = JSON.parse(String(form.get("hints") ?? "[]"));
        if (Array.isArray(raw))
          hints = raw
            .filter((h): h is string => typeof h === "string")
            .map((h) => h.replace(/[\u0000-\u001f]/g, "").trim())
            .filter((h) => h.length >= 2 && h.length <= 60)
            .slice(0, 60);
      } catch {}
      voiceUpload(me.id, s.app, {
        ref,
        hints,
        transcript,
        language: String(form.get("language") ?? "en").slice(0, 16),
        view,
        duration_s: Number(form.get("duration_s")) || undefined,
        audio: audio instanceof Blob && audio.size > 0 ? { blob: audio, filename: (audio as File).name || "report.webm" } : undefined,
      });
      return json(res, 202, { ref });
    }

    if (req.method === "POST" && route === "/transcribe") {
      if (!mistralEnabled()) return json(res, 501, { error: "No server speech-to-text configured (set MISTRAL_API_KEY)" });
      const body = await readBody(req);
      const form = await new Request("http://hub/x", {
        method: "POST",
        headers: { "content-type": req.headers["content-type"] ?? "" },
        body: new Uint8Array(body),
      }).formData();
      const audio = form.get("audio");
      if (!(audio instanceof Blob)) return json(res, 400, { error: "audio required" });
      return json(res, 200, { transcript: await voxtralTranscribe(audio, String(form.get("language") ?? "")) });
    }

    return json(res, 404, { error: "not found" });
  } catch (e) {
    return json(res, 500, { error: (e as Error).message });
  }
}

/** Create the first admin operator if none exists (from env, or a generated password printed once). */
export function ensureAdmin() {
  if (db.operatorCount() > 0) return;
  const username = process.env.GEOVOX_ADMIN_USER || "admin";
  const generated = !process.env.GEOVOX_ADMIN_PASSWORD;
  const password = process.env.GEOVOX_ADMIN_PASSWORD || db.newPin() + db.newPin();
  db.createOperator({
    username,
    password,
    name: process.env.GEOVOX_ADMIN_NAME || "Duty officer",
    callsign: (process.env.GEOVOX_ADMIN_CALLSIGN || "OPS-1").toUpperCase(),
    is_admin: true,
  });
  console.log(`\n  [hub] created admin operator "${username}"${generated ? ` with password ${password}  ← shown once; set GEOVOX_ADMIN_PASSWORD to choose it` : ""}\n`);
}
