# Flashwave.tf 0.15.0 beta — Beta 5

**On 0.5.0 or later (Windows)?** The app offers this update itself: take it
from the card, or Settings › Updates › Check for updates.

**New install on Windows:** download the `-setup.exe` and run it. **Windows
will say "Windows protected your PC"** — the installer is not code-signed.
Right-click the download → **Properties** → tick **Unblock** → **OK**. Check
it is my build first:

```powershell
Get-FileHash .\Flashwave.tf_0.15.0_x64-setup.exe -Algorithm SHA256
```

**Linux:** the `.AppImage` runs on most distributions
(`chmod +x Flashwave.tf_*.AppImage && ./Flashwave.tf_*.AppImage`); the `.deb`
is for Debian, Ubuntu and Mint (`sudo apt install ./Flashwave.tf_*.deb`).
They are built on GitHub a few minutes after this release appears.

The hashes are at the bottom. Updating keeps everything.

---

**The biggest release yet.** Your **2026 Wrapped**, a **round replay** of
any match with an STV, a **full scouting report** on your next opponent,
records, achievements, rivals, goals and share cards, and 6v6 with every
panel Highlander has. The league history is cleaned up, and callouts are
drawn on 23 maps. This release also carries 0.14.1's fixes.

## Round replay

- **Match page › Replay**, from the match's STV: every player on the map with
  health, über and respawn timers, buildings with their level, projectiles in
  flight, kill feed, capture states and KOTH clocks, and Tab for the
  scoreboard at that moment.
- **A free camera** to drag and zoom (or Action, Whole map, or Follow a
  player), a minimap, and a speed slider from 0.1× to 4×.
- **Layers**: heal beams, view direction, **Sniper sightlines** with a line
  down the middle and the **scope charge** filling, faint trails, callouts.
- **Review mode**: lanes for point owner, players alive, übers and kills, and
  arrows, circles and notes drawn on the map, kept on your PC.
- **Maps from your own TF2 files**: a map with no overview gets one drawn from
  its `.bsp` in your TF2 folder, with its control points, spawn rooms and
  payload track.

## Wrapped, records and fun

- **2026 Wrapped**: 14 cards on your year (class, maps, best match, month by
  month, rivals, duo, numbers), each one shareable as an image. A banner on
  Matches opens it in December and January.
- **Share cards**: a match, a season, records, rivals and more as an image to
  copy or save.
- **Records** with a "new best" card after a sync, **achievements** bronze to
  gold, **streaks** and **goals** (rating, DPM, K/D or kills per 30 minutes,
  with a line toward the target).
- **Rivals**: your nemesis, favourite victim and everyone you have six or
  more kills with.
- **Highlights** on each match page: multi-kills, Medic drops, outnumbered
  kills, round winners, each with a command to record it in TF2.
- **Compare two players**, a **map pool report** for picks and bans, and
  **what would raise your rating most** on the Rating tab.
- **Team of the week** per division, on the ETF2L and 6v6 homes.
- **Export** every match to CSV or JSON, and a **colour-blind palette**.

## Scouting

- **Your next match › Scouting report**: both lineups with ratings, their maps
  beside yours, form, head to head and a win chance.
- **Full scouting report**: their scrims and officials since their latest
  season, their demos read, where their Sniper holds, their Spy's routes,
  rollouts, and every match with its replay. From Your next match or any
  team page.

## Callouts

- **23 maps** with callouts from callouts.tf, 17 of them new: Steel,
  Badlands, Badwater, Bagel, Borneo, Cascade, Clearcut, Granary, Gullywash,
  Metalworks, Process, Reckoner, Snakewater, Sultry, Sunshine, Villa and
  Warmtic. They are drafts until players of each map check them in game.

## League data

- **Five 6v6 seasons** ETF2L named without a number (Autumn 2022 to AFS 2025)
  are read now; they arrive with the next sync.
- **Cleaner league history**: each season goes by one name, cup stages are
  read again, a match time of 0 is no longer taken as a time, and in Seasons
  20 and 21 players are no longer filed under a team that did not play.
  Corrected in the data you already have at the first start.
- **The Nations' Cup** stays in the league sample.
- Seasons 5 to 11, and many more logs for Seasons 19 to 21, are read
  correctly now and come with a rebuilt league history in a later update.

## 6v6

- **Role matchups** drawn like Highlander's class matchups: head-to-head
  kills between the two players, and each row opens into both players' cards
  with what decided it, every part's raw number, percentile, weight and swing.
