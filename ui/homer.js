/*! cfb-homer: the homer's case for one team over another, from a season's real results only.
 * MIT License. https://github.com/jacoblords/cfb-kit/tree/main/ui
 *
 * Every argument a fan could make that their team beats another: transitive win chains, common
 * opponents where they did better, splits where they lead, whichever rankings favor them, their
 * losses explained away, head to head, and the other fan's rebuttal chain. Each result is real;
 * the selection is one-sided on purpose, and each section counts what it left out.
 *
 * Reads a season in Gameday Stakes' data.json shape ({ season, teams, games, poll, history }).
 * No dependencies, no build: load it as a classic script (window.CfbHomer) or require() it; the
 * MCP server's homer_case tool is this, fed the published data.json.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CfbHomer = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const MAX_PATHS = 20000; // enumeration cap; real seasons stay far below it at these lengths

  /** The season as a graph: winner -> [{ to, margin, week, at }] over finished games. */
  function resultsGraph(st) {
    const beat = new Map();
    const played = new Map(); // team -> Map(opponent -> [our margin, ...])
    const add = (m, k) => m.get(k) || m.set(k, m === beat ? [] : new Map()).get(k);
    for (const g of st.games) {
      if (!g.done || g.canceled || !g.winner) continue;
      const loser = g.winner === g.home ? g.away : g.home;
      const margin = Math.abs(g.homeScore - g.awayScore);
      const score = g.winner === g.home ? `${g.homeScore}-${g.awayScore}` : `${g.awayScore}-${g.homeScore}`;
      const at = g.neutral ? "neutral" : g.winner === g.home ? "home" : "away";
      add(beat, g.winner).push({ to: loser, margin, score, week: g.week, at, id: g.id });
      for (const [a, b, m] of [[g.winner, loser, margin], [loser, g.winner, -margin]]) {
        const opp = add(played, a);
        opp.set(b, [...(opp.get(b) || []), m]);
      }
    }
    return { beat, played };
  }

  /** Links from each team to `to`: fewest wins needed to reach it (reverse BFS). */
  function distancesTo(beat, to) {
    const into = new Map();
    for (const [w, es] of beat) for (const e of es) (into.get(e.to) || into.set(e.to, []).get(e.to)).push(w);
    const dist = new Map([[to, 0]]);
    const q = [to];
    while (q.length) {
      const n = q.shift();
      for (const w of into.get(n) || []) if (!dist.has(w)) dist.set(w, dist.get(n) + 1), q.push(w);
    }
    return dist;
  }

  /** Every simple chain of wins from `from` to `to` up to the shortest length plus `slack`. */
  function chains(graph, from, to, { slack, maxLinks = 12 } = {}) {
    const dist = distancesTo(graph.beat, to);
    if (!dist.has(from)) return { shortest: null, paths: [] };
    const shortest = dist.get(from);
    if (shortest > maxLinks) return { shortest, paths: [] };
    // A little slack finds funnier chains when they are short; long ones stay exact-length.
    const limit = Math.min(maxLinks, shortest + (slack ?? (shortest <= 4 ? 1 : 0)));
    const paths = [];
    const seen = new Set([from]);
    (function walk(node, path) {
      if (paths.length >= MAX_PATHS) return;
      if (node === to) return void paths.push(path);
      for (const e of graph.beat.get(node) || []) {
        const d = dist.get(e.to);
        if (d == null || path.length + 1 + d > limit || seen.has(e.to)) continue;
        seen.add(e.to);
        walk(e.to, [...path, { from: node, ...e }]);
        seen.delete(e.to);
      }
    })(from, []);
    return { shortest, paths, capped: paths.length >= MAX_PATHS };
  }

  const winPct = (t) => {
    const [w, l] = (t && t.record) || [0, 0];
    return w + l ? w / (w + l) : 0;
  };

  /** Pick the chains a homer would actually quote, each for its own reason. */
  function pickChains(paths, teams) {
    if (!paths.length) return [];
    const mid = (p) => p.slice(1).map((e) => teams.get(e.from)); // the teams in between
    const flavors = [
      ["shortest", "Fewest links", (p) => p.length * 1000 - Math.min(...p.map((e) => e.margin))],
      // The funnier the middle, the better: the worst team in the chain carries it.
      ["absurd", "Through the worst team", (p) => (p.length > 1 ? Math.min(...mid(p).map(winPct)) : 9) * 100 + p.length],
      // "We're 60 points better": the classic transitive scoreboard.
      ["margin", "Biggest total margin", (p) => -p.reduce((s, e) => s + e.margin, 0) / p.length - 0.001 * p.length],
      ["fbsOnly", "FBS teams only", (p) => (mid(p).every((t) => t && t.fpi != null) ? p.length : Infinity)],
    ];
    const out = [];
    const used = new Set();
    for (const [key, why, cost] of flavors) {
      const best = paths.reduce((a, p) => (cost(p) < cost(a) ? p : a), paths[0]);
      if (!Number.isFinite(cost(best))) continue;
      const sig = best.map((e) => e.to).join(">");
      if (used.has(sig)) continue;
      used.add(sig);
      out.push({ kind: key, why, ...describe(best, teams) });
    }
    return out;
  }

  const name = (teams, id) => (teams.get(id) || {}).short || (teams.get(id) || {}).name || id;
  const rec = (t) => (t && t.record ? `${t.record[0]}-${t.record[1]}` : "?");
  const fcs = (t) => !t || t.fpi == null;

  function describe(path, teams) {
    const links = path.map((e) => ({
      winner: name(teams, e.from), loser: name(teams, e.to), winnerId: e.from, loserId: e.to,
      score: e.score, week: e.week, at: e.at,
      loserRecord: rec(teams.get(e.to)), ...(fcs(teams.get(e.to)) ? { fcs: true } : {}),
    }));
    const said = links.map((l, i) => (i === 0 ? `${l.winner} beat ${l.loser} ${l.score}` : `who beat ${l.loser} ${l.score}`));
    return {
      links: path.length,
      totalMargin: path.reduce((s, e) => s + e.margin, 0),
      claim: said.join(", ") + ".",
      chain: links,
    };
  }

  /** Common opponents, split into the ones the homer quotes and the ones they leave out. */
  function commonOpponents(graph, a, b, teams) {
    const pa = graph.played.get(a) || new Map();
    const pb = graph.played.get(b) || new Map();
    const rows = [];
    for (const [opp, ma] of pa) {
      if (opp === b || !pb.has(opp)) continue;
      const us = ma.reduce((s, x) => s + x, 0), them = pb.get(opp).reduce((s, x) => s + x, 0);
      const fmt = (m) => (m > 0 ? `beat them by ${m}` : m < 0 ? `lost to them by ${-m}` : "tied them");
      const o = name(teams, opp);
      rows.push({ opponent: o, opponentId: opp, us, them, gap: us - them, claim: `${o}: ${name(teams, a)} ${fmt(us)}, ${name(teams, b)} ${fmt(them)}.` });
    }
    rows.sort((x, y) => y.gap - x.gap);
    return { quoted: rows.filter((r) => r.gap > 0), leftOut: rows.filter((r) => r.gap <= 0).length };
  }

  // ---------- splits: the stats where we look better ----------

  /** The AP rank a team carried into a given week (the latest poll released before it). */
  function rankThen(st, id, week) {
    const polls = (st.history && st.history.AP) || [];
    let r = null;
    for (const p of polls) if (p.week <= week) r = p.ranks[id] ?? null;
    return r;
  }

  /** One team's finished games, from its side. */
  function gameLog(st, id, teams) {
    return st.games
      .filter((g) => g.done && !g.canceled && g.winner && (g.home === id || g.away === id))
      .sort((x, y) => x.date.localeCompare(y.date))
      .map((g) => {
        const home = g.home === id, opp = home ? g.away : g.home;
        const pf = home ? g.homeScore : g.awayScore, pa = home ? g.awayScore : g.homeScore;
        return {
          week: g.week, month: Number(g.date.slice(5, 7)), opp, pf, pa, margin: pf - pa, won: g.winner === id,
          at: g.neutral ? "neutral" : home ? "home" : "away", conf: !!g.conf,
          oppFbs: !fcs(teams.get(opp)), oppRankThen: rankThen(st, opp, g.week), oppPct: winPct(teams.get(opp)),
        };
      });
  }

  const SPLITS = [
    ["All season", () => true],
    ["Last 3 games", (g, i, all) => i >= all.length - 3],
    ["Last 5 games", (g, i, all) => i >= all.length - 5],
    ["At home", (g) => g.at === "home"],
    ["On the road", (g) => g.at === "away"],
    ["At neutral sites", (g) => g.at === "neutral"],
    ["In conference play", (g) => g.conf],
    ["Against FBS teams", (g) => g.oppFbs],
    ["Against teams ranked at the time", (g) => g.oppRankThen != null],
    ["Against teams with winning records", (g) => g.oppPct > 0.5],
    ["In one-score games", (g) => Math.abs(g.margin) <= 8],
    ["In November", (g) => g.month === 11],
    ["First half of the season", (g) => g.week <= 7],
  ];

  const avg = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const one = (x) => Math.round(x * 10) / 10;
  // [label, value, better direction, units per "one point of persuasion", how to say it]
  const METRICS = [
    ["record", (gs) => gs.filter((g) => g.won).length / gs.length, 1, 0.25, (gs) => `${gs.filter((g) => g.won).length}-${gs.filter((g) => !g.won).length}`],
    ["average margin", (gs) => avg(gs.map((g) => g.margin)), 1, 7, (gs) => { const m = one(avg(gs.map((g) => g.margin))); return `${m > 0 ? "+" : ""}${m} a game`; }],
    ["points scored", (gs) => avg(gs.map((g) => g.pf)), 1, 7, (gs) => `${one(avg(gs.map((g) => g.pf)))} points a game`],
    ["points allowed", (gs) => avg(gs.map((g) => g.pa)), -1, 7, (gs) => `allows ${one(avg(gs.map((g) => g.pa)))} a game`],
  ];

  /** Every split and stat compared; the homer quotes the best one per split where we lead. */
  function splits(logA, logB, a, b, { min = 2, top = 6 } = {}) {
    const pick = (log, f) => log.filter((g, i) => f(g, i, log));
    const best = [];
    let leftOut = 0, compared = 0;
    for (const [label, f] of SPLITS) {
      const ga = pick(logA, f), gb = pick(logB, f);
      if (ga.length < min || gb.length < min) continue;
      let pickHere = null;
      for (const [stat, val, dir, scale, say] of METRICS) {
        compared++;
        const gap = ((val(ga) - val(gb)) * dir) / scale;
        if (gap < -1e-9) leftOut++;
        if (gap > 1e-9 && (!pickHere || gap > pickHere.strength)) {
          pickHere = { split: label, stat, strength: one(gap), games: [ga.length, gb.length], claim: `${label}: ${a.short} ${say(ga)} (${ga.length} games), ${b.short} ${say(gb)} (${gb.length}).` };
        }
      }
      if (pickHere) best.push(pickHere);
    }
    best.sort((x, y) => y.strength - x.strength);
    return { quoted: best.slice(0, top), compared, leftOut };
  }

  // ---------- model shopping: whichever ranking likes us more ----------

  function models(st, a, b) {
    const ap = (st.history && st.history.AP) || [];
    const apNow = (id) => (ap.length ? ap.at(-1).ranks[id] ?? null : null);
    const peak = (id) => ap.reduce((p, x) => (x.ranks[id] != null && (p == null || x.ranks[id] < p.rank) ? { rank: x.ranks[id], week: x.week } : p), null);
    const pre = (id) => (ap.length ? ap[0].ranks[id] ?? null : null);
    const climb = (id) => (ap.length ? (pre(id) ?? 26) - (apNow(id) ?? 26) : null);
    const weeksRanked = (id) => ap.filter((x) => x.ranks[id] != null).length;
    const no = (r) => (r == null ? "unranked" : `No. ${r}`);
    const poll = (st.poll && st.poll.poll) || "poll";
    const rows = [
      // [model, our value, their value, lower is better, say]
      [`${poll} ranking`, a.rank, b.rank, true, no],
      ["AP poll", apNow(a.id), apNow(b.id), true, no],
      ["Peak AP ranking", peak(a.id)?.rank, peak(b.id)?.rank, true, no],
      ["Preseason AP poll", pre(a.id), pre(b.id), true, no],
      ["Spots climbed in the AP since preseason", climb(a.id), climb(b.id), false, (x) => String(x)],
      ["Weeks in the AP top 25", weeksRanked(a.id), weeksRanked(b.id), false, (x) => String(x)],
      ["ESPN FPI", a.fpi, b.fpi, false, (x) => (x == null ? "n/a" : x.toFixed(1))],
      ["Strength of Record", a.sor, b.sor, true, (x) => (x == null ? "n/a" : `No. ${x}`)],
      ["Win percentage", winPct(a), winPct(b), false, (x) => x.toFixed(3).replace(/^0/, "")],
    ];
    const quoted = [];
    let leftOut = 0;
    for (const [model, us, them, lower, say] of rows) {
      const u = us ?? (lower ? 99 : -99), t = them ?? (lower ? 99 : -99);
      if (us == null && them == null) continue;
      if (lower ? u < t : u > t) quoted.push({ model, us, them, claim: `${model}: ${a.short} ${say(us)}, ${b.short} ${say(them)}.` });
      else if (u !== t) leftOut++;
    }
    return { quoted, leftOut };
  }

  // ---------- record adjustments: the losses, explained away ----------

  function excuses(log, a, teams) {
    const losses = log.filter((g) => !g.won);
    const out = [];
    const W = log.length - losses.length;
    if (!losses.length) return [`Undefeated: ${W}-0.`];
    const worst = losses.reduce((x, y) => (y.oppPct < x.oppPct ? y : x));
    out.push(`Throw out the ${name(teams, worst.opp)} game and ${a.short} is ${W}-${losses.length - 1}.`);
    if (losses.every((g) => g.oppRankThen != null)) out.push(`Every loss came against a team ranked at the time.`);
    else if (losses.every((g) => g.oppPct > 0.5)) out.push(`Every loss came against a team with a winning record.`);
    if (losses.every((g) => g.margin >= -8)) out.push(`Every loss was by one score: ${losses.length === 1 ? "one play" : `${losses.length} plays`} from undefeated.`);
    out.push(`Lost by a combined ${-losses.reduce((s, g) => s + g.margin, 0)} points all season.`);
    let streak = 0;
    for (let i = log.length - 1; i >= 0 && log[i].won; i--) streak++;
    if (streak >= 3) out.push(`Won ${streak} straight.`);
    for (const [where, f] of [["at home", (g) => g.at === "home"], ["in conference play", (g) => g.conf], ["in November", (g) => g.month === 11], ["against FBS teams with losing records", (g) => g.oppFbs && g.oppPct < 0.5]]) {
      const gs = log.filter(f);
      if (gs.length >= 3 && gs.every((g) => g.won)) out.push(`Undefeated ${where} (${gs.length}-0).`);
    }
    return out;
  }

  /** The homer's case for `team` over `opponent`, and the same case made back at them. */
  function homerCase(st, teamId, opponentId) {
    const teams = new Map(st.teams.map((t) => [t.id, t]));
    const a = teams.get(String(teamId)), b = teams.get(String(opponentId));
    if (!a || !b) throw new Error("No such team in this season's data.");
    if (a.id === b.id) throw new Error("Pick two different teams.");
    const g = resultsGraph(st);
    const ours = chains(g, a.id, b.id);
    const theirs = chains(g, b.id, a.id);
    const lastWeek = Math.max(0, ...st.games.filter((x) => x.done).map((x) => x.week));
    const headToHead = (g.played.get(a.id) || new Map()).get(b.id);
    const logA = gameLog(st, a.id, teams), logB = gameLog(st, b.id, teams);
    return {
      team: a.name, opponent: b.name, season: st.season,
      basis: `Every finished game through week ${lastWeek} (Gameday Stakes). Each result is real; which ones are quoted is deliberately one-sided.`,
      ...(headToHead ? { headToHead: headToHead.map((m) => (m > 0 ? `${a.short} won by ${m}` : `${a.short} lost by ${-m}`)) } : {}),
      transitive: ours.paths.length
        ? { shortestLinks: ours.shortest, chainsFound: ours.paths.length, ...(ours.capped ? { capped: true } : {}), best: pickChains(ours.paths, teams) }
        : { none: true, why: ours.shortest ? `the shortest chain takes ${ours.shortest} wins` : `no chain of wins leads from ${a.short} to ${b.short} this season` },
      commonOpponents: commonOpponents(g, a.id, b.id, teams),
      splits: splits(logA, logB, a, b),
      models: models(st, a, b),
      excuses: excuses(logA, a, teams),
      rebuttal: theirs.paths.length
        ? { note: `${b.short} fans have one too.`, shortestLinks: theirs.shortest, chainsFound: theirs.paths.length, best: pickChains(theirs.paths, teams).slice(0, 1) }
        : { note: `${b.short} fans can't build a chain back to ${a.short}.` },
    };
  }

  return { homerCase, resultsGraph, chains, gameLog };
});
