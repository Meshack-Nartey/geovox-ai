/**
 * Domain data providers (server only). Each returns GeoJSON for a bbox.
 *
 *  land      – emergency facilities (Overpass)
 *  maritime  – rescue / harbour infrastructure (Overpass) + live AIS (Digitraffic, keyless)
 *  air       – live ADS-B aircraft (adsb.lol, OpenSky fallback) + heliports (Overpass)
 *  space     – satellite TLEs (CelesTrak) — propagated client-side
 *  cyber     – telecom infrastructure (Overpass) + submarine cables (TeleGeography)
 *  forest    – fire-fighting resources (Overpass) + active fires (NASA FIRMS, needs FIRMS_MAP_KEY)
 */
import { bboxArea, cached, fetchJson, snapBBox, UpstreamError, type BBox } from "./http";
import { overpass, overpassToGeoJSON } from "./osm";

export const MAX_OVERPASS_AREA = 0.35; // deg² (~50 × 40 km at mid-latitudes)

/* ----------------------------- Overpass presets ----------------------------- */

type Preset = { query: (b: string) => string; props: (t: Record<string, string>) => Record<string, unknown> };

const kindOf = (t: Record<string, string>, keys: string[]) => {
  for (const k of keys) if (t[k]) return `${k}=${t[k]}`;
  return "feature";
};

export const OVERPASS_PRESETS: Record<string, Preset> = {
  land: {
    query: (b) => `[out:json][timeout:40];(
      nwr["amenity"~"^(hospital|fire_station|police|townhall)$"](${b});
      nwr["emergency"~"^(assembly_point|ambulance_station|defibrillator)$"]["name"](${b});
      nwr["social_facility"="shelter"](${b});
      nwr["aeroway"~"^(helipad|heliport)$"](${b});
    );out center tags 800;`,
    props: (t) => ({
      kind: kindOf(t, ["amenity", "emergency", "social_facility", "aeroway"]),
      emergency: t.emergency ?? null,
      operator: t.operator ?? null,
      phone: t.phone ?? t["contact:phone"] ?? null,
    }),
  },
  maritime: {
    query: (b) => `[out:json][timeout:40];(
      nwr["emergency"~"^(water_rescue|lifeboat_station|life_ring)$"](${b});
      nwr["seamark:type"~"^(rescue_station|harbour|bridge|light_major|light_minor)$"](${b});
      nwr["amenity"="ferry_terminal"](${b});
      nwr["leisure"~"^(slipway|marina)$"](${b});
      nwr["waterway"~"^(lock_gate|dock|boatyard|fuel)$"](${b});
      nwr["lock"="yes"]["name"](${b});
      nwr["man_made"="monitoring_station"]["monitoring:water_level"="yes"](${b});
    );out center tags 600;`,
    props: (t) => ({
      kind: kindOf(t, ["emergency", "seamark:type", "amenity", "leisure", "waterway", "man_made", "lock"]),
      operator: t.operator ?? null,
    }),
  },
  air: {
    query: (b) => `[out:json][timeout:40];(
      nwr["aeroway"~"^(aerodrome|heliport|helipad)$"](${b});
    );out center tags 300;`,
    props: (t) => ({ kind: kindOf(t, ["aeroway"]), icao: t.icao ?? null, iata: t.iata ?? null, operator: t.operator ?? null }),
  },
  cyber: {
    query: (b) => `[out:json][timeout:40];(
      nwr["telecom"~"^(data_center|exchange|connection_point)$"](${b});
      nwr["building"="data_center"](${b});
      nwr["man_made"="communications_tower"](${b});
      node["man_made"~"^(mast|tower)$"]["tower:type"="communication"](${b});
    );out center tags 800;`,
    props: (t) => ({
      kind: kindOf(t, ["telecom", "building", "man_made"]),
      operator: t.operator ?? null,
      mobile: t["communication:mobile_phone"] ?? null,
      height: t.height ?? null,
    }),
  },
  forest: {
    query: (b) => `[out:json][timeout:40];(
      nwr["amenity"="fire_station"](${b});
      nwr["emergency"~"^(water_tank|suction_point|fire_water_pond)$"](${b});
      nwr["tower:type"="fire_lookout"](${b});
      nwr["highway"="track"]["tracktype"="grade1"]["name"](${b});
    );out center tags 600;`,
    props: (t) => ({ kind: kindOf(t, ["amenity", "emergency", "tower:type", "highway"]), operator: t.operator ?? null }),
  },
};

