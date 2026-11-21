"use client";

import type { GeoJSONSource, Map as MLMap, MapGeoJSONFeature, MapMouseEvent } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { DOMAINS, KIND_COLORS, kindLabel } from "@/lib/domains";
import { buildSats, groundTrack, position, type Sat, type Tle } from "@/lib/satellites";
import { hubUrl, useField, type DomainStatus } from "@/lib/field-store";
import type { Domain, LngLat } from "@geovox/shared/types";

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const OMT_URL = "https://tiles.openfreemap.org/planet";

/* ----------------------------- icons (SDF) ----------------------------- */

const ICONS: Record<string, string> = {
  // Material "flight" glyph (Apache-2.0), nose up
  "gv-plane": "M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z",
  "gv-ship": "M12 1.5 L17.5 9 L17.5 21 Q12 23 6.5 21 L6.5 9 Z",
  "gv-sat": "M10 9h4v6h-4z M2 10h6v4H2z M16 10h6v4h-6z M11.3 6h1.4v3h-1.4z",
};

function addIcons(map: MLMap) {
  for (const [id, d] of Object.entries(ICONS)) {
    if (map.hasImage(id)) continue;
    const size = 48;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d")!;
    g.scale(size / 24, size / 24);
    g.fillStyle = "#fff";
    g.fill(new Path2D(d));
    map.addImage(id, g.getImageData(0, 0, size, size), { pixelRatio: 2, sdf: true });
  }
}

/* ------------------------------ helpers -------------------------------- */

const beforeEvents = (map: MLMap) => (map.getLayer("incidents-halo") ? "incidents-halo" : undefined);

function ensureSource(map: MLMap, id: string) {
  if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: EMPTY });
}
function setData(map: MLMap, id: string, data: GeoJSON.FeatureCollection) {
  (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
}
function removeLayers(map: MLMap, prefix: string) {
  for (const l of map.getStyle()?.layers ?? []) if (l.id.startsWith(prefix)) map.removeLayer(l.id);
  for (const s of Object.keys(map.getStyle()?.sources ?? {})) if (s.startsWith(prefix)) map.removeSource(s);
}
function omtSource(map: MLMap): string {
  if (map.getSource("openmaptiles")) return "openmaptiles";
  if (!map.getSource("gv-omt")) map.addSource("gv-omt", { type: "vector", url: OMT_URL });
  return "gv-omt";
}
const kindColor = (fallback: string) =>
  ["coalesce", ["get", ["get", "kind"], ["literal", KIND_COLORS]], fallback] as unknown as string;

const LABEL_FONT = ["Noto Sans Regular"];

/** Overpass point layer for a domain */
function addPointLayer(map: MLMap, domain: Domain, src: string, minzoom = 11) {
  const color = DOMAINS[domain].color;
  map.addLayer(
    {
      id: `${src}-c`,
      type: "circle",
      source: src,
      minzoom,
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 3.5, 16, 7],
        "circle-color": kindColor(color),
        "circle-stroke-color": "#fff",
        "circle-stroke-width": 1.5,
      },
    },
    beforeEvents(map),
  );
  map.addLayer(
    {
      id: `${src}-l`,
      type: "symbol",
      source: src,
      minzoom: 14,
      layout: {
        "text-field": ["coalesce", ["get", "name"], ""],
        "text-font": LABEL_FONT,
        "text-size": 11,
        "text-offset": [0, 1.1],
        "text-anchor": "top",
        "text-optional": true,
      },
      paint: { "text-color": kindColor(color), "text-halo-color": "#fff", "text-halo-width": 1.4 },
    },
    beforeEvents(map),
  );
}

async function getJSON<T>(url: string, signal: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal });
  const j = await r.json();
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `HTTP ${r.status}`);
  return j as T;
}

/* ------------------------------ component ------------------------------ */

/**
 * Operational-domain layers for the Responder app (adapted from the Operator console).
 * Live data comes from the hub's data gateway (`${hubUrl()}/api/...`).
 */
