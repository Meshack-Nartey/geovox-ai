import type { NextRequest } from "next/server";
import { aircraft } from "@/server/domains";
import { errorResponse, parseBBox } from "@/server/http";

/** Live ADS-B aircraft. GET /api/air/aircraft?bbox=w,s,e,n */
export async function GET(req: NextRequest) {
  const bbox = parseBBox(req.nextUrl.searchParams.get("bbox"));
  if (!bbox) return Response.json({ error: "bbox=w,s,e,n required" }, { status: 400 });
  try {
    return Response.json(await aircraft(bbox));
  } catch (e) {
    return errorResponse(e);
  }
}
