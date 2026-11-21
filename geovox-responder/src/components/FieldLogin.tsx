"use client";

import { AlertTriangle, ArrowRight, Eye, EyeOff, LoaderCircle, Radio, ShieldAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { hubHealth, loginField, type HubHealth } from "@geovox/shared/hub-client";
import { hubUrl, useField } from "@/lib/field-store";

const LAST_LOGIN = "geovox.lastLogin";

export function FieldLogin() {
  const { signIn, state } = useField();
  const [login, setLogin] = useState(() => {
    try {
      return localStorage.getItem(LAST_LOGIN) ?? "";
    } catch {
      return "";
    }
  });
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(state.notice);
  const [health, setHealth] = useState<HubHealth | null | undefined>(undefined);
  const pinRef = useRef<HTMLInputElement>(null);
  const submitted = useRef("");

  useEffect(() => {
    let alive = true;
    const load = () => hubHealth(hubUrl()).then((h) => alive && setHealth(h));
    load();
    const id = setInterval(load, 15_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const submit = async () => {
    if (busy || pin.length !== 6 || !login.trim()) return;
    submitted.current = `${login}:${pin}`;
    setBusy(true);
    setError(null);
    try {
      const r = await loginField(hubUrl(), login.trim(), pin);
      try {
        localStorage.setItem(LAST_LOGIN, r.person.callsign);
      } catch {}
      navigator.vibrate?.(30);
      signIn({ token: r.token, person: r.person, app: "field" });
    } catch (err) {
      setError((err as Error).message);
      setPin("");
      navigator.vibrate?.([60, 60, 60]);
      pinRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  // Sign in as soon as the 6th digit is entered
  useEffect(() => {
    if (pin.length === 6 && login.trim() && submitted.current !== `${login}:${pin}`) void submit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin]);

  const insecure = typeof window !== "undefined" && !window.isSecureContext;

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[#0a2a66] text-white">
      <Backdrop />
      <div className="relative mx-auto flex w-full max-w-[440px] flex-1 flex-col px-6 pb-6 pt-[max(40px,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white/12 ring-1 ring-white/20">
            <Radio size={24} />
          </span>
          <div>
            <div className="text-[22px] font-semibold leading-6 tracking-tight">GeoVox Responder</div>
            <div className="text-[13.5px] text-white/65">Field sign-in</div>
          </div>
        </div>

        <form
          className="mt-auto pt-10"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label className="block">
            <span className="mb-2 block text-[13px] font-medium text-white/75">Callsign or personnel ID</span>
            <input
              required
              value={login}
              onChange={(e) => setLogin(e.target.value.toUpperCase())}
              placeholder="BRAVO-4"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
              enterKeyHint="next"
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), pinRef.current?.focus())}
              className="h-14 w-full rounded-2xl border-0 bg-white px-5 text-[19px] font-semibold uppercase tracking-wide text-[#111827] outline-none placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-[#9ca3af] focus:ring-4 focus:ring-[#f97316]/50"
            />
          </label>

          <div className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[13px] font-medium text-white/75">6-digit PIN</span>
              <button type="button" onClick={() => setShowPin((s) => !s)} className="-m-2 flex items-center gap-1 p-2 text-[12.5px] text-white/70" aria-label={showPin ? "Hide PIN" : "Show PIN"}>
                {showPin ? <EyeOff size={15} /> : <Eye size={15} />} {showPin ? "Hide" : "Show"}
              </button>
            </div>
            {/* One real input (keyboard, autofill, a11y) laid over six visual boxes */}
            <div className="relative" onClick={() => pinRef.current?.focus()}>
              <input
                ref={pinRef}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                enterKeyHint="go"
                aria-label="PIN"
                maxLength={6}
                className="absolute inset-0 z-10 h-full w-full cursor-text opacity-0"
              />
              <div className="grid grid-cols-6 gap-2" aria-hidden>
                {Array.from({ length: 6 }, (_, i) => {
                  const ch = pin[i];
                  const active = i === Math.min(pin.length, 5) && !busy;
                  return (
                    <div
                      key={i}
                      className={`grid h-[60px] place-items-center rounded-2xl text-[24px] font-semibold transition ${
                        ch ? "bg-white text-[#111827]" : "bg-white/10 text-white/40 ring-1 ring-white/20"
                      } ${active ? "ring-[3px] ring-[#f97316]" : ""}`}
                    >
                      {ch ? (showPin ? ch : "•") : ""}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {error && (
            <div role="alert" className="mt-4 flex items-start gap-2 rounded-2xl bg-[#fdecea] px-4 py-3 text-[14px] text-[#9b1c1c]">
              <AlertTriangle size={17} className="mt-0.5 shrink-0" /> {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || pin.length < 6 || !login.trim()}
            className="mt-6 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#f97316] text-[17px] font-semibold text-white shadow-[0_8px_24px_rgba(249,115,22,0.35)] transition active:scale-[0.99] disabled:bg-white/15 disabled:text-white/50 disabled:shadow-none"
          >
            {busy ? <LoaderCircle size={20} className="animate-spin" /> : null}
            {busy ? "Signing in…" : "Go on duty"}
            {!busy && <ArrowRight size={18} />}
          </button>

          <p className="mt-4 text-center text-[13px] leading-5 text-white/60">Your ID and PIN come from the operations room. Lost your PIN? Ask an operator to reset it.</p>

          {insecure && (
            <div className="mt-4 flex items-start gap-2 rounded-2xl bg-[#fff7ed] px-4 py-3 text-[13px] text-[#9a3412]">
              <ShieldAlert size={17} className="mt-0.5 shrink-0" />
              <span>
                This page isn’t on HTTPS, so the phone will block the <b>microphone</b> and <b>GPS</b>. Open the https:// address of this app.
              </span>
            </div>
          )}
        </form>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11.5px] text-white/55">
          <Status ok={health === undefined ? null : !!health} label={health === undefined ? "Checking hub…" : health ? "Hub online" : "Hub unreachable"} />
          <Status ok={health ? !!health.ai.speech : null} label={health?.ai.speech ? "Whisper ready" : "Whisper offline"} />
          <Status ok={health ? !!health.ai.semantic : null} label={health?.ai.semantic ? "Mistral ready" : "Mistral offline"} />
        </div>
      </div>
    </div>
  );
}

function Status({ ok, label }: { ok: boolean | null; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-1.5 w-1.5 rounded-full ${ok === null ? "bg-white/40" : ok ? "bg-[#4ade80]" : "bg-[#fbbf24]"}`} />
      {label}
    </span>
  );
}

function Backdrop() {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 400 860" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <radialGradient id="gvf-glow" cx="80%" cy="10%" r="70%">
          <stop offset="0" stopColor="#2563eb" stopOpacity="0.7" />
          <stop offset="1" stopColor="#2563eb" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="400" height="860" fill="url(#gvf-glow)" />
      <g fill="none" stroke="#fff" strokeOpacity="0.08">
        {Array.from({ length: 12 }, (_, i) => (
          <path key={i} d={`M-20 ${40 + i * 34} C 90 ${10 + i * 36}, 200 ${90 + i * 30}, 300 ${40 + i * 34} S 440 ${80 + i * 32}, 460 ${60 + i * 34}`} />
        ))}
      </g>
    </svg>
  );
}
