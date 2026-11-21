/**
 * Rule-based language understanding — the stand-in for the Mistral structured-output step.
 * Produces: event category, severity, spatial relation, entity spans, and *place candidates*
 * (named places like "Gare d'Austerlitz" or generic ones like "the central hospital")
 * which the geospatial step resolves against OpenStreetMap.
 */
import { CATEGORY_DOMAIN } from "@geovox/shared/domains";
import type { Domain, EventCategory, ExtractedEntity, Severity } from "@geovox/shared/types";

/* ------------------------------ normalisation ------------------------------ */

export function normalise(text: string): { norm: string; map: number[] } {
  let norm = "";
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let c = text[i].normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (c === "’" || c === "`") c = "'";
    if (c === "-") c = " ";
    for (const ch of c) {
      norm += ch;
      map.push(i);
    }
  }
  map.push(text.length);
  return { norm, map };
}

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

export interface Span {
  start: number;
  end: number;
  text: string;
  phrase: string;
}

/** Whole-word, accent-insensitive phrase search; longest phrases win, no overlaps. */
export function findPhrases(text: string, phrases: string[]): Span[] {
  const { norm, map } = normalise(text);
  const sorted = [...new Set(phrases)].sort((a, b) => b.length - a.length);
  const taken = new Array(norm.length).fill(false);
  const hits: Span[] = [];
  for (const p of sorted) {
    const needle = normalise(p).norm;
    let from = 0;
    while (true) {
      const idx = norm.indexOf(needle, from);
      if (idx < 0) break;
      from = idx + 1;
      const end = idx + needle.length;
      if (isWordChar(norm[idx - 1]) || isWordChar(norm[end])) continue;
      if (taken.slice(idx, end).some(Boolean)) continue;
      for (let k = idx; k < end; k++) taken[k] = true;
      hits.push({ start: map[idx], end: map[end], text: text.slice(map[idx], map[end]), phrase: p });
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

/* --------------------------------- rules ---------------------------------- */

export const CATEGORY_RULES: [EventCategory, string[]][] = [
  ["hazard", ["chemical", "chemicals", "chemikalien", "spill", "oily", "oil slick", "gas leak", "fuel leak", "toxic", "pollution", "produits chimiques", "hazmat"]],
  ["fire", ["fire", "wildfire", "forest fire", "smoke", "burning", "flames", "feu", "fumee", "incendie", "brand", "rauch", "waldbrand"]],
  ["medical", ["injured", "casualty", "casualties", "ambulance", "trapped", "unconscious", "rescue", "blesse", "blesses", "verletzt", "need a boat", "cardiac"]],
  ["sighting", ["missing person", "last seen", "spotted", "sighting", "disparu", "vermisst"]],
  ["maritime", ["vessel", "ship", "barge", "capsized", "man overboard", "aground", "ferry", "peniche", "bateau", "navire", "schiff", "boat adrift", "sinking", "mayday"]],
  ["aviation", ["drone", "drones", "uav", "aircraft", "plane", "helicopter", "airspace", "avion", "helicoptere", "flugzeug", "hubschrauber", "crash landing"]],
  ["cyber", ["cyber", "cyberattack", "ransomware", "malware", "hacked", "network down", "no signal", "mobile network", "comms down", "radio down", "internet outage", "gps jamming", "jamming", "jammed", "jammer", "spoofing", "spoofed", "gnss", "satellite link", "satcom", "reseau", "netzausfall", "telecom", "brouillage"]],
  ["shelter", ["shelter", "evacuation centre", "evacuation center", "distribution point", "food", "drinking water", "abri", "hebergement", "capacity"]],
  ["infrastructure", ["power outage", "outage", "blackout", "substation", "water main", "gas main", "bridge damage", "panne", "coupure", "stromausfall"]],
  ["flooding", ["flooded", "flooding", "flood", "water level", "under water", "inonde", "inondee", "inondation", "crue", "uberflutet", "hochwasser", "submerged", "over the quay"]],
  ["blockage", ["blocked", "blocking", "closed", "tree down", "debris", "collapsed", "impassable", "diversion", "bloque", "bloquee", "ferme", "gesperrt"]],
];

/**
 * Operational environment. Space wins over cyber (GNSS jamming / satellite loss is a space-segment
 * effect); forest is fire/hazard in woodland; otherwise the category decides (see CATEGORY_DOMAIN).
 */
export const SPACE_WORDS = ["satellite", "satellites", "gps", "gnss", "galileo", "glonass", "orbit", "orbital", "satellite positioning", "satcom", "starlink", "space debris", "re-entry", "reentry", "spacecraft"];
export const FOREST_WORDS = ["forest", "forests", "woodland", "woods", "wood", "wildfire", "forest fire", "brush fire", "bushfire", "tree line", "treeline", "foret", "bois", "wald", "waldbrand", "timber", "logging"];

export function inferDomain(text: string, category: EventCategory): Domain {
  if (findPhrases(text, SPACE_WORDS).length) return "space";
  if (category === "maritime") return "maritime";
  if (category === "aviation") return "air";
  if (category === "cyber") return "cyber";
  if (findPhrases(text, FOREST_WORDS).length) return "forest";
  return CATEGORY_DOMAIN[category] ?? "land";
}

const SEVERITY_RULES: [Severity, string[]][] = [
  ["critical", ["trapped", "completely", "critical", "urgent", "life threatening", "collapsed", "need a boat", "totalement", "mayday", "sinking", "man overboard"]],
  ["high", ["severe", "major", "rising", "no vehicles", "all traffic", "large", "households", "spreading"]],
  ["low", ["open", "capacity", "minor", "small", "available"]],
];

export const DIRECTION_WORDS = [
  "between", "toward", "towards", "leading toward", "leading to", "near", "next to", "behind", "in front of",
  "north of", "south of", "east of", "west of", "along", "via", "pres de", "pres du", "bei", "across", "at", "outside", "opposite",
];

const QUANTITY_RE =
  /\b\d+(?:[.,]\d+)?\s?(?:cm|m|km|metres|meters|people|persons|households|vehicles|places|per hour|personnes|feet|ft|knots|kt)\b/giu;

/** Generic place nouns → Nominatim query (special phrases resolve to OSM tags). */
export const GENERIC_PLACES: Record<string, string> = {
  hospital: "hospital", "hopital": "hospital", "krankenhaus": "hospital", clinic: "clinic",
  "high school": "school", school: "school", lycee: "school", ecole: "school", college: "college", university: "university",
  "town hall": "town hall", "city hall": "town hall", mairie: "town hall", rathaus: "town hall",
  "fire station": "fire station", "police station": "police", commissariat: "police",
  "train station": "railway station", "railway station": "railway station", station: "railway station", gare: "railway station", bahnhof: "railway station",
  bridge: "bridge", pont: "bridge", brucke: "bridge",
  church: "church", eglise: "church", cathedral: "cathedral",
  stadium: "stadium", airport: "airport", aeroport: "airport", harbour: "harbour", harbor: "harbour", port: "harbour", marina: "marina",
  "power station": "power plant", substation: "substation", "data center": "data center", "data centre": "data center",
  market: "marketplace", "shopping centre": "mall", mall: "mall", park: "park", forest: "forest", lake: "lake", dam: "dam",
};

const GENERIC_MODIFIERS = ["central", "main", "old", "new", "local", "nearest", "big", "little", "north", "south", "east", "west"];

/** Words that are capitalised only because they start a sentence. */
const COMMON = new Set(
  `i we you he she they it there here this that these those a an the and or but so then now just uh um ok okay yes no
  repeat over copy roger water large small big two three four five several many some all every power emergency missing
  smoke fire heavy light people person car cars road street main central near behind about around still also be is are
  was were has have had need we've i'm there's it's can't cannot not please urgent update report status
  le la les un une des il elle on nous je ici est sont ich wir es der die das ein eine ist sind hier bei mit
  chemikalien stromausfall flooding flood flooded tree large`.split(/\s+/),
);

const ROAD_WORDS = ["rue", "quai", "avenue", "boulevard", "bd", "voie", "pont", "place", "route", "chemin", "allee", "impasse",
  "street", "road", "lane", "bridge", "square", "highway", "strasse", "straße", "weg", "platz", "gare", "porte", "port", "port de"];

/**
 * Landmark nouns that start a place name. After them, lowercase words joined by a connector still
 * count as the name — speech engines often lowercase ("jardin des plantes", "gare d'austerlitz").
 */
const LANDMARK_WORDS = new Set([
  ...ROAD_WORDS,
  "jardin", "parc", "musee", "eglise", "cathedrale", "hopital", "lycee", "stade", "marche", "ile", "bois", "canal", "bassin", "tour",
  "garden", "park", "museum", "church", "cathedral", "station", "hospital", "stadium", "market", "island", "tower", "bahnhof", "kirche",
]);

const CONNECTORS = new Set(["de", "du", "des", "la", "le", "les", "d'", "l'", "of", "the", "sur", "en", "am", "an", "der", "di", "del", "van", "von", "et", "and"]);

export interface PlaceCandidate {
  text: string;
  start: number;
  end: number;
  kind: "named" | "generic";
  query: string;
  roadLike: boolean;
  /** query is the semantic service's corrected spelling of a misheard name ("Gare Lille-Flandres, Lille") */
  normalized?: boolean;
}

// Category and environment keywords are never place names ("GPS", "Satellite", …).
for (const [, words] of CATEGORY_RULES) for (const w of words) if (!w.includes(" ")) COMMON.add(w);
for (const w of [...SPACE_WORDS, ...FOREST_WORDS.filter((x) => x !== "bois" && x !== "wood" && x !== "woods")]) if (!w.includes(" ")) COMMON.add(w);

/**
 * Find capitalised multi-word names (incl. "d'Austerlitz", "Saint-Bernard") and generic place nouns.
 * `language` matters for German, where every noun is capitalised: only multi-word / road-like names count.
 */
export function extractPlaceCandidates(text: string, language = "en"): PlaceCandidate[] {
  const german = language.toLowerCase().startsWith("de");
  const tokens = [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’\-.]*/gu)].map((m) => ({
    raw: m[0].replace(/[.]$/, ""),
    start: m.index!,
    end: m.index! + m[0].replace(/[.]$/, "").length,
  }));
  const sentenceStart = (i: number) => {
    if (i === 0) return true;
    const between = text.slice(tokens[i - 1].end, tokens[i].start);
    return /[.!?:;]/.test(between);
  };
  const isCap = (t: string) => /^\p{Lu}/u.test(t) || /^[dl]['’]\p{Lu}/u.test(t);
  const lower = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

  const out: PlaceCandidate[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const l = lower(t.raw);
    const roadStart = LANDMARK_WORDS.has(l) && i + 1 < tokens.length && (isCap(tokens[i + 1].raw) || CONNECTORS.has(lower(tokens[i + 1].raw)) || /^[dl]['’]\p{L}{3,}/u.test(tokens[i + 1].raw));
    const capStart = isCap(t.raw) && !(sentenceStart(i) && COMMON.has(l)) && !COMMON.has(l);
    if (!roadStart && !capStart) continue;
    let j = i;
    let lastCap = i;
    while (j + 1 < tokens.length) {
      const nx = tokens[j + 1];
      const gap = text.slice(tokens[j].end, nx.start);
      if (/[,.;:!?()]/.test(gap)) break;
      const nl = lower(nx.raw);
      const prevConnector = j > i && (CONNECTORS.has(lower(tokens[j].raw)) || /^[dl]['’]$/.test(lower(tokens[j].raw)));
      if (isCap(nx.raw) && !COMMON.has(nl)) {
        j++;
        lastCap = j;
      } else if (roadStart && /^[dl]['’]\p{L}{3,}/u.test(nx.raw)) {
        j++; // "gare d'austerlitz"
        lastCap = j;
      } else if (roadStart && prevConnector && nl.length >= 3 && !COMMON.has(nl) && !CONNECTORS.has(nl)) {
        j++; // "jardin des plantes"
        lastCap = j;
      } else if (CONNECTORS.has(nl) || /^[dl]['’]$/.test(nl)) j++;
      else break;
    }
    if (lastCap === i && !capStart) continue; // road word with nothing named after it
    // A lone capitalised word at sentence start ("Drone …", "Barge …") is almost never a place.
    if (lastCap === i && sentenceStart(i)) continue;
    if (german && lastCap === i && !roadStart) continue;
    const start = t.start;
    const end = tokens[lastCap].end;
    const phrase = text.slice(start, end);
    if (phrase.length < 3) continue;
    out.push({ text: phrase, start, end, kind: "named", query: phrase, roadLike: ROAD_WORDS.includes(l) });
    i = lastCap;
  }

  // generic nouns (skip anything already inside a named candidate)
  const genericPhrases = Object.keys(GENERIC_PLACES).flatMap((g) => [g, ...GENERIC_MODIFIERS.map((m) => `${m} ${g}`)]);
  for (const h of findPhrases(text, genericPhrases)) {
    if (out.some((c) => h.start < c.end && h.end > c.start)) continue;
    const noun = Object.keys(GENERIC_PLACES)
      .sort((a, b) => b.length - a.length)
      .find((g) => normalise(h.phrase).norm.endsWith(normalise(g).norm))!;
    out.push({ text: h.text, start: h.start, end: h.end, kind: "generic", query: GENERIC_PLACES[noun], roadLike: noun === "bridge" || noun === "pont" });
  }
  return out.sort((a, b) => a.start - b.start);
}

/* ------------------------------ full analysis ------------------------------ */

export type Relation = "between" | "toward" | "near" | "at" | "along" | "none";

export interface Extraction {
  category: EventCategory;
  domain: Domain;
  intentKnown: boolean;
  severity: Severity;
  relation: Relation;
  hedged: boolean;
  places: PlaceCandidate[];
  entities: ExtractedEntity[]; // non-place entities (places are added after geocoding)
}

export function extract(transcript: string, translation?: string, language = "en"): Extraction {
  const scan = `${transcript} ${translation ?? ""}`;
  const best = CATEGORY_RULES.find(([, words]) => findPhrases(scan, words).length > 0);
  let severity: Severity = "moderate";
  for (const [sev, words] of SEVERITY_RULES) {
    if (findPhrases(scan, words).length) {
      severity = sev;
      break;
    }
  }
  const t = transcript;
  const relation: Relation = /\b(between|from .+ to)\b/i.test(t)
    ? "between"
    : /\b(toward|towards|leading to|leading toward|heading to|vers|richtung)\b/i.test(t)
      ? "toward"
      : /\b(along|le long)\b/i.test(t)
        ? "along"
        : /\b(near|behind|around|next to|close to|outside|opposite|pres|bei|neben)\b/i.test(t)
          ? "near"
          : /\b(at|on|in|au|a la|am|im)\b/i.test(t)
            ? "at"
            : "none";

  const entities: ExtractedEntity[] = [];
  for (const [, words] of CATEGORY_RULES)
    for (const h of findPhrases(t, words)) entities.push({ text: h.text, type: "hazard", start: h.start, end: h.end });
  for (const h of findPhrases(t, DIRECTION_WORDS.filter((w) => w !== "at")))
    entities.push({ text: h.text, type: "direction", start: h.start, end: h.end });
  for (const m of t.matchAll(QUANTITY_RE)) entities.push({ text: m[0], type: "quantity", start: m.index!, end: m.index! + m[0].length });

  const category: EventCategory = best?.[0] ?? "hazard";
  return {
    category,
    domain: inferDomain(scan, category),
    intentKnown: !!best,
    severity,
    relation,
    hedged: /\b(somewhere|i think|not sure|can't see|cannot see|maybe|possibly|je crois|vielleicht)\b/i.test(t),
    places: extractPlaceCandidates(t, language),
    entities,
  };
}

/** Merge and de-overlap entity lists (earliest, then longest wins). */
export function mergeEntities(list: ExtractedEntity[]): ExtractedEntity[] {
  const sorted = [...list].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: ExtractedEntity[] = [];
  for (const e of sorted) {
    const last = out[out.length - 1];
    if (last && e.start < last.end) continue;
    out.push(e);
  }
  return out;
}
