/**
 * Voice command understanding for the hub.
 *  - finds registered callsigns in a transcript, tolerant to how speech engines write them
 *    ("BRAVO-4", "Bravo 4", "bravo four", "Bravo-four")
 *  - detects navigation commands ("go to …", "send BRAVO-4 to …", "navigate to …", "allez à …")
 */
import type { Person } from "@geovox/shared/hub-protocol";

const NUMBER_WORDS: Record<string, string> = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", niner: "9",
  ten: "10", eleven: "11", twelve: "12", un: "1", une: "1", deux: "2", trois: "3", quatre: "4", cinq: "5", sept: "7", huit: "8", neuf: "9",
  eins: "1", zwei: "2", drei: "3", vier: "4", fünf: "5", sechs: "6", sieben: "7", acht: "8", neun: "9",
};

/**
 * Words speech engines write for spoken digits ("Bravo for", "Alpha too", radio "tree"/"fife").
 * Only trusted *inside* a callsign, right after its letters — never on their own.
 */
const DIGIT_HOMOPHONES: Record<string, string> = {
  for: "4", fore: "4", to: "2", too: "2", won: "1", ate: "8", tree: "3", fife: "5", nein: "9",
};

interface Tok {
  norm: string;
  /** digit this word may stand for inside a callsign (homophone) */
  alt?: string;
  start: number;
  end: number;
}

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  for (const m of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const raw = m[0].toLowerCase();
    // split letter/digit boundaries: "bravo4" → "bravo", "4"
    let off = 0;
    for (const part of raw.match(/\p{L}+|\p{N}+/gu) ?? []) {
      const start = m.index! + raw.indexOf(part, off);
      off = start - m.index! + part.length;
      out.push({ norm: NUMBER_WORDS[part] ?? part, alt: DIGIT_HOMOPHONES[part], start, end: start + part.length });
    }
  }
  return out;
}

const callsignTokens = (c: string) => tokenize(c).map((t) => t.norm);

export interface Mention {
  person: Person;
  start: number;
  end: number;
}

/** Every registered callsign mentioned in the transcript, in order. */
export function findCallsigns(text: string, personnel: Person[]): Mention[] {
  const toks = tokenize(text);
  const found: Mention[] = [];
  for (const p of personnel) {
    const want = callsignTokens(p.callsign);
    if (!want.length) continue;
    for (let i = 0; i + want.length <= toks.length; i++) {
      // a homophone may stand in for a digit, but only after the callsign's first word
      if (want.every((w, k) => toks[i + k].norm === w || (k > 0 && /^\d+$/.test(w) && toks[i + k].alt === w))) {
        found.push({ person: p, start: toks[i].start, end: toks[i + want.length - 1].end });
      }
    }
  }
  return found.sort((a, b) => a.start - b.start).filter((m, i, arr) => i === 0 || m.start >= arr[i - 1].end);
}

const COMMAND_RE = [
  // imperative verb … destination preposition (bare "a"/"get"/"report" excluded: too many false positives)
  /\b(go|proceed|head|move|navigate|drive|walk|respond|redirect|reroute|return|dispatch|send|deploy|route|rally|regroup|reposition)\b[^.?!]{0,60}?\b(to|towards?|into|à|au|aux|vers|zu|zum|zur|nach)\b/i,
  /\b(navigate|directions|route me|take me|bring me|get me|guide me|itin[ée]raire|allez|rendez[- ]vous|dirigez[- ]vous|rejoignez|fahren sie|gehen sie|begeben sie sich)\b/i,
];

export interface Command {
  isCommand: boolean;
  /** "send / dispatch / deploy / redirect …" — directing someone else (an operator action) */
  dispatchVerb: boolean;
  /** explicit assignee (callsign mentioned), else null → the speaker */
  assignee: Person | null;
  profile: "driving" | "foot";
  /** callsign ranges to mask out of geocoding */
  mask: [number, number][];
}

export function parseCommand(text: string, speaker: Person, personnel: Person[]): Command {
  const mentions = findCallsigns(text, personnel);
  const isCommand = COMMAND_RE.some((re) => re.test(text));
  // "This is BRAVO-4, heading to …" names the speaker; "Send ALPHA-2 to …" names someone else.
  const other = mentions.find((m) => m.person.id !== speaker.id)?.person ?? null;
  return {
    isCommand,
    dispatchVerb: /\b(send|dispatch|deploy|redirect|reroute|assign|envoyez|schicken sie)\b/i.test(text),
    assignee: other,
    profile: /\b(on foot|walk|walking|à pied|a pied|zu fu(ß|ss))\b/i.test(text) ? "foot" : "driving",
    mask: mentions.map((m) => [m.start, m.end]),
  };
}
