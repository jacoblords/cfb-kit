// The published files this server reads: Title Paths' page-data.json per league (tiebreaker
// engine inputs and exact odds) and Gameday Stakes' data.json (every FBS game, rankings,
// FPI, and Title Paths' odds per game). Both are static files the sites already serve, so
// reading them costs those sites nothing new.
//
// CFB_KIT_TITLEPATHS / CFB_KIT_STAKES override the sources: a URL, or a local folder (tests,
// offline use). A folder holds <league path>page-data.json and data.json the same way.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const TITLE_PATHS = process.env.CFB_KIT_TITLEPATHS || "https://titlepaths.com/";
export const STAKES = process.env.CFB_KIT_STAKES || "https://gamedaystakes.com/";
const UA = "cfb-kit (local mcp)";
const TTL_MS = 5 * 60 * 1000; // the sites republish every 15-30 minutes

// Title Paths' leagues: key -> [page path, ESPN conference id, name].
export const LEAGUES = {
  big12: ["", "4", "Big 12"],
  sec: ["sec/", "8", "SEC"],
  acc: ["acc/", "1", "ACC"],
  big10: ["big10/", "5", "Big Ten"],
  pac12: ["pac12/", "9", "Pac-12"],
};
export const LEAGUE_BY_CONF = Object.fromEntries(Object.entries(LEAGUES).map(([k, [, c]]) => [c, k]));

const cache = new Map(); // source -> { at, value: Promise }

async function load(base, path) {
  if (/^https?:\/\//.test(base)) {
    const url = new URL(path, base.endsWith("/") ? base : base + "/").href;
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    return r.json();
  }
  return JSON.parse(await readFile(join(base, path), "utf8"));
}

function cached(key, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = fn();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => cache.delete(key)); // don't keep a failure for five minutes
  return value;
}

export function clearCache() {
  cache.clear();
}

/** Gameday Stakes' data.json: every FBS game this season, rankings, FPI, Title Paths' odds. */
export function stakes() {
  return cached("stakes", () => load(STAKES, "data.json"));
}

/** Title Paths' page-data.json for one league. */
export function league(key) {
  if (!LEAGUES[key]) throw new Error(`Unknown league "${key}". Leagues: ${Object.keys(LEAGUES).join(", ")}`);
  return cached("tp:" + key, () => load(TITLE_PATHS, LEAGUES[key][0] + "page-data.json"));
}

/** A league key from what a person might type: "big12", "Big 12", "b1g", "SEC", "4". */
export function leagueKey(q) {
  const s = String(q || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const alias = { big12: "big12", b12: "big12", big10: "big10", b1g: "big10", bigten: "big10", sec: "sec", acc: "acc", pac12: "pac12", pac: "pac12" };
  return alias[s] || LEAGUE_BY_CONF[s] || null;
}

const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

/** A team from an ESPN id, abbreviation, school, full name or mascot ("254", "UTAH", "Utah",
 * "Utah Utes", "Utes"). FBS teams win ties with FCS ones. Throws with the candidates when it
 * can't settle on one. */
export function findTeam(data, q) {
  const s = norm(q);
  if (!s) throw new Error("No team given.");
  const teams = data.teams;
  const fbs = (t) => t.fpi != null || (data.confs && data.confs[t.conf]);
  const tiers = [
    (t) => t.id === String(q).trim(),
    (t) => norm(t.abbr) === s,
    (t) => norm(t.school) === s || norm(t.name) === s || norm(t.short) === s,
    (t) => norm(t.name).endsWith(s) && norm(t.name) !== norm(t.school), // mascot: "utes"
    (t) => norm(t.name).includes(s) || norm(t.school).includes(s),
  ];
  for (const test of tiers) {
    let hits = teams.filter(test);
    if (hits.length > 1 && hits.some(fbs)) hits = hits.filter(fbs);
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) throw new Error(`"${q}" could be ${hits.slice(0, 8).map((t) => `${t.name} (${t.abbr})`).join(", ")}. Be more specific.`);
  }
  throw new Error(`No team matches "${q}".`);
}
