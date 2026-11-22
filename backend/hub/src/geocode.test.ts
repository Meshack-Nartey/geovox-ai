import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlaceCandidate } from "./lib/pipeline/extract";
import type { NominatimPlace } from "./server/osm";
import { rankPlaces } from "./server/pipeline";

const place = (name: string, category: string, type: string, addresstype: string, importance = 0.5): NominatimPlace => ({
  place_id: 1, osm_type: "relation", osm_id: 1, lat: "48.85", lon: "2.35", category, type, addresstype, name,
  display_name: name, importance, boundingbox: ["0", "1", "0", "1"],
});
const cand = (query: string): PlaceCandidate => ({ text: query, start: 0, end: query.length, kind: "named", query, roadLike: false }) as PlaceCandidate;

test("a named city filed as a boundary is kept (\"route to Paris\")", () => {
  const ranked = rankPlaces([place("Paris", "boundary", "administrative", "city", 0.9), place("Paris", "boundary", "administrative", "suburb")], cand("Paris"));
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].addresstype, "city");
});

test("a named country is kept (\"take me to Belgium\")", () => {
  assert.equal(rankPlaces([place("Belgium", "boundary", "administrative", "country", 0.9)], cand("Belgium")).length, 1);
});

test("other admin areas are still dropped", () => {
  assert.equal(rankPlaces([place("Hauts-de-Seine", "boundary", "administrative", "county")], cand("Hauts-de-Seine")).length, 0);
  assert.equal(rankPlaces([place("Paris", "boundary", "administrative", "city")], cand("Gare du Nord")).length, 0);
});
