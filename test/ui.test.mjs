// cfb-ui's builders and math, without a browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const UI = require("../ui/cfb-ui.js");
const DEMO = require("../ui/demo-games.js");
const clone = (x) => structuredClone(x);
const byTitle = (s) => clone(DEMO.find((d) => d.title.startsWith(s)).game);

const pre = () => byTitle("Before kickoff");
const live = () => byTitle("Live, fourth");
const final = () => byTitle("Final, an upset");
const ot = () => byTitle("Final in overtime");
const reds = () => byTitle("Live, made up");

test("winPct: whole percents, a decimal near the ends, 100/0 only when final", () => {
  assert.equal(UI.winPct(0.5), "50%");
  assert.equal(UI.winPct(0.6789), "68%");
  assert.equal(UI.winPct(0.995), "99.5%");
  assert.equal(UI.winPct(1), "99.9%");
  assert.equal(UI.winPct(0), "0.1%");
  assert.equal(UI.winPct(0.004), "0.4%");
  assert.equal(UI.winPct(1, true), "100%");
  assert.equal(UI.winPct(0, true), "0%");
  assert.equal(UI.winPct(null), "");
  assert.equal(UI.winPct(NaN), "");
});

test("clockAt: quarter and time left; OT, 2OT, ... past regulation", () => {
  assert.equal(UI.clockAt(0), "1st 15:00");
  assert.equal(UI.clockAt(899), "1st 0:01");
  assert.equal(UI.clockAt(900), "2nd 15:00");
  assert.equal(UI.clockAt(1629), "2nd 2:51");
  assert.equal(UI.clockAt(3599), "4th 0:01");
  assert.equal(UI.clockAt(3600), "OT");
  assert.equal(UI.clockAt(3660), "OT");
  assert.equal(UI.clockAt(3720), "OT", "a period's last second is still that period");
  assert.equal(UI.clockAt(3721), "2OT");
  assert.equal(UI.clockAt(3840), "2OT");
  assert.equal(UI.clockAt(4200), "5OT");
});

test("scoreAt: the last change at or before the moment, none past what the track covers", () => {
  const sc = [[0, 0, 0], [100, 7, 0], [200, 7, 3]];
  assert.deepEqual(UI.scoreAt(sc, 0), [0, 0, 0]);
  assert.deepEqual(UI.scoreAt(sc, 150), [100, 7, 0]);
  assert.deepEqual(UI.scoreAt(sc, 9999), [200, 7, 3]);
  assert.equal(UI.scoreAt(sc, 250, 220), null);
  assert.equal(UI.scoreAt(null, 10), null);
});

test("teamColors: own colors unless too alike, then a usable alternate", () => {
  const g = reds();
  assert.ok(UI.colorDistance(g.away.color, g.home.color) < 90, "fixture: Texas Tech and Utah reds are alike");
  assert.deepEqual(UI.teamColors(g.away, g.home), [g.away.color, g.home.color], "black and white alternates vanish in one theme: both keep their reds");
  assert.deepEqual(UI.teamColors({ color: "#cc0000", alt: "#1a3c8a" }, { color: "#dd1111", alt: "#ffffff" }), ["#1a3c8a", "#dd1111"]);
  assert.deepEqual(UI.teamColors({ color: "#cc0000", alt: "#ffffff" }, { color: "#dd1111", alt: "#1a3c8a" }), ["#cc0000", "#1a3c8a"], "the other team's alternate when the first's won't do");
  const f = final();
  assert.deepEqual(UI.teamColors(f.away, f.home), [f.away.color, f.home.color]);
  assert.equal(UI.safeColor("red; background:url(x)"), "#666666");
  assert.equal(UI.safeColor("#abc"), "#aabbcc");
});

test("chartPoints: a final game ends at its winner; out-of-order and broken points dropped", () => {
  const g = final();
  g.wp.pts = [[0, 500], [100, 600], [50, 900], [200, "x"], [300, 450]];
  const pts = UI.chartPoints(g);
  assert.deepEqual(pts.slice(0, 3), [[0, 500], [100, 600], [300, 450]]);
  assert.deepEqual(pts.at(-1), [300, g.winner === "home" ? 1000 : 0]);
  const l = live();
  assert.equal(UI.chartPoints(l).at(-1)[1], l.wp.pts.at(-1)[1], "a live game ends where ESPN's line does");
});

