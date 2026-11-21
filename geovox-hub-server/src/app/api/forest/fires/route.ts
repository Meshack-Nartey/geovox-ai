import type { NextRequest } from "next/server";
import { activeFires } from "@/server/domains";
import { errorResponse, parseBBox } from "@/server/http";

/** Active fire detections (NASA FIRMS; needs FIRMS_MAP_KEY). GET /api/forest/fires?bbox=w,s,e,n */
export async function GET(req: NextRequest) {
  const bbox = parseBBox(req.nextUrl.searchParams.get("bbox"));
  if (!bbox) return Response.json({ error: "bbox=w,s,e,n required" }, { status: 400 });
  try {
    return Response.json(await activeFires(bbox));
  } catch (e) {
    return errorResponse(e);
  }
}
