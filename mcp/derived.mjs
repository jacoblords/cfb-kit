// The derived tools: what the engines say, never raw feeds. Title Paths' tiebreaker engine
// (engine/engine.js, engine/exact.js) for title odds, what-ifs and tiebreaks; Gameday Stakes'
// scoring (engine/fanscore.js) for who to root for, odds moves and the playoff field.
import { createRequire } from "node:module";
import { stakes, league, leagueKey, findTeam, LEAGUES, LEAGUE_BY_CONF } from "./data.mjs";

const require = createRequire(import.meta.url);
const B = require("../engine/engine.js");
const X = require("../engine/exact.js");
const F = require("../engine/fanscore.js");
const RIVALS = require("../engine/rivals.json");

const EXACT_MAX_GAMES = 22; // 2^22 finishes: a few seconds; each game more doubles it
const EXACT_BUDGET_SEC = 20;

export const pct = (p) => (p == null ? null : Math.round(p * 1000) / 10);
const r1 = (x) => Math.round(x * 10) / 10;

// ---------- Title Paths: title-game odds under the official tiebreakers ----------

async function teamAndLeague(q) {
  const st = await stakes();
  const t = findTeam(st, q);
  const lk = LEAGUE_BY_CONF[t.conf];
  if (!lk) {
    const conf = (st.confs[t.conf] || {}).name || "its conference";
    throw new Error(`${t.name} plays in ${conf}; title odds cover ${Object.values(LEAGUES).map((l) => l[2]).join(", ")}.`);
  }
  return { st, t, lk, d: await league(lk) };
}

const label = (g) => `${g.awayName} at ${g.homeName}`;
const gameById = (d) => new Map(d.games.map((g) => [g.id, g]));

/** Odds for every team in a league's data: the published exact odds when they apply, else
 * exact.js run here when few enough games are left, else the engine's simulation. One shape:
 * { basis, finishes|nSims, gameIds, teams: {id: {p, first, clinched, eliminated, pWinOut,
 * games: [{pH, pA, needH, needA}], best: {mask, prob}, need}} } */
function odds(d, { published = true, focus = null } = {}) {
  const ex = d.exact;
  if (published && ex && !ex.skipped && ex.teams) {
    return { basis: "exact", finishes: ex.finishes, gameIds: ex.gameIds, teams: Object.fromEntries(ex.teams.map((t) => [t.id, t])) };
  }
  const ctx = B.build(d);
  if (ctx.pending.length <= EXACT_MAX_GAMES) {
    const sol = X.solve(d, { budgetSec: EXACT_BUDGET_SEC });
    if (!sol.skipped && sol.teams) return { basis: "exact", finishes: sol.finishes, gameIds: sol.gameIds, teams: Object.fromEntries(sol.teams.map((t) => [t.id, t])) };
  }
  // Simulation: B.totals gives each team's count overall and split by each game's result.
  const sims = B.mainSims(ctx, []);
  const tot = B.totals(ctx, sims);
  const P = ctx.pending, N = ctx.N;
  const teams = {};
  ctx.teams.forEach((t, i) => {
    teams[t.id] = {
      id: t.id,
      p: tot.appear[i] / tot.nSims,
      first: tot.first[i] / tot.nSims,
      games: P.map((_, k) => {
        const nH = tot.cond.n[k * 2 + 1], nA = tot.cond.n[k * 2];
        return { pH: nH ? tot.cond.appear[(k * 2 + 1) * N + i] / nH : null, pA: nA ? tot.cond.appear[k * 2 * N + i] / nA : null };
      }),
    };
  });
  if (focus != null && ctx.idx[focus] !== undefined) {
    const a = B.analyze(ctx, sims, ctx.idx[focus], []);
    Object.assign(teams[focus], { p: a.p, pWinOut: a.pWinOut, best: a.path, need: a.need ? { games: a.need.games, homeWins: a.need.homeWins, prob: a.need.prob } : null });
  }
  return { basis: "simulated", nSims: tot.nSims, gameIds: P.map((g) => g.id), teams };
}

const basisText = (o) => (o.basis === "exact" ? `exact, over all ${o.finishes.toLocaleString("en-US")} finishes` : `simulated, ${o.nSims.toLocaleString("en-US")} runs (typically within half a point)`);

