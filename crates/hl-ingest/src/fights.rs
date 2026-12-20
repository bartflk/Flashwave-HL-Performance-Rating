//! Kills in context: which kill opened a fight, which
//! was traded straight back, which only cleaned up, and how kills and
//! deaths sit around the ubers.
//!
//! Pure: a [`RawLog`] and its [`GameState`] in, a label per kill and counts
//! per player out. The windows were measured on this account's 195,095 kills:
//!
//! - **Fight gap, 10 s.** 89% of gaps between consecutive kills in a round
//!   are 10 s or less; the long tail beyond is the lull between fights.
//! - **Trade window, 3 s.** After a kill, the killing team's next loss peaks
//!   one second later and has halved by about three.
//!
//! Colours are the ones worn at the moment, which is all "same team" needs.

use crate::rawlog::RawLog;
use crate::state::{Charge, ChargeKind, GameState};
use hl_core::matchdata::Team;
use hl_core::TfClass;
use serde::Serialize;
use std::collections::{HashMap, HashSet};

/// A kill more than this after the previous one starts a new fight.
pub const FIGHT_GAP_S: i64 = 10;
/// A loss within this long after a kill trades it back.
pub const TRADE_S: i64 = 3;
/// "Before" and "after" a team's uber: this long either side of it.
pub const UBER_WINDOW_S: i64 = 10;
/// A pop is forced when the Medic took this much damage in the seconds before it...
pub const FORCE_DAMAGE: i64 = 90;
pub const FORCE_WINDOW_S: i64 = 3;
/// ...and a player is credited when they dealt at least this much of it.
pub const FORCE_SHARE: i64 = 40;

/// A death within this many units of a spot the player already got
/// [`STATIONARY_KILLS`] kills from, in the same life, is "stationary": the
/// Sniper rule to move after a kill or two.
pub const STATIONARY_UNITS: f64 = 300.0;
pub const STATIONARY_KILLS: usize = 2;

/// The classes that take and hold space together.
pub fn is_combo(c: TfClass) -> bool {
    matches!(c, TfClass::Medic | TfClass::Demoman | TfClass::Heavy | TfClass::Pyro)
}

/// The classes that come at a Sniper from the side or behind.
pub fn is_flank(c: TfClass) -> bool {
    matches!(c, TfClass::Scout | TfClass::Spy | TfClass::Soldier)
}

/// What one kill meant. Not exclusive: an opening pick can also be traded.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KillTags {
    /// The first kill of a fight.
    pub opening: bool,
    /// The first kill of the round.
    pub first_of_round: bool,
    /// The killer's team lost someone within [`TRADE_S`].
    pub traded: bool,
    /// The killer themselves died within [`TRADE_S`].
    pub died_after: bool,
    /// Avenged a teammate who died within [`TRADE_S`] before.
    pub trade: bool,
    /// The killer's team already had more players alive.
    pub cleanup: bool,
    /// The victim was on the combo while their team held a ready charge.
    pub into_charge: bool,
    /// The victim was a Medic holding a ready charge.
    pub drop: bool,
    /// The victim's death was traded: their team killed someone on the
    /// killer's team within [`TRADE_S`].
    pub death_traded: bool,
    /// The victim died near a spot they had already got
    /// [`STATIONARY_KILLS`] kills from in this life.
    pub stationary: bool,
}

/// One player's counts for one match.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FightStats {
    pub account_id: u32,
    /// Rounds the player was alive in at some point.
    pub rounds: u32,
    pub kills: u32,
    pub deaths: u32,
    pub opening_kills: u32,
    pub opening_deaths: u32,
    pub first_picks: u32,
    pub first_deaths: u32,
    pub traded_kills: u32,
    pub died_after_kill: u32,
    pub trade_kills: u32,
    pub cleanup_kills: u32,
    pub charged_picks: u32,
    pub drops: u32,
    /// Enemy ubers popped under this player's damage on the Medic.
    pub forces: u32,
    /// Deaths in the [`UBER_WINDOW_S`] before the player's team popped, while
    /// it was in use, and in the window after it ended.
    pub deaths_before_uber: u32,
    pub deaths_during_uber: u32,
    pub deaths_after_uber: u32,
    /// Deaths the player's team traded within [`TRADE_S`].
    pub traded_deaths: u32,
    /// Deaths by the killer's class: the enemy Sniper, a flanker (Scout,
    /// Spy, Soldier) or the combo (Medic, Demoman, Heavy, Pyro). Engineers
    /// and their sentries are in none of them.
    pub deaths_to_sniper: u32,
    pub deaths_to_flank: u32,
    pub deaths_to_combo: u32,
    /// Deaths near a spot already killed from twice in the same life.
    pub stationary_deaths: u32,
    /// Fight KAST: fights the player was alive for, and
    /// those where they got a kill or assist, survived, or had every death
    /// in it traded.
    pub fights_present: u32,
    pub fights_kast: u32,
    /// The same, except that surviving only counts when they fired a shot
    /// during the fight: sitting a fight out is not a contribution.
    pub fights_kast_engaged: u32,
    /// Q17 (ivg): each point this player was credited with, weighted by
    /// how many enemies were alive to stop it. A cap onto a wiped point
    /// adds nothing; one into a full defence adds nine. The flat `cpc`
    /// from logs.tf pays the same for both, which is the complaint.
    pub caps_contested: u32,
    /// Q25 (ivg): each point this player was credited with, weighted by
    /// how many of their own team were dead when it went in. Stored as a
    /// count, not a penalty -- which way it should push the rating is a
    /// question for the data (and for ivg's reading of the respawn rule),
    /// not something to assume here.
    pub caps_mates_dead: u32,
    /// Q25 reopened (§18b): seconds of missed waves this player's caps
    /// cost their own dead -- each dead teammate's wait beyond their
    /// team's usual one, counted only at [`crate::spawns::LONG_DELAY_S`] or
    /// more. A shorter delay is a mate who died off-timing (boSe).
    pub caps_spawn_delay: u32,
}

