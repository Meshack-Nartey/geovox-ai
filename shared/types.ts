/**
 * GeoVox frontend ⇄ backend data contract.
 *
 * This file is the single source of truth for the shapes the dashboard expects
 * from the Event & History service (REST) and the Real-Time Sync service (WS).
 * Backend Pydantic models should mirror these. See README.md → "API contract".
 */

export type LngLat = [number, number]; // [longitude, latitude] — GeoJSON order

export type EventCategory =
  | "flooding"
  | "blockage"
  | "fire"
  | "medical"
  | "infrastructure"
  | "shelter"
  | "hazard"
  | "sighting"
  | "maritime"
  | "aviation"
  | "cyber";

/** Operational environments the map can be navigated through. */
export type Domain = "land" | "maritime" | "air" | "space" | "cyber" | "forest";

export type Severity = "low" | "moderate" | "high" | "critical";

/**
 * auto          – confidence above threshold, published without human review
 * needs_review  – ambiguous location/intent; waiting for an operator
 * verified      – an operator confirmed (or corrected) it
 * rejected      – an operator dismissed it
 */
export type EventStatus = "auto" | "needs_review" | "verified" | "rejected";

/** How the location was resolved by the Geospatial Reasoning service. */
export type LocationResolution =
  | "exact" // explicit address / coordinates
  | "landmark" // matched a named OSM feature
  | "relative" // derived from a spatial relation ("road between A and B")
  | "approximate"; // weak match, fallback area

export interface OsmRef {
  type: "node" | "way" | "relation";
  id: number;
  name: string;
  /** OSM key=value, e.g. "amenity=hospital" */
  tag?: string;
}

export interface EventLocation {
  point: LngLat;
  /** Spatial uncertainty radius in metres (drawn as a halo on the map). */
  radius_m: number;
  /** Optional affected path / area (e.g. the flooded road). */
  geometry?: GeoJSON.LineString | GeoJSON.Polygon;
  /** Human-readable label, e.g. "Quai de la Rapée, between X and Y" */
  label: string;
  resolution: LocationResolution;
  osm?: OsmRef[];
}

export type EntityType = "landmark" | "road" | "hazard" | "direction" | "quantity" | "time";

export interface ExtractedEntity {
  text: string;
  type: EntityType;
  /** char offsets into report.transcript (end exclusive) */
  start: number;
  end: number;
  osm?: OsmRef;
}

export interface VoiceReport {
  id: string;
  transcript: string;
  /** BCP-47, e.g. "en", "fr-FR" */
  language: string;
  /** English translation when language ≠ en (Stage 3 roadmap; optional). */
  translation?: string;
  audio_url?: string;
  duration_s?: number;
  received_at: string; // ISO-8601
  reporter: { callsign: string; unit?: string };
}

export interface AuditEntry {
  at: string; // ISO-8601
  actor: string; // "system:geovox" | operator callsign
  action:
    | "created"
    | "auto_published"
    | "flagged_for_review"
    | "verified"
    | "corrected"
    | "rejected"
    | "updated";
  note?: string;
  /** Status after this action (lets replay reconstruct state at time t). */
  status?: EventStatus;
}

export interface GeoEvent {
  id: string;
  created_at: string; // ISO-8601
  updated_at: string;
  category: EventCategory;
  severity: Severity;
  title: string;
  summary: string;
  status: EventStatus;
  /** 0..1 — overall confidence (intent × location) */
  confidence: number;
  location: EventLocation;
  report: VoiceReport;
  entities: ExtractedEntity[];
  audit: AuditEntry[];
  /** mission this incident belongs to (reported by a member, or inside its area of operations) */
  mission_id?: string | null;
  /** operational environment (land, maritime, air, space, cyber, forest); older events: see domainOfEvent() */
  domain?: Domain;
}

/* ------------------------------------------------------------------ */
/* Pipeline progress (one voice report travelling through the 10 steps) */
/* ------------------------------------------------------------------ */

export type PipelineStage =
  | "upload"
  | "transcribe"
  | "extract"
  | "geocode"
  | "score"
  | "publish";

export type StageStatus = "pending" | "running" | "done" | "error";

export interface PipelineProgress {
  report_id: string;
  stage: PipelineStage;
  status: StageStatus;
  detail?: string;
  /** Present when stage === "transcribe" && status === "done" */
  transcript?: string;
  /** Present when stage === "publish" && status === "done" */
  event_id?: string;
}

/* ------------------------------------------------------------------ */
/* WebSocket envelope                                                  */
/* ------------------------------------------------------------------ */

export type ServerMessage =
  | { type: "snapshot"; events: GeoEvent[] }
  | { type: "event.created"; event: GeoEvent }
  | { type: "event.updated"; event: GeoEvent }
  | { type: "pipeline.progress"; progress: PipelineProgress };

export type ClientMessage =
  | { type: "subscribe"; profile: OperationalProfileId }
  | { type: "ping" };

/* ------------------------------------------------------------------ */
/* Operational profiles (PRD §3.2)                                    */
/* ------------------------------------------------------------------ */

export type OperationalProfileId =
  | "civil_protection"
  | "humanitarian"
  | "sar"
  | "infrastructure"
  | "environmental";

export interface OperationalProfile {
  id: OperationalProfileId;
  name: string;
  description: string;
  categories: EventCategory[];
}
