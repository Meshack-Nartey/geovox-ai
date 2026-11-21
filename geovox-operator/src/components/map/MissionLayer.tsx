"use client";

import type { GeoJSONSource, Map as MLMap, MapLayerMouseEvent, MapMouseEvent } from "maplibre-gl";
import { useEffect, useMemo, useState } from "react";
import { useGeoVox } from "@/lib/store";
import { isOpen, missionColor } from "@/lib/missions";
import type { LngLat } from "@/lib/types";
import { useMap } from "./MapView";

const SRC = { areas: "gv-m-areas", labels: "gv-m-labels", draw: "gv-m-draw" } as const;
const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const FONT = ["Noto Sans Bold"];

function addLayers(map: MLMap) {
  for (const s of Object.values(SRC)) if (!map.getSource(s)) map.addSource(s, { type: "geojson", data: EMPTY });
  if (map.getLayer("gv-m-fill")) return;
  map.addLayer({
    id: "gv-m-fill",
    type: "fill",
    source: SRC.areas,
    paint: { "fill-color": ["get", "color"], "fill-opacity": ["case", ["get", "selected"], 0.13, 0.06] },
  });
  map.addLayer({
    id: "gv-m-line",
    type: "line",
    source: SRC.areas,
    filter: ["==", ["get", "status"], "active"],
    layout: { "line-join": "round" },
    paint: { "line-color": ["get", "color"], "line-width": ["case", ["get", "selected"], 3.5, 2.2] },
  });
  map.addLayer({
    id: "gv-m-line-planned",
    type: "line",
    source: SRC.areas,
    filter: ["!=", ["get", "status"], "active"],
    layout: { "line-join": "round" },
    paint: { "line-color": ["get", "color"], "line-width": ["case", ["get", "selected"], 3, 2], "line-dasharray": [2, 1.5] },
  });
  map.addLayer({
    id: "gv-m-label",
    type: "symbol",
    source: SRC.labels,
    minzoom: 2.5,
    layout: { "text-field": ["get", "name"], "text-font": FONT, "text-size": 13, "text-max-width": 12 },
    paint: { "text-color": ["get", "color"], "text-halo-color": "#fff", "text-halo-width": 2 },
  });
  map.addLayer({
    id: "gv-m-draw-line",
    type: "line",
    source: SRC.draw,
    filter: ["==", ["geometry-type"], "LineString"],
    paint: { "line-color": "#e37400", "line-width": 2.5, "line-dasharray": [1.5, 1] },
  });
  map.addLayer({
    id: "gv-m-draw-pts",
    type: "circle",
    source: SRC.draw,
    filter: ["==", ["geometry-type"], "Point"],
    paint: { "circle-radius": 5, "circle-color": "#fff", "circle-stroke-color": "#e37400", "circle-stroke-width": 2.5 },
  });
}

const set = (map: MLMap, id: string, data: GeoJSON.FeatureCollection) => (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);

