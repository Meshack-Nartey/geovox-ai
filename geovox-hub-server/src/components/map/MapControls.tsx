"use client";

import { Compass, Layers, LocateFixed, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BASE_STYLES } from "@/lib/mapStyles";
import { DEFAULT_CENTER, DEFAULT_ZOOM } from "@/lib/config";
import { useGeoVox, type BaseStyle } from "@/lib/store";
import { useMap } from "./MapView";

export function ZoomControls() {
  const map = useMap();
  const [bearing, setBearing] = useState(0);
  useEffect(() => {
    if (!map) return;
    const on = () => setBearing(map.getBearing());
    map.on("rotate", on);
    return () => {
      map.off("rotate", on);
    };
  }, [map]);

  const btn = "grid h-10 w-10 place-items-center text-[#5f6368] hover:bg-[#f1f3f4] hover:text-[#202124] transition-colors";
  return (
    <div className="pointer-events-auto flex flex-col items-center gap-2">
      {bearing !== 0 && (
        <button
          className="grid h-10 w-10 place-items-center rounded-lg bg-white shadow-[0_1px_4px_rgba(0,0,0,0.3)]"
          onClick={() => map?.resetNorthPitch()}
          aria-label="Reset bearing to north"
          title="Reset north"
        >
          <Compass size={20} style={{ transform: `rotate(${-bearing - 45}deg)` }} className="text-[#d93025]" />
        </button>
      )}
      <button
        className="grid h-10 w-10 place-items-center rounded-lg bg-white text-[#5f6368] shadow-[0_1px_4px_rgba(0,0,0,0.3)] hover:text-[#1a73e8]"
        onClick={() => map?.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, bearing: 0, pitch: 0 })}
        aria-label="Recentre on operation area"
        title="Recentre on operation area"
      >
        <LocateFixed size={20} />
      </button>
      <div className="overflow-hidden rounded-lg bg-white shadow-[0_1px_4px_rgba(0,0,0,0.3)]">
        <button className={btn} onClick={() => map?.zoomIn()} aria-label="Zoom in" title="Zoom in">
          <Plus size={20} />
        </button>
        <div className="mx-2 h-px bg-[#e8eaed]" />
        <button className={btn} onClick={() => map?.zoomOut()} aria-label="Zoom out" title="Zoom out">
          <Minus size={20} />
        </button>
      </div>
    </div>
  );
}

export function LayersControl() {
  const { state, dispatch } = useGeoVox();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const next: BaseStyle = state.baseStyle === "satellite" ? "streets" : "satellite";

  return (
    <div ref={ref} className="pointer-events-auto flex items-end gap-2">
      <button
        onClick={() => dispatch({ type: "baseStyle", s: next })}
        onContextMenu={(e) => {
          e.preventDefault();
          setOpen(true);
        }}
        className="group relative h-[60px] w-[60px] overflow-hidden rounded-lg sm:h-[76px] sm:w-[76px] border-2 border-white shadow-[0_1px_4px_rgba(0,0,0,0.35)]"
        style={{ background: BASE_STYLES[next].swatch }}
        aria-label={`Switch to ${BASE_STYLES[next].label}`}
        title={`Switch to ${BASE_STYLES[next].label}`}
      >
        <MiniMap kind={next} />
        <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/70 to-transparent px-1.5 pb-1 pt-3 text-[12px] font-medium text-white">
          <Layers size={13} /> Layers
        </span>
      </button>
      <button
        onClick={() => setOpen((o) => !o)}
        className="hidden rounded-lg bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#3c4043] shadow-[0_1px_4px_rgba(0,0,0,0.3)] hover:bg-[#f8f9fa] sm:block"
        aria-expanded={open}
      >
        More
      </button>

      {open && (
        <div className="absolute bottom-[88px] left-0 w-[300px] rounded-xl bg-white p-3 shadow-[0_4px_16px_rgba(0,0,0,0.22)]">
          <div className="mb-2 text-[13px] font-medium text-[#202124]">Map type</div>
          <div className="grid grid-cols-4 gap-2">
            {(Object.keys(BASE_STYLES) as BaseStyle[]).map((k) => (
              <button key={k} onClick={() => dispatch({ type: "baseStyle", s: k })} className="flex flex-col items-center gap-1">
                <span
                  className={`relative h-12 w-12 overflow-hidden rounded-lg border-2 ${state.baseStyle === k ? "border-[#1a73e8]" : "border-transparent"}`}
                  style={{ background: BASE_STYLES[k].swatch }}
                >
                  <MiniMap kind={k} />
                </span>
                <span className={`text-[11px] ${state.baseStyle === k ? "font-medium text-[#1a73e8]" : "text-[#5f6368]"}`}>
                  {BASE_STYLES[k].label}
                </span>
              </button>
            ))}
          </div>
          <div className="my-3 h-px bg-[#e8eaed]" />
          <div className="mb-1 text-[13px] font-medium text-[#202124]">Overlays</div>
          {(
            [
              ["uncertainty", "Uncertainty zones", "Confidence radius around each report"],
              ["paths", "Affected routes", "Flooded / blocked road segments"],
              ["rejected", "Rejected reports", "Show dismissed reports in grey"],
            ] as const
          ).map(([key, label, hint]) => (
            <label key={key} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-1 py-2 hover:bg-[#f8f9fa]">
              <span>
                <span className="block text-[13px] text-[#202124]">{label}</span>
                <span className="block text-[11px] text-[#5f6368]">{hint}</span>
              </span>
              <input
                type="checkbox"
                className="gv-switch"
                checked={state.overlays[key]}
                onChange={(e) => dispatch({ type: "overlay", key, on: e.target.checked })}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/** Tiny decorative preview of each base map. */
function MiniMap({ kind }: { kind: BaseStyle }) {
  const road = kind === "dark" ? "#555" : kind === "satellite" ? "#b9b29a" : "#ffffff";
  const water = kind === "dark" ? "#1d2c3c" : kind === "satellite" ? "#1f3542" : "#aadaff";
  const park = kind === "dark" ? "#2f3b2f" : kind === "satellite" ? "#2e3d22" : "#c8e6c9";
  return (
    <svg viewBox="0 0 76 76" className="absolute inset-0 h-full w-full" preserveAspectRatio="none" aria-hidden>
      <path d="M-5 50 C 20 38, 40 60, 80 44 L 80 58 C 40 72, 20 50, -5 64 Z" fill={water} />
      <rect x="44" y="6" width="22" height="16" rx="3" fill={park} />
      <path d="M0 26 L76 18 M22 0 L30 76 M54 0 L48 76" stroke={road} strokeWidth="3" />
    </svg>
  );
}
