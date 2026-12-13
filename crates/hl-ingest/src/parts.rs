//! Scoreboards for the logs a combined log was built from.
//!
//! One upload can hold three maps and an hour of play. The combined log is
//! what gets rated — counting its parts as well would double every kill — but
//! a scoreboard per map is what a player actually wants to read.
//!
//! logs.tf keeps the parts as ordinary logs, so each one normalizes and
//! scores exactly like a match of its own. Their JSON is stored in
//! `part_raw`, fetched during a sync or on demand here.

use crate::detail::{match_detail_from, view_of, MatchView};
use anyhow::{Context, Result};
use hl_core::SteamId;
use hl_db::Db;
use hl_rating::Weights;
use serde::Serialize;
use std::collections::HashSet;

/// One part of a combined log, with its own scoreboard where the data is
/// stored. `detail` is `None` until the part has been fetched.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PartScore {
    pub log_id: i64,
    pub title: Option<String>,
    pub map: Option<String>,
    pub played_at: Option<i64>,
    pub duration_s: Option<i64>,
    pub detail: Option<MatchView>,
    /// The rounds of the combined log this part covers. logs.tf copies rounds
    /// verbatim when it combines, so a part's round and its copy in the
    /// combined log start on the same second.
    pub parent_rounds: Vec<i64>,
}

/// Rounds are matched by their start time; a second either way is rounding,
/// not a different round.
const ROUND_SLACK_S: i64 = 2;

/// Every part of `log_id`, oldest first, with the scoreboards already stored
/// and the rounds each one covers in the combined log.
pub async fn scores(db: &Db, log_id: i64, me: Option<SteamId>, w: &Weights) -> Result<Vec<PartScore>> {
    let parts = db.parts_of(log_id).await?;
    let parent = db.round_spans(log_id).await?;
    let mut out = Vec::with_capacity(parts.len());
    for p in parts {
        let detail = detail_of(db, p.log_id, me, w).await?;
        out.push(PartScore {
            parent_rounds: parent_rounds(db, p.log_id, &parent).await?,
            detail,
            log_id: p.log_id,
            title: p.title,
            map: p.map,
            played_at: p.played_at,
            duration_s: p.duration_s,
        });
    }
    Ok(out)
}

/// A combined log's score from its parts (the match-page audit, 10 Dec
/// 2026): `(Red's, Blue's)` in the combined log's own team colours.
///
/// logs.tf's combined score counts rounds by the colour worn in each, so a
/// combined log whose teams swapped colours between parts mixes the two
/// teams: 22 Sept pl_vigil, lost on both maps, read 3-1 won. Each part's own
/// score is right (in stopwatch it is the map's result); it goes to the
/// combined team whose players wore that colour in the part. A part whose
/// rounds another part already covers (a "whole map" log beside its games)
/// counts once. `None` until every part is stored, or when the parts do not
/// cover the combined log's rounds.
pub async fn combined_score(db: &Db, log_id: i64, combined: &hl_core::matchdata::NormalizedLog) -> Result<Option<(i64, i64)>> {
    let parts = db.parts_of(log_id).await?;
    if parts.len() < 2 {
        return Ok(None);
    }
    let parent = db.round_spans(log_id).await?;
    let mut read = Vec::with_capacity(parts.len());
    for p in &parts {
        let Some(json) = db.part_raw(p.log_id).await? else { return Ok(None) };
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&json) else { return Ok(None) };
        let Ok(log) = crate::normalize::normalize(p.log_id, &value) else { return Ok(None) };
        let starts: Vec<i64> = log.rounds.iter().filter_map(|r| r.start_time).collect();
        let covers: Vec<i64> = parent.iter().filter(|(_, start, _)| starts.iter().any(|s| (s - start).abs() <= ROUND_SLACK_S)).map(|(n, ..)| *n).collect();
        read.push((log, covers));
    }
    Ok(score_from_parts(combined, read, parent.len()))
}

