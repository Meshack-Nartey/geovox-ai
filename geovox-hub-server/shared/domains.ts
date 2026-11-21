/**
 * Operational domains (land, maritime, air, space, cyber, forest) — shared metadata used by the
 * Operator console and the Responder app. Icons are added per app (see each app's lib/domains.ts).
 */
import type { Domain, EventCategory, GeoEvent, LngLat } from "./types";

export interface DomainPreset {
  label: string;
  center: LngLat;
  zoom: number;
  pitch?: number;
  bearing?: number;
}

export interface DomainData {
  label: string;
  short: string;
  color: string;
  description: string;
  layers: string[];
  sources: string[];
  presets: DomainPreset[];
}

export const DOMAIN_ORDER: Domain[] = ["land", "maritime", "air", "space", "cyber", "forest"];

export const DOMAIN_DATA: Record<Domain, DomainData> = {
  land: {
    label: "Land & landmarks",
    short: "Land",
    color: "#c5221f",
    description: "Emergency facilities, landmarks and 3D buildings.",
    layers: ["Hospitals, fire & police stations, shelters, helipads", "Landmark POIs", "3D buildings (tilt with the 3D button)"],
    sources: ["OpenStreetMap via Overpass API", "OpenMapTiles vector tiles"],
    presets: [
      { label: "Île de la Cité (3D)", center: [2.3488, 48.8534], zoom: 16, pitch: 60, bearing: -20 },
      { label: "La Défense (3D)", center: [2.2387, 48.8919], zoom: 15.6, pitch: 60, bearing: 30 },
      { label: "Paris overview", center: [2.3488, 48.8534], zoom: 12.5 },
    ],
  },
  maritime: {
    label: "Maritime",
    short: "Sea",
    color: "#0b5c8a",
    description: "Live AIS vessels, seamarks, harbours, locks and water-rescue stations.",
    layers: ["Live AIS vessel positions", "OpenSeaMap seamarks", "Rescue stations, slipways, locks, ferry terminals"],
    sources: ["Fintraffic Digitraffic AIS (Baltic, keyless)", "OpenSeaMap", "OpenStreetMap via Overpass"],
    presets: [
      { label: "Port of Helsinki — live AIS", center: [24.96, 60.15], zoom: 11.5 },
      { label: "Gulf of Finland — live AIS", center: [25.5, 59.9], zoom: 8 },
      { label: "Seine, Paris", center: [2.335, 48.858], zoom: 14 },
      { label: "Port of Marseille", center: [5.355, 43.32], zoom: 12.5 },
    ],
  },
  air: {
    label: "Airspace",
    short: "Air",
    color: "#4b5bb5",
    description: "Live ADS-B traffic, airports and heliports (incl. hospital helipads).",
    layers: ["Live aircraft (ADS-B)", "Aerodromes, heliports, helipads"],
    sources: ["adsb.lol (ODbL) with OpenSky Network fallback", "OpenStreetMap via Overpass"],
    presets: [
      { label: "Paris region", center: [2.35, 48.85], zoom: 8.5 },
      { label: "Paris–CDG", center: [2.55, 49.0], zoom: 11 },
      { label: "Paris–Orly", center: [2.37, 48.73], zoom: 12 },
    ],
  },
  space: {
    label: "Space",
    short: "Space",
    color: "#7b1fa2",
    description: "Earth-observation & navigation satellites, ground tracks and next overpass.",
    layers: ["Copernicus Sentinels & other EO satellites", "Galileo navigation constellation", "ISS", "Ground track + next pass over the current area"],
    sources: ["CelesTrak TLEs, propagated in-browser (SGP4)"],
    presets: [{ label: "Global view", center: [10, 30], zoom: 1.4 }, { label: "Europe", center: [10, 50], zoom: 3 }],
  },
  cyber: {
    label: "Cyber & comms",
    short: "Cyber",
    color: "#3c4043",
    description: "Digital critical infrastructure: cables, data centres, exchanges, masts.",
    layers: ["Submarine cables & landing stations", "Data centres, telephone exchanges", "Communication masts & towers"],
    sources: ["TeleGeography Submarine Cable Map", "OpenStreetMap via Overpass"],
    presets: [
      { label: "Marseille cable hub", center: [5.37, 43.3], zoom: 9 },
      { label: "European cables", center: [5, 47], zoom: 3.6 },
      { label: "Paris data centres", center: [2.37, 48.9], zoom: 12 },
    ],
  },
  forest: {
    label: "Forest & wildfire",
    short: "Forest",
    color: "#2e7d32",
    description: "Forest cover, fire-fighting resources and satellite fire detections.",
    layers: ["Forest & woodland cover", "Fire stations, water points, lookout towers", "Active fires (NASA FIRMS, needs FIRMS_MAP_KEY)"],
    sources: ["OpenMapTiles landcover (OSM)", "OpenStreetMap via Overpass", "NASA FIRMS"],
    presets: [
      { label: "Fontainebleau forest", center: [2.66, 48.41], zoom: 11.5 },
      { label: "Bois de Vincennes", center: [2.44, 48.83], zoom: 13.5 },
      { label: "Landes forest", center: [-0.9, 44.2], zoom: 8.5 },
    ],
  },
};

/** Colours for Overpass feature kinds (falls back to the domain colour). */
export const KIND_COLORS: Record<string, string> = {
  "amenity=hospital": "#d93025",
  "amenity=fire_station": "#e8710a",
  "amenity=police": "#1a73e8",
  "amenity=townhall": "#7b1fa2",
  "social_facility=shelter": "#1e8e3e",
  "emergency=assembly_point": "#0f9d58",
  "emergency=ambulance_station": "#c5221f",
  "emergency=defibrillator": "#a50e0e",
  "aeroway=helipad": "#4b5bb5",
  "aeroway=heliport": "#4b5bb5",
  "aeroway=aerodrome": "#3949ab",
  "emergency=water_rescue": "#d93025",
  "emergency=lifeboat_station": "#d93025",
  "seamark:type=rescue_station": "#d93025",
  "amenity=ferry_terminal": "#0b5c8a",
  "leisure=slipway": "#00838f",
  "leisure=marina": "#0277bd",
  "telecom=data_center": "#3c4043",
  "building=data_center": "#3c4043",
  "telecom=exchange": "#5f6368",
  "man_made=communications_tower": "#8e24aa",
  "man_made=mast": "#8e24aa",
  "man_made=tower": "#8e24aa",
  "emergency=water_tank": "#039be5",
  "emergency=suction_point": "#039be5",
  "emergency=fire_water_pond": "#039be5",
  "tower:type=fire_lookout": "#e8710a",
};

export function kindLabel(kind: string): string {
  const v = kind.split("=")[1] ?? kind;
  return v.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
}

/** Environment implied by an incident category alone (used when nothing more specific is known). */
export const CATEGORY_DOMAIN: Record<EventCategory, Domain> = {
  flooding: "land",
  blockage: "land",
  fire: "land",
  medical: "land",
  infrastructure: "land",
  shelter: "land",
  hazard: "land",
  sighting: "land",
  maritime: "maritime",
  aviation: "air",
  cyber: "cyber",
};

/** An incident's environment — classified at intake; inferred from the category for older events. */
export function domainOfEvent(e: Pick<GeoEvent, "category" | "domain">): Domain {
  return e.domain ?? CATEGORY_DOMAIN[e.category] ?? "land";
}
