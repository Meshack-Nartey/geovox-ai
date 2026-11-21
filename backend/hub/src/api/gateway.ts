/**
 * Data gateway: read-only JSON endpoints under /api that feed the map layers and place search,
 * served by the backend for both frontends (operator console and responder).
 *
 *   GET /api/osm/search?q=&bbox=             Nominatim place search
 *   GET /api/osm/area?q=                     named region + OSM boundary polygon (mission areas)
 *   GET /api/osm/reverse?lat=&lon=           reverse geocode
 *   GET /api/layers/{land|maritime|air|cyber|forest}?bbox=   OSM features via Overpass
 *   GET /api/air/aircraft?bbox=              live ADS-B
 *   GET /api/maritime/vessels?bbox=          live AIS
 *   GET /api/space/satellites?groups=        CelesTrak TLEs
 *   GET /api/cyber/cables                    submarine cables
 *   GET /api/forest/fires?bbox=              NASA FIRMS (needs FIRMS_MAP_KEY)
 *   GET /api/health                          configured data sources
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { activeFires, aircraft, OVERPASS_PRESETS, overpassLayer, satelliteTles, submarineCables, vessels } from "@/server/domains";
import { errorResponse, parseBBox } from "@/server/http";
import { mistralEnabled } from "@/server/mistral";
import { nominatimReverse, nominatimSearch } from "@/server/osm";

type Handler = (url: URL, params: string[]) => Promise<Response>;

const bad = (message: string, status = 400) => Response.json({ error: message }, { status });

/** Run a handler body, turning upstream failures into JSON errors. */
const safe = (fn: (url: URL, params: string[]) => Promise<unknown | Response>): Handler => async (url, params) => {
  try {
    const out = await fn(url, params);
    return out instanceof Response ? out : Response.json(out);
  } catch (e) {
    return errorResponse(e);
  }
};

/** A handler that needs ?bbox=w,s,e,n */
const withBBox = (fn: (bbox: NonNullable<ReturnType<typeof parseBBox>>, params: string[]) => Promise<unknown>): Handler =>
  safe(async (url, params) => {
    const bbox = parseBBox(url.searchParams.get("bbox"));
    return bbox ? fn(bbox, params) : bad("bbox=w,s,e,n required");
  });

/* --------------------------------- OSM ---------------------------------- */

const MAX_VERTICES = 20_000;
const vertexCount = (g: GeoJSON.Polygon | GeoJSON.MultiPolygon) =>
  g.type === "Polygon" ? g.coordinates.reduce((n, r) => n + r.length, 0) : g.coordinates.reduce((n, p) => n + p.reduce((m, r) => m + r.length, 0), 0);
const isPoly = (g?: GeoJSON.Geometry): g is GeoJSON.Polygon | GeoJSON.MultiPolygon => g?.type === "Polygon" || g?.type === "MultiPolygon";

const search: Handler = safe(async (url) => {
  const q = url.searchParams.get("q")?.trim();
  if (!q || q.length < 2) return [];
  const bbox = parseBBox(url.searchParams.get("bbox"));
  const res = await nominatimSearch(q, { viewbox: bbox ?? undefined, limit: 6, lang: url.searchParams.get("lang") ?? "en" });
  return res.map((p) => ({
    id: `${p.osm_type}/${p.osm_id}`,
    name: p.name || p.display_name.split(",")[0],
    address: p.display_name,
    kind: `${p.category}=${p.type}`,
    point: [Number(p.lon), Number(p.lat)],
    bbox: [Number(p.boundingbox[2]), Number(p.boundingbox[0]), Number(p.boundingbox[3]), Number(p.boundingbox[1])],
  }));
});

