// A thin, optional window on ESPN's public (undocumented) college football API, called from
// this machine only when a tool asks. College football only, trimmed to what a conversation
// needs, cached briefly, and at most a few requests at a time. Turn it off with --no-espn.
const SITE = "https://site.api.espn.com/apis/site/v2/sports/football/college-football";
const UA = "cfb-kit (local mcp)";
const TTL_MS = 30 * 1000; // a live game changes by the play; nothing here needs to be fresher
const MAX_INFLIGHT = 4;

const cache = new Map();
let inflight = 0;
const waiting = [];

async function slot() {
  if (inflight < MAX_INFLIGHT) return void inflight++;
  await new Promise((r) => waiting.push(r));
  inflight++;
}
function release() {
  inflight--;
  const next = waiting.shift();
  if (next) next();
}

async function get(path) {
  const url = SITE + path;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  await slot();
  try {
    for (let attempt = 0; ; attempt++) {
      const r = await fetch(url, { headers: { "User-Agent": UA } });
      if (r.ok) {
        const value = await r.json();
        cache.set(url, { at: Date.now(), value });
        return value;
      }
      if (![429, 500, 502, 503, 504].includes(r.status) || attempt === 2) throw new Error(`ESPN ${path}: HTTP ${r.status}`);
      await new Promise((res) => setTimeout(res, (Number(r.headers.get("retry-after")) || 2 ** attempt * 2) * 1000));
    }
  } finally {
    release();
  }
}

// ESPN group ids for conferences, by the names people use.
const GROUPS = { fbs: 80, acc: 1, big12: 4, big10: 5, bigten: 5, sec: 8, pac12: 9, american: 151, aac: 151, cusa: 12, conferenceusa: 12, mac: 15, mountainwest: 17, mwc: 17, sunbelt: 37, independents: 18, fcs: 81 };
const groupOf = (q) => {
  if (q == null || q === "") return 80;
  const s = String(q).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (/^\d+$/.test(s)) return Number(s);
  if (GROUPS[s] == null) throw new Error(`Unknown conference "${q}". Try: ${Object.keys(GROUPS).join(", ")}`);
  return GROUPS[s];
};

function side(c) {
  const t = c.team || {};
  const score = c.score && typeof c.score === "object" ? c.score.value : c.score; // schedules nest it
  return {
    team: t.abbreviation, name: t.displayName, id: t.id,
    ...(score != null && score !== "" ? { score: Number(score) } : {}),
    ...(c.curatedRank && c.curatedRank.current && c.curatedRank.current < 99 ? { rank: c.curatedRank.current } : {}),
    ...(c.records && c.records[0] ? { record: c.records[0].summary } : {}),
  };
}

// Scoreboards say { names: ["ABC"] }; summaries and schedules say { media: { shortName } }.
const tv = (comp) => (comp.broadcasts || []).map((b) => (b.names || []).join("/") || (b.media && b.media.shortName) || "").filter(Boolean).join(", ");

function event(e) {
  const comp = (e.competitions || [])[0] || {};
  const cs = comp.competitors || [];
  const home = cs.find((c) => c.homeAway === "home") || cs[0] || {};
  const away = cs.find((c) => c.homeAway === "away") || cs[1] || {};
  const st = (comp.status || e.status || {}).type || {};
  const odds = (comp.odds || [])[0];
  const sit = comp.situation;
  return {
    id: e.id, name: e.shortName || e.name, kickoff: e.date,
    status: st.shortDetail || st.detail, state: st.state,
    away: side(away), home: side(home),
    ...(comp.neutralSite ? { neutral: true } : {}),
    ...(tv(comp) ? { tv: tv(comp) } : {}),
    ...(odds ? { line: odds.details, overUnder: odds.overUnder } : {}),
    ...(sit && st.state === "in" ? { situation: sit.downDistanceText || sit.shortDownDistanceText, possession: sit.possession, ...(sit.lastPlay ? { lastPlay: sit.lastPlay.text } : {}) } : {}),
    ...(comp.notes && comp.notes[0] ? { note: comp.notes[0].headline } : {}),
  };
}

export async function scoreboard({ week, conference, season, postseason }) {
  const q = new URLSearchParams({ groups: String(groupOf(conference)), limit: "300" });
  if (week != null) q.set("week", String(week));
  if (season != null) q.set("dates", String(season));
  if (postseason) q.set("seasontype", "3");
  const d = await get(`/scoreboard?${q}`);
  return { week: d.week && d.week.number, season: d.season && d.season.year, games: (d.events || []).map(event) };
}

