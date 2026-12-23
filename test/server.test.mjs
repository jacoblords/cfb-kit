// End to end over stdio, against the fixtures (no network): a Big 12 page from 2026-11-09 with
// 24 games left, and a Gameday Stakes file from late November for team lookups and scoring.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = new URL(".", import.meta.url).pathname;
async function connect(args = []) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [new URL("../mcp/server.mjs", import.meta.url).pathname, ...args],
    env: { ...process.env, CFB_KIT_TITLEPATHS: here + "fixtures/tp", CFB_KIT_STAKES: here + "fixtures/stakes" },
  });
  const client = new Client({ name: "test", version: "0" });
  await client.connect(transport);
  return client;
}
const call = async (c, name, args) => {
  const r = await c.callTool({ name, arguments: args });
  return { error: r.isError, body: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) };
};

test("lists derived and ESPN tools; --no-espn drops ESPN's", async () => {
  const c = await connect();
  const names = (await c.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(names, ["game_summary", "homer_case", "odds_moves", "playoff_field", "rankings", "root_for", "scoreboard", "team", "team_schedule", "tiebreak", "title_odds", "top_games", "what_if"]);
  await c.close();
  const off = await connect(["--no-espn"]);
  const offNames = (await off.listTools()).tools.map((t) => t.name);
  assert.ok(!offNames.includes("scoreboard") && offNames.includes("title_odds"));
  await off.close();
});

test("title odds and what-ifs, exact once few enough games are left", async () => {
  const c = await connect(["--no-espn"]);
  const o = await call(c, "title_odds", { team: "Cougars" }); // ambiguous: BYU, Houston, ...
  assert.ok(o.error && /could be/.test(o.body));
  const byu = (await call(c, "title_odds", { team: "BYU" })).body;
  assert.equal(byu.league, "Big 12");
  assert.ok(byu.titleGameOdds > 5 && byu.titleGameOdds < 40);
  assert.ok(byu.gamesThatMatter.length > 3);

  const one = (await call(c, "what_if", { results: [{ winner: "Baylor", loser: "BYU" }], team: "BYU" })).body;
  assert.deepEqual(one.assuming, ["BAY beats BYU (2026-11-14)"]);
  assert.match(one.basis.after, /simulated/); // 23 games left: too many to enumerate here
  assert.ok(one.focus.titleGameOdds < byu.titleGameOdds / 4);

  const five = (await call(c, "what_if", { results: ["Utah", "BYU", "Houston", "Arizona", "Texas Tech"].map((winner) => ({ winner })) })).body;
  assert.match(five.basis.after, /exact, over all 524,288 finishes/);
  const sum = five.titleGameOdds.reduce((s, t) => s + t.after, 0);
  assert.ok(Math.abs(sum - 200) < 0.5, `two title-game spots: ${sum}`);
  await c.close();
});

test("tiebreak explains the steps", async () => {
  const c = await connect(["--no-espn"]);
  const t = (await call(c, "tiebreak", { team: "Utah" })).body;
  assert.equal(t.titleGame.length, 2);
  assert.equal(t.standings.length, 16);
  assert.ok(t.tiebreaks.every((s) => /^[a-g]\. /.test(s.step)));
  assert.equal(t.rulesInOrder[0], "a. Head-to-head");
  await c.close();
});

test("root for, odds moves, playoff field, top games", async () => {
  const c = await connect(["--no-espn"]);
  const r = (await call(c, "root_for", { team: "utah", week: 13, limit: 5 })).body;
  assert.equal(r.games[0].yourGame, true);
  assert.ok(r.games.slice(1).every((g) => g.rootFor && g.stars >= 1 && g.signals.length));
  const m = (await call(c, "odds_moves", { team: "Utah", week: 14 })).body;
  assert.ok(m.playoffField.some((s) => s.team === "TTU"));
  const f = (await call(c, "playoff_field", { team: "BYU" })).body;
  assert.equal(f.ifFavoritesWin.length, 12);
  assert.ok(f.yourTeam && f.yourTeam.inOdds > 0);
  const top = (await call(c, "top_games", { week: 13, filter: "big12", limit: 3 })).body;
  assert.equal(top.games.length, 3);
  await c.close();
});

test("odds moves: a final says what it meant, with each team's rank going in and record after", async () => {
  const c = await connect(["--no-espn"]);
  // Week 1, read in week 13: Alabama was No. 13 going in and 1-0 after, not today's rank and record.
  const a = (await call(c, "odds_moves", { game: "401856634" })).body;
  assert.deepEqual(a.home, { team: "ALA", rank: 13, record: "1-0" });
  assert.deepEqual(a.away, { team: "ECU", record: "0-1" });
  assert.deepEqual(a.inHindsight, [{ kind: "poll", what: "Alabama rose from No. 13 to No. 12 in the AP poll, inside the top 12" }]);
  const kinds = async (id) => (await call(c, "odds_moves", { game: id })).body.inHindsight.map((h) => h.kind);
  assert.ok((await kinds("401858423")).includes("upset")); // UMass at Rutgers
  assert.ok((await kinds("401856811")).includes("record")); // Houston's first loss
  assert.ok((await kinds("401858526")).includes("title")); // Title Paths' recorded Big Ten odds
  // A game still to come says nothing in hindsight.
  const m = (await call(c, "odds_moves", { team: "Utah", week: 14 })).body;
  assert.equal(m.inHindsight, undefined);
  await c.close();
});

test("odds: ESPN's where posted, else the estimate, marked oddsEstimated", async () => {
  const c = await connect(["--no-espn"]);
  const est = (await call(c, "odds_moves", { game: "401869546" })).body; // no ESPN odds yet
  assert.equal(est.oddsEstimated, true);
  assert.ok(est.homeWinOdds > 0 && est.homeWinOdds < 100);
  const r = (await call(c, "root_for", { team: "utah", week: 13, limit: 5 })).body;
  assert.ok(r.games.every((g) => g.homeWinOdds != null));
  const espn = r.games.find((g) => !g.oddsEstimated);
  assert.ok(espn, "games with ESPN's odds aren't marked");
  await c.close();
});

test("homer case: real chains both ways, common opponents, head to head", async () => {
  const c = await connect(["--no-espn"]);
  const h = (await call(c, "homer_case", { team: "Utah", opponent: "Georgia" })).body;
  assert.equal(h.transitive.shortestLinks, 5);
  const first = h.transitive.best[0];
  assert.equal(first.kind, "shortest");
  assert.equal(first.chain[0].winner, "Utah");
  assert.equal(first.chain.at(-1).loser, "Georgia");
  // A chain: each loser is the next link's winner.
  first.chain.slice(1).forEach((l, i) => assert.equal(l.winner, first.chain[i].loser));
  assert.match(h.rebuttal.note, /can't build a chain/);

  // A long way round still counts, and the rebuttal comes back short.
  const k = (await call(c, "homer_case", { team: "Kent State", opponent: "Georgia" })).body;
  assert.equal(k.transitive.shortestLinks, 10);
  assert.equal(k.rebuttal.shortestLinks, 2);

  // Rivals: the one-link chain is the game itself; only flattering common opponents are quoted.
  const u = (await call(c, "homer_case", { team: "Utah", opponent: "BYU" })).body;
  assert.deepEqual(u.headToHead, ["Utah won by 8"]);
  assert.equal(u.transitive.shortestLinks, 1);
  assert.ok(u.commonOpponents.quoted.length && u.commonOpponents.quoted.every((r) => r.gap > 0));
  assert.ok(u.commonOpponents.leftOut > 0);
  const b = (await call(c, "homer_case", { team: "BYU", opponent: "Utah" })).body;
  assert.ok(b.transitive.none);

  // Splits, models and excuses: only what flatters, with what was left out counted.
  const g = (await call(c, "homer_case", { team: "Georgia", opponent: "Utah" })).body;
  assert.ok(g.splits.quoted.length > 0 && g.splits.quoted.length <= 6);
  assert.ok(g.splits.quoted.every((s) => s.strength > 0 && s.games.every((n) => n >= 2)));
  assert.equal(new Set(g.splits.quoted.map((s) => s.split)).size, g.splits.quoted.length, "one stat per split");
  assert.ok(g.splits.compared > g.splits.quoted.length && g.splits.leftOut > 0);
  assert.ok(g.models.quoted.some((m) => m.model === "ESPN FPI"));
  assert.ok(!h.models.quoted.some((m) => m.model === "ESPN FPI"), "Utah's FPI trails, so Utah's homer skips it");
  assert.match(g.excuses[0], /^Throw out the Auburn game/);
  assert.match(g.excuses.join(" "), /combined 3 points/);

  assert.ok((await call(c, "homer_case", { team: "Utah", opponent: "Utes" })).error);
  await c.close();
});
