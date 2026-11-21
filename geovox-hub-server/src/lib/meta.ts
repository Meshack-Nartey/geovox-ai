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
import type {
  EventCategory,
  EventStatus,
  OperationalProfile,
  OperationalProfileId,
  PipelineStage,
  Severity,
} from "./types";

export const CATEGORY_META: Record<
  EventCategory,
  { label: string; color: string; icon: LucideIcon }
> = {
  flooding: { label: "Flooding", color: "#1f6fd1", icon: Waves },
  blockage: { label: "Blockage", color: "#d9620b", icon: Construction },
  fire: { label: "Fire", color: "#d1352b", icon: Flame },
  medical: { label: "Medical", color: "#c0266d", icon: HeartPulse },
  infrastructure: { label: "Infrastructure", color: "#6b4fd8", icon: Zap },
  shelter: { label: "Shelter & aid", color: "#1b8a4a", icon: Tent },
  hazard: { label: "Hazmat", color: "#9a6b00", icon: Biohazard },
  sighting: { label: "Sighting", color: "#0f7f8c", icon: Eye },
  maritime: { label: "Maritime", color: "#0b5c8a", icon: Ship },
  aviation: { label: "Air / drone", color: "#4b5bb5", icon: Plane },
  cyber: { label: "Cyber / comms", color: "#3c4043", icon: ShieldAlert },
};

export const CATEGORY_ORDER: EventCategory[] = [
  "flooding",
  "blockage",
  "fire",
  "medical",
  "infrastructure",
  "shelter",
  "hazard",
  "sighting",
  "maritime",
  "aviation",
  "cyber",
];

export const STATUS_META: Record<
  EventStatus,
  { label: string; fg: string; bg: string }
> = {
  auto: { label: "Auto-published", fg: "#1d4ea8", bg: "#e6eefc" },
  needs_review: { label: "Needs review", fg: "#8a4b00", bg: "#fdf0d8" },
  verified: { label: "Verified", fg: "#156c3a", bg: "#e3f4e9" },
  rejected: { label: "Rejected", fg: "#5f6368", bg: "#eceff1" },
};

export const SEVERITY_META: Record<Severity, { label: string; color: string; rank: number }> = {
  low: { label: "Low", color: "#5f6368", rank: 0 },
  moderate: { label: "Moderate", color: "#b06d00", rank: 1 },
  high: { label: "High", color: "#d1352b", rank: 2 },
  critical: { label: "Critical", color: "#a50e0e", rank: 3 },
};

export const PIPELINE_STAGES: { id: PipelineStage; label: string; hint: string }[] = [
  { id: "upload", label: "Audio upload", hint: "Communication gateway" },
  { id: "transcribe", label: "Speech recognition", hint: "Whisper" },
  { id: "extract", label: "Language intelligence", hint: "Mistral · entities & intent" },
  { id: "geocode", label: "Geospatial reasoning", hint: "OpenStreetMap · Nominatim · OSRM" },
  { id: "score", label: "Uncertainty scoring", hint: "Confidence & radius" },
  { id: "publish", label: "Event registration", hint: "PostGIS · broadcast" },
];

export const PROFILES: Record<OperationalProfileId, OperationalProfile> = {
  civil_protection: {
    id: "civil_protection",
    name: "Civil Protection & Disaster Response",
    description: "Flood levels, road blockages, evacuation routes, resources.",
    categories: ["flooding", "blockage", "fire", "medical", "infrastructure", "shelter", "hazard", "maritime", "aviation", "cyber", "sighting"],
  },
  humanitarian: {
    id: "humanitarian",
    name: "Humanitarian Assistance",
    description: "Food & water points, shelter capacity, medical aid access.",
    categories: ["shelter", "medical", "blockage", "flooding"],
  },
  sar: {
    id: "sar",
    name: "Search & Rescue",
    description: "Search vectors, landmark sightings, hazardous terrain.",
    categories: ["sighting", "medical", "maritime", "aviation", "hazard", "blockage", "flooding"],
  },
  infrastructure: {
    id: "infrastructure",
    name: "Critical Infrastructure",
    description: "Power outages, water main breaches, transport disruption.",
    categories: ["infrastructure", "cyber", "blockage", "flooding", "fire"],
  },
  environmental: {
    id: "environmental",
    name: "Environmental Monitoring",
    description: "Chemical spills, wildfire hotspots, protected zones.",
    categories: ["hazard", "fire", "flooding", "maritime", "sighting"],
  },
};

export const LANGUAGES = [
  { code: "en-GB", label: "English" },
  { code: "fr-FR", label: "Français" },
  { code: "de-DE", label: "Deutsch" },
  { code: "es-ES", label: "Español" },
  { code: "it-IT", label: "Italiano" },
  { code: "nl-NL", label: "Nederlands" },
  { code: "pl-PL", label: "Polski" },
];

/** Confidence at/above which events are published without review. */
export const AUTO_PUBLISH_THRESHOLD = 0.75;
