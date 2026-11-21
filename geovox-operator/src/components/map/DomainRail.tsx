"use client";

import { Box } from "lucide-react";
import { DOMAIN_ORDER, DOMAINS } from "@/lib/domains";
import { useGeoVox } from "@/lib/store";

/** Vertical switcher for operational environments (+ 3D buildings). */
export function DomainRail() {
  const { state, dispatch } = useGeoVox();
  return (
    <nav className="pointer-events-auto flex flex-col gap-1.5 rounded-2xl bg-white p-1.5 shadow-[0_1px_4px_rgba(0,0,0,0.3)]" aria-label="Domains">
      {DOMAIN_ORDER.map((d) => {
        const m = DOMAINS[d];
        const on = state.domains[d];
        const st = state.domainStatus[d];
        return (
          <button
            key={d}
            onClick={() => {
              dispatch({ type: "domain", d, on: !on });
              if (!on) {
                dispatch({ type: "panelTab", tab: "explore" });
                if (d === "space") dispatch({ type: "fly", f: { center: state.view.center, zoom: 1.6, pitch: 0, bearing: 0 } });
              }
            }}
            className={`group relative flex w-[52px] flex-col items-center gap-0.5 rounded-xl py-1.5 transition-colors ${on ? "text-white" : "text-[#5f6368] hover:bg-[#f1f3f4]"}`}
            style={on ? { background: m.color } : undefined}
            aria-pressed={on}
            title={`${m.label} — ${m.description}`}
          >
            <m.icon size={19} />
            <span className="text-[10.5px] font-medium leading-none">{m.short}</span>
            {on && st?.loading && <span className="absolute right-1 top-1 h-2 w-2 animate-pulse rounded-full bg-white" />}
            {on && st?.error && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#fbbc04]" />}
          </button>
        );
      })}
      <div className="mx-2 h-px bg-[#e8eaed]" />
      <button
        onClick={() => dispatch({ type: "threeD", on: !state.threeD })}
        className={`flex w-[52px] flex-col items-center gap-0.5 rounded-xl py-1.5 ${state.threeD ? "bg-[#202124] text-white" : "text-[#5f6368] hover:bg-[#f1f3f4]"}`}
        aria-pressed={state.threeD}
        title="3D buildings"
      >
        <Box size={19} />
        <span className="text-[10.5px] font-medium leading-none">3D</span>
      </button>
    </nav>
  );
}