/** Results ("UTAH beats TTU") for a mask over gameIds; only the bits in `which` when given. */
function results(d, gameIds, homeWins, which = null) {
  const by = gameById(d);
  return gameIds.flatMap((gid, k) => {
    if (which != null && !((which >>> k) & 1)) return [];
    const g = by.get(gid);
    if (!g) return [];
    const hw = (homeWins >>> k) & 1;
    return [`${hw ? g.homeName : g.awayName} beats ${hw ? g.awayName : g.homeName}`];
  });
}

function teamOdds(d, o, tid) {
  const t = o.teams[tid];
  if (!t) return null;
  const by = gameById(d);
  const games = o.gameIds
    .map((gid, k) => ({ g: by.get(gid), s: t.games && t.games[k] }))
    .filter(({ g, s }) => g && s && s.pH != null && s.pA != null && Math.abs(s.pH - s.pA) >= 0.005)
    .map(({ g, s }) => ({
      game: label(g), id: g.id, kickoff: g.date,
      ifHomeWins: pct(s.pH), ifAwayWins: pct(s.pA),
      ...(s.needH ? { mustHave: `${g.homeName} win` } : s.needA ? { mustHave: `${g.awayName} win` } : {}),
    }))
    .sort((a, b) => Math.abs(b.ifHomeWins - b.ifAwayWins) - Math.abs(a.ifHomeWins - a.ifAwayWins));
  const out = {
    titleGameOdds: pct(t.p),
    firstPlaceOdds: pct(t.first),
    ...(t.clinched ? { clinched: true } : {}),
    ...(t.eliminated ? { eliminated: true } : {}),
    ...(t.pWinOut != null ? { ifWinsOut: pct(t.pWinOut) } : {}),
    ...(t.winOutGuaranteed ? { winOutAndIn: true } : {}),
    gamesThatMatter: games,
  };
  if (t.best && !t.clinched && !t.eliminated) out.likeliestPath = { odds: pct(t.best.prob), results: results(d, o.gameIds, t.best.mask, games.length ? maskOf(o.gameIds, games) : null) };
  if (t.need) out.guaranteedPath = { odds: pct(t.need.prob), results: results(d, o.gameIds, t.need.homeWins, t.need.games), note: "These results put the team in however every other game goes." };
  return out;
}

const maskOf = (gameIds, games) => games.reduce((m, g) => (m | (1 << gameIds.indexOf(g.id))) >>> 0, 0);

export async function titleOdds({ team }) {
  const { t, lk, d } = await teamAndLeague(team);
  const o = odds(d, { focus: t.id });
  return {
    team: t.name, league: LEAGUES[lk][2], basis: basisText(o), asOf: d.fetchedAt,
    ...teamOdds(d, o, t.id),
    more: `https://titlepaths.com/${LEAGUES[lk][0]}`,
  };
}

/** Copies a league's data with results fixed. results: [{winner, loser?}] by any team name. */
async function applyResults(d, st, list) {
  const copy = structuredClone(d);
  delete copy.exact;
  delete copy.sim;
  const applied = [];
  for (const r of list || []) {
    const w = findTeam(st, r.winner).id;
    const l = r.loser ? findTeam(st, r.loser).id : null;
    const g = copy.games
      .filter((g) => !g.completed && !g.canceled && (g.home === w || g.away === w) && (!l || g.home === l || g.away === l))
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    if (!g) throw new Error(`No unplayed ${(LEAGUES[copy.league] || [, , "conference"])[2]} game for ${r.winner}${r.loser ? ` against ${r.loser}` : ""}.`);
    g.completed = true;
    g.winner = w;
    applied.push(`${w === g.home ? g.homeName : g.awayName} beats ${w === g.home ? g.awayName : g.homeName} (${g.date.slice(0, 10)})`);
  }
  return { copy, applied };
}

export async function whatIf({ results: list, team, league: lq }) {
  const st = await stakes();
  const first = list && list[0] ? findTeam(st, list[0].winner) : null;
  const lk = lq ? leagueKey(lq) : team ? LEAGUE_BY_CONF[findTeam(st, team).conf] : first && LEAGUE_BY_CONF[first.conf];
  if (!lk) throw new Error("Couldn't tell which league; pass league (big12, sec, acc, big10, pac12).");
  const d = await league(lk);
  const focus = team ? findTeam(st, team).id : null;
  const { copy, applied } = await applyResults(d, st, list);
  const before = odds(d);
  const after = odds(copy, { published: false, focus });
  const moves = d.teams
    .map((t) => ({ team: t.abbr, before: pct(before.teams[t.id] && before.teams[t.id].p), after: pct(after.teams[t.id] && after.teams[t.id].p) }))
    .filter((m) => m.before !== m.after || m.after > 0)
    .map((m) => ({ ...m, change: m.before == null || m.after == null ? null : r1(m.after - m.before) }))
    .sort((a, b) => b.after - a.after);
  return {
    league: LEAGUES[lk][2], assuming: applied,
    basis: { before: basisText(before), after: basisText(after) },
    titleGameOdds: moves,
    ...(focus ? { focus: { team: findTeam(st, team).name, ...teamOdds(copy, after, focus) } } : {}),
    note: "Scores of hypothetical results aren't known, so a league whose tiebreaker uses scoring margin (the SEC) counts only real games' margins.",
  };
}

