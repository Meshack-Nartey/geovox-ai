"use client";

import {
  ArrowLeft,
  Ban,
  Check,
  CircleCheck,
  CircleX,
  Clock,
  Copy,
  Crosshair,
  Languages,
  Navigation,
  MapPin,
  Pencil,
  Radio,
  Route,
  Share2,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { CATEGORY_META, LANGUAGES, SEVERITY_META } from "@/lib/meta";
import { formatCoord, formatDistance } from "@/lib/geo";
import { eventAt, useGeoVox } from "@/lib/store";
import { clock, clockSec, relativeTime } from "@/lib/time";
import type { AuditEntry, EntityType, GeoEvent } from "@/lib/types";
import { ConfidenceMeter } from "./ConfidenceMeter";
import { DomainChip } from "./DomainChip";
import { StatusBadge } from "./StatusBadge";

type DetailTab = "overview" | "transcript" | "audit";

const RESOLUTION_LABEL: Record<GeoEvent["location"]["resolution"], string> = {
  exact: "Exact position",
  landmark: "Matched to named OSM feature",
  relative: "Derived from spatial relation",
  approximate: "Approximate — fallback area",
};

export function EventDetail({ event: raw }: { event: GeoEvent }) {
  const { state, dispatch, verify, reject, send } = useGeoVox();
  const [picking, setPicking] = useState(false);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [copied, setCopied] = useState<string | null>(null);
  const e = eventAt(raw, state.replay.active ? state.replay.t : null);
  const meta = CATEGORY_META[e.category];
  const Icon = meta.icon;
  const correcting = state.correctingId === e.id;
  const readOnly = state.replay.active;
  const now = state.replay.active ? state.replay.t : state.now;

  const copy = (what: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  };

  const actions: { icon: LucideIcon; label: string; onClick: () => void; primary?: boolean; disabled?: boolean; active?: boolean }[] = [
    {
      icon: e.status === "verified" ? CircleCheck : ShieldCheck,
      label: e.status === "verified" ? "Verified" : "Verify",
      onClick: () => verify(e.id),
      primary: true,
      disabled: readOnly || e.status === "verified",
    },
    {
      icon: Crosshair,
      label: correcting ? "Click map" : "Correct",
      onClick: () => dispatch({ type: "correcting", id: correcting ? null : e.id }),
      disabled: readOnly,
      active: correcting,
    },
    { icon: Navigation, label: picking ? "Pick unit" : "Dispatch", onClick: () => setPicking((v) => !v), disabled: readOnly, active: picking },
    { icon: Ban, label: "Reject", onClick: () => reject(e.id), disabled: readOnly || e.status === "rejected" },
    {
      icon: copied === "coords" ? Check : Copy,
      label: copied === "coords" ? "Copied" : "Coords",
      onClick: () => copy("coords", formatCoord(e.location.point)),
    },
    {
      icon: copied === "share" ? Check : Share2,
      label: copied === "share" ? "Copied" : "Share",
      onClick: () =>
        copy(
          "share",
          `[GeoVox] ${e.title}\n${e.location.label}\n${formatCoord(e.location.point)} (±${e.location.radius_m} m)\nStatus: ${e.status} · conf ${Math.round(e.confidence * 100)}%\n"${e.report.transcript}" — ${e.report.reporter.callsign} ${clock(e.created_at)}`,
        ),
    },
  ];

  return (
    <div className="gv-scroll min-h-0 flex-1 overflow-y-auto">
      {/* Hero */}
      <div
        className="relative h-[150px] overflow-hidden"
        style={{ background: `linear-gradient(135deg, ${meta.color} 0%, ${meta.color}b3 100%)` }}
      >
        <svg className="absolute inset-0 h-full w-full opacity-[0.14]" aria-hidden>
          <defs>
            <pattern id="gv-grid" width="22" height="22" patternUnits="userSpaceOnUse">
              <path d="M22 0H0V22" fill="none" stroke="#fff" strokeWidth="1" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#gv-grid)" />
        </svg>
        <Icon className="absolute -bottom-6 -right-4 text-white/25" size={150} strokeWidth={1.4} />
        <button
          onClick={() => dispatch({ type: "select", id: null })}
          className="absolute left-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-black/25 text-white backdrop-blur-sm hover:bg-black/40"
          aria-label="Back to feed"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="absolute bottom-4 left-6 flex items-center gap-2 text-white">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-white/20 backdrop-blur-sm">
            <Icon size={22} />
          </span>
          <span className="text-[13px] font-medium uppercase tracking-wide">{meta.label}</span>
          <DomainChip e={e} onDark />
        </div>
      </div>

      {/* Title block */}
      <div className="px-6 pb-3 pt-4">
        <h1 className="text-[22px] leading-7 text-[#202124]">{e.title}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] text-[#70757a]">
          <ConfidenceMeter value={e.confidence} size="md" />
          <span>·</span>
          <span style={{ color: SEVERITY_META[e.severity].color }} className="font-medium">
            {SEVERITY_META[e.severity].label}
          </span>
          <span>·</span>
          <span>{relativeTime(e.created_at, now)}</span>
        </div>
        <div className="mt-2">
          <StatusBadge status={e.status} />
        </div>
      </div>

      {/* Action row */}
      <div className="flex justify-between border-b border-[#e8eaed] px-5 pb-4">
        {actions.map((a) => (
          <button
            key={a.label}
            onClick={a.onClick}
            disabled={a.disabled}
            className="group flex w-[54px] flex-col items-center gap-1.5 disabled:cursor-default disabled:opacity-45"
          >
            <span
              className={`grid h-10 w-10 place-items-center rounded-full transition-colors ${
                a.primary
                  ? "bg-[#1a73e8] text-white group-enabled:group-hover:bg-[#1765cc]"
                  : a.active
                    ? "bg-[#1a73e8] text-white"
                    : "border border-[#dadce0] text-[#1a73e8] group-enabled:group-hover:bg-[#f0f6ff]"
              }`}
            >
              <a.icon size={18} />
            </span>
            <span className="whitespace-nowrap text-[11.5px] font-medium text-[#1a73e8]">{a.label}</span>
          </button>
        ))}
      </div>

      {picking && (
        <div className="border-b border-[#e8eaed] px-5 py-3">
          <div className="mb-2 text-[12px] font-medium uppercase tracking-wide text-[#70757a]">Dispatch a unit — route from its live position</div>
          {Object.values(state.personnel).filter((p) => p.role === "field").length === 0 && (
            <div className="text-[13px] text-[#9aa0a6]">No field responders registered yet.</div>
          )}
          <div className="flex flex-wrap gap-1.5">
            {Object.values(state.personnel)
              .filter((p) => p.role === "field")
              .sort((a, b) => Number(b.online) - Number(a.online))
              .map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    send({
                      t: "task.create",
                      assignee_id: p.id,
                      destination: { point: e.location.point, label: e.location.label.replace(/^Near /, "") },
                      instruction: `${state.me?.callsign ?? "Control"}: respond to ${e.title}`,
                      event_id: e.id,
                    });
                    setPicking(false);
                  }}
                  className="flex h-8 items-center gap-1.5 rounded-full border border-[#dadce0] px-3 text-[12.5px] font-medium text-[#3c4043] hover:bg-[#f0f6ff]"
                  title={p.position ? "Has a live position" : "No position yet — route will appear once it shares GPS"}
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: p.online ? "#1e8e3e" : "#9aa0a6" }} />
                  {p.callsign}
                  {!p.position && <span className="text-[11px] text-[#9aa0a6]">no GPS</span>}
                </button>
              ))}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="sticky top-0 z-10 flex border-b border-[#e8eaed] bg-white px-3" role="tablist">
        {(["overview", "transcript", "audit"] as DetailTab[]).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`relative flex-1 px-2 pb-2.5 pt-3 text-[14px] font-medium capitalize ${
              tab === t ? "text-[#1a73e8]" : "text-[#5f6368] hover:text-[#202124]"
            }`}
          >
            {t === "audit" ? "Audit trail" : t}
            {tab === t && <span className="absolute inset-x-4 bottom-0 h-[3px] rounded-t bg-[#1a73e8]" />}
          </button>
        ))}
      </div>

      {tab === "overview" && <Overview e={e} correcting={correcting} readOnly={readOnly} />}
      {tab === "transcript" && <Transcript e={e} />}
      {tab === "audit" && <Audit entries={e.audit} replayT={state.replay.active ? state.replay.t : null} />}
    </div>
  );
}

