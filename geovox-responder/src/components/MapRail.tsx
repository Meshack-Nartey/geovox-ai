"use client";

import { Box, Compass, Layers, LoaderCircle, LocateFixed, X } from "lucide-react";
import { useEffect, useState } from "react";
import { DOMAIN_ORDER, DOMAINS } from "@/lib/domains";
import { useField, type DomainStatus } from "@/lib/field-store";
import { BASE_STYLES, type BaseStyle } from "@/lib/mapStyles";
import type { Domain } from "@geovox/shared/types";

const RAIL_KEY = "geovox.rail";

function readOpen() {
  try {
    return localStorage.getItem(RAIL_KEY) !== "closed";
  } catch {
    return true;
  }
}

/** Short live summary for an active domain's label. */
function statusText(st: DomainStatus | undefined): string | null {
  if (!st) return null;
  if (st.error || st.liveError) return "unavailable";
  if (st.loading) return "loading…";
  const live = st.live?.match(/^(\d+)\s+(\w+)/);
  if (live) return `${live[1]} ${live[2]}`;
  if (st.count != null) return `${st.count} features`;
  if (st.note?.startsWith("Zoom in")) return "zoom in";
  return null;
}

/**
 * Floating, collapsible right-hand rail: Layers + the six operational domains.
 * No panel behind it — every control is its own floating button.
 */
const BOTTOM_RESERVE = 150; // talk controls + hint