/// The first kill of each round, for the match page.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FirstPick {
    /// The round's number in the raw log's order.
    pub round: u32,
    /// Seconds from the round going live: the end of setup in stopwatch.
    pub after_s: i64,
    pub killer: u32,
    pub victim: u32,
}

#[derive(Debug, Clone, Default)]
pub struct Fights {
    /// Aligned with `raw.kills`; `None` for kills that are not counted
    /// (outside a round, feigns, team kills, duplicated lines).
    pub tags: Vec<Option<KillTags>>,
    pub players: Vec<FightStats>,
    pub first_picks: Vec<FirstPick>,
}

pub fn analyse(raw: &RawLog, gs: &GameState) -> Fights {
    // The map the server says it loaded: newer raw logs write one each time.
    let log_map = raw.map_loads.first().map(|(_, m)| m.clone());
    analyse_on(raw, gs, &|_| log_map.clone())
}

/// [`analyse`], told each round's map (by round number), which only the
/// capture spawn delays need.
pub fn analyse_on(raw: &RawLog, gs: &GameState, map_of_round: &dyn Fn(u32) -> Option<String>) -> Fights {
    // The kills that count, once each. Some raw logs write lines twice or
    // hold the same match twice; a repeat is the same second, pair and weapon.
    let mut seen = HashSet::new();
    let idx: Vec<usize> = raw
        .kills
        .iter()
        .enumerate()
        .filter(|(_, k)| {
            k.counts()
                && k.killer.account != k.victim.account
                && k.killer.team.is_some()
                && k.victim.team.is_some()
                && k.killer.team != k.victim.team
        })
        .filter(|(_, k)| seen.insert((k.at, k.killer.account, k.victim.account, k.weapon.clone())))
        .map(|(i, _)| i)
        .collect();

    let mut stats: HashMap<u32, FightStats> = HashMap::new();
    let mut tags: Vec<Option<KillTags>> = vec![None; raw.kills.len()];
    let mut first_picks = Vec::new();

    // Kills grouped by round, in log order within it (time order, within one part).
    let mut rounds: Vec<(u32, Vec<usize>)> = Vec::new();
    for &i in &idx {
        let r = raw.kills[i].round;
        match rounds.last_mut() {
            Some((cur, v)) if *cur == r => v.push(i),
            _ => rounds.push((r, vec![i])),
        }
    }

    for (round, ks) in &rounds {
        let at = |j: usize| raw.kills[ks[j]].at;
        for j in 0..ks.len() {
            let k = &raw.kills[ks[j]];
            let (kt, vt) = (k.killer.team.unwrap_or(Team::Red), k.victim.team.unwrap_or(Team::Red));
            let mut t = KillTags {
                first_of_round: j == 0,
                opening: j == 0 || at(j) - at(j - 1) > FIGHT_GAP_S,
                ..KillTags::default()
            };
            // What came straight after, and straight before.
            for &n in &ks[j + 1..] {
                let next = &raw.kills[n];
                if next.at - k.at > TRADE_S {
                    break;
                }
                if next.victim.team == Some(kt) {
                    t.traded = true;
                    if next.victim.account == k.killer.account {
                        t.died_after = true;
                    }
                }
            }
            for &p in ks[..j].iter().rev() {
                let prev = &raw.kills[p];
                if k.at - prev.at > TRADE_S {
                    break;
                }
                if prev.victim.team == Some(kt) {
                    t.trade = true;
                    break;
                }
            }
            // The victim's side of it: did their team kill back in time?
            t.death_traded = ks[j + 1..]
                .iter()
                .map(|&n| &raw.kills[n])
                .take_while(|next| next.at - k.at <= TRADE_S)
                .any(|next| next.killer.team == Some(vt));
            t.stationary = stationary(raw, gs, &idx, ks[j]);
            // Numbers and charge just before the kill.
            let n = gs.numbers_at(k.at - 1);
            let alive = |team: Team| if team == Team::Red { n[0] } else { n[1] };
            t.cleanup = alive(kt) > alive(vt);
            let charged = gs.charge_at(vt, k.at - 1) == Charge::Ready;
            let vclass = k.victim.class;
            t.into_charge = charged && vclass.is_some_and(is_combo);
            t.drop = charged && vclass == Some(TfClass::Medic);
            tags[ks[j]] = Some(t);

            let s = stats.entry(k.killer.account).or_insert_with(|| FightStats { account_id: k.killer.account, ..Default::default() });
            s.kills += 1;
            s.opening_kills += u32::from(t.opening);
            s.first_picks += u32::from(t.first_of_round);
            s.traded_kills += u32::from(t.traded);
            s.died_after_kill += u32::from(t.died_after);
            s.trade_kills += u32::from(t.trade);
            s.cleanup_kills += u32::from(t.cleanup);
            s.charged_picks += u32::from(t.into_charge);
            s.drops += u32::from(t.drop);

            let v = stats.entry(k.victim.account).or_insert_with(|| FightStats { account_id: k.victim.account, ..Default::default() });
            v.deaths += 1;
            v.opening_deaths += u32::from(t.opening);
            v.first_deaths += u32::from(t.first_of_round);
            v.traded_deaths += u32::from(t.death_traded);
            v.stationary_deaths += u32::from(t.stationary);
            match k.killer.class {
                Some(TfClass::Sniper) => v.deaths_to_sniper += 1,
                Some(c) if is_flank(c) => v.deaths_to_flank += 1,
                Some(c) if is_combo(c) => v.deaths_to_combo += 1,
                _ => {}
            }
            match uber_phase(gs, vt, k.at) {
                Some(UberPhase::Before) => v.deaths_before_uber += 1,
                Some(UberPhase::During) => v.deaths_during_uber += 1,
                Some(UberPhase::After) => v.deaths_after_uber += 1,
                None => {}
            }

            if j == 0 {
                let live = live_from(raw, gs, *round);
                first_picks.push(FirstPick {
                    round: *round,
                    after_s: (k.at - live.unwrap_or(k.at)).max(0),
                    killer: k.killer.account,
                    victim: k.victim.account,
                });
            }
        }
    }

    for (account, (present, kast, engaged)) in fight_kast(raw, gs, &rounds, &tags) {
        let s = stats.entry(account).or_insert_with(|| FightStats { account_id: account, ..Default::default() });
        s.fights_present = present;
        s.fights_kast = kast;
        s.fights_kast_engaged = engaged;
    }
    for (account, n) in forces(raw, gs) {
        stats.entry(account).or_insert_with(|| FightStats { account_id: account, ..Default::default() }).forces += n;
    }
    for (account, n) in rounds_alive(gs) {
        stats.entry(account).or_insert_with(|| FightStats { account_id: account, ..Default::default() }).rounds = n;
    }
    for (account, contested, mates_dead) in cap_costs(gs) {
        let s = stats.entry(account).or_insert_with(|| FightStats { account_id: account, ..Default::default() });
        s.caps_contested += contested;
        s.caps_mates_dead += mates_dead;
    }

    for (account, secs) in cap_spawn_delays(gs, map_of_round) {
        stats.entry(account).or_insert_with(|| FightStats { account_id: account, ..Default::default() }).caps_spawn_delay += secs;
    }

    let mut players: Vec<FightStats> = stats.into_values().collect();
    players.sort_by_key(|s| s.account_id);
    Fights { tags, players, first_picks }
}

