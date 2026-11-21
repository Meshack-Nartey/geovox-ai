"use client";

import { Pause, Play, SkipBack, X } from "lucide-react";
import { useEffect, useMemo } from "react";
import { CATEGORY_META } from "@/lib/meta";
import { useGeoVox } from "@/lib/store";
import { clock, clockSec } from "@/lib/time";

const SPEEDS = [30, 60, 180, 600];

export function TimelineBar() {
  const { state, dispatch } = useGeoVox();
  const { replay } = state;

  const [start, end] = useMemo(() => {
    const times = state.events.map((e) => new Date(e.created_at).getTime());
    const now = state.now;
    if (!times.length) return [now - 3_600_000, now];
    return [Math.min(...times) - 5 * 60_000, now];
  }, [state.events, state.now]);

  // playback
  useEffect(() => {
    if (!replay.active || !replay.playing) return;
    const id = setInterval(() => {
      const next = replay.t + replay.speed * 100;
      if (next >= end) dispatch({ type: "replay", patch: { t: end, playing: false } });
      else dispatch({ type: "replay", patch: { t: next } });
    }, 100);
    return () => clearInterval(id);
  }, [replay.active, replay.playing, replay.t, replay.speed, end, dispatch]);

  if (!replay.active) return null;

  const span = Math.max(1, end - start);
  const pct = ((Math.min(Math.max(replay.t, start), end) - start) / span) * 100;
  const shown = state.events.filter((e) => new Date(e.created_at).getTime() <= replay.t).length;

  // hour ticks
  const ticks: number[] = [];
  const firstHour = Math.ceil(start / 1_800_000) * 1_800_000;
  for (let t = firstHour; t < end; t += 1_800_000) ticks.push(t);

  return (
    <div className="pointer-events-auto w-[calc(100vw-24px)] md:w-[min(720px,calc(100vw-var(--panel)-260px))] rounded-xl bg-white px-4 pb-3 pt-3 shadow-[0_2px_10px_rgba(0,0,0,0.25)]">
      <div className="flex items-center gap-3">
        <button
          onClick={() => dispatch({ type: "replay", patch: { t: start, playing: false } })}
          className="grid h-9 w-9 place-items-center rounded-full text-[#5f6368] hover:bg-[#f1f3f4]"
          aria-label="Jump to start"
          title="Jump to start"
        >
          <SkipBack size={18} />
        </button>
        <button
          onClick={() =>
            dispatch({ type: "replay", patch: { playing: !replay.playing, t: replay.t >= end ? start : replay.t } })
          }
          className="grid h-10 w-10 place-items-center rounded-full bg-[#1a73e8] text-white hover:bg-[#1765cc]"
          aria-label={replay.playing ? "Pause" : "Play"}
        >
          {replay.playing ? <Pause size={18} fill="#fff" /> : <Play size={18} fill="#fff" className="ml-0.5" />}
        </button>
        <div className="min-w-0">
          <div className="font-mono text-[17px] font-medium tabular-nums text-[#202124]">{clockSec(replay.t)}</div>
          <div className="text-[12px] text-[#5f6368]">
            Historical replay · {shown}/{state.events.length} reports
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1">
          {SPEEDS.map((s) => (
            <button
              key={s}
              onClick={() => dispatch({ type: "replay", patch: { speed: s } })}
              className={`h-7 rounded-full px-2 text-[12px] font-medium ${
                replay.speed === s ? "bg-[#e8f0fe] text-[#1967d2]" : "text-[#5f6368] hover:bg-[#f1f3f4]"
              }`}
            >
              {s}×
            </button>
          ))}
          <button
            onClick={() => dispatch({ type: "replay", patch: { active: false, playing: false } })}
            className="ml-1 flex h-8 items-center gap-1 rounded-full border border-[#dadce0] px-3 text-[13px] font-medium text-[#1a73e8] hover:bg-[#f0f6ff]"
          >
            <X size={14} /> Back to live
          </button>
        </div>
      </div>

      <div className="relative mt-3 h-9">
        {/* event ticks */}
        <div className="absolute inset-x-0 top-0 h-5">
          {state.events.map((e) => {
            const x = ((new Date(e.created_at).getTime() - start) / span) * 100;
            const past = new Date(e.created_at).getTime() <= replay.t;
            return (
              <button
                key={e.id}
                onClick={() => dispatch({ type: "replay", patch: { t: new Date(e.created_at).getTime() + 1000, playing: false } })}
                title={`${clock(e.created_at)} · ${e.title}`}
                className="absolute top-0 h-5 w-[6px] -translate-x-1/2 rounded-full"
                style={{ left: `${x}%`, background: CATEGORY_META[e.category].color, opacity: past ? 1 : 0.3 }}
              />
            );
          })}
        </div>
        <div className="absolute inset-x-0 top-[26px] h-1 rounded-full bg-[#e8eaed]">
          <div className="h-full rounded-full bg-[#1a73e8]" style={{ width: `${pct}%` }} />
        </div>
        <input
          type="range"
          min={start}
          max={end}
          step={1000}
          value={Math.min(Math.max(replay.t, start), end)}
          onChange={(e) => dispatch({ type: "replay", patch: { t: Number(e.target.value), playing: false } })}
          className="gv-range absolute inset-x-0 top-[18px] w-full"
          aria-label="Replay time"
        />
      </div>
      <div className="relative h-4 text-[11px] text-[#70757a]">
        {ticks.map((t) => (
          <span key={t} className="absolute -translate-x-1/2" style={{ left: `${((t - start) / span) * 100}%` }}>
            {clock(t)}
          </span>
        ))}
      </div>
    </div>
  );
}
