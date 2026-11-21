import { AUTO_PUBLISH_THRESHOLD } from "@/lib/meta";

export function confidenceColor(c: number) {
  if (c >= AUTO_PUBLISH_THRESHOLD) return "#1e8e3e";
  if (c >= 0.5) return "#e37400";
  return "#d93025";
}

/** Five-segment meter, styled after the rating row on place cards. */
export function ConfidenceMeter({ value, size = "sm" }: { value: number; size?: "sm" | "md" }) {
  const color = confidenceColor(value);
  const w = size === "md" ? 14 : 10;
  const h = size === "md" ? 6 : 5;
  return (
    <span className="inline-flex items-center gap-1.5" title={`Confidence ${Math.round(value * 100)}%`}>
      <span className={`font-medium tabular-nums ${size === "md" ? "text-[14px]" : "text-[13px]"}`} style={{ color }}>
        {Math.round(value * 100)}%
      </span>
      <span className="inline-flex gap-[2px]" aria-hidden>
        {[0, 1, 2, 3, 4].map((i) => {
          const fill = Math.min(1, Math.max(0, value * 5 - i));
          return (
            <span key={i} className="relative overflow-hidden rounded-[2px] bg-[#e0e0e0]" style={{ width: w, height: h }}>
              <span className="absolute inset-y-0 left-0" style={{ width: `${fill * 100}%`, background: color }} />
            </span>
          );
        })}
      </span>
    </span>
  );
}
