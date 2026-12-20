<p align="center"><img src="ui/public/logo.svg" width="96" alt="Flashwave.tf logo"></p>

# Flashwave.tf

**A desktop app for competitive Team Fortress 2: your matches rated, the
leagues in one place.**

Flashwave.tf reads your logs.tf history and rates every game you played,
class by class, against the players you actually faced. The scale works like
HLTV's for CS: 1.00 is an average game. It then opens each match kill by kill,
and follows ETF2L and RGL live: seasons, standings, teams, players and
tonight's matches.

It runs on your PC. No account, no server, nothing uploaded.

![The ETF2L tab: the current season, your next match, today's officials and the division champions](docs/screenshots/etf2l.png)

## What it does

- **Ratings for Highlander and 6v6**, kept apart. Highlander is rated per
  class, 6v6 per role (pocket, roamer, flank Scout, pocket Scout, Demoman,
  Medic). Each model is checked against who won: the 6v6 team rating picks the
  winner of 92% of 12,635 officials. How each one works is in the app
  (*How ratings work*) and in [docs/rating-formula.md](docs/rating-formula.md)
  and [docs/sixes.md](docs/sixes.md).
- **Match pages**: a scoreboard like logs.tf's, the class or role matchups and
  what decided them, a round timeline, a kill map on the real map, and every
  fight, trade and über kill by kill.
- **Your profile**: form, trends, strengths and weaknesses per class, split by
  officials, scrims and pugs, and by season.
- **Aim from your own demos**: where your crosshair was when each kill landed,
  flick size, range, how each death came, and your routes on a map. Optional:
  every rating works from logs alone.
- **Round replay** of any match with an STV: every player, shot and building
  on the map, with a free camera, Sniper sightlines and review drawings.
- **Scouting reports** on your next opponent: their lineup, maps, Sniper
  holds, Spy routes and rollouts, from their scrims and officials.
- **Wrapped, records and rivals**: your year in cards, personal records,
  achievements, goals, nemesis, highlights, and share cards for all of it.
- **ETF2L and RGL**: seasons, standings, brackets, teams, player careers,
  medals, bans, news and recruitment. ETF2L's Highlander league history comes
  with the app, so player lookups work from the first start.

## Install

**Windows:** download the `x64-setup.exe` from
[Releases](../../releases) and run it. The installer is not code-signed, so
Windows says *"Windows protected your PC"*: click **More info → Run anyway**,
or right-click the file → **Properties** → **Unblock** first. The app updates
itself after that.

**Linux:** each release also has an **AppImage**
(`chmod +x Flashwave.tf_*.AppImage && ./Flashwave.tf_*.AppImage`) and a
**.deb** for Debian, Ubuntu and Mint (`sudo apt install ./Flashwave.tf_*.deb`).
Built on Ubuntu 22.04: it needs WebKitGTK 4.1 or newer.

**First run:** paste your SteamID (any format, or a Steam profile link),
optionally point it at your TF2 folder for demos, and press **Sync**. It
fetches the last two years plus every official at any age, 300 matches per
sync. The app works while it runs.

> **Uninstalling:** leave **"Delete the application data"** unticked unless you
> mean it. That folder holds your history and its backups.

## Your data

Everything is in one SQLite database:
`%APPDATA%\gg.highlander.rating\hl.sqlite3` on Windows,
`~/.local/share/gg.highlander.rating/hl.sqlite3` on Linux. A copy is made
before every sync, five are kept in `backups` beside it, and Settings lists
them. Updating never touches the database. Going back to an older version
after a newer one has opened it does not work.

## Build it yourself

### 1. Install the tools

| Tool | Get it |
|---|---|
| Node.js 20 or newer | https://nodejs.org |
| Rust, stable | https://rustup.rs |
| Windows: MSVC build tools and WebView2 | below; WebView2 ships with Windows 10 and 11 |
| Linux: WebKitGTK and friends | below |

Windows (then open a new terminal so `cargo` is on the PATH):

```
winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
winget install Rustlang.Rustup
```

Debian or Ubuntu:

```
sudo apt install libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libssl-dev libgtk-3-dev libsoup-3.0-dev
```

### 2. Get the code and its packages

```
git clone https://github.com/bartflk/Flashwave-HL-Performance-Rating.git
cd Flashwave-HL-Performance-Rating
npm install
npm install --prefix ui
```

### 3. Run or build

```
npm run dev            # starts the app in development mode
npm run build:local    # builds the installer
```

`npm run dev` compiles the Rust side, starts the UI and opens the window. The
first build takes a few minutes; after that it reloads itself on changes. On
Windows, double-clicking `scripts\dev.cmd` does the same and installs
anything missing first.

`npm run build:local` writes the installers to `target/release/bundle/`: the
`nsis` and `msi` folders on Windows, `appimage` and `deb` on Linux. It skips
the update files, which need the release signing key. A self-built copy
therefore does not update itself: build again to update. (`npm run build`
asks for those files and fails without the key; official releases are made
with `npm run release`, see [docs/releasing.md](docs/releasing.md).)

### Working on it

- **UI only:** `npm run ui` serves the interface at http://localhost:5174 with
  mock data (`ui/src/api/mock.ts`), no Rust needed.
- **Checks:** `cargo test --workspace`, and `npx tsc -b` and `npm test` in `ui/`.
- **Command line:** `cargo run -p hl-cli -- help` lists the developer commands
  (sync, rebuild, validate a model…). Give them a copy of the database, never
  the app's own: `hl copy work.sqlite3`, then `--db work.sqlite3`. See
  [docs/database-rules.md](docs/database-rules.md).
- **Translations:** [docs/translating.md](docs/translating.md).

```
crates/hl-core     shared types: SteamIDs, classes, config, finding TF2
crates/hl-db       the SQLite database and its migrations
crates/hl-ingest   sources, logs, fights, seasons, leagues, the 6v6 rating
crates/hl-rating   the Highlander rating, matchups, match pages, profiles
crates/hl-demos    reading demos and linking them to logs
crates/hl-cli      the developer command line (hl)
src-tauri          the desktop shell (Tauri 2)
ui                 the interface (React + TypeScript)
```

## Where the data comes from

| Source | Used for |
|---|---|
| [drops.tf](https://drops.tf/about) by Icewind | Match stats and raw server logs, asked first; the league officials rated into the built-in snapshot; RGL match statistics |
| [logs.tf](https://logs.tf) | Matches drops.tf has not got yet; the logs.tf careers, player search and 6v6 league pool, built from a logs.tf database dump; the logs of ETF2L Seasons 12 to 23 |
| [trends.tf](https://trends.tf) | Which matches you played, and which logs were combined |
| [ETF2L](https://etf2l.org) | Officials, divisions, rosters, seasons, medals, bans and news |
| [RGL](https://rgl.gg) | Seasons, divisions, teams, results and player careers, from its public API |
| [demos.tf](https://demos.tf) by Icewind | STV demos, downloaded when you ask; top-down images for 38 maps (added by Emiel) |
| [more.tf](https://more.tf) | The original top-down map images |
| [maps.tf2.lol](https://maps.tf2.lol) | Top-down images for 7 more maps |
| [callouts.tf](https://callouts.tf) by Java59 | The callouts on 23 maps (Emiel's for Product), traced onto the overviews |
| [vbsp](https://docs.rs/crate/vbsp/latest) by Icewind | Reads the map files in your TF2 folder: a top-down picture for maps with no image, and the control points, spawn rooms and payload track for the round replay |
| [Official TF2 Wiki](https://wiki.teamfortress.com) | The medal, building and kill-feed icons, and the map screenshots behind the themes |
| [flagcdn](https://flagcdn.com) | Country flags |
| [Steam](https://steamcommunity.com) | Your name and avatar, from your public profile |
| Your own `.dem` files | Aim, deaths and movement, read on your PC |

[tf2esports.com](https://tf2esports.com) gives the app no data, but much of
the RGL tab and the app's look follow its lead: power rankings, the spoiler
switch, the live strip, team Compare and the match stats layout.

## Licence

The code is under the [MIT licence](LICENSE).

The licence covers only this project's own work. Team Fortress 2 art, class
icons and map pictures belong to Valve, and data from ETF2L, logs.tf and other
sources stays theirs. Those are not licensed here.

---

*Not affiliated with Valve, ETF2L or RGL. Team Fortress 2 is a trademark of
Valve Corporation. Class, building and death icons and the map screenshots are
Valve's, from the [Official TF2 Wiki](https://wiki.teamfortress.com). The app
logo is original.*
