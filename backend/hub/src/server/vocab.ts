/**
 * Place-name vocabulary for speech recognition.
 *
 * Whisper spells names it has never "heard" phonetically ("Gare de Leon", "Opital San Luis").
 * Giving it the names of prominent places around the speaker as a prompt fixes most of that.
 * The main source is the speaker's own map (see shared/map-hints.ts); this module adds
 * landmarks from OpenStreetMap (Overpass), cached per ~5 km grid cell and prefetched as
 * positions arrive, so a voice report never waits long for them (public Overpass is often slow).
 */
import type { LngLat } from "@geovox/shared/types";
import { overpass, type OverpassElement } from "./osm";

const CELL_DEG = 0.05; // ≈ 5.5 km (lat) — nearby units share a cell
const RADIUS_M = 3000;
const TTL_MS = 6 * 3600_000;

/** Lower rank = more important for radio traffic. */
function rank(t: Record<string, string>): number {
  if (t.railway === "station" || t.public_transport === "station") return 0;
  if (t.amenity === "hospital") return 1;
  if (t.waterway === "river" || t.waterway === "canal") return 2;
  if (t.man_made === "bridge" || t.bridge) return 3;
  if (["attraction", "museum"].includes(t.tourism) || ["monument", "memorial", "castle"].includes(t.historic)) return 4;
  if (["townhall", "police", "fire_station"].includes(t.amenity)) return 5;
  if (t.leisure === "park" || t.landuse === "forest" || t.natural === "wood") return 6;
  if (["square", "suburb", "quarter", "neighbourhood"].includes(t.place)) return 7;
  if (t.highway) return 8;
  return 9;
}

function query(lat: number, lon: number) {
  const a = `around:${RADIUS_M},${lat},${lon}`;
  return `[out:json][timeout:25];
(
  nwr(${a})["railway"="station"]["name"];
  nwr(${a})["amenity"~"^(hospital|townhall|police|fire_station)$"]["name"];
  nwr(${a})["tourism"~"^(attraction|museum)$"]["name"];
  nwr(${a})["historic"~"^(monument|memorial|castle)$"]["name"];
  nwr(${a})["leisure"="park"]["name"];
  nwr(${a})["landuse"="forest"]["name"];
  nwr(${a})["natural"="wood"]["name"];
  node(${a})["place"~"^(square|suburb|quarter|neighbourhood)$"]["name"];
  way(${a})["waterway"~"^(river|canal)$"]["name"];
  way(${a})["man_made"="bridge"]["name"];
);
out tags center 600;`;
}

const cache = new Map<string, { names: string[]; at: number }>();
const inflight = new Map<string, Promise<string[]>>();

function cellOf([lon, lat]: LngLat) {
  const y = Math.round(lat / CELL_DEG) * CELL_DEG;
  const x = Math.round(lon / CELL_DEG) * CELL_DEG;
  return { key: `${x.toFixed(2)},${y.toFixed(2)}`, lat: y, lon: x };
}

function names(els: OverpassElement[], [lon, lat]: [number, number]): string[] {
  const best = new Map<string, { r: number; d: number }>();
  for (const el of els) {
    const t = el.tags ?? {};
    const name = (t.name ?? "").trim();
    if (!name || name.length > 48) continue;
    const c = el.center ?? (el.lat != null ? { lat: el.lat, lon: el.lon! } : null);
    const d = c ? Math.hypot((c.lon - lon) * Math.cos((lat * Math.PI) / 180), c.lat - lat) : 1;
    const r = rank(t);
    const prev = best.get(name);
    if (!prev || r < prev.r || (r === prev.r && d < prev.d)) best.set(name, { r, d });
  }
  return [...best.entries()].sort((a, b) => a[1].r - b[1].r || a[1].d - b[1].d).map(([n]) => n);
}