export async function tiebreak({ league: lq, team, results: list }) {
  const st = await stakes();
  const lk = lq ? leagueKey(lq) : team ? LEAGUE_BY_CONF[findTeam(st, team).conf] : null;
  if (!lk) throw new Error("Pass league (big12, sec, acc, big10, pac12) or a team in one.");
  const d = await league(lk);
  const { copy, applied } = await applyResults(d, st, list);
  const ctx = B.build(copy);
  let mask = 0;
  const favorites = [];
  ctx.pending.forEach((g, i) => {
    const hw = g.pHome >= 0.5;
    if (hw) mask |= 1 << i;
    favorites.push(`${hw ? g.homeName : g.awayName} beats ${hw ? g.awayName : g.homeName}`);
  });
  const ex = B.explain(ctx, mask >>> 0);
  const ab = (i) => ctx.teams[i].abbr;
  const steps = ctx.rules.steps;
  return {
    league: LEAGUES[lk][2],
    assuming: { yourResults: applied, favoritesWinTheRest: favorites },
    standings: ex.groups.flatMap((grp) => grp.map((i) => ({ team: ab(i), conf: `${ex.st.CW[i]}-${ex.st.CL[i]}`, tiedWith: grp.length > 1 ? grp.filter((j) => j !== i).map(ab) : undefined }))),
    tiebreaks: ex.trace.map((s) => ({
      step: `${(ctx.rules.label || {})[s.step] || s.step}. ${B.STEP[s.step] || s.step}`,
      tied: s.tied.map(ab),
      decides: s.winner != null ? ab(s.winner) : null,
      ...(s.cut ? { cut: [].concat(s.cut).map(ab) } : {}),
      detail: s.detail,
    })),
    titleGame: ex.seeds.map(ab),
    rulesInOrder: steps.map((k) => `${(ctx.rules.label || {})[k] || k}. ${B.STEP[k]}`),
  };
}

// ---------- Gameday Stakes: who to root for, odds moves, the playoff field ----------

async function ix() {
  const st = await stakes();
  if (!st._ix) Object.defineProperty(st, "_ix", { value: F.index(st) });
  return st._ix;
}

const abbr = (I, id) => (I.teams.get(id) || {}).abbr || id;

function status(g) {
  if (g.canceled) return "canceled";
  if (g.done) return `Final: ${g.awayScore}-${g.homeScore}`;
  if (g.state === "in") return `${g.awayScore}-${g.homeScore}, ${g.clock || ""} Q${g.period || ""}`.trim();
  return null;
}

// A team as one game shows it. A finished or past game shows the rank the team carried into it
// (the last AP/CFP release before kickoff, from data.json's history) and the record the game
// left it with; a game still to come, today's. Records only for FBS teams that have played.
function sideOut(I, id, g) {
  const t = I.teams.get(id) || {}, rank = F.rankAt(I, id, g), r = F.recordAt(I, id, g);
  const fbs = t.conf && I.data.confs && I.data.confs[t.conf];
  return { team: abbr(I, id), ...(rank ? { rank } : {}), ...(fbs && r && r[0] + r[1] > 0 ? { record: `${r[0]}-${r[1]}` } : {}) };
}

function gameOut(I, g) {
  return {
    game: `${abbr(I, g.away)} at ${abbr(I, g.home)}`, id: g.id, kickoff: g.date,
    away: sideOut(I, g.away, g), home: sideOut(I, g.home, g),
    ...(g.tv ? { tv: g.tv } : {}), ...(g.spread ? { line: g.spread } : {}),
    ...(status(g) ? { status: status(g) } : {}),
    ...(g.note ? { note: g.note } : {}),
  };
}

// The home team's odds to show: ESPN's where it has posted them, else Gameday Stakes' estimate of
// what ESPN would say (FPI, site, rest and travel), marked so nobody takes it for ESPN's.
function oddsOut(I, g, p) {
  const q = p != null ? p : F.pHome(I, g);
  return { homeWinOdds: pct(q), ...(g.pHome == null && g.state !== "in" && q != null ? { oddsEstimated: true } : {}) };
}

