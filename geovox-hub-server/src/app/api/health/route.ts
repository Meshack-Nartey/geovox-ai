import { connection } from "next/server";
import { mistralEnabled } from "@/server/mistral";

/** Which data sources / AI engines are configured. GET /api/health */
export async function GET() {
  await connection(); // reflect runtime env, not build-time
  return Response.json({
    geocoding: process.env.NOMINATIM_URL || "nominatim.openstreetmap.org",
    routing: process.env.OSRM_URL || "router.project-osrm.org",
    language: mistralEnabled() ? "mistral" : "rules",
    speech: mistralEnabled() ? "browser + voxtral" : "browser",
    fires: !!process.env.FIRMS_MAP_KEY,
  });
}