// Game time in seconds from kickoff: 15-minute quarters, two minutes per overtime period
// (Title Paths' and Gameday Stakes' convention, so charts line up across all three). Overtime
// has no clock, so an overtime play goes at its period's start; playTimes spreads them.
function seconds(play) {
  const period = (play.period && play.period.number) || 1;
  if (period > 4) return 3600 + (period - 5) * 120;
  const [m, s] = ((play.clock && play.clock.displayValue) || "15:00").split(":").map(Number);
  const left = Number.isFinite(m) ? m * 60 + (s || 0) : 900;
  return (period - 1) * 900 + Math.max(0, 900 - left);
}

// Game time by play id, for plays in game order: seconds(), except that each overtime period's
// plays are spaced evenly across its two minutes in the order they came, rather than stacked on
// one instant (which drew each overtime as a vertical line). Same as Gameday Stakes' fetch.py.
export function playTimes(plays) {
  const out = new Map(), ot = new Map();
  for (const p of plays) {
    out.set(p.id, seconds(p));
    const period = (p.period && p.period.number) || 1;
    if (period > 4) ot.set(period, [...(ot.get(period) || []), p]);
  }
  for (const [period, ps] of ot) {
    const start = 3600 + (period - 5) * 120;
    ps.forEach((p, k) => out.set(p.id, start + Math.round(((k + 1) * 120) / (ps.length + 1))));
  }
  return out;
}

export async function gameSummary({ id, chartPoints = 60 }) {
  const d = await get(`/summary?event=${encodeURIComponent(id)}`);
  const comp = ((d.header || {}).competitions || [])[0] || {};
  const ev = event({ id, competitions: [comp], date: comp.date, shortName: (d.header || {}).shortName });
  const plays = new Map();
  const drives = d.drives || {};
  for (const dr of [...(drives.previous || []), ...(drives.current ? [drives.current] : [])]) for (const p of dr.plays || []) plays.set(p.id, p);
  const times = playTimes([...plays.values()]);
  let wp = [];
  for (const w of d.winprobability || []) {
    const p = plays.get(w.playId);
    if (p && w.homeWinPercentage != null) wp.push([times.get(p.id), Math.round(w.homeWinPercentage * 1000) / 10]);
  }
  wp = wp.filter((x, i) => i === 0 || x[0] >= wp[i - 1][0]); // drop plays filed out of order
  if (wp.length > chartPoints) wp = Array.from({ length: chartPoints }, (_, k) => wp[Math.round((k * (wp.length - 1)) / (chartPoints - 1))]);
  const score = [[0, 0, 0]];
  for (const p of d.scoringPlays || []) {
    const a = Number(p.awayScore), h = Number(p.homeScore);
    if (Number.isFinite(a) && Number.isFinite(h) && (a !== score.at(-1)[1] || h !== score.at(-1)[2])) score.push([Math.max(times.get(p.id) ?? seconds(p), score.at(-1)[0]), a, h]);
  }
  const pred = d.predictor && d.predictor.homeTeam ? Number(d.predictor.homeTeam.gameProjection) : null;
  return {
    ...ev,
    ...(pred != null && Number.isFinite(pred) ? { pregameHomeWinOdds: pred } : {}),
    winProbability: { format: "[seconds from kickoff, home win %]", points: wp },
    scoreTrack: { format: "[seconds from kickoff, away, home] at each change", points: score },
    scoringPlays: (d.scoringPlays || []).map((p) => ({ q: p.period && p.period.number, clock: p.clock && p.clock.displayValue, team: p.team && p.team.abbreviation, play: p.text, score: `${p.awayScore}-${p.homeScore}` })),
    leaders: ((d.leaders || []).flatMap((t) => (t.leaders || []).map((c) => ({ team: t.team && t.team.abbreviation, stat: c.displayName, who: c.leaders && c.leaders[0] && c.leaders[0].athlete && c.leaders[0].athlete.displayName, line: c.leaders && c.leaders[0] && c.leaders[0].displayValue })))),
  };
}

export async function rankings({ season } = {}) {
  const d = await get(`/rankings${season ? `?season=${season}` : ""}`);
  return {
    polls: (d.rankings || []).map((r) => ({
      poll: r.name, date: r.date,
      ranks: (r.ranks || []).map((x) => ({ rank: x.current, team: x.team && (x.team.abbreviation || x.team.nickname), name: x.team && `${x.team.location} ${x.team.name}`, record: x.recordSummary, ...(x.previous ? { previous: x.previous } : {}), ...(x.points ? { points: x.points } : {}) })),
    })),
  };
}

export async function teamSchedule({ team, season }) {
  // ESPN takes an id or an abbreviation ("utah") here.
  const d = await get(`/teams/${encodeURIComponent(String(team).toLowerCase())}/schedule${season ? `?season=${season}` : ""}`);
  return { team: d.team && d.team.displayName, season: d.season && d.season.year, games: (d.events || []).map(event) };
}
