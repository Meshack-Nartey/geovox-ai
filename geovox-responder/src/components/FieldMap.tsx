"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { Map as MLMap, setWorkerUrl, type GeoJSONSource, type MapMouseEvent } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import { circlePolygon } from "@geovox/shared/geo";
import type { GeoEvent } from "@geovox/shared/types";
import { setHintMap } from "@geovox/shared/map-hints";
import { missionColor } from "@geovox/shared/missions";
import { ACTIVE, setLastView, useField } from "@/lib/field-store";
import { BASE_STYLES } from "@/lib/mapStyles";
import { DomainLayers } from "./DomainLayers";

setWorkerUrl("/vendor/maplibre-gl-worker.mjs");

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const FONT = ["Noto Sans Bold"];
const CAT_COLOR: Record<string, string> = {
  flooding: "#1f6fd1", blockage: "#d9620b", fire: "#d1352b", medical: "#c0266d", infrastructure: "#6b4fd8",
  shelter: "#1b8a4a", hazard: "#9a6b00", sighting: "#0f7f8c", maritime: "#0b5c8a", aviation: "#4b5bb5", cyber: "#3c4043",
};
const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features });

function setup(map: MLMap) {
  for (const id of ["area", "acc", "route", "dest", "team", "incidents", "me"]) if (!map.getSource(id)) map.addSource(id, { type: "geojson", data: EMPTY });
  // Mission area of operations (under everything else)
  map.addLayer({ id: "area-fill", type: "fill", source: "area", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.06 } });
  map.addLayer({
    id: "area-line",
    type: "line",
    source: "area",
    layout: { "line-join": "round" },
    paint: { "line-color": ["get", "color"], "line-width": 2.5, "line-dasharray": [3, 1.5] },
  });
  // Outline only: translucent fills of many reports at one spot add up to an opaque disc.
  map.addLayer({ id: "incidents-halo", type: "line", source: "incidents", filter: ["==", ["geometry-type"], "Polygon"], paint: { "line-color": ["get", "color"], "line-width": 1.2, "line-opacity": 0.45, "line-dasharray": [2, 2] } });
  map.addLayer({
    id: "incidents",
    type: "circle",
    source: "incidents",
    filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-radius": 9, "circle-color": ["get", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": 2.5 },
  });
  map.addLayer({ id: "acc", type: "fill", source: "acc", paint: { "fill-color": "#e8710a", "fill-opacity": 0.12 } });
  map.addLayer({ id: "route-casing", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#fff", "line-width": 12 } });
  map.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#1a73e8", "line-width": 7 } });
  map.addLayer({ id: "dest", type: "circle", source: "dest", paint: { "circle-radius": 11, "circle-color": "#0f9d58", "circle-stroke-color": "#fff", "circle-stroke-width": 4 } });
  map.addLayer({
    id: "dest-label",
    type: "symbol",
    source: "dest",
    layout: { "text-field": ["get", "label"], "text-font": FONT, "text-size": 13, "text-offset": [0, 1.5], "text-anchor": "top" },
    paint: { "text-color": "#0b6b3a", "text-halo-color": "#fff", "text-halo-width": 2 },
  });
  map.addLayer({
    id: "team",
    type: "circle",
    source: "team",
    paint: {
      "circle-radius": 7,
      "circle-color": ["case", ["get", "operator"], "#0b3d91", "#1a73e8"],
      "circle-opacity": ["case", ["get", "online"], 1, 0.45],
      "circle-stroke-color": "#fff",
      "circle-stroke-width": 2,
    },
  });
  map.addLayer({
    id: "team-label",
    type: "symbol",
    source: "team",
    layout: { "text-field": ["get", "callsign"], "text-font": FONT, "text-size": 11, "text-offset": [0, 1.2], "text-anchor": "top" },
    paint: { "text-color": "#174ea6", "text-halo-color": "#fff", "text-halo-width": 1.6 },
  });
  map.addLayer({ id: "me", type: "circle", source: "me", paint: { "circle-radius": 11, "circle-color": "#e8710a", "circle-stroke-color": "#fff", "circle-stroke-width": 4 } });
}

const LONG_PRESS_MS = 550;
const MOVE_TOLERANCE_PX = 10;

export function FieldMap({ onIncident, onLongPress }: { onIncident: (e: GeoEvent) => void; onLongPress?: () => void }) {
  const { state, dispatch, myTask, myMission } = useField();
  const el = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  // bumps on every style load (initial + base-map switches) so layers/data are re-applied
  const [styleTick, setStyleTick] = useState(0);
  const initialStyle = useRef(state.baseStyle);

  useEffect(() => {
    if (!el.current) return;
    const m = new MLMap({
      container: el.current,
      style: BASE_STYLES[initialStyle.current].style,
      center: [2.3488, 48.8534],
      zoom: 13,
      attributionControl: { compact: true },
    });
    m.on("style.load", () => {
      setup(m);
      setStyleTick((t) => t + 1);
    });
    // Start the attribution collapsed to its (i) button on phones — it stays one tap away.
    m.once("load", () => {
      if (window.innerWidth < 640) m.getContainer().querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
    });
    // any manual pan stops following
    m.on("dragstart", () => dispatch({ type: "follow", on: false }));
    m.on("moveend", () => {
      const b = m.getBounds();
      const c = m.getCenter();
      const bbox: [number, number, number, number] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
      setLastView({ bbox, center: [c.lng, c.lat] });
      dispatch({ type: "view", v: { bbox, center: [c.lng, c.lat], zoom: m.getZoom() } });
    });
    setMap(m);
    setHintMap(m); // voice reports read the visible place names as Whisper hints
    return () => {
      setHintMap(null);
      m.remove();
    };
  }, [dispatch]);

  const me = state.me;
  const data = useMemo(() => {
    const team = Object.values(state.personnel)
      .filter((p) => p.id !== me?.id && p.position)
      .map((p) => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: p.position!.point }, properties: { callsign: p.callsign, online: p.online, operator: p.role === "operator" } }));
    const inc: GeoJSON.Feature[] = [];
    for (const e of state.events) {
      if (e.status === "rejected") continue;
      const color = CAT_COLOR[e.category] ?? "#5f6368";
      // an unresolved location is a placeholder, not a real uncertainty zone
      if (e.location.resolution !== "approximate")
        inc.push({ type: "Feature", geometry: circlePolygon(e.location.point, e.location.radius_m, 32), properties: { color } });
      inc.push({ type: "Feature", geometry: { type: "Point", coordinates: e.location.point }, properties: { color, id: e.id } });
    }
    const mine: GeoJSON.Feature[] = me?.position ? [{ type: "Feature", geometry: { type: "Point", coordinates: me.position.point }, properties: {} }] : [];
    const acc: GeoJSON.Feature[] =
      me?.position && (me.position.accuracy_m ?? 0) > 10 ? [{ type: "Feature", geometry: circlePolygon(me.position.point, Math.min(me.position.accuracy_m!, 1500), 40), properties: {} }] : [];
    const t = myTask && ACTIVE.includes(myTask.status) ? myTask : undefined;
    const area = myMission?.area;
    return {
      area: fc(area ? [{ type: "Feature", geometry: area.geometry, properties: { color: missionColor(myMission.id) } }] : []),
      team: fc(team),
      incidents: fc(inc),
      me: fc(mine),
      acc: fc(acc),
      route: fc(t?.route ? [{ type: "Feature", geometry: t.route.geometry, properties: {} }] : []),
      dest: fc(t ? [{ type: "Feature", geometry: { type: "Point", coordinates: t.destination.point }, properties: { label: t.destination.label } }] : []),
    };
  }, [state.personnel, state.events, me, myTask, myMission]);

  useEffect(() => {
    if (!map || !styleTick) return;
    for (const [k, v] of Object.entries(data)) (map.getSource(k) as GeoJSONSource | undefined)?.setData(v);
  }, [map, styleTick, data]);

  // Space environment: zoom out to the globe; back to street level when it's switched off
  const spaceOn = state.domains.space;
  const firstSpace = useRef(true);
  useEffect(() => {
    if (!map) return;
    if (firstSpace.current) {
      firstSpace.current = false;
      if (!spaceOn) return;
    }
    if (spaceOn) map.flyTo({ zoom: 1.6, pitch: 0, bearing: 0, duration: 1600 });
    else map.flyTo({ zoom: 14, duration: 1200, ...(state.me?.position ? { center: state.me.position.point } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, spaceOn]);

  // Base map (Streets / Light / Dark / Satellite)
  useEffect(() => {
    if (!map || state.baseStyle === initialStyle.current) return;
    initialStyle.current = state.baseStyle;
    map.setStyle(BASE_STYLES[state.baseStyle].style, { diff: false });
  }, [map, state.baseStyle]);

  // Overlay visibility
  useEffect(() => {
    if (!map || !styleTick) return;
    const vis = (ids: string[], on: boolean) => ids.forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", on ? "visible" : "none"));
    vis(["incidents"], state.overlays.incidents);
    vis(["incidents-halo"], state.overlays.incidents && state.overlays.uncertainty);
    vis(["acc"], state.overlays.uncertainty);
    vis(["team", "team-label"], state.overlays.team);
  }, [map, styleTick, state.overlays]);

  // 3D buildings
  useEffect(() => {
    if (!map || !styleTick) return;
    const builtIn = map.getLayer("building-3d");
    if (state.threeD) {
      if (!map.getLayer("gv-3d")) {
        let src = "openmaptiles";
        if (!map.getSource(src)) {
          src = "gv-omt";
          if (!map.getSource(src)) map.addSource(src, { type: "vector", url: "https://tiles.openfreemap.org/planet" });
        }
        map.addLayer(
          {
            id: "gv-3d",
            type: "fill-extrusion",
            source: src,
            "source-layer": "building",
            minzoom: 13,
            paint: {
              "fill-extrusion-color": ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 10], 0, "#e8e4dc", 30, "#d6d0c4", 80, "#b8c4d6", 200, "#8fa5c9"],
              "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 13, 0, 14.5, ["coalesce", ["get", "render_height"], 10]],
              "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
              "fill-extrusion-opacity": 0.9,
            },
          },
          map.getLayer("incidents-halo") ? "incidents-halo" : undefined,
        );
      }
      if (builtIn) map.setLayoutProperty("building-3d", "visibility", "none");
      if (map.getPitch() < 30) map.easeTo({ pitch: 55, zoom: Math.max(map.getZoom(), 15.5), duration: 900 });
    } else {
      if (map.getLayer("gv-3d")) map.removeLayer("gv-3d");
      if (builtIn) map.setLayoutProperty("building-3d", "visibility", "visible");
      if (map.getPitch() > 0) map.easeTo({ pitch: 0, duration: 700 });
    }
  }, [map, styleTick, state.threeD]);

  // Follow me (and show the whole route when a new task arrives)
  const pos = me?.position?.point;
  const taskKey = myTask ? `${myTask.id}:${!!myTask.route}` : null;
  useEffect(() => {
    if (!map || !state.follow || !pos || state.domains.space) return;
    map.easeTo({ center: pos, zoom: Math.max(map.getZoom(), 15), duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, state.follow, pos?.[0], pos?.[1]]);
  useEffect(() => {
    if (!map || !myTask?.route) return;
    const pts = myTask.route.geometry.coordinates as [number, number][];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    map.fitBounds(
      [
        [Math.min(...xs), Math.min(...ys)],
        [Math.max(...xs), Math.max(...ys)],
      ],
      { padding: { top: 190, bottom: 200, left: 40, right: 40 }, maxZoom: 16, duration: 900 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, taskKey]);

  // "Show mission area"
  useEffect(() => {
    const b = myMission?.area?.bbox;
    if (!map || !state.areaFocus || !b) return;
    map.fitBounds(
      [
        [b[0], b[1]],
        [b[2], b[3]],
      ],
      { padding: { top: 170, bottom: 190, left: 40, right: 80 }, maxZoom: 15, duration: 1200, pitch: 0 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, state.areaFocus]);

  // Tap an incident
  useEffect(() => {
    if (!map) return;
    const onClick = (e: MapMouseEvent & { features?: { properties: Record<string, unknown> }[] }) => {
      const id = e.features?.[0]?.properties.id as string | undefined;
      const ev = state.events.find((x) => x.id === id);
      if (ev) onIncident(ev);
    };
    map.on("click", "incidents", onClick);
    return () => {
      map.off("click", "incidents", onClick);
    };
  }, [map, state.events, onIncident]);

  // Gesture: long-press anywhere on the map (no movement) starts a voice report.
  const pressRef = useRef<{ id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const pointers = useRef(new Set<number>());
  const cancelPress = () => {
    if (pressRef.current) clearTimeout(pressRef.current.timer);
    pressRef.current = null;
  };
  useEffect(() => {
    if (!map) return;
    map.on("dragstart", cancelPress);
    map.on("zoomstart", cancelPress);
    return () => {
      map.off("dragstart", cancelPress);
      map.off("zoomstart", cancelPress);
    };
  }, [map]);

  return (
    <div
      className="absolute inset-0"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        pointers.current.add(e.pointerId);
        cancelPress();
        if (!onLongPress || pointers.current.size > 1 || (e.pointerType === "mouse" && e.button !== 0)) return;
        const timer = setTimeout(() => {
          pressRef.current = null;
          navigator.vibrate?.(30);
          onLongPress();
        }, LONG_PRESS_MS);
        pressRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, timer };
      }}
      onPointerMove={(e) => {
        const p = pressRef.current;
        if (p && p.id === e.pointerId && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_TOLERANCE_PX) cancelPress();
      }}
      onPointerUp={(e) => {
        pointers.current.delete(e.pointerId);
        cancelPress();
      }}
      onPointerCancel={(e) => {
        pointers.current.delete(e.pointerId);
        cancelPress();
      }}
    >
      <div ref={el} className="h-full w-full" />
      <DomainLayers map={map} />
    </div>
  );
}
