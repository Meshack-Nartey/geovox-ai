"use client";

import { AlertCircle, LoaderCircle, Navigation } from "lucide-react";
import { DOMAIN_ORDER, DOMAINS } from "@/lib/domains";
import { useGeoVox } from "@/lib/store";
import type { Domain } from "@/lib/types";

export function ExplorePanel() {
  const { state, dispatch } = useGeoVox();

  const go = (d: Domain, i: number) => {
    const p = DOMAINS[d].presets[i];
    if (!state.domains[d]) dispatch({ type: "domain", d, on: true });
    if (p.pitch && !state.threeD) dispatch({ type: "threeD", on: true });
    if (!p.pitch && state.threeD) dispatch({ type: "threeD", on: false });
    dispatch({ type: "fly", f: { center: p.center, zoom: p.zoom, pitch: p.pitch ?? 0, bearing: p.bearing ?? 0 } });
  };

  return (
    <div className="gv-scroll min-h-0 flex-1 overflow-y-auto pb-6">
      <div className="px-6 pb-2 pt-2">
        <h2 className="text-[20px] text-[#202124]">Explore domains</h2>
        <p className="text-[13px] text-[#70757a]">
          Switch on an operational environment to overlay live data, then jump to a location.
        </p>
      </div>
      {DOMAIN_ORDER.map((d) => {
        const m = DOMAINS[d];
        const on = state.domains[d];
        const st = state.domainStatus[d];
        return (
          <section key={d} className="border-t border-[#e8eaed] px-6 py-4">
            <div className="flex items-start gap-3">
              <span
                className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                style={{ background: on ? m.color : `${m.color}14`, color: on ? "#fff" : m.color }}
              >
                <m.icon size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[15px] font-medium text-[#202124]">{m.label}</h3>
                  <input
                    type="checkbox"
                    className="gv-switch"
                    checked={on}
                    onChange={(e) => dispatch({ type: "domain", d, on: e.target.checked })}
                    aria-label={`Show ${m.label}`}
                  />
                </div>
                <p className="text-[12.5px] leading-[18px] text-[#5f6368]">{m.description}</p>
                {on && (
                  <div className="mt-1.5 space-y-0.5 text-[12px]">
                    {st?.live && <div className="text-[#1e8e3e]">● {st.live}</div>}
                    {st?.liveError && <StatusLine error text={`Live feed: ${st.liveError}`} />}
                    {st?.error ? (
                      <StatusLine error text={st.error} />
                    ) : st?.loading ? (
                      <div className="flex items-center gap-1.5 text-[#5f6368]">
                        <LoaderCircle size={13} className="shrink-0 animate-spin text-[#1a73e8]" /> {st.note ?? "Loading…"}
                      </div>
                    ) : st?.note ? (
                      <div className="text-[#5f6368]">○ {st.note}</div>
                    ) : null}
                  </div>
                )}
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {m.presets.map((p, i) => (
                    <button
                      key={p.label}
                      onClick={() => go(d, i)}
                      className="flex h-7 items-center gap-1 rounded-full border border-[#dadce0] px-2.5 text-[12px] text-[#3c4043] hover:bg-[#f1f3f4]"
                    >
                      <Navigation size={11} className="text-[#1a73e8]" /> {p.label}
                    </button>
                  ))}
                </div>
                {on && (
                  <details className="mt-2 text-[12px] text-[#5f6368]">
                    <summary className="cursor-pointer select-none text-[#1a73e8]">Layers & sources</summary>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {m.layers.map((l) => (
                        <li key={l}>{l}</li>
                      ))}
                    </ul>
                    <div className="mt-1 text-[11.5px] text-[#80868b]">Data: {m.sources.join(" · ")}</div>
                  </details>
                )}
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function StatusLine({ text, error }: { text: string; error?: boolean }) {
  return (
    <div className={`flex items-start gap-1.5 ${error ? "text-[#a50e0e]" : "text-[#5f6368]"}`}>
      <AlertCircle size={13} className="mt-[1px] shrink-0" /> {text}
    </div>
  );
}
