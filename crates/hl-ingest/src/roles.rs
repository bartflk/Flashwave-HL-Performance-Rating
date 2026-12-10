//! A 6v6 player's role in one log (the 6v6 plan, P3).
//!
//! Two players share a class in 6v6 and play it differently (boSe.: rate
//! "definitely by role"). The Medic tells them apart: the Soldier they heal
//! most is the pocket, the other the roamer; the Scout they heal most plays
//! with the combo, the other on the flank. logs.tf's `healspread` has who
//! healed whom. The confidence is how clear the split is: 0 when both got
//! the same, 1 when one got everything.
//!
//! Off-class time (Pyro, Heavy, Engineer, Sniper, Spy) is a role of its
//! own, `off:<class>`, with its seconds: each off-class is rated by its own
//! model (question 6). A player whose main class is an off-class (a Sniper
//! all map on Product) has it as their role.
//!
//! When the split cannot be told -- no Medic, one Soldier, an old log
//! without `healspread` -- the role is left out rather than guessed.

use hl_core::{Role, SteamId, TfClass};
use serde_json::Value;
use std::collections::HashMap;

/// One player's role in a log.
#[derive(Debug, Clone, PartialEq)]
pub struct RoleRow {
    pub account_id: u32,
    pub role: Role,
    /// "healspread" (told apart by the Medic's heals) or "class" (the class
    /// says it: Demoman, Medic, an off-class).
    pub method: &'static str,
    pub confidence: Option<f64>,
    pub seconds: i64,
}

struct Player {
    account: u32,
    team: String,
    main: TfClass,
    main_secs: i64,
    classes: Vec<(TfClass, i64)>,
}

/// A player's main class from their class times (question 19, Flashy: "only
/// if the player plays the class more than 50% of the game"): an off-class
/// is someone's main class only above half their time; below, their main
/// class is the one of the six they played most, and the off-class is a
/// stint. `None` for no time at all.
pub fn main_class(classes: &[(TfClass, i64)]) -> Option<(TfClass, i64)> {
    let total: i64 = classes.iter().map(|(_, t)| *t).sum();
    let &(top, secs) = classes.iter().max_by_key(|(_, t)| *t)?;
    if Role::off_class(top).is_none() || secs * 2 > total {
        return Some((top, secs));
    }
    classes.iter().filter(|(c, _)| Role::off_class(*c).is_none()).max_by_key(|(_, t)| *t).copied().or(Some((top, secs)))
}

