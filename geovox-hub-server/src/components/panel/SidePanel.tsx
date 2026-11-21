"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useGeoVox, type PanelTab } from "@/lib/store";
import { CommsPanel } from "./CommsPanel";
import { EventDetail } from "./EventDetail";
import { EventFeed } from "./EventFeed";
import { ExplorePanel } from "./ExplorePanel";
import { FeatureDetail } from "./FeatureDetail";
import { MissionsPanel } from "./MissionsPanel";
import { PersonDetail, TaskDetail, TeamPanel } from "./TeamPanel";

export function SidePanel() {
  const { state, dispatch } = useGeoVox();
  const selected = state.events.find((e) => e.id === state.selectedId);
  const open = state.panelOpen;
  const review = state.events.filter((e) => e.status === "needs_review").length;
  const online = Object.values(state.personnel).filter((p) => p.online).length;
  const unread = Object.values(state.unread).reduce((a, b) => a + b, 0);
  const missionAlerts = Object.values(state.missions).reduce((n, m) => n + (m.status === "active" ? m.outside_ids.length : 0), 0);
  const activeMissions = Object.values(state.missions).filter((m) => m.status === "active").length;

  // Labels only: five tabs need the width for labels + badges.
  const tabs: [PanelTab, string, number, string][] = [
    ["reports", "Reports", review, "bg-[#fdf0d8] text-[#8a4b00]"],
    ["missions", "Missions", missionAlerts || activeMissions, missionAlerts ? "bg-[#d93025] text-white" : "bg-[#e6f4ea] text-[#137333]"],
    ["team", "Team", online, "bg-[#e6f4ea] text-[#137333]"],
    ["comms", "Comms", unread, "bg-[#d93025] text-white"],
    ["explore", "Explore", Object.values(state.domains).filter(Boolean).length, "bg-[#e8f0fe] text-[#1967d2]"],
  ];

  let body: React.ReactNode;
  if (selected) body = <EventDetail key={selected.id} event={selected} />;
  else if (state.inspect) body = <FeatureDetail key={`${state.inspect.domain}:${state.inspect.id}`} i={state.inspect} />;
  else if (state.selectedPersonId) body = <PersonDetail key={state.selectedPersonId} id={state.selectedPersonId} />;
  else if (state.selectedTaskId) body = <TaskDetail key={state.selectedTaskId} id={state.selectedTaskId} />;
  else
    body = (
      <>
        <div className="hidden h-[68px] shrink-0 md:block" />
        <div className="mx-3 mb-1 flex shrink-0 rounded-full bg-[#f1f3f4] p-1" role="tablist">
          {tabs.map(([id, lbl, n, badge]) => (
            <button
              key={id}
              role="tab"
              aria-selected={state.panelTab === id}
              onClick={() => dispatch({ type: "panelTab", tab: id })}
              title={lbl}
              className={`flex h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-1 text-[12.5px] font-medium ${
                state.panelTab === id ? "bg-white text-[#1a73e8] shadow-sm" : "text-[#5f6368]"
              }`}
            >
              <span className="truncate">{lbl}</span>
              {n > 0 && <span className={`shrink-0 rounded-full px-1.5 text-[10.5px] ${badge}`}>{n}</span>}
            </button>
          ))}
        </div>
        {state.panelTab === "missions" ? (
          <MissionsPanel />
        ) : state.panelTab === "explore" ? (
          <ExplorePanel />
        ) : state.panelTab === "team" ? (
          <TeamPanel />
        ) : state.panelTab === "comms" ? (
          <CommsPanel />
        ) : (
          <EventFeed />
        )}
      </>
    );

  return (
    <>
      <aside
        className={`pointer-events-auto absolute z-20 flex flex-col bg-white shadow-[0_0_20px_rgba(0,0,0,0.15)] transition-transform duration-300
          inset-x-0 bottom-0 h-[52vh] rounded-t-2xl
          md:inset-y-0 md:left-0 md:right-auto md:h-auto md:w-[408px] md:rounded-none
          ${open ? "translate-y-0 md:translate-x-0" : "translate-y-[calc(100%-56px)] md:translate-x-[-408px] md:translate-y-0"}`}
        aria-label="Operations panel"
      >
        <button className="flex h-6 shrink-0 items-center justify-center md:hidden" onClick={() => dispatch({ type: "panel", open: !open })} aria-label={open ? "Collapse panel" : "Expand panel"}>
          <span className="h-1 w-9 rounded-full bg-[#dadce0]" />
        </button>
        {body}
      </aside>

      <button
        onClick={() => dispatch({ type: "panel", open: !open })}
        className={`pointer-events-auto absolute top-1/2 z-20 hidden h-12 w-[23px] -translate-y-1/2 items-center justify-center rounded-r-lg bg-white text-[#5f6368] shadow-[2px_0_4px_rgba(0,0,0,0.2)] transition-[left] duration-300 hover:text-[#202124] md:flex ${
          open ? "left-[408px]" : "left-0"
        }`}
        aria-label={open ? "Collapse side panel" : "Expand side panel"}
      >
        {open ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
      </button>
    </>
  );
}
