"use client";

import { Flag, Megaphone, Mic, Route as RouteIcon, Send, Server } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { missionChannel } from "@/lib/hub-protocol";
import { isOpen, missionColor } from "@/lib/missions";
import { useGeoVox } from "@/lib/store";
import { clock } from "@/lib/time";
import { Avatar } from "./TeamPanel";

/** Node-to-node messaging, relayed and persisted by the hub. */
export function CommsPanel() {
  const { state, dispatch, send } = useGeoVox();
  const me = state.me;
  const [text, setText] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const ch = state.chatWith;

  const people = Object.values(state.personnel)
    .filter((p) => p.id !== me?.id)
    .sort((a, b) => Number(b.online) - Number(a.online) || a.callsign.localeCompare(b.callsign));

  const thread = useMemo(
    () =>
      state.messages.filter((m) =>
        ch === "all" || ch.startsWith("mission:") ? m.to === ch : (m.from_id === ch && m.to === me?.id) || (m.from_id === me?.id && m.to === ch) || (m.from_id === "hub" && m.to === me?.id && ch === "hub"),
      ),
    [state.messages, ch, me?.id],
  );
  const hubNotes = state.messages.filter((m) => m.from_id === "hub");

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [thread.length, ch]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    send({ t: "chat", to: ch, text: t });
    setText("");
  };

  const chip = (id: string, label: React.ReactNode, n?: number) => (
    <button
      key={id}
      onClick={() => dispatch({ type: "chatWith", id })}
      className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium ${ch === id ? "bg-[#1a73e8] text-white" : "bg-[#f1f3f4] text-[#3c4043] hover:bg-[#e8eaed]"}`}
    >
      {label}
      {!!n && ch !== id && <span className="rounded-full bg-[#d93025] px-1.5 text-[10.5px] text-white">{n}</span>}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="gv-noscroll flex shrink-0 gap-1.5 overflow-x-auto border-b border-[#e8eaed] px-4 pb-2.5 pt-1">
        {chip("all", <><Megaphone size={13} /> All units</>, state.unread.all)}
        {Object.values(state.missions)
          .filter((m) => isOpen(m) || state.unread[missionChannel(m.id)])
          .map((m) =>
            chip(
              missionChannel(m.id),
              <>
                <Flag size={13} style={{ color: ch === missionChannel(m.id) ? undefined : missionColor(m.id) }} /> {m.name}
              </>,
              state.unread[missionChannel(m.id)],
            ),
          )}
        {hubNotes.length > 0 && chip("hub", <><Server size={13} /> Hub</>, state.unread.hub)}
        {people.map((p) =>
          chip(
            p.id,
            <>
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: p.online ? "#1e8e3e" : "#9aa0a6" }} />
              {p.callsign}
            </>,
            state.unread[p.id],
          ),
        )}
      </div>

      <div className="gv-scroll min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {thread.length === 0 && (
          <p className="px-2 py-10 text-center text-[13px] text-[#9aa0a6]">
            {ch === "all"
              ? "Broadcast to every connected unit."
              : ch.startsWith("mission:")
                ? "Mission team channel — the team’s members and the operations room."
                : "Direct channel — only you and this unit see these messages."}
          </p>
        )}
        {thread.map((m) => {
          const from = m.from_id === "hub" ? null : state.personnel[m.from_id];
          const mine = m.from_id === me?.id;
          return (
            <div key={m.id} className={`flex gap-2 ${mine ? "flex-row-reverse" : ""}`}>
              {from ? <Avatar p={from} me={mine} size={28} /> : <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#e8eaed]"><Server size={14} className="text-[#5f6368]" /></span>}
              <div className={`max-w-[78%] rounded-2xl px-3 py-2 ${m.kind === "system" ? "bg-[#f1f3f4]" : mine ? "bg-[#1a73e8] text-white" : "bg-[#f1f3f4]"}`}>
                <div className={`flex items-center gap-1 text-[11px] ${mine ? "text-white/75" : "text-[#70757a]"}`}>
                  {m.kind === "voice" && <Mic size={11} />}
                  {from?.callsign ?? "GeoVox hub"} · {clock(m.at)}
                </div>
                <div className="whitespace-pre-wrap text-[13.5px] leading-5">{m.text}</div>
                {m.task_id && state.tasks[m.task_id] && (
                  <button
                    onClick={() => dispatch({ type: "selectTask", id: m.task_id! })}
                    className={`mt-1 flex items-center gap-1 text-[12px] font-medium ${mine ? "text-white underline" : "text-[#0f9d58] hover:underline"}`}
                  >
                    <RouteIcon size={12} /> Show route
                  </button>
                )}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {ch !== "hub" && (
        <form onSubmit={submit} className="flex shrink-0 items-center gap-2 border-t border-[#e8eaed] p-3">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              ch === "all"
                ? "Message all units…"
                : ch.startsWith("mission:")
                  ? `Message team ${state.missions[ch.slice(8)]?.name ?? ""}…`
                  : `Message ${state.personnel[ch]?.callsign ?? ""}…`
            }
            className="h-10 min-w-0 flex-1 rounded-full border border-[#dadce0] px-4 text-[14px] outline-none focus:border-[#1a73e8]"
          />
          <button type="submit" disabled={!text.trim()} className="grid h-10 w-10 place-items-center rounded-full bg-[#1a73e8] text-white disabled:opacity-40" aria-label="Send">
            <Send size={16} />
          </button>
        </form>
      )}
    </div>
  );
}
