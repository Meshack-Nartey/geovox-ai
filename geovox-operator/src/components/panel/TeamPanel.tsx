"use client";

import { ArrowLeft, Crosshair, Flag, MapPin, MessageSquare, Monitor, Navigation, Radio, Route as RouteIcon, Users } from "lucide-react";
import { formatCoord, formatDistance, distanceM } from "@/lib/geo";
import type { Person, Task } from "@/lib/hub-protocol";
import { missionColor, missionFor } from "@/lib/missions";
import { activeTaskFor, useGeoVox } from "@/lib/store";
import { relativeTime } from "@/lib/time";
import { AddResponder, PersonAdminActions, fieldAppUrl } from "./PersonnelAdmin";

export function roleColor(p: Pick<Person, "role">, me?: boolean) {
  return me ? "#e8710a" : p.role === "operator" ? "#0b3d91" : "#1a73e8";
}

export function Avatar({ p, me, size = 36 }: { p: Person; me?: boolean; size?: number }) {
  return (
    <span className="relative inline-grid shrink-0 place-items-center rounded-full font-semibold text-white" style={{ width: size, height: size, background: roleColor(p, me), fontSize: size * 0.33 }}>
      {p.callsign.replace(/[^A-Z0-9]/gi, "").slice(0, 2)}
      <span
        className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white"
        style={{ background: p.online ? "#1e8e3e" : "#9aa0a6" }}
        title={p.online ? "online" : "offline"}
      />
    </span>
  );
}

export function taskSummary(t: Task) {
  if (t.route) return `${formatDistance(t.route.distance_m)} · ${Math.max(1, Math.round(t.route.duration_s / 60))} min ${t.route.profile === "foot" ? "on foot" : "by road"}`;
  return t.route_note ?? "Route pending";
}

