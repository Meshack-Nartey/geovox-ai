import type { NextRequest } from "next/server";
import { satelliteTles } from "@/server/domains";
import { errorResponse } from "@/server/http";

/** Satellite TLEs from CelesTrak. GET /api/space/satellites?groups=stations,resource,galileo */
export async function GET(req: NextRequest) {
  const groups = (req.nextUrl.searchParams.get("groups") ?? "stations,resource,galileo").split(",");
  try {
    return Response.json({ source: "CelesTrak", tles: await satelliteTles(groups) });
  } catch (e) {
    return errorResponse(e);
  }
}
