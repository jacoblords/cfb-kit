# cfb-kit

College football's conference title races and playoff picture, for your AI assistant. It's the
engine behind [Title Paths](https://titlepaths.com) and [Gameday Stakes](https://gamedaystakes.com),
packaged as a local [MCP](https://modelcontextprotocol.io) server, so you can ask things like:

- "What does Utah need to make the Big 12 title game?"
- "If BYU loses to Baylor and Texas Tech wins out, who's in?"
- "Walk me through the tiebreaker if Houston, BYU and Texas Tech all finish 7-2."
- "I'm a Utah fan. Who should I root for this weekend, and why?"
- "Which games this week matter most for the playoff?"
- "Chart the Utah game's win probability with the score at each swing."
- "Make the homer's case for Utah over Georgia."

No account, no API key. It runs on your machine.

## Install

You need [Node.js](https://nodejs.org) 20 or newer.

**Claude Code**

```bash
claude mcp add cfb -- npx -y github:jacoblords/cfb-kit
```

**Claude Desktop, Cursor, and others:** add this to the client's MCP config
(Claude Desktop: Settings → Developer → Edit Config):

```json
{
  "mcpServers": {
    "cfb": { "command": "npx", "args": ["-y", "github:jacoblords/cfb-kit"] }
  }
}
```

## Tools

**What the engines say** (always on):

| Tool | What it answers |
|---|---|
| `title_odds` | A team's title-game odds, exact when few games are left, with clinched/eliminated proofs, the games that move them, its likeliest path, and a set of results that guarantees it a spot |
| `what_if` | Everyone's title-game odds if certain results happen, before vs. after |
| `tiebreak` | Final standings and each tiebreaker step that decides the title game, with the numbers |
| `root_for` | Who a fan should pull for in every game this week, 0–5 stars, and each reason |
| `odds_moves` | What one game does to title odds, playoff lines, and (title weekend) the playoff field |
| `playoff_field` | The projected 12-team field, everyone's odds in and of a bye, and what each title game swings |
| `top_games` | The week's games ranked by stakes times drama |
| `team` | Record, ranking, FPI, Strength of Record, colors and logo |
| `homer_case` | Every argument a homer could make that their team beats another: transitive win chains, common opponents, cherry-picked splits, whichever rankings favor them, and their losses explained away, all from real results, with the other fan's rebuttal |

**Scores and stats from ESPN** (on by default):

| Tool | What it answers |
|---|---|
| `scoreboard` | A week's games: score, status, ranks, TV, line, down and distance for games under way |
| `game_summary` | One game: win probability over time, the score at every change, scoring plays, leaders |
| `rankings` | CFP, AP and coaches polls |
| `team_schedule` | A team's schedule and results |

Title odds cover the Big 12, SEC, ACC, Big Ten and Pac-12, each under its official tiebreaker
procedure. Every answer says whether its numbers are exact, simulated or estimated.

## Where the numbers come from

- **Title races:** Title Paths' published odds, which are exact over every possible finish once
  about 25 or fewer games are left. A what-if is recomputed here: exactly when it leaves 22 or
  fewer games (a second or two), otherwise by simulation.
- **Root-for, odds moves, the playoff field:** Gameday Stakes' published data and its scoring
  model. Rankings and playoff effects are estimates. The committee isn't modeled. A game's win
  odds are ESPN's pregame odds; where ESPN hasn't posted any, they're Gameday Stakes' estimate of
  what it would say (FPI, site, rest and travel, fitted to ESPN's 2026 predictions), marked
  `oddsEstimated`.
- **ESPN tools:** ESPN's public (undocumented) API, called from your machine only when you ask,
  cached for 30 seconds, at most four requests at a time. To turn them off, add `--no-espn`
  after `github:jacoblords/cfb-kit`, or set `CFB_KIT_NO_ESPN=1`.

Want deeper historical stats (play-by-play, drives, player stats going back years)? The
[College Football Data](https://collegefootballdata.com) API has them, with a free key, via
[cfbd-mcp-server](https://github.com/lenwood/cfbd-mcp-server). Add it alongside this one.

## The shared UI

[`ui/`](ui/README.md) holds the game card and in-game win-probability chart that Title Paths and
Gameday Stakes both draw: one dependency-free script and stylesheet, each site pinned to a
release tag through a git submodule. See [ui/README.md](ui/README.md) for the API, the game
model, theming and accessibility.

## Logos for the sites

[`py/cfb_logos.py`](py/cfb_logos.py) is how the sites serve team and conference logos from
their own domains: fetched from ESPN once at build time, named by content, carried between
deploys in a bundle the site publishes, and never committed. The MCP doesn't use it: its `team`
tool returns ESPN's own logo addresses, so the sites' copies aren't handed to anyone who
installs it.

## Develop

```bash
npm install
npm test             # MCP server end to end over stdio, UI builders and DOM; no network
python3 -m unittest discover -s test -p 'test_*.py'   # py/cfb_logos.py
npm run test:e2e     # UI demo in Chromium (first: npx playwright install chromium)
npm run demo         # UI demo at http://localhost:8790/ui/demo.html
node mcp/server.mjs  # the MCP server on stdio; point a client at it
```

CI runs `npm test` on Node 20 and 22, and the browser tests, on every pull request. Note
user-facing changes in [CHANGELOG.md](CHANGELOG.md).

`CFB_KIT_TITLEPATHS` and `CFB_KIT_STAKES` point the server at other sources: a URL, or a
folder laid out like the sites (`<league>/page-data.json`, `data.json`).

`engine/` is copied from the two sites (see [engine/SOURCES.md](engine/SOURCES.md)).
Change it there first.

## License

The code is MIT licensed ([LICENSE](LICENSE)). Team and conference names, logos and colors
belong to their schools and conferences and aren't covered by it, and cfb-kit isn't affiliated
with the NCAA, ESPN, the CFP or any school or conference. See [NOTICE](NOTICE).
