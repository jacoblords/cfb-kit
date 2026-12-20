// engine/fanscore.js is a copy of Gameday Stakes' score.js, tested there. These check only what
// cfb-kit's MCP server relies on, against the fixture data.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const F = require("../engine/fanscore.js");
const DATA = require("./fixtures/stakes/data.json");
const id = (ab) => DATA.teams.find((t) => t.abbr === ab).id;

test("rankAt / recordAt: a past game shows the rank carried in and the record it left", () => {
  const I = F.index(DATA);
  const g = DATA.games.find((x) => x.id === "401856634"); // ECU at Alabama, week 1
  assert.equal(F.rankAt(I, id("ALA"), g), 13);
  assert.deepEqual(F.recordAt(I, id("ALA"), g), [1, 0]);
  assert.deepEqual(F.recordAt(I, id("ECU"), g), [0, 1]);
});

test("rankAt falls back to today's rank without poll history; hindsight still speaks", () => {
  const { history, ...rest } = DATA;
  assert.ok(history, "the fixture carries history");
  const I = F.index(rest);
  const g = rest.games.find((x) => x.id === "401856634");
  assert.equal(F.rankAt(I, id("ALA"), g), I.teams.get(id("ALA")).rank || null);
  assert.ok(F.hindsight(I, g).every((h) => h.key !== "poll"));
  assert.ok(F.hindsight(I, rest.games.find((x) => x.id === "401858423")).some((h) => h.key === "upset"));
});

test("hindsight: nothing before the final", () => {
  const I = F.index(DATA);
  const g = DATA.games.find((x) => !x.done && !x.canceled);
  assert.deepEqual(F.hindsight(I, g), []);
});