/// For every capture, each capper's share of what it cost: the enemies
/// alive to stop it, and their own team's dead.
///
/// Read the moment *before* the point went in, the same instant
/// `situation::cap_worth` measured. A Highlander team is nine, so both are
/// 0..=9 per cap. Credited to every player logs.tf names as a capper,
/// because that is who the flat count already credits.
fn cap_costs(gs: &GameState) -> Vec<(u32, u32, u32)> {
    let mut out = Vec::new();
    for c in &gs.caps {
        let Some(team) = c.team else { continue };
        let n = gs.numbers_at(c.at - 1);
        let alive = |t: Team| u32::from(if t == Team::Red { n[0] } else { n[1] });
        let enemies = alive(team.other());
        // A team has nine; anyone not alive on it is dead or waiting.
        let mates_dead = 9u32.saturating_sub(alive(team));
        for &capper in &c.cappers {
            out.push((capper, enemies, mates_dead));
        }
    }
    out
}

/// Per capper, per cap: the long extra waits it cost their own dead (Q25,
/// §18b). The usual wait is per colour over the whole log, where
/// `hl situation --spawn-delay` has the round's map to key it by.
///
/// Not on payload or attack/defend: there a capture moves the
/// attackers' spawn up, and the wait that adds is the mode, not a mistake.
/// A round whose map is unknown is kept.
fn cap_spawn_delays(gs: &GameState, map_of_round: &dyn Fn(u32) -> Option<String>) -> Vec<(u32, u32)> {
    let deaths = crate::spawns::respawns(gs);
    let usual = crate::spawns::usual_waits(gs, &deaths, |_| Some(()));
    let attack_defend = |t: i64| {
        gs.round_at(t)
            .and_then(|r| map_of_round(r.num))
            .is_some_and(|m| crate::situation::Mode::of(&m) == crate::situation::Mode::Stopwatch)
    };
    let mut out = Vec::new();
    for c in &gs.caps {
        let Some(team) = c.team else { continue };
        if attack_defend(c.at) {
            continue;
        }
        let secs: f64 = deaths
            .iter()
            .filter(|d| d.team == team && d.died <= c.at && d.back > c.at)
            .filter_map(|d| Some(d.wait() as f64 - usual.get(&((), d.team))?))
            .filter(|extra| *extra >= crate::spawns::LONG_DELAY_S)
            .sum();
        if secs > 0.0 {
            for &capper in &c.cappers {
                out.push((capper, secs.round() as u32));
            }
        }
    }
    out
}

