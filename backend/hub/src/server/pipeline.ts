/**
 * Standalone report pipeline (server only):
 *   transcript → language intelligence (Mistral if MISTRAL_API_KEY, else rules)
 *              → geospatial reasoning against live OpenStreetMap (Nominatim + OSRM)
 *              → uncertainty scoring → GeoEvent
 * Progress is reported through `emit` so the UI can show each stage as it happens.
 */
import { AUTO_PUBLISH_THRESHOLD, CATEGORY_META } from "@geovox/shared/meta";
import { extract, extractPlaceCandidates, inferDomain, mergeEntities, normalise, type Extraction, type PlaceCandidate } from "@/lib/pipeline/extract";
import { DOMAIN_DATA } from "@geovox/shared/domains";
import type { AuditEntry, EventLocation, EventStatus, ExtractedEntity, GeoEvent, LngLat, OsmRef, PipelineProgress, PipelineStage } from "@geovox/shared/types";
import type { BBox } from "./http";
import { mistralExtract } from "./mistral";
import { snapPlaceName } from "./vocab";
import { nominatimSearch, osrmRoute, type NominatimPlace } from "./osm";

export interface AnalyzeInput {
  transcript: string;
  language: string;
  callsign: string;
  unit?: string;
  translation?: string;
  audio_url?: string;
  duration_s?: number;
  /** Where to search first: the speaker's surroundings, or the operator's map view. */
  view: { bbox: BBox; center: LngLat };
  received_at?: string;
  /** Character ranges to ignore during extraction (e.g. unit callsigns like "BRAVO-4"). */
  mask?: [number, number][];
  /** Reporter id on the hub (for attribution). */
  reporter_id?: string;
  /** Extraction already produced upstream (GeoVox AI semantic service); skips the LLM call here. */
  extraction?: Partial<Extraction>;
  /** Label for the extraction engine shown in progress, e.g. "Mistral 7B (GeoVox AI)". */
  engine?: string;
  /** The caller already reported the upload/transcribe stages (e.g. after Whisper). */
  intakeReported?: boolean;
  /** Known place names near the speaker (their map labels + OSM): misheard names snap to these. */
  placeHints?: string[];
}

/** Replace masked ranges with spaces so offsets stay aligned with the original transcript. */
export function maskText(text: string, mask: [number, number][] = []): string {
  let out = text;
  for (const [a, b] of mask) out = out.slice(0, a) + " ".repeat(Math.max(0, b - a)) + out.slice(b);
  return out;
}

type Emit = (p: Omit<PipelineProgress, "report_id">) => void;

const VERB: Record<string, string> = {
  flooding: "Flooding",
  blockage: "Road blocked",
  fire: "Fire / smoke",
  medical: "Casualties / rescue",
  infrastructure: "Infrastructure outage",
  shelter: "Shelter / aid point",
  hazard: "Hazardous material",
  sighting: "Sighting",
  maritime: "Maritime incident",
  aviation: "Air / drone incident",
  cyber: "Comms / cyber disruption",
};

interface Resolved {
  cand: PlaceCandidate;
  place: NominatimPlace;
  point: LngLat;
  extent_m: number;
  line?: LngLat[];
  ambiguity: number; // number of plausible OSM candidates
  inView: boolean;
  conf: number;
}

/* --------------------------------- geometry -------------------------------- */

