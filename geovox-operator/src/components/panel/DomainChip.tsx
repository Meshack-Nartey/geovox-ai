"use client";

import { domainOfEvent } from "@geovox/shared/domains";
import { DOMAINS } from "@/lib/domains";
import type { GeoEvent } from "@/lib/types";

/** Small "Space" / "Sea" … chip showing an incident's operational environment. */
export function DomainChip({ e, onDark }: { e: Pick<GeoEvent, "category" | "domain">; onDark?: boolean }) {
  const m = DOMAINS[domainOfEvent(e)];
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-1.5 py-[1px] text-[11px] font-semibold"
      style={onDark ? { background: "rgba(255,255,255,0.22)", color: "#fff" } : { background: `${m.color}14`, color: m.color }}
      title={`Environment: ${m.label}`}
    >
      <m.icon size={11} /> {m.short}
    </span>
  );
}
