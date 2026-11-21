import type { NextRequest } from "next/server";
import { errorResponse, parseBBox } from "@/server/http";
import { nominatimSearch } from "@/server/osm";

/** Place search (Nominatim). GET /api/osm/search?q=Gare de Lyon&bbox=w,s,e,n */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim();
  if (!q || q.length < 2) return Response.json([]);
  const bbox = parseBBox(req.nextUrl.searchParams.get("bbox"));
  try {
    const res = await nominatimSearch(q, { viewbox: bbox ?? undefined, limit: 6, lang: req.nextUrl.searchParams.get("lang") ?? "en" });
    return Response.json(
      res.map((p) => ({
        id: `${p.osm_type}/${p.osm_id}`,
        name: p.name || p.display_name.split(",")[0],
        address: p.display_name,
        kind: `${p.category}=${p.type}`,
        point: [Number(p.lon), Number(p.lat)],
        bbox: [Number(p.boundingbox[2]), Number(p.boundingbox[0]), Number(p.boundingbox[3]), Number(p.boundingbox[1])],
      })),
    );
  } catch (e) {
    return errorResponse(e);
  }
}
