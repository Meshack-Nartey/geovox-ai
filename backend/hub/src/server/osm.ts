/**
 * OpenStreetMap services: Nominatim (geocoding), Overpass (feature queries), OSRM (routing).
 * Public instances are used by default; point the env vars at self-hosted ones for production.
 */
import { cached, fetchJson, throttle, UpstreamError, type BBox } from "./http";

const NOMINATIM = (process.env.NOMINATIM_URL || "https://nominatim.openstreetmap.org").replace(/\/$/, "");
const OSRM = (process.env.OSRM_URL || "https://router.project-osrm.org").replace(/\/$/, "");
const OVERPASS = (process.env.OVERPASS_URLS || "https://overpass-api.de/api/interpreter,https://overpass.private.coffee/api/interpreter,https://overpass.kumi.systems/api/interpreter")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

/* ------------------------------ Nominatim ------------------------------ */

export interface NominatimPlace {
  place_id: number;
  osm_type: "node" | "way" | "relation";
  osm_id: number;
  lat: string;
  lon: string;
  category: string;
  type: string;
  addresstype?: string;
  name: string;
  display_name: string;
  importance?: number;
  boundingbox: [string, string, string, string]; // south, north, west, east
  geojson?: GeoJSON.Geometry;
}

export function nominatimSearch(
  q: string,
  opts: { viewbox?: BBox; bounded?: boolean; limit?: number; polygon?: boolean; polygonThreshold?: number; lang?: string } = {},
): Promise<NominatimPlace[]> {
  const p = new URLSearchParams({
    q,
    format: "jsonv2",
    limit: String(opts.limit ?? 5),
    addressdetails: "0",
    "accept-language": opts.lang ?? "en",
  });
  if (opts.viewbox) p.set("viewbox", opts.viewbox.join(","));
  if (opts.bounded) p.set("bounded", "1");
  if (opts.polygon) {
    p.set("polygon_geojson", "1");
    p.set("polygon_threshold", String(opts.polygonThreshold ?? 0.00005));
  }
  const url = `${NOMINATIM}/search?${p}`;
  return cached(`nom:${url}`, 24 * 3600_000, () => throttle("nominatim", 1100, () => fetchJson<NominatimPlace[]>(url)), {
    disk: true,
  });
}

export function nominatimReverse(lat: number, lon: number, zoom = 18): Promise<NominatimPlace | null> {
  const url = `${NOMINATIM}/reverse?${new URLSearchParams({ lat: String(lat), lon: String(lon), zoom: String(zoom), format: "jsonv2", "accept-language": "en" })}`;
  return cached(`nomrev:${url}`, 24 * 3600_000, () =>
    throttle("nominatim", 1100, () => fetchJson<NominatimPlace & { error?: string }>(url)).then((r) => (r.error ? null : r)),
  );
}

/* ------------------------------ Overpass ------------------------------- */

export interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  geometry?: { lat: number; lon: number }[];
  tags?: Record<string, string>;
}

/** Runs an Overpass QL query, failing over across mirrors. Results are cached on disk for `ttlMs`. */
export function overpass(query: string, ttlMs = 6 * 3600_000): Promise<OverpassElement[]> {
  return cached(
    `ovp:${query}`,
    ttlMs,
    async () => {
      const errors: string[] = [];
      for (const url of OVERPASS) {
        try {
          const r = await fetchJson<{ elements: OverpassElement[]; remark?: string }>(url, {
            method: "POST",
            body: new URLSearchParams({ data: query }),
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            timeoutMs: 45_000,
          });
          if (r.remark && /runtime error|timed out/i.test(r.remark) && !r.elements?.length) throw new Error(r.remark);
          return r.elements ?? [];
        } catch (e) {
          errors.push((e as Error).message);
        }
      }
      throw new UpstreamError(`Overpass unavailable (${errors.join("; ")})`, 504);
    },
    { disk: true },
  );
}

/** Convert Overpass elements (queried with `out center tags` or `out geom`) to GeoJSON features. */
export function overpassToGeoJSON(
  els: OverpassElement[],
  props: (tags: Record<string, string>, el: OverpassElement) => Record<string, unknown>,
  { asPoints = true } = {},
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const el of els) {
    const tags = el.tags ?? {};
    let geometry: GeoJSON.Geometry | null = null;
    if (el.type === "node" && el.lat != null) geometry = { type: "Point", coordinates: [el.lon!, el.lat] };
    else if (!asPoints && el.geometry?.length) {
      const ring = el.geometry.map((g) => [g.lon, g.lat]);
      const closed = ring.length > 3 && ring[0][0] === ring.at(-1)![0] && ring[0][1] === ring.at(-1)![1];
      geometry = closed ? { type: "Polygon", coordinates: [ring] } : { type: "LineString", coordinates: ring };
    } else if (el.center) geometry = { type: "Point", coordinates: [el.center.lon, el.center.lat] };
    else if (el.geometry?.length) {
      const g = el.geometry;
      geometry = { type: "Point", coordinates: [g.reduce((a, p) => a + p.lon, 0) / g.length, g.reduce((a, p) => a + p.lat, 0) / g.length] };
    }
    if (!geometry) continue;
    features.push({
      type: "Feature",
      id: `${el.type}/${el.id}`,
      geometry,
      properties: { osm_type: el.type, osm_id: el.id, name: tags.name ?? tags["name:en"] ?? null, ...props(tags, el) },
    });
  }
  return { type: "FeatureCollection", features };
}

/* -------------------------------- OSRM --------------------------------- */

export interface Route {
  geometry: GeoJSON.LineString;
  distance_m: number;
  duration_s: number;
}

const FOSSGIS = "https://routing.openstreetmap.de";

/** Street route between two points. "foot" uses the FOSSGIS OSRM foot profile; "driving" the configured OSRM. */
export function osrmRoute(a: [number, number], b: [number, number], profile: "driving" | "foot" = "driving"): Promise<Route | null> {
  const base = profile === "foot" ? `${process.env.OSRM_FOOT_URL || `${FOSSGIS}/routed-foot`}/route/v1/driving` : `${OSRM}/route/v1/driving`;
  const url = `${base}/${a.map((v) => v.toFixed(6)).join(",")};${b.map((v) => v.toFixed(6)).join(",")}?overview=full&geometries=geojson`;
  return cached(`osrm:${url}`, 3600_000, async () => {
    const r = await fetchJson<{ code: string; routes?: { geometry: GeoJSON.LineString; distance: number; duration: number }[] }>(url, {
      timeoutMs: 12_000,
    });
    const route = r.routes?.[0];
    return route ? { geometry: route.geometry, distance_m: route.distance, duration_s: route.duration } : null;
  });
}
