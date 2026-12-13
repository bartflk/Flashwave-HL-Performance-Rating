<p align="center"><img src="ui/public/logo.svg" width="96" alt="Flashwave.tf logo"></p>

# Flashwave.tf

A performance rating for **TF2 Highlander**, built from your logs.tf history
and your own demos. It rates every game you played against the players you
actually faced, the way HLTV's rating does for CS, and then shows you the
match kill by kill — including what your crosshair was doing and where you
walked.

Everything runs on your PC: no account, no server, nothing uploaded.

## What it does

**Ratings**

- A rating per class on **HLTV's scale**: 1.00 is a typical game by the
  players you face, 1.40 a strong one, 0.60 a poor one. One standard deviation
  is worth 0.25. Your own games are left out of the pool you are measured
  against.
- The **Sniper model is the deepest**: impact kills valued by victim, class,
  map and side; damage per minute; untraded deaths; opening duels; Medic
  picks; Fight KAST; deaths to flankers; the Sniper duel. Every value and its
  weight is written up in [docs/sniper-rating.md](docs/sniper-rating.md).
- Kills are **worth what the situation is worth**: cleaning up while three or
  four players up counts for less, measured from 193,626 kills rather than
  guessed.
- Every rating is **checked against results**: `hl validate sniper` pairs the
  Snipers of 693 decided matches and reports how often the model picks the
  winner (73.6%, and 72.8% on matches it has never seen).

**Match pages**

- A **scoreboard** laid out like logs.tf, sortable by any column.
- The **nine class matchups**, each opening into a mirrored breakdown: both
  players' percentiles per component, what decided it, and how many rating
  points each row swung.
- A **round timeline**: caps, ubers and Medic deaths per round, per team.
- A **kill map** on the real map, with your kills and deaths, a heatmap, and
  **your movement drawn one line per life**.
- **Kill by kill**: play-by-play, fights (openings, trades, clean-ups, Fight
  KAST), damage and kills by class, and who held the uber advantage second by
  second.
- **Combined logs** list the individual logs they were built from, and are
  counted once rather than twice.

**Aim, from your own demos**

- Where your **crosshair sat** when each kill landed and one second earlier,
  drawn on a target with the path it took to get there.
- **Flick size**, **range** and **height** of every shot.
- Every death: **who killed you, from how far, and from which direction**,
  drawn as a compass — plus how close your nearest teammate was, and whether
  you were scoped.
- How much of your living time you spend **scoped**.
- **Lives on a map**: any player's routes on one map across every match a
  demo followed them through, by class and by side.
- Reading a demo takes about four seconds and happens after a sync.

**Your history**

- **Profile**: form, trend, strengths and weaknesses, and the aim figures,
  each against your usual, split by officials, scrims and pugs, and **by
  season**.
- **Match list** sortable by kills, damage, DPM, your rating or your kills on
  (and deaths to) one class, and filterable by season, date range, map, class
  and whether the SourceTV demo is on your PC.
- **Bookmarks** for matches, players, teams and seasons.
- **Officials, scrims and pugs** are told apart automatically from ETF2L
  rosters and your regular teammates.
- **Demos** are found in your TF2 folder and matched to your matches; any kill
  copies a `demo_gototick` so you can watch that exact moment.
- A **copy of the database** is made before every sync, five kept, listed in
  Settings.

## Coming next

In the order it is queued (the detail lives in [PLAN.md](PLAN.md) §13):

- **Scout picks on KOTH worth more** — a weights change suggested by boSe,
  checked against the validator before it ships.
- **Map and side baselines** — judge a Vigil defence against other Vigil
  defences, so the hardest jobs stop reading as bad games.
- **Fight swing** — value a kill by how much it changes the chance of winning
  that fight, HLTV's Round Swing done properly.
- **Teamfights** — who collapsed on whom, who was dropped off cooldown, and
  what an uber exchange bought, from Taiga's feedback.