/// Every role in a 6v6 log, from its logs.tf JSON.
pub fn roles_of(json: &Value) -> Vec<RoleRow> {
    let Some(players) = json.get("players").and_then(Value::as_object) else { return Vec::new() };
    let mut ps: Vec<Player> = Vec::new();
    for (sid, p) in players {
        let Ok(id) = SteamId::parse(sid) else { continue };
        let team = p.get("team").and_then(Value::as_str).unwrap_or("").to_string();
        let classes: Vec<(TfClass, i64)> = p
            .get("class_stats")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|c| Some((TfClass::parse(c.get("type")?.as_str()?).ok()?, c.get("total_time")?.as_i64()?)))
            .filter(|(_, t)| *t > 0)
            .collect();
        let Some((main, main_secs)) = main_class(&classes) else { continue };
        ps.push(Player { account: id.account_id(), team, main, main_secs, classes });
    }
    // Heals by medic account, then target account.
    let mut heals: HashMap<u32, HashMap<u32, f64>> = HashMap::new();
    for (medic, targets) in json.get("healspread").and_then(Value::as_object).into_iter().flatten() {
        let Ok(m) = SteamId::parse(medic) else { continue };
        let row = heals.entry(m.account_id()).or_default();
        for (t, amount) in targets.as_object().into_iter().flatten() {
            if let (Ok(t), Some(a)) = (SteamId::parse(t), amount.as_f64()) {
                row.insert(t.account_id(), a);
            }
        }
    }

    let mut out: Vec<RoleRow> = Vec::new();
    let teams: Vec<String> = {
        let mut t: Vec<String> = ps.iter().map(|p| p.team.clone()).collect();
        t.sort();
        t.dedup();
        t
    };
    for team in &teams {
        let side: Vec<&Player> = ps.iter().filter(|p| &p.team == team).collect();
        let medic = side.iter().find(|p| p.main == TfClass::Medic).map(|p| p.account);
        let healed = |a: u32| medic.and_then(|m| heals.get(&m)).and_then(|h| h.get(&a)).copied();
        for (class, more, less) in [(TfClass::Soldier, Role::Pocket, Role::Roamer), (TfClass::Scout, Role::PocketScout, Role::FlankScout)] {
            let mut pair: Vec<&&Player> = side.iter().filter(|p| p.main == class).collect();
            // A sub mid-match leaves three on the class (the match-page audit,
            // 10 Dec 2026: BLU's three Scouts on ETF2L bagel, 30 Jan, got no
            // role and no rating). The two who played it longest are the pair.
            if pair.len() > 2 {
                pair.sort_by(|a, b| b.main_secs.cmp(&a.main_secs).then(a.account.cmp(&b.account)));
                pair.truncate(2);
            }
            // A team's only Soldier is the one with the Medic: the pocket.
            // Flashy, serveme #1572231: RED ran a Sniper in place of the
            // roamer, its Soldier had no role and so no rating. A lone Scout
            // could be either, and is left out as before.
            if pair.len() == 1 && class == TfClass::Soldier {
                out.push(RoleRow { account_id: pair[0].account, role: more, method: "lone", confidence: None, seconds: pair[0].main_secs });
                continue;
            }
            if pair.len() != 2 {
                continue;
            }
            let (Some(a), Some(b)) = (healed(pair[0].account), healed(pair[1].account)) else { continue };
            if a + b <= 0.0 {
                continue;
            }
            let (first, second) = if a >= b { (pair[0], pair[1]) } else { (pair[1], pair[0]) };
            let confidence = ((a - b).abs() / (a + b) * 1000.0).round() / 1000.0;
            out.push(RoleRow { account_id: first.account, role: more, method: "healspread", confidence: Some(confidence), seconds: first.main_secs });
            out.push(RoleRow { account_id: second.account, role: less, method: "healspread", confidence: Some(confidence), seconds: second.main_secs });
        }
        for p in &side {
            match p.main {
                TfClass::Demoman => out.push(RoleRow { account_id: p.account, role: Role::Demoman, method: "class", confidence: None, seconds: p.main_secs }),
                TfClass::Medic => out.push(RoleRow { account_id: p.account, role: Role::Medic, method: "class", confidence: None, seconds: p.main_secs }),
                _ => {}
            }
            // Every off-class played, the main one too when it is one.
            for &(c, secs) in &p.classes {
                if let Some(role) = Role::off_class(c) {
                    out.push(RoleRow { account_id: p.account, role, method: "class", confidence: None, seconds: secs });
                }
            }
        }
    }
    out.sort_by(|a, b| a.account_id.cmp(&b.account_id).then(a.role.key().cmp(&b.role.key())));
    out
}

/// One stretch on an off-class (the 6v6 plan, P3; question 6: "check WHEN
/// the offclasses are done ... and if other offclasses have been made").
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stint {
    pub account_id: u32,
    pub class: TfClass,
    /// Seconds from the first round's start.
    pub start_s: i64,
    pub end_s: i64,
    /// The round it began in, from 1.
    pub round: u32,
    /// Teammates on an off-class at some moment of it.
    pub mates_off: u32,
    /// On 5CP, the points the player's team held when it began: 1 is
    /// defending their last, 4 attacking the enemy's (question 6: "on attack
    /// or defense"). None on KOTH, or where the log's caps cannot tell.
    pub points_held: Option<u8>,
}