export function TeamPanel() {
  const { state, dispatch } = useGeoVox();
  const me = state.me;
  const list = Object.values(state.personnel).sort((a, b) => Number(b.online) - Number(a.online) || a.callsign.localeCompare(b.callsign));
  const online = list.filter((p) => p.online).length;

  return (
    <div className="gv-scroll min-h-0 flex-1 overflow-y-auto pb-6">
      <div className="px-6 pb-2 pt-2">
        <h2 className="text-[20px] text-[#202124]">Personnel</h2>
        <p className="text-[13px] text-[#70757a]">
          {list.length} registered · {online} connected to the hub
        </p>
      </div>
      <AddResponder />
      {list.filter((p) => p.role === "field").length === 0 && (
        <div className="mx-6 my-3 flex gap-3 rounded-lg bg-[#f8f9fa] p-3 text-[12.5px] text-[#5f6368]">
          <Users size={18} className="mt-0.5 shrink-0" />
          <span>
            Register each responder here. They sign in to the Field app at <b className="text-[#202124]">{fieldAppUrl()}</b> with their ID and PIN, and appear on
            the map with their live position.
          </span>
        </div>
      )}
      {list.map((p) => {
        const task = activeTaskFor(state.tasks, p.id);
        const d = me?.position && p.position && p.id !== me.id ? distanceM(me.position.point, p.position.point) : null;
        return (
          <button
            key={p.id}
            onClick={() => dispatch({ type: "selectPerson", id: p.id })}
            className="flex w-full items-start gap-3 border-b border-[#f1f3f4] px-6 py-3 text-left hover:bg-[#f8f9fa]"
          >
            <Avatar p={p} me={p.id === me?.id} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="text-[14.5px] font-medium text-[#202124]">{p.callsign}</span>
                {p.id === me?.id && <span className="rounded bg-[#fde7d4] px-1 text-[10.5px] font-medium text-[#b45309]">you</span>}
                {p.role === "operator" ? <Monitor size={12} className="text-[#5f6368]" /> : <Radio size={12} className="text-[#5f6368]" />}
                {!p.active && <span className="rounded bg-[#fce8e6] px-1 text-[10.5px] font-medium text-[#c5221f]">revoked</span>}
              </span>
              <span className="block truncate text-[12.5px] text-[#5f6368]">
                {p.name}
                {p.unit ? ` · ${p.unit}` : ""} · {p.id}
              </span>
              <span className="block text-[12px] text-[#70757a]">
                {p.online ? "Online" : `Offline${p.last_seen ? ` · seen ${relativeTime(p.last_seen, state.now)}` : ""}`}
                {p.position ? ` · position ${relativeTime(p.position.at, state.now)}` : " · no position"}
                {d != null ? ` · ${formatDistance(d)} away` : ""}
              </span>
              <MissionLine personId={p.id} />
              {task && (
                <span className="mt-1 flex items-center gap-1 text-[12px] font-medium text-[#0f9d58]">
                  <RouteIcon size={12} /> {task.status.replace("_", " ")} → {task.destination.label}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** "Mission name · lead · outside area" chip line for a person. */
export function MissionLine({ personId }: { personId: string }) {
  const { state } = useGeoVox();
  const m = missionFor(state.missions, personId);
  if (!m) return null;
  const outside = m.status === "active" && m.outside_ids.includes(personId);
  return (
    <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[12px] font-medium" style={{ color: missionColor(m.id) }}>
      <Flag size={11} /> {m.name}
      {m.leader_id === personId && <span className="text-[#b06000]">· team leader</span>}
      {m.status === "planned" && <span className="font-normal text-[#80868b]">· planned</span>}
      {outside && <span className="rounded bg-[#fce8e6] px-1 text-[#c5221f]">outside area</span>}
    </span>
  );
}

export function PersonDetail({ id }: { id: string }) {
  const { state, dispatch } = useGeoVox();
  const p = state.personnel[id];
  if (!p) return null;
  const me = state.me;
  const isMe = p.id === me?.id;
  const task = activeTaskFor(state.tasks, p.id);
  const history = Object.values(state.tasks)
    .filter((t) => t.assignee_id === p.id && t.id !== task?.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 5);

  return (
    <div className="gv-scroll min-h-0 flex-1 overflow-y-auto pb-6">
      <div className="relative h-[110px]" style={{ background: `linear-gradient(135deg, ${roleColor(p, isMe)}, ${roleColor(p, isMe)}b0)` }}>
        <button
          onClick={() => dispatch({ type: "selectPerson", id: null })}
          className="absolute left-3 top-[72px] grid h-8 w-8 place-items-center rounded-full bg-black/25 text-white hover:bg-black/40 md:top-[70px]"
          aria-label="Back"
        >
          <ArrowLeft size={16} />
        </button>
      </div>
      <div className="-mt-7 flex items-end gap-3 px-6">
        <span className="rounded-full border-4 border-white">
          <Avatar p={p} me={isMe} size={56} />
        </span>
        <div className="pb-1">
          <h1 className="text-[21px] leading-6 text-[#202124]">{p.callsign}</h1>
          <div className="text-[13px] text-[#5f6368]">
            {p.name} · {p.role === "operator" ? "Operator" : "Field responder"}
          </div>
          <MissionLine personId={p.id} />
        </div>
      </div>

      <div className="mt-4 flex gap-2 border-b border-[#e8eaed] px-6 pb-4">
        {p.position && (
          <button
            onClick={() => dispatch({ type: "fly", f: { center: p.position!.point, zoom: 16.5 } })}
            className="flex h-9 items-center gap-1.5 rounded-full bg-[#1a73e8] px-4 text-[13px] font-medium text-white hover:bg-[#1765cc]"
          >
            <Crosshair size={15} /> Locate
          </button>
        )}
        {!isMe && (
          <button
            onClick={() => dispatch({ type: "chatWith", id: p.id })}
            className="flex h-9 items-center gap-1.5 rounded-full border border-[#dadce0] px-4 text-[13px] font-medium text-[#1a73e8] hover:bg-[#f0f6ff]"
          >
            <MessageSquare size={15} /> Message
          </button>
        )}
        <button
          onClick={() => dispatch({ type: "dispatching", id: p.id })}
          className="flex h-9 items-center gap-1.5 rounded-full border border-[#dadce0] px-4 text-[13px] font-medium text-[#1a73e8] hover:bg-[#f0f6ff]"
          title="Click a destination on the map"
        >
          <Navigation size={15} /> {isMe ? "Route me" : "Dispatch"}
        </button>
      </div>

      {state.dispatchingFor === p.id && (
        <div className="mx-6 mt-4 rounded-lg bg-[#e8f0fe] p-3 text-[13px] text-[#174ea6]">
          Click the destination on the map — {p.callsign} gets a street route from their live position. Esc to cancel.
        </div>
      )}

      {task && <TaskCard task={task} />}

      <dl className="mt-2 px-6">
        <Row k="Personnel ID" v={p.id} mono />
        {p.unit && <Row k="Unit" v={p.unit} />}
        <Row k="Status" v={p.online ? "Connected" : `Offline${p.last_seen ? ` · ${relativeTime(p.last_seen, state.now)}` : ""}`} />
        <Row k="Position" v={p.position ? formatCoord(p.position.point) : "—"} mono />
        {p.position && (
          <Row
            k="Fix"
            v={`${p.position.source === "manual" ? "set manually" : "GPS"}${p.position.accuracy_m ? ` · ±${p.position.accuracy_m} m` : ""} · ${relativeTime(p.position.at, state.now)}`}
          />
        )}
        {p.position?.speed_mps != null && <Row k="Speed" v={`${(p.position.speed_mps * 3.6).toFixed(0)} km/h`} />}
        <Row k="Registered" v={relativeTime(p.created_at, state.now)} />
      </dl>

      {isMe && (
        <div className="mx-6 mt-4 flex items-start gap-2 rounded-lg bg-[#f8f9fa] p-3 text-[12.5px] text-[#5f6368]">
          <MapPin size={15} className="mt-0.5 shrink-0" />
          <span>
            {state.geo === "active"
              ? "Sharing your GPS position with the hub."
              : state.geo === "denied"
                ? "Location permission denied — "
                : "No GPS fix yet — "}
            {state.geo !== "active" && (
              <button className="font-medium text-[#1a73e8] hover:underline" onClick={() => dispatch({ type: "placingMe", on: true })}>
                set your position on the map
              </button>
            )}
          </span>
        </div>
      )}

      {state.me?.role === "operator" && <PersonAdminActions p={p} />}

      {history.length > 0 && (
        <div className="mt-4 px-6">
          <h3 className="mb-1 text-[13px] font-medium uppercase tracking-wide text-[#70757a]">Previous tasks</h3>
          {history.map((t) => (
            <button key={t.id} onClick={() => dispatch({ type: "selectTask", id: t.id })} className="block w-full py-1.5 text-left text-[13px] text-[#3c4043] hover:text-[#1a73e8]">
              {t.destination.label} · <span className="text-[#70757a]">{t.status}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-4 border-b border-[#f1f3f4] py-2 text-[13.5px]">
      <dt className="text-[#5f6368]">{k}</dt>
      <dd className={`text-right text-[#202124] ${mono ? "font-mono text-[12.5px]" : ""}`}>{v}</dd>
    </div>
  );
}

/** Compact task summary with the right actions for whoever is looking. */
export function TaskCard({ task }: { task: Task }) {
  const { state, dispatch, updateTask } = useGeoVox();
  const me = state.me;
  const assignee = state.personnel[task.assignee_id];
  const issuer = state.personnel[task.issued_by_id];
  const mine = task.assignee_id === me?.id;
  const active = ["assigned", "accepted", "en_route"].includes(task.status);

  return (
    <div className="mx-6 mt-4 rounded-xl border border-[#cdebd8] bg-[#f1faf4] p-3">
      <button onClick={() => dispatch({ type: "selectTask", id: task.id })} className="block w-full text-left">
        <div className="flex items-center gap-1.5 text-[11.5px] font-medium uppercase tracking-wide text-[#0b6b3a]">
          <RouteIcon size={13} /> Task · {task.status.replace("_", " ")}
        </div>
        <div className="mt-0.5 text-[15px] font-medium text-[#202124]">
          {assignee?.callsign ?? "?"} → {task.destination.label}
        </div>
        <div className="text-[12.5px] text-[#3c4043]">{taskSummary(task)}</div>
        <div className="mt-1 line-clamp-2 text-[12.5px] italic text-[#5f6368]">
          “{task.instruction}” — {issuer?.callsign ?? "hub"}
        </div>
      </button>
      {active && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {mine && task.status === "assigned" && (
            <button onClick={() => updateTask(task.id, "en_route")} className="h-8 rounded-full bg-[#0f9d58] px-3 text-[12.5px] font-medium text-white">
              Accept
            </button>
          )}
          {mine && (
            <button onClick={() => updateTask(task.id, "arrived")} className="h-8 rounded-full border border-[#0f9d58] bg-white px-3 text-[12.5px] font-medium text-[#0b6b3a]">
              Arrived
            </button>
          )}
          {mine && task.status === "assigned" && (
            <button onClick={() => updateTask(task.id, "declined")} className="h-8 rounded-full border border-[#dadce0] bg-white px-3 text-[12.5px] font-medium text-[#5f6368]">
              Decline
            </button>
          )}
          {!mine && (me?.role === "operator" || task.issued_by_id === me?.id) && (
            <button onClick={() => updateTask(task.id, "cancelled")} className="h-8 rounded-full border border-[#dadce0] bg-white px-3 text-[12.5px] font-medium text-[#5f6368]">
              Cancel task
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function TaskDetail({ id }: { id: string }) {
  const { state, dispatch } = useGeoVox();
  const t = state.tasks[id];
  if (!t) return null;
  const assignee = state.personnel[t.assignee_id];
  return (
    <div className="gv-scroll min-h-0 flex-1 overflow-y-auto pb-6">
      <div className="hidden h-[68px] md:block" />
      <div className="flex items-center gap-2 px-4">
        <button onClick={() => dispatch({ type: "selectTask", id: null })} className="grid h-9 w-9 place-items-center rounded-full text-[#5f6368] hover:bg-[#f1f3f4]" aria-label="Back">
          <ArrowLeft size={18} />
        </button>
        <h2 className="text-[18px] text-[#202124]">Route task</h2>
      </div>
      <TaskCard task={t} />
      <dl className="mt-3 px-6">
        <Row k="Assignee" v={assignee ? `${assignee.callsign} (${assignee.id})` : t.assignee_id} />
        <Row k="Destination" v={t.destination.label} />
        <Row k="Coordinates" v={formatCoord(t.destination.point)} mono />
        {t.route && <Row k="Route" v={`${formatDistance(t.route.distance_m)} · ${Math.round(t.route.duration_s / 60)} min · ${t.route.profile}`} />}
        {t.route && <Row k="Routed from" v={`${formatCoord(t.route.origin)} · ${relativeTime(t.route.computed_at, state.now)}`} mono />}
        <Row k="Issued" v={relativeTime(t.created_at, state.now)} />
        {t.destination.osm && <Row k="OSM" v={`${t.destination.osm.type}/${t.destination.osm.id}`} mono />}
      </dl>
      {t.event_id && (
        <button onClick={() => dispatch({ type: "select", id: t.event_id! })} className="mx-6 mt-3 text-[13px] font-medium text-[#1a73e8] hover:underline">
          Open linked incident →
        </button>
      )}
      <p className="mx-6 mt-4 text-[11.5px] text-[#80868b]">Routing: OSRM on OpenStreetMap. The hub re-routes as the unit moves and marks arrival within 40 m.</p>
    </div>
  );
}
