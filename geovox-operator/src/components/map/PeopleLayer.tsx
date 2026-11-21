"use client";

import { apiUrl } from "@/lib/hub-url";
import type { GeoJSONSource, Map as MLMap, MapMouseEvent } from "maplibre-gl";
import { useEffect, useMemo, useState } from "react";
import { circlePolygon } from "@/lib/geo";
import { ACTIVE_TASK, useGeoVox } from "@/lib/store";
import type { LngLat } from "@/lib/types";
import { useMap } from "./MapView";

const SRC = { people: "gv-p-people", acc: "gv-p-acc", trails: "gv-p-trails", routes: "gv-p-routes", dest: "gv-p-dest" } as const;
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const FONT = ["Noto Sans Bold"];
const STALE_MS = 5 * 60_000;

function addLayers(map: MLMap) {
  for (const s of Object.values(SRC)) if (!map.getSource(s)) map.addSource(s, { type: "geojson", data: EMPTY });
  if (map.getLayer("gv-p-trails")) return;
  map.addLayer({
    id: "gv-p-trails",
    type: "line",
    source: SRC.trails,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": ["get", "color"], "line-width": 2.5, "line-opacity": 0.45, "line-dasharray": [1, 1.5] },
  });
  map.addLayer({ id: "gv-p-acc", type: "fill", source: SRC.acc, paint: { "fill-color": ["get", "color"], "fill-opacity": 0.1 } });
  map.addLayer({
    id: "gv-p-route-casing",
    type: "line",
    source: SRC.routes,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#ffffff", "line-width": ["case", ["get", "selected"], 11, 9] },
  });
  map.addLayer({
    id: "gv-p-route",
    type: "line",
    source: SRC.routes,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": ["case", ["get", "mine"], "#1a73e8", "#0f9d58"], "line-width": ["case", ["get", "selected"], 7, 5] },
  });
  map.addLayer({
    id: "gv-p-dest",
    type: "circle",
    source: SRC.dest,
    paint: {
      "circle-radius": 8,
      "circle-color": ["case", ["get", "mine"], "#1a73e8", "#0f9d58"],
      "circle-stroke-color": "#fff",
      "circle-stroke-width": 3,
    },
  });
  map.addLayer({
    id: "gv-p-dest-label",
    type: "symbol",
    source: SRC.dest,
    layout: {
      "text-field": ["get", "label"],
      "text-font": FONT,
      "text-size": 12,
      "text-offset": [0, 1.3],
      "text-anchor": "top",
      "text-max-width": 14,
    },
    paint: { "text-color": ["case", ["get", "mine"], "#174ea6", "#0b6b3a"], "text-halo-color": "#fff", "text-halo-width": 1.6 },
  });
  map.addLayer({
    id: "gv-p-people",
    type: "circle",
    source: SRC.people,
    paint: {
      "circle-radius": ["case", ["get", "me"], 10, 8],
      "circle-color": ["get", "color"],
      "circle-opacity": ["case", ["get", "online"], 1, 0.5],
      "circle-stroke-color": ["case", ["get", "outside"], "#d93025", ["get", "selected"], "#202124", "#ffffff"],
      "circle-stroke-width": ["case", ["get", "me"], 4, 2.5],
    },
  });
  map.addLayer({
    id: "gv-p-people-label",
    type: "symbol",
    source: SRC.people,
    layout: {
      "text-field": ["get", "callsign"],
      "text-font": FONT,
      "text-size": 11.5,
      "text-offset": [0, 1.35],
      "text-anchor": "top",
      "text-allow-overlap": true,
    },
    paint: { "text-color": ["get", "color"], "text-halo-color": "#fff", "text-halo-width": 1.8 },
  });
}

const set = (map: MLMap, id: string, data: GeoJSON.FeatureCollection) => (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);