/// How far back damage on a victim earns a share of their death (Q6b).
/// HLTV uses five seconds; so does this.
pub const CREDIT_WINDOW_S: i64 = 5;

/// The killer's share is never below this. The killing blow decides the
/// fight in a way chip damage does not, and without a floor a kill finished
/// with one bullet after a teammate's rocket would credit the killer with
/// almost nothing.
pub const KILLER_FLOOR: f64 = 0.5;

/// Each counted kill's credit, for the shared fight swing (Q6b): who damaged
/// the victim in the [`CREDIT_WINDOW_S`] before the kill, and what share of
/// the kill that earns them. `(seq, account, share)`, with every kill's
/// shares summing to one.
///
/// The killer keeps [`KILLER_FLOOR`]; the rest is split across everyone on
/// the killer's side who damaged the victim in the window -- the killer
/// included -- in proportion to that damage, each hit counted up to
/// logs.tf's own cap so a backstab's 1,986 does not drown a Soldier's rocket.
/// A kill nobody else touched is the killer's alone.
///
/// Stored per kill and independent of any weight, like the kill's situation,
/// so the swing table can be retuned without re-reading a single log.
pub fn kill_credits(raw: &RawLog) -> Vec<(i64, u32, f64)> {
    let mut out = Vec::new();
    for (seq, k) in raw.kills.iter().enumerate() {
        if !k.counts() || k.killer.account == k.victim.account {
            continue;
        }
        let (Some(kt), killer) = (k.killer.team, k.killer.account) else { continue };
        let mut dealt: HashMap<u32, i64> = HashMap::new();
        for d in &raw.damage {
            if d.victim.account == k.victim.account
                && d.at <= k.at
                && d.at >= k.at - CREDIT_WINDOW_S
                && d.attacker.team == Some(kt)
                && d.attacker.account != k.victim.account
            {
                *dealt.entry(d.attacker.account).or_default() += d.amount.clamp(0, crate::rawlog::HIT_CAP);
            }
        }
        let total: i64 = dealt.values().sum();
        let others = dealt.keys().any(|a| *a != killer);
        if total == 0 || !others {
            out.push((seq as i64, killer, 1.0));
            continue;
        }
        let pool = 1.0 - KILLER_FLOOR;
        let mut killer_share = KILLER_FLOOR;
        for (&who, &amount) in &dealt {
            let share = pool * amount as f64 / total as f64;
            if who == killer {
                killer_share += share;
            } else {
                out.push((seq as i64, who, share));
            }
        }
        out.push((seq as i64, killer, killer_share));
    }
    out
}

/// Bump to recompute every stored log's fights on the next pass.
/// 2: deaths in context (traded, by killer group, stationary).
/// 3: Fight KAST.
/// 4: each kill's situation (numbers and uber advantage).
/// 5: what each capture cost -- enemies alive, own team dead (Q17, Q25).
/// 6: each kill's credit, shared with whoever damaged the victim (Q6b).
/// 7: the long respawn delays each capture cost the capper's dead (Q25, §18b).
/// 8: ...but not on payload or attack/defend.
pub const VERSION: i64 = 8;

/// Logs written per transaction by [`derive_all`].
const GROUP: usize = 100;

#[derive(Debug, Clone, Copy, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeriveSummary {
    pub derived: usize,
    pub total: usize,
}