- **A model for every class** — Pyro, Engineer and Medic gain the most, since
  logs.tf says least about them.
- **Opponent strength** — weigh a Premiership game differently from a low one.
- **Colour themes** in settings.

## Install (Windows)

> **Uninstalling deletes your history if you let it.** The uninstaller offers
> a **"Delete the application data"** checkbox. Leave it unticked unless you
> mean it: that folder holds every log, demo index and rating the app has
> built. The app keeps five copies of its database in a `backups` folder
> beside it, but the uninstaller removes those too.


1. Download the `x64-setup.exe` from the [Releases page](../../releases).
2. Run it. Windows may show **"Windows protected your PC"** because the installer is not code-signed (signing costs money every year). Click **More info → Run anyway**.
3. The installer adds Flashwave.tf to the Start menu. It needs Microsoft WebView2, which Windows 10 and 11 already have; if not, the installer fetches it.

## Install (Linux)

Each release carries a Linux build too, made on GitHub a few minutes after the
Windows one. Two kinds, the same app:

- **AppImage** (`Flashwave.tf_<version>_amd64.AppImage`): one file that runs on
  most distributions. Make it executable and start it:
  `chmod +x Flashwave.tf_*.AppImage && ./Flashwave.tf_*.AppImage`.
  It updates itself, like the Windows build.
- **.deb** (`Flashwave.tf_<version>_amd64.deb`), for Debian, Ubuntu and Mint:
  `sudo apt install ./Flashwave.tf_*.deb`. The app tells you when a new
  version is out and opens the download page; install the new `.deb` the
  same way.

Built on Ubuntu 22.04, so it needs a system at least that new (WebKitGTK 4.1).
The TF2 folder is found in the usual Steam places, the Flatpak and the Snap
included; if yours is elsewhere, pick it in Settings. Your data lives in
`~/.local/share/gg.highlander.rating/`.

Linux is new: tell us in Issues or on Discord if something looks wrong there.

**The league comes with it.** Every ETF2L Highlander official's results,
rosters, medals and league ratings are built into each release as a snapshot,
so looking a player up works from the first start. The match logs behind
them are not included; the app fetches newer officials itself when the
league download is on (Settings).

## Working on it safely

The app holds its database while its window is open, and every command line
tool refuses to touch it until the window closes. To work on the data, take a
consistent copy first:

```
hl copy working-copy.sqlite3
hl --db working-copy.sqlite3 validate sniper
```

Never copy the database with `cp`: in WAL mode it is two files, and copying
one without the other gives a torn database. [docs/database-rules.md](docs/database-rules.md)
has the whole of it, including what to do if one does break.

## First run

1. **Your SteamID.** Any format works: SteamID64, `[U:1:…]`, `STEAM_0:…` or a link to your Steam profile.
2. **Your TF2 folder (optional).** Only needed for demo jumps. Auto-detect finds most installs; you can skip it and set it later in Settings.
3. **Start the first sync.** It finds every match you played, then fetches the ones worth keeping from drops.tf (logs.tf for a game from the last hour): the **last two years, plus every official at any age**. Older scrims and pugs stay indexed but not downloaded — Settings, *How far back*, will fetch them too. The detailed kill data comes **300 matches per sync**, so a long history may take a few syncs: press **Sync** again later for the rest. The app is usable while it runs.

## Where the data comes from

