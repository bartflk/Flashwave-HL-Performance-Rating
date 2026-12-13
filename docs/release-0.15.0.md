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

**6v6 catches up with Highlander.** Every panel a Highlander player has, a
6v6 player now has too: Fights & aim, Lives on a map, In depth by season and
by map with your rank in each season, official pages, a 6v6 Career, a
Tournaments tab, Impact on the scoreboard and role matchups drawn like the
class matchups. Highlander's own data no longer shows on 6v6 pages. This
release also carries 0.14.1's fixes, which never went out on their own.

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

0.16.0 is mostly built: Wrapped for your year, a round replay with the map,
every player, shots and buildings, and a full scouting report on your next
opponent. After that, on the list:

- **Scouting on its own tab**: scout any team right away, not only your next
  opponent.
- **Rounds side by side**: two rounds of one map overlaid, your rollout
  against theirs, or this week against last.
- **Match preview**: a win chance before an official, from both teams'
  ratings and map history, checked against the result afterwards.
- **Practice planner**: the map and phase your losses point at.
- **Goals**: pick a number to work on and follow it week by week.
- **Callouts for every map** callouts.tf has drawn.

## Thanks

ivg for the 6v6 matchups, Depruu for healing per minute alive and the 6v6
games that did not sync, everyone who reported the missing stats, and
Icewind for drops.tf, where the older seasons' logs came from again.

**SHA-256**

```
(filled in at release)
```

The Linux files are built on GitHub; their hashes are on the release page
beside each file.