/// Read every stored raw log the current [`VERSION`] has not read yet, or
/// all of them with `all`, and store each player's counts. About 5 ms a log.
pub async fn derive_all(
    db: &hl_db::Db,
    all: bool,
    mut progress: impl FnMut(usize, usize),
) -> anyhow::Result<DeriveSummary> {
    let ids = db.rawlog_ids().await?;
    let done: HashSet<i64> = if all { HashSet::new() } else { db.fight_logs(VERSION).await?.into_iter().collect() };
    let todo: Vec<i64> = ids.iter().copied().filter(|id| !done.contains(id)).collect();
    let mut derived = 0;
    // Written a group at a time, in one transaction each (see
    // `replace_fights_many`): a commit per log cost more than the work.
    let mut group: Vec<hl_db::FightsWrite> = Vec::with_capacity(GROUP);
    // Each round's map, so a capture knows its mode; the log's own map
    // where the rounds have none.
    let round_maps = db.all_round_map_names().await?;
    for (i, log_id) in todo.iter().copied().enumerate() {
        progress(i, todo.len());
        let Some(write) = derive_one(db, log_id, round_maps.get(&log_id)).await? else { continue };
        group.push(write);
        derived += 1;
        if group.len() == GROUP {
            db.replace_fights_many(VERSION, &group).await?;
            group.clear();
        }
    }
    if !group.is_empty() {
        db.replace_fights_many(VERSION, &group).await?;
    }
    progress(todo.len(), todo.len());
    Ok(DeriveSummary { derived, total: ids.len() })
}

/// Derive one match's fights again from its raw log and store them: the
/// match page's "Read again". False when the match has no raw log.
pub async fn derive_log(db: &hl_db::Db, log_id: i64) -> anyhow::Result<bool> {
    let round_maps = db.all_round_map_names().await?;
    let Some(write) = derive_one(db, log_id, round_maps.get(&log_id)).await? else { return Ok(false) };
    db.replace_fights_many(VERSION, &[write]).await?;
    Ok(true)
}

/// One raw log's fights, ready to store; `None` without a raw log.
async fn derive_one(
    db: &hl_db::Db,
    log_id: i64,
    rounds: Option<&std::collections::HashMap<i64, String>>,
) -> anyhow::Result<Option<hl_db::FightsWrite>> {
    let Some(zip) = db.rawlog(log_id).await? else { return Ok(None) };
    let raw = crate::rawlog::parse(&crate::rawlog::unzip(&zip)?);
    let gs = GameState::build(&raw);
    let log_map = raw.map_loads.first().map(|(_, m)| m.clone());
    // A raw log often has a Round_Start more than logs.tf has rounds (a
    // restart at the start), so the last one has no number of its own:
    // it takes the map of the nearest round before it.
    let map_of = |n: u32| {
        let m = rounds?;
        let n = i64::from(n);
        m.get(&n).or_else(|| m.iter().filter(|(k, _)| **k <= n).max_by_key(|(k, _)| **k).map(|(_, v)| v)).or_else(|| m.values().next()).cloned()
    };
    let f = analyse_on(&raw, &gs, &|n| map_of(n).or_else(|| log_map.clone()));
    let rows: Vec<hl_db::FightRow> = f.players.iter().map(row).collect();
    let situations: Vec<(i64, i8, i8)> = crate::situation::kill_states(&raw, &gs, &f.tags)
        .into_iter()
        .enumerate()
        .filter_map(|(seq, s)| s.map(|(k, _)| (seq as i64, k.diff, k.adv)))
        .collect();
    Ok(Some(hl_db::FightsWrite { log_id, rows, situations, credits: kill_credits(&raw) }))
}

/// One player's counts as `Db::fight_counts` gives them back, for logs whose
/// fights are not stored (the league sample's).
pub fn counts(s: &FightStats) -> [u32; 14] {
    [
        s.opening_kills,
        s.opening_deaths,
        s.kills,
        s.traded_kills,
        s.deaths,
        s.traded_deaths,
        s.deaths_to_flank,
        s.stationary_deaths,
        s.fights_present,
        s.fights_kast,
        s.fights_kast_engaged,
        s.caps_contested,
        s.caps_mates_dead,
        s.caps_spawn_delay,
    ]
}

/// One player's counts in `hl_db::FIGHT_COLUMNS` order.
fn row(s: &FightStats) -> hl_db::FightRow {
    let v = [
        s.rounds,
        s.kills,
        s.deaths,
        s.opening_kills,
        s.opening_deaths,
        s.first_picks,
        s.first_deaths,
        s.traded_kills,
        s.died_after_kill,
        s.trade_kills,
        s.cleanup_kills,
        s.charged_picks,
        s.drops,
        s.forces,
        s.deaths_before_uber,
        s.deaths_during_uber,
        s.deaths_after_uber,
        s.traded_deaths,
        s.deaths_to_sniper,
        s.deaths_to_flank,
        s.deaths_to_combo,
        s.stationary_deaths,
        s.fights_present,
        s.fights_kast,
        s.fights_kast_engaged,
        s.caps_contested,
        s.caps_mates_dead,
        s.caps_spawn_delay,
    ];
    hl_db::FightRow { account_id: s.account_id, values: v.map(i64::from) }
}

