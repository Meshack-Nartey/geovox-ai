"use client";

import { Compass, History, LogOut, MapPin, Mic, Users, X } from "lucide-react";
import { CATEGORY_META, PROFILES } from "@/lib/meta";
import { useGeoVox } from "@/lib/store";
import type { OperationalProfileId } from "@/lib/types";
import { Logo } from "./Logo";

export function NavDrawer() {
  const { state, dispatch, signOut } = useGeoVox();
  const open = state.drawerOpen;
  const close = () => dispatch({ type: "drawer", open: false });

  return (
    <>
      <div
        className={`pointer-events-auto fixed inset-0 z-40 bg-black/40 transition-opacity ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
        onClick={close}
        aria-hidden
      />
      <nav
        className={`pointer-events-auto fixed inset-y-0 left-0 z-50 flex w-[320px] max-w-[88vw] flex-col bg-white shadow-xl transition-transform duration-200 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
        aria-label="Main menu"
        aria-hidden={!open}
      >
        <div className="flex h-16 items-center justify-between px-5">
          <Logo />
          <button onClick={close} className="grid h-10 w-10 place-items-center rounded-full text-[#5f6368] hover:bg-[#f1f3f4]" aria-label="Close menu">
            <X size={20} />
          </button>
        </div>

        <div className="gv-scroll flex-1 overflow-y-auto pb-6">
          <Section title="Operational profile">
            {(Object.keys(PROFILES) as OperationalProfileId[]).map((id) => {
              const p = PROFILES[id];
              const active = state.profile === id;
              return (
                <button
                  key={id}
                  onClick={() => dispatch({ type: "profile", p: id })}
                  className={`mx-2 flex w-[calc(100%-16px)] flex-col items-start rounded-lg px-3 py-2.5 text-left ${active ? "bg-[#e8f0fe]" : "hover:bg-[#f1f3f4]"}`}
                >
                  <span className={`text-[14px] ${active ? "font-medium text-[#1967d2]" : "text-[#202124]"}`}>{p.name}</span>
                  <span className="text-[12px] text-[#5f6368]">{p.description}</span>
                  <span className="mt-1.5 flex gap-1">
                    {p.categories.map((c) => {
                      const I = CATEGORY_META[c].icon;
                      return <I key={c} size={13} color={CATEGORY_META[c].color} />;
                    })}
                  </span>
                </button>
              );
            })}
          </Section>

          <Section title="Tools">
            <Item
              icon={Compass}
              label="Explore domains (land, sea, air, space, cyber, forest)"
              onClick={() => {
                close();
                dispatch({ type: "panelTab", tab: "explore" });
              }}
            />
            <Item
              icon={History}
              label="Historical replay"
              onClick={() => {
                close();
                dispatch({ type: "replay", patch: { active: true, t: Date.now(), playing: false } });
              }}
            />
            <Item
              icon={Users}
              label="Team & live positions"
              onClick={() => {
                close();
                dispatch({ type: "panelTab", tab: "team" });
              }}
            />
            <label className="mx-2 flex cursor-pointer items-center gap-4 rounded-lg px-3 py-2.5 hover:bg-[#f1f3f4]">
              <MapPin size={20} className="text-[#5f6368]" />
              <span className="flex-1">
                <span className="block text-[14px] text-[#202124]">Share my GPS position</span>
                <span className="block text-[12px] text-[#5f6368]">Status: {state.geo}</span>
              </span>
              <input type="checkbox" className="gv-switch" checked={state.shareLocation} onChange={(e) => dispatch({ type: "shareLocation", on: e.target.checked })} />
            </label>
            <Item
              icon={MapPin}
              label="Set my position on the map"
              onClick={() => {
                close();
                dispatch({ type: "placingMe", on: true });
              }}
            />
          </Section>

          <Section title="System">
            <div className="mx-5 space-y-1 text-[12.5px] text-[#5f6368]">
              <div>
                Signed in as <span className="font-medium text-[#202124]">{state.me ? `${state.me.callsign} · ${state.me.name} (${state.me.id})` : "—"}</span>
              </div>
              <div>
                Hub: <span className="font-medium text-[#202124]">{state.hub}</span>
              </div>
              <button
                onClick={() => {
                  close();
                  signOut();
                }}
                className="mt-2 flex items-center gap-1.5 text-[12.5px] font-medium text-[#d93025] hover:underline"
              >
                <LogOut size={13} /> Sign out
              </button>
              <div className="flex items-center gap-1.5 pt-1">
                <Mic size={13} /> Press <kbd className="rounded border border-[#dadce0] px-1">V</kbd> anywhere to talk
              </div>
              <div className="pt-2 text-[11.5px] leading-4">
                Basemap © OpenStreetMap contributors · OpenFreeMap. AI stack: Whisper + Mistral (sovereign, on-prem capable).
              </div>
            </div>
          </Section>
        </div>
      </nav>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-[#e8eaed] py-2 first:border-t-0">
      <div className="px-5 pb-1 pt-2 text-[12px] font-medium uppercase tracking-wide text-[#5f6368]">{title}</div>
      {children}
    </div>
  );
}

function Item({ icon: Icon, label, onClick }: { icon: typeof Mic; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="mx-2 flex w-[calc(100%-16px)] items-center gap-4 rounded-lg px-3 py-2.5 text-left hover:bg-[#f1f3f4]">
      <Icon size={20} className="text-[#5f6368]" />
      <span className="text-[14px] text-[#202124]">{label}</span>
    </button>
  );
}