export function PeopleLayer() {
  const map = useMap();
  const { state, dispatch, setMyPosition, send } = useGeoVox();
  const [styleTick, setStyleTick] = useState(0);

  useEffect(() => {
    if (!map) return;
    const on = () => {
      addLayers(map);
      setStyleTick((t) => t + 1);
    };
    map.on("style.load", on);
    if (map.isStyleLoaded()) on();
    return () => {
      map.off("style.load", on);
    };
  }, [map]);

  const meId = state.me?.id;
  const data = useMemo(() => {
    const now = state.now;
    const people: GeoJSON.Feature[] = [];
    const acc: GeoJSON.Feature[] = [];
    const trails: GeoJSON.Feature[] = [];
    const outside = new Set(Object.values(state.missions).flatMap((m) => (m.status === "active" ? m.outside_ids : [])));
    for (const p of Object.values(state.personnel)) {
      const color = p.id === meId ? "#e8710a" : p.role === "operator" ? "#0b3d91" : "#1a73e8";
      if (p.position) {
        const stale = now - Date.parse(p.position.at) > STALE_MS;
        people.push({
          type: "Feature",
          geometry: { type: "Point", coordinates: p.position.point },
          properties: {
            id: p.id,
            callsign: outside.has(p.id) ? `⚠ ${p.callsign}` : p.callsign,
            color,
            me: p.id === meId,
            online: p.online && !stale,
            selected: p.id === state.selectedPersonId,
            outside: outside.has(p.id),
          },
        });
        if (p.online && (p.position.accuracy_m ?? 0) > 15)
          acc.push({ type: "Feature", geometry: circlePolygon(p.position.point, Math.min(p.position.accuracy_m!, 2000), 40), properties: { color } });
      }
      const tr = state.tracks[p.id];
      if (state.overlays.trails && tr && tr.length > 1)
        trails.push({ type: "Feature", geometry: { type: "LineString", coordinates: tr.map(([x, y]) => [x, y]) }, properties: { color } });
    }
    const routes: GeoJSON.Feature[] = [];
    const dest: GeoJSON.Feature[] = [];
    for (const t of Object.values(state.tasks)) {
      if (!ACTIVE_TASK.includes(t.status)) continue;
      const mine = t.assignee_id === meId;
      const selected = t.id === state.selectedTaskId;
      const who = state.personnel[t.assignee_id]?.callsign ?? "?";
      if (t.route) routes.push({ type: "Feature", geometry: t.route.geometry, properties: { id: t.id, mine, selected } });
      dest.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: t.destination.point },
        properties: { id: t.id, mine, label: `${who} → ${t.destination.label}` },
      });
    }
    const fc = (f: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: f });
    return { people: fc(people), acc: fc(acc), trails: fc(trails), routes: fc(routes), dest: fc(dest) };
  }, [state.personnel, state.tracks, state.tasks, state.missions, state.selectedPersonId, state.selectedTaskId, state.overlays.trails, state.now, meId]);

  useEffect(() => {
    if (!map || !styleTick) return;
    set(map, SRC.people, data.people);
    set(map, SRC.acc, data.acc);
    set(map, SRC.trails, data.trails);
    set(map, SRC.routes, data.routes);
    set(map, SRC.dest, data.dest);
  }, [map, styleTick, data]);

  // Clicks: people → person panel, routes/destinations → task panel
  useEffect(() => {
    if (!map) return;
    const onPerson = (e: MapMouseEvent & { features?: { properties: Record<string, unknown> }[] }) => {
      const id = e.features?.[0]?.properties.id as string | undefined;
      if (id) dispatch({ type: "selectPerson", id });
    };
    const onTask = (e: MapMouseEvent & { features?: { properties: Record<string, unknown> }[] }) => {
      const id = e.features?.[0]?.properties.id as string | undefined;
      if (id) dispatch({ type: "selectTask", id });
    };
    const pointer = () => (map.getCanvas().style.cursor = "pointer");
    const reset = () => (map.getCanvas().style.cursor = "");
    map.on("click", "gv-p-people", onPerson);
    map.on("click", "gv-p-route", onTask);
    map.on("click", "gv-p-dest", onTask);
    for (const l of ["gv-p-people", "gv-p-route", "gv-p-dest"]) {
      map.on("mouseenter", l, pointer);
      map.on("mouseleave", l, reset);
    }
    return () => {
      map.off("click", "gv-p-people", onPerson);
      map.off("click", "gv-p-route", onTask);
      map.off("click", "gv-p-dest", onTask);
      for (const l of ["gv-p-people", "gv-p-route", "gv-p-dest"]) {
        map.off("mouseenter", l, pointer);
        map.off("mouseleave", l, reset);
      }
    };
  }, [map, dispatch]);

  // Camera follows selection: person → their position, task → whole route
  const selPerson = state.selectedPersonId ? state.personnel[state.selectedPersonId] : null;
  const selPersonKey = selPerson?.position ? `${selPerson.id}` : null;
  useEffect(() => {
    if (!map || !selPerson?.position) return;
    map.flyTo({ center: selPerson.position.point, zoom: Math.max(map.getZoom(), 15), duration: 900 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selPersonKey]);

  const selTask = state.selectedTaskId ? state.tasks[state.selectedTaskId] : null;
  // refit when the selection changes or its first route arrives — not on every re-route
  const selTaskKey = selTask ? `${selTask.id}:${!!selTask.route}` : null;
  useEffect(() => {
    if (!map || !selTask) return;
    const pts: LngLat[] = selTask.route ? (selTask.route.geometry.coordinates as LngLat[]) : [selTask.destination.point];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const desktop = window.innerWidth >= 768;
    map.fitBounds(
      [
        [Math.min(...xs) - 0.002, Math.min(...ys) - 0.002],
        [Math.max(...xs) + 0.002, Math.max(...ys) + 0.002],
      ],
      { padding: { left: desktop && state.panelOpen ? 450 : 40, right: 90, top: 150, bottom: desktop ? 130 : window.innerHeight * 0.55 }, maxZoom: 16.5, duration: 1000 },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selTaskKey]);

  // Click-to-place modes: my own position, or a dispatch destination
  const dispatchingFor = state.dispatchingFor;
  useEffect(() => {
    if (!map || (!state.placingMe && !dispatchingFor)) return;
    const canvas = map.getCanvas();
    canvas.style.cursor = "crosshair";
    const onClick = async (e: MapMouseEvent) => {
      const point: LngLat = [e.lngLat.lng, e.lngLat.lat];
      if (state.placingMe) return setMyPosition(point);
      if (!dispatchingFor) return;
      dispatch({ type: "dispatching", id: null });
      const place = await fetch(apiUrl(`/api/osm/reverse?lat=${point[1]}&lon=${point[0]}`))
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      send({
        t: "task.create",
        assignee_id: dispatchingFor,
        destination: { point, label: (place as { name?: string } | null)?.name || `${point[1].toFixed(5)}, ${point[0].toFixed(5)}` },
      });
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      dispatch({ type: "placingMe", on: false });
      dispatch({ type: "dispatching", id: null });
    };
    map.on("click", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      canvas.style.cursor = "";
      map.off("click", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [map, state.placingMe, dispatchingFor, setMyPosition, send, dispatch]);

  return null;
}
