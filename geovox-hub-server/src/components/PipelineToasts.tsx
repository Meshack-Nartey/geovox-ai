"use client";

import { Check, CircleX, LoaderCircle, Radio } from "lucide-react";
import { PIPELINE_STAGES } from "@/lib/meta";
import { useGeoVox } from "@/lib/store";

/** Live progress of reports arriving from other responders. */
export function PipelineToasts() {
  const { state, dispatch } = useGeoVox();
  const jobs = Object.values(state.jobs)
    .filter((j) => !j.local)
    .sort((a, b) => a.startedAt - b.startedAt)
    .slice(-3);
  if (!jobs.length) return null;

  return (
    <div className="pointer-events-none flex flex-col items-center gap-2">
      {jobs.map((j) => {
        const current = [...PIPELINE_STAGES].reverse().find((s) => j.stages[s.id]);
        const st = current ? j.stages[current.id] : undefined;
        const done = !!j.finishedAt && !j.error;
        const doneCount = PIPELINE_STAGES.filter((s) => j.stages[s.id]?.status === "done").length;
        return (
          <button
            key={j.report_id}
            onClick={() => j.event_id && dispatch({ type: "select", id: j.event_id })}
            className="pointer-events-auto flex w-[340px] max-w-[calc(100vw-32px)] items-center gap-3 rounded-lg bg-[#323232] px-4 py-3 text-left text-white shadow-lg"
          >
            {j.error ? (
              <CircleX size={18} className="shrink-0 text-[#f28b82]" />
            ) : done ? (
              <Check size={18} className="shrink-0 text-[#81c995]" />
            ) : (
              <LoaderCircle size={18} className="shrink-0 animate-spin text-[#8ab4f8]" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[13px] font-medium">
                <Radio size={13} /> {state.personnel[j.from_id]?.callsign ?? "Unit"}
                <span className="font-normal text-white/60">· {done ? "published" : current?.label ?? "receiving"}</span>
              </div>
              <div className="truncate text-[12px] text-white/70">{j.error ?? st?.detail ?? current?.hint}</div>
              <div className="mt-1.5 flex gap-1">
                {PIPELINE_STAGES.map((s, i) => (
                  <span key={s.id} className={`h-1 flex-1 rounded-full ${i < doneCount ? "bg-[#8ab4f8]" : "bg-white/20"}`} />
                ))}
              </div>
            </div>
            {done && j.event_id && <span className="text-[12.5px] font-medium uppercase text-[#8ab4f8]">View</span>}
          </button>
        );
      })}
    </div>
  );
}
