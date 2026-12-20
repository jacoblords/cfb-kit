/*! cfb-ui: game cards and win-probability charts shared by Title Paths and Gameday Stakes.
 * MIT License. https://github.com/jacoblords/cfb-kit/tree/main/ui
 *
 * No dependencies, no build. Load it as a classic script (window.CfbUI) or require() it (tests,
 * Node). Every builder returns an HTML string; attach() wires up the charts' scrubbing.
 *
 * Text from the game model is escaped here. The slot options (meta, body, foot, below) take HTML
 * that the calling page has already built and escaped itself.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.CfbUI = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /**
   * @typedef {Object} Side
   * @property {string} id            ESPN team id
   * @property {string} abbr          "UTAH"
   * @property {string} name          Display name, "Utah"
   * @property {string} [short]       ESPN's short name, "Utah" or "Kansas St" (r/CFB thread search)
   * @property {number} [rank]        Poll rank, shown before the name
   * @property {string} [record]      "11-1"
   * @property {string} [logo]        Logo URL
   * @property {string} [logoDark]    Logo URL for dark backgrounds
   * @property {string} [color]       "#be0000"
   * @property {string} [alt]         Alternate color, used when the two teams' colors are too alike
   * @property {number} [score]
   * @property {number} [winOdds]     Pregame odds of winning, 0-1
   * @property {boolean} [ball]       Has the ball (games under way)
   * @property {string} [href]        Link for the team's name
   * @property {string} [badge]       Short tag after the name ("you", "pick")
   *
   * @typedef {Object} WinProb
   * @property {Array<[number, number]>} pts           [seconds from kickoff, home odds in thousandths]
   * @property {Array<[number, number, number]>} [sc]  [seconds from kickoff, away, home] at each score change
   * @property {number} [scTo]   The track is known only up to this second (a live feed ahead of it)
   * @property {boolean} [final] ESPN calls the game over
   *
   * @typedef {Object} Game
   * @property {string} id               ESPN game id
   * @property {string} date             Kickoff, ISO 8601
   * @property {boolean} [timeValid]     false: kickoff time not set yet
   * @property {"pre"|"in"|"post"} state
   * @property {boolean} [canceled]
   * @property {boolean} [postponed]
   * @property {string} [status]         Live detail, "7:35 - 4th"
   * @property {string} [tv]
   * @property {string} [line]           "UTAH -2.5"
   * @property {boolean} [neutral]
   * @property {Side} away
   * @property {Side} home
   * @property {"away"|"home"|null} [winner]
   * @property {WinProb} [wp]
   */

  const MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => MAP[c]);
  /** A URL safe to put in href or src: http(s), or relative to the page. Anything with another
   * scheme (javascript:, data:) becomes "". It's parsed the way a browser parses it (which drops
   * tabs, newlines and leading control characters, so "java\tscript:" is javascript:), and
   * judged by the scheme that parse finds. */
  function safeUrl(u) {
    const s = String(u == null ? "" : u);
    if (!s.trim()) return "";
    try {
      return /^https?:$/.test(new URL(s, "https://relative.invalid/").protocol) ? s : "";
    } catch (e) {
      return "";
    }
  }

  /** An image source: what safeUrl() allows, plus an inlined raster image (data:image/png and
   * the like, base64), which can't run script in an <img>. */
  function safeSrc(u) {
    const s = String(u == null ? "" : u);
    return /^data:image\/(png|gif|jpeg|webp|avif);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : safeUrl(s);
  }

  // ---------- numbers ----------

  /** A win probability as text: whole percents, one decimal past 99 or under 1, never a false
   * 100% or 0% unless the game is final. */
  function winPct(p, final) {
    if (p == null || !Number.isFinite(p)) return "";
    if (final) return Math.round(p * 100) + "%";
    p = Math.min(Math.max(p, 0.001), 0.999);
    return (p * 100).toFixed(p < 0.01 || p > 0.99 ? 1 : 0) + "%";
  }

  // College overtime has no clock: past regulation (3600s), each period gets OT_SECONDS of
  // chart time, and a moment in it reads as its period ("OT", "2OT", ...).
  const OT_SECONDS = 120;

  /** The overtime period a moment falls in: 0 in regulation, 1 for "OT", 2 for "2OT", ... A
   * period's slot ends at, and includes, its last second, so a point filed at the end of its
   * period (the way the sites timed overtime plays before 0.7.0) stays in that period. */
  function otPeriod(t) {
    return t <= 3600 ? 0 : Math.ceil((t - 3600) / OT_SECONDS);
  }

  const otName = (n) => (n === 1 ? "OT" : `${n}OT`);

  /** "1st 7:35" for a moment in seconds from kickoff; "OT", "2OT", ... past regulation. */
  function clockAt(t) {
    if (t >= 3600) return otName(Math.max(1, otPeriod(t)));
    const q = Math.floor(t / 900), left = 900 - (t % 900);
    return `${["1st", "2nd", "3rd", "4th"][q]} ${Math.floor(left / 60)}:${String(Math.round(left % 60)).padStart(2, "0")}`;
  }

  /** The score at a moment: the last change at or before it, or null past what the track covers. */
  function scoreAt(sc, t, scTo) {
    if (!sc || !sc.length || t > (scTo == null ? Infinity : scTo)) return null;
    let s = null;
    for (const e of sc) {
      if (e[0] > t) break;
      s = e;
    }
    return s;
  }

  // ---------- colors ----------

  const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : /^#[0-9a-f]{3}$/i.test(c || "") ? "#" + c.slice(1).replace(/./g, "$&$&") : "#666666");
  const rgb = (c) => [1, 3, 5].map((k) => parseInt(safeColor(c).slice(k, k + 2), 16));
  const colorDistance = (x, y) => { const a = rgb(x), b = rgb(y); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); };
  /** WCAG relative luminance, 0 (black) to 1 (white). */
  const luminance = (c) => {
    const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  /** A hex color mixed toward another: t = 0 is a, 1 is b. */
  const mix = (a, b, t) => "#" + rgb(a).map((v, k) => Math.round(v + (rgb(b)[k] - v) * t).toString(16).padStart(2, "0")).join("");

  // The chart shades each team's side lightly (30%), so a color has to stand apart from the page
  // behind it: not near white on a light page, and not near black, or a navy or maroon nearly as
  // dark, on a dark one. Each theme gets its own pair.
  const SHOWS = { light: (c) => luminance(c) <= 0.65, dark: (c) => luminance(c) >= 0.07 };
  // An alternate is taken only when it's a color, not white or black (most teams' second color),
  // which would show only as gray.
  const altShows = (c, th) => SHOWS[th](c) && luminance(c) >= 0.03 && luminance(c) < 0.7;

  /** A team's color for one theme: its own if it shows there, else its alternate if that shows,
   * else its own lightened (dark theme) or darkened (light theme) until it does. */
  function shownColor(t, theme) {
    const shows = SHOWS[theme] || SHOWS.light;
    const own = safeColor(t && t.color);
    if (shows(own)) return own;
    if (t && t.alt && altShows(safeColor(t.alt), theme === "dark" ? "dark" : "light")) return safeColor(t.alt);
    const toward = theme === "dark" ? "#ffffff" : "#000000";
    for (let k = 1; k <= 10; k++) { const c = mix(own, toward, k / 10); if (shows(c) && (theme !== "dark" || luminance(c) >= 0.12)) return c; }
    return theme === "dark" ? "#8a919c" : "#5d6576";
  }

  /** Two colors that tell the teams apart in one theme ("light", the default, or "dark"): each
   * team's own as it shows there (shownColor), unless the two are too alike, when one takes its
   * alternate if that shows and stands apart. When neither does, both keep their own; the
   * chart's halves still say which is which. */
  function teamColors(a, b, theme) {
    const th = theme === "dark" ? "dark" : "light";
    let ca = shownColor(a, th), cb = shownColor(b, th);
    if (colorDistance(ca, cb) < 90) {
      const alt = (t, mine, other) => (t && t.alt && safeColor(t.alt) !== mine && altShows(safeColor(t.alt), th) && colorDistance(safeColor(t.alt), other) >= 90 ? safeColor(t.alt) : null);
      const fa = alt(a, ca, cb), fb = fa ? null : alt(b, cb, ca);
      if (fa) ca = fa; else if (fb) cb = fb;
    }
    return [ca, cb];
  }

  /** A passed-in color for the dark theme: a hex color too dark to show there, lightened as
   * shownColor() does; anything else (a color-mix() from a light color) as it is. */
  const darkFill = (c) => (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c) ? shownColor({ color: c }, "dark") : c);

  // ---------- small pieces ----------

  /** The team with the ball: a small football, outlined in white so it reads on a team color. */
  const BALL = '<svg class="cfb-ball" viewBox="0 0 22 14" role="img" aria-label="Has the ball"><title>Has the ball</title><ellipse cx="11" cy="7" rx="10" ry="6" fill="#8a4b22" stroke="#fff" stroke-width="1.2"/><path d="M7 7h8M9 5.4v3.2M11 5.4v3.2M13 5.4v3.2" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/></svg>';

  /** A team's logo, with its dark-background logo swapped in by CSS in dark mode. */
  function logo(side, cls) {
    const c = "cfb-logo" + (cls ? " " + cls : "");
    if (!side || !safeSrc(side.logo)) return `<span class="${c}" aria-hidden="true"></span>`;
    if (!safeSrc(side.logoDark) || side.logoDark === side.logo) return `<img class="${c}" alt="" loading="lazy" src="${esc(safeSrc(side.logo))}">`;
    return `<img class="${c} cfb-light" alt="" loading="lazy" src="${esc(safeSrc(side.logo))}"><img class="${c} cfb-dark" alt="" loading="lazy" src="${esc(safeSrc(side.logoDark))}">`;
  }

  /** "Sat 7:30PM", "Sat · TBA". opts: withDay (default true), locale, timeZone.
   * A kickoff time not set yet (timeValid false) is ESPN's placeholder of midnight Eastern, so its
   * day is read in Eastern (UTC less five hours), not the reader's zone, where it'd be a day early. */
  function kickoff(g, opts) {
    const o = opts || {};
    const d = new Date(g.date);
    if (g.timeValid === false) {
      const day = new Date(d.getTime() - 5 * 3600e3).toLocaleDateString(o.locale, { weekday: "short", timeZone: "UTC" });
      return o.withDay === false ? "TBA" : `${day} · TBA`;
    }
    const day = d.toLocaleDateString(o.locale, { weekday: "short", timeZone: o.timeZone });
    const t = d.toLocaleTimeString(o.locale, { hour: "numeric", minute: "2-digit", timeZone: o.timeZone }).replace(":00", "").replace(/\s/g, "");
    return o.withDay === false ? t : `${day} ${t}`;
  }

  const scored = (g) => !g.canceled && (g.state === "in" || g.state === "post");

  /** Status line: LIVE and the clock, Final, Canceled, or the kickoff; then TV and the line. */
  function when(g, opts) {
    const s = g.canceled ? "Canceled" : g.postponed ? "Postponed"
      : g.state === "in" ? `<span class="cfb-pill cfb-live">LIVE</span> ${esc(g.status || "")}`
      : g.state === "post" ? esc(g.status && /final/i.test(g.status) ? g.status : "Final")
      : esc(kickoff(g, opts));
    const bits = [s, g.tv && g.state !== "post" ? esc(g.tv) : "", g.line && g.state === "pre" ? esc(g.line) : ""];
    return bits.filter(Boolean).join(" · ");
  }

  /** Away over home: logo, rank, name, ball, record, badge, and the score once it's on (the
   * leader's or winner's bold, the loser faded) or the pregame odds. opts.odds: "favorite"
   * (default), "both" or "none". opts.rankLabel: what a screen reader hears before a rank
   * ("No.", the default, or "CFP No."); opts.rankTitle: its tooltip. */
  function teams(g, opts) {
    const o = opts || {};
    const on = scored(g);
    const row = (key) => {
      const s = g[key], other = g[key === "home" ? "away" : "home"];
      const cls = g.state === "post" && g.winner ? (g.winner === key ? "cfb-won" : "cfb-lost")
        : on && s.score != null && other.score != null && s.score > other.score ? "cfb-ahead" : "";
      let right = "";
      if (on && s.score != null) right = esc(s.score);
      else if (!on && !g.canceled && !g.postponed && g.state === "pre" && s.winOdds != null && (o.odds === "both" || (o.odds !== "none" && s.winOdds >= 0.5))) {
        right = `<span class="cfb-odds" title="ESPN's odds of winning">${winPct(s.winOdds)}</span>`;
      }
      const name = safeUrl(s.href) ? `<a class="cfb-tlink" href="${esc(safeUrl(s.href))}">${esc(s.name)}</a>` : esc(s.name);
      return `<div class="cfb-trow ${cls}">${logo(s)}<span class="cfb-nm">${s.rank ? `<span class="cfb-rk"${o.rankTitle ? ` title="${esc(o.rankTitle)}"` : ""}><span class="cfb-vh">${esc(o.rankLabel || "No.")} </span>${esc(s.rank)}</span>` : ""}${name}${g.state === "in" && s.ball ? BALL : ""}${s.record ? `<span class="cfb-rec">${esc(s.record)}</span>` : ""}${s.badge ? `<span class="cfb-badge">${esc(s.badge)}</span>` : ""}</span><span class="cfb-sc">${right}</span></div>`;
    };
    return `<div class="cfb-teams">${row("away")}${row("home")}</div>`;
  }

  /** r/CFB game threads are posted by u/CFB_Referee with full school names, while ESPN's short
   * names abbreviate ("Kansas St"), so the search asks for the title words the names agree on.
   * Every term is ANDed: without it Reddit matches any one of them. */
  function threadQuery(g) {
    const words = (s) => String((s && (s.short || s.name)) || "").split(/\s+/).filter((w) => w && !/^(st\.?|state)$/i.test(w) && /^[\p{L}\p{N}&'.-]+$/u.test(w));
    return ["author:CFB_Referee", 'title:"Game Thread"', ...[...words(g.away), ...words(g.home)].map((w) => "title:" + w)].join(" AND ");
  }

  /** ESPN Gamecast, the r/CFB game thread (from two hours before kickoff, when the newest match
   * is this year's thread), and live posts on X. opts.now: the time (ms), for tests. */
  function links(g, opts) {
    const now = (opts && opts.now) != null ? opts.now : Date.now();
    const threadOpen = !g.canceled && g.timeValid !== false && now >= new Date(g.date).getTime() - 2 * 3600e3;
    const ext = 'target="_blank" rel="noopener"';
    return `<div class="cfb-links"><a href="https://www.espn.com/college-football/game/_/gameId/${encodeURIComponent(g.id)}" ${ext} title="ESPN Gamecast">ESPN</a>${threadOpen ? `<a href="https://www.reddit.com/r/CFB/search/?q=${encodeURIComponent(threadQuery(g))}&amp;restrict_sr=1&amp;sort=new" ${ext} title="The r/CFB game thread">r/CFB</a>` : ""}<a href="https://x.com/search?q=${encodeURIComponent(`${g.away.name} ${g.home.name}`)}&amp;f=live" ${ext} title="Live posts on X">X</a></div>`;
  }

  // ---------- the chart ----------

  let charts = 0; // ids for each chart's clip paths: a game's chart can be on the page twice

  /** Points stacked on one instant at the end of an overtime period, the way the sites timed
   * overtime plays before 0.7.0, spaced evenly across that period in order instead: stacked,
   * each overtime drew as a vertical line. Points already spread through a period are kept. */
  function spreadOvertime(pts) {
    const out = pts.map((p) => p.slice());
    for (let i = 0; i < out.length;) {
      let j = i;
      while (j + 1 < out.length && out[j + 1][0] === out[i][0]) j++;
      const t = out[i][0], n = otPeriod(t);
      if (n > 0 && j > i && t === 3600 + n * OT_SECONDS) {
        const start = t - OT_SECONDS, k = j - i + 1;
        for (let m = 0; m < k; m++) out[i + m][0] = start + Math.round(((m + 1) * OT_SECONDS) / k);
      }
      i = j + 1;
    }
    return out;
  }

  /** The points a chart draws: in game order, and for a final game ending at its winner (ESPN's
   * last play-by-play point can stop short of the result). */
  function chartPoints(g) {
    let pts = ((g.wp && g.wp.pts) || []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    pts = spreadOvertime(pts.filter((p, i) => i === 0 || p[0] >= pts[i - 1][0]));
    const end = g.state === "post" && g.winner ? (g.winner === "home" ? 1000 : 0) : null;
    if (end != null && pts.length && pts[pts.length - 1][1] !== end) pts = [...pts, [pts[pts.length - 1][0], end]];
    return pts;
  }

  /** ESPN's in-game win probability: away on top, home below, shaded toward whoever leads in that
   * team's color, with quarter lines, a line at the end of regulation and one between overtime
   * periods. Scrub it (pointer, finger, or arrow keys once focused) for
   * the clock, both teams' odds and the score at that moment. Empty when there's nothing to draw.
   * opts.label   the accessible name's lead ("ESPN win probability")
   * opts.top     "away" (default) or "home": the team drawn on top, to match a layout that lists
   *              the home team first
   * opts.colors  [top, bottom] fill colors, in place of teamColors() (a hex color, or a
   *              color-mix() of them); a hex color too dark for the dark theme is lightened there */
  function chart(g, opts) {
    const o = opts || {};
    const pts = chartPoints(g);
    if (pts.length < 2 || g.canceled) return "";
    const W = 300, H = 80, mid = H / 2, last = pts[pts.length - 1];
    // an overtime game's axis runs to the end of its last period's slot
    const ots = otPeriod(last[0]), tMax = 3600 + ots * OT_SECONDS;
    const flip = o.top === "home";
    const [A, B] = flip ? [g.home, g.away] : [g.away, g.home]; // top, bottom
    // y grows down, and the top team's side is up: plot the bottom team's odds
    const X = (t) => ((t / tMax) * W).toFixed(1), Y = (v) => ((Math.min(Math.max(flip ? 1000 - v : v, 0), 1000) / 1000) * H).toFixed(1);
    const line = pts.map(([t, v]) => `${X(t)},${Y(v)}`).join(" ");
    const area = `0,${mid} ${line} ${X(last[0])},${mid}`;
    const fill = (c) => (/^(#[0-9a-f]{3}([0-9a-f]{3})?|color-mix\(in srgb,[#0-9a-z%., ]+\))$/i.test(String(c || "")) ? c : null);
    // each side's fill in the light and the dark theme; the stylesheet picks by the page's theme
    const given = [fill(o.colors && o.colors[0]), fill(o.colors && o.colors[1])];
    const lightPair = teamColors(A, B, "light"), darkPair = teamColors(A, B, "dark");
    const [ca, ch] = [0, 1].map((k) => `--cfb-fl:${given[k] || lightPair[k]};--cfb-fd:${given[k] ? darkFill(given[k]) : darkPair[k]}`);
    const id = "cfbwp" + String(g.id).replace(/[^0-9A-Za-z]/g, "") + "_" + ++charts;
    const ends = [900, 1800, 2700, ...Array.from({ length: ots }, (_, n) => 3600 + n * OT_SECONDS)];
    const quarters = ends.map((t) => `<line x1="${X(t)}" x2="${X(t)}" y1="0" y2="${H}" class="cfb-q"/>`).join("");
    const at = (t, s) => `<span style="left:${((t / tMax) * 100).toFixed(1)}%">${s}</span>`;
    // an overtime is a few percent of the width, too narrow for a label each: one label across
    // them says how many there were, and the lines between them and the readout tell them apart
    const otLabels = ots ? at((3600 + tMax) / 2, otName(ots)) : "";
    const qLabels = ["1st", "2nd", "3rd", "4th"].map((q, n) => at(n * 900 + 450, q)).join("") + otLabels;
    const final = g.state === "post" || !!(g.wp && g.wp.final);
    const now = last[1] / 1000;
    // The track covers the whole chart unless a live feed has drawn past it and the score has
    // moved on since: then the moments after it have no score to show.
    const sc = (g.wp && g.wp.sc) || null, end = sc && sc[sc.length - 1];
    const settled = end && end[1] === g.away.score && end[2] === g.home.score;
    const scTo = g.wp && g.wp.scTo != null && !settled ? g.wp.scTo : null;
    const data = { pts, tMax, final, sc, scTo, away: g.away.abbr || g.away.name, home: g.home.abbr || g.home.name, flip };
    const lab = (s, p) => `<div class="cfb-wp-lab"><span>${esc(s.abbr || s.name)}<i class="cfb-wp-s"></i></span><b data-now="${winPct(p, final)}">${winPct(p, final)}</b></div>`;
    const pA = flip ? now : 1 - now; // the top team's odds
    const label = `${o.label || "ESPN win probability"}: ${A.abbr || A.name} ${winPct(pA, final)}, ${B.abbr || B.name} ${winPct(1 - pA, final)}`;
    return `<figure class="cfb-wp" aria-label="${esc(label)}">${lab(A, pA)}<div class="cfb-wp-plot" tabindex="0" role="slider" aria-label="${esc(label)}. Use the arrow keys to move through the game." aria-valuemin="0" aria-valuemax="${pts.length - 1}" aria-valuenow="${pts.length - 1}" aria-valuetext="${esc(label)}" data-cfb-wp="${esc(JSON.stringify(data))}"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true" focusable="false"><defs><clipPath id="${id}a"><rect x="0" y="0" width="${W}" height="${mid}"/></clipPath><clipPath id="${id}h"><rect x="0" y="${mid}" width="${W}" height="${mid}"/></clipPath></defs>${quarters}<line x1="0" x2="${W}" y1="${mid}" y2="${mid}" class="cfb-m"/><polygon points="${area}" style="${ca}" clip-path="url(#${id}a)" class="cfb-f"/><polygon points="${area}" style="${ch}" clip-path="url(#${id}h)" class="cfb-f"/><polyline points="${line}" class="cfb-l"/></svg><div class="cfb-wp-hl" hidden><span class="cfb-wp-t"></span></div></div><div class="cfb-wp-q" aria-hidden="true">${qLabels}</div>${lab(B, 1 - pA)}</figure>`;
  }

  /** What a chart shows at point i: the moment, the clock ("Final" at the end of a final game),
   * both teams' odds, and the score then (null where the track doesn't reach). */
  function readout(data, i) {
    const pts = data.pts, lastI = pts.length - 1;
    i = Math.min(Math.max(i, 0), lastI);
    const [t, v] = pts[i], p = v / 1000, fin = data.final && i === lastI;
    const s = scoreAt(data.sc, t, data.scTo);
    return {
      i, t, pHome: p,
      clock: fin ? "Final" : clockAt(t),
      away: winPct(1 - p, fin), home: winPct(p, fin),
      score: s ? { away: s[1], home: s[2] } : null,
    };
  }

  /** The point at or before a fraction (0-1) of the chart's width, or -1 past the last play. */
  function indexAt(data, frac) {
    const t = Math.min(1, Math.max(0, frac)) * data.tMax, pts = data.pts;
    if (t > pts[pts.length - 1][0]) return -1;
    let lo = 0, hi = pts.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (pts[m][0] <= t) lo = m; else hi = m - 1; }
    return lo;
  }

  const dataCache = new WeakMap();
  const dataOf = (plot) => {
    let d = dataCache.get(plot);
    if (!d) { try { d = JSON.parse(plot.getAttribute("data-cfb-wp")); } catch (e) { d = null; } if (d) dataCache.set(plot, d); }
    return d;
  };
  const plotOf = (el) => (el && el.closest ? el.closest(".cfb-wp-plot") : null);

  function show(plot, i) {
    const data = dataOf(plot), fig = plot.closest(".cfb-wp");
    if (!data || !fig) return;
    if (i < 0) return reset(plot);
    const r = readout(data, i);
    const hl = plot.querySelector(".cfb-wp-hl");
    hl.hidden = false;
    hl.style.left = `${((r.t / data.tMax) * 100).toFixed(2)}%`;
    hl.querySelector(".cfb-wp-t").textContent = r.clock;
    const [top, bottom] = fig.querySelectorAll(".cfb-wp-lab b");
    const [sTop, sBottom] = fig.querySelectorAll(".cfb-wp-s");
    const [kTop, kBottom] = data.flip ? ["home", "away"] : ["away", "home"];
    top.textContent = r[kTop]; bottom.textContent = r[kBottom];
    sTop.textContent = r.score ? r.score[kTop] : ""; sBottom.textContent = r.score ? r.score[kBottom] : "";
    plot.setAttribute("aria-valuenow", String(r.i));
    plot.setAttribute("aria-valuetext", `${r.clock}: ${data.away} ${r.away}, ${data.home} ${r.home}${r.score ? `, score ${r.score.away}-${r.score.home}` : ""}`);
    plot._cfbAt = r.i;
  }

  function reset(plot) {
    const fig = plot.closest(".cfb-wp"), data = dataOf(plot);
    const hl = plot.querySelector(".cfb-wp-hl");
    if (hl) hl.hidden = true;
    if (!fig) return;
    for (const b of fig.querySelectorAll(".cfb-wp-lab b")) b.textContent = b.getAttribute("data-now");
    for (const s of fig.querySelectorAll(".cfb-wp-s")) s.textContent = "";
    if (data) plot.setAttribute("aria-valuenow", String(data.pts.length - 1));
    plot._cfbAt = undefined;
  }

  function fromPointer(e) {
    const plot = plotOf(e.target);
    if (!plot) return;
    const data = dataOf(plot);
    if (!data) return;
    const box = plot.getBoundingClientRect();
    show(plot, indexAt(data, box.width ? (e.clientX - box.left) / box.width : 1));
  }

  function fromKey(e) {
    const plot = plotOf(e.target);
    if (!plot || e.target !== plot) return;
    const data = dataOf(plot);
    if (!data) return;
    const lastI = data.pts.length - 1, at = plot._cfbAt == null ? lastI : plot._cfbAt;
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
    if (step) show(plot, Math.min(Math.max(at + step, 0), lastI));
    else if (e.key === "Home") show(plot, 0);
    else if (e.key === "End") show(plot, lastI);
    else if (e.key === "Escape") reset(plot);
    else return;
    e.preventDefault();
  }

  /** Wires up every chart under root (default: document), now and as charts are redrawn: event
   * delegation, so call it once. Returns a function that undoes it. */
  function attach(rootEl) {
    const r = rootEl || document;
    if (r._cfbDetach) return r._cfbDetach;
    // A mouse leaving the chart resets it. A finger lifting doesn't: the moment it last touched
    // stays up until the next touch somewhere else, so a tap can be read.
    let held = null;
    const out = (e) => { const p = plotOf(e.target); if (p && e.pointerType !== "touch" && plotOf(e.relatedTarget) !== p && e.target.ownerDocument.activeElement !== p) reset(p); };
    const down = (e) => {
      const p = plotOf(e.target);
      if (held && held !== p) { reset(held); held = null; }
      if (p && e.pointerType === "touch") held = p;
      fromPointer(e);
    };
    const blur = (e) => { const p = plotOf(e.target); if (p && e.target === p) reset(p); };
    r.addEventListener("pointermove", fromPointer);
    r.addEventListener("pointerdown", down);
    r.addEventListener("pointerout", out);
    r.addEventListener("keydown", fromKey);
    r.addEventListener("focusout", blur);
    r._cfbDetach = () => {
      r.removeEventListener("pointermove", fromPointer);
      r.removeEventListener("pointerdown", down);
      r.removeEventListener("pointerout", out);
      r.removeEventListener("keydown", fromKey);
      r.removeEventListener("focusout", blur);
      delete r._cfbDetach;
    };
    return r._cfbDetach;
  }

  // ---------- what a result did: title odds, and lines that scroll when they're long ----------

  /** Whether a move settled a team's fate: from in doubt to certain, either way. Recorded moves
   * are exact (0 and 1 are proofs); a simulated pair counts within half a point of either end,
   * since a sample that never went the other way isn't a proof. */
  function settles(a, b, exact) {
    const end = exact === false ? (p) => p <= 0.005 || p >= 0.995 : (p) => p <= 0 || p >= 1;
    return end(a) !== end(b);
  }

  /** What a finished game did to the title races, as rows: each team it moved by a point or more,
   * and any it clinched or knocked out by any amount (which reads "clinched" or "out" in place of
   * its swing, whether it was 16 points or rounds away). Biggest swing first.
   * moved: {team id: [odds before, odds after]}. opts.team(id): the team ({abbr}) or null to leave
   * it out (one the site doesn't show). opts.exact: false for simulated odds. */
  function titleMoveRows(moved, opts) {
    const o = opts || {};
    if (!moved || typeof moved !== "object") return [];
    return Object.entries(moved)
      .map(([id, v]) => {
        const ok = Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
        const d = ok ? Math.round((v[1] - v[0]) * 100) : 0;
        const fate = ok && settles(v[0], v[1], o.exact) ? (v[1] >= (o.exact === false ? 0.995 : 1) ? "clinched" : "out") : "";
        const t = o.team ? o.team(id) : { abbr: id };
        return { id, abbr: t && (t.abbr || t.name), d, fate, before: ok ? v[0] : null, after: ok ? v[1] : null };
      })
      .filter((r) => r.abbr && (r.d !== 0 || r.fate))
      .sort((x, y) => Math.abs(y.d) - Math.abs(x.d) || y.d - x.d || (x.fate === "clinched" ? -1 : y.fate === "clinched" ? 1 : 0));
  }

  /** titleMoveRows() as a run of entries for line(): "TTU clinched · BYU out · ARIZ ▼10", the
   * site's own team (opts.me, an id) underlined. "" when nothing moved. */
  function titleMoves(moved, opts) {
    const o = opts || {};
    return titleMoveRows(moved, o).map(({ id, abbr, d, fate }) => `<span class="cfb-mv${o.me != null && String(o.me) === id ? " cfb-me" : ""}"><b>${esc(abbr)}</b>${fate
      ? `<span class="cfb-delta ${fate === "clinched" ? "cfb-up" : "cfb-down"}">${fate}</span>`
      : `<span class="cfb-delta ${d > 0 ? "cfb-up" : "cfb-down"}"><span aria-hidden="true">${d > 0 ? "&#9650;" : "&#9660;"}${Math.abs(d)}</span><span class="cfb-vh"> ${d > 0 ? "up" : "down"} ${Math.abs(d)} point${Math.abs(d) === 1 ? "" : "s"}</span></span>`}</span>`).join("");
  }

  /** A labeled line of entries ("Title odds", then titleMoves()' run, or a site's own <span
   * class="cfb-mv"> entries), which scrolls as a ticker when it's too long for its card (see
   * tickers()). run is HTML; label is text. opts.className: extra classes. "" for an empty run. */
  function line(label, run, opts) {
    if (!run) return "";
    const o = opts || {};
    return `<div class="cfb-line${o.className ? " " + esc(o.className) : ""}"><span class="cfb-lbl">${esc(label)}</span><div class="cfb-mv-track"><div class="cfb-mv-belt"><span class="cfb-mv-run">${run}</span></div></div></div>`;
  }

  /** Starts the ticker on every line under root (default: document) too long for its width: the
   * run twice over, sliding by one copy, paused on hover or focus, still under reduced motion.
   * Call it after drawing; a line already ticking, or hidden (no width yet), is left for later. */
  function tickers(rootEl) {
    const r = rootEl || (typeof document !== "undefined" ? document : null);
    if (!r || !r.querySelectorAll) return;
    for (const t of r.querySelectorAll(".cfb-mv-track")) {
      const belt = t.firstElementChild, run = belt && belt.firstElementChild;
      if (!run || t.classList.contains("cfb-tick") || !t.clientWidth || run.scrollWidth <= t.clientWidth + 1) continue;
      const copy = run.cloneNode(true);
      copy.setAttribute("aria-hidden", "true");
      belt.appendChild(copy);
      t.classList.add("cfb-tick");
      t.style.setProperty("--cfb-dur", `${Math.max(8, run.scrollWidth / 30).toFixed(1)}s`); // about 30px a second
    }
  }

  // ---------- the card ----------

  const attrs = (a) => Object.entries(a || {}).filter(([k]) => /^[a-z][a-z0-9-]*$/i.test(k)).map(([k, v]) => ` ${k}="${esc(v)}"`).join("");

  /** A game card: status, teams, chart and links, with slots for each site's own content.
   * opts:
   *   className  extra classes for the card
   *   attrs      extra attributes ({ "data-why": "123", style: "--pick:#c00" }); values are escaped
   *   tags       HTML after the status, on its left ("Biggest", "Upset" pills)
   *   meta       HTML at the right of the status line (stars)
   *   body       HTML after the teams (a verdict, a reason, a stakes table)
   *   chart      true / false; default: when there's a chart to draw
   *   afterChart HTML after the chart (what the result did, live odds without a chart)
   *   foot       HTML at the left of the footer (a "Why" button)
   *   links      false to leave out the ESPN / r/CFB / X links
   *   below      HTML after the footer (an expanding panel)
   *   odds, rankLabel, rankTitle, now, locale, timeZone, label, top, colors: passed to teams(),
   *              links(), kickoff(), chart() */
  function card(g, opts) {
    const o = opts || {};
    const st = g.canceled ? "canceled" : g.state;
    const showChart = o.chart !== false && (o.chart === true || scored(g));
    return `<article class="cfb-card cfb-${st}${o.className ? " " + esc(o.className) : ""}" data-gid="${esc(g.id)}"${attrs(o.attrs)}><div class="cfb-meta"><span class="cfb-when">${when(g, o)}${o.tags ? " " + o.tags : ""}</span>${o.meta ? `<span class="cfb-meta-r">${o.meta}</span>` : ""}</div>${teams(g, o)}${o.body || ""}${showChart ? chart(g, o) : ""}${o.afterChart || ""}${o.foot || o.links !== false ? `<div class="cfb-foot">${o.foot || "<span></span>"}${o.links !== false ? links(g, o) : ""}</div>` : ""}${o.below || ""}</article>`;
  }

  return {
    version: "0.8.0",
    esc, safeUrl, safeSrc, winPct, clockAt, otPeriod, scoreAt,
    safeColor, colorDistance, luminance, teamColors, shownColor,
    BALL, logo, kickoff, when, teams, threadQuery, links,
    chartPoints, chart, readout, indexAt, attach,
    settles, titleMoveRows, titleMoves, line, tickers,
    card,
  };
});
