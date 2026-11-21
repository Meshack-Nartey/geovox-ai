"use client";

import { Check, CircleX, History, Keyboard, LoaderCircle, Mic, Navigation, Send, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CATEGORY_META, LANGUAGES, PIPELINE_STAGES } from "@/lib/meta";
import { createSpeechRecognition, pickMimeType, type SpeechRec } from "@/lib/speech";
import { useGeoVox, type VoiceResult } from "@/lib/store";
import { taskSummary } from "../panel/TeamPanel";
import { ConfidenceMeter } from "../panel/ConfidenceMeter";

type Phase = "idle" | "listening" | "typing" | "processing" | "done" | "error";

const SILENCE_MS = 1800; // auto-stop after this much quiet once speech has started
const NO_SPEECH_MS = 9000; // give up if nothing is said
const MAX_MS = 60_000;
const VOICE_RMS = 0.025;

function usePersisted(key: string, initial: string): [string, (v: string) => void] {
  const [v, setV] = useState(() => {
    try {
      return localStorage.getItem(key) ?? initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (nv: string) => {
      setV(nv);
      try {
        localStorage.setItem(key, nv);
      } catch {}
    },
    [key],
  );
  return [v, set];
}

/**
 * Inline, assistant-style voice capture: one click starts listening, the waveform and live
 * transcript stream in place, it stops by itself when the speaker pauses, and the report is
 * mapped automatically — no dialog.
 */
export function VoiceDock() {
  const { state, dispatch, submitVoice } = useGeoVox();
  const [rawPhase, setPhase] = useState<Phase>("idle");
  const [language, setLanguage] = usePersisted("geovox.lang", "en-GB");
  const callsign = state.me?.callsign ?? "";
  const [finalText, setFinalText] = useState("");
  const [interim, setInterim] = useState("");
  const [typed, setTyped] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [ref, setRef] = useState<string | null>(null);
  const [result, setResult] = useState<VoiceResult | null>(null);

  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const speechRef = useRef<SpeechRec | null>(null);
  const finalRef = useRef("");
  const interimRef = useRef("");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef(0);
  const ctxRef = useRef<AudioContext | null>(null);
  const startRef = useRef(0);
  const lastVoiceRef = useRef(0);
  const spokeRef = useRef(false);
  const finishingRef = useRef(false);
  const cancelledRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const job = ref ? state.jobs[ref] : undefined;
  const resultEvent = result?.kind === "event" ? state.events.find((e) => e.id === result.event_id) : undefined;
  const resultTask = result?.kind === "task" ? state.tasks[result.task_id] : undefined;
  const stageNow = [...PIPELINE_STAGES].reverse().find((s) => job?.stages[s.id]);
  const stagesDone = PIPELINE_STAGES.filter((s) => job?.stages[s.id]?.status === "done").length;

  /* --------------------------- teardown helpers --------------------------- */

  const stopAudio = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
    const sr = speechRef.current;
    speechRef.current = null;
    if (sr) {
      sr.onend = null;
      try {
        sr.stop();
      } catch {}
    }
  }, []);

  const reset = useCallback(() => {
    stopAudio();
    finishingRef.current = false;
    spokeRef.current = false;
    finalRef.current = "";
    interimRef.current = "";
    setFinalText("");
    setInterim("");
    setElapsed(0);
    setError(null);
    setResult(null);
    setRef(null);
    setPhase("idle");
  }, [stopAudio]);

  useEffect(() => () => stopAudio(), [stopAudio]);

  /* ------------------------------ submission ------------------------------ */

  const send = useCallback(
    async (p: { transcript: string; audio?: Blob; durationS?: number }) => {
      setPhase("processing");
      setFinalText(p.transcript);
      setInterim("");
      try {
        const r = await submitVoice({ transcript: p.transcript, audio: p.audio, durationS: p.durationS, language }, setRef);
        setResult(r);
        setPhase("done");
        if (r.kind === "event") dispatch({ type: "select", id: r.event_id });
        else dispatch({ type: "selectTask", id: r.task_id });
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setPhase("error");
      }
    },
    [submitVoice, language, dispatch],
  );
  const phase = rawPhase;
  const shownError = error;

  // Collapse a few seconds after success
  useEffect(() => {
    if (phase !== "done") return;
    const t = setTimeout(reset, 4000);
    return () => clearTimeout(t);
  }, [phase, reset]);

  /* ------------------------------- listening ------------------------------ */

  const finish = useCallback(() => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    // let speech recognition flush its last result
    try {
      speechRef.current?.stop();
    } catch {}
    setTimeout(() => {
      if (recRef.current?.state === "recording") recRef.current.stop();
      else stopAudio();
    }, 350);
  }, [stopAudio]);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    if (recRef.current?.state === "recording") recRef.current.stop();
    reset();
  }, [reset]);

  const start = useCallback(async () => {
    if (phase === "listening") return finish();
    reset();
    cancelledRef.current = false;
    setPhase("listening");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streamRef.current = stream;
      const mimeType = pickMimeType();
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = async () => {
        const durationS = (Date.now() - startRef.current) / 1000;
        stopAudio();
        if (cancelledRef.current) return;
        const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
        // Live captions are only a preview — the hub transcribes the audio with Whisper (GeoVox AI).
        const transcript = `${finalRef.current} ${interimRef.current}`.replace(/\s+/g, " ").trim();
        if (!transcript && !spokeRef.current) {
          setError("Didn’t hear anything. Check the microphone and try again.");
          setPhase("error");
          return;
        }
        send({ transcript, audio: blob, durationS });
      };
      recRef.current = rec;
      rec.start(250);
      startRef.current = Date.now();
      lastVoiceRef.current = Date.now();

      // live waveform + voice-activity detection
      const ctx = new AudioContext();
      ctxRef.current = ctx;
      const an = ctx.createAnalyser();
      an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const levels: number[] = new Array(64).fill(0);
      let frame = 0;
      const draw = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / buf.length);
        const now = Date.now();
        if (rms > VOICE_RMS) {
          lastVoiceRef.current = now;
          spokeRef.current = true;
        }
        if (frame++ % 2 === 0) {
          levels.push(Math.min(1, rms * 7));
          levels.shift();
        }
        const c = canvasRef.current;
        const g = c?.getContext("2d");
        if (c && g) {
          g.clearRect(0, 0, c.width, c.height);
          const bw = c.width / levels.length;
          levels.forEach((l, i) => {
            const h = Math.max(4, l * c.height);
            g.globalAlpha = 0.25 + 0.75 * (i / levels.length);
            g.fillStyle = "#d93025";
            g.beginPath();
            g.roundRect(i * bw + 1.5, (c.height - h) / 2, bw - 3, h, 3);
            g.fill();
          });
        }
        const el = now - startRef.current;
        if (frame % 6 === 0) setElapsed(el / 1000);
        if (!finishingRef.current) {
          if (spokeRef.current && now - lastVoiceRef.current > SILENCE_MS && (finalRef.current || interimRef.current || el > 2500)) finish();
          else if (!spokeRef.current && el > NO_SPEECH_MS) finish();
          else if (el > MAX_MS) finish();
        }
        rafRef.current = requestAnimationFrame(draw);
      };
      draw();

      // live transcript
      const sr = createSpeechRecognition(language);
      if (sr) {
        sr.onresult = (e) => {
          let inter = "";
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const r = e.results[i];
            if (r.isFinal) finalRef.current += r[0].transcript + " ";
            else inter += r[0].transcript;
          }
          interimRef.current = inter;
          lastVoiceRef.current = Date.now();
          spokeRef.current = true;
          setFinalText(finalRef.current.trim());
          setInterim(inter);
        };
        sr.onerror = () => {};
        sr.onend = () => {
          // Recogniser ended on its own (end of utterance) → wrap up if the person spoke
          if (speechRef.current === sr && spokeRef.current) finish();
        };
        try {
          sr.start();
          speechRef.current = sr;
        } catch {}
      }
    } catch (err) {
      stopAudio();
      setError(
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Microphone access was blocked. Allow it in the browser’s site settings, or type the report."
          : `Couldn’t start the microphone: ${err instanceof Error ? err.message : String(err)}`,
      );
      setPhase("error");
    }
  }, [phase, finish, reset, stopAudio, language, send]);

  // Keyboard: V to talk / stop, Esc to cancel
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "v" || e.key === "V") {
        e.preventDefault();
        if (phase === "idle" || phase === "listening" || phase === "error" || phase === "done") start();
      } else if (e.key === "Escape" && (phase === "listening" || phase === "typing" || phase === "error")) cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, start, cancel]);

  useEffect(() => {
    if (phase === "typing") inputRef.current?.focus();
  }, [phase]);

  /* --------------------------------- render -------------------------------- */

  if (state.replay.active) return null;

  if (phase === "idle") {
    return (
      <div className="pointer-events-auto flex items-center gap-2">
        <button
          onClick={start}
          className="group flex h-14 w-14 items-center justify-center gap-2.5 rounded-full bg-[#d93025] text-[15px] font-medium text-white shadow-[0_3px_10px_rgba(217,48,37,0.45)] transition-transform hover:bg-[#c5221f] active:scale-95 sm:w-auto sm:justify-start sm:pl-5 sm:pr-6"
          title="Start speaking (V)"
          aria-label="Voice report"
        >
          <Mic size={22} /> <span className="hidden sm:inline">Voice report</span>
          <kbd className="ml-1 hidden rounded border border-white/40 px-1.5 text-[11px] font-normal text-white/85 sm:inline">V</kbd>
        </button>
        <button
          onClick={() => {
            reset();
            setPhase("typing");
          }}
          className="grid h-11 w-11 place-items-center rounded-full bg-white text-[#3c4043] shadow-[0_1px_4px_rgba(0,0,0,0.3)] hover:bg-[#f8f9fa]"
          title="Type a report"
          aria-label="Type a report"
        >
          <Keyboard size={18} />
        </button>
        <button
          onClick={() => dispatch({ type: "replay", patch: { active: true, t: Date.now(), playing: false } })}
          className="flex h-11 items-center gap-2 rounded-full bg-white px-4 text-[14px] font-medium text-[#3c4043] shadow-[0_1px_4px_rgba(0,0,0,0.3)] hover:bg-[#f8f9fa]"
          title="Historical replay"
        >
          <History size={18} /> <span className="hidden sm:inline">Replay</span>
        </button>
      </div>
    );
  }

  // after upload, show what Whisper heard (authoritative) instead of the browser preview
  const whisperText = rawPhase !== "listening" ? job?.transcript : undefined;
  const shown = whisperText ?? `${finalText} ${interim}`.trim();

  return (
    <div className="pointer-events-auto w-[min(600px,calc(100vw-24px))] overflow-hidden rounded-2xl bg-white shadow-[0_6px_24px_rgba(0,0,0,0.28)]">
      {/* transcript / prompt */}
      {phase !== "typing" && (
        <div className="px-5 pb-1 pt-4">
          <div className="mb-1 flex items-center gap-2 text-[11.5px] font-medium uppercase tracking-wide text-[#70757a]">
            {phase === "listening" && (
              <>
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#d93025] opacity-70" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[#d93025]" />
                </span>
                Listening · {callsign}
              </>
            )}
            {phase === "processing" && <>Whisper + Mistral on the hub · {callsign}</>}
            {phase === "done" && <span className="text-[#1e8e3e]">Mapped</span>}
            {phase === "error" && <span className="text-[#d93025]">Couldn’t map that</span>}
          </div>
          <p className={`min-h-[28px] text-[17px] leading-7 ${shown ? "text-[#202124]" : "text-[#9aa0a6]"}`}>
            {whisperText ? (
              whisperText
            ) : shown ? (
              <>
                {finalText} <span className="text-[#9aa0a6]">{interim}</span>
              </>
            ) : phase === "listening" ? (
              "Speak your report — I’ll map it when you stop."
            ) : (
              ""
            )}
          </p>
        </div>
      )}

      {phase === "listening" && (
        <div className="flex items-center gap-3 px-4 pb-4 pt-2">
          <button onClick={cancel} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#5f6368] hover:bg-[#f1f3f4]" aria-label="Cancel (Esc)" title="Cancel (Esc)">
            <X size={20} />
          </button>
          <canvas ref={canvasRef} width={720} height={80} className="h-10 min-w-0 flex-1" aria-hidden />
          <span className="w-10 shrink-0 text-right font-mono text-[13px] tabular-nums text-[#5f6368]">
            {Math.floor(elapsed / 60)}:{String(Math.floor(elapsed % 60)).padStart(2, "0")}
          </span>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="h-8 shrink-0 rounded-full border border-[#dadce0] bg-white px-2 text-[12px] text-[#3c4043] outline-none"
            aria-label="Spoken language"
            title="Spoken language (applies to the next report)"
          >
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.code.slice(0, 2).toUpperCase()}
              </option>
            ))}
          </select>
          <button
            onClick={finish}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#1a73e8] text-white hover:bg-[#1765cc]"
            aria-label="Done — map it"
            title="Done — map it (V)"
          >
            <Check size={22} />
          </button>
        </div>
      )}

      {phase === "typing" && (
        <div className="p-3">
          <p className="mb-2 px-1 text-[12px] text-[#70757a]">
            Report an incident (“Road flooded near Gare d’Austerlitz”) or give a command (“BRAVO-4, go to Hôtel de Ville”).
          </p>
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim()) {
                send({ transcript: typed.trim() });
                setTyped("");
              }
            }}
          >
            <button type="button" onClick={reset} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[#5f6368] hover:bg-[#f1f3f4]" aria-label="Close">
              <X size={20} />
            </button>
            <input
              ref={inputRef}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Type what the responder said…"
              className="h-10 min-w-0 flex-1 rounded-full border border-[#dadce0] px-4 text-[14px] outline-none focus:border-[#1a73e8]"
            />
            <button
              type="submit"
              disabled={!typed.trim()}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#1a73e8] text-white disabled:opacity-40"
              aria-label="Send report"
            >
              <Send size={17} />
            </button>
          </form>
        </div>
      )}

      {phase === "processing" && (
        <div className="px-5 pb-4 pt-1">
          <div className="flex items-center gap-2 text-[13px] text-[#3c4043]">
            <LoaderCircle size={16} className="shrink-0 animate-spin text-[#1a73e8]" />
            <span className="font-medium">{stageNow?.label ?? "Sending"}</span>
            <span className="min-w-0 truncate text-[#70757a]">· {job?.stages[stageNow?.id ?? "upload"]?.detail ?? stageNow?.hint ?? ""}</span>
          </div>
          <div className="mt-2.5 flex gap-1">
            {PIPELINE_STAGES.map((s, i) => (
              <span
                key={s.id}
                title={s.label}
                className={`h-1.5 flex-1 rounded-full transition-colors ${i < stagesDone ? "bg-[#1a73e8]" : i === stagesDone ? "animate-pulse bg-[#aecbfa]" : "bg-[#e8eaed]"}`}
              />
            ))}
          </div>
        </div>
      )}

      {phase === "done" && resultTask && (
        <button
          onClick={() => {
            dispatch({ type: "selectTask", id: resultTask.id });
            reset();
          }}
          className="flex w-full items-center gap-3 px-5 pb-4 pt-1 text-left"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#0f9d58]">
            <Navigation size={20} color="#fff" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px] font-medium text-[#202124]">
              {state.personnel[resultTask.assignee_id]?.callsign} → {resultTask.destination.label}
            </span>
            <span className="block text-[12.5px] text-[#5f6368]">{taskSummary(resultTask)} · sent to the unit</span>
          </span>
          <Check size={22} className="shrink-0 text-[#1e8e3e]" />
        </button>
      )}

      {phase === "done" && resultEvent && (
        <button
          onClick={() => {
            dispatch({ type: "select", id: resultEvent.id });
            reset();
          }}
          className="flex w-full items-center gap-3 px-5 pb-4 pt-1 text-left"
        >
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg" style={{ background: CATEGORY_META[resultEvent.category].color }}>
            {(() => {
              const I = CATEGORY_META[resultEvent.category].icon;
              return <I size={20} color="#fff" />;
            })()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14.5px] font-medium text-[#202124]">{resultEvent.title}</span>
            <span className="flex items-center gap-2 text-[12.5px] text-[#5f6368]">
              <ConfidenceMeter value={resultEvent.confidence} />
              {resultEvent.status === "needs_review" ? "· sent for operator review" : "· published to all dashboards"}
            </span>
          </span>
          <Check size={22} className="shrink-0 text-[#1e8e3e]" />
        </button>
      )}

      {phase === "error" && (
        <div className="flex items-center gap-2 px-4 pb-4 pt-1">
          <CircleX size={18} className="shrink-0 text-[#d93025]" />
          <span className="min-w-0 flex-1 text-[13px] text-[#5f6368]">{shownError}</span>
          <button onClick={() => setPhase("typing")} className="h-8 shrink-0 rounded-full border border-[#dadce0] px-3 text-[12.5px] font-medium text-[#1a73e8] hover:bg-[#f0f6ff]">
            Type instead
          </button>
          <button onClick={start} className="h-8 shrink-0 rounded-full bg-[#1a73e8] px-3 text-[12.5px] font-medium text-white">
            Try again
          </button>
          <button onClick={reset} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#5f6368] hover:bg-[#f1f3f4]" aria-label="Close">
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