export async function overpassLayer(domain: string, bbox: BBox) {
  const preset = OVERPASS_PRESETS[domain];
  if (!preset) throw new UpstreamError(`unknown domain ${domain}`, 400);
  if (bboxArea(bbox) > MAX_OVERPASS_AREA) return { tooLarge: true, ...empty() };
  const b = snapBBox(bbox, 0.05);
  const bs = `${b[1]},${b[0]},${b[3]},${b[2]}`; // S,W,N,E
  const els = await overpass(preset.query(bs));
  return { tooLarge: false, bbox: b, ...overpassToGeoJSON(els, preset.props) };
}

const empty = (): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: [] });

/* ------------------------------------ Air ----------------------------------- */

interface AdsbAircraft {
  hex: string;
  flight?: string;
  r?: string;
  t?: string;
  desc?: string;
  alt_baro?: number | "ground";
  alt_geom?: number;
  gs?: number;
  track?: number;
  true_heading?: number;
  squawk?: string;
  emergency?: string;
  category?: string;
  lat?: number;
  lon?: number;
  seen?: number;
}

export async function aircraft(bbox: BBox) {
  const [w, s, e, n] = bbox;
  const lat = (s + n) / 2;
  const lon = (w + e) / 2;
  const halfDiagKm = Math.hypot(((e - w) / 2) * 111 * Math.cos((lat * Math.PI) / 180), ((n - s) / 2) * 111);
  const radiusNm = Math.min(250, Math.max(10, Math.ceil(halfDiagKm / 1.852)));
  const key = `${lat.toFixed(1)},${lon.toFixed(1)},${Math.ceil(radiusNm / 10) * 10}`;

  return cached(`air:${key}`, 8_000, async () => {
    try {
      const r = await fetchJson<{ ac?: AdsbAircraft[]; now?: number }>(
        `https://api.adsb.lol/v2/point/${lat.toFixed(3)}/${lon.toFixed(3)}/${Math.ceil(radiusNm / 10) * 10}`,
        { timeoutMs: 10_000 },
      );
      const features: GeoJSON.Feature[] = (r.ac ?? [])
        .filter((a) => a.lat != null && a.lon != null)
        .map((a) => ({
          type: "Feature",
          id: a.hex,
          geometry: { type: "Point", coordinates: [a.lon!, a.lat!] },
          properties: {
            id: a.hex,
            callsign: a.flight?.trim() || null,
            registration: a.r ?? null,
            type: a.t ?? null,
            description: a.desc ?? null,
            altitude_ft: a.alt_baro === "ground" ? 0 : (a.alt_baro ?? a.alt_geom ?? null),
            on_ground: a.alt_baro === "ground",
            speed_kt: a.gs ?? null,
            track: a.track ?? a.true_heading ?? 0,
            squawk: a.squawk ?? null,
            emergency: a.emergency && a.emergency !== "none" ? a.emergency : null,
            category: a.category ?? null,
          },
        }));
      return { source: "adsb.lol", ...fc(features) };
    } catch (err) {
      // Fallback: OpenSky Network (anonymous, rate-limited)
      const os = await fetchJson<{ states?: unknown[][] }>(
        `https://opensky-network.org/api/states/all?lamin=${s}&lomin=${w}&lamax=${n}&lomax=${e}`,
        { timeoutMs: 10_000 },
      ).catch(() => {
        throw err;
      });
      const features: GeoJSON.Feature[] = (os.states ?? [])
        .filter((st) => st[5] != null && st[6] != null)
        .map((st) => ({
          type: "Feature",
          id: String(st[0]),
          geometry: { type: "Point", coordinates: [st[5] as number, st[6] as number] },
          properties: {
            id: st[0],
            callsign: String(st[1] ?? "").trim() || null,
            registration: null,
            type: null,
            description: st[2],
            altitude_ft: st[7] != null ? Math.round((st[7] as number) * 3.28084) : null,
            on_ground: st[8],
            speed_kt: st[9] != null ? Math.round((st[9] as number) * 1.94384) : null,
            track: st[10] ?? 0,
            squawk: st[14] ?? null,
            emergency: ["7500", "7600", "7700"].includes(String(st[14])) ? `squawk ${st[14]}` : null,
            category: null,
          },
        }));
      return { source: "opensky-network.org", ...fc(features) };
    }
  });
}