export function MapRail({ topPx }: { topPx: number }) {
  const { state, dispatch } = useField();
  const [open, setOpen] = useState(readOpen);
  const [sheet, setSheet] = useState(false);
  const [vh, setVh] = useState(() => window.innerHeight);
  useEffect(() => {
    const onResize = () => setVh(window.innerHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const activeCount = DOMAIN_ORDER.filter((d) => state.domains[d]).length;

  const toggleRail = () => {
    setOpen((o) => {
      try {
        localStorage.setItem(RAIL_KEY, o ? "closed" : "open");
      } catch {}
      return !o;
    });
  };

  const toggleDomain = (d: Domain) => {
    const on = !state.domains[d];
    dispatch({ type: "domain", d, on });
    navigator.vibrate?.(15);
    if (d === "space") dispatch({ type: "follow", on: !on }); // space: free globe view; off: back to following me
  };

  // Fit the rail into the free band between the top cards and the talk controls.
  const top = topPx + 10;
  const avail = vh - top - BOTTOM_RESERVE;
  const showFollow = !state.follow && !state.domains.space;
  const count = 1 + (open ? 1 + DOMAIN_ORDER.length : 0) + (showFollow ? 1 : 0);
  const compact = count * 54 > avail;
  const twoCols = compact && count * 44 > avail;
  const size = compact ? 38 : 44;

  const items: { key: string; node: React.ReactNode }[] = [
    {
      key: "layers",
      node: (
        <RailButton label="Layers" onClick={() => setSheet(true)} active={false} size={size}>
          <Layers size={compact ? 18 : 20} />
        </RailButton>
      ),
    },
    ...DOMAIN_ORDER.map((d) => {
      const m = DOMAINS[d];
      const on = state.domains[d];
      const st = state.domainStatus[d];
      const text = on ? statusText(st) : null;
      return {
        key: d,
        node: (
          <RailButton
            label={on && text ? `${m.short} · ${text}` : m.short}
            showLabel={on && !twoCols}
            size={size}
            onClick={() => toggleDomain(d)}
            active={on}
            color={m.color}
            pressedLabel={`${m.label} ${on ? "on" : "off"}`}
          >
            {on && st?.loading ? <LoaderCircle size={compact ? 17 : 19} className="animate-spin" /> : <m.icon size={compact ? 17 : 19} />}
          </RailButton>
        ),
      };
    }),
  ];

  return (
    <>
      <div
        className={`pointer-events-none absolute right-3 z-10 flex flex-col items-end justify-center ${compact ? "gap-1.5" : "gap-2.5"}`}
        style={{ top, bottom: `calc(env(safe-area-inset-bottom) + ${BOTTOM_RESERVE}px)` }}
      >
        <button
          onClick={toggleRail}
          className={`pointer-events-auto relative grid shrink-0 place-items-center rounded-full shadow-[0_2px_8px_rgba(0,0,0,0.3)] transition-colors ${open ? "bg-[#202124] text-white" : "bg-white text-[#3c4043]"}`}
          style={{ width: size + 4, height: size + 4 }}
          aria-expanded={open}
          aria-label={open ? "Close map environments" : "Open map environments"}
          title={open ? "Close" : "Environments & layers"}
        >
          {open ? <X size={20} /> : <Compass size={21} />}
          {!open && activeCount > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#1a73e8] px-1 text-[11px] font-semibold text-white">{activeCount}</span>
          )}
        </button>
        {open && (
          <div className={twoCols ? "grid grid-flow-col grid-cols-2 grid-rows-4 gap-1.5" : `flex flex-col items-end ${compact ? "gap-1.5" : "gap-2.5"}`} style={twoCols ? { direction: "rtl" } : undefined}>
            {items.map((it, i) => (
              <div key={it.key} className="gv-rail-in pointer-events-auto flex justify-end" style={{ animationDelay: `${i * 25}ms`, direction: "ltr" }}>
                {it.node}
              </div>
            ))}
          </div>
        )}
        {showFollow && (
          <button
            onClick={() => dispatch({ type: "follow", on: true })}
            className="pointer-events-auto grid shrink-0 place-items-center rounded-full bg-white text-[#1a73e8] shadow-[0_2px_8px_rgba(0,0,0,0.28)]"
            style={{ width: size, height: size }}
            aria-label="Follow my position"
            title="Follow my position"
          >
            <LocateFixed size={compact ? 18 : 20} />
          </button>
        )}
      </div>
      {sheet && <LayersSheet onClose={() => setSheet(false)} />}
    </>
  );
}

function RailButton({
  children,
  label,
  showLabel,
  onClick,
  active,
  color,
  pressedLabel,
  size = 44,
}: {
  children: React.ReactNode;
  label: string;
  showLabel?: boolean;
  onClick: () => void;
  active: boolean;
  color?: string;
  pressedLabel?: string;
  size?: number;
}) {
  return (
    <div className="flex items-center gap-2">
      {showLabel && (
        <span className="max-w-[46vw] truncate rounded-full bg-white/95 px-2.5 py-1 text-[12px] font-semibold text-[#202124] shadow-[0_1px_4px_rgba(0,0,0,0.25)]">{label}</span>
      )}
      <button
        onClick={onClick}
        className="grid shrink-0 place-items-center rounded-full shadow-[0_2px_8px_rgba(0,0,0,0.28)] transition-transform active:scale-90"
        style={{ width: size, height: size, ...(active ? { background: color, color: "#fff" } : { background: "#fff", color: color ?? "#3c4043" }) }}
        aria-pressed={color ? active : undefined}
        aria-label={pressedLabel ?? label}
        title={label}
      >
        {children}
      </button>
    </div>
  );
}

/** Bottom sheet: base map + overlays (mirrors the Operator console's Layers panel). */
function LayersSheet({ onClose }: { onClose: () => void }) {
  const { state, dispatch } = useField();
  const toggles: [keyof typeof state.overlays | "threeD", string, string][] = [
    ["incidents", "Incidents", "Reports from the operation"],
    ["team", "Team members", "Live positions of other units"],
    ["uncertainty", "Uncertainty zones", "Location accuracy halos"],
    ["threeD", "3D buildings", "Tilted view with building heights"],
  ];
  return (
    <div className="absolute inset-0 z-30 flex items-end justify-center bg-black/35" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[560px] rounded-t-3xl bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#dadce0]" />
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[17px] font-semibold text-[#202124]">Map type</h2>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-[#5f6368] hover:bg-[#f1f3f4]" aria-label="Close layers">
            <X size={18} />
          </button>
        </div>
        <div className="grid grid-cols-4 gap-2.5">
          {(Object.keys(BASE_STYLES) as BaseStyle[]).map((k) => {
            const active = state.baseStyle === k;
            return (
              <button key={k} onClick={() => dispatch({ type: "baseStyle", s: k })} className="flex flex-col items-center gap-1.5" aria-pressed={active}>
                <span
                  className={`relative block aspect-square w-full overflow-hidden rounded-2xl border-[3px] ${active ? "border-[#1a73e8]" : "border-transparent"}`}
                  style={{ background: BASE_STYLES[k].swatch }}
                >
                  <MiniMap kind={k} />
                </span>
                <span className={`text-[12.5px] leading-4 ${active ? "font-semibold text-[#1a73e8]" : "text-[#3c4043]"}`}>{BASE_STYLES[k].label}</span>
              </button>
            );
          })}
        </div>

        <h2 className="mb-1 mt-5 text-[17px] font-semibold text-[#202124]">On the map</h2>
        {toggles.map(([key, label, hint]) => {
          const on = key === "threeD" ? state.threeD : state.overlays[key];
          return (
            <label key={key} className="flex cursor-pointer items-center justify-between gap-3 border-b border-[#f1f3f4] py-3 last:border-0">
              <span className="flex items-center gap-3">
                {key === "threeD" && <Box size={18} className="text-[#5f6368]" />}
                <span>
                  <span className="block text-[15px] text-[#202124]">{label}</span>
                  <span className="block text-[12.5px] text-[#5f6368]">{hint}</span>
                </span>
              </span>
              <input
                type="checkbox"
                className="h-6 w-6 shrink-0 accent-[#1a73e8]"
                checked={on}
                onChange={(e) =>
                  key === "threeD" ? dispatch({ type: "threeD", on: e.target.checked }) : dispatch({ type: "overlay", key, on: e.target.checked })
                }
              />
            </label>
          );
        })}
        <p className="mt-3 text-[12px] text-[#80868b]">Environments (land, sea, air, space, cyber, forest) are on the right-hand rail.</p>
      </div>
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