/// [`combined_score`] once the parts are read: each with the combined log's
/// rounds it covers. The single games are counted; a part made of rounds
/// already counted is skipped.
pub(crate) fn score_from_parts(combined: &hl_core::matchdata::NormalizedLog, mut parts: Vec<(hl_core::matchdata::NormalizedLog, Vec<i64>)>, rounds: usize) -> Option<(i64, i64)> {
    let team_in = |log: &hl_core::matchdata::NormalizedLog, id| log.players.iter().find(|p| p.id == id).map(|p| p.team);
    // Every part must be placed on the combined log's rounds: one that
    // matches none cannot be told from a duplicate (the S36 High final's
    // "whole map" logs beside their games read 7-6 for a final RED lost).
    if rounds == 0 || parts.iter().any(|(_, covers)| covers.is_empty()) {
        return None;
    }
    // The smallest parts first, so the one skipped is the part around
    // others: a "whole map" log is often a combined log itself, scored by
    // the colour worn in each game (the S36 High final's "Combined Upward"
    // read 2-4 over three games whose colours swapped). Its games are each
    // right.
    parts.sort_by_key(|p| p.1.len());
    let mut covered = HashSet::new();
    let (mut red, mut blue) = (0, 0);
    for (part, covers) in &parts {
        if covers.iter().all(|r| covered.contains(r)) {
            continue;
        }
        // Overlapping another part only in part: neither is the whole.
        if covers.iter().any(|r| covered.contains(r)) {
            return None;
        }
        covered.extend(covers.iter().copied());
        // Which combined team wore Red in this part: most of its players say.
        let (mut same, mut swapped) = (0, 0);
        for p in &part.players {
            match team_in(combined, p.id) {
                Some(t) if t == p.team => same += 1,
                Some(_) => swapped += 1,
                None => {}
            }
        }
        if same == 0 && swapped == 0 {
            return None;
        }
        let (r, b) = if swapped > same { (part.blue_score, part.red_score) } else { (part.red_score, part.blue_score) };
        red += r;
        blue += b;
    }
    if covered.len() < rounds {
        return None;
    }
    Some((red, blue))
}

/// Every stored combined log's score set from its parts where they are all
/// stored; how many changed. Run after a sync fetches parts.
pub async fn rescore_combined(db: &Db) -> Result<usize> {
    let mut changed = 0;
    for log_id in db.combined_log_ids().await? {
        let Some(json) = db.raw_log(log_id).await? else { continue };
        let Ok(value) = serde_json::from_str::<serde_json::Value>(&json) else { continue };
        let Ok(log) = crate::normalize::normalize(log_id, &value) else { continue };
        // The parts' score where they can be trusted, else the log's own:
        // a score set from parts placed wrongly before goes back.
        let (red, blue) = combined_score(db, log_id, &log).await?.unwrap_or((log.red_score, log.blue_score));
        if db.set_match_score(log_id, red, blue).await? {
            changed += 1;
        }
    }
    Ok(changed)
}

/// Which of the combined log's rounds came from this part, by start time.
async fn parent_rounds(db: &Db, part_id: i64, parent: &[(i64, i64, i64)]) -> Result<Vec<i64>> {
    let Some(json) = db.part_raw(part_id).await? else { return Ok(Vec::new()) };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&json) else { return Ok(Vec::new()) };
    let Ok(log) = crate::normalize::normalize(part_id, &value) else { return Ok(Vec::new()) };
    let starts: Vec<i64> = log.rounds.iter().filter_map(|r| r.start_time).collect();
    Ok(parent
        .iter()
        .filter(|(_, start, _)| starts.iter().any(|s| (s - start).abs() <= ROUND_SLACK_S))
        .map(|(num, ..)| *num)
        .collect())
}

/// Fetch one part's log from logs.tf, store it, and score it. Does nothing
/// but score it when it is already stored.
pub async fn fetch(db: &Db, sources: &crate::Sources, part_id: i64, me: Option<SteamId>, w: &Weights) -> Result<Option<MatchView>> {
    if db.part_raw(part_id).await?.is_none() {
        let (json, _) = sources
            .log_json(part_id)
            .await
            .with_context(|| format!("fetching log {part_id} from drops.tf and logs.tf"))?;
        db.store_part_raw(part_id, &json).await?;
    }
    detail_of(db, part_id, me, w).await
}

/// Build a part's match page from its stored JSON. `None` when it has not
/// been fetched, or its JSON cannot be read.
async fn detail_of(db: &Db, part_id: i64, me: Option<SteamId>, w: &Weights) -> Result<Option<MatchView>> {
    let Some(json) = db.part_raw(part_id).await? else { return Ok(None) };
    let value: serde_json::Value = match serde_json::from_str(&json) {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!(part_id, error = %e, "stored part is not valid JSON");
            return Ok(None);
        }
    };
    // A part is an ordinary log: it normalizes, and its players are rated
    // against the same pool as everyone else.
    match match_detail_from(db, part_id, &value, me, w).await {
        // The same wrapper the whole match gets. A part is one map, so its
        // `segments` is usually empty -- empty is a list, and the page can
        // read a list.
        Ok(d) => Ok(Some(view_of(db, part_id, d).await?)),
        Err(e) => {
            tracing::warn!(part_id, error = %format!("{e:#}"), "part could not be scored");
            Ok(None)
        }
    }
}

