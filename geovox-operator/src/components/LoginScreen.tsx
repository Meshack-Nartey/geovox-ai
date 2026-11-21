"use client";

import { AlertTriangle, ArrowRight, Eye, EyeOff, LoaderCircle, Lock, User } from "lucide-react";
import { useState } from "react";
import { loginOperator } from "@/lib/hub-client";
import { hubUrl } from "@/lib/hub-url";
import { useGeoVox } from "@/lib/store";
import { LogoMark } from "./Logo";

const ACCENT = "#4c8dff";

/** Operator console sign-in (field responders use the separate GeoVox Responder app). */
export function LoginScreen() {
  const { signIn } = useGeoVox();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await loginOperator(hubUrl(), username.trim(), password);
      signIn({ token: r.token, person: r.person, app: "operator" });
    } catch (err) {
      setError((err as Error).message);
      setPassword("");
    } finally {
      setBusy(false);
    }
  };

  const input =
    "h-12 w-full border-0 border-b-2 border-white/15 bg-transparent pl-8 pr-3 text-[16px] text-white outline-none transition placeholder:text-white/25 focus:border-[#4c8dff] focus:shadow-[0_10px_14px_-12px_rgba(76,141,255,0.9)]";

  return (
    <div className="relative min-h-dvh overflow-y-auto bg-[#060912] text-white selection:bg-[#4c8dff]/30">
      <Backdrop />

      <div className="relative mx-auto flex min-h-dvh w-full max-w-[1180px] flex-col px-6 py-7 sm:px-10 lg:py-10">
        {/* top bar */}
        <header className="gv-rise flex items-center justify-between">
          <div className="flex items-center gap-3">
            <LogoMark size={34} tone="dark" accent={ACCENT} />
            <span className="text-[19px] font-semibold tracking-tight">
              Geo<span className="text-[#7fb0ff]">Vox</span>
            </span>
          </div>
        </header>

        <div className="grid flex-1 items-center gap-9 py-8 lg:grid-cols-[1.12fr_0.88fr] lg:gap-16 lg:py-0">
          {/* hero */}
          <section className="gv-rise [animation-delay:80ms]">
            <h1 className="text-[42px] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[58px] lg:text-[68px]">
              Voice in.
              <br />
              <span className="bg-gradient-to-r from-[#8dbaff] via-[#4c8dff] to-[#7a6dff] bg-clip-text text-transparent">Map out.</span>
            </h1>
          </section>

          {/* sign-in card */}
          <main className="gv-rise [animation-delay:160ms]">
            <div className="relative mx-auto w-full max-w-[420px]">
              <div className="relative p-2 sm:p-4">
                <h2 className="text-[25px] font-semibold tracking-[-0.02em]">Sign in</h2>

                <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
                  <Field label="Username" icon={User}>
                    <input
                      required
                      autoFocus={typeof window !== "undefined" && window.innerWidth >= 1024}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="admin"
                      className={input}
                    />
                  </Field>
                  <Field label="Password" icon={Lock}>
                    <input
                      required
                      type={show ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyUp={(e) => setCaps(e.getModifierState?.("CapsLock") ?? false)}
                      autoComplete="current-password"
                      placeholder="••••••••"
                      className={`${input} pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShow((s) => !s)}
                      className="absolute right-0 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-white/40 transition hover:bg-white/5 hover:text-white/80"
                      aria-label={show ? "Hide password" : "Show password"}
                    >
                      {show ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </Field>
                  {caps && (
                    <p className="flex items-center gap-1.5 text-[12.5px] text-amber-300">
                      <AlertTriangle size={14} /> Caps Lock is on
                    </p>
                  )}

                  {error && (
                    <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-3.5 py-3 text-[13.5px] text-red-200">
                      <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={busy || !username.trim() || !password}
                    className="group relative mt-2 flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-b from-[#5f9bff] to-[#3a6fe8] text-[15.5px] font-semibold text-white shadow-[0_10px_28px_-6px_rgba(76,141,255,0.65),inset_0_1px_0_rgba(255,255,255,0.3)] transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
                  >
                    {busy ? <LoaderCircle size={18} className="animate-spin" /> : null}
                    {busy ? "Signing in…" : "Enter console"}
                    {!busy && <ArrowRight size={17} className="transition-transform group-hover:translate-x-0.5" />}
                  </button>
                </form>
              </div>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}

function Field({ label, icon: Icon, children }: { label: string; icon: typeof User; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12.5px] font-medium tracking-wide text-white/55">{label}</span>
      <span className="relative block">
        <Icon size={16} className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 text-white/30" />
        {children}
      </span>
    </label>
  );
}

/** Dark gradient field, fine grid, topographic contours and a pulsing "signal" node (pure SVG/CSS). */
function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -left-[20%] -top-[30%] h-[80%] w-[70%] rounded-full bg-[#2f5dff]/20 blur-[120px]" />
      <div className="absolute -bottom-[30%] -right-[15%] h-[70%] w-[60%] rounded-full bg-[#7a3dff]/15 blur-[130px]" />
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">
        <defs>
          <pattern id="gv-grid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path d="M48 0H0V48" fill="none" stroke="#fff" strokeOpacity="0.045" />
          </pattern>
          <radialGradient id="gv-fade" cx="50%" cy="45%" r="65%">
            <stop offset="0.2" stopColor="#fff" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
          <mask id="gv-mask">
            <rect width="1200" height="800" fill="url(#gv-fade)" />
          </mask>
        </defs>
        <g mask="url(#gv-mask)">
          <rect width="1200" height="800" fill="url(#gv-grid)" />
          {Array.from({ length: 16 }, (_, i) => (
            <path
              key={i}
              d={`M-60 ${150 + i * 40} C 200 ${90 + i * 44}, 420 ${260 + i * 36}, 700 ${170 + i * 40} S 1120 ${250 + i * 38}, 1280 ${190 + i * 40}`}
              fill="none"
              stroke="#8dbaff"
              strokeOpacity="0.1"
            />
          ))}
        </g>
        {/* signal node */}
        <g transform="translate(610 150)">
          <circle className="gv-ping" r="46" fill="none" stroke="#4c8dff" strokeOpacity="0.55" />
          <circle className="gv-ping [animation-delay:1.1s]" r="46" fill="none" stroke="#4c8dff" strokeOpacity="0.4" />
          <circle r="3.5" fill="#8dbaff" />
          <circle r="34" fill="none" stroke="#8dbaff" strokeOpacity="0.2" strokeDasharray="2 6" />
        </g>
      </svg>
    </div>
  );
}
