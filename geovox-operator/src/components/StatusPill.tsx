"use client";

import { LocateFixed, LocateOff, Wifi, WifiOff } from "lucide-react";
import { useGeoVox } from "@/lib/store";

const HUB = {
  connecting: { text: "Connecting to hub…", dot: "#f29900" },
  online: { text: "Hub online", dot: "#1e8e3e" },
  offline: { text: "Hub offline · retrying", dot: "#d93025" },
} as const;

export function StatusPill() {
  const { state, dispatch } = useGeoVox();
  const h = HUB[state.hub];
  const review = state.events.filter((e) => e.status === "needs_review").length;
  const online = Object.values(state.personnel).filter((p) => p.online).length;
  const gpsOk = state.geo === "active";
  const me = state.me;

  return (
    <div className="pointer-events-auto flex items-center gap-2">
      <button
        onClick={() => dispatch({ type: "panelTab", tab: "team" })}
        className="flex h-9 items-center gap-2 rounded-full bg-white px-3 text-[13px] font-medium text-[#3c4043] shadow-[0_1px_4px_rgba(0,0,0,0.3)]"
        title={`${h.text} · ${online} unit(s) connected`}
      >
        <span className="relative flex h-2.5 w-2.5">
          {state.hub === "online" && <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: h.dot }} />}
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ background: h.dot }} />
        </span>
        {state.hub === "offline" ? <WifiOff size={15} /> : <Wifi size={15} className="hidden sm:block" />}
        <span className="hidden sm:inline">{state.hub === "online" ? `${online} online` : h.text}</span>
      </button>
      <button
        onClick={() => (gpsOk ? dispatch({ type: "selectPerson", id: me?.id ?? null }) : dispatch({ type: "placingMe", on: true }))}
        className={`grid h-9 w-9 place-items-center rounded-full shadow-[0_1px_4px_rgba(0,0,0,0.3)] ${gpsOk ? "bg-white text-[#1a73e8]" : "bg-[#fef7e6] text-[#b06000]"}`}
        title={
          gpsOk
            ? "Sharing GPS position"
            : state.geo === "denied"
              ? "Location blocked — click to set your position on the map"
              : "No GPS fix — click to set your position on the map"
        }
      >
        {gpsOk ? <LocateFixed size={17} /> : <LocateOff size={17} />}
      </button>
      {review > 0 && (
        <button
          onClick={() => {
            dispatch({ type: "panelTab", tab: "reports" });
            dispatch({ type: "tab", tab: "needs_review" });
          }}
          className="flex h-9 items-center gap-1.5 rounded-full bg-[#fef7e6] px-3 text-[13px] font-medium text-[#8a4b00] shadow-[0_1px_4px_rgba(0,0,0,0.3)]"
          title="Reports awaiting operator review"
        >
          <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[#f29900] px-1 text-[11px] text-white">{review}</span>
          <span className="hidden sm:inline">to review</span>
        </button>
      )}
      {me && (
        <button
          onClick={() => dispatch({ type: "selectPerson", id: me.id })}
          className="hidden h-9 items-center rounded-full bg-[#e8710a] px-3 text-[12.5px] font-semibold text-white shadow-[0_1px_4px_rgba(0,0,0,0.3)] sm:flex"
          title={`${me.name} · ${me.id}`}
        >
          {me.callsign}
        </button>
      )}
    </div>
  );
}
