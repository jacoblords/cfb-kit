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
  assert.deepEqual(names, ["game_summary", "odds_moves", "playoff_field", "rankings", "root_for", "scoreboard", "team", "team_schedule", "tiebreak", "title_odds", "top_games", "what_if"]);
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
