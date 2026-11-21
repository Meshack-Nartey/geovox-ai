"use client";

import { CATEGORY_META, PROFILES } from "@/lib/meta";
import { useGeoVox } from "@/lib/store";

export function CategoryChips() {
  const { state, dispatch } = useGeoVox();
  const cats = PROFILES[state.profile].categories;
  const counts = new Map<string, number>();
  for (const e of state.events) if (e.status !== "rejected") counts.set(e.category, (counts.get(e.category) ?? 0) + 1);

  return (
    <div className="gv-noscroll gv-fade-right pointer-events-auto flex min-w-0 gap-2 overflow-x-auto px-0.5 py-1 pr-6">
      {cats.map((c) => {
        const m = CATEGORY_META[c];
        const Icon = m.icon;
        const active = state.category === c;
        return (
          <button
            key={c}
            onClick={() => dispatch({ type: "category", c: active ? null : c })}
            className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13.5px] font-medium shadow-[0_1px_3px_rgba(0,0,0,0.25)] transition-colors ${
              active ? "text-white" : "bg-white text-[#3c4043] hover:bg-[#f1f3f4]"
            }`}
            style={active ? { background: m.color } : undefined}
            aria-pressed={active}
          >
            <Icon size={16} color={active ? "#fff" : m.color} strokeWidth={2.2} />
            {m.label}
            {!!counts.get(c) && (
              <span className={`text-[12px] ${active ? "text-white/85" : "text-[#70757a]"}`}>{counts.get(c)}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