/* --------------------------------- Maritime --------------------------------- */

interface DtLocation {
  mmsi: number;
  geometry: { coordinates: [number, number] };
  properties: { sog: number; cog: number; navStat: number; heading: number; timestampExternal: number };
}
interface DtVessel {
  mmsi: number;
  name: string;
  shipType: number;
  destination: string;
  callSign: string;
  draught: number;
}

const NAV_STATUS = [
  "under way (engine)", "at anchor", "not under command", "restricted manoeuvrability", "constrained by draught",
  "moored", "aground", "fishing", "under way (sailing)", "", "", "towing astern", "pushing ahead", "", "AIS-SART active", "undefined",
];

function shipTypeLabel(t: number): string {
  if (t >= 60 && t < 70) return "Passenger";
  if (t >= 70 && t < 80) return "Cargo";
  if (t >= 80 && t < 90) return "Tanker";
  if (t === 30) return "Fishing";
  if (t === 31 || t === 32 || t === 52) return "Tug / towing";
  if (t === 51) return "Search & rescue";
  if (t === 35) return "Military";
  if (t === 55) return "Law enforcement";
  if (t === 36 || t === 37) return "Sailing / pleasure";
  if (t >= 40 && t < 50) return "High-speed craft";
  return "Other";
}

export async function vessels(bbox: BBox) {
  const all = await cached("ais:digitraffic:locations", 30_000, () =>
    fetchJson<{ features: DtLocation[] }>("https://meri.digitraffic.fi/api/ais/v1/locations", {
      headers: { "Accept-Encoding": "gzip", "Digitraffic-User": "GeoVox/EDTH" },
      timeoutMs: 20_000,
    }),
  );
  const meta = await cached("ais:digitraffic:vessels", 3600_000, async () => {
    const list = await fetchJson<DtVessel[]>("https://meri.digitraffic.fi/api/ais/v1/vessels", {
      headers: { "Accept-Encoding": "gzip", "Digitraffic-User": "GeoVox/EDTH" },
      timeoutMs: 20_000,
    });
    return Object.fromEntries(list.map((v) => [v.mmsi, v])) as Record<number, DtVessel>;
  }).catch(() => ({}) as Record<number, DtVessel>);

  const [w, s, e, n] = bbox;
  const features: GeoJSON.Feature[] = [];
  for (const f of all.features) {
    const [x, y] = f.geometry.coordinates;
    if (x < w || x > e || y < s || y > n) continue;
    const m = meta[f.mmsi];
    features.push({
      type: "Feature",
      id: f.mmsi,
      geometry: { type: "Point", coordinates: f.geometry.coordinates },
      properties: {
        id: String(f.mmsi),
        mmsi: f.mmsi,
        name: m?.name?.trim() || null,
        callsign: m?.callSign ?? null,
        ship_type: m ? shipTypeLabel(m.shipType) : "Unknown",
        destination: m?.destination?.trim() || null,
        speed_kt: f.properties.sog,
        course: f.properties.cog,
        heading: f.properties.heading >= 0 && f.properties.heading < 360 ? f.properties.heading : f.properties.cog,
        status: NAV_STATUS[f.properties.navStat] || "unknown",
        distress: f.properties.navStat === 14,
      },
    });
    if (features.length >= 2500) break;
  }
  return { source: "Fintraffic Digitraffic (Baltic AIS)", coverage: [19, 58.5, 32, 66.5], ...fc(features) };
}

