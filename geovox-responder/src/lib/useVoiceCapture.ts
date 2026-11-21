"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createSpeechRecognition, pickMimeType, type SpeechRec } from "@geovox/shared/speech";

const SILENCE_MS = 1800;
const NO_SPEECH_MS = 9000;
const MAX_MS = 60_000;
const VOICE_RMS = 0.025;

export type CapturePhase = "idle" | "listening";

/**
 * Tap-to-talk capture: mic + live captions (Web Speech API) + voice-activity detection.
 * Stops by itself after a pause and hands back the transcript (or the audio, for server STT).
 */
export function useVoiceCapture(opts: {
  language: string;
  onDone: (r: { transcript: string; audio: Blob; durationS: number; spoke: boolean }) => void;
  onError: (message: string) => void;
}) {
  const [phase, setPhase] = useState<CapturePhase>("idle");
  const [finalText, setFinalText] = useState("");
  const [interim, setInterim] = useState("");
  const [level, setLevel] = useState(0);

  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const sr = useRef<SpeechRec | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const raf = useRef(0);
  const finalRef = useRef("");
  const interimRef = useRef("");
  const started = useRef(0);
  const lastVoice = useRef(0);
  const spoke = useRef(false);
  const finishing = useRef(false);
  const cancelled = useRef(false);
  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });

  const teardown = useCallback(() => {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    ctx.current?.close().catch(() => {});
    ctx.current = null;
    const r = sr.current;
    sr.current = null;
    if (r) {
      r.onend = null;
      try {
        r.stop();
      } catch {}
    }
  }, []);

  useEffect(() => teardown, [teardown]);

  const stop = useCallback(() => {
    if (finishing.current) return;
    finishing.current = true;
    try {
      sr.current?.stop();
    } catch {}
    setTimeout(() => (rec.current?.state === "recording" ? rec.current.stop() : teardown()), 350);
  }, [teardown]);

  const cancel = useCallback(() => {
    cancelled.current = true;
    if (rec.current?.state === "recording") rec.current.stop();
    teardown();
    setPhase("idle");
  }, [teardown]);

  const start = useCallback(async () => {
    finishing.current = false;
    cancelled.current = false;
    spoke.current = false;
    finalRef.current = "";
    interimRef.current = "";
    setFinalText("");
    setInterim("");
    setPhase("listening");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      stream.current = s;
      const mime = pickMimeType();
      const r = new MediaRecorder(s, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => {
        const durationS = (Date.now() - started.current) / 1000;
        teardown();
        setPhase("idle");
        if (cancelled.current) return;
        optsRef.current.onDone({
          transcript: `${finalRef.current} ${interimRef.current}`.replace(/\s+/g, " ").trim(),
          audio: new Blob(chunks.current, { type: r.mimeType || "audio/webm" }),
          durationS,
          spoke: spoke.current,
        });
      };
      rec.current = r;
      r.start(250);
      started.current = lastVoice.current = Date.now();

      const ac = new AudioContext();
      ctx.current = ac;
      if (ac.state === "suspended") ac.resume().catch(() => {}); // iOS starts contexts suspended outside a tap
      const an = ac.createAnalyser();
      an.fftSize = 512;
      ac.createMediaStreamSource(s).connect(an);
      const buf = new Uint8Array(an.fftSize);
      let frame = 0;
      const tick = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / buf.length);
        const now = Date.now();
        if (rms > VOICE_RMS) {
          lastVoice.current = now;
          spoke.current = true;
        }
        if (frame++ % 3 === 0) setLevel(Math.min(1, rms * 7));
        const el = now - started.current;
        if (!finishing.current) {
          if (spoke.current && now - lastVoice.current > SILENCE_MS && (finalRef.current || interimRef.current || el > 2500)) stop();
          else if ((!spoke.current && el > NO_SPEECH_MS) || el > MAX_MS) stop();
        }
        raf.current = requestAnimationFrame(tick);
      };
      tick();

      const recog = createSpeechRecognition(optsRef.current.language);
      if (recog) {
        recog.onresult = (e) => {
          let inter = "";
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const x = e.results[i];
            if (x.isFinal) finalRef.current += x[0].transcript + " ";
            else inter += x[0].transcript;
          }
          interimRef.current = inter;
          lastVoice.current = Date.now();
          spoke.current = true;
          setFinalText(finalRef.current.trim());
          setInterim(inter);
        };
        recog.onerror = () => {};
        recog.onend = () => {
          if (sr.current === recog && spoke.current) stop();
        };
        try {
          recog.start();
          sr.current = recog;
        } catch {}
      }
    } catch (err) {
      teardown();
      setPhase("idle");
      optsRef.current.onError(
        err instanceof DOMException && err.name === "NotAllowedError"
          ? "Microphone access is blocked — allow it in the browser settings."
          : `Microphone unavailable: ${(err as Error).message}`,
      );
    }
  }, [stop, teardown]);

  return { phase, finalText, interim, level, start, stop, cancel };
}
