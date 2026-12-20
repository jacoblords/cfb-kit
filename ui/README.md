# cfb-ui

The game card and in-game win-probability chart that [Title Paths](https://titlepaths.com) and
[Gameday Stakes](https://gamedaystakes.com) share: one script, one stylesheet, no dependencies,
no build step.

![Demo page](https://raw.githubusercontent.com/jacoblords/cfb-kit/main/ui/demo.png)

- **Card:** status (LIVE with the clock, Final, kickoff), TV, line, the two teams away over home
  (logo, rank, record, who has the ball, score or pregame odds), the chart, and ESPN / r/CFB / X
  links. Slots take each site's own content: stars, a verdict, a stakes table, a "Why" panel.
- **Chart:** ESPN's win probability, away on top and home below, shaded toward the leader in that
  team's color, in a shade that shows in the page's theme (taking a team's alternate color when
  the two are too alike). Scrub it with a
  mouse, a finger or the arrow keys to see the clock, both teams' odds and the score at that
  moment.

Try it: `npm run demo`, then open http://localhost:8790/ui/demo.html.

Team logos come from wherever a site's data points (ESPN's servers, in the demo); cfb-ui stores
none. They belong to their schools: see [NOTICE](../NOTICE).

## Use it

```html
<link rel="stylesheet" href="vendor/cfb-kit/ui/cfb-ui.css">
<script src="vendor/cfb-kit/ui/cfb-ui.js"></script>
<script>
  CfbUI.attach(document); // once: wires up every chart, including ones drawn later
  el.innerHTML = CfbUI.card(game, { meta: starsHTML, body: verdictHTML });
</script>
```

In Node (tests, server rendering): `const CfbUI = require("cfb-kit/ui/cfb-ui.js")`.

### Getting the files into a site

Add cfb-kit as a git submodule pinned to a release tag, and serve the two files with the site:

```bash
git submodule add https://github.com/jacoblords/cfb-kit vendor/cfb-kit
git -C vendor/cfb-kit checkout v0.2.0
git add .gitmodules vendor/cfb-kit
```

CI and deploy workflows need `submodules: true` on `actions/checkout`. To upgrade, check out a
newer tag in `vendor/cfb-kit` and commit the new pin in its own PR. Read the
[changelog](../CHANGELOG.md) first.

## The game model

Each site converts its own data into this shape (an "adapter", a dozen lines). The full
definitions, with every field, are the JSDoc typedefs at the top of `cfb-ui.js`.

```js
{
  id: "401856874", date: "2026-11-29T02:30Z", timeValid: true,
  state: "in",                       // "pre" | "in" | "post"
  canceled: false, postponed: false,
  status: "2:21 - 4th", tv: "ESPN2", line: "HOU -3.5", neutral: false,
  winner: null,                      // "away" | "home" once final
  away: { id: "239", abbr: "BAY", name: "Baylor", short: "Baylor", rank: null, record: "6-5",
          logo, logoDark, color: "#154734", alt: "#ffb81c", score: 19, winOdds: 0.42, ball: true,
          href: "#bay", badge: "pick" },
  home: { ... },
  wp: {
    pts: [[0, 579], [392, 653], ...],    // [seconds from kickoff, home win odds in thousandths]
    sc: [[0, 0, 0], [506, 0, 7], ...],   // [seconds from kickoff, away, home] at each score change
    scTo: 3459,                          // the score track is known only to here (see below)
    final: false,                        // ESPN calls it over
  },
}
```

**A finished or past game shows its teams as they were then:** `rank` is the rank the team
carried into it (the last AP/CFP release before kickoff, the CFP's once there is one), and
`record` the record the game left it with, that game included. A game still to come shows
today's. Read weeks later, a card that shows a 2-9 team as "6-2" or a team as No. 3 that was
unranked that day misstates the game. Gameday Stakes does this from 0.8.0 (`rankAt` and
`recordAt` in `score.js`, copied here as `engine/fanscore.js`); Title Paths should follow.

Game time is 15-minute quarters, and two minutes per overtime period after regulation, so the
chart can place overtime: 1OT is 3600–3720, 2OT 3720–3840, and so on for as many as there were.
Overtime has no clock, so each period's plays are spaced evenly across its two minutes in the
order they came. `fetch.py`, `fetch_data.py` and `mcp/espn.mjs` should all compute it the same
way. The chart draws a line at the end of regulation and between overtimes, labels the overtime
span with how many there were ("OT", "2OT", "4OT"), and reads each moment by its period. Points
from before 0.7.0, which stacked each period's plays at its end, are spread out the same way.

**`scTo`:** a live feed can extend the chart past the last score track the page has. If the score
has changed since, the moments past `scTo` show no score rather than a stale one. If the score
still matches the track's last entry, the track covers the whole chart and `scTo` is ignored.

## API

Every builder returns an HTML string. Text from the game model is escaped. Links other than http(s) or relative ones are
dropped, and so are logos, except that a logo may be an inlined raster image. **Slot options are inserted as given:** pass HTML your page
built and escaped itself.

| Function | Returns |
|---|---|
| `card(game, opts)` | The whole card. `opts`: `className`, `attrs` (`{name: value}`, escaped), `tags` (HTML after the status, on its left), `meta` (HTML, right of the status line), `body` (HTML after the teams), `chart` (`true`/`false`, default: when there's one to draw), `afterChart` (HTML after the chart), `foot` (HTML, left of the links), `links` (`false` to leave them out), `below` (HTML at the end), and the options of the functions below |
| `teams(game, {odds, rankLabel, rankTitle})` | The two team rows. `odds`: `"favorite"` (default), `"both"`, `"none"`. `rankLabel`: what a screen reader hears before a rank (`"No."`, or `"CFP No."`); `rankTitle`: its tooltip |
| `chart(game, {label, top, colors})` | The chart, or `""` when there's nothing to draw. `top: "home"` draws the home team on top (for a layout that lists it first); `colors: [top, bottom]` replaces the team colors (hex, or a `color-mix()` of them) |
| `links(game, {now})` | ESPN, r/CFB (from 2 hours before kickoff), X |
| `when(game, opts)` / `kickoff(game, {withDay, locale, timeZone})` | The status line / "Sat 7:30PM" |
| `attach(root = document)` | Wires up scrubbing for every chart under `root`, now and later. Returns `detach()` |
| `logo(side, cls)`, `BALL` | A team logo (light and dark), the possession football |
| `winPct(p, final)` | "68%", "99.6%", and "100%" only when final |
| `clockAt(t)`, `scoreAt(sc, t, scTo)`, `readout(data, i)`, `indexAt(data, frac)` | What the chart shows at a moment |
| `titleMoves(moved, {team, me, exact})`, `titleMoveRows()` | What a finished game did to the title races: `moved` is `{team id: [odds before, odds after]}`; each team moved a point or more, and any clinched or knocked out by any amount ("clinched" / "out"), biggest first. `team(id)` returns `{abbr}`, or null to leave a team out; `me` underlines the site's own |
| `line(label, run, {className})`, `tickers(root)` | A labeled line of entries (`titleMoves()`, or a site's own `<span class="cfb-mv">` ones) that scrolls as a ticker when too long; call `tickers()` after drawing |
| `teamColors(a, b, theme)`, `shownColor(team, theme)`, `safeColor`, `luminance`, `colorDistance` | Team colors that show in a theme (`"light"` or `"dark"`): a team's own, else its alternate if that's a color, else its own lightened or darkened. The chart carries both themes' colors and the stylesheet picks one |
| `threadQuery(game)` | The r/CFB search for the game thread |
| `esc`, `safeUrl`, `safeSrc` | Escaping; links allow http(s) and relative URLs, images also inlined rasters (`data:image/png;base64,…`) |

## Theming

The stylesheet only touches `cfb-` classes. Colors and type come from custom properties, and
their defaults follow the system's light or dark setting, or `<html data-theme="light|dark">`.
Point them at a site's own tokens:

```css
:root { --cfb-surface: var(--card); --cfb-ink: var(--ink); --cfb-muted: var(--muted); --cfb-line: var(--line); }
```

| Property | Used for | Default (light / dark) |
|---|---|---|
| `--cfb-surface` | card background, chart tooltip text | `#ffffff` / `#151a22` |
| `--cfb-ink` | text, the chart's line | `#141820` / `#e7eaf0` |
| `--cfb-muted` | status line, ranks, losing team | `#5d6576` / `#97a0b1` |
| `--cfb-faint` | records | `#6e7585` / `#808999` |
| `--cfb-line` | borders, quarter lines | `#d9dde5` / `#29303c` |
| `--cfb-chip` | pill backgrounds | `#e9ebf0` / `#1c222c` |
| `--cfb-good`, `--cfb-bad` | badges ("you", "pick"), a move up / a move down | `#11795a` / `#44c99a`, `#b8322a` / `#ff8173` |
| `--cfb-live`, `--cfb-on-live` | the LIVE pill and its text, live card border | `#b8322a` on `#fff` / `#ff8173` on `#151a22` |
| `--cfb-accent` | links, focus ring | `#1c48c9` / `#85a6ff` |
| `--cfb-radius`, `--cfb-font` | card corners, typeface | `14px`, Inter then system |

**If you override a color, keep its contrast.** Every text color meets WCAG AA (4.5:1) on
`--cfb-surface` in both themes, and the browser tests check it with axe.

## Accessibility

- The chart is a `figure` named with both teams' current odds. Its plot is a focusable
  `slider`: ←/→ move one play, PageUp/PageDown move ten, Home/End jump to kickoff/now, Esc
  resets. `aria-valuetext` reads the moment ("2nd 2:51: BAY 30%, HOU 70%, score 13-14").
- A finger's readout stays up after lifting (a tap can be read) until the next touch elsewhere.
  A mouse's clears when it leaves.
- Logos are decorative (`alt=""`), since every team is also named in text. A rank reads as
  "No. 12" (or the site's `rankLabel`), not a bare number before the name.
- Forced-colors (Windows High Contrast) mode keeps the line and the scrub marker visible.

## Browser support

Current Chrome, Edge, Firefox and Safari (2023 and later): the stylesheet uses `color-mix()`,
and the script uses ES2020 and Unicode property escapes.

## Tests

```bash
npm test           # builders, math and escaping (test/ui.test.mjs); scrubbing in a DOM (test/ui-dom.test.mjs)
npm run test:e2e   # the demo page in Chromium, desktop and phone: rendering, pointer, touch,
                   # keyboard, both themes, overflow, and an axe accessibility scan
```

The demo and the tests share `ui/demo-games.js`: real 2026 games (an overtime upset, a live
fourth quarter, a title game before kickoff) and a few made-up edge cases (two red teams, a
canceled game, a kickoff TBA, a very long name). Add an edge case there, and it's in both.

## Changing it

- Keep it dependency-free and buildless. Both sites load it as a plain `<script>`.
- A change to the game model, a function's options or a class name is a breaking change for
  the sites. Note it in the [changelog](../CHANGELOG.md) under the new version, and bump
  `version` in both `package.json` and `cfb-ui.js` (a test checks they match).
- Look at the demo in both themes and at phone width before opening a PR. CI runs every test,
  but a screenshot is how you'll notice something is ugly.

## The homer's case

`homer.js` is `homer_case` for a page: every argument a fan could make that their team beats
another, from the season's real results (win chains, common opponents, splits, rankings, losses
explained away, head to head, and the other side's rebuttal).

```html
<script src="vendor/cfb-kit/ui/homer.js"></script>
<script>
  const h = CfbHomer.homerCase(data, "254", "61"); // data.json, Utah's id, Georgia's
  h.transitive.best[0].claim; // "Utah beat …, who beat …, who beat Georgia 31-24."
</script>
```

It returns data, not HTML, so each site words and lays it out its own way.
