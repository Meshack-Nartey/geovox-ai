"use client";

import { apiUrl } from "@/lib/hub-url";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Crown,
  Flag,
  Focus,
  LoaderCircle,
  MapPinned,
  MessagesSquare,
  Pencil,
  Play,
  Plus,
  Search,
  Shapes,
  Square,
  Undo2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { Mission, MissionArea, MissionDraft, MissionLogEntry } from "@/lib/hub-protocol";
import { missionChannel } from "@/lib/hub-protocol";
import { MISSION_STATUS, areaLabel, isOpen, missionColor, missionFor } from "@/lib/missions";
import { useGeoVox, type MissionEditor } from "@/lib/store";
import { clock, relativeTime } from "@/lib/time";
import { Avatar } from "./TeamPanel";

type AreaHit = { id: string; name: string; address: string; kind: string; geometry: MissionArea["geometry"]; bbox: MissionArea["bbox"] };

const EMPTY_DRAFT: MissionDraft = { name: "", objective: "", area: null, member_ids: [], leader_id: null };

function useFocusArea() {
  const { dispatch } = useGeoVox();
  return (bbox: MissionArea["bbox"] | undefined) => {
    if (!bbox) return;
    dispatch({ type: "fly", f: { center: [(bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2], zoom: 6, bbox } });
  };
}

export function MissionsPanel() {
  const { state } = useGeoVox();
  if (state.missionEditor) return <MissionEditorView ed={state.missionEditor} />;
  const sel = state.selectedMissionId ? state.missions[state.selectedMissionId] : null;
  if (sel) return <MissionDetail m={sel} />;
  return <MissionList />;
}

/* ---------------------------------- list ---------------------------------- */

function MissionList() {
  const { state, dispatch } = useGeoVox();
  const [showClosed, setShowClosed] = useState(false);
  const all = Object.values(state.missions).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const active = all.filter((m) => m.status === "active");
  const planned = all.filter((m) => m.status === "planned");
  const closed = all.filter((m) => !isOpen(m));

  return (
    <div className="gv-scroll min-h-0 flex-1 overflow-y-auto pb-6">
      <div className="flex items-start justify-between gap-3 px-6 pb-2 pt-2">
        <div>
          <h2 className="text-[20px] text-[#202124]">Missions</h2>
          <p className="text-[13px] text-[#70757a]">
            {active.length} active · {planned.length} planned · each responder is on at most one
          </p>
        </div>
        <button
          onClick={() => dispatch({ type: "editor", e: { draft: { ...EMPTY_DRAFT }, drawing: false, drawPts: [] } })}
          className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#1a73e8] px-4 text-[13px] font-medium text-white hover:bg-[#1765cc]"
        >
          <Plus size={16} /> New mission
        </button>
      </div>

      {all.length === 0 && (
        <div className="mx-6 my-3 flex gap-3 rounded-lg bg-[#f8f9fa] p-3 text-[12.5px] text-[#5f6368]">
          <Flag size={18} className="mt-0.5 shrink-0" />
          <span>
            Create a mission, pick its team from registered responders, choose a team leader and set the area of operations: search an OpenStreetMap region (e.g.
            <b className="text-[#202124]"> Ukraine</b>, an oblast or a city) or draw it on the map. Members only see their own mission’s team, incidents and channel.
          </span>
        </div>
      )}

      {[...active, ...planned].map((m) => (
        <MissionCard key={m.id} m={m} />
      ))}

      {closed.length > 0 && (
        <>
          <button onClick={() => setShowClosed((v) => !v)} className="mx-6 mt-3 text-[12.5px] font-medium text-[#1a73e8] hover:underline">
            {showClosed ? "Hide" : "Show"} {closed.length} closed mission{closed.length === 1 ? "" : "s"}
          </button>
          {showClosed && closed.map((m) => <MissionCard key={m.id} m={m} />)}
        </>
      )}
    </div>
  );
}

function StatusBadge({ m }: { m: Mission }) {
  const s = MISSION_STATUS[m.status];
  return (
    <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: s.color, background: s.bg }}>
      {s.label}
    </span>
  );
}