/// Every off-class stint in a raw log, from each player's spawns: one
/// begins when a player whose main class is one of the six spawns as an
/// off-class, and ends when they spawn as anything else, or the round ends.
/// `mains` is each player's main class (from logs.tf's class times).
pub fn stints(raw: &crate::rawlog::RawLog, mains: &HashMap<u32, TfClass>) -> Vec<Stint> {
    use crate::rawlog::EventKind;
    let t0 = raw.round_starts.first().copied().unwrap_or(0);
    let round_of = |at: i64| raw.round_starts.iter().filter(|&&s| s <= at).count().max(1) as u32;
    use hl_core::matchdata::Team;
    type Open = HashMap<u32, (TfClass, i64, Option<Team>, Option<u8>)>;
    let mut open: Open = HashMap::new();
    let mut out: Vec<(Stint, Option<Team>)> = Vec::new();
    let close = |acc: u32, at: i64, open: &mut Open, out: &mut Vec<(Stint, Option<Team>)>| {
        if let Some((class, start, team, held)) = open.remove(&acc) {
            if at > start {
                out.push((Stint { account_id: acc, class, start_s: start - t0, end_s: at - t0, round: round_of(start), mates_off: 0, points_held: held }, team));
            }
        }
    };
    // 5CP's points held by each team this round: two each and the middle
    // neutral at the start; a capture gives the capper one, and takes one
    // from the other team unless it was the neutral middle (the round's
    // first capture) -- a point not yet captured this round was the other
    // side's from the start.
    let mut held: HashMap<Team, i32> = HashMap::new();
    let mut owner: HashMap<u32, Team> = HashMap::new();
    let mut caps_this_round = 0;
    let mut cps_seen: std::collections::HashSet<u32> = std::collections::HashSet::new();
    let reset = |held: &mut HashMap<Team, i32>, owner: &mut HashMap<u32, Team>| {
        held.clear();
        held.insert(Team::Red, 2);
        held.insert(Team::Blue, 2);
        owner.clear();
    };
    reset(&mut held, &mut owner);
    for e in &raw.events {
        match &e.kind {
            EventKind::RoundStart => {
                reset(&mut held, &mut owner);
                caps_this_round = 0;
            }
            EventKind::PointCaptured { team: Some(t), cp, .. } => {
                cps_seen.insert(*cp);
                let other = if *t == Team::Red { Team::Blue } else { Team::Red };
                let took = match owner.get(cp) {
                    Some(o) => *o != *t,
                    None => caps_this_round > 0,
                };
                *held.entry(*t).or_insert(2) += 1;
                if took {
                    *held.entry(other).or_insert(2) -= 1;
                }
                owner.insert(*cp, *t);
                caps_this_round += 1;
            }
            EventKind::Spawn(a) => {
                let Some(class) = a.class else { continue };
                let main = mains.get(&a.account).copied();
                let off = Role::off_class(class).is_some() && main.is_some_and(|m| Role::off_class(m).is_none());
                let now = a.team.and_then(|t| held.get(&t)).map(|h| (*h).clamp(0, 5) as u8);
                match open.get(&a.account) {
                    Some((c, ..)) if *c == class => {}
                    Some(_) => {
                        close(a.account, e.at, &mut open, &mut out);
                        if off {
                            open.insert(a.account, (class, e.at, a.team, now));
                        }
                    }
                    None if off => {
                        open.insert(a.account, (class, e.at, a.team, now));
                    }
                    None => {}
                }
            }
            EventKind::RoundWin(_) | EventKind::RoundStalemate | EventKind::GameOver => {
                let accs: Vec<u32> = open.keys().copied().collect();
                for acc in accs {
                    close(acc, e.at, &mut open, &mut out);
                }
            }
            _ => {}
        }
    }
    let end = raw.events.last().map_or(0, |e| e.at);
    let accs: Vec<u32> = open.keys().copied().collect();
    for acc in accs {
        close(acc, end, &mut open, &mut out);
    }
    // Points held mean nothing on KOTH's one point.
    if cps_seen.len() < 3 {
        for (s, _) in &mut out {
            s.points_held = None;
        }
    }
    // Teammates off-classing at the same time.
    let all = out.clone();
    let mut stints: Vec<Stint> = out
        .into_iter()
        .map(|(mut s, team)| {
            s.mates_off = all
                .iter()
                .filter(|(o, t)| o.account_id != s.account_id && *t == team && team.is_some() && o.start_s < s.end_s && o.end_s > s.start_s)
                .map(|(o, _)| o.account_id)
                .collect::<std::collections::HashSet<_>>()
                .len() as u32;
            s
        })
        .collect();
    stints.sort_by_key(|s| (s.start_s, s.account_id));
    stints
}

