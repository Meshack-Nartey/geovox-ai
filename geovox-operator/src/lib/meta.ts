import {
  Waves,
  Construction,
  Flame,
  HeartPulse,
  Zap,
  Tent,
  Biohazard,
  Eye,
  Ship,
  Plane,
  ShieldAlert,
  type LucideIcon,
} from "lucide-react";
import { CATEGORY_META as BASE } from "@geovox/shared/meta";
import type { EventCategory } from "./types";

export {
  AUTO_PUBLISH_THRESHOLD,
  CATEGORY_ORDER,
  LANGUAGES,
  PIPELINE_STAGES,
  PROFILES,
  SEVERITY_META,
  STATUS_META,
} from "@geovox/shared/meta";

const ICONS: Record<EventCategory, LucideIcon> = {
  flooding: Waves,
  blockage: Construction,
  fire: Flame,
  medical: HeartPulse,
  infrastructure: Zap,
  shelter: Tent,
  hazard: Biohazard,
  sighting: Eye,
  maritime: Ship,
  aviation: Plane,
  cyber: ShieldAlert,
};

export const CATEGORY_META = Object.fromEntries(
  (Object.keys(BASE) as EventCategory[]).map((k) => [k, { ...BASE[k], icon: ICONS[k] }]),
) as Record<EventCategory, { label: string; color: string; icon: LucideIcon }>;
