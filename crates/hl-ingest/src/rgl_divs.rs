//! RGL divisions on the scoreboard (PLAN §30, phase 3): a player ETF2L has
//! no division for gets their RGL one, from RGL's roster lists. Worked out
//! at most once a [`KEEP_S`] in the background and stored; reading a match
//! never asks RGL (Flashy: "make sure to properly use the api to not
//! overburden them"). Finished seasons' rosters are kept on disk for good
//! by `rgl::division_stints`, so a day's pass reads only the running season.

use crate::catalogue::PlayerDivision;
use crate::rgl::{self, RglStint};
use crate::sources::Sources;
use anyhow::Result;
use hl_db::Db;
use serde::{Deserialize, Serialize};

const SETTING: &str = "rgl_division_stints";
pub const KEEP_S: i64 = 24 * 3600;
/// Seasons read: about two years of NA Highlander.
const SEASONS: usize = 6;
const WEEK: i64 = 7 * 86_400;
const YEAR: i64 = 365 * 86_400;

#[derive(Debug, Default, Serialize, Deserialize)]
struct Stored {
    fetched_at: i64,
    stints: Vec<RglStint>,
}

fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

/// The stays as last read, and whether they are due again.
pub async fn stored(db: &Db) -> Result<(Vec<RglStint>, bool)> {
    let s: Stored = db.get_setting(SETTING).await?.and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default();
    // A list stored before stays carried their team is read again.
    let old = s.stints.first().is_some_and(|x| x.team_id == 0);
    Ok((s.stints, old || now() - s.fetched_at > KEEP_S))
}

/// Read the roster lists again and store them.
pub async fn refresh(db: &Db, sources: &Sources) -> Result<usize> {
    let stints = rgl::division_stints(db, sources, SEASONS).await?;
    let n = stints.len();
    db.set_setting(SETTING, &serde_json::to_string(&Stored { fetched_at: now(), stints })?).await?;
    tracing::info!(stints = n, "RGL divisions read for the scoreboard");
    Ok(n)
}

/// A player's newest RGL stay in the seasons read: the latest season, and
/// in it the stay that started last (for the profile header's RGL chip).
pub async fn latest(db: &Db, account: u32) -> Result<Option<RglStint>> {
    let (stints, _) = stored(db).await?;
    Ok(stints.into_iter().filter(|s| s.account == account).max_by_key(|s| (s.season_id, s.from)))
}

/// A player's RGL division at a time: the stay it fell in (a week either
/// side), else their nearest within a year, marked not exact. On a tie, the
/// higher division.
pub fn division_at(stints: &[RglStint], account: u32, at: i64) -> Option<PlayerDivision> {
    stints
        .iter()
        .filter(|s| s.account == account)
        .filter_map(|s| {
            let to = s.to.unwrap_or_else(now);
            let gap = if at < s.from - WEEK { s.from - at } else if at > to + WEEK { at - to } else { 0 };
            (gap <= YEAR).then_some((gap, s))
        })
        .min_by_key(|(gap, s)| (*gap, s.tier))
        .map(|(gap, s)| PlayerDivision { tier: s.tier, division: s.division.clone(), season: s.season_id, season_name: s.season_name.clone(), exact: gap == 0, league: Some("rgl") })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stint(account: u32, division: &str, tier: i64, from: i64, to: Option<i64>) -> RglStint {
        RglStint { account, season_id: 198, season_name: "HL Season 25".into(), division: division.into(), tier, from, to, team_id: 1, team_name: "Team".into() }
    }

    #[test]
    fn the_stay_a_match_falls_in_is_exact() {
        let s = [stint(1, "Main", 2, 1_000_000, Some(2_000_000))];
        let p = division_at(&s, 1, 1_500_000).unwrap();
        assert_eq!((p.division.as_str(), p.tier, p.exact, p.league), ("Main", 2, true, Some("rgl")));
    }

    #[test]
    fn the_nearest_within_a_year_is_not_exact_and_further_is_none() {
        let s = [stint(1, "Advanced", 1, 10_000_000, Some(12_000_000))];
        assert!(!division_at(&s, 1, 12_000_000 + 30 * 86_400).unwrap().exact);
        assert!(division_at(&s, 1, 12_000_000 + 2 * YEAR).is_none());
        assert!(division_at(&s, 2, 11_000_000).is_none());
    }

    #[test]
    fn two_stays_at_once_take_the_higher_division() {
        let s = [stint(1, "Main", 2, 0, None), stint(1, "Advanced", 1, 0, None)];
        assert_eq!(division_at(&s, 1, 100).unwrap().division, "Advanced");
    }
}
