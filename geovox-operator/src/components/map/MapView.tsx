"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import {
  LngLatBounds,
  Map as MLMap,
  Marker,
  setWorkerUrl,
  type GeoJSONSource,
  type MapLayerMouseEvent,
  type MapMouseEvent,
} from "maplibre-gl";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CATEGORY_META } from "@/lib/meta";
import { circlePolygon } from "@/lib/geo";
import { BASE_STYLES } from "@/lib/mapStyles";
import { DEFAULT_CENTER, DEFAULT_ZOOM } from "@/lib/config";
import { setHintMap } from "@geovox/shared/map-hints";
import { useGeoVox, useVisibleEvents } from "@/lib/store";
import type { GeoEvent } from "@/lib/types";
import { DomainLayers } from "./DomainLayers";
import { EventPin } from "./EventPin";
import { MissionLayer } from "./MissionLayer";
import { PeopleLayer } from "./PeopleLayer";

// MapLibre 6 ships its worker as a separate ES module that bundlers don't emit;
// `npm install` copies it to public/vendor (see "postinstall" in package.json).
setWorkerUrl("/vendor/maplibre-gl-worker.mjs");

const MapCtx = createContext<MLMap | null>(null);
export const useMap = () => useContext(MapCtx);

const PANEL_W = 424;

function addOverlays(map: MLMap) {
  if (map.getSource("gv-halos")) return;
  const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
  map.addSource("gv-halos", { type: "geojson", data: empty });
  map.addSource("gv-paths", { type: "geojson", data: empty });
  map.addLayer({
    id: "gv-halo-fill",
    type: "fill",
    source: "gv-halos",
    paint: {
      "fill-color": ["get", "color"],
      // Only the selected report is filled: translucent fills of many co-located reports add up to an
      // opaque disc. The rest keep a dashed outline, which doesn't darken when circles overlap.
      "fill-opacity": ["case", ["get", "selected"], 0.18, 0],
    },
  });
  map.addLayer({
    id: "gv-halo-line",
    type: "line",
    source: "gv-halos",
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["case", ["get", "selected"], 2, 1.2],
      "line-opacity": ["case", ["get", "selected"], 0.8, 0.45],
      "line-dasharray": [2, 2],
    },
  });
  map.addLayer({
    id: "gv-path-casing",
    type: "line",
    source: "gv-paths",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#ffffff", "line-width": ["case", ["get", "selected"], 11, 8], "line-opacity": 0.9 },
  });
  map.addLayer({
    id: "gv-path",
    type: "line",
    source: "gv-paths",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["case", ["get", "selected"], 7, 5],
      "line-opacity": ["case", ["get", "review"], 0.55, 0.9],
    },
  });
}

function featureData(events: GeoEvent[], selectedId: string | null, overlays: { uncertainty: boolean; paths: boolean }) {
  const halos: GeoJSON.Feature[] = [];
  const paths: GeoJSON.Feature[] = [];
  for (const e of events) {
    const props = {
      id: e.id,
      color: e.status === "rejected" ? "#80868b" : CATEGORY_META[e.category].color,
      selected: e.id === selectedId,
      review: e.status === "needs_review",
    };
    // An unresolved location is a placeholder, not a zone: draw it only while the operator inspects it.
    const unresolved = e.location.resolution === "approximate";
    if (overlays.uncertainty && (!unresolved || props.selected)) {
      halos.push({ type: "Feature", properties: props, geometry: circlePolygon(e.location.point, e.location.radius_m) });
    }
    if (overlays.paths && e.location.geometry) {
      paths.push({ type: "Feature", properties: props, geometry: e.location.geometry });
    }
  }
  // selected on top
  const bySel = (a: GeoJSON.Feature, b: GeoJSON.Feature) => Number(a.properties!.selected) - Number(b.properties!.selected);
  return {
    halos: { type: "FeatureCollection", features: halos.sort(bySel) } as GeoJSON.FeatureCollection,
    paths: { type: "FeatureCollection", features: paths.sort(bySel) } as GeoJSON.FeatureCollection,
  };
}