#[cfg(test)]
mod score_tests {
    use super::score_from_parts;
    use crate::normalize::normalize;
    use serde_json::json;

    /// A log of four players, `us` on `our` colour, with its own score.
    fn log(id: i64, our: &str, red: i64, blue: i64) -> hl_core::matchdata::NormalizedLog {
        let them = if our == "Red" { "Blue" } else { "Red" };
        normalize(id, &json!({ "info": { "map": "pl_vigil_rc10", "date": 1_700_000_000 }, "length": 900,
            "players": { "[U:1:1]": { "team": our }, "[U:1:2]": { "team": our }, "[U:1:3]": { "team": them }, "[U:1:4]": { "team": them } },
            "teams": { "Red": { "score": red }, "Blue": { "score": blue } } })).unwrap()
    }

    #[test]
    fn a_combined_log_whose_colours_swapped_is_scored_from_its_parts() {
        // 22 Sept 2026, pl_vigil: we were Blue in the combined log, Red in
        // part 1 (Blue won it 1-0) and Blue in part 2 (Red won it 1-0): two
        // maps lost. The combined log's own score said Blue 3-1.
        let combined = log(9, "Blue", 1, 3);
        let parts = vec![(log(1, "Red", 0, 1), vec![1, 2]), (log(2, "Blue", 1, 0), vec![3, 4])];
        assert_eq!(score_from_parts(&combined, parts, 4), Some((2, 0)), "Red 2, Blue (us) 0");
    }

    #[test]
    fn a_whole_map_log_beside_its_games_counts_once() {
        let combined = log(9, "Red", 3, 0);
        let parts = vec![(log(1, "Red", 1, 0), vec![1, 2]), (log(2, "Red", 1, 0), vec![3, 4]), (log(3, "Red", 2, 0), vec![1, 2, 3, 4])];
        assert_eq!(score_from_parts(&combined, parts, 4), Some((2, 0)), "the whole map, not it and its games");
    }

    #[test]
    fn a_combined_whole_map_log_gives_way_to_its_games() {
        // S36 High final, pl_upward: three games, colours swapped each game,
        // and a "Combined Upward" log over all six rounds whose own score
        // counts by colour (2-4). We were Red in the match log. Game 1: we
        // were Red and won 1-0; game 2: we were Blue and won (Blue 0-1);
        // game 3: we were Red and lost 0-1.
        let combined = log(9, "Red", 0, 0);
        let parts = vec![
            (log(4, "Red", 2, 4), vec![1, 2, 3, 4, 5, 6]),
            (log(1, "Red", 1, 0), vec![1, 2]),
            (log(2, "Blue", 0, 1), vec![3, 4]),
            (log(3, "Red", 0, 1), vec![5, 6]),
        ];
        assert_eq!(score_from_parts(&combined, parts, 6), Some((2, 1)), "two games won, one lost: not the combined log's 2-4");
    }

    #[test]
    fn a_part_placed_on_no_round_leaves_the_log_s_own_score() {
        let combined = log(9, "Red", 3, 10);
        let parts = vec![(log(1, "Red", 1, 0), vec![1, 2]), (log(2, "Red", 2, 0), vec![])];
        assert_eq!(score_from_parts(&combined, parts, 2), None, "a part on no round could be a duplicate");
    }

    #[test]
    fn parts_that_half_overlap_leave_the_log_s_own_score() {
        let combined = log(9, "Red", 3, 0);
        let parts = vec![(log(1, "Red", 1, 0), vec![1, 2, 3]), (log(2, "Red", 1, 0), vec![3, 4])];
        assert_eq!(score_from_parts(&combined, parts, 4), None);
    }

    #[test]
    fn a_part_missing_from_the_rounds_leaves_the_log_s_own_score() {
        let combined = log(9, "Red", 3, 0);
        assert_eq!(score_from_parts(&combined, vec![(log(1, "Red", 1, 0), vec![1, 2])], 4), None);
    }
}

