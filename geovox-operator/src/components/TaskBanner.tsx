"use client";

import { Navigation } from "lucide-react";
import { activeTaskFor, useGeoVox } from "@/lib/store";
import { taskSummary } from "./panel/TeamPanel";

/** The current unit's own task, always visible — like turn-by-turn's top card. */
export function TaskBanner() {
  const { state, dispatch, updateTask } = useGeoVox();
  const task = activeTaskFor(state.tasks, state.me?.id);
  if (!task) return null;
  const issuer = state.personnel[task.issued_by_id];
  const self = task.issued_by_id === task.assignee_id;

  return (
    <div className="pointer-events-auto flex w-[min(520px,calc(100vw-24px))] items-center gap-3 rounded-2xl bg-[#0f9d58] px-4 py-3 text-white shadow-[0_4px_16px_rgba(0,0,0,0.3)]">
      <button onClick={() => dispatch({ type: "selectTask", id: task.id })} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/20">
          <Navigation size={20} />
        </span>
        <span className="min-w-0">
          <span className="block text-[11px] font-medium uppercase tracking-wide text-white/80">
            {self ? "Your route" : `Task from ${issuer?.callsign ?? "control"}`} · {task.status.replace("_", " ")}
          </span>
          <span className="block truncate text-[16px] font-medium">{task.destination.label}</span>
          <span className="block text-[12.5px] text-white/85">{taskSummary(task)}</span>
        </span>
      </button>
      {task.status === "assigned" && !self ? (
        <button onClick={() => updateTask(task.id, "en_route")} className="h-9 shrink-0 rounded-full bg-white px-4 text-[13px] font-medium text-[#0b6b3a]">
          Accept
        </button>
      ) : (
        <button onClick={() => updateTask(task.id, "arrived")} className="h-9 shrink-0 rounded-full bg-white/20 px-3 text-[13px] font-medium hover:bg-white/30">
          Arrived
        </button>
      )}
    </div>
  );
}
