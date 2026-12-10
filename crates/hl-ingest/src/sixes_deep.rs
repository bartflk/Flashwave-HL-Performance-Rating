//! A player's 6v6 numbers in depth (the 6v6 parity pass: Highlander's In
//! depth tab, for 6v6): their rating in one role each season against their
//! division's, and on each map against the league's.
//!
//! Everything comes from the 6v6 ratings already stored -- the owner's
//! matches and the whole 6v6 league sample, every ETF2L 6v6 official -- each
//! tied to its ETF2L match, and so its season and division, through the
//! sample's or the owner's own link to it.

use anyhow::Result;
use hl_db::{Db, SixesDeepRow};
use serde::Serialize;
use std::collections::BTreeMap;

/// A season's games in the role, and the division's.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DeepSeason {
    pub season: i64,
    pub season_name: String,
    pub division: String,
    pub games: usize,
    pub rating: f64,
    /// Every game in the role in that season and division, the player's own left out.
    pub division_rating: Option<f64>,
    pub division_games: usize,
    /// Their place among the division's players in the role that season, by
    /// average rating, of those with [`MIN_RANKED`] maps or more (Highlander's
    /// ranks per season); `None` with fewer.
    pub rank: Option<usize>,
    pub ranked: usize,
}

/// Maps in the role a season takes to be ranked in it.
pub const MIN_RANKED: usize = 3;

/// A map's games in the role, and the league's.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DeepMap {
    pub map: String,
    pub games: usize,
    pub rating: f64,
    pub league_rating: Option<f64>,
    pub league_games: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct SixesDeep {
    pub role: String,
    /// Newest season first.
    pub seasons: Vec<DeepSeason>,
    /// Most played first.
    pub maps: Vec<DeepMap>,
}

/// A game counts once the player was in the role this long.
const MIN_MINUTES: f64 = 10.0;

pub async fn player(db: &Db, account: u32, role: &str) -> Result<SixesDeep> {
    let rows = db.sixes_deep_rows(&crate::sixes_rating::model_version(), role).await?;
    Ok(build(&rows, account, role))
}

fn mean(v: &[f64]) -> Option<f64> {
    (!v.is_empty()).then(|| v.iter().sum::<f64>() / v.len() as f64)
}

fn round2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

