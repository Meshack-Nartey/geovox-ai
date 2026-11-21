"use client";

import { apiUrl } from "@/lib/hub-url";
import { ArrowLeft, Clock, Crosshair, ExternalLink, Mic } from "lucide-react";
import { useEffect, useState } from "react";
import { DOMAINS } from "@/lib/domains";
import { formatCoord } from "@/lib/geo";
import { buildSats, halfSwathKm, nextPass, type Tle } from "@/lib/satellites";
import { useGeoVox, type Inspect } from "@/lib/store";
import { clock } from "@/lib/time";

const HIDDEN = new Set(["id", "name", "highlight", "osm_type", "osm_id", "feature_id", "color", "coordinates"]);

const fmt = (k: string, v: unknown): string => {
  if (v == null || v === "") return "—";
  if (k === "altitude_ft") return `${Number(v).toLocaleString()} ft`;
  if (k === "speed_kt") return `${Math.round(Number(v))} kt`;
  if (k === "track" || k === "course" || k === "heading") return `${Math.round(Number(v))}°`;
  if (k === "alt_km") return `${Number(v).toLocaleString()} km`;
  if (k === "speed_kms") return `${v} km/s`;
  if (typeof v === "boolean") return v ? "yes" : "no";
  return String(v).replaceAll("_", " ");
};
const label = (k: string) => k.replace(/_(ft|kt|km|kms)$/, "").replaceAll("_", " ");

export function FeatureDetail({ i }: { i: Inspect }) {
  const { dispatch } = useGeoVox();
  const m = DOMAINS[i.domain];
  const rows = Object.entries(i.props).filter(([k, v]) => !HIDDEN.has(k) && v != null && v !== "" && typeof v !== "object");
  const osm = i.props.osm_type && i.props.osm_id ? `https://www.openstreetmap.org/${i.props.osm_type}/${i.props.osm_id}` : null;

  return (
    <div className="gv-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="relative h-[120px] overflow-hidden" style={{ background: `linear-gradient(135deg, ${m.color}, ${m.color}b0)` }}>
        <m.icon className="absolute -bottom-5 -right-3 text-white/20" size={130} strokeWidth={1.3} />
        <button
          onClick={() => dispatch({ type: "inspect", i: null })}
          className="absolute left-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-black/25 text-white hover:bg-black/40"
          aria-label="Back"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="absolute bottom-3 left-6 text-[12.5px] font-medium uppercase tracking-wide text-white">{m.label}</div>
      </div>
      <div className="px-6 pb-3 pt-4">
        <h1 className="text-[22px] leading-7 text-[#202124]">{i.title}</h1>
        {i.subtitle && <div className="mt-0.5 text-[14px] capitalize text-[#70757a]">{i.subtitle}</div>}
      </div>
      <div className="flex gap-2 border-b border-[#e8eaed] px-6 pb-4">
        <button
          onClick={() => dispatch({ type: "fly", f: { center: i.point, zoom: i.domain === "space" ? 3 : 15 } })}
          className="flex h-9 items-center gap-1.5 rounded-full bg-[#1a73e8] px-4 text-[13px] font-medium text-white hover:bg-[#1765cc]"
        >
          <Crosshair size={15} /> Zoom to
        </button>
        {osm && (
          <a href={osm} target="_blank" rel="noreferrer" className="flex h-9 items-center gap-1.5 rounded-full border border-[#dadce0] px-4 text-[13px] font-medium text-[#1a73e8] hover:bg-[#f0f6ff]">
            <ExternalLink size={14} /> OpenStreetMap
          </a>
        )}
      </div>

      {i.domain === "space" && <SatellitePass norad={i.id} name={i.title} />}

      <dl className="px-6 py-3">
        <Row k="position" v={formatCoord(i.point)} mono />
        {rows.map(([k, v]) => (
          <Row key={k} k={label(k)} v={fmt(k, v)} />
        ))}
      </dl>
      <p className="mx-6 mt-1 flex items-start gap-2 rounded-lg bg-[#f8f9fa] p-3 text-[12px] text-[#5f6368]">
        <Mic size={14} className="mt-0.5 shrink-0" />
        Field units can reference this by name in a voice report — GeoVox resolves it against OpenStreetMap.
      </p>
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-4 border-b border-[#f1f3f4] py-2 text-[13.5px]">
      <dt className="capitalize text-[#5f6368]">{k}</dt>
      <dd className={`text-right text-[#202124] ${mono ? "font-mono text-[12.5px]" : ""}`}>{v}</dd>
    </div>
  );
}

/** Next pass of an EO satellite over the operational area (current map centre). */
function SatellitePass({ norad, name }: { norad: string; name: string }) {
  const { state } = useGeoVox();
  const [pass, setPass] = useState<{ at: Date | null; inMin: number; target: string } | null>(null);
  const center = state.view.center;
  const key = `${norad}:${center[0].toFixed(1)},${center[1].toFixed(1)}`;

  useEffect(() => {
    let alive = true;
    fetch(apiUrl("/api/space/satellites?groups=stations,resource,galileo"))
      .then((r) => r.json())
      .then((j: { tles: Tle[] }) => {
        const sat = buildSats(j.tles).find((s) => String(s.tle.norad) === norad);
        if (!sat || !alive) return;
        const at = nextPass(sat.rec, center, halfSwathKm(name), 72);
        setPass({ at, inMin: at ? Math.round((at.getTime() - Date.now()) / 60000) : 0, target: `${center[1].toFixed(2)}, ${center[0].toFixed(2)}` });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    <div className="mx-6 mt-4 rounded-lg border border-[#e1bee7] bg-[#f8f0fb] p-3 text-[13px] text-[#4a148c]">
      <div className="flex items-center gap-2 font-medium">
        <Clock size={15} /> Next pass over the current map area
      </div>
      <div className="mt-1 text-[#3c4043]">
        {!pass
          ? "Computing orbit…"
          : pass.at
            ? `${clock(pass.at.getTime())} (in ${pass.inMin} min) · within ±${halfSwathKm(name)} km of ${pass.target}`
            : "No pass within the next 3 days"}
      </div>
      <div className="mt-1 text-[11.5px] text-[#80868b]">Dashed line: ground track for the next 100 minutes.</div>
    </div>
  );
}