export function MapView({ children }: { children?: ReactNode }) {
  const { state, dispatch, correct } = useGeoVox();
  const events = useVisibleEvents();
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  const [styleTick, setStyleTick] = useState(0);
  const markers = useRef(new Map<string, { marker: Marker; el: HTMLDivElement }>());
  const [pinEls, setPinEls] = useState<Record<string, HTMLDivElement>>({});

  // Init
  useEffect(() => {
    if (!container.current) return;
    const m = new MLMap({
      container: container.current,
      style: BASE_STYLES.streets.style,
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      attributionControl: { compact: true },
      dragRotate: true,
    });
    m.on("style.load", () => {
      addOverlays(m);
      setStyleTick((t) => t + 1);
    });
    setMap(m);
    setHintMap(m); // voice reports read the visible place names as Whisper hints
    // Dev-only handle for debugging in the browser console
    if (process.env.NODE_ENV !== "production") (window as unknown as { __geovoxMap?: MLMap }).__geovoxMap = m;
    const pins = markers.current;
    return () => {
      pins.forEach(({ marker }) => marker.remove());
      pins.clear();
      setHintMap(null);
      m.remove();
    };
  }, []);

  // Base style switching
  const firstStyle = useRef(true);
  useEffect(() => {
    if (!map) return;
    if (firstStyle.current) {
      firstStyle.current = false;
      return;
    }
    map.setStyle(BASE_STYLES[state.baseStyle].style, { diff: false });
  }, [map, state.baseStyle]);

  // Report the viewport to the store (drives place search bias, pipeline geocoding, domain layers)
  useEffect(() => {
    if (!map) return;
    const report = () => {
      const b = map.getBounds();
      const c = map.getCenter();
      dispatch({
        type: "view",
        v: { bbox: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], center: [c.lng, c.lat], zoom: map.getZoom() },
      });
    };
    map.on("moveend", report);
    map.once("load", report);
    return () => {
      map.off("moveend", report);
    };
  }, [map, dispatch]);

  // Programmatic navigation (domain presets, place search)
  const flyNonce = state.fly?.nonce;
  useEffect(() => {
    if (!map || !state.fly) return;
    const f = state.fly;
    if (f.bbox) {
      map.fitBounds(f.bbox, { padding: { left: state.panelOpen && window.innerWidth >= 768 ? PANEL_W + 40 : 40, top: 100, right: 80, bottom: 120 }, maxZoom: 17, duration: 1400 });
    } else {
      map.flyTo({ center: f.center, zoom: f.zoom, pitch: f.pitch ?? map.getPitch(), bearing: f.bearing ?? map.getBearing(), duration: 1800, essential: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, flyNonce]);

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
              "fill-extrusion-opacity": 0.92,
            },
          },
          map.getLayer("gv-halo-fill") ? "gv-halo-fill" : undefined,
        );
      }
      if (builtIn) map.setLayoutProperty("building-3d", "visibility", "none");
      // Don't interrupt a fly-to that already carries its own pitch (domain presets)
      if (map.getPitch() < 30 && !map.isMoving()) map.easeTo({ pitch: 60, bearing: map.getBearing() || -17, zoom: Math.max(map.getZoom(), 15.5), duration: 1200 });
    } else {
      if (map.getLayer("gv-3d")) map.removeLayer("gv-3d");
      if (builtIn) map.setLayoutProperty("building-3d", "visibility", "visible");
      if (map.getPitch() > 0 && !map.isMoving()) map.easeTo({ pitch: 0, duration: 800 });
    }
  }, [map, styleTick, state.threeD]);

  // Searched place pin
  const placeMarker = useRef<Marker | null>(null);
  useEffect(() => {
    placeMarker.current?.remove();
    placeMarker.current = null;
    if (!map || !state.place) return;
    const el = document.createElement("div");
    el.className = "gv-place-pin";
    el.title = state.place.name;
    placeMarker.current = new Marker({ element: el, anchor: "bottom" }).setLngLat(state.place.point).addTo(map);
  }, [map, state.place]);

  // Overlay data
  const data = useMemo(
    () => featureData(events, state.selectedId, state.overlays),
    [events, state.selectedId, state.overlays],
  );
  useEffect(() => {
    if (!map || !styleTick) return;
    (map.getSource("gv-halos") as GeoJSONSource | undefined)?.setData(data.halos);
    (map.getSource("gv-paths") as GeoJSONSource | undefined)?.setData(data.paths);
  }, [map, data, styleTick]);

  // HTML markers (rendered through portals)
  useEffect(() => {
    if (!map) return;
    const live = markers.current;
    const ids = new Set(events.map((e) => e.id));
    let changed = false;
    for (const [id, { marker }] of live) {
      if (!ids.has(id)) {
        marker.remove();
        live.delete(id);
        changed = true;
      }
    }
    for (const e of events) {
      const existing = live.get(e.id);
      if (existing) {
        const cur = existing.marker.getLngLat();
        if (cur.lng !== e.location.point[0] || cur.lat !== e.location.point[1]) existing.marker.setLngLat(e.location.point);
        continue;
      }
      const el = document.createElement("div");
      el.className = "gv-marker";
      const marker = new Marker({ element: el, anchor: "bottom" }).setLngLat(e.location.point).addTo(map);
      live.set(e.id, { marker, el });
      changed = true;
    }
    if (changed) setPinEls(Object.fromEntries([...live].map(([id, v]) => [id, v.el])));
  }, [map, events]);

  // z-order: selected pin on top
  useEffect(() => {
    markers.current.forEach(({ el }, id) => {
      el.style.zIndex = id === state.selectedId ? "3" : id === state.hoverId ? "2" : "1";
    });
  }, [state.selectedId, state.hoverId, pinEls]);

  // First load: frame every report
  const framed = useRef(false);
  useEffect(() => {
    if (!map || framed.current || !events.length) return;
    framed.current = true;
    const b = new LngLatBounds();
    events.forEach((e) => b.extend(e.location.point));
    const desktop = window.innerWidth >= 768;
    map.fitBounds(b, {
      padding: {
        left: desktop && state.panelOpen ? PANEL_W + 40 : 40,
        right: 80,
        top: 110,
        bottom: desktop ? 120 : window.innerHeight * 0.55,
      },
      maxZoom: 15,
      duration: 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, events.length]);

  // Fly to selection
  const selected = state.events.find((e) => e.id === state.selectedId);
  const selectedKey = selected ? `${selected.id}:${selected.location.point.join(",")}` : null;
  useEffect(() => {
    if (!map || !selected) return;
    const padding = {
      left: state.panelOpen && window.innerWidth >= 768 ? PANEL_W + 24 : 24,
      top: 120,
      right: 80,
      bottom: window.innerWidth < 768 ? window.innerHeight * 0.5 : 120,
    };
    const bounds = new LngLatBounds();
    circlePolygon(selected.location.point, selected.location.radius_m, 16).coordinates[0].forEach((c) =>
      bounds.extend(c as [number, number]),
    );
    if (selected.location.geometry?.type === "LineString")
      selected.location.geometry.coordinates.forEach((c) => bounds.extend(c as [number, number]));
    map.fitBounds(bounds, { padding, maxZoom: 16.5, duration: 900 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selectedKey]);

  // Correction mode: click to place
  useEffect(() => {
    if (!map || !state.correctingId) return;
    const id = state.correctingId;
    const canvas = map.getCanvas();
    canvas.style.cursor = "crosshair";
    const onClick = (ev: MapMouseEvent) => correct(id, [ev.lngLat.lng, ev.lngLat.lat]);
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && dispatch({ type: "correcting", id: null });
    map.on("click", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      canvas.style.cursor = "";
      map.off("click", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [map, state.correctingId, correct, dispatch]);

  // Click on paths/halos selects
  const stateCorrecting = useRef<string | null>(null);
  useEffect(() => {
    stateCorrecting.current = state.correctingId;
  }, [state.correctingId]);
  useEffect(() => {
    if (!map) return;
    const onClick = (ev: MapLayerMouseEvent) => {
      if (stateCorrecting.current) return;
      const id = ev.features?.[0]?.properties?.id as string | undefined;
      if (id) dispatch({ type: "select", id });
    };
    const enter = () => !stateCorrecting.current && (map.getCanvas().style.cursor = "pointer");
    const leave = () => !stateCorrecting.current && (map.getCanvas().style.cursor = "");
    map.on("click", "gv-path", onClick);
    map.on("mouseenter", "gv-path", enter);
    map.on("mouseleave", "gv-path", leave);
    return () => {
      map.off("click", "gv-path", onClick);
      map.off("mouseenter", "gv-path", enter);
      map.off("mouseleave", "gv-path", leave);
    };
  }, [map, dispatch]);

  const byId = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);
  const nowMs = state.replay.active ? state.replay.t : state.now;

  return (
    <MapCtx.Provider value={map}>
      {/* MapLibre forces position:relative on its container, so size it from a wrapper */}
      <div className="absolute inset-0">
        <div ref={container} className="h-full w-full" aria-label="Operational map" />
      </div>
      {Object.entries(pinEls).map(([id, el]) => {
        const e = byId.get(id);
        if (!e) return null;
        return createPortal(
          <EventPin
            event={e}
            selected={id === state.selectedId}
            hovered={id === state.hoverId}
            fresh={nowMs - new Date(e.created_at).getTime() < 3 * 60_000}
            onClick={() => dispatch({ type: "select", id })}
            onHover={(h) => dispatch({ type: "hover", id: h ? id : null })}
          />,
          el,
          id,
        );
      })}
      {map && <DomainLayers />}
      {map && <MissionLayer />}
      {map && <PeopleLayer />}
      {map && children}
    </MapCtx.Provider>
  );
}
