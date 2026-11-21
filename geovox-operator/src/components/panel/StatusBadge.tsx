import { STATUS_META } from "@/lib/meta";
import type { EventStatus } from "@/lib/types";

export function StatusBadge({ status }: { status: EventStatus }) {
  const m = STATUS_META[status];
  return (
    <span
      className="inline-flex h-[20px] items-center rounded-full px-2 text-[11.5px] font-medium"
      style={{ color: m.fg, background: m.bg }}
    >
      {m.label}
    </span>
  );
}
