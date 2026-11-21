"use client";

import { Inbox, Radio } from "lucide-react";
import { domainOfEvent } from "@geovox/shared/domains";
import { DOMAIN_ORDER, DOMAINS } from "@/lib/domains";
import { CATEGORY_META, SEVERITY_META } from "@/lib/meta";
import { useGeoVox, useVisibleEvents, type Tab } from "@/lib/store";
import { relativeTime } from "@/lib/time";
import type { GeoEvent } from "@/lib/types";
import { ConfidenceMeter } from "./ConfidenceMeter";
import { DomainChip } from "./DomainChip";
import { PlaceResults } from "./PlaceResults";
import { StatusBadge } from "./StatusBadge";

export function EventFeed() {
  const { state, dispatch } = useGeoVox();
  const visible = useVisibleEvents();
  const allDomains = useVisibleEvents(true);
  const perDomain = DOMAIN_ORDER.map((d) => [d, allDomains.filter((e) => domainOfEvent(e) === d).length] as const);
  const review = visible.filter((e) => e.status === "needs_review");
  const verified = visible.filter((e) => e.status === "verified");
  const list = state.tab === "needs_review" ? review : state.tab === "verified" ? verified : visible;

  const tabs: { id: Tab; label: string; n: number }[] = [
    { id: "all", label: "All", n: visible.length },
    { id: "needs_review", label: "Needs review", n: review.length },
    { id: "verified", label: "Verified", n: verified.length },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="px-6 pb-1 pt-2">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[20px] font-normal text-[#202124]">
            {state.query
              ? "Results"
              : state.category
                ? CATEGORY_META[state.category].label
                : state.domainFilter
                  ? `${DOMAINS[state.domainFilter].label} incidents`
                  : "Incident feed"}
          </h2>
          {state.replay.active && <span className="text-[12px] font-medium text-[#b06000]">Replay view</span>}
        </div>
        <p className="text-[13px] text-[#70757a]">
          {visible.length} report{visible.length === 1 ? "" : "s"} · {review.length} awaiting an operator
        </p>
      </div>

      {allDomains.length > 0 && (
        <div className="gv-noscroll flex gap-1.5 overflow-x-auto px-6 pb-2 pt-1" aria-label="Filter by environment">
          {perDomain.map(([d, n]) => {
            const m = DOMAINS[d];
            const on = state.domainFilter === d;
            return (
              <button
                key={d}
                onClick={() => dispatch({ type: "domainFilter", d: on ? null : d })}
                disabled={!n && !on}
                aria-pressed={on}
                title={m.label}
                className="flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[12px] font-medium disabled:opacity-35"
                style={on ? { background: m.color, borderColor: m.color, color: "#fff" } : { borderColor: "#dadce0", color: m.color }}
              >
                <m.icon size={13} /> {m.short}
                <span className={on ? "text-white/85" : "text-[#70757a]"}>{n}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex border-b border-[#e8eaed] px-3" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={state.tab === t.id}
            onClick={() => dispatch({ type: "tab", tab: t.id })}
            className={`relative px-3 pb-2.5 pt-3 text-[14px] font-medium ${
              state.tab === t.id ? "text-[#1a73e8]" : "text-[#5f6368] hover:text-[#202124]"
            }`}
          >
            {t.label}
            {t.n > 0 && (
              <span
                className={`ml-1.5 rounded-full px-1.5 py-[1px] text-[11px] ${
                  t.id === "needs_review" ? "bg-[#fdf0d8] text-[#8a4b00]" : "bg-[#f1f3f4] text-[#5f6368]"
                }`}
              >
                {t.n}
              </span>
            )}
            {state.tab === t.id && <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t bg-[#1a73e8]" />}
          </button>
        ))}
      </div>

      <div className="gv-scroll min-h-0 flex-1 overflow-y-auto">
        <PlaceResults query={state.query} />
        {list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-8 py-16 text-center text-[#5f6368]">
            <Inbox size={32} className="text-[#bdc1c6]" />
            <div className="text-[14px]">
              {state.tab === "needs_review" ? "Nothing waiting for review." : "No reports match these filters."}
            </div>
          </div>
        ) : (
          list.map((e) => <FeedItem key={e.id} e={e} />)
        )}
      </div>
    </div>
  );
}

function FeedItem({ e }: { e: GeoEvent }) {
  const { state, dispatch, verify, reject } = useGeoVox();
  const meta = CATEGORY_META[e.category];
  const Icon = meta.icon;
  const now = state.replay.active ? state.replay.t : state.now;
  const hovered = state.hoverId === e.id;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => dispatch({ type: "select", id: e.id })}
      onKeyDown={(k) => k.key === "Enter" && dispatch({ type: "select", id: e.id })}
      onMouseEnter={() => dispatch({ type: "hover", id: e.id })}
      onMouseLeave={() => dispatch({ type: "hover", id: null })}
      className={`cursor-pointer border-b border-[#e8eaed] px-6 py-4 transition-colors ${hovered ? "bg-[#f8f9fa]" : ""}`}
    >
      <div className="flex gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-medium text-[#202124]">{e.title}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[13px] text-[#70757a]">
            <ConfidenceMeter value={e.confidence} />
            <span>·</span>
            <span style={{ color: SEVERITY_META[e.severity].color }}>{SEVERITY_META[e.severity].label}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-[#70757a]">
            <DomainChip e={e} /> {meta.label} · {relativeTime(e.created_at, now)}
          </div>
          <p className="mt-1.5 line-clamp-2 text-[13px] italic leading-[18px] text-[#3c4043]">
            “{e.report.translation ?? e.report.transcript}”
          </p>
          <div className="mt-2 flex items-center gap-2 text-[12px] text-[#5f6368]">
            <Radio size={13} />
            <span className="font-medium">{e.report.reporter.callsign}</span>
            <span className="rounded border border-[#dadce0] px-1 text-[10.5px] uppercase">{e.report.language.slice(0, 2)}</span>
            <span className="ml-auto">
              <StatusBadge status={e.status} />
            </span>
          </div>
        </div>
        <div
          className="grid h-[84px] w-[84px] shrink-0 place-items-center rounded-lg"
          style={{ background: `linear-gradient(145deg, ${meta.color}, ${meta.color}cc)` }}
        >
          <Icon size={34} color="#fff" strokeWidth={1.8} />
        </div>
      </div>
      {e.status === "needs_review" && !state.replay.active && (
        <div className="mt-3 flex gap-2">
          <button
            onClick={(ev) => {
              ev.stopPropagation();
              verify(e.id);
            }}
            className="h-8 flex-1 rounded-full border border-[#dadce0] text-[13px] font-medium text-[#1a73e8] hover:bg-[#f0f6ff]"
          >
            Verify
          </button>
          <button
            onClick={(ev) => {
              ev.stopPropagation();
              dispatch({ type: "select", id: e.id });
              dispatch({ type: "correcting", id: e.id });
            }}
            className="h-8 flex-1 rounded-full border border-[#dadce0] text-[13px] font-medium text-[#1a73e8] hover:bg-[#f0f6ff]"
          >
            Correct location
          </button>
          <button
            onClick={(ev) => {
              ev.stopPropagation();
              reject(e.id);
            }}
            className="h-8 rounded-full border border-[#dadce0] px-3 text-[13px] font-medium text-[#5f6368] hover:bg-[#f8f9fa]"
          >
            Reject
          </button>
        </div>
      )}
    </div>
  );
}
