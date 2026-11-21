import type { NextRequest } from "next/server";
import { vessels } from "@/server/domains";
import { errorResponse, parseBBox } from "@/server/http";

/** Live AIS vessel positions. GET /api/maritime/vessels?bbox=w,s,e,n */
export async function GET(req: NextRequest) {
  const bbox = parseBBox(req.nextUrl.searchParams.get("bbox"));
  if (!bbox) return Response.json({ error: "bbox=w,s,e,n required" }, { status: 400 });
  try {
    return Response.json(await vessels(bbox));
  } catch (e) {
    return errorResponse(e);
  }
}
