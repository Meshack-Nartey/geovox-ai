/**
 * Optional Mistral integration (server only). Enabled when MISTRAL_API_KEY is set.
 *  - mistralExtract: structured extraction of intent + place references (chat completions, JSON mode)
 *  - voxtralTranscribe: speech-to-text for browsers without live speech recognition
 * Both return null when no key is configured so callers fall back to the rule-based path.
 */
import type { EventCategory, Severity } from "@geovox/shared/types";
import { CATEGORY_RULES, type Extraction, type PlaceCandidate, type Relation } from "@/lib/pipeline/extract";

const KEY = process.env.MISTRAL_API_KEY;
const BASE = (process.env.MISTRAL_API_URL || "https://api.mistral.ai/v1").replace(/\/$/, "");
const MODEL = process.env.MISTRAL_MODEL || "mistral-small-latest";
const STT_MODEL = process.env.MISTRAL_STT_MODEL || "voxtral-mini-latest";

export const mistralEnabled = () => !!KEY;

const CATS = CATEGORY_RULES.map(([c]) => c);

const SYSTEM = `You extract structured data from emergency radio reports for a civil-protection map.
Return ONLY a JSON object:
{"category": one of ${JSON.stringify(CATS)},
 "severity": "low"|"moderate"|"high"|"critical",
 "relation": "between"|"toward"|"near"|"at"|"along"|"none",
 "places": [{"text": exact substring of the report naming a place, "kind": "named"|"generic", "road": boolean}],
 "hedged": boolean (reporter unsure of location),
 "translation_en": English translation if the report is not in English, else null}
"generic" = unnamed references like "the central hospital"; "named" = proper names like "Gare d'Austerlitz".`;

export async function mistralExtract(
  transcript: string,
  language: string,
): Promise<{ extraction: Partial<Extraction>; translation?: string } | null> {
  if (!KEY) return null;
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: `Language: ${language}\nReport: ${transcript}` },
      ],
    }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Mistral ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { choices: { message: { content: string } }[] };
  const j = JSON.parse(body.choices[0].message.content) as {
    category?: string;
    severity?: Severity;
    relation?: Relation;
    hedged?: boolean;
    translation_en?: string | null;
    places?: { text: string; kind: "named" | "generic"; road?: boolean }[];
  };

  const places: PlaceCandidate[] = [];
  const lower = transcript.toLowerCase();
  for (const p of j.places ?? []) {
    const idx = lower.indexOf(p.text.toLowerCase());
    if (idx < 0) continue;
    places.push({
      text: transcript.slice(idx, idx + p.text.length),
      start: idx,
      end: idx + p.text.length,
      kind: p.kind === "generic" ? "generic" : "named",
      query: p.kind === "generic" ? p.text.replace(/^(the|a|an|le|la|der|die|das)\s+/i, "") : p.text,
      roadLike: !!p.road,
    });
  }
  const category = CATS.includes(j.category as EventCategory) ? (j.category as EventCategory) : undefined;
  return {
    extraction: {
      ...(category ? { category, intentKnown: true } : {}),
      ...(j.severity ? { severity: j.severity } : {}),
      ...(j.relation ? { relation: j.relation } : {}),
      ...(typeof j.hedged === "boolean" ? { hedged: j.hedged } : {}),
      ...(places.length ? { places } : {}),
    },
    translation: j.translation_en ?? undefined,
  };
}

export async function voxtralTranscribe(audio: Blob, language?: string): Promise<string | null> {
  if (!KEY) return null;
  const fd = new FormData();
  fd.append("file", audio, "report.webm");
  fd.append("model", STT_MODEL);
  if (language) fd.append("language", language.slice(0, 2));
  const res = await fetch(`${BASE}/audio/transcriptions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}` },
    body: fd,
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Voxtral ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = (await res.json()) as { text?: string };
  return j.text?.trim() ?? "";
}
