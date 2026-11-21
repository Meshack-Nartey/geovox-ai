import assert from "node:assert/strict";
import { test } from "node:test";
import { whisperPrompt, WHISPER_PROMPT_MAX_CALLSIGNS, WHISPER_PROMPT_MAX_CHARS } from "./server/vocab";

const places = Array.from({ length: 40 }, (_, i) => `Place-Number-${i}`);
const callsigns = Array.from({ length: 20 }, (_, i) => `UNIT-${i}`);

test("hint stays short however many callsigns and places there are", () => {
  const p = whisperPrompt(callsigns, places)!;
  assert.ok(p.length <= WHISPER_PROMPT_MAX_CHARS, `${p.length} chars`);
  assert.equal((p.match(/UNIT-/g) ?? []).length, WHISPER_PROMPT_MAX_CALLSIGNS);
});

test("hint reads like a sentence: units first, then nearby places", () => {
  assert.equal(
    whisperPrompt(["BRAVO-4", "ALPHA-2"], ["Gare de Lyon", "Lille-Flandres"]),
    "Radio report. Units: BRAVO-4, ALPHA-2. Nearby: Gare de Lyon, Lille-Flandres.",
  );
});

test("duplicates are removed and an empty hint is not sent", () => {
  assert.equal(whisperPrompt(["BRAVO-4", "BRAVO-4"], []), "Radio report. Units: BRAVO-4.");
  assert.equal(whisperPrompt([], []), undefined);
});