/// Per player: `(fights present, KAST fights, engaged KAST fights)`.
///
/// A fight is a run of a round's kills with no gap over [`FIGHT_GAP_S`];
/// it spans its first kill to its last. A player is present when alive at
/// some point in that span (including respawning into it). Engagement is a
/// shot fired from [`FIGHT_GAP_S`] before the first kill to the last.
fn fight_kast(raw: &RawLog, gs: &GameState, rounds: &[(u32, Vec<usize>)], tags: &[Option<KillTags>]) -> HashMap<u32, (u32, u32, u32)> {
    let mut shots: HashMap<u32, Vec<i64>> = HashMap::new();
    for &(at, account) in &raw.shots {
        shots.entry(account).or_default().push(at);
    }
    for v in shots.values_mut() {
        v.sort_unstable();
    }
    let fired = |account: u32, from: i64, to: i64| {
        shots.get(&account).is_some_and(|v| {
            let i = v.partition_point(|t| *t < from);
            v.get(i).is_some_and(|t| *t <= to)
        })
    };

    let mut out: HashMap<u32, (u32, u32, u32)> = HashMap::new();
    for (_, ks) in rounds {
        // Split the round's kills into fights at the opening kills.
        let mut fights: Vec<&[usize]> = Vec::new();
        let mut start = 0;
        for j in 1..=ks.len() {
            if j == ks.len() || tags[ks[j]].is_some_and(|t| t.opening) {
                fights.push(&ks[start..j]);
                start = j;
            }
        }
        for fight in fights {
            let (from, to) = (raw.kills[fight[0]].at, raw.kills[fight[fight.len() - 1]].at);
            let present: HashSet<u32> = gs.lives.iter().filter(|l| l.from <= to && l.to >= from && l.to > l.from).map(|l| l.account).collect();
            for account in present {
                let mut contributed = false;
                let mut died = false;
                let mut all_traded = true;
                for &i in fight {
                    let k = &raw.kills[i];
                    if k.killer.account == account || k.assister == Some(account) {
                        contributed = true;
                    }
                    if k.victim.account == account {
                        died = true;
                        all_traded &= tags[i].is_some_and(|t| t.death_traded);
                    }
                }
                // A suicide in the fight is a death nobody trades.
                if gs.lives.iter().any(|l| l.account == account && l.end == crate::state::LifeEnd::Suicide && l.to >= from && l.to <= to) {
                    died = true;
                    all_traded = false;
                }
                let traded = died && all_traded;
                let kast = contributed || !died || traded;
                let engaged = contributed || traded || (!died && fired(account, from - FIGHT_GAP_S, to));
                let e = out.entry(account).or_default();
                e.0 += 1;
                e.1 += u32::from(kast);
                e.2 += u32::from(engaged);
            }
        }
    }
    out
}

