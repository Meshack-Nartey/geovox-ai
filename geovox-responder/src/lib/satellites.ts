import { degreesLat, degreesLong, eciToGeodetic, gstime, propagate, twoline2satrec, type SatRec } from "satellite.js";
import type { LngLat } from "@geovox/shared/types";

export interface Tle {
  name: string;
  norad: number;
  line1: string;
  line2: string;
  group: string;
}

export interface Sat {
  tle: Tle;
  rec: SatRec;
  kind: "eo" | "nav" | "station" | "weather" | "other";
}

export function classify(t: Tle): Sat["kind"] {
  if (t.group === "galileo") return "nav";
  if (t.group === "stations") return "station";
  if (t.group === "weather") return "weather";
  if (t.group === "resource") return "eo";
  return "other";
}

export function buildSats(tles: Tle[]): Sat[] {
  const seen = new Set<number>();
  const out: Sat[] = [];
  for (const t of tles) {
    if (seen.has(t.norad)) continue;
    seen.add(t.norad);
    try {
      out.push({ tle: t, rec: twoline2satrec(t.line1, t.line2), kind: classify(t) });
    } catch {}
  }
  return out;
}

export interface SatPos {
  point: LngLat;
  alt_km: number;
  speed_kms: number;
}

export function position(rec: SatRec, date: Date): SatPos | null {
  const pv = propagate(rec, date);
  if (!pv || typeof pv.position === "boolean" || !pv.position) return null;
  const geo = eciToGeodetic(pv.position, gstime(date));
  const v = pv.velocity as { x: number; y: number; z: number } | undefined;
  return {
    point: [degreesLong(geo.longitude), degreesLat(geo.latitude)],
    alt_km: geo.height,
    speed_kms: v ? Math.hypot(v.x, v.y, v.z) : 0,
  };
}

/** Ground track split at the antimeridian, as MultiLineString coordinates. */
export function groundTrack(rec: SatRec, from: Date, minutes: number, stepS = 60): LngLat[][] {
  const parts: LngLat[][] = [[]];
  let prev: number | null = null;
  for (let s = 0; s <= minutes * 60; s += stepS) {
    const p = position(rec, new Date(from.getTime() + s * 1000));
    if (!p) continue;
    if (prev != null && Math.abs(p.point[0] - prev) > 180) parts.push([]);
    parts.at(-1)!.push(p.point);
    prev = p.point[0];
  }
  return parts.filter((p) => p.length > 1);
}

const R = 6371;
function distKm(a: LngLat, b: LngLat) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** First time in the next `hours` the sub-satellite point passes within `radiusKm` of `target`. */
export function nextPass(rec: SatRec, target: LngLat, radiusKm: number, hours = 24): Date | null {
  const start = Date.now();
  for (let s = 0; s <= hours * 3600; s += 30) {
    const d = new Date(start + s * 1000);
    const p = position(rec, d);
    if (p && distKm(p.point, target) <= radiusKm) return d;
  }
  return null;
}

/** Approximate imaging half-swath (km) for well-known EO missions. */
export function halfSwathKm(name: string): number {
  if (/SENTINEL-1/.test(name)) return 125;
  if (/SENTINEL-2/.test(name)) return 145;
  if (/SENTINEL-3/.test(name)) return 600;
  if (/LANDSAT/.test(name)) return 92;
  if (/ISS/.test(name)) return 400;
  return 200;
}
