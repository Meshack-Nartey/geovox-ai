"use client";

import { AlertTriangle, ArrowRight, AudioLines, Eye, EyeOff, LoaderCircle, Lock, MapPinned, Radio, ShieldCheck, Smartphone, User } from "lucide-react";
import { useEffect, useState } from "react";
import { hubHealth, loginOperator, type HubHealth } from "@/lib/hub-client";
import { hubUrl } from "@/lib/hub-url";
import { useGeoVox } from "@/lib/store";
import { LogoMark } from "./Logo";
import { fieldAppUrl } from "./panel/PersonnelAdmin";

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

  return (
    <div className="flex min-h-dvh flex-col bg-[#f4f6fa] lg:flex-row">
      {/* Brand + live system status */}
      <aside className="relative overflow-hidden bg-[#0b2a66] text-white lg:flex lg:w-[52%] lg:flex-col lg:justify-between lg:p-12">
        <Contours />
        <div className="relative flex items-center gap-3 px-6 py-5 lg:p-0">
          <LogoMark size={40} />
          <div>
            <div className="text-[18px] font-semibold tracking-tight">GeoVox</div>
            <div className="text-[12.5px] text-white/65">Operations console</div>
          </div>
        </div>

        <div className="relative hidden max-w-[520px] lg:block">
          <h1 className="text-[40px] font-semibold leading-[1.1] tracking-tight">
            From field radio
            <br />
            to the shared map.
          </h1>
          <p className="mt-4 text-[16px] leading-7 text-white/75">
            Voice reports become verified, geolocated incidents. Spoken commands become routed tasks for the units on the ground.
          </p>
          <ul className="mt-8 space-y-4 text-[14.5px] text-white/85">
            <Feature icon={AudioLines} title="Speech & language on sovereign AI" text="Whisper transcription and Mistral understanding, self-hosted." />
            <Feature icon={MapPinned} title="OpenStreetMap geocoding & routing" text="Places, streets and routes resolved from live OSM data." />
            <Feature icon={Radio} title="Live unit tracking" text="Every responder’s position, task and messages in one view." />
          </ul>
        </div>

        <div className="relative hidden lg:block">
          <SystemStatus health={health} dark />
        </div>
      </aside>

      {/* Sign-in */}
      <main className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[400px]">
          <h2 className="text-[26px] font-semibold tracking-tight text-[#111827]">Sign in</h2>
          <p className="mt-1 text-[14.5px] text-[#5f6368]">Operator access to the GeoVox hub.</p>

          <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
            <Field label="Username" icon={User}>
              <input
                required
                autoFocus
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                className="h-12 w-full rounded-xl border border-[#d5dae3] bg-white pl-11 pr-3 text-[15.5px] text-[#111827] outline-none transition focus:border-[#1a56db] focus:ring-4 focus:ring-[#1a56db]/15"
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
                className="h-12 w-full rounded-xl border border-[#d5dae3] bg-white pl-11 pr-12 text-[15.5px] text-[#111827] outline-none transition focus:border-[#1a56db] focus:ring-4 focus:ring-[#1a56db]/15"
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg text-[#6b7280] hover:bg-[#f1f3f4]"
                aria-label={show ? "Hide password" : "Show password"}
              >
                {show ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </Field>
            {caps && (
              <p className="flex items-center gap-1.5 text-[12.5px] text-[#b45309]">
                <AlertTriangle size={14} /> Caps Lock is on
              </p>
            )}

            {error && (
              <div role="alert" className="flex items-start gap-2 rounded-xl border border-[#f5c2c0] bg-[#fdecea] px-3.5 py-3 text-[13.5px] text-[#a50e0e]">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !username.trim() || !password}
              className="group flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1a56db] text-[15.5px] font-semibold text-white shadow-[0_6px_16px_rgba(26,86,219,0.3)] transition hover:bg-[#1648c0] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
            >
              {busy ? <LoaderCircle size={18} className="animate-spin" /> : <ShieldCheck size={18} />}
              Sign in to console
              {!busy && <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />}
            </button>
          </form>

          <div className="mt-8 flex items-start gap-3 rounded-xl border border-[#e3e7ee] bg-white p-4">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#fff4e5] text-[#c2410c]">
              <Smartphone size={18} />
            </span>
            <div className="text-[13px] leading-5 text-[#4b5563]">
              <b className="text-[#111827]">Field responder?</b> Use the GeoVox Responder app
              {fieldAppUrl() && (
                <>
                  {" "}
                  at{" "}
                  <a href={fieldAppUrl()} className="font-medium text-[#1a56db] hover:underline">
                    {fieldAppUrl().replace(/^https?:\/\//, "")}
                  </a>
                </>
              )}{" "}
              with the ID and PIN issued by your operator.
            </div>
          </div>

          <div className="mt-6 lg:hidden">
            <SystemStatus health={health} />
          </div>
        </div>
      </main>
    </div>
  );
}

function Field({ label, icon: Icon, children }: { label: string; icon: typeof User; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-[#374151]">{label}</span>
      <span className="relative block">
        <Icon size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#9ca3af]" />
        {children}
      </span>
    </label>
  );
}

function Feature({ icon: Icon, title, text }: { icon: typeof User; title: string; text: string }) {
  return (
    <li className="flex gap-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/10">
        <Icon size={18} />
      </span>
      <span>
        <span className="block font-medium text-white">{title}</span>
        <span className="block text-[13.5px] text-white/65">{text}</span>
      </span>
    </li>
  );
}

/** Live status of the hub and the GeoVox AI engines (from /hub/api/health). */
function SystemStatus({ health, dark }: { health: HubHealth | null | undefined; dark?: boolean }) {
  const rows: [string, string, boolean | null][] = [
    ["Hub", health === undefined ? "checking…" : health ? `online · ${health.online} unit${health.online === 1 ? "" : "s"} connected` : "unreachable", health === undefined ? null : !!health],
    ["Speech", health === undefined ? "…" : (health?.ai.speech ?? `offline — ${health?.fallback.speech ?? "browser captions"}`), health === undefined ? null : !!health?.ai.speech],
    ["Language", health === undefined ? "…" : health?.ai.semantic ? `${health.ai.semantic}` : `offline — ${health?.fallback.language ?? "rules"}`, health === undefined ? null : !!health?.ai.semantic],
  ];
  return (
    <div className={`rounded-xl p-4 ${dark ? "bg-white/[0.06] ring-1 ring-white/10" : "border border-[#e3e7ee] bg-white"}`}>
      <div className={`mb-2 text-[11.5px] font-semibold uppercase tracking-wider ${dark ? "text-white/55" : "text-[#6b7280]"}`}>System status</div>
      <ul className="space-y-1.5">
        {rows.map(([k, v, ok]) => (
          <li key={k} className="flex items-center gap-2.5 text-[13px]">
            <span className={`h-2 w-2 shrink-0 rounded-full ${ok === null ? "bg-[#9ca3af]" : ok ? "bg-[#22c55e]" : "bg-[#f59e0b]"}`} />
            <span className={`w-[72px] shrink-0 ${dark ? "text-white/60" : "text-[#6b7280]"}`}>{k}</span>
            <span className={`truncate ${dark ? "text-white/90" : "text-[#111827]"}`}>{v}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Decorative topographic contours (pure SVG, no assets). */
function Contours() {
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.16]" viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <radialGradient id="gv-glow" cx="75%" cy="30%" r="60%">
          <stop offset="0" stopColor="#3b82f6" stopOpacity="0.9" />
          <stop offset="1" stopColor="#3b82f6" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="600" height="800" fill="url(#gv-glow)" />
      {Array.from({ length: 14 }, (_, i) => (
        <path
          key={i}
          d={`M-40 ${120 + i * 48} C 120 ${70 + i * 52}, 260 ${200 + i * 44}, 420 ${130 + i * 50} S 680 ${210 + i * 46}, 700 ${170 + i * 48}`}
          fill="none"
          stroke="#fff"
          strokeWidth="1"
        />
      ))}
      <circle cx="430" cy="250" r="6" fill="#fff" />
      <circle cx="430" cy="250" r="22" fill="none" stroke="#fff" strokeDasharray="3 4" />
    </svg>
  );
}
