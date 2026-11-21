"use client";

import { AlertTriangle, ArrowRight, AudioLines, Eye, EyeOff, LoaderCircle, Lock, MapPinned, Radio, Smartphone, User } from "lucide-react";
import { useEffect, useState } from "react";
import { hubHealth, loginOperator, type HubHealth } from "@/lib/hub-client";
import { hubUrl } from "@/lib/hub-url";
import { useGeoVox } from "@/lib/store";
import { LogoMark } from "./Logo";
import { fieldAppUrl } from "./panel/PersonnelAdmin";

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
  const [health, setHealth] = useState<HubHealth | null | undefined>(undefined);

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
    "h-12 w-full rounded-xl border border-white/10 bg-white/[0.04] pl-11 pr-3 text-[15px] text-white outline-none transition placeholder:text-white/25 focus:border-[#4c8dff]/70 focus:bg-white/[0.07] focus:ring-4 focus:ring-[#4c8dff]/15";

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
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 font-mono text-[11px] uppercase tracking-[0.14em] text-white/55">Operations console</span>
        </header>

        <div className="grid flex-1 items-center gap-9 py-8 lg:grid-cols-[1.12fr_0.88fr] lg:gap-16 lg:py-0">
          {/* hero */}
          <section className="gv-rise [animation-delay:80ms]">
            <p className="mb-5 flex items-center gap-2 font-mono text-[12px] uppercase tracking-[0.18em] text-[#7fb0ff]">
              <span className="h-px w-8 bg-[#7fb0ff]/60" /> Voice-to-geospatial intelligence
            </p>
            <h1 className="text-[42px] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[58px] lg:text-[68px]">
              Voice in.
              <br />
              <span className="bg-gradient-to-r from-[#8dbaff] via-[#4c8dff] to-[#7a6dff] bg-clip-text text-transparent">Map out.</span>
            </h1>
            <p className="mt-6 max-w-[480px] text-[16.5px] leading-[1.65] text-white/60">
              Spoken field reports become verified, geolocated incidents. Spoken commands become routed tasks for the units on the ground.
            </p>

            <ul className="mt-9 hidden max-w-[540px] gap-3 sm:grid sm:grid-cols-3">
              <Feature icon={AudioLines} title="Speak" text="Whisper speech recognition" />
              <Feature icon={MapPinned} title="Locate" text="OpenStreetMap geocoding & routes" />
              <Feature icon={Radio} title="Track" text="Live units, tasks and missions" />
            </ul>

            <div className="mt-10 hidden lg:block">
              <SystemStatus health={health} />
            </div>
          </section>

          {/* sign-in card */}
          <main className="gv-rise [animation-delay:160ms]">
            <div className="relative mx-auto w-full max-w-[420px]">
              <div aria-hidden className="absolute -inset-px rounded-[28px] bg-gradient-to-b from-white/20 via-white/5 to-transparent" />
              <div className="relative rounded-[28px] bg-[#0b1020]/80 p-7 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] backdrop-blur-xl sm:p-9">
                <h2 className="text-[25px] font-semibold tracking-[-0.02em]">Sign in</h2>
                <p className="mt-1 text-[14.5px] text-white/50">Operator access to the GeoVox hub.</p>

                <form onSubmit={submit} className="mt-7 space-y-4" noValidate>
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
                      className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-white/40 transition hover:bg-white/5 hover:text-white/80"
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

                <div className="mt-7 flex items-start gap-3 border-t border-white/10 pt-6">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-400/10 text-amber-300">
                    <Smartphone size={17} />
                  </span>
                  <p className="text-[13px] leading-5 text-white/50">
                    <b className="font-medium text-white/85">Field responder?</b> Use the GeoVox Responder app
                    {fieldAppUrl() && (
                      <>
                        {" "}
                        at{" "}
                        <a href={fieldAppUrl()} className="font-mono text-[12.5px] text-[#8dbaff] hover:underline">
                          {fieldAppUrl().replace(/^https?:\/\//, "")}
                        </a>
                      </>
                    )}{" "}
                    with the ID and PIN from your operator.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-8 lg:hidden">
              <SystemStatus health={health} />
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
        <Icon size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-white/30" />
        {children}
      </span>
    </label>
  );
}

function Feature({ icon: Icon, title, text }: { icon: typeof User; title: string; text: string }) {
  return (
    <li className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 transition hover:border-white/15 hover:bg-white/[0.05]">
      <span className="mb-3 grid h-8 w-8 place-items-center rounded-lg bg-[#4c8dff]/12 text-[#8dbaff]">
        <Icon size={16} />
      </span>
      <span className="block text-[14px] font-semibold text-white">{title}</span>
      <span className="mt-0.5 block text-[12.5px] leading-[1.45] text-white/45">{text}</span>
    </li>
  );
}

/** Live status of the hub and the GeoVox AI engines (from /hub/api/health). */
function SystemStatus({ health }: { health: HubHealth | null | undefined }) {
  const rows: [string, string, boolean | null][] = [
    ["HUB", health === undefined ? "checking…" : health ? `online · ${health.online} unit${health.online === 1 ? "" : "s"}` : "unreachable", health === undefined ? null : !!health],
    ["SPEECH", health === undefined ? "…" : (health?.ai.speech ?? `offline · ${health?.fallback.speech ?? "browser captions"}`), health === undefined ? null : !!health?.ai.speech],
    ["LANGUAGE", health === undefined ? "…" : (health?.ai.semantic ?? `offline · ${health?.fallback.language ?? "rules"}`), health === undefined ? null : !!health?.ai.semantic],
  ];
  return (
    <ul className="inline-flex max-w-full flex-col gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-5 py-4 font-mono text-[12px]" aria-label="System status">
      {rows.map(([k, v, ok]) => (
        <li key={k} className="flex items-center gap-3">
          <span className="relative grid h-2 w-2 place-items-center">
            {ok && <span className="absolute h-2 w-2 animate-ping rounded-full bg-emerald-400/60" />}
            <span className={`h-2 w-2 rounded-full ${ok === null ? "bg-white/30" : ok ? "bg-emerald-400" : "bg-amber-400"}`} />
          </span>
          <span className="w-[68px] shrink-0 tracking-[0.12em] text-white/40">{k}</span>
          <span className="truncate text-white/80">{v}</span>
        </li>
      ))}
    </ul>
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
