//! The fun features (PLAN.md Q88-Q103, Flashy 12 Dec 2026: "these are all
//! actually crazy great. go ahead and implement them").
//!
//! The owner's games, duels and teammates are handed to the UI nearly raw:
//! records, streaks, goals, achievements and Wrapped are worked out there,
//! where they are drawn and tested. What needs the whole league (the team of
//! the week, a fixture's win chance) or a demo (the round replay) is here.

use anyhow::Result;
use hl_db::Db;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

/// One of the owner's games, for the UI's records, goals and Wrapped.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FunGame {
    pub log_id: i64,
    pub played_at: i64,
    pub map: Option<String>,
    pub title: Option<String>,
    pub class: Option<String>,
    pub role: Option<String>,
    pub time_s: i64,
    pub kills: i64,
    pub deaths: i64,
    pub assists: i64,
    pub dmg: i64,
    pub heal: i64,
    pub airshots: i64,
    pub headshots: i64,
    pub backstabs: i64,
    pub longest_streak: i64,
    pub rating: Option<f64>,
    pub won: Option<bool>,
    pub kind: Option<String>,
    pub sixes: bool,
}

/// Every game of the owner's, both formats, oldest first.
pub async fn games(db: &Db, me: u32) -> Result<Vec<FunGame>> {
    let rows = db.fun_games(me, hl_rating::MODEL_VERSION, &crate::sixes_rating::model_version()).await?;
    Ok(rows
        .into_iter()
        .map(|r| FunGame {
            log_id: r.log_id,
            played_at: r.played_at,
            map: r.map,
            title: r.title,
            class: r.class,
            role: r.role,
            time_s: r.time_s,
            kills: r.kills,
            deaths: r.deaths,
            assists: r.assists,
            dmg: r.dmg,
            heal: r.heal,
            airshots: r.airshots,
            headshots: r.headshots,
            backstabs: r.backstabs,
            longest_streak: r.longest_streak,
            rating: r.rating,
            won: r.won,
            kind: r.kind,
            sixes: r.sixes,
        })
        .collect())
}

/// Kills between the owner and one other player.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Duel {
    pub account_id: u32,
    pub name: String,
    /// Their kills on the owner.
    pub on_me: i64,
    /// The owner's kills on them.
    pub by_me: i64,
    pub matches: i64,
}

pub async fn duels(db: &Db, me: u32, from: i64, to: i64) -> Result<Vec<Duel>> {
    Ok(db
        .duels_with(me, from, to)
        .await?
        .into_iter()
        .map(|(account_id, name, on_me, by_me, matches)| Duel { account_id, name, on_me, by_me, matches })
        .collect())
}

/// A teammate in a time window.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Mate {
    pub account_id: u32,
    pub name: String,
    pub games: i64,
    pub won: i64,
}

pub async fn mates(db: &Db, me: u32, from: i64, to: i64) -> Result<Vec<Mate>> {
    Ok(db
        .teammates_between(me, from, to)
        .await?
        .into_iter()
        .map(|(account_id, name, games, won)| Mate { account_id, name, games, won })
        .collect())
}

// ---- Team of the week (Q99) ------------------------------------------------

