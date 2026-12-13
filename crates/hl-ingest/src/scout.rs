//! The full scouting report (Flashy, 13 Dec 2026): everything the opponent
//! played since their season started, scrims as well as officials, and what
//! their demos show.
//!
//! Three steps, each its own call:
//! - [`plan`] finds their matches: each roster player's logs on logs.tf
//!   since the season started, kept where five or more of the roster played
//!   together (four in 6v6); their ETF2L match logs are the officials, the
//!   rest scrims. Then each match's STV on demos.tf, from two of the roster's
//!   demo lists. About fifteen requests in all.
//! - [`run`] imports them one by one: the log, then the demo, downloaded,
//!   checked against the log, read into a timeline and deleted.
//! - [`report`] reads the timelines: where their Sniper stands still, the
//!   ways their Spy walks and where he stabs, every player's first twenty
//!   seconds of a round (the rollout), their maps beside yours, and each
//!   match to open in the round replay.

use crate::sources::Sources;
use anyhow::{Context, Result};
use hl_core::maps::map_base;
use hl_core::{GameFormat, SteamId};
use hl_db::{Db, ScoutLog};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

/// Roster players to search logs.tf for at most: one request each.
const MAX_SEARCHED: usize = 12;
/// Logs asked of logs.tf per player: a season of scrims is well under this.
const PER_PLAYER: u32 = 400;
/// How long before their first match of the season to look: the week of
/// scrims before week one.
const BEFORE_FIRST_S: i64 = 10 * 86_400;
/// Without a season to go by, this far back.
const FALLBACK_S: i64 = 60 * 86_400;
/// Never further back than this, however early the season began.
const MAX_BACK_S: i64 = 150 * 86_400;
/// Demo lists to walk: the roster's two most frequent players. Between them
/// they are in nearly every match.
const DEMO_WALKERS: usize = 2;

fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

fn steamid64(account_id: u32) -> String {
    (u64::from(account_id) + 76_561_197_960_265_728).to_string()
}

/// What [`plan`] is doing, for the import screen.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "step", rename_all = "camelCase")]
pub enum PlanStep {
    /// Searching logs.tf for one roster player: `done` of `of`, `found`
    /// matches of the team so far.
    Logs { done: usize, of: usize, found: usize },
    /// Walking demos.tf's list: `page` pages read.
    Demos { page: usize },
}

/// What [`plan`] found.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub team_id: i64,
    pub since: i64,
    pub logs: Vec<ScoutLog>,
    /// Of them, how many have a demo to read and are not read yet.
    pub to_download: usize,
}

/// The roster to look for: everyone with an official for the team in its
/// newest season, most officials first; failing five of those, the players
/// most recently on it.
fn roster_of(team: &crate::leagues::TeamView) -> Vec<(u32, String)> {
    let season = team.seasons.first().map(|s| s.0);
    let mut now: Vec<&crate::leagues::RosterRow> = team.roster.iter().filter(|r| r.seasons.iter().any(|s| Some(s.season) == season && s.officials > 0)).collect();
    now.sort_by_key(|r| std::cmp::Reverse(r.seasons.iter().find(|s| Some(s.season) == season).map_or(0, |s| s.officials)));
    if now.len() < 5 {
        now = team.roster.iter().collect();
        now.sort_by_key(|r| std::cmp::Reverse(r.last_played));
        now.truncate(9);
    }
    now.into_iter().map(|r| (r.account_id, r.name.clone())).collect()
}

/// A cup is a day or a weekend, not a season.
fn is_cup(r: &crate::leagues::ResultRow) -> bool {
    r.stage.to_ascii_lowercase().contains("cup")
}

/// From when: ten days before their first match of the newest regular
/// season (a cup since does not count as one), never more than five months
/// back.
fn since_of(team: &crate::leagues::TeamView, fixture_time: Option<i64>) -> i64 {
    let season = team.results.iter().filter(|r| !is_cup(r)).map(|r| r.season).max().or(team.seasons.first().map(|s| s.0));
    let first = team.results.iter().filter(|r| Some(r.season) == season && !is_cup(r)).filter_map(|r| r.time).min();
    let t = now();
    let from = match (first, fixture_time) {
        (Some(a), Some(b)) => a.min(b) - BEFORE_FIRST_S,
        (Some(a), None) => a - BEFORE_FIRST_S,
        // Week one: nothing played yet this season.
        (None, Some(b)) => b.min(t) - BEFORE_FIRST_S - 7 * 86_400,
        (None, None) => t - FALLBACK_S,
    };
    from.max(t - MAX_BACK_S)
}

/// A combined log repeats its parts: left out, the parts are the matches.
/// So is a log whose map is not a map's name ("vigil/steel/ash", "upward
/// lol"): a combined upload renamed by hand.
fn is_combined(title: &str, map: &str) -> bool {
    let t = title.to_ascii_lowercase();
    let m = map.trim().to_ascii_lowercase();
    let real = ["pl_", "koth_", "cp_", "ctf_", "plr_", "ultiduo_", "bball_", "arena_"].iter().any(|p| m.starts_with(p))
        && m.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    t.contains("combined") || !real
}

/// The players a match of this format has: a Highlander log has 16 to 22
/// (stand-ins, a swap), 6v6 10 to 14.
fn players_fit(format: GameFormat, players: i64) -> bool {
    match format {
        GameFormat::Sixes => (10..=14).contains(&players),
        _ => (16..=22).contains(&players),
    }
}