export function DomainLayers({ map }: { map: MLMap | null }) {
  const { state, dispatch } = useField();
  const { domains, view } = state;
  const [styleTick, setStyleTick] = useState(0);
  const satsRef = useRef<Sat[]>([]);
  const [satsLoaded, setSatsLoaded] = useState(0);

  const status = (d: Domain, s: DomainStatus) => dispatch({ type: "domainStatus", d, s });
  const stRef = useRef(state.domainStatus);
  useEffect(() => {
    stRef.current = state.domainStatus;
  });

  useEffect(() => {
    if (!map) return;
    const on = () => setStyleTick((t) => t + 1);
    map.on("style.load", on);
    if (map.isStyleLoaded()) on();
    return () => {
      map.off("style.load", on);
    };
  }, [map]);

  /* ------------------------------ LAND ------------------------------ */
  useEffect(() => {
    if (!map || !styleTick) return;
    const P = "gv-d-land";
    if (!domains.land) {
      removeLayers(map, P);
      return;
    }
    const omt = omtSource(map);
    if (!map.getLayer(`${P}-poi`)) {
      map.addLayer(
        {
          id: `${P}-poi`,
          type: "circle",
          source: omt,
          "source-layer": "poi",
          minzoom: 13,
          filter: ["in", ["get", "subclass"], ["literal", ["hospital", "clinic", "fire_station", "police", "townhall", "school", "college", "university", "place_of_worship", "museum", "attraction", "monument", "castle"]]],
          paint: {
            "circle-radius": 9,
            "circle-color": "#c5221f",
            "circle-opacity": 0.12,
            "circle-stroke-color": "#c5221f",
            "circle-stroke-width": 1,
            "circle-stroke-opacity": 0.5,
          },
        },
        beforeEvents(map),
      );
    }
    ensureSource(map, `${P}-ovp`);
    if (!map.getLayer(`${P}-ovp-c`)) addPointLayer(map, "land", `${P}-ovp`, 12);
  }, [map, styleTick, domains.land]);

  /* ---------------------------- MARITIME ---------------------------- */
  useEffect(() => {
    if (!map || !styleTick) return;
    const P = "gv-d-mar";
    if (!domains.maritime) {
      removeLayers(map, P);
      return;
    }
    if (!map.getSource(`${P}-seamark`)) {
      map.addSource(`${P}-seamark`, {
        type: "raster",
        tiles: ["https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png"],
        tileSize: 256,
        maxzoom: 18,
        attribution: "Seamarks © OpenSeaMap contributors",
      });
      map.addLayer({ id: `${P}-seamark`, type: "raster", source: `${P}-seamark`, minzoom: 9 }, beforeEvents(map));
    }
    ensureSource(map, `${P}-ovp`);
    if (!map.getLayer(`${P}-ovp-c`)) addPointLayer(map, "maritime", `${P}-ovp`, 11);
    ensureSource(map, `${P}-ves`);
    if (!map.getLayer(`${P}-ves`)) {
      map.addLayer(
        {
          id: `${P}-ves`,
          type: "symbol",
          source: `${P}-ves`,
          layout: {
            "icon-image": "gv-ship",
            "icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.45, 12, 0.9],
            "icon-rotate": ["get", "heading"],
            "icon-rotation-alignment": "map",
            "icon-allow-overlap": true,
            "text-field": ["step", ["zoom"], "", 11, ["coalesce", ["get", "name"], ""]],
            "text-font": LABEL_FONT,
            "text-size": 10.5,
            "text-offset": [0, 1.3],
            "text-anchor": "top",
            "text-optional": true,
          },
          paint: {
            "icon-color": [
              "case",
              ["get", "distress"], "#d93025",
              ["match", ["get", "ship_type"], "Passenger", "#1a73e8", "Cargo", "#188038", "Tanker", "#c5221f", "Search & rescue", "#f29900", "Tug / towing", "#8e24aa", "Fishing", "#e37400", "#0b5c8a"],
            ],
            "icon-halo-color": "#fff",
            "icon-halo-width": 1.2,
            "text-color": "#0b3d5c",
            "text-halo-color": "#fff",
            "text-halo-width": 1.2,
          },
        },
        beforeEvents(map),
      );
    }
  }, [map, styleTick, domains.maritime]);

  /* ------------------------------- AIR ------------------------------- */
  useEffect(() => {
    if (!map || !styleTick) return;
    const P = "gv-d-air";
    if (!domains.air) {
      removeLayers(map, P);
      return;
    }
    ensureSource(map, `${P}-ovp`);
    if (!map.getLayer(`${P}-ovp-c`)) addPointLayer(map, "air", `${P}-ovp`, 8);
    ensureSource(map, `${P}-ac`);
    if (!map.getLayer(`${P}-ac`)) {
      map.addLayer({
        id: `${P}-ac`,
        type: "symbol",
        source: `${P}-ac`,
        layout: {
          "icon-image": "gv-plane",
          "icon-size": ["interpolate", ["linear"], ["zoom"], 5, 0.55, 12, 1],
          "icon-rotate": ["get", "track"],
          "icon-rotation-alignment": "map",
          "icon-allow-overlap": true,
          "text-field": ["step", ["zoom"], "", 8, ["coalesce", ["get", "callsign"], ""]],
          "text-font": LABEL_FONT,
          "text-size": 10.5,
          "text-offset": [0, 1.4],
          "text-anchor": "top",
          "text-optional": true,
        },
        paint: {
          "icon-color": [
            "case",
            ["to-boolean", ["get", "emergency"]], "#d93025",
            ["get", "on_ground"], "#9aa0a6",
            ["interpolate", ["linear"], ["coalesce", ["get", "altitude_ft"], 0], 0, "#e37400", 10000, "#1e8e3e", 25000, "#1a73e8", 40000, "#7b1fa2"],
          ],
          "icon-halo-color": "#fff",
          "icon-halo-width": 1.2,
          "text-color": "#283593",
          "text-halo-color": "#fff",
          "text-halo-width": 1.2,
        },
      });
    }
  }, [map, styleTick, domains.air]);

  /* ------------------------------ SPACE ------------------------------ */
  useEffect(() => {
    if (!map || !styleTick) return;
    const P = "gv-d-space";
    if (!domains.space) {
      removeLayers(map, P);
      return;
    }
    ensureSource(map, `${P}-track`);
    ensureSource(map, `${P}-sat`);
    if (!map.getLayer(`${P}-track`)) {
      map.addLayer({
        id: `${P}-track`,
        type: "line",
        source: `${P}-track`,
        paint: { "line-color": "#7b1fa2", "line-width": 2, "line-dasharray": [2, 1.5], "line-opacity": 0.85 },
      });
      map.addLayer({
        id: `${P}-sat`,
        type: "symbol",
        source: `${P}-sat`,
        layout: {
          "icon-image": "gv-sat",
          "icon-size": ["case", ["get", "highlight"], 1, 0.6],
          "icon-allow-overlap": true,
          "text-field": ["case", ["get", "highlight"], ["get", "name"], ""],
          "text-font": LABEL_FONT,
          "text-size": 11,
          "text-offset": [0, 1.2],
          "text-anchor": "top",
          "text-optional": true,
        },
        paint: {
          "icon-color": ["match", ["get", "kind"], "eo", "#7b1fa2", "nav", "#00897b", "station", "#d93025", "weather", "#1565c0", "#5f6368"],
          "icon-halo-color": "#fff",
          "icon-halo-width": 1.5,
          "text-color": "#4a148c",
          "text-halo-color": "#fff",
          "text-halo-width": 1.4,
        },
      });
    }
  }, [map, styleTick, domains.space]);

  /* ------------------------------ CYBER ------------------------------ */
  useEffect(() => {
    if (!map || !styleTick) return;
    const P = "gv-d-cyb";
    if (!domains.cyber) {
      removeLayers(map, P);
      return;
    }
    ensureSource(map, `${P}-cables`);
    ensureSource(map, `${P}-landing`);
    ensureSource(map, `${P}-ovp`);
    if (!map.getLayer(`${P}-cables`)) {
      map.addLayer(
        {
          id: `${P}-cables`,
          type: "line",
          source: `${P}-cables`,
          paint: { "line-color": ["coalesce", ["get", "color"], "#5f6368"], "line-width": ["interpolate", ["linear"], ["zoom"], 2, 1, 8, 2.5], "line-opacity": 0.85 },
        },
        beforeEvents(map),
      );
      map.addLayer(
        {
          id: `${P}-landing`,
          type: "circle",
          source: `${P}-landing`,
          minzoom: 3,
          paint: { "circle-radius": 3.5, "circle-color": "#fff", "circle-stroke-color": "#3c4043", "circle-stroke-width": 1.5 },
        },
        beforeEvents(map),
      );
      addPointLayer(map, "cyber", `${P}-ovp`, 11);
    }
  }, [map, styleTick, domains.cyber]);

  /* ------------------------------ FOREST ----------------------------- */
  useEffect(() => {
    if (!map || !styleTick) return;
    const P = "gv-d-for";
    if (!domains.forest) {
      removeLayers(map, P);
      return;
    }
    const omt = omtSource(map);
    if (!map.getLayer(`${P}-wood`)) {
      map.addLayer(
        {
          id: `${P}-wood`,
          type: "fill",
          source: omt,
          "source-layer": "landcover",
          filter: ["in", ["get", "class"], ["literal", ["wood", "forest"]]],
          paint: { "fill-color": "#2e7d32", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.45, 14, 0.25] },
        },
        beforeEvents(map),
      );
      map.addLayer(
        {
          id: `${P}-wood-line`,
          type: "line",
          source: omt,
          "source-layer": "landcover",
          minzoom: 10,
          filter: ["in", ["get", "class"], ["literal", ["wood", "forest"]]],
          paint: { "line-color": "#1b5e20", "line-width": 0.8, "line-opacity": 0.6 },
        },
        beforeEvents(map),
      );
      ensureSource(map, `${P}-ovp`);
      addPointLayer(map, "forest", `${P}-ovp`, 10);
      ensureSource(map, `${P}-fires`);
      map.addLayer({
        id: `${P}-fires`,
        type: "circle",
        source: `${P}-fires`,
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["coalesce", ["get", "frp"], 1], 1, 4, 100, 12],
          "circle-color": "#ff6d00",
          "circle-opacity": 0.85,
          "circle-stroke-color": "#b71c1c",
          "circle-stroke-width": 1.2,
        },
      });
    }
  }, [map, styleTick, domains.forest]);

  // Icons must exist before symbol layers render
  useEffect(() => {
    if (map && styleTick) addIcons(map);
  }, [map, styleTick]);

  /* --------------------------- data fetching -------------------------- */
  const bboxKey = view.bbox.map((v) => v.toFixed(3)).join(",");
  const zoom = view.zoom;

  // Overpass-backed layers (debounced on view)
  useEffect(() => {
    if (!map || !styleTick) return;
    const ctrl = new AbortController();
    const minZoom: Record<string, number> = { land: 12.5, maritime: 11, air: 9, cyber: 11, forest: 10.5 };
    const src: Record<string, string> = { land: "gv-d-land-ovp", maritime: "gv-d-mar-ovp", air: "gv-d-air-ovp", cyber: "gv-d-cyb-ovp", forest: "gv-d-for-ovp" };
    const t = setTimeout(() => {
      for (const d of ["land", "maritime", "air", "cyber", "forest"] as const) {
        if (!domains[d]) continue;
        if (zoom < minZoom[d]) {
          setData(map, src[d], EMPTY);
          status(d, { note: `Zoom in (≥ ${minZoom[d]}) to load OSM features` });
          continue;
        }
        status(d, { loading: true, note: "Querying OpenStreetMap (Overpass)…" });
        getJSON<GeoJSON.FeatureCollection & { tooLarge?: boolean }>(`${hubUrl()}/api/layers/${d}?bbox=${bboxKey}`, ctrl.signal)
          .then((fc) => {
            setData(map, src[d], fc);
            status(d, fc.tooLarge ? { note: "Area too large for Overpass — zoom in" } : { count: fc.features.length, note: `${fc.features.length} OSM features in view` });
          })
          .catch((e: Error) => e.name !== "AbortError" && status(d, { error: e.message }));
      }
    }, 600);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, styleTick, bboxKey, zoom, domains.land, domains.maritime, domains.air, domains.cyber, domains.forest]);

  // Live aircraft (poll)
  useEffect(() => {
    if (!map || !styleTick || !domains.air) return;
    const ctrl = new AbortController();
    const load = () => {
      if (zoom < 5) {
        setData(map, "gv-d-air-ac", EMPTY);
        return;
      }
      getJSON<GeoJSON.FeatureCollection & { source: string }>(`${hubUrl()}/api/air/aircraft?bbox=${bboxKey}`, ctrl.signal)
        .then((fc) => {
          setData(map, "gv-d-air-ac", fc);
          dispatch({ type: "domainStatus", d: "air", s: { ...stRef.current.air, live: `${fc.features.length} aircraft live · ${fc.source}`, liveError: undefined } });
        })
        .catch((e: Error) => e.name !== "AbortError" && dispatch({ type: "domainStatus", d: "air", s: { ...stRef.current.air, liveError: e.message } }));
    };
    const t = setTimeout(load, 300);
    const id = setInterval(load, 10_000);
    return () => {
      clearTimeout(t);
      clearInterval(id);
      ctrl.abort();
    };
  }, [map, styleTick, domains.air, bboxKey, zoom, dispatch]);

  // Live vessels (poll)
  useEffect(() => {
    if (!map || !styleTick || !domains.maritime) return;
    const ctrl = new AbortController();
    const load = () => {
      if (zoom < 4.5) return;
      getJSON<GeoJSON.FeatureCollection & { source: string; coverage: number[] }>(`${hubUrl()}/api/maritime/vessels?bbox=${bboxKey}`, ctrl.signal)
        .then((fc) => {
          setData(map, "gv-d-mar-ves", fc);
          const [w, s, e, n] = fc.coverage;
          const [vw, vs, ve, vn] = view.bbox;
          const overlaps = vw < e && ve > w && vs < n && vn > s;
          dispatch({
            type: "domainStatus",
            d: "maritime",
            s: {
              ...stRef.current.maritime,
              live: overlaps ? `${fc.features.length} vessels live (AIS)` : "Live AIS covers the Baltic — try the Helsinki preset",
              liveError: undefined,
            },
          });
        })
        .catch((e: Error) => e.name !== "AbortError" && dispatch({ type: "domainStatus", d: "maritime", s: { ...stRef.current.maritime, liveError: e.message } }));
    };
    const t = setTimeout(load, 300);
    const id = setInterval(load, 30_000);
    return () => {
      clearTimeout(t);
      clearInterval(id);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, styleTick, domains.maritime, bboxKey, zoom, dispatch]);

  // Submarine cables (once)
  useEffect(() => {
    if (!map || !styleTick || !domains.cyber) return;
    const ctrl = new AbortController();
    getJSON<{ cables: GeoJSON.FeatureCollection; landings: GeoJSON.FeatureCollection }>(`${hubUrl()}/api/cyber/cables`, ctrl.signal)
      .then((r) => {
        setData(map, "gv-d-cyb-cables", r.cables);
        setData(map, "gv-d-cyb-landing", r.landings);
      })
      .catch((e: Error) => e.name !== "AbortError" && dispatch({ type: "domainStatus", d: "cyber", s: { error: e.message } }));
    return () => ctrl.abort();
  }, [map, styleTick, domains.cyber, dispatch]);

  // Active fires
  useEffect(() => {
    if (!map || !styleTick || !domains.forest || zoom < 5) return;
    const ctrl = new AbortController();
    getJSON<GeoJSON.FeatureCollection & { configured: boolean }>(`${hubUrl()}/api/forest/fires?bbox=${bboxKey}`, ctrl.signal)
      .then((fc) => setData(map, "gv-d-for-fires", fc))
      .catch(() => {});
    return () => ctrl.abort();
  }, [map, styleTick, domains.forest, bboxKey, zoom]);

  // Satellites: load TLEs once, propagate every 2 s
  useEffect(() => {
    if (!domains.space || satsRef.current.length) return;
    const ctrl = new AbortController();
    dispatch({ type: "domainStatus", d: "space", s: { loading: true, note: "Loading orbital elements…" } });
    getJSON<{ tles: Tle[] }>(`${hubUrl()}/api/space/satellites?groups=stations,resource,galileo`, ctrl.signal)
      .then((r) => {
        satsRef.current = buildSats(r.tles).filter((s) => s.kind !== "station" || /ISS \(ZARYA\)|CSS \(TIANHE\)/.test(s.tle.name));
        setSatsLoaded(satsRef.current.length);
      })
      .catch((e: Error) => e.name !== "AbortError" && dispatch({ type: "domainStatus", d: "space", s: { error: e.message } }));
    return () => ctrl.abort();
  }, [domains.space, dispatch]);

  const inspectedSat = state.inspect?.domain === "space" ? state.inspect.id : null;
  useEffect(() => {
    if (!map || !styleTick || !domains.space || !satsLoaded) return;
    const tick = () => {
      const now = new Date();
      const features: GeoJSON.Feature[] = [];
      for (const s of satsRef.current) {
        const p = position(s.rec, now);
        if (!p) continue;
        features.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: p.point },
          properties: {
            id: String(s.tle.norad),
            name: s.tle.name,
            kind: s.kind,
            group: s.tle.group,
            alt_km: Math.round(p.alt_km),
            speed_kms: +p.speed_kms.toFixed(2),
            highlight: /SENTINEL|ISS \(ZARYA\)/.test(s.tle.name) || String(s.tle.norad) === inspectedSat,
          },
        });
      }
      setData(map, "gv-d-space-sat", { type: "FeatureCollection", features });
      const sel = satsRef.current.find((s) => String(s.tle.norad) === inspectedSat);
      setData(
        map,
        "gv-d-space-track",
        sel ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: groundTrack(sel.rec, now, 100) } }] } : EMPTY,
      );
      const eo = satsRef.current.filter((s) => /SENTINEL/.test(s.tle.name)).length;
      dispatch({ type: "domainStatus", d: "space", s: { live: `${features.length} satellites tracked · ${eo} Copernicus Sentinels` } });
    };
    tick();
    const id = setInterval(tick, 2000);
    return () => clearInterval(id);
  }, [map, styleTick, domains.space, satsLoaded, inspectedSat, dispatch]);

  // Globe projection while Space is on
  useEffect(() => {
    if (!map || !styleTick) return;
    try {
      map.setProjection({ type: domains.space ? "globe" : "mercator" });
    } catch {}
  }, [map, styleTick, domains.space]);

  /* ------------------------------- clicks ------------------------------ */
  useEffect(() => {
    if (!map) return;
    const layerDomain: [string, Domain][] = [
      ["gv-d-air-ac", "air"],
      ["gv-d-mar-ves", "maritime"],
      ["gv-d-space-sat", "space"],
      ["gv-d-land-ovp-c", "land"],
      ["gv-d-mar-ovp-c", "maritime"],
      ["gv-d-air-ovp-c", "air"],
      ["gv-d-cyb-ovp-c", "cyber"],
      ["gv-d-cyb-landing", "cyber"],
      ["gv-d-for-ovp-c", "forest"],
      ["gv-d-for-fires", "forest"],
      ["gv-d-cyb-cables", "cyber"],
    ];
    const onClick = (e: MapMouseEvent) => {
      const layers = layerDomain.map(([l]) => l).filter((l) => map.getLayer(l));
      if (!layers.length) return;
      const hits = map.queryRenderedFeatures([[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]], { layers });
      const f = hits[0] as MapGeoJSONFeature | undefined;
      if (!f) return;
      const domain = layerDomain.find(([l]) => l === f.layer.id)![1];
      dispatch({ type: "inspect", i: describe(f, domain, [e.lngLat.lng, e.lngLat.lat]) });
    };
    const ids = layerDomain.map(([l]) => l);
    const enter = () => (map.getCanvas().style.cursor = "pointer");
    const leave = () => (map.getCanvas().style.cursor = "");
    map.on("click", onClick);
    for (const l of ids) {
      map.on("mouseenter", l, enter);
      map.on("mouseleave", l, leave);
    }
    return () => {
      map.off("click", onClick);
      for (const l of ids) {
        map.off("mouseenter", l, enter);
        map.off("mouseleave", l, leave);
      }
    };
  }, [map, dispatch]);

  return null;
}