pub(crate) fn build(rows: &[SixesDeepRow], account: u32, role: &str) -> SixesDeep {
    let rows: Vec<&SixesDeepRow> = rows.iter().filter(|r| r.minutes >= MIN_MINUTES).collect();
    let mine: Vec<&&SixesDeepRow> = rows.iter().filter(|r| r.account_id == account).collect();

    // By season: the player's officials, each in its own division.
    let mut seasons: BTreeMap<(i64, String), (String, Vec<f64>)> = BTreeMap::new();
    for r in mine.iter() {
        // A season with no division read is still a season: its own line.
        if let Some(s) = r.season {
            let d = r.division.clone().unwrap_or_default();
            seasons.entry((s, d)).or_insert_with(|| (r.season_name.clone().unwrap_or_default(), Vec::new())).1.push(r.rating);
        }
    }
    let mut out_seasons: Vec<DeepSeason> = seasons
        .into_iter()
        .map(|((season, division), (season_name, ratings))| {
            let in_division: Vec<&&SixesDeepRow> = rows.iter().filter(|r| r.season == Some(season) && r.division.as_deref().unwrap_or("") == division).collect();
            let theirs: Vec<f64> = in_division.iter().filter(|r| r.account_id != account).map(|r| r.rating).collect();
            // Everyone's average in the division, the player's own included.
            let mut per: BTreeMap<u32, Vec<f64>> = BTreeMap::new();
            for r in &in_division {
                per.entry(r.account_id).or_default().push(r.rating);
            }
            let mut table: Vec<(u32, f64)> = per.into_iter().filter(|(_, v)| v.len() >= MIN_RANKED).map(|(a, v)| (a, mean(&v).unwrap_or(0.0))).collect();
            table.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
            let rank = table.iter().position(|(a, _)| *a == account).map(|i| i + 1);
            DeepSeason {
                season,
                season_name,
                division,
                games: ratings.len(),
                rating: round2(mean(&ratings).unwrap_or(0.0)),
                division_rating: mean(&theirs).map(round2),
                division_games: theirs.len(),
                rank,
                ranked: table.len(),
            }
        })
        .collect();
    out_seasons.sort_by(|a, b| b.season.cmp(&a.season).then(a.division.cmp(&b.division)));

    // By map: every game of theirs, against the league's officials on it.
    // A combined log ("cp_snakewater_final1 + cp_metalworks") is rated as a
    // whole: no one map to put it on.
    let one_map = |m: &&str| !m.is_empty() && !m.contains(['+', ',', ' ']);
    let mut maps: BTreeMap<String, Vec<f64>> = BTreeMap::new();
    for r in mine.iter() {
        if let Some(m) = r.map.as_deref().filter(one_map) {
            maps.entry(hl_core::maps::map_base(m)).or_default().push(r.rating);
        }
    }
    let mut league: BTreeMap<String, Vec<f64>> = BTreeMap::new();
    for r in rows.iter().filter(|r| r.account_id != account && r.season.is_some()) {
        if let Some(m) = r.map.as_deref().filter(one_map) {
            league.entry(hl_core::maps::map_base(m)).or_default().push(r.rating);
        }
    }
    let mut out_maps: Vec<DeepMap> = maps
        .into_iter()
        .map(|(map, ratings)| {
            let theirs = league.get(&map).map(Vec::as_slice).unwrap_or(&[]);
            DeepMap { games: ratings.len(), rating: round2(mean(&ratings).unwrap_or(0.0)), league_rating: mean(theirs).map(round2), league_games: theirs.len(), map }
        })
        .collect();
    out_maps.sort_by(|a, b| b.games.cmp(&a.games).then(a.map.cmp(&b.map)));
    SixesDeep { role: role.to_string(), seasons: out_seasons, maps: out_maps }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(account_id: u32, rating: f64, season: Option<i64>, division: Option<&str>, map: &str) -> SixesDeepRow {
        SixesDeepRow {
            log_id: 1,
            account_id,
            rating,
            minutes: 30.0,
            map: Some(map.into()),
            season,
            season_name: season.map(|s| format!("Season {s}")),
            division: division.map(Into::into),
        }
    }

    #[test]
    fn seasons_against_the_division_and_maps_against_the_league() {
        let rows = vec![
            row(7, 1.2, Some(50), Some("Mid"), "cp_process_f12"),
            row(7, 1.0, Some(50), Some("Mid"), "cp_process_final"),
            row(7, 0.9, None, None, "koth_product_final"), // a scrim
            row(8, 0.8, Some(50), Some("Mid"), "cp_process_f12"),
            row(9, 1.4, Some(50), Some("Prem"), "cp_process_f12"),
            row(9, 1.1, Some(49), Some("Mid"), "koth_product_final"),
        ];
        let d = build(&rows, 7, "pocket");
        assert_eq!(d.seasons.len(), 1, "a scrim has no season");
        let s = &d.seasons[0];
        assert_eq!((s.games, s.rating), (2, 1.1));
        assert_eq!((s.division_games, s.division_rating), (1, Some(0.8)), "Mid only, the player left out");
        assert_eq!((s.rank, s.ranked), (None, 0), "two maps is too few to rank");
        let process = d.maps.iter().find(|m| m.map == "process").unwrap();
        assert_eq!((process.games, process.rating), (2, 1.1), "both versions of the map are one map");
        assert_eq!((process.league_games, process.league_rating), (2, Some(1.1)), "the league's officials on it, every division");
        let product = d.maps.iter().find(|m| m.map == "product").unwrap();
        assert_eq!((product.games, product.league_games), (1, 1), "the scrim counts for the player's maps");
    }

    #[test]
    fn a_season_ranks_the_division_s_players_with_three_maps() {
        let mut rows = Vec::new();
        for (a, r) in [(7, 1.1), (8, 1.3), (9, 0.9), (10, 2.0)] {
            let n = if a == 10 { 2 } else { 3 };
            for _ in 0..n {
                rows.push(row(a, r, Some(50), Some("Mid"), "cp_process_f12"));
            }
        }
        let s = &build(&rows, 7, "pocket").seasons[0];
        assert_eq!((s.rank, s.ranked), (Some(2), 3), "behind 8, ahead of 9; 10 has two maps");
    }

    #[test]
    fn a_combined_log_is_on_no_one_map() {
        let rows = vec![row(7, 1.2, None, None, "cp_snakewater_final1 + cp_metalworks"), row(7, 1.0, None, None, "koth_bagel_rc5 cp_metalworks_f7"), row(7, 0.9, None, None, "cp_process_f12")];
        let d = build(&rows, 7, "pocket");
        assert_eq!(d.maps.iter().map(|m| m.map.as_str()).collect::<Vec<_>>(), ["process"]);
    }

    #[test]
    fn a_short_stint_is_not_a_game() {
        let mut r = row(7, 2.0, Some(50), Some("Mid"), "cp_process_f12");
        r.minutes = 4.0;
        assert_eq!(build(&[r], 7, "pocket"), SixesDeep { role: "pocket".into(), ..Default::default() });
    }
}
