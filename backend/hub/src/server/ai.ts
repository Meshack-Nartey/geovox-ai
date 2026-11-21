/**
 * GeoVox AI integration (server only) — the Python services in this repo:
 *   services/speech   Whisper (faster-whisper)       → speech-to-text
 *   services/semantic Mistral via Ollama              → incident / command extraction
 * reached through services/gateway (GEOVOX_AI_URL, default http://127.0.0.1:8000):
 *   GET  /v1/status       per-component health
 *   POST /v1/transcribe   multipart: file, language?, prompt?
 *   POST /v1/incident     {text, language?, callsigns[]}
 *
 * Every call degrades gracefully: if a component is down the hub falls back to
 * browser captions / Mistral API / rule-based extraction.
 */
import type { Domain, EventCategory, Severity } from "@geovox/shared/types";
import type { Extraction, PlaceCandidate, Relation } from "@/lib/pipeline/extract";

const BASE = (process.env.GEOVOX_AI_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
const DISABLED = !BASE || BASE === "off";

export interface AiStatus {
  url: string | null;
  speech: { model: string; device: string; compute_type?: string } | null;
  semantic: { model: string; provider?: string } | null;
  checked_at: number;
}

let status: AiStatus = { url: DISABLED ? null : BASE, speech: null, semantic: null, checked_at: 0 };
let probing: Promise<AiStatus> | null = null;

/** Human label for the active speech engine: "Whisper base (cpu)" or "whisper-large-v3-turbo (Groq)". */
export function speechLabel(s: NonNullable<AiStatus["speech"]>): string {
  return s.model.includes("(") ? s.model : `Whisper ${s.model} (${s.device})`;
}

/** Per-component availability, cached for 15 s (re-probed sooner after a failure). */
export function aiStatus(force = false): Promise<AiStatus> {
  if (DISABLED) return Promise.resolve(status);
  const fresh = Date.now() - status.checked_at < 15_000;
  if (fresh && !force) return Promise.resolve(status);
  probing ??= fetch(`${BASE}/v1/status`, { signal: AbortSignal.timeout(4000) })
    .then((r) => (r.ok ? (r.json() as Promise<{ speech: AiStatus["speech"]; semantic: AiStatus["semantic"] }>) : null))
    .catch(() => null)
    .then((j) => {
      const was = `${!!status.speech}${!!status.semantic}`;
      status = { url: BASE, speech: j?.speech ?? null, semantic: j?.semantic ?? null, checked_at: Date.now() };
      const now = `${!!status.speech}${!!status.semantic}`;
      if (was !== now)
        console.log(
          `[hub] GeoVox AI @ ${BASE}: speech ${status.speech ? `✓ ${speechLabel(status.speech)}` : "✗"} · semantic ${status.semantic ? `✓ ${status.semantic.model}` : "✗"}`,
        );
      return status;
    })
    .finally(() => (probing = null));
  return probing;
}

const markDown = (part: "speech" | "semantic") => {
  status = { ...status, [part]: null, checked_at: Date.now() - 10_000 }; // re-probe in ~5 s
};

/* ------------------------------- speech ------------------------------- */

export interface Transcript {
  text: string;
  language: string;
  model: string;
  inference_time: number;
  audio_duration: number;
}

export async function whisperTranscribe(audio: Blob, filename: string, language?: string, prompt?: string): Promise<Transcript | null> {
  const s = await aiStatus();
  if (!s.speech) return null;
  const fd = new FormData();
  fd.append("file", audio, filename);
  if (language) fd.append("language", language.slice(0, 2));
  if (prompt) fd.append("prompt", prompt.slice(0, 480));
  try {
    const r = await fetch(`${BASE}/v1/transcribe`, { method: "POST", body: fd, signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(`gateway ${r.status}: ${(await r.text()).slice(0, 160)}`);
    const j = (await r.json()) as Transcript;
    return { ...j, text: j.text.trim() };
  } catch (e) {
    console.warn("[hub] Whisper transcription failed:", (e as Error).message);
    markDown("speech");
    return null;
  }
}

/* ------------------------------ semantic ------------------------------ */

const DOMAINS: Domain[] = ["land", "maritime", "air", "space", "cyber", "forest"];
const CATS: EventCategory[] = ["flooding", "blockage", "fire", "medical", "infrastructure", "shelter", "hazard", "sighting", "maritime", "aviation", "cyber"];

export interface AiIncident {
  intent: "report" | "command" | "other";
  category: EventCategory | "unknown";
  /** operational environment (absent from older semantic services) */
  domain?: Domain;
  severity: Severity;
  relation: Relation;
  places: { text: string; kind: "named" | "generic"; road: boolean; normalized?: string | null }[];
  assignee_callsign: string | null;
  hedged: boolean;
  summary: string;
  translation_en: string | null;
  requires_clarification: boolean;
  model: string;
  inference_time: number;
}

export async function aiIncident(text: string, language: string, callsigns: string[]): Promise<AiIncident | null> {
  const s = await aiStatus();
  if (!s.semantic) return null;
  try {
    const r = await fetch(`${BASE}/v1/incident`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language, callsigns }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!r.ok) throw new Error(`gateway ${r.status}`);
    const j = (await r.json()) as { result: Omit<AiIncident, "model" | "inference_time">; model: string; inference_time: number };
    return { ...j.result, model: j.model, inference_time: j.inference_time };
  } catch (e) {
    console.warn("[hub] semantic extraction failed:", (e as Error).message);
    markDown("semantic");
    return null;
  }
}

export interface AiRepair {
  text: string;
  changed: boolean;
  model: string;
}

/**
 * Fix speech-recognition errors in a transcript (misheard command words and place names).
 * Best effort: returns null when the semantic service is down or too old to offer /v1/repair,
 * and never marks the service down, so incident extraction is unaffected.
 */
export async function aiRepair(
  text: string,
  language: string,
  callsigns: string[],
  places: string[],
  /** what the browser's own live captions heard: a second opinion that makes different mistakes */
  alternative?: string,
): Promise<AiRepair | null> {
  const s = await aiStatus();
  if (!s.semantic) return null;
  try {
    const r = await fetch(`${BASE}/v1/repair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, language, callsigns: callsigns.slice(0, 50), places: places.slice(0, 40), alternative: alternative?.slice(0, 2000) || null }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!r.ok) throw new Error(`gateway ${r.status}`);
    const j = (await r.json()) as AiRepair;
    return typeof j.text === "string" && j.text.trim() ? j : null;
  } catch (e) {
    console.warn("[hub] transcript repair skipped:", (e as Error).message);
    return null;
  }
}

/** Map the semantic service's result onto the pipeline's extraction (places → exact spans). */
export function aiToExtraction(ai: AiIncident, text: string): Partial<Extraction> & { translation?: string } {
  const lower = text.toLowerCase();
  const places: PlaceCandidate[] = [];
  let from = 0;
  for (const p of ai.places) {
    const needle = p.text.toLowerCase();
    let idx = lower.indexOf(needle, from);
    if (idx < 0) idx = lower.indexOf(needle);
    if (idx < 0) continue;
    from = idx + needle.length;
    places.push({
      text: text.slice(idx, idx + p.text.length),
      start: idx,
      end: idx + p.text.length,
      kind: p.kind,
      query: p.kind === "generic" ? p.text.replace(/^(the|a|an|le|la|les|der|die|das)\s+/i, "") : p.normalized?.trim() || p.text,
      roadLike: p.road,
      ...(p.kind === "named" && p.normalized?.trim() ? { normalized: true } : {}),
    });
  }
  const known = CATS.includes(ai.category as EventCategory);
  const domain = ai.domain && DOMAINS.includes(ai.domain) ? ai.domain : undefined;
  return {
    ...(known ? { category: ai.category as EventCategory, intentKnown: true } : {}),
    ...(domain ? { domain } : {}),
    severity: ai.severity,
    relation: ai.relation,
    hedged: ai.hedged,
    ...(places.length ? { places } : {}),
    ...(ai.translation_en ? { translation: ai.translation_en } : {}),
  };
}