fn together(format: GameFormat) -> usize {
    match format {
        GameFormat::Sixes => 4,
        _ => 5,
    }
}

/// Find the team's matches this season and their demos; stored as the
/// team's report, matches read before kept.
pub async fn plan(db: &Db, sources: &Sources, team_id: i64, fixture_time: Option<i64>, mut progress: impl FnMut(PlanStep)) -> Result<Plan> {
    let team = crate::leagues::team(db, team_id).await?.context("this team is not in the catalogue yet")?;
    let format = team.format;
    let roster = roster_of(&team);
    let since = since_of(&team, fixture_time);

    // Their officials this season, by log.
    let mut officials = HashSet::new();
    for r in team.results.iter().filter(|r| r.time.is_some_and(|t| t >= since)) {
        officials.extend(db.league_logs_of_match(r.match_id).await.unwrap_or_default());
    }

    // Each roster player's logs; a log five of them share is the team's.
    let searched: Vec<&(u32, String)> = roster.iter().take(MAX_SEARCHED).collect();
    let mut seen: HashMap<i64, (usize, String, i64)> = HashMap::new();
    let mut per_player: HashMap<u32, usize> = HashMap::new();
    for (i, (account, _)) in searched.iter().enumerate() {
        let found = seen.values().filter(|v| v.0 >= together(format)).count();
        progress(PlanStep::Logs { done: i, of: searched.len(), found });
        let logs = match sources.logstf_with_players(&[steamid64(*account)], PER_PLAYER).await {
            Ok(l) => l,
            Err(e) => {
                tracing::warn!(account, error = %format!("{e:#}"), "scouting: a roster player's logs.tf search failed");
                continue;
            }
        };
        for (id, title, map, date, players) in logs {
            if date < since || is_combined(&title, &map) || !players_fit(format, players) {
                continue;
            }
            let e = seen.entry(id).or_insert((0, map, date));
            e.0 += 1;
            *per_player.entry(*account).or_default() += 1;
        }
    }
    let mut logs: Vec<ScoutLog> = seen
        .into_iter()
        .filter(|(id, (n, _, _))| *n >= together(format) || officials.contains(id))
        .map(|(log_id, (n, map, played_at))| ScoutLog {
            log_id,
            map,
            played_at,
            kind: if officials.contains(&log_id) { "official" } else { "scrim" }.to_string(),
            roster: n as i64,
            demos_tf_id: None,
            demo_id: None,
            state: "todo".into(),
            note: None,
        })
        .collect();
    logs.sort_by_key(|l| std::cmp::Reverse(l.played_at));
    progress(PlanStep::Logs { done: searched.len(), of: searched.len(), found: logs.len() });

    // Their demos: the two players in most of the matches walk demos.tf
    // down to the season's start.
    let mut walkers: Vec<(u32, usize)> = per_player.into_iter().collect();
    walkers.sort_by_key(|(a, n)| (std::cmp::Reverse(*n), *a));
    let mut demos = Vec::new();
    let mut pages = 0;
    for (account, _) in walkers.into_iter().take(DEMO_WALKERS) {
        progress(PlanStep::Demos { page: pages });
        match crate::demostf::walk_player(sources, &steamid64(account), now(), since).await {
            Ok(d) => {
                pages += d.len().div_ceil(50).max(1);
                demos.extend(d);
            }
            Err(e) => tracing::warn!(account, error = %format!("{e:#}"), "scouting: demos.tf list failed"),
        }
    }
    demos.sort_by_key(|d| d.id);
    demos.dedup_by_key(|d| d.id);
    let unlinked: Vec<crate::demostf::Unlinked> = logs.iter().map(|l| (l.log_id, l.played_at, vec![l.map.clone()])).collect();
    let pairs: HashMap<i64, i64> = crate::demostf::match_demos(&unlinked, &demos).into_iter().map(|(log, demo, _)| (log, demo)).collect();
    for l in &mut logs {
        l.demos_tf_id = pairs.get(&l.log_id).copied();
    }

    let accounts: Vec<u32> = roster.iter().map(|r| r.0).collect();
    db.put_scout_plan(team_id, since, &accounts, &logs).await?;
    let stored = db.scout_logs(team_id).await?;
    let to_download = stored.iter().filter(|l| l.state == "todo" && l.demos_tf_id.is_some()).count();
    Ok(Plan { team_id, since, logs: stored, to_download })
}

/// One step of [`run`], for the import screen's bar.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunStep {
    pub team_id: i64,
    /// Matches finished, of `total`.
    pub done: usize,
    pub total: usize,
    pub log_id: Option<i64>,
    pub map: Option<String>,
    pub kind: Option<String>,
    /// `log`, `download`, `read` or `finished`.
    pub stage: &'static str,
    pub bytes: u64,
    pub of_bytes: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunSummary {
    pub team_id: i64,
    pub demos: usize,
    pub logs_only: usize,
    pub failed: usize,
    pub skipped: usize,
}