- **Medic against Medic: healing per minute alive.** Each Medic's healing
  over the minutes he was alive, so you can tell a Medic who heals less
  because he died from one who just heals less.
- **Fights & aim** and **Lives on a map** on the 6v6 profile, read in your
  role (the pocket's aim is not the roamer's).
- **In depth**: your role's rating in each ETF2L 6v6 season and on each map,
  against everyone else in the role, with your rank among your division's
  players that season ("#3 of 35 pockets in Season 41 Open").
- **Official pages** in the 6v6 tab, each player with their 6v6 role and
  rating, and a **6v6 Career** with the player's 6v6 officials, teams by
  season and medals. It showed their Highlander ones before.
- **A Tournaments tab** in ETF2L 6v6: the 6v6 Cup and Nations' Cup with their
  divisions, as Highlander's.
- **Impact** on the 6v6 scoreboard (1.00 an average game), and head to head
  log by log with each rating's working.

## Highlander

- **Your rating card on your own profile**: the rating on the league scale,
  the Kills and damage / Staying alive / Playing for the team bars and your
  rank each season, in the profile's Rating tab.
- **Faster pages**: what was read once stays cached across restarts and is
  only read again when new data comes in.
- **Map pool**: official maps by default, combined logs left out, versions
  matched.

## Fixes


- **Combined logs show the right result.** logs.tf counts a combined log's
  rounds by shirt colour, so when teams swapped colours between maps the
  score mixed them up (a match lost on both maps read 3-1 won). Each part's
  own score now goes to the team that played it. Scores already stored are
  corrected at your next sync.
- **Match pages**, from going through every kind of match: a 6v6 side with a
  sub mid-match left its Scouts without a role; a combined log's head-to-head
  card showed a different rating from the scoreboard; the format badge read
  "sixes"; your own role picker cut off your name.
- "PUG PUG" (and "SCRIM SCRIM") in the match header, and an error on the
  match page when a callout was drawn as two shapes.
- Team of the week opened on AFA 2025 instead of the newest season.

- **Seasons 12 to 23**: player stats, rankings and season awards back, for
  new installs and updated ones alike. The league download now fetches
  officials it has picked but not downloaded before it looks for new ones.
- **ETF2L bans**: when ETF2L's ban list failed part-way, no Banned tag showed
  at all. The pages that were read are kept, and the rest is tried again an
  hour later.
- **6v6 after an update**: a new 6v6 model left the 6v6 profile empty until
  the next sync. The app now rates 6v6 at startup, as it does Highlander.
- **6v6 ratings missing on some players**: a team with only one Soldier
  (a Sniper in the roamer's place) left that Soldier without a role and so
  without a rating; a team's only Soldier is now its pocket. And a player
  who played an off-class most of the match, a Sniper main, now shows his
  Sniper rating on the scoreboard, the 6v6 numbers, head to head and the
  match list instead of "–".
- **New 6v6 games sync on their own**: when the app opens it looks for
  games played since it was last open and syncs them, but it only counted
  Highlander's. New 6v6 games now start that sync too (it counts every
  format you play), and the card says "new logs".
- **RGL divisions**: teams that dropped out no longer take a seed; the seeds
  are numbered over the teams still playing, and the free-agent slot comes
  last.
- An RGL season card read "42 teams · [object Object]", and a team's
  "Renamed" tooltip showed a stray comma. Both fixed.

## Coming next

- **Scouting on its own tab**: scout any team right away.
- **Rounds side by side**: two rounds of one map overlaid, your rollout
  against theirs, or this week against last.
- **Match preview** for every official, checked against the result after.
- **Practice planner**: the map and phase your losses point at.

## Thanks

ivg for the 6v6 matchups, Depruu for healing per minute alive and the 6v6
games that did not sync, Clark for the older seasons, everyone who reported
the missing stats, Java59 and Emiel for callouts.tf, and Icewind for drops.tf,
demos.tf and vbsp.

**SHA-256**

```
4e9f8a79d5ab7cb83df17c17b7706e83ce386b33b704f4188a446ea853616ee5  Flashwave.tf_0.15.0_x64-setup.exe
9a475ae5473ce142fe7a8604c2840a932529b81109111a388c7e76a440c6b018  Flashwave.tf_0.15.0_x64_en-US.msi
```

The Linux files are built on GitHub; their hashes are on the release page
beside each file.
