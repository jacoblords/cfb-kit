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

// ESPN hasn't posted odds for these two week 14-15 games, so pHome is the estimate. The fixture
// carries loc ([lat, lon]) for just these four teams and the neutral game's site.
const game = (D, gid) => D.games.find((x) => x.id === gid);
const noLoc = (D) => ({ ...D, teams: D.teams.map(({ loc, ...t }) => t), games: D.games.map(({ loc, ...g }) => g) });

test("estimate: pHome falls back to it when ESPN has no odds, and ESPN's own odds still win", () => {
  const I = F.index(DATA);
  const g = game(DATA, "401869546"); // Louisiana Tech at Georgia Southern
  assert.equal(g.pHome, null);
  assert.equal(F.pHome(I, g), F.estimate(I, g));
  assert.equal(F.pHome(I, { ...g, pHome: 0.31 }), 0.31);
});

test("estimate: travel counts when teams have loc, and is left out without it", () => {
  const g = game(DATA, "401869546"); // Ruston to Statesboro: the road team travels ~650 miles
  const withLoc = F.estimate(F.index(DATA), g), without = F.estimate(F.index(noLoc(DATA)), game(noLoc(DATA), g.id));
  assert.ok(withLoc > 0 && withLoc < 1 && without > 0 && without < 1);
  assert.ok(withLoc > without, `travel should help the home team: ${withLoc} vs ${without}`);

  // A neutral site: travel measured to the game's loc. West Point is nearer than Annapolis.
  const n = game(DATA, "401862844"); // Navy vs Army
  assert.ok(n.neutral && n.loc);
  const nWith = F.estimate(F.index(DATA), n), nWithout = F.estimate(F.index(noLoc(DATA)), game(noLoc(DATA), n.id));
  assert.ok(nWith > nWithout, `Army travels less: ${nWith} vs ${nWithout}`);
});