/** Named regions with their simplified OSM boundary (countries, oblasts, cities…) for mission areas. */
const area: Handler = safe(async (url) => {
  const q = url.searchParams.get("q")?.trim();
  if (!q || q.length < 2) return [];
  let res = await nominatimSearch(q, { limit: 8, polygon: true, polygonThreshold: 0.005, lang: "en" });
  let polys = res.filter((p) => isPoly(p.geojson));
  // Very large/complex outlines (e.g. coastlines with islands): retry coarser.
  if (polys.some((p) => vertexCount(p.geojson as GeoJSON.Polygon) > MAX_VERTICES)) {
    res = await nominatimSearch(q, { limit: 8, polygon: true, polygonThreshold: 0.03, lang: "en" });
    polys = res.filter((p) => isPoly(p.geojson));
  }
  return polys
    .filter((p) => vertexCount(p.geojson as GeoJSON.Polygon) <= MAX_VERTICES)
    .map((p) => ({
      id: `${p.osm_type}/${p.osm_id}`,
      name: p.name || p.display_name.split(",")[0],
      address: p.display_name,
      kind: p.addresstype ?? p.type,
      geometry: p.geojson,
      bbox: [Number(p.boundingbox[2]), Number(p.boundingbox[0]), Number(p.boundingbox[3]), Number(p.boundingbox[1])],
    }));
});

const reverse: Handler = safe(async (url) => {
  const lat = Number(url.searchParams.get("lat"));
  const lon = Number(url.searchParams.get("lon"));
  if (!url.searchParams.get("lat") || !url.searchParams.get("lon") || !Number.isFinite(lat) || !Number.isFinite(lon)) return bad("lat/lon required");
  const p = await nominatimReverse(lat, lon);
  return p && { id: `${p.osm_type}/${p.osm_id}`, name: p.name || p.display_name.split(",")[0], address: p.display_name, kind: `${p.category}=${p.type}` };
});

/* -------------------------------- domains -------------------------------- */

const layersHandler: Handler = safe(async (url, [domain]) => {
  if (!OVERPASS_PRESETS[domain]) return bad(`unknown domain "${domain}"`, 404);
  const bbox = parseBBox(url.searchParams.get("bbox"));
  if (!bbox) return bad("bbox=w,s,e,n required");
  return overpassLayer(domain, bbox);
});

const satellites: Handler = safe(async (url) => {
  const groups = (url.searchParams.get("groups") ?? "stations,resource,galileo").split(",");
  return { source: "CelesTrak", tles: await satelliteTles(groups) };
});

const health: Handler = async () =>
  Response.json({
    geocoding: process.env.NOMINATIM_URL || "nominatim.openstreetmap.org",
    routing: process.env.OSRM_URL || "router.project-osrm.org",
    language: mistralEnabled() ? "mistral" : "rules",
    speech: mistralEnabled() ? "browser + voxtral" : "browser",
    fires: !!process.env.FIRMS_MAP_KEY,
  });

const routes: [RegExp, Handler][] = [
  [/^\/api\/osm\/search$/, search],
  [/^\/api\/osm\/area$/, area],
  [/^\/api\/osm\/reverse$/, reverse],
  [/^\/api\/layers\/([\w-]+)$/, layersHandler],
  [/^\/api\/air\/aircraft$/, withBBox((b) => aircraft(b))],
  [/^\/api\/maritime\/vessels$/, withBBox((b) => vessels(b))],
  [/^\/api\/forest\/fires$/, withBBox((b) => activeFires(b))],
  [/^\/api\/space\/satellites$/, satellites],
  [/^\/api\/cyber\/cables$/, safe(() => submarineCables())],
  [/^\/api\/health$/, health],
];

/** Serve a /api/* request. Returns false when no route matches. CORS is applied by the caller. */
export async function handleGateway(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? "/", "http://gateway");
  for (const [re, handler] of routes) {
    const m = re.exec(url.pathname);
    if (!m) continue;
    if (req.method !== "GET") {
      res.writeHead(405, { Allow: "GET, OPTIONS", "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "GET only" }));
      return true;
    }
    const r = await handler(url, m.slice(1));
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
    return true;
  }
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "unknown data endpoint" }));
  return true;
}
