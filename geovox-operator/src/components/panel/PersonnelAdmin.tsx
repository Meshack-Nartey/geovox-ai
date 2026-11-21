"use client";

import { Check, Copy, KeyRound, LoaderCircle, ShieldOff, ShieldCheck, UserPlus, X } from "lucide-react";
import { useState } from "react";
import { createFieldPerson, resetPin, setActive } from "@/lib/hub-client";
import { hubUrl } from "@/lib/hub-url";
import type { Person } from "@/lib/hub-protocol";
import { useGeoVox } from "@/lib/store";

/** Where responders open the Field app (separate deployment). */
export function fieldAppUrl() {
  if (process.env.NEXT_PUBLIC_FIELD_URL) return process.env.NEXT_PUBLIC_FIELD_URL;
  if (typeof window === "undefined") return "";
  return `${location.protocol}//${location.hostname}:3001`;
}

/** One-time credential card: shown once after registering a responder or resetting a PIN. */
export function CredentialCard({ person, pin, onClose }: { person: Person; pin: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = `GeoVox Field app: ${fieldAppUrl()}\nCallsign: ${person.callsign}\nPersonnel ID: ${person.id}\nPIN: ${pin}`;
  return (
    <div className="mx-4 my-3 rounded-xl border border-[#c6dafc] bg-[#e8f0fe] p-4">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2 text-[13px] font-medium text-[#174ea6]">
          <KeyRound size={15} /> Sign-in for {person.callsign}
        </div>
        <button onClick={onClose} className="grid h-7 w-7 place-items-center rounded-full text-[#5f6368] hover:bg-white/60" aria-label="Close">
          <X size={15} />
        </button>
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13.5px]">
        <dt className="text-[#5f6368]">Field app</dt>
        <dd className="truncate font-medium text-[#202124]">{fieldAppUrl()}</dd>
        <dt className="text-[#5f6368]">ID / callsign</dt>
        <dd className="font-mono text-[#202124]">
          {person.id} · {person.callsign}
        </dd>
        <dt className="text-[#5f6368]">PIN</dt>
        <dd className="font-mono text-[22px] font-semibold tracking-[0.25em] text-[#202124]">{pin}</dd>
      </dl>
      <p className="mt-2 text-[12px] text-[#5f6368]">Shown once — the hub stores only a hash. Hand it over in person or over a secure channel.</p>
      <button
        onClick={() => {
          navigator.clipboard?.writeText(text).catch(() => {});
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        className="mt-3 flex h-8 items-center gap-1.5 rounded-full bg-white px-3 text-[12.5px] font-medium text-[#1a73e8] hover:bg-[#f8f9fa]"
      >
        {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy sign-in details"}
      </button>
    </div>
  );
}

export function AddResponder() {
  const { state } = useGeoVox();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [callsign, setCallsign] = useState("");
  const [unit, setUnit] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<{ person: Person; pin: string } | null>(null);
  const token = state.creds?.token;

  if (issued) return <CredentialCard person={issued.person} pin={issued.pin} onClose={() => setIssued(null)} />;

  if (!open)
    return (
      <div className="px-4 pb-1">
        <button
          onClick={() => setOpen(true)}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-full border border-[#dadce0] text-[13.5px] font-medium text-[#1a73e8] hover:bg-[#f0f6ff]"
        >
          <UserPlus size={16} /> Add field responder
        </button>
      </div>
    );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const r = await createFieldPerson(hubUrl(), token, { name: name.trim(), callsign: callsign.trim().toUpperCase(), unit: unit.trim() || undefined });
      setIssued(r);
      setOpen(false);
      setName("");
      setCallsign("");
      setUnit("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mx-4 my-2 rounded-xl border border-[#e8eaed] p-3">
      <div className="mb-2 text-[13px] font-medium text-[#202124]">New field responder</div>
      <input
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Full name"
        className="mb-2 h-10 w-full rounded-lg border border-[#dadce0] px-3 text-[14px] outline-none focus:border-[#1a73e8]"
      />
      <div className="mb-2 grid grid-cols-2 gap-2">
        <input
          required
          value={callsign}
          onChange={(e) => setCallsign(e.target.value.toUpperCase())}
          placeholder="Callsign (BRAVO-4)"
          className="h-10 rounded-lg border border-[#dadce0] px-3 text-[14px] uppercase outline-none focus:border-[#1a73e8]"
        />
        <input
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          placeholder="Unit (optional)"
          className="h-10 rounded-lg border border-[#dadce0] px-3 text-[14px] outline-none focus:border-[#1a73e8]"
        />
      </div>
      {error && <div className="mb-2 rounded-lg bg-[#fce8e6] px-3 py-1.5 text-[12.5px] text-[#a50e0e]">{error}</div>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#1a73e8] text-[13px] font-medium text-white disabled:opacity-50">
          {busy && <LoaderCircle size={14} className="animate-spin" />} Register &amp; issue PIN
        </button>
        <button type="button" onClick={() => setOpen(false)} className="h-9 rounded-full border border-[#dadce0] px-4 text-[13px] text-[#5f6368]">
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Reset PIN / revoke / restore — operators only, field responders only. */
export function PersonAdminActions({ p }: { p: Person }) {
  const { state } = useGeoVox();
  const token = state.creds?.token;
  const [pin, setPin] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (p.role !== "field" || !token) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-4">
      {pin && <CredentialCard person={p} pin={pin} onClose={() => setPin(null)} />}
      <div className="flex flex-wrap gap-2 px-6">
        <button
          disabled={busy}
          onClick={() => run(async () => setPin((await resetPin(hubUrl(), token, p.id)).pin))}
          className="flex h-8 items-center gap-1.5 rounded-full border border-[#dadce0] px-3 text-[12.5px] font-medium text-[#3c4043] hover:bg-[#f8f9fa]"
        >
          <KeyRound size={14} /> Reset PIN
        </button>
        {p.active ? (
          <button
            disabled={busy}
            onClick={() => run(async () => void (await setActive(hubUrl(), token, p.id, false)))}
            className="flex h-8 items-center gap-1.5 rounded-full border border-[#f5c6c2] px-3 text-[12.5px] font-medium text-[#c5221f] hover:bg-[#fce8e6]"
          >
            <ShieldOff size={14} /> Revoke access
          </button>
        ) : (
          <button
            disabled={busy}
            onClick={() => run(async () => void (await setActive(hubUrl(), token, p.id, true)))}
            className="flex h-8 items-center gap-1.5 rounded-full border border-[#dadce0] px-3 text-[12.5px] font-medium text-[#137333] hover:bg-[#e6f4ea]"
          >
            <ShieldCheck size={14} /> Restore access
          </button>
        )}
      </div>
      {error && <div className="mx-6 mt-2 text-[12.5px] text-[#a50e0e]">{error}</div>}
    </div>
  );
}
