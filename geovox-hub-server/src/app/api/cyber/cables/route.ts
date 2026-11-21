import { connection } from "next/server";
import { submarineCables } from "@/server/domains";
import { errorResponse } from "@/server/http";

/** Submarine telecom cables + landing points. GET /api/cyber/cables */
export async function GET() {
  await connection(); // request-time only: never prerender upstream data at build
  try {
    return Response.json(await submarineCables());
  } catch (e) {
    return errorResponse(e);
  }
}