test("chart: nothing to draw, OT axis, unique ids, and its data", () => {
  assert.equal(UI.chart(pre()), "");
  const c = live(); c.canceled = true;
  assert.equal(UI.chart(c), "");
  const two = [UI.chart(live()), UI.chart(live())];
  const ids = two.map((h) => h.match(/clipPath id="([^"]+)a"/)[1]);
  assert.notEqual(ids[0], ids[1], "a game drawn twice gets two sets of clip paths");
  assert.match(UI.chart(ot()), />2OT</, "the demo game went to two overtimes");
  assert.doesNotMatch(UI.chart(live()), />\d?OT</);
  const html = UI.chart(final());
  assert.match(html, /aria-label="ESPN win probability: WASH 100%, ORE 0%"/);
  const data = JSON.parse(html.match(/data-cfb-wp="([^"]+)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  assert.equal(data.final, true);
  assert.equal(data.away, "WASH");
  assert.ok(data.pts.length > 100);
});

const otGame = (pts) => ({ ...final(), wp: { pts, sc: [[0, 0, 0]], final: true } });
const labels = (html) => [...html.matchAll(/<span style="left:[^"]+">([^<]+)<\/span>/g)].map((m) => m[1]);
const lines = (html) => [...html.matchAll(/<line x1="([\d.]+)"[^>]*class="cfb-q"/g)].map((m) => Number(m[1]));

test("chart: a line at the end of regulation and between overtimes, one label saying how many", () => {
  const html = UI.chart(otGame([[0, 500], [3500, 500], [3630, 400], [3690, 600], [3750, 300], [3810, 200]]));
  assert.deepEqual(labels(html), ["1st", "2nd", "3rd", "4th", "2OT"]);
  const data = JSON.parse(html.match(/data-cfb-wp="([^"]+)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  assert.equal(data.tMax, 3840, "the axis runs to the end of the last overtime");
  assert.deepEqual(lines(html), [900, 1800, 2700, 3600, 3720].map((t) => Number(((t / 3840) * 300).toFixed(1))));
  assert.deepEqual(labels(UI.chart(live())), ["1st", "2nd", "3rd", "4th"], "no overtime, no OT line or label");
  assert.deepEqual(labels(UI.chart(otGame([[0, 500], [3500, 500], [3650, 400]]))).slice(4), ["OT"]);
});

test("chart: three overtimes and more each get a slot, a line and a readout", () => {
  // the old timing: each period's points stacked at its end, 1OT at 3720 through 4OT at 4080
  const pts = [[0, 500], [3600, 500], [3720, 400], [3720, 600], [3840, 300], [3840, 700], [3960, 450], [3960, 550], [4080, 200], [4080, 100]];
  const g = otGame(pts); g.state = "in"; g.winner = null; g.wp.final = false;
  const html = UI.chart(g);
  const data = JSON.parse(html.match(/data-cfb-wp="([^"]+)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  assert.equal(data.tMax, 4080);
  assert.deepEqual(data.pts.map((p) => p[0]), [0, 3600, 3660, 3720, 3780, 3840, 3900, 3960, 4020, 4080]);
  assert.deepEqual(labels(html).slice(4), ["4OT"]);
  assert.deepEqual(lines(html), [900, 1800, 2700, 3600, 3720, 3840, 3960].map((t) => Number(((t / 4080) * 300).toFixed(1))));
  assert.deepEqual(data.pts.slice(2).map((_, i) => UI.readout(data, i + 2).clock), ["OT", "OT", "2OT", "2OT", "3OT", "3OT", "4OT", "4OT"]);
  // a nine-overtime game, the record, timed the new way
  const nine = UI.chart(otGame([[0, 500], [3500, 500], ...Array.from({ length: 9 }, (_, n) => [3600 + n * 120 + 60, 500])]));
  assert.deepEqual(labels(nine).slice(4), ["9OT"]);
  assert.equal(lines(nine).length, 3 + 9, "the quarter lines, regulation's end, and one between each overtime");
});

test("chart: overtime points stacked at the end of their period are spread across it", () => {
  const html = UI.chart(otGame([[0, 500], [3600, 500], [3720, 400], [3720, 450], [3720, 380], [3840, 600], [3840, 900]]));
  const data = JSON.parse(html.match(/data-cfb-wp="([^"]+)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  assert.deepEqual(data.pts.map((p) => p[0]), [0, 3600, 3640, 3680, 3720, 3780, 3840, 3840],
    "1OT's three points across 3600-3720, 2OT's two across 3720-3840; the winner's point last");
  const spread = [[0, 500], [3630, 400], [3690, 600], [3750, 300]];
  assert.deepEqual(UI.chartPoints({ ...otGame(spread), state: "in" }), spread, "points already spread are kept");
});

test("readout: the clock, both odds, the score; Final at the end of a final game", () => {
  const html = UI.chart(final());
  const data = JSON.parse(html.match(/data-cfb-wp="([^"]+)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  const end = UI.readout(data, data.pts.length - 1);
  assert.equal(end.clock, "Final");
  assert.deepEqual([end.away, end.home], ["100%", "0%"]);
  assert.deepEqual(end.score, { away: 33, home: 27 });
  const start = UI.readout(data, 0);
  assert.equal(start.clock, UI.clockAt(data.pts[0][0]));
  assert.deepEqual(start.score, { away: 0, home: 0 });
  assert.equal(UI.readout(data, 10_000).i, data.pts.length - 1, "clamped");
});

test("readout: no score past a live feed's reach unless the score hasn't moved since", () => {
  const g = live();
  g.wp.scTo = 1000;
  g.home.score += 3; // the score moved on after the track
  const data = JSON.parse(UI.chart(g).match(/data-cfb-wp="([^"]+)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  const late = data.pts.findIndex((p) => p[0] > 1000);
  assert.equal(UI.readout(data, late).score, null);
  assert.ok(UI.readout(data, 0).score);
  const settled = live();
  settled.wp.scTo = 1000;
  const d2 = JSON.parse(UI.chart(settled).match(/data-cfb-wp="([^"]+)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  assert.ok(UI.readout(d2, late).score, "the track still matches the score, so it covers the rest");
});

test("indexAt: the play at or before a spot; -1 past the last play", () => {
  const data = { tMax: 3600, pts: [[0, 500], [1000, 600], [2000, 700]] };
  assert.equal(UI.indexAt(data, 0), 0);
  assert.equal(UI.indexAt(data, 0.4), 1);
  assert.equal(UI.indexAt(data, 2000 / 3600), 2);
  assert.equal(UI.indexAt(data, 0.9), -1);
  assert.equal(UI.indexAt(data, -5), 0);
});

test("teams: odds before kickoff (favorite by default), scores after, classes, ball only when live", () => {
  const p = pre();
  const fav = p.home.winOdds >= 0.5 ? p.home : p.away;
  const dog = fav === p.home ? p.away : p.home;
  const one = UI.teams(p);
  assert.ok(one.includes(UI.winPct(fav.winOdds)) && !one.includes(UI.winPct(dog.winOdds)));
  assert.ok(UI.teams(p, { odds: "both" }).includes(UI.winPct(dog.winOdds)));
  assert.doesNotMatch(UI.teams(p, { odds: "none" }), /cfb-odds/);
  const f = UI.teams(final());
  assert.match(f, /cfb-trow cfb-won.*Washington/s);
  assert.match(f, /cfb-trow cfb-lost.*Oregon/);
  const l = live();
  assert.match(UI.teams(l), /cfb-ball/);
  l.state = "post";
  assert.doesNotMatch(UI.teams(l), /cfb-ball/);
  const c = live(); c.canceled = true; c.state = "post";
  assert.equal(UI.teams(c).match(/<span class="cfb-sc"><\/span>/g).length, 2, "a canceled game shows neither score nor odds");
});

test("links: ESPN and X always; r/CFB from two hours before kickoff, never when canceled", () => {
  const g = pre(), k = new Date(g.date).getTime();
  assert.doesNotMatch(UI.links(g, { now: k - 3 * 3600e3 }), /reddit/);
  assert.match(UI.links(g, { now: k - 2 * 3600e3 }), /reddit/);
  assert.match(UI.links(g, { now: k }), /espn\.com\/college-football\/game\/_\/gameId\/401869533/);
  g.canceled = true;
  assert.doesNotMatch(UI.links(g, { now: k }), /reddit/);
  const tba = byTitle("Kickoff TBA");
  assert.doesNotMatch(UI.links(tba, { now: k }), /reddit/);
});

test("threadQuery: u/CFB_Referee's titles, the words both names share, 'St'/'State' dropped", () => {
  const q = UI.threadQuery({ away: { short: "Kansas St" }, home: { short: "Oklahoma State" } });
  assert.equal(q, 'author:CFB_Referee AND title:"Game Thread" AND title:Kansas AND title:Oklahoma');
});

test("kickoff: day and time in a zone, TBA when unset", () => {
  const g = pre();
  assert.equal(UI.kickoff(g, { locale: "en-US", timeZone: "America/Denver" }), "Fri 6PM");
  assert.equal(UI.kickoff(g, { locale: "en-US", timeZone: "America/New_York", withDay: false }), "8PM");
  g.timeValid = false;
  assert.equal(UI.kickoff(g, { locale: "en-US", timeZone: "America/Denver" }), "Fri · TBA");
  // ESPN's placeholder for an unset time is midnight Eastern: Saturday's game, not Friday's
  g.date = "2026-11-28T05:00Z"; // 10PM Friday in Denver
  assert.equal(UI.kickoff(g, { locale: "en-US", timeZone: "America/Denver" }), "Sat · TBA");
  assert.equal(UI.kickoff(g, { locale: "en-US", timeZone: "America/Los_Angeles" }), "Sat · TBA");
});

test("when: the line only before kickoff, TV until it's over", () => {
  const p = UI.when(pre(), { locale: "en-US", timeZone: "America/Denver" });
  assert.equal(p, "Fri 6PM · ABC · UTAH -2.5");
  assert.match(UI.when(live()), /LIVE<\/span> 2:21 - 4th · ESPN2$/);
  assert.equal(UI.when(final()), "Final");
});

test("card: slots in order, classes by state, chart and links switchable", () => {
  const html = UI.card(live(), { className: "mine", tags: "<i>T</i>", meta: "<i>M</i>", body: "<i>B</i>", afterChart: "<i>A</i>", foot: "<i>F</i>", below: "<i>W</i>", attrs: { "data-x": 'a"b', "on click": "bad" } });
  assert.match(html, /^<article class="cfb-card cfb-in mine" data-gid="401856874" data-x="a&quot;b">/);
  assert.doesNotMatch(html, /on click/);
  assert.match(html, /<span class="cfb-when">.*ESPN2 <i>T<\/i><\/span>/);
  const order = ["cfb-meta", "<i>T</i>", "<i>M</i>", "cfb-teams", "<i>B</i>", "cfb-wp", "<i>A</i>", "<i>F</i>", "cfb-links", "<i>W</i>"].map((s) => html.indexOf(s));
  assert.ok(order.every((x, i) => x >= 0 && (i === 0 || x > order[i - 1])), `order: ${order}`);
  assert.doesNotMatch(UI.card(live(), { chart: false }), /cfb-wp/);
  assert.doesNotMatch(UI.card(live(), { links: false }), /cfb-links|cfb-foot/);
  assert.doesNotMatch(UI.card(pre()), /cfb-wp/);
  assert.match(UI.card(final()), /class="cfb-card cfb-post"/);
  const c = live(); c.canceled = true;
  assert.match(UI.card(c), /class="cfb-card cfb-canceled"/);
});

test("escaping: nothing from the game model reaches the page as markup", () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const g = live();
  for (const s of [g.away, g.home]) Object.assign(s, { name: evil, abbr: evil, short: evil, record: evil, badge: evil, href: 'javascript:"x"' + evil, logo: evil, logoDark: evil + "2", color: evil, alt: evil });
  Object.assign(g, { id: evil, tv: evil, status: evil, line: evil });
  g.state = "in";
  const html = UI.card(g) + UI.chart(g) + UI.teams(g) + UI.links(g, { now: Date.now() });
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /onerror=alert\(1\)>/);
  assert.doesNotMatch(html, /fill:"/);
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.equal(UI.safeUrl("javascript:alert(1)"), "");
  // browsers drop tabs, newlines and leading controls before reading the scheme
  for (const bad of ["java\tscript:alert(1)", "java\nscript:alert(1)", "\x01javascript:alert(1)", " JAVASCRIPT:alert(1)", "jav&#x09;ascript:x".replace("&#x09;", "\t"), "vbscript:x", "data:image/svg+xml,<svg>"]) {
    assert.equal(UI.safeUrl(bad), "", JSON.stringify(bad));
  }
  assert.equal(UI.safeUrl("logos/utah.png"), "logos/utah.png");
  assert.equal(UI.safeUrl("//cdn.example/x.png"), "//cdn.example/x.png");
  assert.equal(UI.safeUrl(""), "");
  // images may also be inlined rasters (Title Paths' self-contained page); never in a link
  const png = "data:image/png;base64,iVBORw0KGgo=";
  assert.equal(UI.safeSrc(png), png);
  assert.equal(UI.safeUrl(png), "");
  assert.equal(UI.safeSrc("data:image/svg+xml;base64,PHN2Zz4="), "", "SVG can carry script");
  assert.equal(UI.safeSrc('data:image/png;base64,AAA"onerror=x'), "");
  assert.match(UI.logo({ logo: png }), /src="data:image\/png;base64,iVBORw0KGgo="/);
  assert.equal(UI.safeUrl(" data:text/html,x"), "");
  assert.equal(UI.safeUrl("https://a.espncdn.com/x.png"), "https://a.espncdn.com/x.png");
  assert.equal(UI.safeUrl("#utah"), "#utah");
});