| Source | Used for |
|---|---|
| [drops.tf](https://drops.tf/about) by Icewind | Match stats and the raw server logs, asked first: logs.tf's own data, fast and with no rate limit, about an hour behind. The league's officials too, every season's, rated into the league snapshot the app ships with. An RGL match page's statistics (team totals, awards, the player table) are read from its logs here, one request per log, kept on disk |
| [logs.tf](https://logs.tf) | Match stats and the raw server log behind each match (every kill with positions, every hit, heal and uber) for what drops.tf has not got yet: a game just played, or a log it lost |
| [trends.tf](https://trends.tf) | Which matches you played, which logs were combined from which |
| [logs.tf](https://logs.tf) history | The logs.tf career on every profile and the search over every Highlander player since 2012: a ~6 MB summary built into the app from a full logs.tf database (`hl logsdump`, then `hl logsdump-summary`), duplicates and combined logs left out, rated on logs.tf's JSON; and the damage per minute and accuracy scales the scoreboard colours by, from the last five years of Highlander games in it (`hl logsdump-scales`, `league/logstf-scales.json`); and the logs of ETF2L Seasons 12 to 23, which ETF2L never linked to their matches, found in that database's index by each match's maps, time and lineups (`hl old-season N`), then downloaded from drops.tf and rated |
| [logs.tf](https://logs.tf) 6v6 history | The 6v6 rating's league pool: each 6v6 role's value at every percentile and its score spread, a ~76 KB file built into the app (`crates/hl-ingest/src/sixes_pool.json`) from every 6v6 official in the same logs.tf database (`hl logsdump-sixes`, then `hl logsdump-sixes-pool`); the 6v6 weights fitted to who won on those officials (`hl sixes-fit`); and the league sample's logs filled from it (`hl sixes-sample-fill`) |
| [ETF2L](https://etf2l.org) | Officials, divisions, rosters and seasons; its logo (from rules.etf2l.org) marks ETF2L things in the app (the league tab, officials, links to its pages) |
| [RGL](https://rgl.gg) | NA Highlander's seasons, divisions, teams, results and player careers, read live from its public API (api.rgl.gg); its logo (from docs.rgl.gg) marks RGL things in the app (the league tab, links to its pages) |
| [demos.tf](https://demos.tf) by Icewind | STV demos, downloaded only when you ask (its files go back to 14 October 2019: older demos are still listed, but marked deleted); and the top-down images and map boundaries for 38 more maps under the kill map (added by Emiel) |
| [more.tf](https://more.tf) | The original top-down map images under the kill map; a reference for validating raw-log parsing |
| [callouts.tf](https://callouts.tf) by Java59 | The callout names on 23 maps and where each one is: Java59's annotated map pictures (with Emiel's for Product), traced onto the overviews, each zone grown from where its name sits; mirrored maps traced on one half and turned for the other |
| [vbsp](https://docs.rs/crate/vbsp/latest) by Icewind | Reads the map files (.bsp) already in your TF2 folder: a top-down picture of where players can stand for maps with no image (made once on your PC, kept beside the overviews), and each map's control points with their capture zones, spawn rooms and payload track for the round replay |
| [maps.tf2.lol](https://maps.tf2.lol) | The top-down images and world bounds for 7 more maps under the kill map: the attack/defend maps (Dustbowl, Egypt, Gorge, Junction, Mountain Lab), Barnblitz and King. Its free medium renders, made with tf2-map-render, bundled as they come (WebP) |
| [Official TF2 Wiki](https://wiki.teamfortress.com/wiki/Tournament_Medal_-_ETF2L_Highlander) | The ETF2L Highlander medal icon on player profiles (Valve's in-game item art, Season 17 design); the kill map's sentry, dispenser and teleporter icons (cut from its picture of the Engineer's building HUD) and the death skull (the kill feed's); the map screenshots behind the headers and pages of the map themes (Gravel Pit, Dustbowl, Coldfront, Swiftwater, Badlands, Upward and Process, from each map's page) |
| [flagcdn](https://flagcdn.com) | Country flags on player profiles, player cards and team pages (public domain, bundled with the app) |
| [Steam](https://steamcommunity.com) | Your own name and avatar, from your public Steam profile (`?xml=1`) |
| Your own `.dem` files | Aim, deaths and movement: read on your PC, never uploaded |

Every rating comes from logs alone — the raw logs.tf log covers all 18 players
back to 2014 — so the app works fully without a single demo. Demos add the aim
and movement views, and only for the person who recorded them.

### Ideas from

[tf2esports.com](https://tf2esports.com) gives the app no data, but many of the RGL tab's
features follow its lead: the power ranking, the spoiler switch, the live strip of tonight's
matches, team Compare, seasons shown as events, the match stats layout (team comparison,
awards, player table) and the "New to RGL" card; and much of the app's look, with dense,
aligned rows and section headers.

## Your data

The database lives at `%APPDATA%\gg.highlander.rating\hl.sqlite3` on Windows
(`~/.local/share/gg.highlander.rating/hl.sqlite3` on Linux), with the
newest five copies in a `backups` folder beside it. A copy is made before
every sync and rebuild, and Settings lists them; to restore one, close the app
and rename the copy over `hl.sqlite3`.

Deleting the database resets the app. **Updating never touches it**, but
uninstalling with the **"Delete the application data"** box ticked removes the
folder, backups and all — keep a copy elsewhere if your history matters. Going
back to an older version after a newer one has opened the database does not
work, since the older build does not know the newer tables.

---

## Building from source

| | |
|---|---|
| Node.js 20+ | https://nodejs.org |
| Rust (stable) | https://rustup.rs |
| MSVC C++ build tools | see below |
| WebView2 runtime | ships with Windows 10/11 |

Rust on Windows needs the MSVC linker and the Windows SDK. Install the **Desktop development with C++** workload from the Visual Studio Installer, or:

```
winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
winget install Rustlang.Rustup
```

Restart your terminal afterwards so `cargo` is on the PATH. Then:

```
npm install          # once, at the repo root
npm install --prefix ui
npm run dev          # builds Rust, starts Vite, opens the app window
npm run build        # installers in target/release/bundle
```

`scripts\dev.cmd` does the same thing by double-click: it installs anything
missing, then starts the app in development mode. Copy it to the Desktop if
you want it to hand.

### Releasing

Windows releases are built and signed locally with `npm run release`; the
Linux build follows on GitHub once the release is published. The whole
procedure, and the key it needs, is in [docs/releasing.md](docs/releasing.md).

### Frontend without Rust

Outside the app window, the UI falls back to `ui/src/api/mock.ts` with real match fixtures, so screens can be worked on in a plain browser. The mock is left out of release builds.

```
npm run ui           # http://localhost:5173
```

### CLI harness

`hl` reads and writes the same database as the app:

```
cargo run -p hl-cli -- status
cargo run -p hl-cli -- sync                # index + fetch new logs
cargo run -p hl-cli -- reprocess           # rebuild from stored logs, no network
cargo run -p hl-cli -- match 4109131       # matchups for one match
cargo run -p hl-cli -- profile sniper      # your profile on a class
cargo run -p hl-cli -- fights sniper       # kills in context against the pool
cargo run -p hl-cli -- seasons sniper      # your seasons
cargo run -p hl-cli -- validate sniper     # how often the rating picks the winner
```

### Layout

```
crates/hl-core     domain types: SteamID, classes, config, tf path detection
crates/hl-db       SQLite access and migrations
crates/hl-ingest   sources, raw logs, game state, fights, seasons, validation
crates/hl-rating   rating model, matchups, match detail, profile; weights.toml
crates/hl-demos    demo headers, sidecars, demo-to-log linking, jump ticks
crates/hl-cli      developer harness
src-tauri          Tauri shell: commands, state, window
ui                 React + TypeScript frontend
scripts/logo.py    the app logo and icon source
```

See [PLAN.md](PLAN.md) for the full design and milestone history.

### Tests

```
cargo test --workspace
cd ui && npx tsc -b
```

---

*Not affiliated with Valve. Team Fortress 2 is a trademark of Valve Corporation. Class, building and death icons and the map screenshots are Valve's, from the [Official TF2 Wiki](https://wiki.teamfortress.com). The app logo is original.*
