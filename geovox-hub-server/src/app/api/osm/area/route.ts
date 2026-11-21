import type { NextRequest } from "next/server";
import { errorResponse } from "@/server/http";
import { nominatimSearch } from "@/server/osm";

/**
 * Area-of-operations search: named regions with their OpenStreetMap boundary polygon
 * (countries, oblasts, cities, districts, parks…). GET /api/osm/area?q=Ukraine
 *
 * Boundaries are simplified by Nominatim (polygon_threshold in degrees) so a whole
 * country stays a few thousand vertices — enough for geofencing and drawing.
 */
const MAX_VERTICES = 20_000;

function vertexCount(g: GeoJSON.Polygon | GeoJSON.MultiPolygon) {
  return g.type === "Polygon" ? g.coordinates.reduce((n, r) => n + r.length, 0) : g.coordinates.reduce((n, p) => n + p.reduce((m, r) => m + r.length, 0), 0);
}

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim();
  if (!q || q.length < 2) return Response.json([]);
  try {
    let res = await nominatimSearch(q, { limit: 8, polygon: true, polygonThreshold: 0.005, lang: "en" });
    let polys = res.filter((p) => p.geojson && (p.geojson.type === "Polygon" || p.geojson.type === "MultiPolygon"));
    // Very large/complex outlines (e.g. coastlines with islands): retry coarser.
    if (polys.some((p) => vertexCount(p.geojson as GeoJSON.Polygon) > MAX_VERTICES)) {
      res = await nominatimSearch(q, { limit: 8, polygon: true, polygonThreshold: 0.03, lang: "en" });
      polys = res.filter((p) => p.geojson && (p.geojson.type === "Polygon" || p.geojson.type === "MultiPolygon"));
    }
    return Response.json(
      polys
        .filter((p) => vertexCount(p.geojson as GeoJSON.Polygon) <= MAX_VERTICES)
        .map((p) => ({
          id: `${p.osm_type}/${p.osm_id}`,
          name: p.name || p.display_name.split(",")[0],
          address: p.display_name,
          kind: p.addresstype ?? p.type,
          geometry: p.geojson,
          bbox: [Number(p.boundingbox[2]), Number(p.boundingbox[0]), Number(p.boundingbox[3]), Number(p.boundingbox[1])],
        })),
    );
  } catch (e) {
    return errorResponse(e);
  }
}