test("every demo game renders a card", () => {
  for (const { title, game } of DEMO) {
    const html = UI.card(game, { now: Date.parse("2026-11-28T20:00Z") });
    assert.match(html, /^<article class="cfb-card/, title);
    assert.ok(html.includes(UI.esc(game.home.name)), title);
  }
});

test("CfbUI.version matches package.json (bump both together)", () => {
  assert.equal(UI.version, require("../package.json").version);
});

test("chart: the home team on top when a layout lists it first; colors passed in", () => {
  const g = live();
  const html = UI.chart(g, { top: "home", colors: ["#123456", "color-mix(in srgb, #abcdef 62%, #000)"] });
  const labs = [...html.matchAll(/<div class="cfb-wp-lab"><span>([A-Z]+)<i/g)].map((m) => m[1]);
  assert.deepEqual(labs, ["HOU", "BAY"]);
  assert.match(html, /aria-label="ESPN win probability: HOU 70%, BAY 30%"/);
  assert.match(html, /style="--cfb-fl:#123456;--cfb-fd:#[0-9a-f]{6}"/);
  assert.match(html, /style="--cfb-fl:color-mix\(in srgb, #abcdef 62%, #000\);--cfb-fd:color-mix\(in srgb, #abcdef 62%, #000\)"/);
  const away = UI.chart(g);
  const y = (h) => Number(h.match(/<polyline points="[^ ]+ ([\d.]+),([\d.]+)/)[2]);
  assert.equal(Math.round(y(html) + y(away)), 80, "flipped: the line mirrors about the middle");
  assert.doesNotMatch(UI.chart(g, { colors: ["red;background:url(x)", "#fff"] }), /url\(x\)/);
  const data = JSON.parse(html.match(/data-cfb-wp="([^"]+)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  assert.equal(data.flip, true);
});

test("ranks: a number to see, 'No. 12' to hear, the label and tooltip a site's", () => {
  const html = UI.teams(final());
  assert.match(html, /<span class="cfb-rk"><span class="cfb-vh">No\. <\/span>24<\/span>Washington/);
  assert.match(UI.teams(final(), { rankLabel: "CFP No.", rankTitle: "CFP ranking, Nov. 24" }), /<span class="cfb-rk" title="CFP ranking, Nov\. 24"><span class="cfb-vh">CFP No\. <\/span>24<\/span>/);
});

test("shownColor: a color that shows in each theme, the team's own where it can", () => {
  const L = UI.luminance;
  const navyGold = { color: "#00274c", alt: "#ffcb05" }, navyWhite = { color: "#061440", alt: "#ffffff" }, black = { color: "#000000" };
  assert.equal(UI.shownColor(navyGold, "light"), "#00274c", "navy shows on a light page");
  assert.equal(UI.shownColor(navyGold, "dark"), "#ffcb05", "too dark for a dark page: the alternate");
  const pale = UI.shownColor(navyWhite, "dark");
  assert.notEqual(pale, "#ffffff", "a white alternate would only be gray");
  assert.ok(L(pale) >= 0.12 && UI.colorDistance(pale, "#ffffff") > 60, `the navy, lightened: ${pale}`);
  assert.ok(L(UI.shownColor(black, "dark")) >= 0.12);
  assert.equal(UI.shownColor({ color: "#f5f5f5", alt: "#c8102e" }, "light"), "#c8102e", "near white on a light page: the alternate");
  assert.ok(L(UI.shownColor({ color: "#ffffff" }, "light")) <= 0.65, "or darkened");
  assert.equal(UI.shownColor({ color: "#be0000", alt: "#000000" }, "dark"), "#be0000", "a color that shows stays");
});

test("teamColors per theme: every demo team shows in both, and the chart carries both", () => {
  for (const { title, game } of DEMO) {
    for (const th of ["light", "dark"]) {
      const [a, h] = UI.teamColors(game.away, game.home, th);
      for (const c of [a, h]) assert.ok(th === "dark" ? UI.luminance(c) >= 0.07 : UI.luminance(c) <= 0.65, `${title}, ${th}: ${c}`);
    }
  }
  const g = DEMO.find((d) => d.title.startsWith("Live, made up: two dark")).game;
  assert.deepEqual(UI.teamColors(g.away, g.home, "light"), ["#000000", "#00225b"]);
  assert.deepEqual(UI.teamColors(g.away, g.home, "dark"), ["#d3bc8d", "#b5a67c"]);
  const html = UI.chart(g);
  assert.match(html, /style="--cfb-fl:#000000;--cfb-fd:#d3bc8d"/);
  assert.match(html, /style="--cfb-fl:#00225b;--cfb-fd:#b5a67c"/);
  assert.match(UI.chart(g, { colors: ["#000000", "#00225b"] }), /--cfb-fl:#000000;--cfb-fd:#(?!000000)[0-9a-f]{6}/, "a passed-in black is lightened for the dark theme");
});

test("titleMoveRows: a point or more, or any move that settles a team, biggest first", () => {
  const abbr = { 1: "TTU", 2: "BYU", 3: "ARIZ", 4: "UTAH", 5: "HOU", 6: "KSU" };
  const team = (id) => (abbr[id] ? { abbr: abbr[id] } : null);
  // Title Paths' TCU-TTU (big12champs#74): a 16-point clinch and knockout said so
  const rows = UI.titleMoveRows({ 1: [0.84, 1], 2: [0.16, 0], 3: [0.2, 0.1], 4: [0.996, 1], 5: [0.301, 0.304], 6: [0, 0], 99: [0.5, 0.9] }, { team });
  assert.deepEqual(rows.map((r) => [r.abbr, r.d, r.fate]), [["TTU", 16, "clinched"], ["BYU", -16, "out"], ["ARIZ", -10, ""], ["UTAH", 0, "clinched"]]);
  assert.deepEqual(UI.titleMoveRows({ 1: [0.5, "x"], 2: null }, { team }), [], "broken entries are left out");
  assert.deepEqual(UI.titleMoveRows(null), []);
});

test("titleMoveRows: simulated odds settle within half a point of either end", () => {
  const rows = UI.titleMoveRows({ a: [0.9, 0.996], b: [0.9, 0.99] }, { exact: false });
  assert.equal(rows.find((r) => r.id === "a").fate, "clinched");
  assert.equal(rows.find((r) => r.id === "b").fate, "");
  assert.equal(UI.settles(0.996, 1, true), true);
  assert.equal(UI.settles(0.996, 0.999, false), false);
});

test("titleMoves: the run, clinched and out in words, swings with arrows read in words, your team underlined", () => {
  const html = UI.titleMoves({ 1: [0.84, 1], 2: [0.16, 0], 3: [0.2, 0.1] }, { team: (id) => ({ abbr: { 1: "TTU", 2: "BYU", 3: '<b>X"' }[id] }), me: 2 });
  assert.match(html, /<span class="cfb-mv"><b>TTU<\/b><span class="cfb-delta cfb-up">clinched<\/span><\/span>/);
  assert.match(html, /<span class="cfb-mv cfb-me"><b>BYU<\/b><span class="cfb-delta cfb-down">out<\/span><\/span>/);
  assert.match(html, /<b>&lt;b&gt;X&quot;<\/b><span class="cfb-delta cfb-down"><span aria-hidden="true">&#9660;10<\/span><span class="cfb-vh"> down 10 points<\/span>/);
  assert.equal(UI.titleMoves({}), "");
});

test("line: a label, the run in a track that can scroll; nothing for nothing", () => {
  assert.equal(UI.line("Title odds", ""), "");
  const html = UI.line("Title <odds>", "<span>r</span>", { className: "gc-moved fresh" });
  assert.equal(html, '<div class="cfb-line gc-moved fresh"><span class="cfb-lbl">Title &lt;odds&gt;</span><div class="cfb-mv-track"><div class="cfb-mv-belt"><span class="cfb-mv-run"><span>r</span></span></div></div></div>');
});