function MissionCard({ m }: { m: Mission }) {
  const { state, dispatch } = useGeoVox();
  const leader = m.leader_id ? state.personnel[m.leader_id] : null;
  const online = m.member_ids.filter((id) => state.personnel[id]?.online).length;
  return (
    <button onClick={() => dispatch({ type: "selectMission", id: m.id })} className="flex w-full gap-3 border-b border-[#f1f3f4] px-6 py-3 text-left hover:bg-[#f8f9fa]">
      <span className="mt-1 h-9 w-1.5 shrink-0 rounded-full" style={{ background: missionColor(m.id), opacity: isOpen(m) ? 1 : 0.35 }} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-[14.5px] font-medium text-[#202124]">{m.name}</span>
          <StatusBadge m={m} />
        </span>
        <span className="flex items-center gap-1 truncate text-[12.5px] text-[#5f6368]">
          <MapPinned size={12} className="shrink-0" /> {areaLabel(m)}
        </span>
        <span className="block text-[12px] text-[#70757a]">
          {m.member_ids.length} member{m.member_ids.length === 1 ? "" : "s"} · {online} online{leader ? ` · lead ${leader.callsign}` : ""}
        </span>
        {m.status === "active" && m.outside_ids.length > 0 && (
          <span className="mt-1 flex items-center gap-1 text-[12px] font-medium text-[#c5221f]">
            <AlertTriangle size={12} /> {m.outside_ids.map((id) => state.personnel[id]?.callsign ?? id).join(", ")} outside the area
          </span>
        )}
      </span>
    </button>
  );
}

/* --------------------------------- detail --------------------------------- */

const LOG_ICON: Partial<Record<MissionLogEntry["kind"], typeof Flag>> = {
  created: Flag,
  status: Play,
  geofence_exit: AlertTriangle,
  geofence_enter: CheckCircle2,
  member_added: Users,
  member_removed: Users,
  leader: Crown,
  area: MapPinned,
  incident: AlertTriangle,
};

function MissionDetail({ m }: { m: Mission }) {
  const { state, dispatch, setMissionStatus } = useGeoVox();
  const focus = useFocusArea();
  const color = missionColor(m.id);
  const members = m.member_ids.map((id) => state.personnel[id]).filter(Boolean);
  const channel = missionChannel(m.id);
  const open = isOpen(m);

  const edit = () =>
    dispatch({
      type: "editor",
      e: { draft: { id: m.id, name: m.name, objective: m.objective ?? "", area: m.area, member_ids: [...m.member_ids], leader_id: m.leader_id }, drawing: false, drawPts: [] },
    });
  const status = (s: Mission["status"], confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setMissionStatus(m.id, s);
  };

  return (
    <div className="gv-scroll min-h-0 flex-1 overflow-y-auto pb-6">
      <div className="flex items-center gap-1 px-3 pt-1">
        <button onClick={() => dispatch({ type: "selectMission", id: null })} className="grid h-10 w-10 place-items-center rounded-full text-[#5f6368] hover:bg-[#f1f3f4]" aria-label="Back to missions">
          <ArrowLeft size={20} />
        </button>
        <span className="text-[13px] text-[#5f6368]">Missions</span>
      </div>

      <div className="px-6 pb-3">
        <div className="flex items-center gap-2">
          <span className="h-3 w-3 rounded-full" style={{ background: color }} />
          <h2 className="min-w-0 flex-1 truncate text-[22px] text-[#202124]">{m.name}</h2>
          <StatusBadge m={m} />
        </div>
        {m.objective && <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-5 text-[#3c4043]">{m.objective}</p>}
        <p className="mt-1 text-[12px] text-[#70757a]">
          Created {relativeTime(m.created_at, state.now)}
          {m.started_at ? ` · started ${relativeTime(m.started_at, state.now)}` : ""}
          {m.ended_at ? ` · ended ${relativeTime(m.ended_at, state.now)}` : ""}
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-[#e8eaed] px-6 pb-4">
        {m.status === "planned" && (
          <ActionBtn primary onClick={() => status("active")} icon={<Play size={15} />}>
            Start mission
          </ActionBtn>
        )}
        {m.status === "active" && (
          <ActionBtn primary onClick={() => status("completed", `Mark ${m.name} as completed? Members are released from the mission.`)} icon={<CheckCircle2 size={15} />}>
            Complete
          </ActionBtn>
        )}
        {open && (
          <ActionBtn onClick={edit} icon={<Pencil size={15} />}>
            Edit
          </ActionBtn>
        )}
        {m.area && (
          <ActionBtn onClick={() => focus(m.area?.bbox)} icon={<Focus size={15} />}>
            Show area
          </ActionBtn>
        )}
        {open && (
          <ActionBtn onClick={() => dispatch({ type: "chatWith", id: channel })} icon={<MessagesSquare size={15} />}>
            Team channel
          </ActionBtn>
        )}
        {open && (
          <ActionBtn danger onClick={() => status("aborted", `Abort ${m.name}? This can't be undone; members are released from the mission.`)} icon={<XCircle size={15} />}>
            Abort
          </ActionBtn>
        )}
      </div>

      <Section title="Area of operations">
        <div className="flex items-center gap-2 text-[13.5px] text-[#202124]">
          <MapPinned size={15} className="text-[#5f6368]" /> {areaLabel(m)}
          {m.area && <span className="text-[12px] text-[#70757a]">· {m.area.source === "osm" ? "OpenStreetMap boundary" : "drawn"}</span>}
        </div>
        {m.status === "active" && m.area && (
          <p className="mt-1 text-[12px] text-[#5f6368]">Geofence on — members leaving the area are flagged here, on the map, and in the team channel.</p>
        )}
      </Section>

      <Section title={`Team · ${members.length}`}>
        {members.length === 0 && <p className="text-[13px] text-[#70757a]">No members yet — edit the mission to add responders.</p>}
        {members.map((p) => {
          const outside = m.outside_ids.includes(p.id);
          return (
            <button key={p.id} onClick={() => dispatch({ type: "selectPerson", id: p.id })} className="-mx-2 flex w-[calc(100%+16px)] items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-[#f8f9fa]">
              <Avatar p={p} size={32} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[14px] font-medium text-[#202124]">
                  {p.callsign}
                  {m.leader_id === p.id && (
                    <span className="flex items-center gap-0.5 rounded bg-[#fef7e0] px-1 text-[10.5px] font-semibold text-[#b06000]">
                      <Crown size={10} /> lead
                    </span>
                  )}
                </span>
                <span className="block truncate text-[12px] text-[#70757a]">
                  {p.name} · {p.online ? "online" : "offline"}
                  {!p.position ? " · no position" : ""}
                </span>
              </span>
              {m.status === "active" && m.area && p.position && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${outside ? "bg-[#fce8e6] text-[#c5221f]" : "bg-[#e6f4ea] text-[#137333]"}`}
                >
                  {outside ? "outside" : "inside"}
                </span>
              )}
            </button>
          );
        })}
      </Section>

      <Section title="Timeline">
        <ol className="relative ml-2 border-l border-[#e8eaed]">
          {[...m.log].reverse().map((e, i) => {
            const I = LOG_ICON[e.kind] ?? Flag;
            const warn = e.kind === "geofence_exit" || (e.kind === "status" && /aborted/.test(e.text));
            return (
              <li key={i} className="relative pb-3 pl-5">
                <span className={`absolute -left-[9px] top-0.5 grid h-[18px] w-[18px] place-items-center rounded-full ${warn ? "bg-[#fce8e6] text-[#c5221f]" : "bg-[#f1f3f4] text-[#5f6368]"}`}>
                  <I size={10} />
                </span>
                <div className={`text-[13px] leading-5 ${warn ? "text-[#c5221f]" : "text-[#202124]"}`}>{e.text}</div>
                <div className="text-[11.5px] text-[#80868b]">
                  {clock(e.at)} · {e.actor}
                </div>
              </li>
            );
          })}
        </ol>
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-[#f1f3f4] px-6 py-4">
      <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[#5f6368]">{title}</h3>
      {children}
    </section>
  );
}

function ActionBtn({ children, icon, onClick, primary, danger }: { children: React.ReactNode; icon: React.ReactNode; onClick: () => void; primary?: boolean; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium ${
        primary ? "bg-[#1a73e8] text-white hover:bg-[#1765cc]" : danger ? "border border-[#f6aea9] text-[#c5221f] hover:bg-[#fce8e6]" : "border border-[#dadce0] text-[#1a73e8] hover:bg-[#f8f9fa]"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

/* --------------------------------- editor --------------------------------- */

function MissionEditorView({ ed }: { ed: MissionEditor }) {
  const { state, dispatch, saveMission } = useGeoVox();
  const focus = useFocusArea();
  const d = ed.draft;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const patch = (p: Partial<MissionDraft>) => dispatch({ type: "editor/patch", patch: p });

  const field = useMemo(
    () => Object.values(state.personnel).filter((p) => p.role === "field" && p.active).sort((a, b) => a.callsign.localeCompare(b.callsign)),
    [state.personnel],
  );
  const shown = field.filter((p) => !filter || `${p.callsign} ${p.name} ${p.unit ?? ""} ${p.id}`.toLowerCase().includes(filter.toLowerCase()));

  const toggleMember = (id: string) => {
    const on = d.member_ids.includes(id);
    const member_ids = on ? d.member_ids.filter((x) => x !== id) : [...d.member_ids, id];
    patch({ member_ids, leader_id: on && d.leader_id === id ? null : d.leader_id });
  };

  const save = async () => {
    setErr(null);
    if (!d.name.trim()) return setErr("Give the mission a name.");
    if (ed.drawing) return setErr("Finish or cancel drawing the area first.");
    setBusy(true);
    try {
      const id = await saveMission(d);
      dispatch({ type: "editor", e: null });
      dispatch({ type: "selectMission", id });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 px-3 pt-1">
        <button onClick={() => dispatch({ type: "editor", e: null })} className="grid h-10 w-10 place-items-center rounded-full text-[#5f6368] hover:bg-[#f1f3f4]" aria-label="Cancel">
          <X size={20} />
        </button>
        <span className="text-[16px] font-medium text-[#202124]">{d.id ? "Edit mission" : "New mission"}</span>
      </div>

      <div className="gv-scroll min-h-0 flex-1 overflow-y-auto pb-4">
        <div className="space-y-3 px-6 pt-2">
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-[#5f6368]">Mission name</span>
            <input
              value={d.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder="e.g. Operation Sunflower"
              maxLength={80}
              className="h-10 w-full rounded-lg border border-[#dadce0] px-3 text-[14px] outline-none focus:border-[#1a73e8]"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-[#5f6368]">Objective (optional)</span>
            <textarea
              value={d.objective ?? ""}
              onChange={(e) => patch({ objective: e.target.value })}
              rows={2}
              maxLength={600}
              placeholder="What the team is there to do"
              className="w-full resize-none rounded-lg border border-[#dadce0] px-3 py-2 text-[14px] outline-none focus:border-[#1a73e8]"
            />
          </label>
        </div>

        <AreaPicker ed={ed} onFocus={focus} />

        <section className="px-6 pt-4">
          <div className="mb-1 flex items-center justify-between">
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-[#5f6368]">Team · {d.member_ids.length} selected</h3>
            <span className="flex items-center gap-1 text-[11.5px] text-[#80868b]">
              <Crown size={11} /> = team leader
            </span>
          </div>
          {field.length === 0 ? (
            <p className="py-2 text-[13px] text-[#70757a]">No responders registered yet — add them in the Team tab.</p>
          ) : (
            <>
              {field.length > 6 && (
                <div className="mb-1 flex h-9 items-center gap-2 rounded-lg bg-[#f1f3f4] px-3">
                  <Search size={14} className="text-[#5f6368]" />
                  <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter responders" className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none" />
                </div>
              )}
              {shown.map((p) => {
                const on = d.member_ids.includes(p.id);
                const other = missionFor(state.missions, p.id);
                const moving = on && other && other.id !== d.id;
                const lead = d.leader_id === p.id;
                return (
                  <div key={p.id} className="flex items-center gap-3 border-b border-[#f1f3f4] py-2 last:border-0">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input type="checkbox" checked={on} onChange={() => toggleMember(p.id)} className="h-[18px] w-[18px] shrink-0 accent-[#1a73e8]" />
                      <Avatar p={p} size={30} />
                      <span className="min-w-0">
                        <span className="block text-[14px] font-medium text-[#202124]">{p.callsign}</span>
                        <span className="block truncate text-[12px] text-[#70757a]">
                          {p.name}
                          {p.unit ? ` · ${p.unit}` : ""}
                          {other && other.id !== d.id && (
                            <span className={moving ? "font-medium text-[#b06000]" : ""}>
                              {" "}
                              · {moving ? "moves from" : "on"} {other.name}
                            </span>
                          )}
                        </span>
                      </span>
                    </label>
                    {on && (
                      <button
                        onClick={() => patch({ leader_id: lead ? null : p.id })}
                        className={`flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium ${lead ? "bg-[#fef7e0] text-[#b06000]" : "text-[#5f6368] hover:bg-[#f1f3f4]"}`}
                        aria-pressed={lead}
                        title={lead ? "Team leader" : "Make team leader"}
                      >
                        <Crown size={13} /> {lead ? "Leader" : "Lead"}
                      </button>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </section>
      </div>

      <div className="shrink-0 border-t border-[#e8eaed] px-6 py-3">
        {err && <p className="mb-2 text-[12.5px] text-[#c5221f]">{err}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={() => dispatch({ type: "editor", e: null })} className="h-9 rounded-full px-4 text-[13px] font-medium text-[#1a73e8] hover:bg-[#f1f3f4]">
            Cancel
          </button>
          <button onClick={save} disabled={busy} className="flex h-9 items-center gap-1.5 rounded-full bg-[#1a73e8] px-5 text-[13px] font-medium text-white hover:bg-[#1765cc] disabled:opacity-60">
            {busy && <LoaderCircle size={14} className="animate-spin" />}
            {d.id ? "Save changes" : "Create mission"}
          </button>
        </div>
      </div>
    </div>
  );
}

function AreaPicker({ ed, onFocus }: { ed: MissionEditor; onFocus: (b?: MissionArea["bbox"]) => void }) {
  const { dispatch } = useGeoVox();
  const [mode, setMode] = useState<"search" | "draw">(ed.draft.area?.source === "drawn" ? "draw" : "search");
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<AreaHit[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);
  const area = ed.draft.area;

  const search = (text: string) => {
    setQ(text);
    if (timer.current) clearTimeout(timer.current);
    if (text.trim().length < 2) {
      setHits(null);
      return;
    }
    timer.current = setTimeout(async () => {
      const n = ++seq.current;
      setLoading(true);
      setErr(null);
      try {
        const r = await fetch(apiUrl(`/api/osm/area?q=${encodeURIComponent(text.trim())}`));
        const body = await r.json();
        if (n !== seq.current) return;
        if (!r.ok) throw new Error(body?.error ?? "Search failed");
        setHits(body as AreaHit[]);
      } catch (e) {
        if (n === seq.current) setErr((e as Error).message);
      } finally {
        if (n === seq.current) setLoading(false);
      }
    }, 450);
  };

  const pick = (h: AreaHit) => {
    const [type, id] = h.id.split("/");
    dispatch({
      type: "editor/patch",
      patch: { area: { label: h.name, source: "osm", osm: { type, id: Number(id), kind: h.kind }, geometry: h.geometry, bbox: h.bbox } },
    });
    setHits(null);
    setQ("");
    onFocus(h.bbox);
  };

  const startDraw = () => {
    setMode("draw");
    dispatch({ type: "draw", on: true });
  };

  return (
    <section className="px-6 pt-4">
      <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[#5f6368]">Area of operations</h3>

      {area && !ed.drawing && (
        <div className="mb-2 flex items-center gap-2 rounded-lg border border-[#c6dafc] bg-[#e8f0fe] px-3 py-2">
          {area.source === "osm" ? <MapPinned size={16} className="shrink-0 text-[#1967d2]" /> : <Shapes size={16} className="shrink-0 text-[#1967d2]" />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-medium text-[#174ea6]">{area.label}</span>
            <span className="block text-[11.5px] text-[#5f6368]">{area.source === "osm" ? `OpenStreetMap ${area.osm?.kind ?? "boundary"}` : "Drawn on the map"}</span>
          </span>
          <button onClick={() => onFocus(area.bbox)} className="grid h-8 w-8 place-items-center rounded-full text-[#1967d2] hover:bg-white/60" aria-label="Show area on map" title="Show on map">
            <Focus size={15} />
          </button>
          <button onClick={() => dispatch({ type: "editor/patch", patch: { area: null } })} className="grid h-8 w-8 place-items-center rounded-full text-[#5f6368] hover:bg-white/60" aria-label="Remove area" title="Remove area">
            <X size={15} />
          </button>
        </div>
      )}

      <div className="mb-2 flex rounded-full bg-[#f1f3f4] p-1">
        {(
          [
            ["search", "Search region", Search],
            ["draw", "Draw on map", Shapes],
          ] as const
        ).map(([k, label, I]) => (
          <button
            key={k}
            onClick={() => (k === "draw" ? setMode("draw") : (setMode("search"), ed.drawing && dispatch({ type: "draw", on: false })))}
            className={`flex h-8 flex-1 items-center justify-center gap-1.5 rounded-full text-[12.5px] font-medium ${mode === k ? "bg-white text-[#1a73e8] shadow-sm" : "text-[#5f6368]"}`}
          >
            <I size={14} /> {label}
          </button>
        ))}
      </div>

      {mode === "search" ? (
        <div>
          <div className="flex h-10 items-center gap-2 rounded-lg border border-[#dadce0] px-3 focus-within:border-[#1a73e8]">
            <Search size={15} className="text-[#5f6368]" />
            <input value={q} onChange={(e) => search(e.target.value)} placeholder="Country, region, city… e.g. Ukraine, Kharkiv Oblast" className="min-w-0 flex-1 text-[14px] outline-none" />
            {loading && <LoaderCircle size={15} className="animate-spin text-[#5f6368]" />}
          </div>
          {err && <p className="mt-1 text-[12px] text-[#c5221f]">{err}</p>}
          {hits && (
            <ul className="mt-1 overflow-hidden rounded-lg border border-[#e8eaed]">
              {hits.length === 0 && <li className="px-3 py-2.5 text-[13px] text-[#70757a]">No boundary found — try another name, or draw the area.</li>}
              {hits.map((h) => (
                <li key={h.id}>
                  <button onClick={() => pick(h)} className="flex w-full items-start gap-2 border-b border-[#f1f3f4] px-3 py-2 text-left last:border-0 hover:bg-[#f8f9fa]">
                    <MapPinned size={15} className="mt-0.5 shrink-0 text-[#5f6368]" />
                    <span className="min-w-0">
                      <span className="block text-[13.5px] font-medium text-[#202124]">
                        {h.name} <span className="font-normal text-[#80868b]">· {h.kind}</span>
                      </span>
                      <span className="block truncate text-[12px] text-[#70757a]">{h.address}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-1.5 text-[11.5px] text-[#80868b]">Boundaries from OpenStreetMap (Nominatim), simplified for geofencing.</p>
        </div>
      ) : ed.drawing ? (
        <div className="rounded-lg border border-[#fbbc04] bg-[#fef7e0] p-3">
          <p className="text-[13px] text-[#3c4043]">
            <b>Click the map</b> to place corners ({ed.drawPts.length} so far). Double-click or press <b>Finish</b> to close the area. Backspace undoes, Esc cancels.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              onClick={() => dispatch({ type: "draw/finish" })}
              disabled={ed.drawPts.length < 3}
              className="flex h-8 items-center gap-1.5 rounded-full bg-[#1a73e8] px-3 text-[12.5px] font-medium text-white disabled:opacity-40"
            >
              <Square size={13} /> Finish
            </button>
            <button onClick={() => dispatch({ type: "draw/undo" })} disabled={!ed.drawPts.length} className="flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium text-[#1a73e8] hover:bg-white/60 disabled:opacity-40">
              <Undo2 size={13} /> Undo
            </button>
            <button onClick={() => dispatch({ type: "draw", on: false })} className="h-8 rounded-full px-3 text-[12.5px] font-medium text-[#5f6368] hover:bg-white/60">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button onClick={startDraw} className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[#1a73e8] text-[13.5px] font-medium text-[#1a73e8] hover:bg-[#e8f0fe]">
          <Shapes size={16} /> {area?.source === "drawn" ? "Redraw area on the map" : "Draw area on the map"}
        </button>
      )}
    </section>
  );
}
