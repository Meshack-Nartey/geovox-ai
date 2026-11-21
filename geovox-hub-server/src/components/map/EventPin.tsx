"use client";

import { Check } from "lucide-react";
import { CATEGORY_META } from "@/lib/meta";
import type { GeoEvent } from "@/lib/types";

export function EventPin({
  event,
  selected,
  hovered,
  fresh,
  onClick,
  onHover,
}: {
  event: GeoEvent;
  selected: boolean;
  hovered: boolean;
  fresh: boolean;
  onClick: () => void;
  onHover: (h: boolean) => void;
}) {
  const meta = CATEGORY_META[event.category];
  const Icon = meta.icon;
  const rejected = event.status === "rejected";
  const color = rejected ? "#80868b" : meta.color;
  const scale = selected ? 1.35 : hovered ? 1.15 : 1;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      aria-label={`${event.title} (${event.status.replace("_", " ")})`}
      className="relative block cursor-pointer outline-none"
      style={{
        width: 30,
        height: 40,
        transform: `scale(${scale})`,
        transformOrigin: "50% 100%",
        transition: "transform 160ms ease",
        opacity: rejected ? 0.6 : 1,
      }}
    >
      {fresh && !rejected && (
        <span
          className="gv-pulse absolute left-1/2 top-[14px] rounded-full"
          style={{ width: 30, height: 30, background: color }}
        />
      )}
      <svg width="30" height="40" viewBox="0 0 30 40" className="absolute inset-0 drop-shadow-[0_2px_2px_rgba(0,0,0,0.35)]">
        <path
          d="M15 1C7.3 1 1 7.1 1 14.6 1 24.8 15 39 15 39s14-14.2 14-24.4C29 7.1 22.7 1 15 1z"
          fill={color}
          stroke={selected ? "#202124" : "#ffffff"}
          strokeWidth={selected ? 1.6 : 1.4}
          strokeDasharray={event.status === "needs_review" ? "3 2" : undefined}
        />
      </svg>
      <Icon className="absolute left-1/2 top-[7px] -translate-x-1/2" size={15} color="#fff" strokeWidth={2.4} />
      {event.status === "needs_review" && (
        <span className="absolute -right-1.5 -top-1 grid h-[15px] w-[15px] place-items-center rounded-full border-2 border-white bg-[#f29900] text-[9px] font-bold leading-none text-white">
          ?
        </span>
      )}
      {event.status === "verified" && (
        <span className="absolute -right-1.5 -top-1 grid h-[15px] w-[15px] place-items-center rounded-full border-2 border-white bg-[#1e8e3e]">
          <Check size={9} color="#fff" strokeWidth={4} />
        </span>
      )}
    </button>
  );
}