function Overview({ e, correcting, readOnly }: { e: GeoEvent; correcting: boolean; readOnly: boolean }) {
  const { dispatch, verify } = useGeoVox();
  const reason = [...e.audit].reverse().find((a) => a.action === "flagged_for_review")?.note;
  const lang = LANGUAGES.find((l) => l.code === e.report.language || l.code.startsWith(e.report.language))?.label;

  const rows: { icon: LucideIcon; primary: string; secondary?: string; mono?: boolean }[] = [
    { icon: MapPin, primary: e.location.label, secondary: RESOLUTION_LABEL[e.location.resolution] },
    { icon: Crosshair, primary: formatCoord(e.location.point), secondary: `Uncertainty ±${formatDistance(e.location.radius_m)}`, mono: true },
    ...(e.location.geometry
      ? [{ icon: Route, primary: "Affected route drawn on map", secondary: e.location.geometry.type === "LineString" ? `${e.location.geometry.coordinates.length} vertices` : "Area" }]
      : []),
    { icon: Radio, primary: e.report.reporter.callsign, secondary: e.report.reporter.unit },
    { icon: Clock, primary: `Received ${clockSec(e.report.received_at)}`, secondary: e.report.duration_s ? `${e.report.duration_s.toFixed(1)} s of audio` : undefined },
    { icon: Languages, primary: lang ?? e.report.language, secondary: e.report.translation ? "Auto-translated to English" : undefined },
  ];

  return (
    <div className="pb-6">
      {correcting && (
        <div className="mx-6 mt-4 flex items-start gap-3 rounded-lg bg-[#e8f0fe] p-3 text-[13px] text-[#174ea6]">
          <Crosshair size={18} className="mt-0.5 shrink-0" />
          <div>
            <div className="font-medium">Click the map to place this report</div>
            <div className="text-[#3c4043]">The event will be marked as verified at the new position. Press Esc to cancel.</div>
          </div>
        </div>
      )}
      {e.status === "needs_review" && !correcting && (
        <div className="mx-6 mt-4 rounded-lg border border-[#f9dfa7] bg-[#fef7e6] p-3">
          <div className="flex items-start gap-2.5 text-[13px] text-[#8a4b00]">
            <TriangleAlert size={18} className="mt-0.5 shrink-0" />
            <div>
              <div className="font-medium">Operator review needed</div>
              <div className="text-[#5f4a1e]">{reason ?? "Confidence below auto-publish threshold."}</div>
            </div>
          </div>
          {!readOnly && (
            <div className="mt-3 flex gap-2 pl-7">
              <button
                onClick={() => verify(e.id)}
                className="h-8 rounded-full bg-[#1a73e8] px-4 text-[13px] font-medium text-white hover:bg-[#1765cc]"
              >
                Confirm as is
              </button>
              <button
                onClick={() => dispatch({ type: "correcting", id: e.id })}
                className="flex h-8 items-center gap-1.5 rounded-full border border-[#dadce0] bg-white px-3 text-[13px] font-medium text-[#1a73e8] hover:bg-[#f0f6ff]"
              >
                <Pencil size={14} /> Fix location
              </button>
            </div>
          )}
        </div>
      )}

      <div className="px-6 pt-4">
        <p className="text-[14px] leading-5 text-[#3c4043]">{e.summary}</p>
      </div>

      <ul className="mt-2">
        {rows.map((r, i) => (
          <li key={i} className="flex items-start gap-6 px-6 py-3 hover:bg-[#f8f9fa]">
            <r.icon size={20} className="mt-0.5 shrink-0 text-[#1a73e8]" />
            <div className="min-w-0">
              <div className={`text-[14px] text-[#202124] ${r.mono ? "font-mono text-[13px]" : ""}`}>{r.primary}</div>
              {r.secondary && <div className="text-[12.5px] text-[#70757a]">{r.secondary}</div>}
            </div>
          </li>
        ))}
      </ul>

      {!!e.location.osm?.length && (
        <div className="mt-2 border-t border-[#e8eaed] px-6 pt-4">
          <h3 className="mb-2 text-[15px] font-medium text-[#202124]">OpenStreetMap matches</h3>
          <ul className="space-y-2">
            {e.location.osm.map((o) => (
              <li key={`${o.type}${o.id}`} className="flex items-center justify-between gap-3 rounded-lg border border-[#e8eaed] px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] text-[#202124]">{o.name}</div>
                  <div className="font-mono text-[11.5px] text-[#70757a]">
                    {o.tag ?? "—"} · {o.type}/{o.id}
                  </div>
                </div>
                <a
                  href={`https://www.openstreetmap.org/${o.type}/${o.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 text-[12.5px] font-medium text-[#1a73e8] hover:underline"
                >
                  OSM ↗
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const ENTITY_STYLE: Record<EntityType, { label: string; color: string }> = {
  landmark: { label: "Landmark", color: "#1a73e8" },
  road: { label: "Road", color: "#6b4fd8" },
  hazard: { label: "Hazard / intent", color: "#d93025" },
  direction: { label: "Spatial relation", color: "#0f7f8c" },
  quantity: { label: "Quantity", color: "#b06000" },
  time: { label: "Time", color: "#5f6368" },
};

function Transcript({ e }: { e: GeoEvent }) {
  const t = e.report.transcript;
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const en of [...e.entities].sort((a, b) => a.start - b.start)) {
    if (en.start < cursor || en.end > t.length) continue;
    if (en.start > cursor) parts.push(t.slice(cursor, en.start));
    const s = ENTITY_STYLE[en.type];
    parts.push(
      <mark
        key={en.start}
        title={`${s.label}${en.osm ? ` → ${en.osm.name}` : ""}`}
        className="rounded-[3px] px-[2px]"
        style={{ background: `${s.color}1f`, color: "#202124", boxShadow: `inset 0 -2px 0 ${s.color}` }}
      >
        {t.slice(en.start, en.end)}
      </mark>,
    );
    cursor = en.end;
  }
  if (cursor < t.length) parts.push(t.slice(cursor));
  const used = new Set(e.entities.map((x) => x.type));

  return (
    <div className="space-y-4 px-6 py-4">
      {e.report.audio_url && (
        <audio controls src={e.report.audio_url} className="h-10 w-full">
          <track kind="captions" />
        </audio>
      )}
      <div>
        <div className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium uppercase tracking-wide text-[#70757a]">
          Transcript · {e.report.language}
        </div>
        <p className="text-[15px] leading-7 text-[#202124]">{parts}</p>
      </div>
      {e.report.translation && (
        <div>
          <div className="mb-1.5 text-[12px] font-medium uppercase tracking-wide text-[#70757a]">English translation</div>
          <p className="text-[14px] italic leading-6 text-[#3c4043]">{e.report.translation}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-x-3 gap-y-1.5 border-t border-[#e8eaed] pt-3">
        {(Object.keys(ENTITY_STYLE) as EntityType[])
          .filter((k) => used.has(k))
          .map((k) => (
            <span key={k} className="flex items-center gap-1.5 text-[12px] text-[#5f6368]">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: ENTITY_STYLE[k].color }} />
              {ENTITY_STYLE[k].label}
            </span>
          ))}
      </div>
      <div>
        <div className="mb-2 flex items-center gap-1.5 text-[12px] font-medium uppercase tracking-wide text-[#70757a]">
          <Sparkles size={13} /> Extracted entities
        </div>
        <div className="flex flex-wrap gap-1.5">
          {e.entities.map((en, i) => (
            <span
              key={i}
              className="rounded-full border px-2.5 py-1 text-[12.5px]"
              style={{ borderColor: `${ENTITY_STYLE[en.type].color}55`, color: ENTITY_STYLE[en.type].color }}
            >
              {en.text}
              {en.osm && <span className="text-[#70757a]"> → {en.osm.name}</span>}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

const AUDIT_ICON: Record<AuditEntry["action"], { icon: LucideIcon; color: string }> = {
  created: { icon: Radio, color: "#5f6368" },
  auto_published: { icon: Sparkles, color: "#1a73e8" },
  flagged_for_review: { icon: TriangleAlert, color: "#e37400" },
  verified: { icon: CircleCheck, color: "#1e8e3e" },
  corrected: { icon: Crosshair, color: "#1e8e3e" },
  rejected: { icon: CircleX, color: "#5f6368" },
  updated: { icon: Pencil, color: "#5f6368" },
};

function Audit({ entries, replayT }: { entries: AuditEntry[]; replayT: number | null }) {
  return (
    <ol className="relative px-6 py-4">
      {entries.map((a, i) => {
        const m = AUDIT_ICON[a.action];
        const future = replayT != null && new Date(a.at).getTime() > replayT;
        return (
          <li key={i} className={`relative flex gap-4 pb-5 last:pb-0 ${future ? "opacity-35" : ""}`}>
            {i < entries.length - 1 && <span className="absolute left-[13px] top-7 h-[calc(100%-24px)] w-px bg-[#dadce0]" />}
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white ring-1 ring-[#dadce0]">
              <m.icon size={15} color={m.color} />
            </span>
            <div className="min-w-0 pt-0.5">
              <div className="text-[13.5px] text-[#202124]">
                <span className="font-medium capitalize">{a.action.replaceAll("_", " ")}</span>
                <span className="text-[#70757a]"> · {a.actor}</span>
              </div>
              {a.note && <div className="text-[12.5px] text-[#5f6368]">{a.note}</div>}
              <div className="font-mono text-[11.5px] text-[#9aa0a6]">{clockSec(a.at)}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