const weekOr = (I, w) => (w == null ? I.data.week : Number(w));

export async function rootFor({ team, week, limit = 12 }) {
  const I = await ix();
  const t = findTeam(I.data, team);
  const wk = weekOr(I, week);
  const fan = { team: t.id, rivals: F.defaultRivals(I, RIVALS, t.id), weights: F.DEFAULT_WEIGHTS };
  const { rows, tally } = F.scoreWeek(I, fan, wk);
  const h = F.headline(I, fan, wk, rows);
  return {
    team: t.name, week: wk, headline: h,
    rivals: fan.rivals.map((id) => abbr(I, id)),
    ...(tally.won + tally.lost ? { soFar: `${tally.won} went your way, ${tally.lost} didn't` } : {}),
    games: rows.filter((r) => r.mine || r.stars >= 1).slice(0, limit).map((r) => ({
      ...gameOut(I, r.game),
      ...(r.mine ? { yourGame: true } : { rootFor: r.pick ? abbr(I, r.pick) : null, stars: r.stars }),
      ...oddsOut(I, r.game, r.pNow != null ? r.pNow : r.p),
      reason: r.reason,
      ...(r.split ? { split: r.split } : {}),
      ...(r.result ? { wentYourWay: r.result === "won" } : {}),
      signals: (r.signals || []).map((s) => ({ signal: s.label, toward: abbr(I, s.weighted > 0 ? r.game.home : r.game.away), stars: r1(Math.abs(s.stars)), why: s.text })),
    })),
    more: `https://gamedaystakes.com/#${t.abbr.toLowerCase()}`,
  };
}

function findGame(I, { game, team, week }) {
  if (game) {
    const g = I.data.games.find((x) => x.id === String(game));
    if (!g) throw new Error(`No game ${game} this season.`);
    return g;
  }
  if (!team) throw new Error("Pass a game id, or a team.");
  const t = findTeam(I.data, team);
  const wk = weekOr(I, week);
  const g = I.data.games.find((x) => x.week === wk && !x.canceled && (x.home === t.id || x.away === t.id));
  if (!g) throw new Error(`${t.name} has no game in week ${wk}.`);
  return g;
}

export async function oddsMoves(args) {
  const I = await ix();
  const g = findGame(I, args);
  const title = [];
  for (const race of Object.values(I.data.confOdds || {})) {
    const split = race.games && race.games[g.id];
    const moved = race.moved && race.moved[g.id];
    for (const [tid, v] of Object.entries(split || {})) {
      if (Math.abs(v[0] - v[1]) >= 0.005) title.push({ league: race.name, team: abbr(I, tid), [`if${abbr(I, g.home)}Wins`]: pct(v[0]), [`if${abbr(I, g.away)}Wins`]: pct(v[1]) });
    }
    for (const [tid, v] of Object.entries(moved || {})) {
      if (Math.abs(v[0] - v[1]) >= 0.005) title.push({ league: race.name, team: abbr(I, tid), before: pct(v[0]), after: pct(v[1]) });
    }
  }
  const nat = F.scoreNationalWeek(I, g.week).find((r) => r.game.id === g.id);
  const out = { ...gameOut(I, g), ...oddsOut(I, g, nat ? nat.pNow : null), titleRaces: title, basis: "Title-race odds are Title Paths' exact numbers; playoff numbers are estimates from the rankings model." };
  if (nat && nat.playoff && nat.playoff.lines) {
    out.playoffLines = nat.playoff.lines.map((l) => ({ team: abbr(I, l.team), rank: l.rank, line: `top ${l.line}`, rankIfWin: r1(l.win), rankIfLoss: r1(l.loss), chanceItCrosses: pct(l.cross) }));
  }
  if (nat && nat.field && nat.field.swings) {
    out.playoffField = nat.field.swings.filter((s) => Math.abs(s.d) >= 0.01 || Math.abs(s.db) >= 0.01).map((s) => ({
      team: abbr(I, s.team), now: pct(s.now.pIn),
      [`if${abbr(I, g.home)}Wins`]: pct(s.ifH), [`if${abbr(I, g.away)}Wins`]: pct(s.ifA),
      byeNow: pct(s.now.pBye),
    }));
  }
  // A final says what it meant: real poll moves, the title odds Title Paths recorded, an upset,
  // an unbeaten run kept or ended, and for an older game what the teams have done since.
  const meant = F.hindsight(I, g);
  if (meant.length) out.inHindsight = meant.map((h) => ({ kind: h.key, what: h.text }));
  if (nat && nat.reason) out.summary = nat.reason;
  if (nat) out.stars = nat.stars;
  return out;
}

