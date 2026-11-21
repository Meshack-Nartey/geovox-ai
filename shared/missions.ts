/** Mission helpers shared by the Operator console and the Responder app (no React). */
import type { Mission, MissionStatus } from "./hub-protocol";

export const MISSION_STATUS: Record<MissionStatus, { label: string; color: string; bg: string }> = {
  planned: { label: "Planned", color: "#1967d2", bg: "#e8f0fe" },
  active: { label: "Active", color: "#137333", bg: "#e6f4ea" },
  completed: { label: "Completed", color: "#5f6368", bg: "#f1f3f4" },
  aborted: { label: "Aborted", color: "#c5221f", bg: "#fce8e6" },
};

const PALETTE = ["#7b1fa2", "#00897b", "#c2185b", "#3949ab", "#ef6c00", "#558b2f", "#00838f", "#6d4c41"];

/** Stable colour per mission (area outline, chips). */
export function missionColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export const isOpen = (m: Mission) => m.status === "planned" || m.status === "active";

/** The planned/active mission a person belongs to. */
export function missionFor(missions: Record<string, Mission> | Mission[], personId: string | undefined): Mission | null {
  if (!personId) return null;
  const list = Array.isArray(missions) ? missions : Object.values(missions);
  return list.find((m) => isOpen(m) && m.member_ids.includes(personId)) ?? null;
}

export function areaLabel(m: Mission) {
  return m.area?.label ?? "No area set";
}