/// A stored 6v6 log's off-class stints, from its raw log and its logs.tf
/// JSON; empty while its raw log is not stored.
pub async fn match_stints(db: &hl_db::Db, log_id: i64) -> anyhow::Result<Vec<Stint>> {
    let Some(zip) = db.rawlog(log_id).await? else { return Ok(Vec::new()) };
    let Some((_, body)) = db.raw_jsons(&[log_id]).await?.into_iter().next() else { return Ok(Vec::new()) };
    let json: Value = serde_json::from_str(&body)?;
    let mains: HashMap<u32, TfClass> = json
        .get("players")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .filter_map(|(sid, p)| {
            let id = SteamId::parse(sid).ok()?;
            let classes: Vec<(TfClass, i64)> = p
                .get("class_stats")?
                .as_array()?
                .iter()
                .filter_map(|c| Some((TfClass::parse(c.get("type")?.as_str()?).ok()?, c.get("total_time")?.as_i64()?)))
                .collect();
            Some((id.account_id(), main_class(&classes)?.0))
        })
        .collect();
    let raw = crate::rawlog::parse(&crate::rawlog::unzip(&zip)?);
    Ok(stints(&raw, &mains))
}

/// Set the owner's role in one of their 6v6 matches by hand, or (`None`)
/// go back to the one worked out from the Medic's heals (question 18).
pub async fn set_own_role(db: &hl_db::Db, log_id: i64, me: u32, role: Option<Role>) -> anyhow::Result<()> {
    if let Some(r) = role {
        anyhow::ensure!(matches!(r, Role::Pocket | Role::Roamer | Role::PocketScout | Role::FlankScout), "only a Soldier's or a Scout's role can be set");
    }
    db.set_role_by_hand(log_id, me, role.map(|r| r.key()).as_deref()).await?;
    if role.is_none() {
        // The worked-out roles again, the rest of the log's kept as they are.
        if let Some((_, body)) = db.raw_jsons(&[log_id]).await?.into_iter().next() {
            let v: Value = serde_json::from_str(&body)?;
            let rows: Vec<(u32, String, &str, Option<f64>, i64)> =
                roles_of(&v).into_iter().map(|r| (r.account_id, r.role.key(), r.method, r.confidence, r.seconds)).collect();
            db.put_roles(log_id, &rows).await?;
        }
    }
    Ok(())
}

/// Work out the roles of stored 6v6 logs that have none, up to `limit`
/// logs; how many were done. A log whose JSON does not read is skipped.
/// The rules that work roles out. Raised when they change, so the stored
/// worked-out roles are worked out again: 2 (0.14.1) makes a team's only
/// Soldier its pocket; 3 (0.15.0) splits the two longest of three on a class.
pub const RULES: &str = "3";
const RULES_KEY: &str = "roles_rules";

/// Whether the role rules changed since the stored roles were worked out;
/// when they did, the worked-out ones are forgotten (hand-set ones stay) for
/// [`refresh`] to work out again.
pub async fn new_rules(db: &hl_db::Db) -> anyhow::Result<bool> {
    if db.get_setting(RULES_KEY).await?.as_deref() == Some(RULES) {
        return Ok(false);
    }
    db.clear_worked_out_roles().await?;
    db.set_setting(RULES_KEY, RULES).await?;
    Ok(true)
}

