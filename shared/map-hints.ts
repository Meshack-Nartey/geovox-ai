/**
 * Speech-recognition hints from the map the user is looking at.
 *
 * The vector map already renders the names of nearby stations, hospitals, streets, rivers and
 * landmarks. Sending those names with a voice report lets the hub prompt Whisper with the right
 * spellings ("Gare de Lyon", "Hôpital Saint-Louis") — no extra network request, no added latency.
 * Shared by the Operator console and the Responder app.
 */
/** The few MapLibre members used here (structural, so this file needs no maplibre-gl import). */
interface MapFeature {
  sourceLayer?: string;
  layer: { type: string };
  properties?: Record<string, unknown> | null;
  geometry: { type: string; coordinates?: unknown };
}
interface HintMap {
  isStyleLoaded(): boolean | void;
  queryRenderedFeatures(): MapFeature[];
  getCanvas(): { clientWidth: number; clientHeight: number };
  project(p: [number, number]): { x: number; y: number };
}

let active: HintMap | null = null;

/** The app's main map registers itself here so voice capture can read its labels. */
export function setHintMap(map: HintMap | null) {
  active = map;
}

const POI_RANK: Record<string, number> = {
  railway: 0, bus: 6, hospital: 1, town_hall: 3, police: 3, fire_station: 3,
  attraction: 2, museum: 2, monument: 2, castle: 2, place_of_worship: 4, park: 4, stadium: 3, college: 5, school: 6,
};

function rankOf(f: MapFeature): number {
  const layer = f.sourceLayer ?? "";
  const cls = String(f.properties?.class ?? "");
  if (layer === "poi") return POI_RANK[cls] ?? 5;
  if (layer === "water_name") return 1;
  if (layer === "aerodrome_label") return 2;
  if (layer === "transportation_name") return cls === "motorway" || cls === "trunk" || cls === "primary" ? 3 : 4;
  if (layer === "place") return 4;
  if (layer === "park") return 4;
  return 6;
}

/** Up to `max` distinct place names rendered on the map, most useful + most central first. */
export function visiblePlaceNames(max = 40): string[] {
  const map = active;
  if (!map || !map.isStyleLoaded()) return [];
  let features: MapFeature[];
  try {
    features = map.queryRenderedFeatures().filter((f) => f.layer.type === "symbol" && f.properties?.name);
  } catch {
    return [];
  }
  const c = map.getCanvas();
  const cx = c.clientWidth / 2;
  const cy = c.clientHeight / 2;
  const best = new Map<string, number>();
  for (const f of features) {
    const name = String(f.properties!.name).replace(/[\u0000-\u001f]/g, "").trim();
    if (name.length < 3 || name.length > 48 || /^\d+$/.test(name)) continue;
    const g = f.geometry;
    const pt =
      g.type === "Point"
        ? (g.coordinates as [number, number])
        : g.type === "LineString"
          ? (g.coordinates as [number, number][])[Math.floor((g.coordinates as unknown[]).length / 2)]
          : null;
    let dist = 1;
    if (pt) {
      const p = map.project(pt);
      dist = Math.min(1, Math.hypot(p.x - cx, p.y - cy) / Math.hypot(cx, cy));
    }
    const score = rankOf(f) + dist; // rank dominates, distance breaks ties
    const prev = best.get(name);
    if (prev == null || score < prev) best.set(name, score);
  }
  return [...best.entries()]
    .sort((a, b) => a[1] - b[1])
    .slice(0, max)
    .map(([n]) => n);
}
