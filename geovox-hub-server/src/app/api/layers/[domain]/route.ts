import type { NextRequest } from "next/server";
import { OVERPASS_PRESETS, overpassLayer } from "@/server/domains";
import { errorResponse, parseBBox } from "@/server/http";

/** OSM feature layer for a domain via Overpass. GET /api/layers/{land|maritime|air|cyber|forest}?bbox=w,s,e,n */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/layers/[domain]">) {
  const { domain } = await ctx.params;
  if (!OVERPASS_PRESETS[domain]) return Response.json({ error: `unknown domain "${domain}"` }, { status: 404 });
  const bbox = parseBBox(req.nextUrl.searchParams.get("bbox"));
  if (!bbox) return Response.json({ error: "bbox=w,s,e,n required" }, { status: 400 });
  try {
    return Response.json(await overpassLayer(domain, bbox));
  } catch (e) {
    return errorResponse(e);
  }
}
