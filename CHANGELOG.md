# Changelog

Versions follow [semver](https://semver.org); while it's 0.x, a minor version may break the
sites, and says how under **Breaking**. Tags (`v0.2.0`) are what the sites pin.

## 0.9.0

**Changed**

- `engine/fanscore.js` is fan-guide's `score.js` at `8a3dc11` (was `915060d`). Where ESPN hasn't
  posted a game's odds, `pHome` now uses a new exported `estimate(ix, g)` instead of a rough FPI
  gap: both teams' FPI, the site, rest and travel, and a smaller FPI gap in the postseason, fitted
  to ESPN's 2026 predictions. ESPN's own odds still win when present.
- Travel needs `loc` (`[lat, lon]`) on teams, and on neutral-site games, in Gameday Stakes'
  `data.json`; `fetch.py` writes it from the first site update after fan-guide#85. Without it,
  travel is left out and the rest of the estimate stands.
- `odds_moves` and `playoff_field` fell back to the raw `pHome` field, which is empty when ESPN
  hasn't posted odds; they now use the estimate like the other tools.

**Added**

- Every `homeWinOdds` from `root_for`, `top_games`, `odds_moves` and `playoff_field` that is the
  estimate rather than ESPN's comes with `oddsEstimated: true`, and the tool descriptions say so.

## 0.8.0

**Added**

- `odds_moves` on a finished game says what it meant (`inHindsight`, most telling first): the real
  AP/CFP move across it, title-game odds Title Paths recorded at the final (clinched, eliminated,
  or a big swing), an upset, an unbeaten run kept or ended, and for an older game how the teams
  have done since. Before the final it says nothing new.
- Every game the Gameday Stakes tools return (`root_for`, `top_games`, `odds_moves`) carries
  `away` and `home`: the team, its rank and its record. For a finished or past game those are the
  rank it took into the game and the record the game left it with, from `data.json`'s weekly
  poll `history`; for a game to come, today's. Without `history` the rank falls back to today's
  and `inHindsight` leaves out poll moves.
- The game model in `ui/README.md` asks the same of the sites: a past game's `rank` and `record`
  are as of that game. Gameday Stakes does this now; Title Paths should follow.

**Changed**

- `engine/fanscore.js` is fan-guide's `score.js` at `915060d` (was `cd98b9a`), which brings
  `hindsight`, `rankAt` and `recordAt`, and also `bowlRecords` (each conference's bowl record,
  playoff games included), `postInFilter` (a filter for postseason games) and `SEMI_BOWLS` (which
  semifinal bowl hosts each half of the bracket, by season).

## 0.7.0

**Changed**

- The win-probability chart handles any number of overtimes: a line at the end of regulation and
  one between each overtime period; the axis runs to the end of the last period's two-minute slot
  and its label says how many there were ("OT", "2OT", "4OT"); the scrub readout names the period
  (`clockAt(3780)` is "2OT", not "OT"). New `otPeriod(t)` gives a moment's overtime period.
- Overtime points stacked on one instant at the end of their period (how the sites and
  `game_summary` timed overtime plays until now) are spread across the period in order, so each
  overtime no longer draws as a vertical line.
- `game_summary` spaces each overtime period's plays across its two minutes in order, the way
  Gameday Stakes' `fetch.py` now does. Title Paths' `fetch_data.py` should follow.

## 0.6.0

**Added**

- `ui/homer.js` (`window.CfbHomer`, or `require()`): `homer_case` for the browser. `homerCase(data,
  teamId, opponentId)` takes a season in Gameday Stakes' `data.json` shape and returns the same
  case the MCP tool does, synchronously, with no fetches and no dependencies. The MCP tool is now
  this file fed the published `data.json`, so the two can't drift.
- `homer_case` chain links carry `winnerId` and `loserId`, and quoted common opponents carry
  `opponentId`, next to the names, so a page can draw logos.

## 0.5.0

**Added**

- `homer_case(team, opponent)`: every argument a homer could make that their team beats another,
  from this season's real results only. Each result is real; the selection is one-sided on
  purpose, and each section counts what it left out.
  - Transitive wins ("Utah beat BYU, who beat Notre Dame, who beat Miami"): every chain of wins
    up to the shortest length (plus one link when that's 4 or fewer, up to 12), quoted as the
    shortest, the one through the worst team, the biggest total margin, and FBS-only.
  - Common opponents where we did better, splits where we lead (last 3 and 5 games, home, road,
    neutral, conference, vs ranked at the time, vs winning records, one-score games, November,
    first half), whichever rankings favor us (CFP, AP, peak and preseason AP, climb, FPI, SOR),
    and the losses explained away ("throw out the UCF game").
  - Head to head, and the other fan's rebuttal chain.

  It reads Gameday Stakes' `data.json` (every game with an FBS team, and the weekly polls), so it
  makes no ESPN calls and works with `--no-espn`.

## 0.4.0

**Added**

- `titleMoves(moved, {team, me, exact})` and `titleMoveRows()`: the "Title odds" line on a finished
  game's card, which both sites drew from their own copies. Each team the result moved by a point
  or more, and any it clinched or knocked out by any amount, which reads "clinched" or "out" in
  place of its swing (Title Paths' fix in big12champs#74, which Gameday Stakes' copy never had: it
  showed "TTU ▲16 BYU ▼16" for a clinch, and dropped a clinch under a point entirely).
- `line(label, run)` and `tickers(root)`: a labeled line of entries that scrolls as a ticker when
  it's too long for its card, also copied in both sites. Under reduced motion it stays still,
  scrolls by hand, and fades only its far end, so the first entry reads whole.
- `settles(a, b, exact)`, and a `--cfb-bad` color token for a move down.

## 0.3.0

**Added**

- `py/cfb_logos.py`: team and conference logos served from a site's own domain. A build asks
  ESPN for each logo once (resized to the site's size), names each file by its content
  (`logos/<hash>.png`), and carries them between deploys in a bundle published beside them
  (`logos/all.json`), so ESPN is asked once per logo and visitors never contact ESPN. Nothing is
  committed to git. ESPN's 404 is remembered as "no logo"; any other failure is retried on the
  next build. Standard library only; each site passes its own HTTP getter. Gameday Stakes uses it
  first, and Title Paths will follow.

## 0.2.1

**Fixed**

- Team colors in the chart show in both themes. Its light shading of a near-black, navy or
  maroon team (35 of 138 FBS teams: Michigan, Penn State, Notre Dame, Cincinnati, Army...)
  nearly vanished on a dark page. Each side now carries a light-theme and a dark-theme color
  (`--cfb-fl`, `--cfb-fd`) and the stylesheet picks one by the page's theme: the team's own
  color where it shows, else its alternate if that's a color (not white or black, which would
  read as gray), else its own lightened or darkened. Passed-in `colors` too dark for the dark
  theme are lightened there.
- `teamColors(a, b, theme)` takes the theme; `shownColor(team, theme)` is new.

## 0.2.0

**Added**

- `ui/`: the shared game card and win-probability chart (`cfb-ui.js`, `cfb-ui.css`), drawn from
  Gameday Stakes' and Title Paths' three copies of the chart, with what each had that the others
  didn't:
  - Gameday Stakes: the score at the scrubbed moment, and a final game's line ending at its winner.
  - Title Paths: "Final" at the end of a finished game, and no false 100%/0% before it's over.
  - Title weekend posters: an alternate color when the two teams' colors are too alike (in the
    chart, only an alternate that isn't near black or white, which vanish in one theme).
- New in the chart: keyboard scrubbing (a focusable slider with a spoken readout), and a tap's
  readout staying up after the finger lifts.
- New in the card: slots for each site's content (`tags`, `meta`, `body`, `afterChart`, `foot`, `below`); links and logos that
  aren't http(s) or relative are dropped, judged the way a browser parses them (so
  `java\tscript:` is caught).
- Colors that meet WCAG AA in both themes. Both sites' records (3.2:1 light, 3.7:1 dark) and
  dark-mode LIVE pill (2.4:1) didn't.
- Chart options for layouts like Title Paths' posters: `top: "home"` puts the home team on top,
  and `colors` takes the poster's band colors. Logos may be inlined raster `data:image` URIs.
- Ranks read as "No. 12" to a screen reader (`rankLabel` for "CFP No."); a kickoff time not set
  yet shows its day in Eastern, where ESPN's placeholder puts it, as both sites did.
- A demo page (`npm run demo`), DOM tests, and browser tests with an axe scan, run in CI.

## 0.1.0

- The local MCP server: title odds, what-ifs, tiebreaks, root-for, odds moves, the playoff
  field, top games, teams, and ESPN scores, summaries, rankings and schedules.