/// Import the team's matches still to do: each log, then its demo, read and
/// the file deleted (its timeline stays). Stops between matches on `cancel`.
#[allow(clippy::too_many_arguments)]
pub async fn run(
    db: &Db,
    sources: &Sources,
    w: &hl_rating::Weights,
    tf: &Path,
    me: Option<SteamId>,
    team_id: i64,
    cancel: &AtomicBool,
    mut progress: impl FnMut(RunStep),
) -> Result<RunSummary> {
    let todo: Vec<ScoutLog> = db.scout_logs(team_id).await?.into_iter().filter(|l| l.state == "todo").collect();
    let total = todo.len();
    let mut sum = RunSummary { team_id, ..Default::default() };
    for (i, l) in todo.iter().enumerate() {
        if cancel.load(Ordering::Relaxed) {
            sum.skipped = total - i;
            break;
        }
        let step = |stage: &'static str, bytes: u64, of_bytes: Option<u64>| RunStep {
            team_id,
            done: i,
            total,
            log_id: Some(l.log_id),
            map: Some(l.map.clone()),
            kind: Some(l.kind.clone()),
            stage,
            bytes,
            of_bytes,
        };
        progress(step("log", 0, None));
        if !db.has_match(l.log_id).await? {
            if let Err(e) = crate::sync::import_log(db, sources, w, l.log_id).await {
                db.set_scout_log(team_id, l.log_id, "failed", None, Some(&format!("{e:#}"))).await?;
                sum.failed += 1;
                continue;
            }
        }
        // A demo already read for this log (one of your own, or an earlier report).
        if let Some(d) = db.demos_for_log(l.log_id).await?.into_iter().find(|d| d.kind == "stv") {
            if db.timeline(d.demo_id).await?.is_some() {
                db.set_scout_log(team_id, l.log_id, "done", Some(d.demo_id), None).await?;
                sum.demos += 1;
                continue;
            }
        }
        let Some(demos_tf_id) = l.demos_tf_id else {
            db.set_scout_log(team_id, l.log_id, "log", None, Some("no demo on demos.tf")).await?;
            sum.logs_only += 1;
            continue;
        };
        // A demo already on this machine (yours, or fetched from a match
        // page) is never deleted: only a file this import downloads is.
        let had_before = db.demo_by_demostf_id(demos_tf_id).await?.is_some();
        let stv_dir = tf.join(hl_demos::scan::STV_DIR);
        let mut last = u64::MAX;
        let linked = crate::demo_import::link_demostf(db, sources, tf, l.log_id, demos_tf_id, me, |bytes, of| {
            let mb = bytes / 2_000_000;
            if mb != last {
                last = mb;
                progress(step("download", bytes, of));
            }
        })
        .await;
        match linked {
            Ok(linked) => {
                progress(step("read", 0, None));
                // The file goes; the timeline read from it stays.
                if let Some((path, already)) = db.demo_path(linked.demo_id).await? {
                    if !already && !had_before && Path::new(&path).starts_with(&stv_dir) {
                        match std::fs::remove_file(&path) {
                            Ok(()) => db.mark_demo_deleted(linked.demo_id).await?,
                            Err(e) if e.kind() == std::io::ErrorKind::NotFound => db.mark_demo_deleted(linked.demo_id).await?,
                            Err(e) => tracing::warn!(path = %path, error = %e, "scouting: could not delete a read demo"),
                        }
                    }
                }
                db.set_scout_log(team_id, l.log_id, "done", Some(linked.demo_id), None).await?;
                sum.demos += 1;
            }
            Err(e) => {
                let why = match e.downcast_ref::<crate::demo_import::WrongDemo>() {
                    Some(w) => w.to_string(),
                    None => format!("{e:#}"),
                };
                db.set_scout_log(team_id, l.log_id, "log", None, Some(&why)).await?;
                sum.logs_only += 1;
            }
        }
    }
    progress(RunStep { team_id, done: total, total, log_id: None, map: None, kind: None, stage: "finished", bytes: 0, of_bytes: None });
    Ok(sum)
}

// ---- The report ----------------------------------------------------------

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub played: u32,
    pub won: u32,
    pub lost: u32,
    pub officials: u32,
    pub scrims: u32,
}