function describe(f: MapGeoJSONFeature, domain: Domain, click: LngLat) {
  const p = f.properties as Record<string, unknown>;
  const pt: LngLat = f.geometry.type === "Point" ? (f.geometry.coordinates as LngLat) : click;
  const id = String(p.id ?? (p.osm_type ? `${p.osm_type}/${p.osm_id}` : (f.id ?? Math.random())));
  switch (f.layer.id) {
    case "gv-d-air-ac":
      return { domain, id, point: pt, props: p, title: String(p.callsign || p.registration || p.id), subtitle: [p.type, p.description].filter(Boolean).join(" · ") || "Aircraft" };
    case "gv-d-mar-ves":
      return { domain, id, point: pt, props: p, title: String(p.name || `MMSI ${p.mmsi}`), subtitle: `${p.ship_type} · ${p.status}` };
    case "gv-d-space-sat":
      return { domain, id, point: pt, props: p, title: String(p.name), subtitle: `${String(p.kind).toUpperCase()} satellite · ${p.alt_km} km` };
    case "gv-d-cyb-cables":
      return { domain, id: String(p.id ?? p.feature_id), point: click, props: p, title: String(p.name), subtitle: "Submarine telecom cable" };
    case "gv-d-cyb-landing":
      return { domain, id: String(p.id ?? p.name), point: pt, props: p, title: String(p.name), subtitle: "Cable landing station" };
    case "gv-d-for-fires":
      return { domain, id, point: pt, props: p, title: "Active fire detection", subtitle: `${p.satellite ?? "VIIRS"} · ${p.acquired ?? ""}` };
    default:
      return { domain, id, point: pt, props: p, title: String(p.name || kindLabel(String(p.kind ?? "Feature"))), subtitle: kindLabel(String(p.kind ?? "")) };
  }
}
