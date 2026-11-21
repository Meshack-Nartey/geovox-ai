"use client";

import {
  Check,
  ChevronDown,
  ChevronUp,
  CircleX,
  Crown,
  Flag,
  Focus,
  Keyboard,
  LoaderCircle,
  LocateFixed,
  LocateOff,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Mic,
  Navigation,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { hubHealth, type HubHealth } from "@geovox/shared/hub-client";
import type { GeoEvent } from "@geovox/shared/types";
import { formatDistance, distanceM } from "@geovox/shared/geo";
import { clock, relativeTime } from "@geovox/shared/time";
import { missionChannel } from "@geovox/shared/hub-protocol";
import { MISSION_STATUS, missionColor } from "@geovox/shared/missions";
import { domainOfEvent } from "@geovox/shared/domains";
import { FieldProvider, hubUrl, useField, type VoiceResult } from "@/lib/field-store";
import { useVoiceCapture } from "@/lib/useVoiceCapture";
import { FieldLogin } from "./FieldLogin";
import { FieldMap } from "./FieldMap";
import { MapRail } from "./MapRail";
import { DOMAINS, kindLabel } from "@/lib/domains";
import type { Inspect } from "@/lib/field-store";

export default function FieldRoot() {
  return (
    <FieldProvider>
      <Gate />
    </FieldProvider>
  );
}

function Gate() {
  const { state } = useField();
  return state.session ? <Duty /> : <FieldLogin />;
}

const LANGS = [
  ["en-GB", "EN"],
  ["fr-FR", "FR"],
  ["de-DE", "DE"],
  ["es-ES", "ES"],
  ["it-IT", "IT"],
  ["nl-NL", "NL"],
  ["pl-PL", "PL"],
] as const;

const HOLD_MS = 350; // press longer than this = push-to-talk (release sends)

function readPref(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

/* -------------------------------------------------------------------------- */
/* Talk controller: one recorder driven by the mic button, the V key and the  */
/* long-press-on-map gesture.                                                  */
/* -------------------------------------------------------------------------- */

type Stage = "idle" | "processing" | "done" | "error";

function useTalk() {
  const { state, dispatch, submitVoice } = useField();
  const [lang, setLangState] = useState(() => readPref("geovox.lang", "en-GB"));
  const [stage, setStage] = useState<Stage>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [lastText, setLastText] = useState("");
  const [voiceRef, setVoiceRef] = useState<string | null>(null);
  const eventsRef = useRef(state.events);
  useEffect(() => {
    eventsRef.current = state.events;
  });

  const setLang = (l: string) => {
    setLangState(l);
    writePref("geovox.lang", l);
  };

  const deliver = useCallback(
    async (p: { transcript: string; audio?: Blob; durationS?: number }) => {
      setLastText(p.transcript);
      setStage("processing");
      setMessage(null);
      try {
        const r: VoiceResult = await submitVoice({ ...p, language: lang }, setVoiceRef);
        setStage("done");
        navigator.vibrate?.(40);
        if (r.kind === "task") {
          setMessage("Route ready");
          dispatch({ type: "follow", on: false });
        } else {
          const e = eventsRef.current.find((x) => x.id === r.event_id);
          setMessage(e ? `Reported · ${e.title}` : "Report sent to the operations room");
        }
        setTimeout(() => setStage((s) => (s === "done" ? "idle" : s)), 4000);
      } catch (err) {
        setStage("error");
        setMessage((err as Error).message);
        navigator.vibrate?.([60, 60, 60]);
      }
    },
    [submitVoice, lang, dispatch],
  );

  const cap = useVoiceCapture({
    language: lang,
    onDone: ({ transcript, audio, durationS, spoke }) => {
      if (!transcript && !spoke) {
        setStage("error");
        setMessage("Didn’t hear anything — try again.");
        return;
      }
      deliver({ transcript, audio, durationS }); // hub transcribes the audio with Whisper
    },
    onError: (m) => {
      setStage("error");
      setMessage(m);
    },
  });

  const start = useCallback(() => {
    if (cap.phase === "listening") return;
    setStage("idle");
    setMessage(null);
    navigator.vibrate?.(25);
    cap.start();
  }, [cap]);

  const progress = voiceRef ? state.progress[voiceRef] : undefined;
  const heard = progress?.find((p) => p.stage === "transcribe" && p.status === "done")?.transcript;

  return {
    lang,
    setLang,
    stage,
    setStage,
    message,
    lastText: heard ?? lastText,
    lastStep: progress?.at(-1),
    listening: cap.phase === "listening",
    live: `${cap.finalText} ${cap.interim}`.trim(),
    level: cap.level,
    start,
    stop: cap.stop,
    cancel: cap.cancel,
    deliver,
  };
}
type Talk = ReturnType<typeof useTalk>;

/* ---------------------------------- screen --------------------------------- */

function Duty() {
  const { state, dispatch } = useField();
  const talk = useTalk();
  const [incident, setIncident] = useState<GeoEvent | null>(null);
  const onIncident = useCallback((e: GeoEvent) => setIncident(e), []);
  const startRef = useRef(talk.start);
  useEffect(() => {
    startRef.current = talk.start;
  });
  const onLongPress = useCallback(() => startRef.current(), []);

  // Where the floating cards at the top end — the right-hand rail lives below them.
  const topStack = useRef<HTMLDivElement>(null);
  const [topEdge, setTopEdge] = useState(120);
  useEffect(() => {
    const el = topStack.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setTopEdge(Math.round(r.height > 0 ? r.bottom : r.top));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  // Keyboard: tap V = hands-free toggle, hold V = push-to-talk, Esc = cancel
  const listeningRef = useRef(talk.listening);
  useEffect(() => {
    listeningRef.current = talk.listening;
  });
  const talkRef = useRef(talk);
  useEffect(() => {
    talkRef.current = talk;
  });
  useEffect(() => {
    let downAt = 0;
    let wasListening = false;
    const typing = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.metaKey || e.ctrlKey || e.altKey;
    };
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.key === "Escape" && listeningRef.current) return talkRef.current.cancel();
      if (e.key !== "v" && e.key !== "V") return;
      e.preventDefault();
      if (e.repeat) return;
      downAt = Date.now();
      wasListening = listeningRef.current;
      if (wasListening) talkRef.current.stop();
      else talkRef.current.start();
    };
    const up = (e: KeyboardEvent) => {
      if ((e.key !== "v" && e.key !== "V") || typing(e) || wasListening) return;
      if (Date.now() - downAt > HOLD_MS && listeningRef.current) talkRef.current.stop(); // held → send on release
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  return (
    <main className="relative h-dvh w-screen select-none overflow-hidden bg-[#e5e3df] [-webkit-touch-callout:none]">
      <FieldMap onIncident={onIncident} onLongPress={onLongPress} />
      <TopBar />
      <div
        ref={topStack}
        className="pointer-events-none absolute inset-x-0 top-[calc(max(12px,env(safe-area-inset-top))+52px)] z-10 mx-auto flex max-w-[560px] flex-col items-stretch gap-2 px-3"
      >
        <OutsideAreaCard />
        <TaskCard />
        {incident && <IncidentCard e={incident} onClose={() => setIncident(null)} />}
        {state.inspect && <FeatureCard i={state.inspect} onClose={() => dispatch({ type: "inspect", i: null })} />}
        {state.notice && (
          <div className="pointer-events-auto flex items-start gap-2 rounded-2xl bg-[#202124] px-4 py-3 text-[13.5px] text-white shadow-lg">
            <span className="flex-1">{state.notice}</span>
            <button onClick={() => dispatch({ type: "notice", text: null })} aria-label="Dismiss" className="-m-1 p-1">
              <X size={16} />
            </button>
          </div>
        )}
      </div>
      <MapRail topPx={topEdge} />
      <BottomControls talk={talk} />
      {state.sheet === "comms" && <Comms />}
      {state.sheet === "menu" && <MenuSheet />}
      {state.sheet === "mission" && <MissionSheet />}
    </main>
  );
}

/** The incident's operational environment (Land, Sea, Air, Space, Cyber, Forest). */
function EnvChip({ e }: { e: GeoEvent }) {
  const m = DOMAINS[domainOfEvent(e)];
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-[1px] text-[11px] font-semibold" style={{ background: `${m.color}14`, color: m.color }}>
      <m.icon size={11} /> {m.short}
    </span>
  );
}

function IncidentCard({ e, onClose }: { e: GeoEvent; onClose: () => void }) {
  return (
    <div className="pointer-events-auto rounded-2xl bg-white p-3 shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold text-[#202124]">{e.title}</div>
          <div className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-[#5f6368]">
            <EnvChip e={e} />
            <span className="truncate">
              {e.location.label} · {clock(e.created_at)} · {e.report.reporter.callsign}
            </span>
          </div>
        </div>
        <button onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#5f6368]" aria-label="Close">
          <X size={16} />
        </button>
      </div>
      <p className="mt-1 line-clamp-3 text-[13px] italic text-[#3c4043]">“{e.report.translation ?? e.report.transcript}”</p>
    </div>
  );
}

const HIDDEN_PROPS = new Set(["id", "name", "highlight", "osm_type", "osm_id", "feature_id", "color", "coordinates", "kind"]);
function fmtProp(k: string, v: unknown): string {
  if (k === "altitude_ft") return `${Number(v).toLocaleString()} ft`;
  if (k === "speed_kt") return `${Math.round(Number(v))} kt`;
  if (k === "track" || k === "course" || k === "heading") return `${Math.round(Number(v))}°`;
  if (k === "alt_km") return `${Number(v).toLocaleString()} km`;
  if (k === "speed_kms") return `${v} km/s`;
  if (typeof v === "boolean") return v ? "yes" : "no";
  return String(v).replaceAll("_", " ");
}

/** Tapped aircraft / vessel / satellite / OSM facility from an environment layer. */
function FeatureCard({ i, onClose }: { i: Inspect; onClose: () => void }) {
  const m = DOMAINS[i.domain];
  const rows = Object.entries(i.props)
    .filter(([k, v]) => !HIDDEN_PROPS.has(k) && v != null && v !== "" && typeof v !== "object")
    .slice(0, 6);
  return (
    <div className="pointer-events-auto rounded-2xl bg-white p-3 shadow-lg">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: m.color }}>
          <m.icon size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold text-[#202124]">{i.title}</div>
          <div className="truncate text-[12.5px] capitalize text-[#5f6368]">{i.subtitle || kindLabel(String(i.props.kind ?? m.short))}</div>
        </div>
        <button onClick={onClose} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[#5f6368]" aria-label="Close">
          <X size={16} />
        </button>
      </div>
      {rows.length > 0 && (
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
          {rows.map(([k, v]) => (
            <div key={k} className="flex min-w-0 justify-between gap-2 border-b border-[#f1f3f4] py-1">
              <dt className="shrink-0 capitalize text-[#70757a]">{k.replace(/_(ft|kt|km|kms)$/, "").replaceAll("_", " ")}</dt>
              <dd className="truncate text-right text-[#202124]">{fmtProp(k, v)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function TopBar() {
  const { state, dispatch, myMission } = useField();
  const me = state.me;
  const gps = state.geo === "active";
  const outside = !!me && myMission?.status === "active" && myMission.outside_ids.includes(me.id);
  return (
    <div className="absolute inset-x-0 top-0 z-20 mx-auto flex max-w-[560px] items-center gap-2 px-3 pt-[max(12px,env(safe-area-inset-top))]">
      <button onClick={() => dispatch({ type: "sheet", s: "menu" })} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white shadow-md" aria-label="Menu">
        <Menu size={20} />
      </button>
      <button
        onClick={() => myMission && dispatch({ type: "sheet", s: "mission" })}
        disabled={!myMission}
        className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full bg-white px-4 text-left shadow-md"
        aria-label={myMission ? `Mission ${myMission.name}` : undefined}
      >
        <span className="min-w-0">
          <span className={`block truncate font-semibold text-[#202124] ${myMission ? "text-[14px] leading-4" : "text-[15px]"}`}>{me?.callsign ?? state.session?.person.callsign}</span>
          {myMission && (
            <span className="flex items-center gap-1 truncate text-[11.5px] font-medium leading-4" style={{ color: outside ? "#c5221f" : missionColor(myMission.id) }}>
              {outside ? <ShieldAlert size={11} className="shrink-0" /> : <Flag size={11} className="shrink-0" />}
              <span className="truncate">
                {myMission.name}
                {myMission.status === "planned" ? " · planned" : ""}
                {myMission.leader_id === me?.id ? " · lead" : ""}
              </span>
            </span>
          )}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2.5">
          {state.hub === "online" ? <Wifi size={16} className="text-[#1e8e3e]" aria-label="Hub online" /> : <WifiOff size={16} className="text-[#d93025]" aria-label="Hub offline" />}
          {gps ? <LocateFixed size={16} className="text-[#1a73e8]" aria-label="GPS active" /> : <LocateOff size={16} className="text-[#e37400]" aria-label="No GPS" />}
        </span>
      </button>
      <button
        onClick={() => dispatch({ type: "sheet", s: "comms" })}
        className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white shadow-md"
        aria-label={`Messages${state.unread ? ` (${state.unread} unread)` : ""}`}
      >
        <MessageSquare size={19} />
        {state.unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#d93025] px-1 text-[11px] font-semibold text-white">{state.unread}</span>
        )}
      </button>
    </div>
  );
}

function TaskCard() {
  const { state, myTask, updateTask, dispatch } = useField();
  const [open, setOpen] = useState(true);
  if (!myTask) return null;
  const by = state.personnel[myTask.issued_by_id];
  const self = myTask.issued_by_id === myTask.assignee_id;
  const pos = state.me?.position?.point;
  const left = pos ? distanceM(pos, myTask.destination.point) : null;
  const eta = myTask.route ? `${formatDistance(myTask.route.distance_m)} · ${Math.max(1, Math.round(myTask.route.duration_s / 60))} min` : myTask.route_note;

  return (
    <div className="pointer-events-auto overflow-hidden rounded-2xl bg-[#0f9d58] text-white shadow-lg">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-4 py-3 text-left" aria-expanded={open}>
        <Navigation size={18} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-semibold uppercase tracking-wide text-white/80">
            {self ? "Your route" : `Task · ${by?.callsign ?? "control"}`} · {myTask.status.replace("_", " ")}
          </span>
          <span className="block truncate text-[17px] font-semibold leading-6">{myTask.destination.label}</span>
          <span className="block truncate text-[12.5px] text-white/90">
            {eta}
            {left != null ? ` · ${formatDistance(left)} away` : ""}
          </span>
        </span>
        {open ? <ChevronUp size={18} className="shrink-0" /> : <ChevronDown size={18} className="shrink-0" />}
      </button>
      {open && (
        <div className="px-4 pb-3">
          {!self && <div className="mb-2 line-clamp-2 text-[12.5px] italic text-white/85">“{myTask.instruction}”</div>}
          <div className="flex gap-2">
            {myTask.status === "assigned" && !self && (
              <button onClick={() => updateTask(myTask.id, "en_route")} className="h-11 flex-1 rounded-xl bg-white text-[15px] font-semibold text-[#0b6b3a]">
                Accept
              </button>
            )}
            <button onClick={() => updateTask(myTask.id, "arrived")} className="h-11 flex-1 rounded-xl bg-white/20 text-[15px] font-semibold">
              Arrived
            </button>
            {myTask.status === "assigned" && !self && (
              <button onClick={() => updateTask(myTask.id, "declined")} className="h-11 rounded-xl bg-white/10 px-4 text-[14px]">
                Decline
              </button>
            )}
            <button
              onClick={() => dispatch({ type: "follow", on: false })}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white/10"
              aria-label="Show whole route"
              title="Show whole route"
            >
              <MapPin size={18} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function BottomControls({ talk }: { talk: Talk }) {
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  const [hint, setHint] = useState(() => readPref("geovox.hint.talk", "") !== "seen");
  const press = useRef<{ at: number; wasListening: boolean } | null>(null);

  const dismissHint = () => {
    setHint(false);
    writePref("geovox.hint.talk", "seen");
  };

  // Mic button: press-and-hold = push-to-talk (release sends); tap = hands-free (auto-stops on pause)
  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    press.current = { at: Date.now(), wasListening: talk.listening };
    if (hint) dismissHint();
    if (talk.listening) talk.stop();
    else talk.start();
  };
  const onUp = () => {
    const p = press.current;
    press.current = null;
    if (!p || p.wasListening) return;
    if (Date.now() - p.at > HOLD_MS) talk.stop(); // held → send on release
  };

  const showCard = talk.listening || talk.stage !== "idle";

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 mx-auto flex max-w-[560px] flex-col items-center gap-3 px-3 pb-[max(16px,env(safe-area-inset-bottom))]">

      {hint && !showCard && !typing && (
        <button onClick={dismissHint} className="pointer-events-auto max-w-[340px] rounded-2xl bg-[#202124]/90 px-4 py-2.5 text-center text-[12.5px] leading-[18px] text-white shadow-lg">
          <b>Hold</b> the mic to talk · <b>tap</b> for hands-free · or <b>long-press the map</b>
          <span className="hidden sm:inline"> · press <kbd className="rounded bg-white/20 px-1">V</kbd></span>
        </button>
      )}

      {showCard && (
        <div className="pointer-events-auto w-full rounded-2xl bg-white p-4 shadow-xl">
          <div className="mb-1 flex items-center gap-2 text-[11.5px] font-semibold uppercase tracking-wide text-[#70757a]">
            {talk.listening && (
              <>
                <span className="h-2 w-2 animate-pulse rounded-full bg-[#d93025]" /> Listening · release or pause to send
              </>
            )}
            {!talk.listening && talk.stage === "processing" && (
              <>
                <LoaderCircle size={13} className="animate-spin text-[#1a73e8]" />
                <span className="truncate normal-case">{talk.lastStep?.detail ?? "Sending to the hub"}</span>
              </>
            )}
            {!talk.listening && talk.stage === "done" && (
              <>
                <Check size={14} className="text-[#1e8e3e]" /> <span className="truncate normal-case text-[#1e8e3e]">{talk.message}</span>
              </>
            )}
            {!talk.listening && talk.stage === "error" && (
              <>
                <CircleX size={14} className="shrink-0 text-[#d93025]" /> <span className="normal-case text-[#d93025]">{talk.message}</span>
              </>
            )}
          </div>
          <p className={`max-h-[30vh] overflow-y-auto text-[17px] leading-6 ${talk.live || talk.lastText ? "text-[#202124]" : "text-[#9aa0a6]"}`}>
            {talk.listening ? talk.live || "Speak — e.g. “Road flooded near the station” or “Navigate to Hôtel de Ville”." : talk.lastText}
          </p>
          {talk.listening && (
            <div className="mt-3 flex h-6 items-end gap-[3px]" aria-hidden>
              {Array.from({ length: 28 }, (_, i) => (
                <span
                  key={i}
                  className="flex-1 rounded-full bg-[#d93025] transition-[height]"
                  style={{ height: `${Math.max(12, talk.level * 100 * (0.5 + Math.abs(Math.sin(i * 1.7 + talk.live.length))))}%`, opacity: 0.35 + (i / 28) * 0.65 }}
                />
              ))}
            </div>
          )}
          {!talk.listening && talk.stage !== "processing" && (
            <button onClick={() => talk.setStage("idle")} className="mt-2 text-[12.5px] font-medium text-[#5f6368]">
              Dismiss
            </button>
          )}
        </div>
      )}

      {typing ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) talk.deliver({ transcript: typed.trim() });
            setTyped("");
            setTyping(false);
          }}
          className="pointer-events-auto flex w-full items-center gap-2 rounded-full bg-white p-1.5 shadow-xl"
        >
          <button type="button" onClick={() => setTyping(false)} className="grid h-11 w-11 place-items-center rounded-full text-[#5f6368]" aria-label="Close">
            <X size={20} />
          </button>
          <input
            autoFocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Report, or “navigate to …”"
            className="h-11 min-w-0 flex-1 select-text bg-transparent text-[16px] outline-none"
          />
          <button type="submit" className="grid h-11 w-11 place-items-center rounded-full bg-[#1a73e8] text-white" aria-label="Send">
            <Send size={18} />
          </button>
        </form>
      ) : (
        <div className="pointer-events-auto flex items-center gap-5">
          <select
            value={talk.lang}
            onChange={(e) => talk.setLang(e.target.value)}
            disabled={talk.listening}
            className="h-12 w-[62px] rounded-full bg-white px-2 text-center text-[14px] font-semibold shadow-md outline-none"
            aria-label="Spoken language"
          >
            {LANGS.map(([c, l]) => (
              <option key={c} value={c}>
                {l}
              </option>
            ))}
          </select>
          <button
            onPointerDown={onDown}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onContextMenu={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                if (talk.listening) talk.stop();
                else talk.start();
              }
            }}
            className={`relative grid h-[80px] w-[80px] touch-none place-items-center rounded-full text-white shadow-[0_6px_20px_rgba(217,48,37,0.5)] transition-transform active:scale-95 ${talk.listening ? "scale-110 bg-[#a50e0e]" : "bg-[#d93025]"}`}
            aria-label={talk.listening ? "Stop and send" : "Talk (hold for push-to-talk)"}
          >
            {talk.listening && <span className="absolute inset-0 animate-ping rounded-full bg-[#d93025] opacity-30" />}
            {talk.listening ? <Square size={28} fill="#fff" /> : <Mic size={34} />}
          </button>
          {talk.listening ? (
            <button onClick={talk.cancel} className="grid h-12 w-12 place-items-center rounded-full bg-white text-[#5f6368] shadow-md" aria-label="Cancel">
              <X size={20} />
            </button>
          ) : (
            <button onClick={() => setTyping(true)} className="grid h-12 w-12 place-items-center rounded-full bg-white text-[#3c4043] shadow-md" aria-label="Type instead">
              <Keyboard size={20} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Comms() {
  const { state, dispatch, send } = useField();
  const me = state.me;
  const { myMission } = useField();
  const [tab, setTo] = useState<string>(myMission ? "team" : "control");
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const operators = Object.values(state.personnel).filter((p) => p.role === "operator");
  const control = operators.find((p) => p.online) ?? operators[0];
  const channel = myMission ? missionChannel(myMission.id) : null;
  // On a mission, the broadcast tab is the team channel (operations-room broadcasts show there too).
  const to = tab === "team" && !channel ? "all" : tab === "all" && channel ? "team" : tab;
  const target = to === "team" ? channel : to === "all" ? "all" : control?.id;
  const thread = state.messages.filter((m) =>
    to === "team"
      ? m.to === channel || m.to === "all"
      : to === "all"
        ? m.to === "all"
        : m.to !== "all" && !m.to.startsWith("mission:") && (m.from_id === me?.id || m.to === me?.id),
  );
  // Block body: newer Chromium returns a Promise from scrollIntoView, which must not leak out of the effect.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [thread.length, to]);

  return (
    <div className="absolute inset-0 z-30 flex select-text flex-col bg-white">
      <div className="mx-auto flex w-full max-w-[640px] items-center gap-2 border-b border-[#e8eaed] px-3 pb-2 pt-[max(12px,env(safe-area-inset-top))]">
        <button onClick={() => dispatch({ type: "sheet", s: "none" })} className="grid h-11 w-11 place-items-center rounded-full" aria-label="Close">
          <X size={20} />
        </button>
        <div className="flex min-w-0 flex-1 rounded-full bg-[#f1f3f4] p-1">
          {(
            [
              ["control", `Control${control ? ` · ${control.callsign}` : ""}`],
              channel ? ["team", `Team · ${myMission!.name}`] : ["all", "All units"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} onClick={() => setTo(k)} className={`h-9 min-w-0 flex-1 truncate rounded-full px-2 text-[13.5px] font-medium ${to === k ? "bg-white text-[#1a73e8] shadow-sm" : "text-[#5f6368]"}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="mx-auto min-h-0 w-full max-w-[640px] flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-3">
        {thread.map((m) => {
          const mine = m.from_id === me?.id;
          const from = m.from_id === "hub" ? "GeoVox hub" : (state.personnel[m.from_id]?.callsign ?? "?");
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : ""}`}>
              <div className={`max-w-[82%] rounded-2xl px-3 py-2 ${mine ? "bg-[#1a73e8] text-white" : "bg-[#f1f3f4] text-[#202124]"}`}>
                <div className={`text-[11px] ${mine ? "text-white/75" : "text-[#70757a]"}`}>
                  {from} · {clock(m.at)}
                </div>
                <div className="whitespace-pre-wrap break-words text-[15px] leading-5">{m.text}</div>
              </div>
            </div>
          );
        })}
        {!thread.length && <p className="py-16 text-center text-[14px] text-[#9aa0a6]">No messages yet.</p>}
        <div ref={end} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim() || !target) return;
          send({ t: "chat", to: target, text: text.trim() });
          setText("");
        }}
        className="mx-auto flex w-full max-w-[640px] items-center gap-2 border-t border-[#e8eaed] p-3 pb-[max(12px,env(safe-area-inset-bottom))]"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={to === "team" ? "Message your team" : to === "all" ? "Message all units" : "Message control"}
          className="h-12 min-w-0 flex-1 rounded-full border border-[#dadce0] px-4 text-[16px] outline-none focus:border-[#1a73e8]"
        />
        <button type="submit" disabled={!text.trim() || !target} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#1a73e8] text-white disabled:opacity-40" aria-label="Send">
          <Send size={18} />
        </button>
      </form>
    </div>
  );
}

function MenuSheet() {
  const { state, dispatch, signOut, send, myMission } = useField();
  const me = state.me;
  const [health, setHealth] = useState<HubHealth | null>(null);
  useEffect(() => {
    hubHealth(hubUrl()).then(setHealth);
  }, []);
  const close = () => dispatch({ type: "sheet", s: "none" });
  return (
    <div className="absolute inset-0 z-30 flex items-end justify-center bg-black/40" onClick={close}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[560px] rounded-t-3xl bg-white p-5 pb-[max(20px,env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#dadce0]" />
        <div className="mb-4">
          <div className="text-[19px] font-semibold text-[#202124]">{me?.callsign}</div>
          <div className="text-[13.5px] text-[#5f6368]">
            {me?.name} · {me?.id}
            {me?.unit ? ` · ${me.unit}` : ""}
          </div>
        </div>
        <div className="mb-1 flex items-start gap-3 border-t border-[#f1f3f4] py-3 text-[13px] text-[#5f6368]">
          <Sparkles size={18} className="mt-0.5 shrink-0 text-[#7b1fa2]" />
          <span>
            Speech: <b className="text-[#202124]">{health?.ai.speech ?? "browser captions (GeoVox AI offline)"}</b>
            <br />
            Understanding: <b className="text-[#202124]">{health?.ai.semantic ? `${health.ai.semantic} (GeoVox AI)` : (health?.fallback.language ?? "…")}</b>
          </span>
        </div>
        <label className="flex items-center justify-between gap-3 border-t border-[#f1f3f4] py-3">
          <span>
            <span className="block text-[15px] text-[#202124]">Share my location</span>
            <span className="block text-[12.5px] text-[#5f6368]">GPS: {state.geo}</span>
          </span>
          <input type="checkbox" className="h-6 w-6 accent-[#1a73e8]" checked={state.shareLocation} onChange={(e) => dispatch({ type: "share", on: e.target.checked })} />
        </label>
        {state.geo !== "active" && (
          <p className="mb-2 flex items-start gap-2 rounded-xl bg-[#fef7e6] p-3 text-[12.5px] text-[#8a4b00]">
            <MapPin size={15} className="mt-0.5 shrink-0" /> No GPS fix. Allow location for this site in the browser settings (HTTPS required).
          </p>
        )}
        <button
          onClick={() => {
            if (me?.position) send({ t: "chat", to: "all", text: `${me.callsign} position check-in` });
            close();
          }}
          className="flex w-full items-center gap-3 border-t border-[#f1f3f4] py-3 text-left text-[15px] text-[#202124]"
        >
          <MessageSquare size={18} className="text-[#5f6368]" /> Send check-in to {myMission ? "my team" : "all units"}
        </button>
        <button onClick={signOut} className="flex w-full items-center gap-3 border-t border-[#f1f3f4] py-3 text-left text-[15px] text-[#d93025]">
          <LogOut size={18} /> Sign out
        </button>
      </div>
    </div>
  );
}

/** Red banner when the unit is outside its active mission's area (geofence). */
function OutsideAreaCard() {
  const { state, dispatch, myMission } = useField();
  const me = state.me;
  if (!me || !myMission || myMission.status !== "active" || !myMission.outside_ids.includes(me.id)) return null;
  return (
    <div className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-[#c5221f] px-4 py-3 text-white shadow-lg" role="alert">
      <ShieldAlert size={20} className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-semibold leading-5">Outside the mission area</span>
        <span className="block truncate text-[12.5px] text-white/90">Return to {myMission.area?.label ?? "the area of operations"} or contact control</span>
      </span>
      <button onClick={() => dispatch({ type: "focusArea" })} className="h-9 shrink-0 rounded-xl bg-white/20 px-3 text-[13px] font-semibold">
        Show
      </button>
    </div>
  );
}

/** Mission briefing: objective, area, team, leader. */
function MissionSheet() {
  const { state, dispatch, myMission: m } = useField();
  const me = state.me;
  if (!m || !me) return null;
  const close = () => dispatch({ type: "sheet", s: "none" });
  const st = MISSION_STATUS[m.status];
  const lead = m.leader_id ? state.personnel[m.leader_id] : null;
  const iLead = m.leader_id === me.id;
  const team = m.member_ids.map((id) => state.personnel[id]).filter(Boolean);
  const pos = me.position?.point;
  return (
    <div className="absolute inset-0 z-30 flex items-end justify-center bg-black/40" onClick={close}>
      <div onClick={(e) => e.stopPropagation()} className="flex max-h-[85dvh] w-full max-w-[560px] flex-col rounded-t-3xl bg-white pb-[max(16px,env(safe-area-inset-bottom))]">
        <div className="mx-auto mb-3 mt-3 h-1 w-10 shrink-0 rounded-full bg-[#dadce0]" />
        <div className="shrink-0 px-5">
          <div className="flex items-center gap-2">
            <Flag size={18} style={{ color: missionColor(m.id) }} />
            <h2 className="min-w-0 flex-1 truncate text-[20px] font-semibold text-[#202124]">{m.name}</h2>
            <span className="rounded-full px-2 py-0.5 text-[11.5px] font-semibold" style={{ color: st.color, background: st.bg }}>
              {st.label}
            </span>
          </div>
          {m.objective && <p className="mt-1.5 whitespace-pre-wrap text-[14px] leading-5 text-[#3c4043]">{m.objective}</p>}
          <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-[#5f6368]">
            <MapPin size={14} /> {m.area?.label ?? "No area set"}
            {m.started_at ? ` · started ${relativeTime(m.started_at, Date.parse(m.updated_at))}` : ""}
          </p>
          {iLead && (
            <p className="mt-2 flex items-start gap-2 rounded-xl bg-[#fef7e0] p-3 text-[12.5px] text-[#7a4a00]">
              <Crown size={15} className="mt-0.5 shrink-0" />
              <span>
                You are team leader. You can task your team by voice — e.g. <i>“{team.find((p) => p.id !== me.id)?.callsign ?? "BRAVO-2"}, go to the bridge”</i>.
              </span>
            </p>
          )}
          <div className="mt-3 flex gap-2">
            {m.area && (
              <button onClick={() => dispatch({ type: "focusArea" })} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#1a73e8] text-[14.5px] font-semibold text-white">
                <Focus size={17} /> Show area
              </button>
            )}
            <button onClick={() => dispatch({ type: "sheet", s: "comms" })} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#e8f0fe] text-[14.5px] font-semibold text-[#1967d2]">
              <MessageSquare size={17} /> Team channel
            </button>
          </div>
        </div>
        <div className="mt-3 flex shrink-0 items-center gap-2 border-t border-[#f1f3f4] px-5 pt-3 text-[12px] font-semibold uppercase tracking-wide text-[#5f6368]">
          <Users size={14} /> Team · {team.length}
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5">
          {team.map((p) => {
            const out = m.status === "active" && m.outside_ids.includes(p.id);
            const d = pos && p.position && p.id !== me.id ? distanceM(pos, p.position.point) : null;
            return (
              <li key={p.id} className="flex items-center gap-3 border-b border-[#f1f3f4] py-2.5 last:border-0">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.online ? "#1e8e3e" : "#9aa0a6" }} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[15px] font-medium text-[#202124]">
                    {p.callsign}
                    {p.id === me.id && <span className="text-[12px] font-normal text-[#80868b]">(you)</span>}
                    {p.id === lead?.id && <Crown size={13} className="text-[#b06000]" aria-label="team leader" />}
                  </span>
                  <span className="block truncate text-[12.5px] text-[#70757a]">
                    {p.name}
                    {d != null ? ` · ${formatDistance(d)} away` : ""}
                  </span>
                </span>
                {out && <span className="rounded-full bg-[#fce8e6] px-2 py-0.5 text-[11px] font-semibold text-[#c5221f]">outside</span>}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