/// Under this long on a class a game is a stint, not a game on it.
const WEEK_MIN_MINUTES: f64 = 10.0;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WeekPick {
    /// The class (Highlander) or role (6v6).
    pub slot: String,
    pub account_id: u32,
    pub name: Option<String>,
    pub team_id: Option<i64>,
    pub team: Option<String>,
    /// The average over their maps that week on it.
    pub rating: f64,
    pub maps: usize,
    /// The official, to open: the first of the week.
    pub match_id: i64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WeekDivision {
    pub division: String,
    pub tier: Option<i64>,
    pub picks: Vec<WeekPick>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WeekTeams {
    pub week: i64,
    /// When the week's first official was played.
    pub from: i64,
    pub divisions: Vec<WeekDivision>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TeamOfTheWeek {
    pub season: Option<i64>,
    pub seasons: Vec<(i64, String)>,
    /// Newest week first.
    pub weeks: Vec<WeekTeams>,
}

/// The best player on each class (or role) of each division, each week of a
/// season: the newest season with rated games unless one is asked for.
pub async fn team_of_the_week(db: &Db, sixes: bool, season: Option<i64>) -> Result<TeamOfTheWeek> {
    let format = if sixes { "sixes" } else { "highlander" };
    let version = if sixes { crate::sixes_rating::model_version() } else { hl_rating::MODEL_VERSION.to_string() };
    let seasons = db.rated_league_seasons(format).await?;
    let names = db.etf2l_names().await?;
    let teams: HashMap<i64, String> = db.team_names().await?.into_iter().collect();
    let mut tried: Vec<i64> = match season {
        Some(s) => vec![s],
        None => seasons.iter().map(|s| s.0).take(3).collect(),
    };
    tried.dedup();
    for s in tried {
        let games = db.week_games(sixes, &version, s).await?;
        let weeks = pick_weeks(&games, &names, &teams);
        if !weeks.is_empty() || season.is_some() {
            return Ok(TeamOfTheWeek { season: Some(s), seasons, weeks });
        }
    }
    Ok(TeamOfTheWeek { season: None, seasons, weeks: Vec::new() })
}

/// The picks from a season's rated games: per week, division and slot, the
/// player with the best average over their games of ten minutes or more.
pub fn pick_weeks(games: &[hl_db::WeekGame], names: &HashMap<u32, String>, teams: &HashMap<i64, String>) -> Vec<WeekTeams> {
    // (week, division, slot, account) -> (sum, n, first match, team, tier, time)
    type Key = (i64, String, String, u32);
    let mut agg: BTreeMap<Key, (f64, usize, i64, Option<i64>, Option<i64>, i64)> = BTreeMap::new();
    for g in games.iter().filter(|g| g.minutes >= WEEK_MIN_MINUTES && !g.division.is_empty()) {
        let e = agg.entry((g.week, g.division.clone(), g.slot.clone(), g.account_id)).or_insert((0.0, 0, g.match_id, g.team_id, g.tier, g.time));
        e.0 += g.rating;
        e.1 += 1;
        if g.time < e.5 {
            e.2 = g.match_id;
            e.5 = g.time;
        }
        e.3 = e.3.or(g.team_id);
    }
    let mut by_week: BTreeMap<i64, (i64, BTreeMap<String, (Option<i64>, BTreeMap<String, WeekPick>)>)> = BTreeMap::new();
    for ((week, division, slot, account), (sum, n, match_id, team_id, tier, time)) in agg {
        let rating = sum / n as f64;
        let w = by_week.entry(week).or_insert((i64::MAX, BTreeMap::new()));
        w.0 = w.0.min(time);
        let d = w.1.entry(division).or_insert((tier, BTreeMap::new()));
        let better = d.1.get(&slot).is_none_or(|p| rating > p.rating || (rating == p.rating && n > p.maps));
        if better {
            d.1.insert(
                slot.clone(),
                WeekPick {
                    slot,
                    account_id: account,
                    name: names.get(&account).cloned(),
                    team_id,
                    team: team_id.and_then(|t| teams.get(&t).cloned()),
                    rating: (rating * 100.0).round() / 100.0,
                    maps: n,
                    match_id,
                },
            );
        }
    }
    let mut out: Vec<WeekTeams> = by_week
        .into_iter()
        .map(|(week, (from, divs))| {
            let mut divisions: Vec<WeekDivision> = divs
                .into_iter()
                .map(|(division, (tier, picks))| WeekDivision { division, tier, picks: picks.into_values().collect() })
                .collect();
            divisions.sort_by_key(|d| (d.tier.unwrap_or(99), d.division.clone()));
            WeekTeams { week, from, divisions }
        })
        .collect();
    out.reverse();
    out
}

// ---- A fixture's win chance (Q91) -------------------------------------------

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WinChance {
    /// The first team's chance of winning, 0 to 1.
    pub chance: f64,
    /// Each team's strength this season on the 1.00 scale (results only).
    pub strength: (f64, f64),
    /// Each team's decided officials this season.
    pub games: (usize, usize),
    /// How often the stronger side won, over every official this was
    /// measured on (each strength fitted without that official).
    pub favourite_won: f64,
    pub measured_on: usize,
}

/// From the season's results: each team's strength fitted on rounds won
/// against whom ([`crate::catalogue::Catalogue::results_strength`]), and a
/// one-number logistic from strength difference to a win, fitted over every
/// decided official with each side's strength measured without it.
pub async fn win_chance(db: &Db, team_a: i64, team_b: i64) -> Result<Option<WinChance>> {
    let cat = crate::catalogue::Catalogue::shared(db).await?;
    Ok(cat.win_chance(team_a, team_b))
}

/// Fit `P(win) = 1 / (1 + e^(-k x))` on `(x, won)`: Newton steps, no
/// intercept (the first team is not favoured by being first).
pub fn fit_slope(pairs: &[(f64, bool)]) -> f64 {
    let mut k = 1.0;
    for _ in 0..30 {
        let (mut g, mut h) = (0.0, 0.0);
        for &(x, y) in pairs {
            let p = 1.0 / (1.0 + (-k * x).exp());
            g += (if y { 1.0 } else { 0.0 } - p) * x;
            h += p * (1.0 - p) * x * x;
        }
        // A ridge so a season of runaways cannot send k to infinity.
        g -= 0.01 * k;
        h += 0.01;
        if h <= f64::EPSILON {
            break;
        }
        let step = g / h;
        k += step;
        if step.abs() < 1e-6 {
            break;
        }
    }
    k.max(0.0)
}

// ---- Round replay (Q96) ------------------------------------------------------

/// Frames a second in a replay.
const REPLAY_HZ: f64 = 4.0;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReplayPlayer {
    pub slot: usize,
    pub account_id: Option<u32>,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReplayRoundSpan {
    /// From 1, in the demo.
    pub n: usize,
    /// Demo ticks.
    pub from: u32,
    pub to: u32,
    /// 2 RED, 3 BLU, 0 a stalemate or not finished.
    pub winner: u8,
    /// Per slot over the whole round: kills, deaths, assists, damage, healing.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub totals: Vec<[i32; 5]>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReplayDemo {
    pub demo_id: i64,
    pub map: Option<String>,
    pub tick_rate: f64,
    pub players: Vec<ReplayPlayer>,
    pub rounds: Vec<ReplayRoundSpan>,
}

/// Numbers per player per frame in [`ReplayRound::frames`].
pub const REPLAY_PER: usize = 9;

/// One round, frame by frame.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReplayRound {
    pub from: u32,
    /// Ticks between frames.
    pub step: u32,
    /// `frames[i]` is every player at `from + i * step`, [`REPLAY_PER`]
    /// numbers each in slot order: x, y, yaw in degrees, state (bit 0 alive,
    /// bits 1-2 team minus one, bits 3-6 class, bit 7 ubered, bit 8 cloaked,
    /// bit 9 disguised, bit 10 scoped), health, the Medic's charge, max health, the slot
    /// being healed plus one (0 none), ping.
    pub frames: Vec<Vec<i32>>,
    /// `(tick, killer slot or -1, victim slot)`.
    pub kills: Vec<(u32, i32, usize)>,
    /// The kill feed: every death with its weapon and assister.
    pub feed: Vec<ReplayKill>,
    /// Every hit: `[tick, attacker slot or -1, victim slot, damage, flags]`,
    /// flags 1 crit, 2 mini-crit, 4 headshot.
    pub hurts: Vec<[i32; 5]>,
    /// Healing per frame: `[frame, healer slot, amount]`, summed.
    pub heals: Vec<[i32; 3]>,
    /// Buildings and the cart, per frame: 8 numbers each, kind (1 sentry,
    /// 2 dispenser, 3 teleporter, 4 cart), x, y, team, level, health, flags
    /// (1 building, 2 sapped, 4 teleporter entrance, 8 exit), builder slot
    /// plus one.
    pub objects: Vec<Vec<i32>>,
    /// Each control point's state as it changed, from the round's start.
    pub points: Vec<ReplayPoint>,
    /// Where each control point is, from the players who stood on it.
    pub point_spots: Vec<ReplayPointSpot>,
    /// Every projectile in the round (timelines from version 3): what, whose,
    /// and its path as `[tick, x, y]`, the last point where it ended.
    pub shots: Vec<ReplayShot>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReplayShot {
    pub what: String,
    pub team: u8,
    /// The shooter's slot, or -1.
    pub owner: i32,
    pub path: Vec<[i32; 3]>,
    /// It ended in view (exploded, hit, was detonated); false when the round
    /// ended first.
    pub ended: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReplayKill {
    pub tick: u32,
    pub killer: i32,
    pub victim: usize,
    pub assister: i32,
    pub weapon: String,
    /// 1 crit, 4 headshot, 8 backstab.
    pub flags: i32,
}

/// A control point from `tick`: owned by `owner` (0 none, 2 RED, 3 BLU),
/// being taken by `capping` with `cappers` on it, at `cap_time` seconds for a
/// full capture; `blocked` when the cap was blocked at that moment.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReplayPoint {
    pub tick: u32,
    pub cp: u8,
    pub name: String,
    pub owner: u8,
    pub capping: u8,
    pub cappers: u8,
    pub cap_time: f32,
    pub blocked: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReplayPointSpot {
    pub cp: u8,
    pub x: i32,
    pub y: i32,
}

/// The STV demos of a match with a timeline, their players and rounds.
pub async fn replay_demos(db: &Db, log_id: i64) -> Result<Vec<ReplayDemo>> {
    let mut out = Vec::new();
    for demo in db.demos_for_log(log_id).await?.into_iter().filter(|d| d.kind == "stv") {
        let Some(tl) = timeline(db, demo.demo_id).await? else { continue };
        let map = db.demo_map(demo.demo_id).await?;
        out.push(ReplayDemo {
            demo_id: demo.demo_id,
            map,
            tick_rate: tl.tick_rate,
            players: tl
                .people
                .iter()
                .enumerate()
                .map(|(slot, p)| ReplayPlayer { slot, account_id: crate::aim::account_of(&p.steamid), name: p.name.clone() })
                .collect(),
            rounds: rounds_of(&tl).into_iter().map(|mut r| {
                r.totals = totals(&tl, r.from, r.to);
                r
            }).collect(),
        });
    }
    Ok(out)
}

pub async fn replay_round(db: &Db, demo_id: i64, round: usize) -> Result<Option<ReplayRound>> {
    let Some(tl) = timeline(db, demo_id).await? else { return Ok(None) };
    let Some(span) = rounds_of(&tl).into_iter().find(|r| r.n == round) else { return Ok(None) };
    Ok(Some(tokio::task::spawn_blocking(move || frames(&tl, span.from, span.to)).await?))
}

/// A demo's timeline, decoded (the last one kept): for the scouting report.
pub(crate) async fn timeline_of(db: &Db, demo_id: i64) -> Result<Option<std::sync::Arc<hl_demos::timeline::Timeline>>> {
    timeline(db, demo_id).await
}

/// Every player four times a second over a stretch of ticks: for the
/// scouting report.
pub(crate) fn frames_of(tl: &hl_demos::timeline::Timeline, from: u32, to: u32) -> ReplayRound {
    frames(tl, from, to)
}

/// The last timeline decoded: scrubbing through rounds asks for one demo
/// many times, and decoding one takes a moment.
static LAST: std::sync::Mutex<Option<(i64, std::sync::Arc<hl_demos::timeline::Timeline>)>> = std::sync::Mutex::new(None);

async fn timeline(db: &Db, demo_id: i64) -> Result<Option<std::sync::Arc<hl_demos::timeline::Timeline>>> {
    if let Some((id, tl)) = LAST.lock().map_err(|_| anyhow::anyhow!("replay cache poisoned"))?.as_ref() {
        if *id == demo_id {
            return Ok(Some(tl.clone()));
        }
    }
    let Some(row) = db.timeline(demo_id).await? else { return Ok(None) };
    let stored = hl_demos::timeline::Stored {
        version: row.version,
        tick_rate: row.tick_rate,
        stride: row.stride as u32,
        head: row.head,
        samples: row.samples,
        changes: row.changes,
        objects: row.objects,
        events: row.events,
        raw_bytes: row.raw_bytes as usize,
    };
    let tl = std::sync::Arc::new(tokio::task::spawn_blocking(move || hl_demos::timeline::Timeline::decode(&stored)).await??);
    *LAST.lock().map_err(|_| anyhow::anyhow!("replay cache poisoned"))? = Some((demo_id, tl.clone()));
    Ok(Some(tl))
}

/// Rounds: a start to its win or stalemate (or the next start, or the end).
pub fn rounds_of(tl: &hl_demos::timeline::Timeline) -> Vec<ReplayRoundSpan> {
    use hl_demos::timeline::GameEvent;
    let mut out = Vec::new();
    let mut open: Option<u32> = None;
    let push = |from: u32, to: u32, winner: u8, out: &mut Vec<ReplayRoundSpan>| {
        // A restart a few seconds long is not a round.
        if f64::from(to.saturating_sub(from)) / tl.tick_rate.max(1.0) >= 20.0 {
            out.push(ReplayRoundSpan { n: out.len() + 1, from, to, winner, totals: Vec::new() });
        }
    };
    for (t, e) in &tl.events {
        match e {
            GameEvent::TeamPlayRoundStart(_) => {
                if let Some(from) = open.replace(*t) {
                    push(from, *t, 0, &mut out);
                }
            }
            GameEvent::TeamPlayRoundWin(w) => {
                if let Some(from) = open.take() {
                    push(from, *t, w.team, &mut out);
                }
            }
            GameEvent::TeamPlayRoundStalemate(_) => {
                if let Some(from) = open.take() {
                    push(from, *t, 0, &mut out);
                }
            }
            _ => {}
        }
    }
    if let Some(from) = open {
        push(from, tl.end(), 0, &mut out);
    }
    out
}

/// TF2's ubercharged condition (`Invulnerable`).
const UBERED: usize = 5;
/// A cloaked Spy (`Stealthed`).
const CLOAKED: usize = 4;
/// A disguised Spy (`Disguised`).
const DISGUISED: usize = 3;
/// A Sniper looking down the scope (`Zoomed`).
const ZOOMED: usize = 1;

fn frames(tl: &hl_demos::timeline::Timeline, from: u32, to: u32) -> ReplayRound {
    use hl_demos::timeline::GameEvent;
    let step = ((tl.tick_rate.max(1.0) / REPLAY_HZ).round() as u32).max(1);
    let stretches: Vec<Vec<(u32, u32, hl_demos::timeline::Now)>> = (0..tl.people.len()).map(|s| tl.stretches(s)).collect();
    let mut cursor = vec![0usize; tl.people.len()];
    let mut frames = Vec::new();
    let mut t = from;
    while t <= to {
        let mut f = Vec::with_capacity(tl.people.len() * REPLAY_PER);
        for slot in 0..tl.people.len() {
            let samples = &tl.tracks[slot].samples;
            let c = &mut cursor[slot];
            while *c + 1 < samples.len() && samples[*c + 1].t <= t {
                *c += 1;
            }
            let s = &stretches[slot];
            let now = s.partition_point(|(a, _, _)| *a <= t).checked_sub(1).map(|i| s[i].2).unwrap_or_default();
            let sample = samples.get(*c).filter(|x| x.t <= t + step * 4);
            let (x, y, yaw) = sample.map_or((0, 0, 0), |x| (x.pos[0].round() as i32, x.pos[1].round() as i32, x.yaw.round() as i32));
            let alive = now.live() && sample.is_some();
            let cond = |c: usize| now.conds.get(c / 8).is_some_and(|b| (b >> (c % 8)) & 1 == 1);
            let state = i32::from(alive)
                | (i32::from(now.team.saturating_sub(1) & 3) << 1)
                | (i32::from(now.class & 15) << 3)
                | (i32::from(cond(UBERED)) << 7)
                | (i32::from(cond(CLOAKED)) << 8)
                | (i32::from(now.disguise_class != 0 && cond(DISGUISED)) << 9)
                | (i32::from(cond(ZOOMED)) << 10);
            let healing = now.heal_target.map_or(0, |s| i32::from(s) + 1);
            f.extend_from_slice(&[x, y, yaw, state, i32::from(now.health), i32::from(now.charge), i32::from(now.max_health), healing, i32::from(now.ping)]);
        }
        frames.push(f);
        t += step;
    }
    let kills = tl
        .events
        .iter()
        .filter(|(t, _)| *t >= from && *t <= to)
        .filter_map(|(t, e)| {
            let GameEvent::PlayerDeath(d) = e else { return None };
            let victim = tl.slot_of_user(d.user_id)?;
            let killer = tl.slot_of_user(d.attacker).filter(|k| *k != victim).map_or(-1, |k| k as i32);
            Some((*t, killer, victim))
        })
        .collect();
    let frame_of = |t: u32| (t.saturating_sub(from) / step) as i32;
    let slot = |user: u16| tl.slot_of_user(user).map_or(-1, |s| s as i32);
    let mut feed = Vec::new();
    let mut hurts = Vec::new();
    let mut heal_sum: std::collections::BTreeMap<(i32, i32), i32> = std::collections::BTreeMap::new();
    for (t, e) in tl.events.iter().filter(|(t, _)| *t >= from && *t <= to) {
        match e {
            GameEvent::PlayerDeath(d) => {
                let Some(victim) = tl.slot_of_user(d.user_id) else { continue };
                let killer = slot(d.attacker);
                let killer = if killer == victim as i32 { -1 } else { killer };
                let mut flags = 0;
                if d.damage_bits & (1 << 20) != 0 {
                    flags |= 1;
                }
                if d.custom_kill == 1 {
                    flags |= 4;
                }
                if d.custom_kill == 2 {
                    flags |= 8;
                }
                feed.push(ReplayKill { tick: *t, killer, victim, assister: slot(d.assister), weapon: d.weapon.to_string(), flags });
            }
            GameEvent::PlayerHurt(h) => {
                let Some(victim) = tl.slot_of_user(h.user_id) else { continue };
                let attacker = slot(h.attacker);
                if attacker == victim as i32 || h.damage_amount == 0 {
                    continue;
                }
                let flags = i32::from(h.crit) | (i32::from(h.mini_crit) << 1) | (i32::from(h.custom == 1) << 2);
                hurts.push([*t as i32, attacker, victim as i32, i32::from(h.damage_amount), flags]);
            }
            GameEvent::PlayerHealed(h) => {
                let healer = slot(h.healer);
                if healer >= 0 && slot(h.patient) != healer {
                    *heal_sum.entry((frame_of(*t), healer)).or_default() += i32::from(h.amount);
                }
            }
            _ => {}
        }
    }
    let heals = heal_sum.into_iter().map(|((f, s), a)| [f, s, a]).collect();
    ReplayRound {
        from,
        step,
        frames,
        kills,
        feed,
        hurts,
        heals,
        objects: objects_per_frame(tl, from, to, step),
        points: points_of(tl, from, to),
        point_spots: point_spots(tl),
        shots: shots_of(tl, from, to),
    }
}

/// Each projectile's flight in a round, from the timeline's "shot" rows.
fn shots_of(tl: &hl_demos::timeline::Timeline, from: u32, to: u32) -> Vec<ReplayShot> {
    let mut open: std::collections::HashMap<u32, ReplayShot> = std::collections::HashMap::new();
    let mut out = Vec::new();
    let mut rows: Vec<&hl_demos::timeline::ObjectRow> = tl.objects.iter().filter(|o| o.kind == "shot" || o.kind == "shot_end").collect();
    rows.sort_by_key(|o| o.t);
    for o in rows {
        if o.t > to {
            break;
        }
        let point = [o.t as i32, o.pos[0], o.pos[1]];
        let what = o.what.as_deref().unwrap_or("projectile");
        // A new launch on an entity still open: the old flight ended unseen.
        let fresh = open
            .get(&o.entity)
            .is_none_or(|s| (s.what != what && o.kind == "shot") || s.path.last().is_some_and(|p| o.t as i32 - p[0] > 400));
        if fresh {
            if let Some(old) = open.remove(&o.entity) {
                out.push(old);
            }
            open.insert(
                o.entity,
                ReplayShot { what: what.to_string(), team: o.team.unwrap_or(0), owner: o.by.map_or(-1, i32::from), path: Vec::new(), ended: false },
            );
        }
        let s = open.get_mut(&o.entity).expect("just inserted");
        s.path.push(point);
        if o.kind == "shot_end" {
            s.ended = true;
            if let Some(done) = open.remove(&o.entity) {
                out.push(done);
            }
        }
    }
    out.extend(open.into_values());
    // Only flights that touch the round.
    out.retain(|s| s.path.last().is_some_and(|p| p[0] >= from as i32) && s.path.first().is_some_and(|p| p[0] <= to as i32));
    out.sort_by_key(|s| s.path.first().map_or(0, |p| p[0]));
    out
}

/// Every building and the cart, as they stood at each frame.
fn objects_per_frame(tl: &hl_demos::timeline::Timeline, from: u32, to: u32, step: u32) -> Vec<Vec<i32>> {
    let kind = |k: &str| match k {
        "sentry" => 1,
        "dispenser" => 2,
        "teleporter" => 3,
        "cart" => 4,
        _ => 0,
    };
    let mut rows: Vec<&hl_demos::timeline::ObjectRow> = tl.objects.iter().filter(|o| o.kind != "reflect").collect();
    rows.sort_by_key(|o| o.t);
    let mut now: std::collections::BTreeMap<u32, &hl_demos::timeline::ObjectRow> = std::collections::BTreeMap::new();
    let mut i = 0;
    let mut out = Vec::new();
    let mut t = from;
    while t <= to {
        while i < rows.len() && rows[i].t <= t {
            let o = rows[i];
            if o.kind == "gone" {
                now.remove(&o.entity);
            } else if kind(&o.kind) != 0 {
                now.insert(o.entity, o);
            }
            i += 1;
        }
        let mut f = Vec::with_capacity(now.len() * 8);
        for o in now.values() {
            let end = match o.what.as_deref() {
                Some("entrance") => 4,
                Some("exit") => 8,
                _ => 0,
            };
            let flags = i32::from(o.building) | (i32::from(o.sapped) << 1) | end;
            f.extend_from_slice(&[
                kind(&o.kind),
                o.pos[0],
                o.pos[1],
                i32::from(o.team.unwrap_or(0)),
                i32::from(o.level.unwrap_or(0)),
                i32::from(o.health.unwrap_or(0)),
                flags,
                o.builder.map_or(0, |b| i32::from(b) + 1),
            ]);
        }
        out.push(f);
        t += step;
    }
    out
}

/// Each control point's state through a round, from its capture events: who
/// owns it, who is taking it and how many, blocks. Owners before the first
/// event of a point are unknown (0).
fn points_of(tl: &hl_demos::timeline::Timeline, from: u32, to: u32) -> Vec<ReplayPoint> {
    use hl_demos::timeline::GameEvent;
    let mut state: std::collections::BTreeMap<u8, ReplayPoint> = std::collections::BTreeMap::new();
    let mut out = Vec::new();
    for (t, e) in tl.events.iter().filter(|(t, _)| *t >= from && *t <= to) {
        let (cp, change): (u8, Box<dyn Fn(&mut ReplayPoint)>) = match e {
            GameEvent::TeamPlayPointStartCapture(c) => {
                let (cap_team, n, secs) = (c.cap_team, c.cappers.as_ref().len() as u8, c.cap_time);
                (c.cp, Box::new(move |p: &mut ReplayPoint| {
                    p.capping = cap_team;
                    p.cappers = n;
                    p.cap_time = secs;
                    p.blocked = false;
                }))
            }
            GameEvent::TeamPlayPointCaptured(c) => {
                let team = c.team;
                (c.cp, Box::new(move |p: &mut ReplayPoint| {
                    p.owner = team;
                    p.capping = 0;
                    p.cappers = 0;
                    p.blocked = false;
                }))
            }
            GameEvent::TeamPlayCaptureBroken(c) => (c.cp, Box::new(|p: &mut ReplayPoint| {
                p.capping = 0;
                p.cappers = 0;
                p.blocked = false;
            })),
            GameEvent::TeamPlayCaptureBlocked(c) => (c.cp, Box::new(|p: &mut ReplayPoint| p.blocked = true)),
            _ => continue,
        };
        let name = match e {
            GameEvent::TeamPlayPointStartCapture(c) => c.cp_name.to_string(),
            GameEvent::TeamPlayPointCaptured(c) => c.cp_name.to_string(),
            GameEvent::TeamPlayCaptureBroken(c) => c.cp_name.to_string(),
            GameEvent::TeamPlayCaptureBlocked(c) => c.cp_name.to_string(),
            _ => String::new(),
        };
        let p = state.entry(cp).or_insert_with(|| ReplayPoint { tick: *t, cp, name: name.clone(), owner: 0, capping: 0, cappers: 0, cap_time: 0.0, blocked: false });
        change(p);
        p.tick = *t;
        if !name.is_empty() {
            p.name = name;
        }
        out.push(p.clone());
    }
    out
}

/// Where each control point stands: the middle of everyone who started or
/// finished capturing it, over the whole demo.
fn point_spots(tl: &hl_demos::timeline::Timeline) -> Vec<ReplayPointSpot> {
    use hl_demos::timeline::GameEvent;
    let mut sums: std::collections::BTreeMap<u8, (f64, f64, f64)> = std::collections::BTreeMap::new();
    for (t, e) in &tl.events {
        let (cp, cappers) = match e {
            GameEvent::TeamPlayPointStartCapture(c) => (c.cp, &c.cappers),
            GameEvent::TeamPlayPointCaptured(c) => (c.cp, &c.cappers),
            _ => continue,
        };
        let raw: Vec<u8> = match cappers {
            hl_demos::timeline::MaybeUtf8String::Valid(s) => s.bytes().collect(),
            hl_demos::timeline::MaybeUtf8String::Invalid(b) => b.clone(),
        };
        for ent in raw {
            for slot in tl.slots_of_entity(u32::from(ent)) {
                if let Some(s) = tl.sample_near(slot, *t, 66) {
                    let e = sums.entry(cp).or_default();
                    e.0 += f64::from(s.pos[0]);
                    e.1 += f64::from(s.pos[1]);
                    e.2 += 1.0;
                }
            }
        }
    }
    sums.into_iter().filter(|(_, v)| v.2 > 0.0).map(|(cp, (x, y, n))| ReplayPointSpot { cp, x: (x / n).round() as i32, y: (y / n).round() as i32 }).collect()
}

/// Per slot over a stretch: kills, deaths, assists, damage, healing.
fn totals(tl: &hl_demos::timeline::Timeline, from: u32, to: u32) -> Vec<[i32; 5]> {
    use hl_demos::timeline::GameEvent;
    let mut out = vec![[0i32; 5]; tl.people.len()];
    let slot = |user: u16| tl.slot_of_user(user);
    for (_, e) in tl.events.iter().filter(|(t, _)| *t >= from && *t <= to) {
        match e {
            GameEvent::PlayerDeath(d) => {
                let victim = slot(d.user_id);
                if let Some(v) = victim {
                    out[v][1] += 1;
                }
                if let Some(k) = slot(d.attacker).filter(|k| Some(*k) != victim) {
                    out[k][0] += 1;
                }
                if let Some(a) = slot(d.assister).filter(|a| Some(*a) != victim) {
                    out[a][2] += 1;
                }
            }
            GameEvent::PlayerHurt(h) => {
                if let (Some(a), Some(v)) = (slot(h.attacker), slot(h.user_id)) {
                    if a != v {
                        out[a][3] += i32::from(h.damage_amount);
                    }
                }
            }
            GameEvent::PlayerHealed(h) => {
                if let (Some(m), Some(p)) = (slot(h.healer), slot(h.patient)) {
                    if m != p {
                        out[m][4] += i32::from(h.amount);
                    }
                }
            }
            _ => {}
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn g(week: i64, division: &str, account: u32, slot: &str, minutes: f64, rating: f64, match_id: i64) -> hl_db::WeekGame {
        hl_db::WeekGame { week, division: division.into(), tier: Some(1), account_id: account, slot: slot.into(), minutes, rating, match_id, team_id: None, time: match_id }
    }

    #[test]
    fn the_week_s_best_on_each_class_is_its_average_over_maps() {
        let games = vec![
            g(1, "High", 1, "scout", 30.0, 1.40, 10),
            g(1, "High", 1, "scout", 30.0, 1.00, 11),
            g(1, "High", 2, "scout", 30.0, 1.30, 12),
            g(1, "High", 3, "sniper", 30.0, 1.10, 12),
        ];
        let w = pick_weeks(&games, &HashMap::new(), &HashMap::new());
        let picks = &w[0].divisions[0].picks;
        let scout = picks.iter().find(|p| p.slot == "scout").unwrap();
        assert_eq!(scout.account_id, 2, "1.30 beats an average of 1.20");
        assert_eq!(picks.len(), 2);
    }

    #[test]
    fn a_stint_on_a_class_is_not_a_game_on_it() {
        let games = vec![g(1, "High", 1, "spy", 4.0, 3.00, 10), g(1, "High", 2, "spy", 25.0, 1.05, 10)];
        let w = pick_weeks(&games, &HashMap::new(), &HashMap::new());
        assert_eq!(w[0].divisions[0].picks[0].account_id, 2);
    }

    #[test]
    fn weeks_come_newest_first_and_divisions_by_tier() {
        let mut low = g(2, "Low", 5, "medic", 30.0, 1.0, 20);
        low.tier = Some(4);
        let games = vec![g(1, "High", 1, "medic", 30.0, 1.0, 10), low, g(2, "High", 6, "medic", 30.0, 1.0, 21)];
        let w = pick_weeks(&games, &HashMap::new(), &HashMap::new());
        assert_eq!(w.iter().map(|x| x.week).collect::<Vec<_>>(), vec![2, 1]);
        assert_eq!(w[0].divisions.iter().map(|d| d.division.as_str()).collect::<Vec<_>>(), vec!["High", "Low"]);
    }

    #[test]
    fn the_slope_follows_how_often_the_stronger_side_wins() {
        // The stronger side wins three in four at x = 1: k near ln 3.
        let mut pairs = Vec::new();
        for _ in 0..300 {
            pairs.push((1.0, true));
        }
        for _ in 0..100 {
            pairs.push((1.0, false));
        }
        let k = fit_slope(&pairs);
        assert!((k - 3f64.ln()).abs() < 0.05, "{k}");
    }

    #[test]
    fn a_coin_flip_has_no_slope() {
        let pairs: Vec<(f64, bool)> = (0..200).map(|i| (if i % 2 == 0 { 1.0 } else { -1.0 }, i % 4 < 2)).collect();
        assert!(fit_slope(&pairs) < 0.1);
    }
}
