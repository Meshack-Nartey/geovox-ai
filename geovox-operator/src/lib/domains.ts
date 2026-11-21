import { Building2, Cpu, Plane, Satellite, Ship, Trees, type LucideIcon } from "lucide-react";
import { DOMAIN_DATA, type DomainData } from "@geovox/shared/domains";
import type { Domain } from "./types";

export { DOMAIN_ORDER, KIND_COLORS, kindLabel, type DomainPreset } from "@geovox/shared/domains";

export interface DomainMeta extends DomainData {
  icon: LucideIcon;
}

const ICONS: Record<Domain, LucideIcon> = { land: Building2, maritime: Ship, air: Plane, space: Satellite, cyber: Cpu, forest: Trees };

export const DOMAINS = Object.fromEntries(
  (Object.keys(DOMAIN_DATA) as Domain[]).map((d) => [d, { ...DOMAIN_DATA[d], icon: ICONS[d] }]),
) as Record<Domain, DomainMeta>;