/** Mission areas of operations (planned = dashed, active = solid) + the polygon being drawn. */
export function MissionLayer() {
  const map = useMap();
  const { state, dispatch } = useGeoVox();
  const [styleTick, setStyleTick] = useState(0);
  const ed = state.missionEditor;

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

  const areas = useMemo(() => {
    const features: GeoJSON.Feature[] = [];
    for (const m of Object.values(state.missions)) {
      if (!m.area || ed?.draft.id === m.id) continue; // the editor shows the draft instead
      if (!isOpen(m) && m.id !== state.selectedMissionId) continue;
      features.push({
        type: "Feature",
        geometry: m.area.geometry,
        properties: { id: m.id, name: m.name, color: missionColor(m.id), status: m.status, selected: m.id === state.selectedMissionId },
      });
    }
    if (ed?.draft.area && !ed.drawing)
      features.push({
        type: "Feature",
        geometry: ed.draft.area.geometry,
        properties: { id: "__draft", name: ed.draft.name || ed.draft.area.label, color: "#e37400", status: "planned", selected: true },
      });
    return { type: "FeatureCollection", features } as GeoJSON.FeatureCollection;
  }, [state.missions, state.selectedMissionId, ed]);

  // One label per area, at the centre of its largest ring's bounding box (tiles would repeat polygon labels).
  const labels = useMemo(
    () =>
      ({
        type: "FeatureCollection",
        features: areas.features.map((f) => {
          const g = f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon;
          const rings = g.type === "Polygon" ? [g.coordinates[0]] : g.coordinates.map((p) => p[0]);
          const ring = rings.reduce((a, b) => (b.length > a.length ? b : a));
          const xs = ring.map((p) => p[0]);
          const ys = ring.map((p) => p[1]);
          return {
            type: "Feature",
            geometry: { type: "Point", coordinates: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2] },
            properties: f.properties,
          };
        }),
      }) as GeoJSON.FeatureCollection,
    [areas],
  );

  const draw = useMemo(() => {
    const pts = ed?.drawing ? ed.drawPts : [];
    const features: GeoJSON.Feature[] = pts.map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: p }, properties: {} }));
    if (pts.length > 1)
      features.push({ type: "Feature", geometry: { type: "LineString", coordinates: pts.length > 2 ? [...pts, pts[0]] : pts }, properties: {} });
    return { type: "FeatureCollection", features } as GeoJSON.FeatureCollection;
  }, [ed]);

  useEffect(() => {
    if (!map || !styleTick) return;
    set(map, SRC.areas, areas);
    set(map, SRC.labels, labels);
    set(map, SRC.draw, draw);
  }, [map, styleTick, areas, labels, draw]);

  // Click an outline → open that mission
  const editing = !!ed;
  useEffect(() => {
    if (!map || editing) return;
    const onClick = (e: MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (id && id !== "__draft") dispatch({ type: "selectMission", id });
    };
    const pointer = () => (map.getCanvas().style.cursor = "pointer");
    const reset = () => (map.getCanvas().style.cursor = "");
    const layers = ["gv-m-line", "gv-m-line-planned", "gv-m-label"];
    for (const l of layers) {
      map.on("click", l, onClick);
      map.on("mouseenter", l, pointer);
      map.on("mouseleave", l, reset);
    }
    return () => {
      for (const l of layers) {
        map.off("click", l, onClick);
        map.off("mouseenter", l, pointer);
        map.off("mouseleave", l, reset);
      }
    };
  }, [map, editing, dispatch]);

  // Draw mode: click adds a corner, double-click/Enter closes, Backspace undoes, Esc cancels
  const drawing = !!ed?.drawing;
  useEffect(() => {
    if (!map || !drawing) return;
    const canvas = map.getCanvas();
    canvas.style.cursor = "crosshair";
    map.doubleClickZoom.disable();
    let last: LngLat | null = null;
    const onClick = (e: MapMouseEvent) => {
      const p: LngLat = [e.lngLat.lng, e.lngLat.lat];
      const px = map.project(p);
      if (last) {
        const lp = map.project(last);
        if (Math.hypot(px.x - lp.x, px.y - lp.y) < 4) return; // the 2nd click of a double-click
      }
      last = p;
      dispatch({ type: "draw/point", p });
    };
    const onDbl = (e: MapMouseEvent) => {
      e.preventDefault();
      dispatch({ type: "draw/finish" });
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea")) return;
      if (e.key === "Escape") dispatch({ type: "draw", on: false });
      else if (e.key === "Backspace") {
        e.preventDefault();
        last = null;
        dispatch({ type: "draw/undo" });
      } else if (e.key === "Enter") dispatch({ type: "draw/finish" });
    };
    map.on("click", onClick);
    map.on("dblclick", onDbl);
    window.addEventListener("keydown", onKey);
    return () => {
      canvas.style.cursor = "";
      map.off("click", onClick);
      map.off("dblclick", onDbl);
      window.removeEventListener("keydown", onKey);
      setTimeout(() => map.doubleClickZoom.enable(), 300); // don't zoom on the closing double-click
    };
  }, [map, drawing, dispatch]);

  return null;
}