function titleWeek(I) {
  const ws = (I.data.titles || []).map((t) => t.week).filter((w) => w != null);
  return ws.length ? Math.max(...ws) : null;
}

export async function playoffField({ week, team }) {
  const I = await ix();
  const wk = week != null ? Number(week) : F.bracket(I, I.data.week) ? I.data.week : titleWeek(I);
  const b = wk != null ? F.bracket(I, wk) : null;
  if (!b) return { week: wk, field: null, note: I.data.season >= 2027 ? "The 2027 playoff format isn't modeled yet." : "The field model runs on title-game week, once the title games are set." };
  const list = [...b.teams].map(([id, v]) => ({ team: abbr(I, id), inOdds: pct(v.pIn), byeOdds: pct(v.pBye) })).filter((x) => x.inOdds >= 0.5).sort((a, c) => c.inOdds - a.inOdds || c.byeOdds - a.byeOdds);
  const out = {
    week: wk,
    ifFavoritesWin: b.chalk.map((c) => ({ seed: c.seed, team: abbr(I, c.id), ...(c.champ ? { autoBid: true } : {}) })),
    firstFourOut: (b.out || []).map((id) => abbr(I, id)),
    odds: list,
    titleGames: b.list.map((g) => {
      const sw = b.games[g.id];
      const moves = sw ? Object.keys(sw.ifHome).map((tid) => ({ team: abbr(I, tid), ifHome: sw.ifHome[tid].pIn, ifAway: sw.ifAway[tid].pIn })).filter((m) => Math.abs(m.ifHome - m.ifAway) >= 0.01) : [];
      return { ...gameOut(I, g), ...oddsOut(I, g, sw ? sw.p : null), playoffSwings: moves.map((m) => ({ team: m.team, [`if${abbr(I, g.home)}Wins`]: pct(m.ifHome), [`if${abbr(I, g.away)}Wins`]: pct(m.ifAway) })) };
    }),
    basis: "Every combination of the title games, weighted by their odds, with the rankings model moving winners and losers and noise for the committee: an estimate, not the committee.",
  };
  if (team) {
    const t = findTeam(I.data, team);
    const fb = F.fanBracket(I, b, t.id);
    if (fb) out.yourTeam = { team: t.name, inOdds: pct(fb.pIn), byeOdds: pct(fb.pBye), rootFor: (fb.games || []).map((x) => ({ ...gameOut(I, x.g), ...(x.mine ? { yourGame: true } : {}), rootFor: x.pick ? abbr(I, x.pick) : null, inOddsIfThatHappens: pct(x.ifPick) })) };
  }
  return out;
}

export async function topGames({ week, filter, limit = 15 }) {
  const I = await ix();
  const wk = weekOr(I, week);
  let f = filter;
  if (f && f !== "all" && f !== "top25") {
    const lk = leagueKey(f);
    const conf = lk ? LEAGUES[lk][1] : Object.entries(I.data.confs).find(([, c]) => c.name.toLowerCase() === String(f).toLowerCase());
    f = Array.isArray(conf) ? conf[0] : conf;
    if (!f) throw new Error(`Unknown filter "${filter}": use all, top25, or a conference.`);
  }
  const rows = F.scoreNationalWeek(I, wk).filter((r) => F.inFilter(I, r.game, f));
  return {
    week: wk,
    games: rows.slice(0, limit).map((r) => ({ ...gameOut(I, r.game), stars: r.stars, ...oddsOut(I, r.game, r.pNow != null ? r.pNow : r.p), ...(r.upset ? { upset: true } : {}), why: r.reason })),
  };
}

export async function team({ team: q }) {
  const I = await ix();
  const t = findTeam(I.data, q);
  return {
    id: t.id, name: t.name, abbr: t.abbr, conference: (I.data.confs[t.conf] || {}).name || null,
    record: t.record ? `${t.record[0]}-${t.record[1]} (${t.record[2]}-${t.record[3]} conf)` : null,
    rank: t.rank || null, fpi: t.fpi, strengthOfRecordRank: t.sor, colors: { primary: t.color, alt: t.alt }, logo: t.logo,
    about: F.about(I, t.id, { date: "9999-12-31T00:00Z" }),
  };
}