pub async fn refresh(db: &hl_db::Db, limit: i64) -> anyhow::Result<usize> {
    new_rules(db).await?;
    let mut done = 0;
    for (log_id, body) in db.sixes_logs_without_roles(limit).await? {
        let Ok(v) = serde_json::from_str::<Value>(&body) else { continue };
        let rows: Vec<(u32, String, &str, Option<f64>, i64)> =
            roles_of(&v).into_iter().map(|r| (r.account_id, r.role.key(), r.method, r.confidence, r.seconds)).collect();
        // A log with no roles to give is marked with nothing, and so asked
        // again; one with a Demoman and a Medic always has some.
        db.put_roles(log_id, &rows).await?;
        done += 1;
    }
    Ok(done)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> Value {
        let body = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fixtures/sixes_4115969.json")).unwrap();
        serde_json::from_str(&body).unwrap()
    }

    fn role_of(rows: &[RoleRow], account: u32) -> Vec<String> {
        rows.iter().filter(|r| r.account_id == account).map(|r| r.role.key()).collect()
    }

    #[test]
    fn the_medic_s_heals_tell_the_pocket_from_the_roamer_and_the_combo_scout_from_the_flank() {
        let rows = roles_of(&fixture());
        // Red: the Medic healed one Soldier 3150, the other 1742.
        assert_eq!(role_of(&rows, 91333396), ["pocket"]);
        assert_eq!(role_of(&rows, 904025220), ["roamer"]);
        // Red's Scouts: 2650 (and some Heavy) against 1325 (and some Sniper).
        assert_eq!(role_of(&rows, 1110702759), ["off:heavy", "pocket_scout"]);
        assert_eq!(role_of(&rows, 95959380), ["flank_scout", "off:sniper"]);
        // Blue.
        assert_eq!(role_of(&rows, 209920373), ["pocket"]);
        assert_eq!(role_of(&rows, 188377144), ["off:sniper", "roamer"]);
        assert_eq!(role_of(&rows, 176016543), ["pocket_scout"]);
        assert_eq!(role_of(&rows, 213430090), ["flank_scout"]);
        assert_eq!(role_of(&rows, 41435165), ["demoman"]);
        assert_eq!(role_of(&rows, 139131191), ["medic"]);
        let pocket = rows.iter().find(|r| r.account_id == 91333396).unwrap();
        assert_eq!((pocket.method, pocket.confidence), ("healspread", Some(0.288)));
        let heavy = rows.iter().find(|r| r.role == Role::OffClass(TfClass::Heavy)).unwrap();
        assert_eq!(heavy.seconds, 161);
    }

    #[test]
    fn an_off_class_stint_runs_from_the_spawn_to_the_swap_back_with_the_mates_beside_it() {
        let text = [
            r#"L 11/13/2026 - 20:00:00: World triggered "Round_Start""#,
            r#"L 11/13/2026 - 20:00:01: "a<1><[U:1:10]><Red>" spawned as "soldier""#,
            r#"L 11/13/2026 - 20:00:01: "b<2><[U:1:20]><Red>" spawned as "scout""#,
            r#"L 11/13/2026 - 20:00:01: "c<3><[U:1:30]><Blue>" spawned as "sniper""#,
            r#"L 11/13/2026 - 20:02:00: "a<1><[U:1:10]><Red>" spawned as "heavyweapons""#,
            r#"L 11/13/2026 - 20:02:30: "b<2><[U:1:20]><Red>" spawned as "engineer""#,
            r#"L 11/13/2026 - 20:03:00: "a<1><[U:1:10]><Red>" spawned as "heavyweapons""#,
            r#"L 11/13/2026 - 20:04:00: "a<1><[U:1:10]><Red>" spawned as "soldier""#,
            r#"L 11/13/2026 - 20:05:00: World triggered "Round_Win" (winner "Red")"#,
        ]
        .join("\n");
        let raw = crate::rawlog::parse(&text);
        let mains: HashMap<u32, TfClass> = [(10, TfClass::Soldier), (20, TfClass::Scout), (30, TfClass::Sniper)].into_iter().collect();
        let s = stints(&raw, &mains);
        assert!(s.iter().all(|x| x.points_held.is_none()), "no captures: not told");
        let got: Vec<(u32, TfClass, i64, i64, u32, u32)> = s.iter().map(|x| (x.account_id, x.class, x.start_s, x.end_s, x.round, x.mates_off)).collect();
        assert_eq!(
            got,
            vec![(10, TfClass::Heavy, 120, 240, 1, 1), (20, TfClass::Engineer, 150, 300, 1, 1)],
            "Heavy from 2:00 until the swap back (a second Heavy spawn is the same stint); the Engineer until the round's end; a Sniper main is not off-classing"
        );
    }

    #[test]
    fn a_stint_knows_whether_its_team_was_holding_its_last() {
        // Blue takes the middle and Red's second: Red holds one point, its
        // last, when its Soldier goes Heavy.
        let text = [
            r#"L 11/13/2026 - 20:00:00: World triggered "Round_Start""#,
            r#"L 11/13/2026 - 20:00:01: "a<1><[U:1:10]><Red>" spawned as "soldier""#,
            r#"L 11/13/2026 - 20:00:30: Team "Blue" triggered "pointcaptured" (cp "2") (cpname "Mid") (numcappers "1") (player1 "b<2><[U:1:20]><Blue>") (position1 "0 0 0")"#,
            r#"L 11/13/2026 - 20:01:30: Team "Blue" triggered "pointcaptured" (cp "1") (cpname "Red 2nd") (numcappers "1") (player1 "b<2><[U:1:20]><Blue>") (position1 "0 0 0")"#,
            r#"L 11/13/2026 - 20:02:00: "a<1><[U:1:10]><Red>" spawned as "heavyweapons""#,
            r#"L 11/13/2026 - 20:03:00: Team "Red" triggered "pointcaptured" (cp "3") (cpname "Blue 2nd") (numcappers "1") (player1 "a<1><[U:1:10]><Red>") (position1 "0 0 0")"#,
            r#"L 11/13/2026 - 20:04:00: World triggered "Round_Win" (winner "Blue")"#,
        ]
        .join("\n");
        let raw = crate::rawlog::parse(&text);
        let mains: HashMap<u32, TfClass> = [(10, TfClass::Soldier), (20, TfClass::Scout)].into_iter().collect();
        let s = stints(&raw, &mains);
        assert_eq!(s.iter().map(|x| (x.class, x.points_held)).collect::<Vec<_>>(), vec![(TfClass::Heavy, Some(1))]);
    }

    #[test]
    fn an_off_class_is_a_main_class_only_above_half_the_game() {
        assert_eq!(main_class(&[(TfClass::Sniper, 1100), (TfClass::Scout, 700)]), Some((TfClass::Sniper, 1100)), "61%: a Sniper main");
        assert_eq!(main_class(&[(TfClass::Sniper, 800), (TfClass::Scout, 700), (TfClass::Soldier, 300)]), Some((TfClass::Scout, 700)), "44%: still a Scout with Sniper time");
        assert_eq!(main_class(&[(TfClass::Heavy, 300)]), Some((TfClass::Heavy, 300)), "nothing else played");
        assert_eq!(main_class(&[]), None);
    }

    #[test]
    fn three_scouts_on_a_side_split_the_two_who_played_longest() {
        // A sub: a third Red Scout for two minutes (ETF2L bagel, 30 Jan 2026).
        let mut v = fixture();
        let players = v["players"].as_object().unwrap().clone();
        let scout = players
            .iter()
            .find(|(_, p)| p["team"] == "Red" && p["class_stats"].as_array().is_some_and(|c| c.first().is_some_and(|c| c["type"] == "scout")))
            .map(|(_, p)| p.clone())
            .unwrap();
        let mut sub = scout.clone();
        for c in sub["class_stats"].as_array_mut().unwrap() {
            c["total_time"] = 120.into();
        }
        v["players"]["[U:1:999999]"] = sub;
        let rows = roles_of(&v);
        let red_scouts: Vec<&RoleRow> = rows.iter().filter(|r| matches!(r.role, Role::PocketScout | Role::FlankScout) && players.get(&SteamId::from_account_id(r.account_id).to_steamid3()).is_some_and(|p| p["team"] == "Red")).collect();
        assert_eq!(red_scouts.len(), 2, "the two regular Scouts keep their roles: {rows:?}");
        assert!(!rows.iter().any(|r| r.account_id == 999_999 && !matches!(r.role, Role::OffClass(_))), "the two-minute sub gets none");
    }

    #[test]
    fn a_team_s_only_soldier_is_its_pocket() {
        // One Red Soldier plays Sniper all match (serveme #1572231): the other is Red's pocket.
        let mut v = fixture();
        let players = v["players"].as_object().unwrap().clone();
        let soldiers: Vec<String> = players
            .iter()
            .filter(|(_, p)| p["team"] == "Red" && p["class_stats"].as_array().is_some_and(|c| c.first().is_some_and(|c| c["type"] == "soldier")))
            .map(|(k, _)| k.clone())
            .collect();
        assert_eq!(soldiers.len(), 2, "the fixture has two Red Soldiers");
        for c in v["players"][&soldiers[0]]["class_stats"].as_array_mut().unwrap() {
            if c["type"] == "soldier" {
                c["type"] = "sniper".into();
            }
        }
        let lone = SteamId::parse(&soldiers[1]).unwrap().account_id();
        let rows = roles_of(&v);
        let r = rows.iter().find(|r| r.account_id == lone && !matches!(r.role, Role::OffClass(_))).unwrap();
        assert_eq!((r.role, r.method), (Role::Pocket, "lone"));
        assert!(!rows.iter().any(|r| r.role == Role::Roamer && SteamId::parse(&soldiers[0]).unwrap().account_id() == r.account_id));
    }

    #[test]
    fn no_medic_or_one_soldier_leaves_the_split_out_rather_than_guessing() {
        let mut v = fixture();
        v["healspread"] = serde_json::json!({});
        let rows = roles_of(&v);
        assert!(rows.iter().all(|r| !matches!(r.role, Role::Pocket | Role::Roamer | Role::PocketScout | Role::FlankScout)));
        assert!(rows.iter().any(|r| r.role == Role::Demoman), "the class still says the rest");
    }
}