impl Record {
    fn add(&mut self, won: Option<bool>, official: bool) {
        self.played += 1;
        match won {
            Some(true) => self.won += 1,
            Some(false) => self.lost += 1,
            None => {}
        }
        if official {
            self.officials += 1;
        } else {
            self.scrims += 1;
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapCompare {
    pub map: String,
    pub theirs: Record,
    pub ours: Record,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoutMatch {
    pub log_id: i64,
    pub map: String,
    pub played_at: i64,
    pub kind: String,
    pub state: String,
    pub note: Option<String>,
    pub has_demo: bool,
    /// Their rounds first.
    pub score: Option<(i64, i64)>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RosterPlayer {
    pub account_id: u32,
    pub name: String,
    /// The class they played most in these matches.
    pub class: Option<String>,
    pub games: u32,
}

/// A spot their Sniper stood still on.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hold {
    pub x: i32,
    pub y: i32,
    /// Seconds stood there, over every demo.
    pub seconds: f64,
    /// Of all his time alive on the map (on this side, for a side's holds).
    pub share: f64,
    pub callout: Option<String>,
    /// Kills from within reach of it.
    pub kills: u32,
    /// 0 either side; 2 while their team was RED, 3 while BLU.
    pub side: u8,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SniperView {
    pub holds: Vec<Hold>,
    /// `[killer x, killer y, victim x, victim y, their team]`.
    pub kills: Vec<[i32; 5]>,
    /// `[x, y, their team]`.
    pub deaths: Vec<[i32; 3]>,
    pub seconds_alive: f64,
    pub names: Vec<String>,
}

/// A place by name and how often their Spy passed it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Passed {
    pub callout: String,
    /// Of his lives.
    pub share: f64,
}

/// One Spy life, a point every half second.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpyRoute {
    /// Their team in it: 2 RED, 3 BLU.
    pub team: u8,
    pub points: Vec<[i32; 2]>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpyView {
    pub routes: Vec<SpyRoute>,
    /// Where his victims died: `[x, y, their team]`.
    pub stabs: Vec<[i32; 3]>,
    pub deaths: Vec<[i32; 3]>,
    pub passed: Vec<Passed>,
    pub lives: u32,
    pub names: Vec<String>,
}

/// One player's first twenty seconds of a round.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rollout {
    pub class: String,
    /// 2 RED, 3 BLU.
    pub team: u8,
    pub log_id: i64,
    pub round: usize,
    pub points: Vec<[i32; 2]>,
    /// Where they were at twenty seconds, by name.
    pub reached: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClassRollout {
    pub class: String,
    /// The places reached at twenty seconds, most often first.
    pub reached: Vec<Passed>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoutMap {
    pub map: String,
    pub demos: u32,
    pub rounds: u32,
    /// An attack/defence map: BLU attacks, so a side is attack or defence.
    pub sided: bool,
    /// Where anyone stood, in cells of `cell` units: the map's outline when
    /// there is no overview to draw.
    pub footprint: Vec<[i32; 2]>,
    pub cell: i32,
    pub sniper: SniperView,
    pub spy: SpyView,
    pub rollouts: Vec<Rollout>,
    pub rollout_summary: Vec<ClassRollout>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoutReport {
    pub team_id: i64,
    pub team_name: String,
    pub format: GameFormat,
    pub since: i64,
    pub built_at: i64,
    pub roster: Vec<RosterPlayer>,
    pub matches: Vec<ScoutMatch>,
    pub maps: Vec<MapCompare>,
    pub detail: Vec<ScoutMap>,
}

const CLASSES: [&str; 10] = ["", "scout", "sniper", "soldier", "demoman", "medic", "heavyweapons", "pyro", "spy", "engineer"];
/// Seconds of a round that count as its rollout.
const ROLLOUT_S: f64 = 20.0;
/// A Sniper moved less than this in a second is holding.
const STILL_UNITS: f64 = 60.0;
/// Hold spots: positions within this of each other are one spot.
const HOLD_CELL: f64 = 160.0;
const MAX_HOLDS: usize = 6;
const MAX_ROUTES: usize = 120;
const MAX_ROLLOUTS: usize = 300;
/// Frames (a quarter second each) after a spawn that do not count as a hold.
const SPAWN_GRACE: usize = 40;
/// The footprint's cells, in game units.
const FOOT_CELL: i32 = 96;

/// Maps one side attacks and the other defends: payload and attack/defence
/// control points. BLU attacks.
fn sided(map: &str) -> bool {
    let m = map.to_ascii_lowercase();
    m.starts_with("pl_") || ["cp_steel", "cp_gravelpit", "cp_dustbowl", "cp_egypt", "cp_gorge", "cp_mountainlab", "cp_manor", "cp_cadmium"].iter().any(|p| m.starts_with(p))
}

fn inside(p: [f64; 2], poly: &[[f64; 2]]) -> bool {
    let mut c = false;
    let n = poly.len();
    let mut j = n.wrapping_sub(1);
    for i in 0..n {
        let (a, b) = (poly[i], poly[j]);
        if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0] {
            c = !c;
        }
        j = i;
    }
    c
}

fn callout_at(zones: &[crate::callouts::Zone], x: f64, y: f64) -> Option<String> {
    zones.iter().find(|z| z.points.len() >= 3 && inside([x, y], &z.points)).map(|z| z.name.clone())
}

/// Per map, what [`report`] gathers before it is summed up.
#[derive(Default)]
struct Gather {
    demos: u32,
    rounds: u32,
    /// (their team, grid cell) → (sum x, sum y, seconds).
    still: HashMap<(u8, i32, i32), (f64, f64, f64)>,
    /// Their Sniper's seconds alive, by their team.
    alive: [f64; 4],
    footprint: HashSet<(i32, i32)>,
    /// An attack/defence map, by the full name of one of its logs.
    sided: bool,
    /// (account, class) → the name they played under.
    names: HashMap<(u32, &'static str), String>,
    sniper: SniperView,
    spy: SpyView,
    rollouts: Vec<Rollout>,
}

/// Each slot's team over a round: the one it was alive on most. `None` for
/// a slot never alive in it (a spectator, the STV bot).
fn slot_teams(r: &crate::fun::ReplayRound, people: usize) -> Vec<Option<usize>> {
    let mut counts = vec![[0u32; 4]; people];
    for f in (0..r.frames.len()).step_by(4) {
        for (s, c) in counts.iter_mut().enumerate() {
            let st = r.frames[f][s * crate::fun::REPLAY_PER + 3];
            if st & 1 == 1 {
                c[((st >> 1) & 3) as usize] += 1;
            }
        }
    }
    counts.iter().map(|c| (1..4).max_by_key(|t| c[*t]).filter(|t| c[*t] > 0)).collect()
}

/// One demo's rounds read for the team's players.
fn read_demo(tl: &hl_demos::timeline::Timeline, roster: &HashSet<u32>, log_id: i64, g: &mut Gather) {
    let n = tl.people.len();
    let accounts: Vec<Option<u32>> = tl.people.iter().map(|p| crate::aim::account_of(&p.steamid)).collect();
    if !accounts.iter().flatten().any(|a| roster.contains(a)) {
        return;
    }
    g.demos += 1;
    let hz = 4.0;
    for span in crate::fun::rounds_of(tl) {
        let r = crate::fun::frames_of(tl, span.from, span.to);
        if r.frames.is_empty() {
            continue;
        }
        let at = |f: usize, slot: usize| -> (i32, i32, i32) {
            let row = &r.frames[f];
            (row[slot * crate::fun::REPLAY_PER], row[slot * crate::fun::REPLAY_PER + 1], row[slot * crate::fun::REPLAY_PER + 3])
        };
        // Their team this round: the one most of the roster played on.
        let teams = slot_teams(&r, n);
        let mut votes = [0u32; 4];
        for s in 0..n {
            if let (Some(a), Some(t)) = (accounts[s], teams[s]) {
                if roster.contains(&a) {
                    votes[t] += 1;
                }
            }
        }
        let Some(their) = (1..4).max_by_key(|t| votes[*t]).filter(|t| votes[*t] >= 3) else { continue };
        g.rounds += 1;
        let team = their as u8 + 1;
        let slots: Vec<usize> = (0..n).filter(|s| teams[*s] == Some(their)).collect();
        let class_of = |st: i32| CLASSES.get(((st >> 3) & 15) as usize).copied().unwrap_or("");
        let alive = |st: i32| st & 1 == 1;

        // The map's outline: everyone, both teams, once a second.
        for f in (0..r.frames.len()).step_by(4) {
            for (s, on) in teams.iter().enumerate() {
                let (x, y, st) = at(f, s);
                if alive(st) && on.is_some() {
                    g.footprint.insert((x.div_euclid(FOOT_CELL), y.div_euclid(FOOT_CELL)));
                }
            }
        }

        // Where the round really starts: when setup ends (the attackers'
        // doors open on payload), else at the round's start.
        let frame_of = |tick: u32| (((tick.saturating_sub(r.from)) / r.step.max(1)) as usize).min(r.frames.len() - 1);
        let setup_end = tl
            .events
            .iter()
            .find(|(t, e)| *t >= span.from && *t <= span.to && matches!(e, hl_demos::timeline::GameEvent::TeamPlaySetupFinished(_)))
            .map(|(t, _)| frame_of(*t));
        let start = setup_end.unwrap_or(0);
        let roll_frames = (ROLLOUT_S * hz) as usize;
        for &s in &slots {
            let account = accounts[s].unwrap_or(0);
            // Rollout: the first twenty seconds, a point a half second.
            let (_, _, st0) = at(start, s);
            let cls0 = class_of(st0);
            if !cls0.is_empty() && alive(st0) {
                let pts: Vec<[i32; 2]> = (start..(start + roll_frames).min(r.frames.len())).step_by(2).filter(|f| alive(at(*f, s).2)).map(|f| [at(f, s).0, at(f, s).1]).collect();
                if pts.len() >= 4 {
                    g.rollouts.push(Rollout { class: cls0.to_string(), team, log_id, round: span.n, points: pts, reached: None });
                }
            }
            // Sniper and Spy over the whole round.
            let mut life: Vec<[i32; 2]> = Vec::new();
            let close = |life: &mut Vec<[i32; 2]>, g: &mut Gather| {
                if !life.is_empty() {
                    g.spy.lives += 1;
                    g.spy.routes.push(SpyRoute { team, points: std::mem::take(life) });
                }
            };
            // When this life began: a Sniper standing in spawn is waiting, not holding.
            let mut born = 0usize;
            for f in 0..r.frames.len() {
                let (x, y, st) = at(f, s);
                let cls = class_of(st);
                if alive(st) && (f == 0 || !alive(at(f - 1, s).2)) {
                    born = f;
                }
                let settled = f >= start && f >= born + SPAWN_GRACE;
                if cls == "sniper" && alive(st) {
                    g.names.entry((account, "sniper")).or_insert_with(|| tl.people[s].name.clone());
                    g.alive[team as usize] += 1.0 / hz;
                    g.sniper.seconds_alive += 1.0 / hz;
                    if f >= 4 && settled {
                        let (px, py, pst) = at(f - 4, s);
                        if alive(pst) && (f64::from(x - px)).hypot(f64::from(y - py)) < STILL_UNITS {
                            let key = (team, (f64::from(x) / HOLD_CELL).floor() as i32, (f64::from(y) / HOLD_CELL).floor() as i32);
                            let e = g.still.entry(key).or_default();
                            e.0 += f64::from(x);
                            e.1 += f64::from(y);
                            e.2 += 1.0 / hz;
                        }
                    }
                }
                if cls == "spy" && alive(st) {
                    g.names.entry((account, "spy")).or_insert_with(|| tl.people[s].name.clone());
                    if f % 2 == 0 {
                        life.push([x, y]);
                    }
                } else {
                    close(&mut life, g);
                }
            }
            close(&mut life, g);
        }
        // Kills: their Sniper's from where he stood; their Spy's victims
        // where they fell; where each of the two died.
        let t = i32::from(team);
        for &(tick, killer, victim) in &r.kills {
            let f = frame_of(tick);
            if killer >= 0 && slots.contains(&(killer as usize)) && !slots.contains(&victim) {
                let (kx, ky, kst) = at(f, killer as usize);
                let (vx, vy, _) = at(f.saturating_sub(1), victim);
                match class_of(kst) {
                    "sniper" => g.sniper.kills.push([kx, ky, vx, vy, t]),
                    "spy" => g.spy.stabs.push([vx, vy, t]),
                    _ => {}
                }
            }
            if slots.contains(&victim) {
                let (vx, vy, vst) = at(f.saturating_sub(1), victim);
                match class_of(vst) {
                    "sniper" => g.sniper.deaths.push([vx, vy, t]),
                    "spy" => g.spy.deaths.push([vx, vy, t]),
                    _ => {}
                }
            }
        }
    }
}

fn top_places(counts: HashMap<String, u32>, of: u32) -> Vec<Passed> {
    let mut v: Vec<Passed> = counts.into_iter().map(|(callout, n)| Passed { callout, share: f64::from(n) / f64::from(of.max(1)) }).collect();
    v.sort_by(|a, b| b.share.total_cmp(&a.share).then_with(|| a.callout.cmp(&b.callout)));
    v.truncate(6);
    v
}

/// The cells stood in longest, neighbours folded in: `side` 0 sums both.
fn holds_of(still: &HashMap<(u8, i32, i32), (f64, f64, f64)>, side: u8, alive: f64, kills: &[[i32; 5]], zones: &[crate::callouts::Zone]) -> Vec<Hold> {
    let mut lookup: HashMap<(i32, i32), (f64, f64, f64)> = HashMap::new();
    for ((t, x, y), v) in still {
        if side == 0 || *t == side {
            let e = lookup.entry((*x, *y)).or_default();
            e.0 += v.0;
            e.1 += v.1;
            e.2 += v.2;
        }
    }
    let mut cells: Vec<((i32, i32), f64)> = lookup.iter().map(|(k, v)| (*k, v.2)).collect();
    cells.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    let mut taken: HashSet<(i32, i32)> = HashSet::new();
    let mut out = Vec::new();
    for (key, _) in &cells {
        if taken.contains(key) || out.len() >= MAX_HOLDS {
            continue;
        }
        let (mut sx, mut sy, mut secs) = (0.0, 0.0, 0.0);
        for dx in -1..=1 {
            for dy in -1..=1 {
                let k = (key.0 + dx, key.1 + dy);
                if taken.contains(&k) {
                    continue;
                }
                if let Some(c) = lookup.get(&k) {
                    sx += c.0;
                    sy += c.1;
                    secs += c.2;
                    taken.insert(k);
                }
            }
        }
        // Too short to be a hold: a pause on the way.
        if secs < 8.0 {
            continue;
        }
        let samples = secs * 4.0;
        let (x, y) = (sx / samples, sy / samples);
        let callout = callout_at(zones, x, y);
        // Waiting in spawn is not a hold.
        if callout.as_deref().is_some_and(|c| c.to_ascii_lowercase().contains("spawn")) {
            continue;
        }
        let near = |k: &[i32; 5]| (side == 0 || k[4] == i32::from(side)) && (f64::from(k[0]) - x).hypot(f64::from(k[1]) - y) < HOLD_CELL * 1.6;
        out.push(Hold {
            x: x.round() as i32,
            y: y.round() as i32,
            seconds: secs,
            share: if alive > 0.0 { secs / alive } else { 0.0 },
            callout,
            kills: kills.iter().filter(|k| near(k)).count() as u32,
            side,
        });
    }
    out
}

fn finish(map: String, g: Gather, zones: &[crate::callouts::Zone], names: &HashMap<u32, String>) -> ScoutMap {
    let Gather { demos, rounds, still, alive, footprint, sided: is_sided, names: played_as, mut sniper, mut spy, mut rollouts } = g;
    let mut holds = holds_of(&still, 0, sniper.seconds_alive, &sniper.kills, zones);
    if is_sided {
        for side in [3u8, 2] {
            holds.extend(holds_of(&still, side, alive[side as usize], &sniper.kills, zones));
        }
    }
    sniper.holds = holds;
    // Names: their ETF2L name where the roster has it, else the one played under.
    let named = |class: &str| -> Vec<String> {
        let mut v: Vec<String> = played_as.iter().filter(|((_, c), _)| *c == class).map(|((a, _), n)| names.get(a).cloned().unwrap_or_else(|| n.clone())).collect();
        v.sort();
        v.dedup();
        v
    };
    sniper.names = named("sniper");
    spy.names = named("spy");
    // Spy: the places his lives passed through.
    let mut passed: HashMap<String, u32> = HashMap::new();
    for life in &spy.routes {
        let names: HashSet<String> = life.points.iter().filter_map(|p| callout_at(zones, f64::from(p[0]), f64::from(p[1]))).collect();
        for n in names {
            *passed.entry(n).or_default() += 1;
        }
    }
    spy.passed = top_places(passed, spy.routes.len() as u32);
    // The longer lives tell the route; a few seconds' life tells little.
    spy.routes.retain(|r| r.points.len() >= 6);
    spy.routes.sort_by_key(|r| std::cmp::Reverse(r.points.len()));
    spy.routes.truncate(MAX_ROUTES);
    // Rollouts: where each class was at twenty seconds.
    let mut by_class: HashMap<String, (HashMap<String, u32>, u32)> = HashMap::new();
    for r in &mut rollouts {
        if let Some(last) = r.points.last() {
            r.reached = callout_at(zones, f64::from(last[0]), f64::from(last[1]));
        }
        let e = by_class.entry(r.class.clone()).or_default();
        e.1 += 1;
        if let Some(n) = &r.reached {
            *e.0.entry(n.clone()).or_default() += 1;
        }
    }
    let order = |c: &str| CLASSES.iter().position(|x| *x == c).unwrap_or(99);
    let mut rollout_summary: Vec<ClassRollout> = by_class.into_iter().map(|(class, (counts, n))| ClassRollout { class, reached: top_places(counts, n) }).collect();
    rollout_summary.sort_by_key(|c| order(&c.class));
    rollouts.truncate(MAX_ROLLOUTS);
    let mut footprint: Vec<[i32; 2]> = footprint.into_iter().map(|(x, y)| [x, y]).collect();
    footprint.sort_unstable();
    ScoutMap { map, demos, rounds, sided: is_sided, footprint, cell: FOOT_CELL, sniper, spy, rollouts, rollout_summary }
}

fn won(score: Option<(i64, i64)>) -> Option<bool> {
    match score {
        Some((a, b)) if a > b => Some(true),
        Some((a, b)) if a < b => Some(false),
        _ => None,
    }
}

/// The report from what is stored: nothing is fetched.
pub async fn report(db: &Db, data: &Path, team_id: i64, me: Option<u32>) -> Result<Option<ScoutReport>> {
    let Some(head) = db.scout_head(team_id).await? else { return Ok(None) };
    let team = crate::leagues::team(db, team_id).await?;
    let (team_name, format) = team.as_ref().map_or((String::new(), GameFormat::Highlander), |t| (t.name.clone(), t.format));
    let roster: HashSet<u32> = head.roster.iter().copied().collect();
    let logs = db.scout_logs(team_id).await?;
    let ids: Vec<i64> = logs.iter().filter(|l| l.state == "done" || l.state == "log").map(|l| l.log_id).collect();
    let sides = db.scout_sides(&ids).await?;

    // Each match's side and score, and the roster's classes.
    let mut matches = Vec::new();
    let mut theirs: HashMap<String, Record> = HashMap::new();
    let mut classes: HashMap<u32, HashMap<String, u32>> = HashMap::new();
    let mut seen_names: HashMap<u32, String> = HashMap::new();
    for l in &logs {
        let mine: Vec<&(i64, i64, String, Option<String>)> = sides.iter().filter(|s| s.0 == l.log_id && roster.contains(&(s.1 as u32))).collect();
        let red = mine.iter().filter(|s| s.2 == "Red").count();
        let blue = mine.iter().filter(|s| s.2 == "Blue").count();
        let score = match db.scout_score(l.log_id).await? {
            Some((Some(r), Some(b))) if !mine.is_empty() => Some(if red >= blue { (r, b) } else { (b, r) }),
            _ => None,
        };
        for s in &mine {
            if let Some(c) = &s.3 {
                *classes.entry(s.1 as u32).or_default().entry(c.clone()).or_default() += 1;
            }
        }
        if !mine.is_empty() {
            theirs.entry(map_base(&l.map)).or_default().add(won(score), l.kind == "official");
        }
        matches.push(ScoutMatch {
            log_id: l.log_id,
            map: l.map.clone(),
            played_at: l.played_at,
            kind: l.kind.clone(),
            state: l.state.clone(),
            note: l.note.clone(),
            has_demo: l.demo_id.is_some(),
            score,
        });
    }
    if let Some(t) = &team {
        for r in &t.roster {
            seen_names.insert(r.account_id, r.name.clone());
        }
    }
    let mut roster_out: Vec<RosterPlayer> = head
        .roster
        .iter()
        .map(|a| {
            let c = classes.get(a);
            let (class, games) = c.and_then(|c| c.iter().max_by_key(|(k, n)| (**n, std::cmp::Reverse((*k).clone()))).map(|(k, _)| (Some(k.clone()), c.values().sum()))).unwrap_or((None, 0));
            RosterPlayer { account_id: *a, name: seen_names.get(a).cloned().unwrap_or_default(), class, games }
        })
        .collect();
    let order = |c: &Option<String>| c.as_deref().map_or(99, |c| CLASSES.iter().position(|x| *x == c || (c == "heavy" && *x == "heavyweapons")).unwrap_or(98));
    roster_out.sort_by_key(|r| (order(&r.class), std::cmp::Reverse(r.games)));

    // Your record on the same maps since the same day.
    let mut ours: HashMap<String, Record> = HashMap::new();
    if let Some(me) = me {
        for (_, map, _, kind, team, red, blue) in db.scout_own_maps(me, head.since).await? {
            if kind.as_deref() == Some("pug") {
                continue;
            }
            let score = match (red, blue) {
                (Some(r), Some(b)) => Some(if team == "Red" { (r, b) } else { (b, r) }),
                _ => None,
            };
            ours.entry(map_base(&map)).or_default().add(won(score), kind.as_deref() == Some("official"));
        }
    }
    let mut maps: Vec<MapCompare> = theirs.iter().map(|(m, r)| MapCompare { map: m.clone(), theirs: r.clone(), ours: ours.get(m).cloned().unwrap_or_default() }).collect();
    maps.sort_by(|a, b| b.theirs.played.cmp(&a.theirs.played).then_with(|| a.map.cmp(&b.map)));

    // The demos, map by map.
    let mut gather: HashMap<String, Gather> = HashMap::new();
    for l in logs.iter().filter(|l| l.demo_id.is_some()) {
        let Some(demo_id) = l.demo_id else { continue };
        let Some(tl) = crate::fun::timeline_of(db, demo_id).await? else { continue };
        let roster = roster.clone();
        let log_id = l.log_id;
        // Reading a timeline is CPU work: off the async threads, one at a time.
        let back = tokio::task::spawn_blocking(move || {
            let mut g = Gather::default();
            read_demo(&tl, &roster, log_id, &mut g);
            g
        })
        .await?;
        let g = gather.entry(map_base(&l.map)).or_default();
        g.sided |= sided(&l.map);
        merge(g, back);
    }
    let mut detail = Vec::new();
    for (map, g) in gather {
        let zones = crate::callouts::load(data, &map).map(|f| f.zones).unwrap_or_default();
        detail.push(finish(map, g, &zones, &seen_names));
    }
    detail.sort_by(|a, b| b.demos.cmp(&a.demos).then_with(|| a.map.cmp(&b.map)));

    Ok(Some(ScoutReport { team_id, team_name, format, since: head.since, built_at: head.built_at, roster: roster_out, matches, maps, detail }))
}

fn merge(into: &mut Gather, from: Gather) {
    into.demos += from.demos;
    into.rounds += from.rounds;
    for (k, v) in from.still {
        let e = into.still.entry(k).or_default();
        e.0 += v.0;
        e.1 += v.1;
        e.2 += v.2;
    }
    for i in 0..4 {
        into.alive[i] += from.alive[i];
    }
    into.footprint.extend(from.footprint);
    into.names.extend(from.names);
    into.sniper.seconds_alive += from.sniper.seconds_alive;
    into.sniper.kills.extend(from.sniper.kills);
    into.sniper.deaths.extend(from.sniper.deaths);
    into.spy.routes.extend(from.spy.routes);
    into.spy.stabs.extend(from.spy.stabs);
    into.spy.deaths.extend(from.spy.deaths);
    into.spy.lives += from.spy.lives;
    into.rollouts.extend(from.rollouts);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_point_is_inside_a_square_and_not_outside_it() {
        let sq = [[0.0, 0.0], [10.0, 0.0], [10.0, 10.0], [0.0, 10.0]];
        assert!(inside([5.0, 5.0], &sq));
        assert!(!inside([15.0, 5.0], &sq));
    }

    #[test]
    fn combined_logs_are_left_out() {
        assert!(is_combined("serveme.tf #123 combined", "pl_upward"));
        assert!(is_combined("x", "koth_product+pl_vigil"));
        assert!(!is_combined("serveme.tf #123", "koth_product_final"));
        assert!(is_combined("x", "vigil/steel/ash"));
        assert!(is_combined("x", "upward lol"));
        assert!(is_combined("x", ""));
    }

    #[test]
    fn a_match_needs_a_full_team_of_players() {
        assert!(players_fit(GameFormat::Highlander, 18));
        assert!(!players_fit(GameFormat::Highlander, 12));
        assert!(players_fit(GameFormat::Sixes, 12));
        assert!(!players_fit(GameFormat::Sixes, 18));
    }

    #[test]
    fn a_won_record_counts_officials_and_scrims_apart() {
        let mut r = Record::default();
        r.add(Some(true), true);
        r.add(Some(false), false);
        r.add(None, false);
        assert_eq!((r.played, r.won, r.lost, r.officials, r.scrims), (3, 1, 1, 1, 2));
    }

    #[test]
    fn neighbouring_still_cells_make_one_hold() {
        let mut g = Gather::default();
        // 20 s in one cell, 6 s next to it, 3 s far away: one hold of 26 s.
        g.still.insert((2, 0, 0), (80.0 * 50.0, 80.0 * 50.0, 20.0));
        g.still.insert((3, 1, 0), (24.0 * 200.0, 24.0 * 50.0, 6.0));
        g.still.insert((2, 20, 20), (12.0 * 3300.0, 12.0 * 3300.0, 3.0));
        g.sniper.seconds_alive = 100.0;
        let m = finish("koth_product".into(), g, &[], &HashMap::new());
        assert_eq!(m.sniper.holds.len(), 1);
        assert!((m.sniper.holds[0].seconds - 26.0).abs() < 1e-9);
        assert!((m.sniper.holds[0].share - 0.26).abs() < 1e-9);
        assert!(!m.sided, "koth has no attack or defence");
        assert_eq!(m.sniper.holds.iter().filter(|h| h.side != 0).count(), 0);
    }

    #[test]
    fn payload_and_attack_defence_maps_have_sides() {
        assert!(sided("pl_upward_f12"));
        assert!(sided("cp_steel_f12"));
        assert!(!sided("koth_product_final"));
        assert!(!sided("cp_process_f12"));
    }
}
