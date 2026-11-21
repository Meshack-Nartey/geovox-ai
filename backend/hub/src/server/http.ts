/**
 * Shared outbound-HTTP helpers for the GeoVox data gateway (server only).
 * - identifies the app with a User-Agent (required by OSM usage policies)
 * - memory cache + optional on-disk cache (survives dev-server restarts)
 * - per-host throttle (Nominatim: max 1 req/s)
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const USER_AGENT = process.env.GEOVOX_USER_AGENT || "GeoVox/0.1 (EDTH Paris hackathon prototype)";

type Entry = { exp: number; value: unknown };
const mem = new Map<string, Entry>();
const inflight = new Map<string, Promise<unknown>>();
const CACHE_DIR = path.join(process.env.GEOVOX_DATA_DIR || path.resolve(__dirname, "../../../data"), "cache");

export const hash = (s: string) => createHash("sha1").update(s).digest("hex").slice(0, 20);

/** Memoise an async producer by key, with TTL. `disk` persists JSON across restarts. */
export async function cached<T>(
  key: string,
  ttlMs: number,
  produce: () => Promise<T>,
  opts: { disk?: boolean } = {},
): Promise<T> {
  const now = Date.now();
  const hit = mem.get(key);
  if (hit && hit.exp > now) return hit.value as T;

  if (opts.disk) {
    try {
      const raw = JSON.parse(await readFile(path.join(CACHE_DIR, `${hash(key)}.json`), "utf8")) as Entry;
      if (raw.exp > now) {
        mem.set(key, raw);
        return raw.value as T;
      }
    } catch {}
  }

  const running = inflight.get(key);
  if (running) return running as Promise<T>;

  const p = produce()
    .then(async (value) => {
      const entry = { exp: Date.now() + ttlMs, value };
      mem.set(key, entry);
      if (mem.size > 2000) mem.delete(mem.keys().next().value!);
      if (opts.disk) {
        await mkdir(CACHE_DIR, { recursive: true }).catch(() => {});
        await writeFile(path.join(CACHE_DIR, `${hash(key)}.json`), JSON.stringify(entry)).catch(() => {});
      }
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

/** Serialise calls per lane so they are at least `minGapMs` apart. */
const lanes = new Map<string, Promise<void>>();
export function throttle<T>(lane: string, minGapMs: number, fn: () => Promise<T>): Promise<T> {
  const prev = lanes.get(lane) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  lanes.set(lane, prev.then(() => gate));
  return prev.then(async () => {
    try {
      return await fn();
    } finally {
      setTimeout(release, minGapMs);
    }
  });
}

export class UpstreamError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

export async function fetchJson<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 15_000, ...rest } = init;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...rest,
      signal: ctrl.signal,
      headers: { "User-Agent": USER_AGENT, Accept: "application/json", ...(rest.headers ?? {}) },
    });
    if (!res.ok) throw new UpstreamError(`${new URL(url).host} responded ${res.status}`, res.status);
    return (await res.json()) as T;
  } catch (err) {
    if (err instanceof UpstreamError) throw err;
    const msg = (err as Error).name === "AbortError" ? `timed out after ${timeoutMs / 1000}s` : (err as Error).message;
    throw new UpstreamError(`${new URL(url).host}: ${msg}`, 504);
  } finally {
    clearTimeout(t);
  }
}

/** Standard JSON error response for route handlers. */
export function errorResponse(err: unknown) {
  const status = err instanceof UpstreamError ? err.status : 500;
  return Response.json({ error: (err as Error).message ?? String(err) }, { status: status >= 400 ? status : 502 });
}

export type BBox = [number, number, number, number]; // west, south, east, north

export function parseBBox(s: string | null): BBox | null {
  if (!s) return null;
  const v = s.split(",").map(Number);
  if (v.length !== 4 || v.some((n) => !Number.isFinite(n))) return null;
  const [w, so, e, n] = v;
  return [Math.max(-180, w), Math.max(-85, so), Math.min(180, e), Math.min(85, n)];
}

/** Snap a bbox outward to a grid so nearby pans share cache entries. */
export function snapBBox([w, s, e, n]: BBox, step: number): BBox {
  const f = (v: number, up: boolean) => (up ? Math.ceil(v / step) : Math.floor(v / step)) * step;
  return [f(w, false), f(s, false), f(e, true), f(n, true)].map((v) => +v.toFixed(4)) as BBox;
}

export const bboxArea = ([w, s, e, n]: BBox) => Math.abs(e - w) * Math.abs(n - s);