/// Whether the death at `raw.kills[i]` came near a spot the victim had
/// already got [`STATIONARY_KILLS`] kills from in the same life. `counted`
/// is the list of counted kills, so duplicated lines are not counted twice.
fn stationary(raw: &RawLog, gs: &GameState, counted: &[usize], i: usize) -> bool {
    let k = &raw.kills[i];
    let Some(at) = k.victim_pos else { return false };
    // The life that ended here: its start bounds "the same life".
    let Some(life) = gs.lives.iter().find(|l| l.account == k.victim.account && l.to == k.at) else { return false };
    let near = counted
        .iter()
        .map(|&n| &raw.kills[n])
        .filter(|x| x.killer.account == k.victim.account && x.at >= life.from && x.at <= k.at)
        .filter_map(|x| x.killer_pos)
        .filter(|p| {
            let d: f64 = (0..3).map(|a| f64::from(p[a] - at[a]).powi(2)).sum();
            d.sqrt() <= STATIONARY_UNITS
        })
        .count();
    near >= STATIONARY_KILLS
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum UberPhase {
    Before,
    During,
    After,
}

/// Charges that count as a team's uber: a Vaccinator's many small pops do not.
fn ubers(gs: &GameState, team: Team) -> impl Iterator<Item = &crate::state::ChargeSpan> {
    gs.charges.iter().filter(move |c| {
        c.team == team && c.kind == ChargeKind::Deployed && c.medigun.as_deref() != Some("vaccinator")
    })
}

/// Where a death of `team` at `t` falls against that team's own ubers.
fn uber_phase(gs: &GameState, team: Team, t: i64) -> Option<UberPhase> {
    if ubers(gs, team).any(|c| c.from <= t && t <= c.to) {
        Some(UberPhase::During)
    } else if ubers(gs, team).any(|c| c.from > t && c.from - t <= UBER_WINDOW_S) {
        Some(UberPhase::Before)
    } else if ubers(gs, team).any(|c| c.to < t && t - c.to <= UBER_WINDOW_S) {
        Some(UberPhase::After)
    } else {
        None
    }
}

/// Pops the Medic was pushed into: [`FORCE_DAMAGE`] on the Medic in the
/// [`FORCE_WINDOW_S`] before it. Credit to each enemy who dealt
/// [`FORCE_SHARE`] of it. A deliberate push is popped at full health, so this
/// is the usual sign of a force; it misses pops forced to save someone else.
fn forces(raw: &RawLog, gs: &GameState) -> HashMap<u32, u32> {
    let mut out: HashMap<u32, u32> = HashMap::new();
    for team in [Team::Red, Team::Blue] {
        for c in ubers(gs, team) {
            let mut by: HashMap<u32, i64> = HashMap::new();
            for d in raw.damage.iter().filter(|d| {
                d.victim.account == c.medic && d.attacker.team.is_some_and(|t| t != team) && d.at <= c.from && c.from - d.at <= FORCE_WINDOW_S
            }) {
                *by.entry(d.attacker.account).or_default() += d.amount;
            }
            if by.values().sum::<i64>() >= FORCE_DAMAGE {
                for (a, dmg) in by {
                    if dmg >= FORCE_SHARE {
                        *out.entry(a).or_default() += 1;
                    }
                }
            }
        }
    }
    out
}

/// When a round went live: the end of setup, or the round start.
fn live_from(raw: &RawLog, gs: &GameState, round: u32) -> Option<i64> {
    let start = *raw.round_starts.get((round as usize).checked_sub(1)?)?;
    let r = gs.rounds.iter().find(|r| r.start == start);
    Some(r.and_then(|r| r.setup_end).unwrap_or(start))
}

/// Rounds each player was alive in at some point.
fn rounds_alive(gs: &GameState) -> HashMap<u32, u32> {
    let mut out: HashMap<u32, u32> = HashMap::new();
    for r in &gs.rounds {
        let end = r.end.unwrap_or(i64::MAX);
        let who: HashSet<u32> = gs
            .lives
            .iter()
            .filter(|l| l.to > l.from && l.from < end && l.to > r.start)
            .map(|l| l.account)
            .collect();
        for a in who {
            *out.entry(a).or_default() += 1;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::rawlog::parse;

    fn line(sec: u32, body: &str) -> String {
        format!("L 09/15/2026 - 20:{:02}:{:02}: {body}\n", sec / 60, sec % 60)
    }
    fn p(name: &str, id: u32, team: &str) -> String {
        format!("\"{name}<{id}><[U:1:{id}]><{team}>\"")
    }
    fn kill(sec: u32, k: &str, v: &str) -> String {
        line(sec, &format!("{k} killed {v} with \"x\" (attacker_position \"0 0 0\") (victim_position \"0 0 0\")"))
    }

    /// Red: sniper 1, medic 2, demo 3. Blue: sniper 11, medic 12, demo 13.
    fn log() -> String {
        let (rs, rm, rd) = (p("rs", 1, "Red"), p("rm", 2, "Red"), p("rd", 3, "Red"));
        let (bs, bm, bd) = (p("bs", 11, "Blue"), p("bm", 12, "Blue"), p("bd", 13, "Blue"));
        let mut s = line(0, "World triggered \"Round_Start\"");
        for (who, class) in [(&rs, "sniper"), (&rm, "medic"), (&rd, "demoman"), (&bs, "sniper"), (&bm, "medic"), (&bd, "demoman")] {
            s += &line(0, &format!("{who} spawned as \"{class}\""));
        }
        s += &line(40, &format!("{bm} triggered \"chargeready\""));
        // Fight 1: Red's Sniper picks the charged Blue Medic (a drop), and
        // Blue's Demo trades him two seconds later.
        s += &kill(50, &rs, &bm);
        s += &kill(52, &bd, &rs);
        // Red's Demo avenges him at 2 v 2, then Red's Medic cleans up 2 v 1.
        s += &kill(53, &rd, &bd);
        s += &kill(55, &rm, &bs);
        // Fight 2, 30 s later: Blue's Sniper opens on Red's Medic.
        s += &line(80, &format!("{rm} triggered \"chargeready\""));
        s += &line(83, &format!("{bs} triggered \"damage\" against {rm} (damage \"100\") (weapon \"sniperrifle\")"));
        s += &line(84, &format!("{rm} triggered \"chargedeployed\" (medigun \"medigun\")"));
        s += &line(92, &format!("{rm} triggered \"chargeended\" (duration \"8\")"));
        s += &kill(95, &bs, &rd);
        s += &line(120, "World triggered \"Round_Win\" (winner \"Red\")");
        s
    }

    fn fights() -> Fights {
        let raw = parse(&log());
        let gs = GameState::build(&raw);
        analyse(&raw, &gs)
    }

    fn of(f: &Fights, id: u32) -> FightStats {
        f.players.iter().find(|s| s.account_id == id).cloned().unwrap_or_default()
    }

    #[test]
    fn a_pick_on_a_charged_medic_is_an_opening_drop_that_got_traded() {
        let f = fights();
        let t = f.tags[0].unwrap();
        assert!(t.opening && t.first_of_round && t.drop && t.into_charge);
        assert!(t.traded && t.died_after, "the Sniper died 2 s later");
        assert!(!t.cleanup, "3 v 3 before it");
        let rs = of(&f, 1);
        assert_eq!((rs.kills, rs.opening_kills, rs.first_picks, rs.drops, rs.died_after_kill), (1, 1, 1, 1, 1));
        assert_eq!(of(&f, 12).first_deaths, 1);
    }

    #[test]
    fn trades_and_cleanups() {
        let f = fights();
        let trade = f.tags[1].unwrap();
        assert!(trade.trade, "Blue's Demo avenged the Medic within 3 s");
        assert!(!trade.opening);
        let avenged = f.tags[2].unwrap();
        assert!(avenged.trade && !avenged.cleanup, "2 v 2 when Red's Demo got the kill");
        let cleanup = f.tags[3].unwrap();
        assert!(cleanup.cleanup, "2 v 1 when Red's Medic got the kill");
    }

    #[test]
    fn deaths_are_traded_when_the_team_kills_back_in_time() {
        let f = fights();
        assert!(f.tags[0].unwrap().death_traded, "Blue's Demo killed back 2 s after the Medic died");
        assert!(f.tags[1].unwrap().death_traded, "Red's Demo avenged the Sniper a second later");
        assert!(!f.tags[4].unwrap().death_traded, "nobody killed back after Red's Demo died");
        assert_eq!(of(&f, 1).traded_deaths, 1);
        assert_eq!(of(&f, 1).deaths_to_combo, 1, "a Demoman is combo");
        assert_eq!(of(&f, 3).deaths_to_sniper, 1);
    }

    /// A Red Sniper kills twice from one spot, then dies nearby (stationary);
    /// next life kills twice from there again but dies 400 units away.
    fn stationary_log() -> String {
        let (rs, b1, b2, spy) = (p("rs", 1, "Red"), p("b1", 11, "Blue"), p("b2", 12, "Blue"), p("spy", 13, "Blue"));
        let at = |sec: u32, k: &str, v: &str, kp: &str, vp: &str| {
            line(sec, &format!("{k} killed {v} with \"x\" (attacker_position \"{kp}\") (victim_position \"{vp}\")"))
        };
        let mut s = line(0, "World triggered \"Round_Start\"");
        for (who, class) in [(&rs, "sniper"), (&b1, "scout"), (&b2, "soldier"), (&spy, "spy")] {
            s += &line(0, &format!("{who} spawned as \"{class}\""));
        }
        s += &at(10, &rs, &b1, "0 0 0", "2000 0 0");
        s += &at(20, &rs, &b2, "10 0 0", "2000 0 0");
        s += &at(30, &spy, &rs, "150 0 0", "100 0 0");
        s += &line(40, &format!("{rs} spawned as \"sniper\""));
        s += &line(40, &format!("{b1} spawned as \"scout\""));
        s += &line(40, &format!("{b2} spawned as \"soldier\""));
        s += &at(50, &rs, &b1, "0 0 0", "2000 0 0");
        s += &at(60, &rs, &b2, "0 0 0", "2000 0 0");
        s += &at(70, &spy, &rs, "400 0 0", "400 0 0");
        s += &line(120, "World triggered \"Round_Win\" (winner \"Blue\")");
        s
    }

    #[test]
    fn dying_where_you_already_killed_twice_is_stationary() {
        let raw = parse(&stationary_log());
        let f = analyse(&raw, &GameState::build(&raw));
        assert!(f.tags[2].unwrap().stationary, "100 units from two kills this life");
        assert!(!f.tags[5].unwrap().stationary, "400 units away");
        let rs = of(&f, 1);
        assert_eq!((rs.stationary_deaths, rs.deaths_to_flank), (1, 2), "a Spy is a flanker");
    }

    #[test]
    fn fight_kast_counts_kills_survival_and_traded_deaths() {
        let f = fights();
        // Fight 1 (:50-:55): six players present. Red's Sniper got a kill,
        // and his death was traded. Blue's Medic died untraded? No: traded by
        // Blue's Demo. Blue's Sniper died untraded at :55 with no kill.
        let rs = of(&f, 1);
        assert_eq!((rs.fights_present, rs.fights_kast), (1, 1), "only alive for fight 1");
        let bs = of(&f, 11);
        assert_eq!(bs.fights_present, 1, "dead from :55, so not in fight 2");
        assert_eq!(bs.fights_kast, 0, "died at :55 untraded without a kill in fight 1");
        let rm = of(&f, 2);
        assert_eq!((rm.fights_present, rm.fights_kast), (2, 2), "a kill in fight 1, survived fight 2");
        assert_eq!(rm.fights_kast_engaged, 1, "survived fight 2 without firing a shot");
    }

    #[test]
    fn a_new_fight_after_the_gap_and_deaths_around_ubers() {
        let f = fights();
        let t = f.tags[4].unwrap();
        assert!(t.opening && !t.first_of_round);
        // Red's Demo died 3 s after Red's uber ended.
        assert_eq!(of(&f, 3).deaths_after_uber, 1);
        // Blue's Sniper hit the Medic for 100 a second before the pop.
        assert_eq!(of(&f, 11).forces, 1);
        assert_eq!(f.first_picks.len(), 1);
        assert_eq!(f.first_picks[0].after_s, 50);
        assert_eq!(of(&f, 1).rounds, 1);
    }
}