function load(point: LngLat): Promise<string[]> {
  const cell = cellOf(point);
  const hit = cache.get(cell.key);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.names);
  let p = inflight.get(cell.key);
  if (!p) {
    p = overpass(query(cell.lat, cell.lon), TTL_MS)
      .then((els) => {
        const list = names(els, [cell.lon, cell.lat]);
        cache.set(cell.key, { names: list, at: Date.now() });
        return list;
      })
      .catch((e) => {
        console.warn("[vocab] Overpass place names failed:", (e as Error).message);
        cache.set(cell.key, { names: [], at: Date.now() - TTL_MS + 10 * 60_000 }); // retry in 10 min
        return [] as string[];
      })
      .finally(() => inflight.delete(cell.key));
    inflight.set(cell.key, p);
  }
  return p;
}

/** Warm the cache for a position (fire-and-forget; called on position updates). */
export function prefetchPlaceVocab(point: LngLat) {
  void load(point);
}

/** Prominent place names around a point, most useful first; waits at most `waitMs` for a cold cell. */
export async function placeVocab(point: LngLat, waitMs = 1500): Promise<string[]> {
  return Promise.race([load(point), new Promise<string[]>((r) => setTimeout(() => r([]), waitMs))]);
}

export const WHISPER_PROMPT_MAX_CALLSIGNS = 5;
export const WHISPER_PROMPT_MAX_PLACES = 8;
export const WHISPER_PROMPT_MAX_CHARS = 200;

/**
 * Whisper prompt: a short spelling hint, callsigns first (they decide routing), then a few places.
 *
 * Whisper reads the prompt as text it has just heard. A long list of proper nouns makes it
 * copy their style and invent names on short clips ("Route me to Lille Flandres" came back as
 * "Routes-Mittsou, Gal-Lau-Flandre"), so the hint is one plain sentence: at most 5 callsigns
 * (the speaker's own team), at most 8 place names, at most 200 characters, e.g.
 *   "Radio report. Units: BRAVO-4, ALPHA-2. Nearby: Gare de Lyon, Lille-Flandres."
 * Places far from the map are corrected later by the semantic service, not here.
 */
export function whisperPrompt(callsigns: string[], places: string[], maxChars = WHISPER_PROMPT_MAX_CHARS): string | undefined {
  const units = [...new Set(callsigns.filter(Boolean))].slice(0, WHISPER_PROMPT_MAX_CALLSIGNS);
  const nearby = [...new Set(places.filter(Boolean))].slice(0, WHISPER_PROMPT_MAX_PLACES);
  if (!units.length && !nearby.length) return undefined;
  let s = "Radio report.";
  if (units.length) {
    const u = ` Units: ${units.join(", ")}.`;
    if (s.length + u.length <= maxChars) s += u;
  }
  const fit: string[] = [];
  for (const n of nearby) {
    if (s.length + ` Nearby: ${[...fit, n].join(", ")}.`.length > maxChars) break;
    fit.push(n);
  }
  if (fit.length) s += ` Nearby: ${fit.join(", ")}.`;
  return s === "Radio report." ? undefined : s;
}

/* ------------------------------ fuzzy snapping ------------------------------ */

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/ø/g, "o")
    .replace(/æ/g, "ae")
    .replace(/œ/g, "oe")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^(the|le|la|les|l'|der|die|das)\s+/, "")
    .replace(/[^a-z0-9]/g, "");

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 4) return 99;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/**
 * The known place name a (mis)heard name most likely refers to — "Øpital Sainte-Louis" →
 * "Hôpital Saint-Louis" — or null when nothing is close enough (≥ 80 % similar).
 */
export function snapPlaceName(heard: string, known: string[]): string | null {
  const h = fold(heard);
  if (h.length < 4) return null;
  let best: { name: string; score: number } | null = null;
  for (const name of known) {
    const k = fold(name);
    if (k.length < 4) continue;
    if (k === h) return name;
    const score = 1 - editDistance(h, k) / Math.max(h.length, k.length);
    if (score >= 0.8 && (!best || score > best.score)) best = { name, score };
  }
  return best?.name ?? null;
}

