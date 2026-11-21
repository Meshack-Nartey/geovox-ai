"use client";

import { Crosshair, X } from "lucide-react";
import type { CSSProperties } from "react";
import { GeoVoxProvider, useGeoVox } from "@/lib/store";
import { CategoryChips } from "./CategoryChips";
import { LoginScreen } from "./LoginScreen";
import { DomainRail } from "./map/DomainRail";
import { LayersControl, ZoomControls } from "./map/MapControls";
import { MapView } from "./map/MapView";
import { NavDrawer } from "./NavDrawer";
import { SidePanel } from "./panel/SidePanel";
import { PipelineToasts } from "./PipelineToasts";
import { SearchBar } from "./SearchBar";
import { StatusPill } from "./StatusPill";
import { TaskBanner } from "./TaskBanner";
import { TimelineBar } from "./TimelineBar";
import { VoiceDock } from "./voice/VoiceDock";

export default function Dashboard() {
  return (
    <GeoVoxProvider>
      <Shell />
    </GeoVoxProvider>
  );
}

function Shell() {
  const { state } = useGeoVox();
  if (!state.creds) return <LoginScreen />;
  return <Ops />;
}

function Ops() {
  const { state, dispatch } = useGeoVox();
  const panel = state.panelOpen;
  const correcting = state.events.find((e) => e.id === state.correctingId);
  const dispatchee = state.dispatchingFor ? state.personnel[state.dispatchingFor] : null;
  const mode = correcting
    ? { text: <>Click the map to place <b className="font-medium">{correcting.title}</b></>, cancel: () => dispatch({ type: "correcting", id: null }) }
    : state.placingMe
      ? { text: <>Click the map to set <b className="font-medium">your position</b></>, cancel: () => dispatch({ type: "placingMe", on: false }) }
      : dispatchee
        ? {
            text: (
              <>
                Click the destination for <b className="font-medium">{dispatchee.callsign}</b>
              </>
            ),
            cancel: () => dispatch({ type: "dispatching", id: null }),
          }
        : null;

  // Layout variables shared by overlay rows (desktop: panel on the left; mobile: bottom sheet)
  const vars = {
    "--panel": panel ? "408px" : "0px",
    "--sheet": panel ? "52vh" : "56px",
  } as CSSProperties;

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#e5e3df]" style={vars}>
      <MapView>
        {/* Bottom-left: layers */}
        <div className="pointer-events-none absolute bottom-[calc(var(--sheet)+12px)] left-3 z-10 transition-[left,bottom] duration-300 md:bottom-6 md:left-[calc(var(--panel)+24px)]">
          <LayersControl />
        </div>

        {/* Right: domain rail */}
        <div className="pointer-events-none absolute right-3 top-[64px] z-10 hidden md:block">
          <DomainRail />
        </div>

        {/* Bottom-right: zoom stack */}
        <div className="pointer-events-none absolute bottom-[calc(var(--sheet)+12px)] right-3 z-10 hidden transition-[bottom] duration-300 md:bottom-9 md:right-4 md:block">
          <ZoomControls />
        </div>

        {/* Bottom-centre: toasts + record / replay */}
        <div className="pointer-events-none absolute bottom-[calc(var(--sheet)+12px)] left-0 right-0 z-10 flex flex-col items-end gap-3 pr-3 md:items-center md:pr-0 transition-[left,bottom] duration-300 md:bottom-6 md:left-[var(--panel)]">
          <PipelineToasts />
          {state.replay.active ? <TimelineBar /> : <VoiceDock />}
        </div>
      </MapView>

      <SidePanel />

      {/* Top overlay row (above panel) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col gap-2 p-3 md:flex-row md:items-start md:gap-0 md:p-0">
        <div className="flex items-center gap-2 md:absolute md:left-2 md:top-3">
          <div className="min-w-0 flex-1 md:flex-none">
            <SearchBar />
          </div>
          <div className="md:hidden">
            <StatusPill />
          </div>
        </div>
        <div className="min-w-0 md:absolute md:right-[400px] md:top-[14px] md:left-[calc(max(var(--panel),400px)+20px)] md:transition-[left] md:duration-300">
          <CategoryChips />
        </div>
        <div className="hidden md:absolute md:right-3 md:top-3 md:block">
          <StatusPill />
        </div>
      </div>

      {/* Top-centre: my task, or the active click mode */}
      <div className="pointer-events-none absolute left-0 right-0 top-[112px] z-30 flex flex-col items-center gap-2 px-3 md:left-[var(--panel)] md:top-[66px]">
        {mode ? (
          <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-[#202124] py-2 pl-4 pr-2 text-[13.5px] text-white shadow-lg">
            <Crosshair size={16} className="text-[#8ab4f8]" />
            <span>{mode.text}</span>
            <button onClick={mode.cancel} className="grid h-7 w-7 place-items-center rounded-full hover:bg-white/15" aria-label="Cancel">
              <X size={15} />
            </button>
          </div>
        ) : (
          <TaskBanner />
        )}
      </div>

      <NavDrawer />
    </main>
  );
}