const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;
function dist(a: LngLat, b: LngLat) {
  const h = Math.sin(rad(b[1] - a[1]) / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(rad(b[0] - a[0]) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function expand([w, s, e, n]: BBox, f: number): BBox {
  const dx = (e - w) * f;
  const dy = (n - s) * f;
  return [w - dx, s - dy, e + dx, n + dy];
}
const inside = ([x, y]: LngLat, [w, s, e, n]: BBox) => x >= w && x <= e && y >= s && y <= n;
function extentOf(p: NominatimPlace) {
  const [s, n, w, e] = p.boundingbox.map(Number);
  return dist([w, s], [e, n]);
}
function lineOf(g?: GeoJSON.Geometry): LngLat[] | undefined {
  if (!g) return;
  if (g.type === "LineString") return g.coordinates as LngLat[];
  if (g.type === "MultiLineString") return [...(g.coordinates as LngLat[][])].sort((a, b) => b.length - a.length)[0];
}
function alongLine(line: LngLat[], frac: number): LngLat {
  const segs = line.slice(1).map((p, i) => dist(line[i], p));
  let target = segs.reduce((a, b) => a + b, 0) * frac;
  for (let i = 0; i < segs.length; i++) {
    if (target <= segs[i]) {
      const t = segs[i] ? target / segs[i] : 0;
      return [line[i][0] + (line[i + 1][0] - line[i][0]) * t, line[i][1] + (line[i + 1][1] - line[i][1]) * t];
    }
    target -= segs[i];
  }
  return line.at(-1)!;
}
function nearestVertex(line: LngLat[], p: LngLat): LngLat {
  return line.reduce((best, v) => (dist(v, p) < dist(best, p) ? v : best), line[0]);
}
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const pct = (v: number) => `${Math.round(v * 100)}%`;
const toOsm = (p: NominatimPlace): OsmRef => ({ type: p.osm_type, id: p.osm_id, name: p.name || p.display_name.split(",")[0], tag: `${p.category}=${p.type}` });

/* --------------------------------- resolve --------------------------------- */

const nameMatches = (p: NominatimPlace, q: string) => {
  const a = normalise(p.name || p.display_name).norm;
  const b = normalise(q).norm;
  return a.includes(b) || b.includes(a) || b.split(" ").filter((w) => w.length > 3).some((w) => a.includes(w));
};

const STREET_WORDS = /^(rue|quai|avenue|av\.?|boulevard|bd|voie|route|chemin|allée|allee|impasse|street|st\.?|road|rd\.?|lane|highway|straße|strasse|weg)\b/i;

/** Rank Nominatim hits: name match first, streets for street-like names, never admin boundaries if avoidable. */
/** OSM files cities, towns and countries as boundaries: keep those when the speaker named them. */
const SETTLEMENT = /^(city|town|village|municipality|country)$/;
const namedSettlement = (p: NominatimPlace, query: string) => p.category === "boundary" && SETTLEMENT.test(p.addresstype ?? "") && nameMatches(p, query);

export function rankPlaces(res: NominatimPlace[], c: PlaceCandidate): NominatimPlace[] {
  const street = STREET_WORDS.test(c.query);
  // Admin areas ("Hauts-de-Seine", "Quartier du Jardin des Plantes") are almost never what a responder means,
  // but a named city or country ("route to Paris", "take me to Belgium") is.
  const wantsArea = /\b(arrondissement|district|commune|department|departement|quartier|county|region)\b/i.test(c.query);
  if (!wantsArea)
    res = res.filter(
      (p) =>
        namedSettlement(p, c.query) ||
        (p.category !== "boundary" && !(p.category === "place" && /^(quarter|suburb|county|state|region|city_block)$/.test(p.type))),
    );
  const score = (p: NominatimPlace) =>
    (nameMatches(p, c.query) ? 4 : 0) +
    (street && p.category === "highway" ? 3 : 0) +
    (!street && p.category === "highway" ? -1 : 0) +
    (p.category === "boundary" && !namedSettlement(p, c.query) ? -3 : 0) +
    (p.category === "waterway" || p.category === "natural" ? 1 : 0) +
    (p.importance ?? 0);
  return [...res].sort((a, b) => score(b) - score(a));
}

/** bbox of ±r metres around a point */
function around([x, y]: LngLat, r: number): BBox {
  const dy = r / 111_320;
  const dx = r / (111_320 * Math.cos(rad(y)));
  return [x - dx, y - dy, x + dx, y + dy];
}

async function resolveNamed(c: PlaceCandidate, view: AnalyzeInput["view"], lang: string): Promise<Resolved | null> {
  const box = expand(view.bbox, 0.75);
  let res = await nominatimSearch(c.query, { viewbox: box, bounded: true, limit: 6, polygon: true, lang });
  let bounded = true;
  if (!res.length) {
    res = await nominatimSearch(c.query, { viewbox: box, limit: 3, polygon: true, lang });
    bounded = false;
  }
  const pick = rankPlaces(res, c)[0];
  if (!pick) return null;
  const point: LngLat = [Number(pick.lon), Number(pick.lat)];
  const far = dist(point, view.center) > 40_000;
  // A far match is accepted only when the name clearly matches or the semantic service corrected it,
  // so "route me to Lille-Flandres" works from Paris without matching random far-away homonyms.
  if (!bounded && far && !c.normalized && !nameMatches(pick, c.query)) return null;
  return {
    cand: c,
    place: pick,
    point,
    extent_m: extentOf(pick),
    line: lineOf(pick.geojson),
    ambiguity: 1,
    inView: inside(point, view.bbox),
    conf: bounded ? (nameMatches(pick, c.query) ? 0.92 : 0.75) : 0.65,
  };
}

async function resolveGeneric(c: PlaceCandidate, anchor: LngLat, view: AnalyzeInput["view"], lang: string): Promise<Resolved | null> {
  // Search outward from the anchor so "the hospital" means the *nearest* hospital.
  let res: NominatimPlace[] = [];
  for (const r of [1200, 3500]) {
    res = await nominatimSearch(c.query, { viewbox: around(anchor, r), bounded: true, limit: 12, lang });
    if (res.length) break;
  }
  if (!res.length) res = await nominatimSearch(c.query, { viewbox: expand(view.bbox, 0.5), bounded: true, limit: 12, lang });
  if (!res.length) return null;
  const pick = [...res].sort((a, b) => dist([+a.lon, +a.lat], anchor) - dist([+b.lon, +b.lat], anchor))[0];
  const point: LngLat = [Number(pick.lon), Number(pick.lat)];
  return {
    cand: c,
    place: pick,
    point,
    extent_m: extentOf(pick),
    ambiguity: res.length,
    inView: inside(point, view.bbox),
    conf: clamp(0.88 - 0.08 * (res.length - 1), 0.45, 0.88),
  };
}

/** Resolve place candidates against OSM: named places first, then generic ones anchored on them. */
/** Point misheard named places at the closest known name ("Gare de Leon" → "Gare de Lyon") before geocoding. */
function snapToHints(places: PlaceCandidate[], hints?: string[]): PlaceCandidate[] {
  if (!hints?.length) return places;
  return places.map((p) => {
    // a spelling already corrected by the semantic service may be a place far from the map: keep it
    if (p.kind !== "named" || p.normalized) return p;
    const snapped = snapPlaceName(p.query, hints);
    return snapped && snapped !== p.query ? { ...p, query: snapped } : p;
  });
}

/** "Gare de Tourcoing" / "Hôpital de Lille" / "station of Lyon" → the place name after the facility word. */
export function townOf(query: string): string | null {
  const m = query.trim().match(/^.+?\s+(?:de la|de l'|du|des|de|d'|of the|of)\s*(.+)$/i);
  const rest = m?.[1]?.trim();
  return rest && rest.length >= 3 && rest.toLowerCase() !== query.trim().toLowerCase() ? rest : null;
}

export async function resolvePlaces(places: PlaceCandidate[], view: AnalyzeInput["view"], lang: string, hints?: string[]): Promise<Resolved[]> {
  places = snapToHints(places, hints);
  const resolved: Resolved[] = [];
  for (const c of places.filter((p) => p.kind === "named").slice(0, 4)) {
    let r = await resolveNamed(c, view, lang).catch(() => null);
    // "Gare de Tourcoing" misheard or unknown to OSM: fall back to the town it names (coarse, lower
    // confidence) rather than dropping the report onto the speaker's own map area.
    const town = r ? null : townOf(c.query);
    if (town) {
      const t = await resolveNamed({ ...c, query: town }, view, lang).catch(() => null);
      if (t) r = { ...t, conf: t.conf * 0.7 };
    }
    if (r) resolved.push(r);
  }
  for (const c of places.filter((p) => p.kind === "generic").slice(0, 3)) {
    const anchor = resolved.at(-1)?.point ?? view.center;
    const r = await resolveGeneric(c, anchor, view, lang).catch(() => null);
    if (r) resolved.push(r);
  }
  return resolved.sort((a, b) => a.cand.start - b.cand.start);
}

export interface Destination {
  point: LngLat;
  label: string;
  osm?: { type: string; id: number; name: string };
  confidence: number;
}

/**
 * Geocode the destination of a spoken command ("… go to Gare de Lyon").
 * Picks the most specific named place mentioned (falls back to generic ones).
 */
export async function geocodeDestination(
  text: string,
  language: string,
  view: AnalyzeInput["view"],
  mask?: [number, number][],
  /** place spans from the semantic service; falls back to rule-based candidates */
  aiPlaces?: PlaceCandidate[],
  /** known place names near the speaker (fuzzy-snapping of misheard names) */
  hints?: string[],
): Promise<Destination | null> {
  const places = aiPlaces?.length ? aiPlaces : extractPlaceCandidates(maskText(text, mask), language);
  const resolved = await resolvePlaces(places, view, language.slice(0, 2), hints);
  if (!resolved.length) return null;
  const named = resolved.filter((r) => r.cand.kind === "named");
  const pool = named.length ? named : resolved;
  // the last-mentioned place is usually the destination ("from X go to Y")
  const pick = [...pool].sort((a, b) => b.cand.start - a.cand.start)[0];
  const osm = toOsm(pick.place);
  return { point: pick.point, label: osm.name, osm: { type: osm.type, id: osm.id, name: osm.name }, confidence: pick.conf };
}

/* ---------------------------------- main ----------------------------------- */

export async function analyzeReport(input: AnalyzeInput, emit: Emit = () => {}): Promise<GeoEvent> {
  const now = new Date(input.received_at ?? Date.now());
  const text = input.transcript.trim();
  const lang = input.language.slice(0, 2);

  if (!input.intakeReported) {
    emit({ stage: "upload", status: "done", detail: input.duration_s ? `${input.duration_s.toFixed(1)} s audio` : "text report" });
    if (!text) {
      emit({ stage: "transcribe", status: "error", detail: "No speech was recognised" });
      throw new Error("empty transcript");
    }
    emit({ stage: "transcribe", status: "done", detail: input.language, transcript: text });
  }

  // 1. Language intelligence — precomputed (GeoVox AI semantic service) › Mistral API › rules
  emit({ stage: "extract", status: "running" });
  const scanText = maskText(text, input.mask);
  let ex: Extraction = extract(scanText, input.translation, input.language);
  let translation = input.translation;
  let engine = "rules";
  if (input.extraction) {
    engine = input.engine ?? "GeoVox AI";
    ex = { ...ex, ...input.extraction, entities: ex.entities };
    // An older semantic service may not classify the environment: derive it from the AI's category.
    if (!input.extraction.domain) ex.domain = inferDomain(`${scanText} ${translation ?? ""}`, ex.category);
  } else {
    const llm = await mistralExtract(scanText, input.language).catch((e) => {
      console.warn("[geovox] mistral failed, falling back to rules:", (e as Error).message);
      return null;
    });
    if (llm) {
      engine = "Mistral API";
      ex = { ...ex, ...llm.extraction, entities: ex.entities };
      translation = translation ?? llm.translation;
      ex.domain = inferDomain(`${scanText} ${translation ?? ""}`, ex.category);
    }
  }
  emit({ stage: "extract", status: "done", detail: `${engine} · ${CATEGORY_META[ex.category].label} · ${DOMAIN_DATA[ex.domain].short} · ${ex.places.length} place reference(s)` });

  // 2. Geospatial reasoning (live OSM)
  emit({ stage: "geocode", status: "running", detail: "Nominatim" });
  const resolved = await resolvePlaces(ex.places, input.view, lang, input.placeHints);

  let location: EventLocation;
  let locConf: number;
  const roadAnchor = resolved.find((r) => r.line && r.line.length > 1 && (r.cand.roadLike || r.place.category === "highway"));
  const others = resolved.filter((r) => r !== roadAnchor);
  let routeNote = "";

  // Point-like anchors (buildings, bridges, POIs) — rivers and districts can't be route endpoints.
  const compact = resolved.filter((r) => r.extent_m < 3000);
  if (compact.length >= 2 && ["toward", "between", "along"].includes(ex.relation) && !roadAnchor) {
    const [a, b] = compact;
    emit({ stage: "geocode", status: "running", detail: "OSRM route between anchors" });
    const route = await osrmRoute(a.point, b.point).catch(() => null);
    const line = (route?.geometry.coordinates as LngLat[] | undefined) ?? [a.point, b.point];
    const len = route?.distance_m ?? dist(a.point, b.point);
    routeNote = route ? ` · ${(len / 1000).toFixed(1)} km street route` : "";
    location = {
      point: alongLine(line, 0.5),
      radius_m: Math.round(clamp(len / 3, 150, 1500)),
      geometry: { type: "LineString", coordinates: line },
      label: `Route from ${toOsm(a.place).name} toward ${toOsm(b.place).name}`,
      resolution: "relative",
      osm: [toOsm(a.place), toOsm(b.place)],
    };
    locConf = Math.min(a.conf, b.conf) * 0.85;
  } else if (roadAnchor) {
    const ref = others[0];
    location = {
      point: ref ? nearestVertex(roadAnchor.line!, ref.point) : alongLine(roadAnchor.line!, 0.5),
      radius_m: 120,
      geometry: { type: "LineString", coordinates: roadAnchor.line! },
      label: ref ? `${toOsm(roadAnchor.place).name}, near ${toOsm(ref.place).name}` : toOsm(roadAnchor.place).name,
      resolution: "landmark",
      osm: [toOsm(roadAnchor.place), ...(ref ? [toOsm(ref.place)] : [])],
    };
    locConf = ref ? (roadAnchor.conf + ref.conf) / 2 : roadAnchor.conf;
  } else if (resolved.length) {
    // Named places beat generic ones; then the most specific (smallest) compact feature.
    const pool = resolved.filter((r) => r.cand.kind === "named");
    const cands = pool.length ? pool : resolved;
    const compactC = cands.filter((r) => r.extent_m < 3000);
    const a = [...(compactC.length ? compactC : cands)].sort((x, y) => x.extent_m - y.extent_m)[0];
    const near = ex.relation === "near";
    location = {
      point: a.point,
      radius_m: Math.round(clamp(a.extent_m / 2, 40, 900) + (near ? 150 : 0)),
      label: `${near ? "Near " : ""}${toOsm(a.place).name}`,
      resolution: "landmark",
      osm: [a, ...resolved.filter((r) => r !== a)].map((r) => toOsm(r.place)),
    };
    locConf = a.conf - (a.extent_m > 3000 ? 0.15 : 0);
  } else {
    location = {
      point: input.view.center,
      radius_m: 1500,
      label: "Unresolved — no place in the report matched OpenStreetMap",
      resolution: "approximate",
    };
    locConf = 0.25;
  }
  emit({ stage: "geocode", status: "done", detail: `${location.label}${routeNote}` });

  // 3. Uncertainty scoring
  if (ex.hedged) locConf -= 0.15;
  const confidence = clamp(Math.round(locConf * (ex.intentKnown ? 0.95 : 0.55) * 100) / 100, 0.08, 0.97);
  const status: EventStatus = confidence >= AUTO_PUBLISH_THRESHOLD ? "auto" : "needs_review";
  emit({ stage: "score", status: "done", detail: `confidence ${pct(confidence)} · ±${location.radius_m} m` });

  // 4. Event registration
  const placeEntities: ExtractedEntity[] = resolved.map((r) => ({
    text: r.cand.text,
    type: r.line || r.cand.roadLike ? "road" : "landmark",
    start: r.cand.start,
    end: r.cand.end,
    osm: toOsm(r.place),
  }));
  const unresolved: ExtractedEntity[] = ex.places
    .filter((p) => !resolved.some((r) => r.cand === p))
    .map((p) => ({ text: p.text, type: "landmark", start: p.start, end: p.end }));

  const iso = now.toISOString();
  const id = `evt_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const reason = (() => {
    if (location.resolution === "approximate") return "No place in the report could be matched to OpenStreetMap";
    const amb = resolved.find((r) => r.ambiguity > 1);
    if (amb) return `“${amb.cand.text}” is vague — ${amb.ambiguity} matching OSM features nearby; nearest chosen`;
    if (ex.hedged) return "Reporter was unsure of the location";
    if (!ex.intentKnown) return "Event type could not be classified";
    return "Confidence below auto-publish threshold";
  })();
  const audit: AuditEntry[] = [
    { at: iso, actor: "system:geovox", action: "created", note: `Voice report from ${input.callsign}` },
    status === "auto"
      ? { at: iso, actor: "system:geovox", action: "auto_published", status, note: `Confidence ${pct(confidence)} ≥ ${pct(AUTO_PUBLISH_THRESHOLD)}` }
      : { at: iso, actor: "system:geovox", action: "flagged_for_review", status, note: reason },
  ];
  const primary = location.osm?.[0]?.name;
  const event: GeoEvent = {
    id,
    created_at: iso,
    updated_at: iso,
    category: ex.category,
    domain: ex.domain,
    severity: ex.severity,
    title: `${VERB[ex.category] ?? "Report"} · ${primary ?? "location unresolved"}`,
    summary: `${CATEGORY_META[ex.category].label} reported by ${input.callsign}. ${location.label}.`,
    status,
    confidence,
    location,
    report: {
      id: `rep_${id.slice(4)}`,
      transcript: text,
      language: input.language,
      translation,
      audio_url: input.audio_url,
      duration_s: input.duration_s,
      received_at: iso,
      reporter: { callsign: input.callsign, unit: input.unit },
    },
    entities: mergeEntities([...placeEntities, ...unresolved, ...ex.entities]),
    audit,
  };
  emit({ stage: "publish", status: "done", detail: status === "auto" ? "auto-published" : "queued for review", event_id: id });
  return event;
}

export type { PipelineStage };
