"use client";

import { Menu, Search, X } from "lucide-react";
import { useGeoVox } from "@/lib/store";

export function SearchBar() {
  const { state, dispatch } = useGeoVox();
  const selected = state.events.find((e) => e.id === state.selectedId);
  const value = selected ? selected.title : state.inspect ? state.inspect.title : state.query;
  const showing = !!selected || !!state.inspect;

  return (
    <div className="pointer-events-auto flex h-12 w-full items-center rounded-lg bg-white shadow-[0_2px_4px_rgba(0,0,0,0.2),0_-1px_0_rgba(0,0,0,0.02)] md:w-[392px]">
      <button
        className="grid h-12 w-12 shrink-0 place-items-center text-[#5f6368] hover:text-[#202124]"
        onClick={() => dispatch({ type: "drawer", open: true })}
        aria-label="Open menu"
      >
        <Menu size={22} />
      </button>
      <input
        value={value}
        onChange={(e) => {
          if (showing) {
            dispatch({ type: "select", id: null });
            dispatch({ type: "inspect", i: null });
          }
          dispatch({ type: "query", q: e.target.value });
        }}
        onFocus={() => dispatch({ type: "panel", open: true })}
        placeholder="Search places (OSM), reports, callsigns"
        className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-[#202124] outline-none placeholder:text-[#70757a]"
        aria-label="Search reports"
      />
      <button className="grid h-12 w-11 shrink-0 place-items-center text-[#5f6368]" aria-label="Search" tabIndex={-1}>
        <Search size={20} />
      </button>
      {(value || showing) && (
        <>
          <span className="h-6 w-px bg-[#dadce0]" />
          <button
            className="grid h-12 w-12 shrink-0 place-items-center text-[#5f6368] hover:text-[#202124]"
            onClick={() => {
              dispatch({ type: "select", id: null });
              dispatch({ type: "inspect", i: null });
              dispatch({ type: "place", p: null });
              dispatch({ type: "query", q: "" });
            }}
            aria-label="Clear"
          >
            <X size={20} />
          </button>
        </>
      )}
    </div>
  );
}
