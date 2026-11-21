"use client";

import { AlertTriangle, ArrowRight, Eye, EyeOff, LoaderCircle, ShieldAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { loginField } from "@geovox/shared/hub-client";
import { hubUrl, useField } from "@/lib/field-store";
import { LogoMark } from "./Logo";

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
  const pinRef = useRef<HTMLInputElement>(null);
  const submitted = useRef("");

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
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[#070a12] text-white selection:bg-[#ff8a3d]/30">
      <Backdrop />
      <div className="relative mx-auto flex w-full max-w-[440px] flex-1 flex-col px-6 pb-6 pt-[max(36px,env(safe-area-inset-top))]">
        <header className="gv-rise flex items-center">
          <div className="flex items-center gap-3">
            <LogoMark size={40} tone="dark" accent="#ff8a3d" />
            <div>
              <div className="text-[21px] font-semibold leading-6 tracking-tight">
                Geo<span className="text-[#ffb27a]">Vox</span>
              </div>
              <div className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-white/45">Field responder</div>
            </div>
          </div>
        </header>

        <div className="flex flex-1 flex-col justify-end pt-10 md:justify-center md:py-8">
          <div className="gv-rise [animation-delay:80ms]">
            <h1 className="text-[40px] font-semibold leading-[1.03] tracking-[-0.035em]">
              Report.
              <br />
              <span className="bg-gradient-to-r from-[#ffc08f] via-[#ff8a3d] to-[#ff5d3d] bg-clip-text text-transparent">Get routed.</span>
            </h1>
          </div>

          <form
            className="gv-rise mt-8 [animation-delay:160ms]"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div className="px-1">
              <label className="block">
                <span className="mb-2 block text-[12px] font-medium uppercase tracking-[0.12em] text-white/45">Callsign or ID</span>
                <input
                  required
                  value={login}
                  onChange={(e) => setLogin(e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, "").slice(0, 20))}
                  maxLength={20}
                  placeholder="BRAVO-4"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="username"
                  enterKeyHint="next"
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), pinRef.current?.focus())}
                  className="h-14 w-full border-0 border-b-2 border-white/20 bg-transparent px-1 font-mono text-[21px] font-medium uppercase tracking-wide text-white outline-none transition placeholder:font-sans placeholder:text-[19px] placeholder:normal-case placeholder:tracking-normal placeholder:text-white/25 focus:border-[#ff8a3d] focus:shadow-[0_10px_14px_-12px_rgba(255,138,61,0.9)]"
                />
              </label>

              <div className="mt-5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[12px] font-medium uppercase tracking-[0.12em] text-white/45">6-digit PIN</span>
                  <button type="button" onClick={() => setShowPin((s) => !s)} className="-m-2 flex items-center gap-1 p-2 text-[12.5px] text-white/50" aria-label={showPin ? "Hide PIN" : "Show PIN"}>
                    {showPin ? <EyeOff size={15} /> : <Eye size={15} />} {showPin ? "Hide" : "Show"}
                  </button>
                </div>
                {/* One real input (keyboard, autofill, a11y) laid over six visual slots */}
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
                  <div className="grid grid-cols-6 gap-3 px-1" aria-hidden>
                    {Array.from({ length: 6 }, (_, i) => {
                      const ch = pin[i];
                      const active = i === Math.min(pin.length, 5) && !busy;
                      return (
                        <div
                          key={i}
                          className={`grid h-[56px] place-items-center border-b-2 font-mono text-[28px] font-medium transition-all ${
                            active
                              ? "border-[#ff8a3d] text-white shadow-[0_10px_14px_-12px_rgba(255,138,61,0.9)]"
                              : ch
                                ? "border-white/70 text-white"
                                : "border-white/20 text-white/30"
                          }`}
                        >
                          {ch ? (showPin ? ch : "•") : active ? <span className="h-5 w-px animate-pulse bg-[#ff8a3d]" /> : ""}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {error && (
                <div role="alert" className="mt-4 flex items-start gap-2 rounded-2xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-[14px] text-red-200">
                  <AlertTriangle size={17} className="mt-0.5 shrink-0" /> {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy || pin.length < 6 || !login.trim()}
                className="mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-[#ff9d57] to-[#f4661f] text-[17px] font-semibold text-white shadow-[0_12px_30px_-8px_rgba(255,120,40,0.7),inset_0_1px_0_rgba(255,255,255,0.35)] transition active:scale-[0.99] disabled:bg-none disabled:bg-white/[0.06] disabled:text-white/35 disabled:shadow-none"
              >
                {busy ? <LoaderCircle size={20} className="animate-spin" /> : null}
                {busy ? "Signing in…" : "Go on duty"}
                {!busy && <ArrowRight size={18} />}
              </button>
            </div>

            {insecure && (
              <div className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-300/25 bg-amber-400/10 px-4 py-3 text-[13px] text-amber-100">
                <ShieldAlert size={17} className="mt-0.5 shrink-0 text-amber-300" />
                <span>
                  This page isn’t on HTTPS, so the browser will block the <b>microphone</b> and <b>GPS</b>. Open the https:// address of this app.
                </span>
              </div>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}

/** Dark field with warm glow, topographic contours and a pulsing position fix. */
function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -right-[30%] -top-[15%] h-[55%] w-[110%] rounded-full bg-[#ff6a2b]/[0.16] blur-[110px]" />
      <div className="absolute -bottom-[20%] -left-[30%] h-[50%] w-[100%] rounded-full bg-[#3b5bff]/[0.14] blur-[120px]" />
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 400 860" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="gvf-fade" cx="50%" cy="22%" r="70%">
            <stop offset="0" stopColor="#fff" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <mask id="gvf-mask">
            <rect width="400" height="860" fill="url(#gvf-fade)" />
          </mask>
        </defs>
        <g mask="url(#gvf-mask)" fill="none" stroke="#ffc08f" strokeOpacity="0.14">
          {Array.from({ length: 14 }, (_, i) => (
            <path key={i} d={`M-20 ${30 + i * 32} C 90 ${i * 32} 200 ${86 + i * 28} 300 ${34 + i * 32} S 440 ${76 + i * 30} 460 ${56 + i * 32}`} />
          ))}
        </g>
        <g transform="translate(318 150)">
          <circle className="gv-ping" r="30" fill="none" stroke="#ff8a3d" strokeOpacity="0.6" />
          <circle className="gv-ping [animation-delay:1.2s]" r="30" fill="none" stroke="#ff8a3d" strokeOpacity="0.4" />
          <circle r="3.5" fill="#ffc08f" />
        </g>
      </svg>
    </div>
  );
}
