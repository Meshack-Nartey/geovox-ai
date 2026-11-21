import type { NextRequest } from "next/server";
import { errorResponse } from "@/server/http";
import { nominatimReverse } from "@/server/osm";

/** Reverse geocode. GET /api/osm/reverse?lat=48.85&lon=2.35 */
export async function GET(req: NextRequest) {
  const lat = Number(req.nextUrl.searchParams.get("lat"));
  const lon = Number(req.nextUrl.searchParams.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return Response.json({ error: "lat/lon required" }, { status: 400 });
  try {
    const p = await nominatimReverse(lat, lon);
    return Response.json(p && { id: `${p.osm_type}/${p.osm_id}`, name: p.name || p.display_name.split(",")[0], address: p.display_name, kind: `${p.category}=${p.type}` });
  } catch (e) {
    return errorResponse(e);
  }
}
