#!/usr/bin/env node
// cfb-kit's MCP server, over stdio. Two kinds of tools:
//  - derived (always on): title odds, what-ifs and tiebreakers from Title Paths' engine; who to
//    root for, odds moves and the playoff field from Gameday Stakes' scoring. They read the
//    files those sites publish and compute here.
//  - espn (on unless --no-espn or CFB_KIT_NO_ESPN=1): scores, game summaries with the
//    win-probability and score track, rankings and schedules, straight from ESPN's public API.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFileSync } from "node:fs";
import * as D from "./derived.mjs";
import * as E from "./espn.mjs";
import { homerCase } from "./homer.mjs";
import { stakes, findTeam } from "./data.mjs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const espnOn = !process.argv.includes("--no-espn") && !/^(1|true|yes)$/i.test(process.env.CFB_KIT_NO_ESPN || "");

const server = new McpServer(
  { name: "cfb-kit", version },
  {
    instructions:
      "College football: conference title odds under each league's official tiebreakers (Big 12, SEC, ACC, Big Ten, Pac-12), what-ifs, tiebreak explanations, who a fan should root for this week and why, what each game does to title and playoff odds, and the projected 12-team playoff field." +
      (espnOn ? " Also live scores, game summaries with win-probability charts, rankings and schedules from ESPN." : "") +
      " Teams can be named loosely (\"Utah\", \"Utes\", \"UTAH\"). Odds are percentages. Say whether a number is exact or simulated or estimated, as each result does.",
  }
);

// homeWinOdds, wherever a Gameday Stakes tool gives it.
const ODDS_NOTE = " A game's homeWinOdds are ESPN's where it has posted them; otherwise Gameday Stakes' estimate of what ESPN would say (FPI, site, rest, travel), marked oddsEstimated.";
const team = z.string().describe('A team: name, school, mascot, abbreviation or ESPN id ("Utah", "Utes", "UTAH", "254")');
const week = z.number().int().min(1).max(20).optional().describe("Season week; defaults to the current one");
const resultList = z
  .array(z.object({ winner: team, loser: team.optional().describe("Opponent, when the winner has more than one game left") }))
  .describe("Results to assume, e.g. [{winner: 'Utah', loser: 'BYU'}]");
const leagueArg = z.string().optional().describe("big12, sec, acc, big10 or pac12");

function tool(name, description, shape, fn) {
  server.registerTool(name, { description, inputSchema: shape, annotations: { readOnlyHint: true, openWorldHint: true } }, async (args) => {
    try {
      return { content: [{ type: "text", text: JSON.stringify(await fn(args), null, 1) }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e.message || String(e) }] };
    }
  });
}

// ---------- derived ----------
tool("title_odds", "A team's odds of reaching its conference title game under the official tiebreakers: exact when few games are left, with clinched/eliminated proofs, the games that move its odds (odds either way), its likeliest path, and a set of results that guarantees it a spot.", { team }, D.titleOdds);

tool("what_if", "Title-game odds for a whole league if certain results happen, before vs. after, computed exactly when few enough games remain (else simulated). Optionally focus on one team for its path under those results.", { results: resultList, team: team.optional().describe("Team to focus on"), league: leagueArg }, D.whatIf);

tool("tiebreak", "Final conference standings and the exact tiebreaker steps that decide the title game, assuming the given results and favorites winning every other remaining game. Shows each tie, the step that broke it, and the numbers behind it.", { league: leagueArg, team: team.optional().describe("Or a team, for its league"), results: resultList.optional() }, D.tiebreak);

tool("root_for", "Who a fan of a team should root for in each game this week, how much it matters (0-5 stars), and why: conference race, rankings, résumé, conference reputation and rivals, each signal with its own reason. Includes the team's own game and a one-line headline." + ODDS_NOTE, { team, week, limit: z.number().int().min(1).max(60).optional() }, D.rootFor);

tool("odds_moves", "What one game does to everyone's odds: title-game odds either way (or before/after once final), the playoff lines it could push a ranked team across, and on title weekend each team's playoff odds either way. Once final, what it turned out to mean (inHindsight): real poll moves, title odds clinched or lost, upsets, unbeaten runs kept or ended, and for an older game how the teams have done since. Each team carries the rank it took into the game and the record the game left it with." + ODDS_NOTE, { game: z.string().optional().describe("ESPN game id"), team: team.optional().describe("Or a team, for its game that week"), week }, D.oddsMoves);

tool("playoff_field", "The projected 12-team playoff field on conference title weekend: the bracket if favorites win, the first four out, every team's odds of getting in and of a bye, and what each title game swings. With a team, its odds and who to root for." + ODDS_NOTE, { week, team: team.optional() }, D.playoffField);

tool("top_games", "The week's games ranked by what they can change for the season (title races and playoff lines) times drama, for no team in particular. Filter by top25 or a conference." + ODDS_NOTE, { week, filter: z.string().optional().describe('"all", "top25" or a conference'), limit: z.number().int().min(1).max(100).optional() }, D.topGames);

tool("team", "Who a team is: record, conference, ranking, FPI, Strength of Record, colors and logo, and a short description.", { team }, D.team);

tool("homer_case", "Every argument a homer could make that one team beats another, from this season's real results only: transitive win chains (we beat A, who beat B, who beat you), picked as the shortest, the one through the worst team, and the one with the biggest total margin; common opponents where we did better; cherry-picked splits (last 3, on the road, vs ranked, one-score games...) where we lead; whichever rankings and models (CFP, AP, peak and preseason AP, FPI, SOR) favor us; the losses explained away; head to head; and the other fan's rebuttal chain. Each section counts what it left out. Every result is real; the selection is one-sided on purpose, so present it as a homer's case, not a prediction.", { team, opponent: team.describe("The team being argued against") }, homerCase);

// ---------- espn ----------
if (espnOn) {
  tool("scoreboard", "Scores and schedule for a week from ESPN: status, score, ranks, TV, line, and for games under way the down and distance and last play. All FBS by default.", { week, conference: z.string().optional().describe("A conference (big12, sec, acc, big10, pac12, american, mwc, ...) or fbs (default)"), season: z.number().int().optional(), postseason: z.boolean().optional().describe("Bowls and playoff") }, E.scoreboard);

  tool("game_summary", "One game in depth from ESPN: status and score, ESPN's in-game win probability over time, the score at every change (to line up with the chart), scoring plays, and stat leaders.", { id: z.string().describe("ESPN game id (from scoreboard or other tools)"), chartPoints: z.number().int().min(10).max(400).optional() }, E.gameSummary);

  tool("rankings", "The current polls from ESPN: CFP (once it starts), AP and coaches, with records and movement.", { season: z.number().int().optional() }, E.rankings);

  tool("team_schedule", "A team's full schedule and results from ESPN.", { team, season: z.number().int().optional() }, async (a) => {
    const t = findTeam(await stakes(), a.team);
    return E.teamSchedule({ team: t.id, season: a.season });
  });
}

await server.connect(new StdioServerTransport());