/* ---------------------------------- Space ----------------------------------- */

export interface Tle {
  name: string;
  norad: number;
  line1: string;
  line2: string;
  group: string;
}

const SAT_GROUPS = ["stations", "resource", "galileo", "weather"];

export async function satelliteTles(groups: string[]): Promise<Tle[]> {
  const out: Tle[] = [];
  for (const g of groups.filter((x) => SAT_GROUPS.includes(x))) {
    const tles = await cached(
      `tle:${g}`,
      6 * 3600_000,
      async () => {
        const res = await fetch(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=tle`, {
          headers: { "User-Agent": "GeoVox/0.1 (EDTH Paris hackathon prototype)" },
        });
        if (!res.ok) throw new UpstreamError(`celestrak.org responded ${res.status}`);
        const lines = (await res.text()).split(/\r?\n/).filter((l) => l.trim());
        const list: Tle[] = [];
        for (let i = 0; i + 2 < lines.length; i += 3) {
          const [name, l1, l2] = [lines[i], lines[i + 1], lines[i + 2]];
          if (!l1?.startsWith("1 ") || !l2?.startsWith("2 ")) continue;
          list.push({ name: name.trim(), norad: Number(l1.slice(2, 7)), line1: l1, line2: l2, group: g });
        }
        return list;
      },
      { disk: true },
    );
    out.push(...tles);
  }
  return out;
}

/* ---------------------------------- Cyber ----------------------------------- */

export function submarineCables() {
  return cached(
    "cables:v3",
    24 * 3600_000,
    async () => {
      const [cables, landings] = await Promise.all([
        fetchJson<GeoJSON.FeatureCollection>("https://www.submarinecablemap.com/api/v3/cable/cable-geo.json", { timeoutMs: 30_000 }),
        fetchJson<GeoJSON.FeatureCollection>("https://www.submarinecablemap.com/api/v3/landing-point/landing-point-geo.json", {
          timeoutMs: 30_000,
        }).catch(() => ({ type: "FeatureCollection", features: [] }) as GeoJSON.FeatureCollection),
      ]);
      return { source: "TeleGeography Submarine Cable Map", cables, landings };
    },
    { disk: true },
  );
}

/* ---------------------------------- Forest ---------------------------------- */

export async function activeFires(bbox: BBox) {
  const key = process.env.FIRMS_MAP_KEY;
  if (!key) return { configured: false, source: "NASA FIRMS", ...fc([]) };
  const b = snapBBox(bbox, 0.5);
  return cached(`firms:${b.join(",")}`, 15 * 60_000, async () => {
    const res = await fetch(`https://firms.modaps.eosdis.nasa.gov/api/area/csv/${key}/VIIRS_SNPP_NRT/${b.join(",")}/2`);
    if (!res.ok) throw new UpstreamError(`FIRMS responded ${res.status}`);
    const [header, ...rows] = (await res.text()).trim().split("\n");
    const cols = header.split(",");
    const idx = (c: string) => cols.indexOf(c);
    const features: GeoJSON.Feature[] = rows.map((r, i) => {
      const v = r.split(",");
      return {
        type: "Feature",
        id: i,
        geometry: { type: "Point", coordinates: [Number(v[idx("longitude")]), Number(v[idx("latitude")])] },
        properties: {
          id: `fire-${i}`,
          frp: Number(v[idx("frp")]),
          confidence: v[idx("confidence")],
          acquired: `${v[idx("acq_date")]} ${v[idx("acq_time")]}`,
          satellite: v[idx("satellite")],
        },
      };
    });
    return { configured: true, source: "NASA FIRMS VIIRS NRT", ...fc(features) };
  });
}

const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });
