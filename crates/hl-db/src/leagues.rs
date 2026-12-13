//! Every Highlander team's officials, from ETF2L (Q29): competitions, teams,
//! results, per-map scores and who played. Source data only; the views are
//! built in `hl_ingest::leagues`.

use crate::Db;
use anyhow::Result;
use serde::Serialize;
use sqlx::Row;
use std::collections::HashMap;

pub struct CompetitionRow<'a> {
    pub competition_id: i64,
    pub season: i64,
    pub season_name: &'a str,
    pub division: &'a str,
    pub stage: &'a str,
    pub name: &'a str,
    pub archived: bool,
    pub pool: Option<&'a str>,
    /// Highlander or 6v6 (the 6v6 plan, P2).
    pub format: hl_core::GameFormat,
}

pub struct SeasonMatchRow<'a> {
    pub match_id: i64,
    pub competition_id: i64,
    pub division: Option<&'a str>,
    pub tier: Option<i64>,
    pub week: Option<i64>,
    pub round: Option<&'a str>,
    pub time: Option<i64>,
    pub clan1_id: i64,
    pub clan2_id: i64,
    pub r1: Option<i64>,
    pub r2: Option<i64>,
    pub default_win: bool,
    pub maps: &'a str,
}

/// A stored competition, as the views use it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Competition {
    pub competition_id: i64,
    pub season: i64,
    pub season_name: String,
    pub division: String,
    pub stage: String,
    pub archived: bool,
    pub pool: Vec<String>,
    pub fetched_at: i64,
}

/// One official with its competition and both teams' names.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeasonMatch {
    pub match_id: i64,
    pub competition_id: i64,
    pub season: i64,
    pub division: String,
    pub tier: Option<i64>,
    pub stage: String,
    pub week: Option<i64>,
    pub round: Option<String>,
    pub time: Option<i64>,
    pub clan1_id: i64,
    pub clan1_name: String,
    pub clan2_id: i64,
    pub clan2_name: String,
    pub r1: Option<i64>,
    pub r2: Option<i64>,
    pub default_win: bool,
    pub maps: Vec<String>,
}

/// One map of a match: rounds each side took.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeasonMap {
    pub match_id: i64,
    pub map: String,
    pub clan1: i64,
    pub clan2: i64,
}

impl Db {
    pub async fn upsert_competition(&self, c: &CompetitionRow<'_>) -> Result<()> {
        sqlx::query(
            "INSERT INTO etf2l_competition (competition_id, season, season_name, division, stage, name, archived, pool, fetched_at, format)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, unixepoch(), ?9)
             ON CONFLICT(competition_id) DO UPDATE SET
                season = excluded.season, season_name = excluded.season_name, division = excluded.division,
                stage = excluded.stage, name = excluded.name, archived = excluded.archived, format = excluded.format,
                pool = COALESCE(excluded.pool, etf2l_competition.pool), fetched_at = excluded.fetched_at",
        )
        .bind(c.competition_id)
        .bind(c.season)
        .bind(c.season_name)
        .bind(c.division)
        .bind(c.stage)
        .bind(c.name)
        .bind(c.archived)
        .bind(c.pool)
        .bind(c.format.as_str())
        .execute(self.pool())
        .await?;
        Ok(())
    }

    /// A log's rounds: `(round, start, winner, colours swapped)`, in order.
    pub async fn all_rounds_of(&self, log_id: i64) -> Result<Vec<(i64, i64, Option<String>, bool)>> {
        Ok(sqlx::query_as(
            "SELECT round_num, start_time, winner, colours_swapped FROM match_round
              WHERE log_id = ?1 AND start_time IS NOT NULL ORDER BY start_time",
        )
        .bind(log_id)
        .fetch_all(self.pool())
        .await?)
    }

    /// Each round's resolved map.
    pub async fn round_maps_of(&self, log_id: i64) -> Result<Vec<(i64, String)>> {
        Ok(sqlx::query_as("SELECT round_num, map FROM round_map WHERE log_id = ?1 AND map IS NOT NULL").bind(log_id).fetch_all(self.pool()).await?)
    }

    /// A log's maps in order: `(map, first round, last round, red wins, blue wins)`.
    pub async fn segments_of(&self, log_id: i64) -> Result<Vec<(Option<String>, i64, i64, i64, i64)>> {
        Ok(sqlx::query_as("SELECT map, first_round, last_round, red_wins, blue_wins FROM log_segment WHERE log_id = ?1 ORDER BY seq")
            .bind(log_id)
            .fetch_all(self.pool())
            .await?)
    }

    /// A part's map, title and demos.tf demo.
    pub async fn part_info(&self, log_id: i64) -> Result<Option<(Option<String>, Option<String>, Option<i64>)>> {
        Ok(sqlx::query_as("SELECT map, title, demos_tf_id FROM log_index WHERE log_id = ?1").bind(log_id).fetch_optional(self.pool()).await?)
    }

    /// The season official a log was found to be, and the team on its Red,
    /// as the match page last worked it out (kept by `league_sides`).
    pub async fn league_match_of_log(&self, log_id: i64) -> Result<Option<(i64, i64)>> {
        let json: Option<String> = sqlx::query_scalar("SELECT json FROM etf2l_raw WHERE kind = 'league_sides' AND id = ?1").bind(log_id).fetch_optional(self.pool()).await?;
        Ok(json.and_then(|j| {
            let v: serde_json::Value = serde_json::from_str(&j).ok()?;
            Some((v.get("matchId")?.as_i64()?, v.pointer("/red/id")?.as_i64()?))
        }))
    }

    /// A season official's two teams.
    pub async fn season_match_clans(&self, match_id: i64) -> Result<Option<(i64, i64)>> {
        Ok(sqlx::query_as("SELECT clan1_id, clan2_id FROM etf2l_season_match WHERE match_id = ?1").bind(match_id).fetch_optional(self.pool()).await?)
    }

    /// A season official's maps with each team's points: `(map, clan1, clan2)`.
    pub async fn season_map_points(&self, match_id: i64) -> Result<Vec<(String, i64, i64)>> {
        Ok(sqlx::query_as("SELECT map, clan1, clan2 FROM etf2l_season_map WHERE match_id = ?1 ORDER BY match_order").bind(match_id).fetch_all(self.pool()).await?)
    }

    /// A stored log's time and each player's colour, for finding the
    /// official it was: `None` for a log not stored.
    pub async fn log_time_and_colours(&self, log_id: i64) -> Result<Option<(i64, Vec<(i64, String)>)>> {
        let Some(at): Option<i64> = sqlx::query_scalar("SELECT played_at FROM match WHERE log_id = ?1").bind(log_id).fetch_optional(self.pool()).await?.flatten() else {
            return Ok(None);
        };
        let colours: Vec<(i64, String)> = sqlx::query_as("SELECT account_id, team FROM match_player WHERE log_id = ?1").bind(log_id).fetch_all(self.pool()).await?;
        Ok(Some((at, colours)))
    }

    /// Season officials scheduled in the `window` seconds up to `at`, not
    /// forfeited: `(match, clan1, clan2, page read)`.
    pub async fn season_matches_before(&self, at: i64, window: i64, format: hl_core::GameFormat) -> Result<Vec<(i64, i64, i64, bool)>> {
        Ok(sqlx::query_as(
            "SELECT m.match_id, m.clan1_id, m.clan2_id, m.detail_fetched FROM etf2l_season_match m
               JOIN etf2l_competition c ON c.competition_id = m.competition_id
              WHERE m.time IS NOT NULL AND m.time <= ?1 AND m.time >= ?1 - ?2 AND m.default_win = 0 AND c.format = ?3",
        )
        .bind(at)
        .bind(window)
        .bind(format.as_str())
        .fetch_all(self.pool())
        .await?)
    }

    /// One season official's lineup: account -> team, where ETF2L names one.
    pub async fn season_match_roster(&self, match_id: i64) -> Result<std::collections::HashMap<i64, i64>> {
        let rows: Vec<(i64, Option<i64>)> = sqlx::query_as("SELECT account_id, team_id FROM etf2l_season_player WHERE match_id = ?1").bind(match_id).fetch_all(self.pool()).await?;
        Ok(rows.into_iter().filter_map(|(a, t)| Some((a, t?))).collect())
    }

    /// One season official's result and where it stood: `(r1, r2, clan1,
    /// division, round, season name)`.
    pub async fn season_match_summary(&self, match_id: i64) -> Result<Option<(Option<i64>, Option<i64>, i64, Option<String>, Option<String>, Option<String>)>> {
        Ok(sqlx::query_as(
            "SELECT m.r1, m.r2, m.clan1_id, m.division, m.round, c.season_name FROM etf2l_season_match m
              LEFT JOIN etf2l_competition c ON c.competition_id = m.competition_id WHERE m.match_id = ?1",
        )
        .bind(match_id)
        .fetch_optional(self.pool())
        .await?)
    }

    /// A team's name, country and picture.
    pub async fn team_brief(&self, team_id: i64) -> Result<Option<(String, Option<String>, Option<String>)>> {
        Ok(sqlx::query_as("SELECT name, country, avatar FROM etf2l_team WHERE team_id = ?1").bind(team_id).fetch_optional(self.pool()).await?)
    }

    /// One format's competitions: a season number is only a season within
    /// its format (Highlander's 36, 6v6's 53; the 6v6 plan, P2).
    pub async fn competitions(&self, format: hl_core::GameFormat) -> Result<Vec<Competition>> {
        let rows = sqlx::query(
            "SELECT competition_id, season, season_name, division, stage, archived, pool, fetched_at
             FROM etf2l_competition WHERE format = ?1
             ORDER BY CASE WHEN season >= 100 THEN (season - 100) * 2 + 1 ELSE season * 2 END DESC, competition_id",
        )
        .bind(format.as_str())
        .fetch_all(self.pool())
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| Competition {
                competition_id: r.get("competition_id"),
                season: r.get("season"),
                season_name: r.get("season_name"),
                division: r.get("division"),
                stage: r.get("stage"),
                archived: r.get::<i64, _>("archived") != 0,
                pool: r.get::<Option<String>, _>("pool").and_then(|p| serde_json::from_str(&p).ok()).unwrap_or_default(),
                fetched_at: r.get("fetched_at"),
            })
            .collect())
    }

    /// Every stored competition with ETF2L's name for it, for reading the
    /// names again: `(id, format, season, season name, division, stage,
    /// name)`.
    pub async fn competition_readings(&self) -> Result<Vec<(i64, String, i64, String, String, String, String)>> {
        Ok(sqlx::query_as("SELECT competition_id, format, season, season_name, division, stage, name FROM etf2l_competition ORDER BY competition_id")
            .fetch_all(self.pool())
            .await?)
    }

    /// Players ETF2L files under a team that did not play the match (Seasons
    /// 20 and 21's pages give each player their team when the API was
    /// asked, years later): the side their other matches against or for
    /// these two teams show, or none -- not shown with a team that was not
    /// there. Returns the rows changed.
    pub async fn fix_offside_players(&self) -> Result<u64> {
        Ok(sqlx::query(
            "UPDATE etf2l_season_player AS p SET team_id = (
               SELECT CASE WHEN COUNT(DISTINCT o.team_id) = 1 THEN MAX(o.team_id) END
               FROM etf2l_season_player o
               JOIN etf2l_season_match om ON om.match_id = o.match_id
               JOIN etf2l_season_match m ON m.match_id = p.match_id
               WHERE o.account_id = p.account_id AND o.match_id != p.match_id
                 AND o.team_id IN (m.clan1_id, m.clan2_id) AND o.team_id IN (om.clan1_id, om.clan2_id))
             WHERE p.team_id IS NOT NULL
               AND EXISTS (SELECT 1 FROM etf2l_season_match m WHERE m.match_id = p.match_id AND p.team_id NOT IN (m.clan1_id, m.clan2_id))",
        )
        .execute(self.pool())
        .await?
        .rows_affected())
    }

    /// Matches stored with a time of 0 by an older version: no time.
    pub async fn clear_zero_match_times(&self) -> Result<u64> {
        Ok(sqlx::query("UPDATE etf2l_season_match SET time = NULL WHERE time <= 0").execute(self.pool()).await?.rows_affected())
    }

    /// A competition's season, season name, division and stage, as read again.
    pub async fn set_competition_reading(&self, competition_id: i64, season: i64, season_name: &str, division: &str, stage: &str) -> Result<()> {
        sqlx::query("UPDATE etf2l_competition SET season = ?2, season_name = ?3, division = ?4, stage = ?5 WHERE competition_id = ?1")
            .bind(competition_id)
            .bind(season)
            .bind(season_name)
            .bind(division)
            .bind(stage)
            .execute(self.pool())
            .await?;
        Ok(())
    }

    pub async fn upsert_etf2l_team(&self, team_id: i64, name: &str, country: Option<&str>, avatar: Option<&str>) -> Result<()> {
        sqlx::query(
            "INSERT INTO etf2l_team (team_id, name, country, avatar) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(team_id) DO UPDATE SET name = excluded.name,
                country = COALESCE(excluded.country, etf2l_team.country), avatar = COALESCE(excluded.avatar, etf2l_team.avatar)",
        )
        .bind(team_id)
        .bind(name)
        .bind(country)
        .bind(avatar)
        .execute(self.pool())
        .await?;
        Ok(())
    }

    /// Store a result; a match already read in detail keeps that.
    pub async fn upsert_season_match(&self, m: &SeasonMatchRow<'_>) -> Result<()> {
        sqlx::query(
            "INSERT INTO etf2l_season_match (match_id, competition_id, week, round, time, clan1_id, clan2_id, r1, r2, default_win, maps, division, tier)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
             ON CONFLICT(match_id) DO UPDATE SET
                competition_id = excluded.competition_id, division = excluded.division, tier = excluded.tier,
                week = excluded.week, round = excluded.round, time = excluded.time,
                clan1_id = excluded.clan1_id, clan2_id = excluded.clan2_id, r1 = excluded.r1, r2 = excluded.r2,
                default_win = excluded.default_win, maps = excluded.maps",
        )
        .bind(m.match_id)
        .bind(m.competition_id)
        .bind(m.week)
        .bind(m.round)
        // ETF2L gives some old matches a time of 0 (S20 Mid, week 5): no
        // time, not 1 January 1970.
        .bind(m.time.filter(|t| *t > 0))
        .bind(m.clan1_id)
        .bind(m.clan2_id)
        .bind(m.r1)
        .bind(m.r2)
        .bind(m.default_win)
        .bind(m.maps)
        .bind(m.division)
        .bind(m.tier)
        .execute(self.pool())
        .await?;
        Ok(())
    }

    /// Played matches whose own page has not been read yet, newest first,
    /// from `min_season` on: the league sample (0033) holds years of older
    /// seasons whose pages it reads itself, and a sync should not.
    pub async fn season_matches_without_detail(&self, limit: i64, min_season: i64, format: hl_core::GameFormat) -> Result<Vec<i64>> {
        Ok(sqlx::query_scalar(
            "SELECT m.match_id FROM etf2l_season_match m JOIN etf2l_competition c ON c.competition_id = m.competition_id
             WHERE m.detail_fetched = 0 AND m.default_win = 0 AND c.season >= ?2 AND c.format = ?3
             ORDER BY m.time DESC, m.match_id DESC LIMIT ?1",
        )
        .bind(limit)
        .bind(min_season)
        .bind(format.as_str())
        .fetch_all(self.pool())
        .await?)
    }

    /// One season's played matches whose page is not read yet: all of them,
    /// for an old season's import.
    pub async fn season_matches_without_detail_in(&self, season: i64, format: hl_core::GameFormat) -> Result<Vec<i64>> {
        Ok(sqlx::query_scalar(
            "SELECT m.match_id FROM etf2l_season_match m JOIN etf2l_competition c ON c.competition_id = m.competition_id
             WHERE m.default_win = 0 AND c.season = ?1 AND c.format = ?2 AND COALESCE(m.r1, 0) + COALESCE(m.r2, 0) > 0
               -- Read, but with nobody in it: seasons 19 to 21's pages, before
               -- their players' Steam IDs were looked up.
               AND (m.detail_fetched = 0 OR NOT EXISTS (SELECT 1 FROM etf2l_season_player p WHERE p.match_id = m.match_id))
             ORDER BY m.time",
        )
        .bind(season)
        .bind(format.as_str())
        .fetch_all(self.pool())
        .await?)
    }

    /// A season's first and last match times, its cups and qualifiers in it
    /// (they open it): where ETF2L's news of it is found.
    pub async fn season_span(&self, season: i64, format: hl_core::GameFormat) -> Result<Option<(i64, i64)>> {
        let row: (Option<i64>, Option<i64>) = sqlx::query_as(
            "SELECT MIN(m.time), MAX(m.time) FROM etf2l_season_match m
             JOIN etf2l_competition c ON c.competition_id = m.competition_id
             WHERE c.season = ?1 AND c.format = ?2 AND m.time > 0",
        )
        .bind(season)
        .bind(format.as_str())
        .fetch_one(self.pool())
        .await?;
        Ok(row.0.zip(row.1))
    }

    /// Who played a match, added beside what its page gave (its map scores
    /// kept): for a match whose page lists nobody, the players found in its
    /// logs.
    pub async fn add_season_players(&self, match_id: i64, players: &[(u32, i64, &str)]) -> Result<()> {
        let mut tx = self.pool().begin().await?;
        for (account, team, name) in players {
            sqlx::query("INSERT OR REPLACE INTO etf2l_season_player (match_id, account_id, team_id, name) VALUES (?1, ?2, ?3, ?4)")
                .bind(match_id)
                .bind(i64::from(*account))
                .bind(team)
                .bind(name)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    /// Who played each of a season's matches, by team: `(match, account, team)`.
    pub async fn season_lineups(&self, season: i64, format: hl_core::GameFormat) -> Result<Vec<(i64, i64, Option<i64>)>> {
        Ok(sqlx::query_as(
            "SELECT p.match_id, p.account_id, p.team_id FROM etf2l_season_player p
             JOIN etf2l_season_match m ON m.match_id = p.match_id
             JOIN etf2l_competition c ON c.competition_id = m.competition_id
             WHERE c.season = ?1 AND c.format = ?2",
        )
        .bind(season)
        .bind(format.as_str())
        .fetch_all(self.pool())
        .await?)
    }

    /// Who played for a team in the Highlander seasons `season - around ..=
    /// season + around`, by ETF2L's match pages: `(account, name)`.
    pub async fn team_players_around(&self, team_id: i64, season: i64, around: i64) -> Result<Vec<(i64, Option<String>)>> {
        Ok(sqlx::query_as(
            "SELECT p.account_id, MAX(p.name) FROM etf2l_season_player p
             JOIN etf2l_season_match m ON m.match_id = p.match_id
             JOIN etf2l_competition c ON c.competition_id = m.competition_id
             WHERE p.team_id = ?1 AND c.format = 'highlander' AND c.season BETWEEN ?2 - ?3 AND ?2 + ?3
             GROUP BY p.account_id",
        )
        .bind(team_id)
        .bind(season)
        .bind(around)
        .fetch_all(self.pool())
        .await?)
    }

    /// A match's per-map scores and players, replacing what was there.
    pub async fn put_season_match_detail(
        &self,
        match_id: i64,
        maps: &[(i64, &str, i64, i64, bool)],
        players: &[(u32, Option<i64>, &str)],
    ) -> Result<()> {
        let mut tx = self.pool().begin().await?;
        sqlx::query("DELETE FROM etf2l_season_map WHERE match_id = ?1").bind(match_id).execute(&mut *tx).await?;
        sqlx::query("DELETE FROM etf2l_season_player WHERE match_id = ?1").bind(match_id).execute(&mut *tx).await?;
        for (order, map, c1, c2, golden) in maps {
            sqlx::query("INSERT OR REPLACE INTO etf2l_season_map (match_id, match_order, map, clan1, clan2, golden_cap) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
                .bind(match_id)
                .bind(order)
                .bind(map)
                .bind(c1)
                .bind(c2)
                .bind(golden)
                .execute(&mut *tx)
                .await?;
        }
        for (account, team, name) in players {
            sqlx::query("INSERT OR REPLACE INTO etf2l_season_player (match_id, account_id, team_id, name) VALUES (?1, ?2, ?3, ?4)")
                .bind(match_id)
                .bind(i64::from(*account))
                .bind(team)
                .bind(name)
                .execute(&mut *tx)
                .await?;
        }
        sqlx::query("UPDATE etf2l_season_match SET detail_fetched = 1 WHERE match_id = ?1").bind(match_id).execute(&mut *tx).await?;
        tx.commit().await?;
        Ok(())
    }

    /// Every stored official, with names; `season` narrows to one.
    pub async fn season_matches(&self, season: Option<i64>, team: Option<i64>, format: hl_core::GameFormat) -> Result<Vec<SeasonMatch>> {
        let rows = sqlx::query(
            "SELECT m.match_id, m.competition_id, c.season, COALESCE(NULLIF(m.division, ''), c.division) AS division, m.tier, c.stage, m.week, m.round, m.time,
                    m.clan1_id, COALESCE(t1.name, '') AS clan1_name, m.clan2_id, COALESCE(t2.name, '') AS clan2_name,
                    m.r1, m.r2, m.default_win, m.maps
             FROM etf2l_season_match m
             JOIN etf2l_competition c ON c.competition_id = m.competition_id
             LEFT JOIN etf2l_team t1 ON t1.team_id = m.clan1_id
             LEFT JOIN etf2l_team t2 ON t2.team_id = m.clan2_id
             WHERE (?1 IS NULL OR c.season = ?1) AND (?2 IS NULL OR m.clan1_id = ?2 OR m.clan2_id = ?2) AND c.format = ?3
             ORDER BY m.time DESC, m.match_id DESC",
        )
        .bind(season)
        .bind(team)
        .bind(format.as_str())
        .fetch_all(self.pool())
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| SeasonMatch {
                match_id: r.get("match_id"),
                competition_id: r.get("competition_id"),
                season: r.get("season"),
                division: r.get("division"),
                tier: r.get("tier"),
                stage: r.get("stage"),
                week: r.get("week"),
                round: r.get("round"),
                time: r.get("time"),
                clan1_id: r.get("clan1_id"),
                clan1_name: r.get("clan1_name"),
                clan2_id: r.get("clan2_id"),
                clan2_name: r.get("clan2_name"),
                r1: r.get("r1"),
                r2: r.get("r2"),
                default_win: r.get::<i64, _>("default_win") != 0,
                maps: r.get::<Option<String>, _>("maps").and_then(|p| serde_json::from_str(&p).ok()).unwrap_or_default(),
            })
            .collect())
    }

    /// Per-map scores for matches read in detail; `team` narrows to one.
    pub async fn season_maps(&self, team: Option<i64>) -> Result<Vec<SeasonMap>> {
        let rows = sqlx::query(
            "SELECT p.match_id, p.map, p.clan1, p.clan2 FROM etf2l_season_map p
             JOIN etf2l_season_match m ON m.match_id = p.match_id
             WHERE ?1 IS NULL OR m.clan1_id = ?1 OR m.clan2_id = ?1
             ORDER BY p.match_id, p.match_order",
        )
        .bind(team)
        .fetch_all(self.pool())
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| SeasonMap { match_id: r.get("match_id"), map: r.get("map"), clan1: r.get("clan1"), clan2: r.get("clan2") })
            .collect())
    }

    /// Who played for `team`: `(account, name, matches, last played)`, most first.
    pub async fn season_players(&self, team: i64) -> Result<Vec<(u32, String, i64, i64)>> {
        let rows = sqlx::query(
            "SELECT p.account_id, MAX(p.name) AS name, COUNT(*) AS n, MAX(m.time) AS last
             FROM etf2l_season_player p JOIN etf2l_season_match m ON m.match_id = p.match_id
             WHERE p.team_id = ?1 GROUP BY p.account_id ORDER BY n DESC, last DESC",
        )
        .bind(team)
        .fetch_all(self.pool())
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| (r.get::<i64, _>("account_id") as u32, r.get::<Option<String>, _>("name").unwrap_or_default(), r.get("n"), r.get::<Option<i64>, _>("last").unwrap_or(0)))
            .collect())
    }

    /// Each player's officials for `team` per season: `(account, season, n)`.
    pub async fn season_players_by_season(&self, team: i64) -> Result<Vec<(u32, i64, i64)>> {
        let rows = sqlx::query(
            "SELECT p.account_id, c.season, COUNT(*) AS n
             FROM etf2l_season_player p
             JOIN etf2l_season_match m ON m.match_id = p.match_id
             JOIN etf2l_competition c ON c.competition_id = m.competition_id
             WHERE p.team_id = ?1 GROUP BY p.account_id, c.season",
        )
        .bind(team)
        .fetch_all(self.pool())
        .await?;
        Ok(rows.into_iter().map(|r| (r.get::<i64, _>("account_id") as u32, r.get("season"), r.get("n"))).collect())
    }

    /// What each player played for this team per season: `(account, season,
    /// class, seconds)`, most time first per account and season.
    pub async fn team_classes_by_season(&self, team: i64) -> Result<Vec<(u32, i64, String, i64)>> {
        let rows = sqlx::query(
            "SELECT sp.account_id, c.season, p.class, SUM(p.seconds) AS s
             FROM etf2l_season_player sp
             JOIN etf2l_season_match m ON m.match_id = sp.match_id
             JOIN etf2l_competition c ON c.competition_id = m.competition_id
             JOIN league_log l ON l.etf2l_match_id = sp.match_id
             JOIN league_log_player p ON p.log_id = l.log_id AND p.account_id = sp.account_id
             WHERE sp.team_id = ?1 AND p.class IS NOT NULL
             GROUP BY sp.account_id, c.season, p.class
             ORDER BY sp.account_id, c.season, s DESC",
        )
        .bind(team)
        .fetch_all(self.pool())
        .await?;
        Ok(rows.into_iter().map(|r| (r.get::<i64, _>("account_id") as u32, r.get("season"), r.get("class"), r.get("s"))).collect())
    }

    /// What each player played for this team in its officials: `(account,
    /// class, seconds)`, from the logs of its ETF2L matches, most time first
    /// per account (Flashy: the class must be the one played for the team,
    /// not the one played most in the owner's pugs).
    pub async fn team_classes(&self, team: i64) -> Result<Vec<(u32, String, i64)>> {
        let rows = sqlx::query(
            "SELECT sp.account_id, p.class, SUM(p.seconds) AS s
             FROM etf2l_season_player sp
             JOIN league_log l ON l.etf2l_match_id = sp.match_id
             JOIN league_log_player p ON p.log_id = l.log_id AND p.account_id = sp.account_id
             WHERE sp.team_id = ?1 AND p.class IS NOT NULL
             GROUP BY sp.account_id, p.class
             ORDER BY sp.account_id, s DESC",
        )
        .bind(team)
        .fetch_all(self.pool())
        .await?;
        Ok(rows.into_iter().map(|r| (r.get::<i64, _>("account_id") as u32, r.get("class"), r.get("s"))).collect())
    }

    /// Ratings the pool holds for these accounts: `(account, class, games,
    /// average score)`, most played first per account.
    pub async fn pool_ratings(&self, accounts: &[u32], model_version: &str) -> Result<Vec<(u32, String, i64, f64)>> {
        if accounts.is_empty() {
            return Ok(Vec::new());
        }
        let marks = vec!["?"; accounts.len()].join(",");
        let sql = format!(
            "SELECT account_id, class, COUNT(*) AS n, AVG(score) AS avg FROM rating
             WHERE model_version = ? AND account_id IN ({marks}) GROUP BY account_id, class ORDER BY account_id, n DESC"
        );
        let mut q = sqlx::query(&sql).bind(model_version);
        for a in accounts {
            q = q.bind(i64::from(*a));
        }
        Ok(q.fetch_all(self.pool())
            .await?
            .into_iter()
            .map(|r| (r.get::<i64, _>("account_id") as u32, r.get("class"), r.get("n"), r.get("avg")))
            .collect())
    }

    /// Every player's ETF2L name, from the official rosters already stored:
    /// the owner's matches and the season matches read for the league
    /// pages. No request of its own. The name from the latest match wins,
    /// since players rename.
    pub async fn etf2l_names(&self) -> Result<std::collections::HashMap<u32, String>> {
        let rows: Vec<(i64, String)> = sqlx::query_as(
            "SELECT account_id, name FROM (
                 SELECT r.account_id, r.name, COALESCE(m.time, 0) AS t, r.match_id
                 FROM etf2l_roster r LEFT JOIN etf2l_match m ON m.match_id = r.match_id
                 UNION ALL
                 SELECT p.account_id, p.name, COALESCE(s.time, 0), p.match_id
                 FROM etf2l_season_player p LEFT JOIN etf2l_season_match s ON s.match_id = p.match_id
             )
             WHERE name IS NOT NULL AND TRIM(name) <> ''
             ORDER BY account_id, t, match_id",
        )
        .fetch_all(self.pool())
        .await?;
        // Ordered oldest first, so each later row overwrites.
        Ok(rows.into_iter().map(|(a, n)| (a as u32, n.trim().to_string())).collect())
    }

    /// A stored team's name, country and avatar.
    pub async fn etf2l_team(&self, team: i64) -> Result<Option<(String, Option<String>, Option<String>)>> {
        Ok(sqlx::query_as("SELECT name, country, avatar FROM etf2l_team WHERE team_id = ?1").bind(team).fetch_optional(self.pool()).await?)
    }
}

/// One official between two teams, from the first team's side (Q48).
#[derive(Debug, Clone)]
pub struct H2hRow {
    pub match_id: i64,
    pub time: Option<i64>,
    pub season: i64,
    pub division: Option<String>,
    pub round: Option<String>,
    pub score_a: Option<i64>,
    pub score_b: Option<i64>,
    pub default_win: bool,
}

impl Db {
    /// Every official between teams `a` and `b`, newest first, scores from
    /// `a`'s side.
    pub async fn head_to_head(&self, a: i64, b: i64) -> Result<Vec<H2hRow>> {
        let rows = sqlx::query(
            "SELECT m.match_id, m.time, c.season, m.division, m.round, m.clan1_id, m.r1, m.r2, m.default_win
               FROM etf2l_season_match m JOIN etf2l_competition c ON c.competition_id = m.competition_id
              WHERE (m.clan1_id = ?1 AND m.clan2_id = ?2) OR (m.clan1_id = ?2 AND m.clan2_id = ?1)
              ORDER BY m.time DESC, m.match_id DESC",
        )
        .bind(a)
        .bind(b)
        .fetch_all(self.pool())
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                let first = r.get::<i64, _>("clan1_id") == a;
                let (r1, r2): (Option<i64>, Option<i64>) = (r.get("r1"), r.get("r2"));
                H2hRow {
                    match_id: r.get("match_id"),
                    time: r.get("time"),
                    season: r.get("season"),
                    division: r.get("division"),
                    round: r.get("round"),
                    score_a: if first { r1 } else { r2 },
                    score_b: if first { r2 } else { r1 },
                    default_win: r.get::<Option<i64>, _>("default_win").unwrap_or(0) != 0,
                }
            })
            .collect())
    }
}

/// One played official, any team's, for the ETF2L tab's results (Q74).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultRow {
    pub match_id: i64,
    pub time: i64,
    pub season: i64,
    pub division: Option<String>,
    pub tier: Option<i64>,
    pub round: Option<String>,
    pub week: Option<i64>,
    /// "regular", "Playoffs", "3rd Place", "Qualifiers", "Cup".
    pub stage: String,
    /// ETF2L's name for the competition: a league season's, or a cup's
    /// ("Crit or Treat! Highlander One-Night-Cup").
    pub competition: String,
    pub clan1: TeamRef,
    pub clan2: TeamRef,
    pub r1: Option<i64>,
    pub r2: Option<i64>,
    pub default_win: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamRef {
    pub id: i64,
    pub name: String,
    pub avatar: Option<String>,
}

/// A team found by name (Q74's search), with how much of the league it has
/// played.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamHit {
    pub team_id: i64,
    pub name: String,
    pub country: Option<String>,
    pub avatar: Option<String>,
    pub officials: i64,
    /// The last season it played, and when.
    pub last_season: Option<i64>,
    pub last_played: Option<i64>,
}

/// One official's map, from its own page: rounds each side took.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchMap {
    pub map: String,
    pub clan1: i64,
    pub clan2: i64,
    pub golden_cap: bool,
}

/// Who played an official, and for which side.
#[derive(Debug, Clone)]
pub struct MatchPlayerRow {
    pub account_id: u32,
    pub team_id: Option<i64>,
    pub name: Option<String>,
}

/// The team someone first played an official for after a given time: for a
/// merc, whether they joined a team later on.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaterTeam {
    pub team_id: i64,
    pub name: String,
    pub match_id: i64,
    pub time: i64,
    pub season: i64,
}

/// A log of an official: the owner's (openable in the app) or the league
/// sample's.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchLog {
    pub log_id: i64,
    pub map: Option<String>,
    /// In the owner's matches, so the app can open it.
    pub stored: bool,
}

// A playoff kept as its own competition ("Low Playoffs") has no division on
// its matches: the competition's is theirs.
const RESULT_SELECT: &str = "SELECT m.match_id, m.time, c.season, c.name AS competition, COALESCE(m.division, NULLIF(c.division, '')) AS division, m.tier, m.round, m.week, c.stage,
        m.r1, m.r2, m.default_win,
        m.clan1_id, t1.name AS n1, t1.avatar AS a1, m.clan2_id, t2.name AS n2, t2.avatar AS a2
   FROM etf2l_season_match m
   JOIN etf2l_competition c ON c.competition_id = m.competition_id
   LEFT JOIN etf2l_team t1 ON t1.team_id = m.clan1_id
   LEFT JOIN etf2l_team t2 ON t2.team_id = m.clan2_id";

fn result_row(r: &sqlx::sqlite::SqliteRow) -> ResultRow {
    ResultRow {
        match_id: r.get("match_id"),
        // An official not yet given a date has none.
        time: r.get::<Option<i64>, _>("time").unwrap_or(0),
        season: r.get("season"),
        division: r.get("division"),
        tier: r.get("tier"),
        round: r.get("round"),
        week: r.get("week"),
        stage: r.get("stage"),
        competition: r.get::<Option<String>, _>("competition").unwrap_or_default(),
        clan1: TeamRef { id: r.get("clan1_id"), name: r.get::<Option<String>, _>("n1").unwrap_or_default(), avatar: r.get("a1") },
        clan2: TeamRef { id: r.get("clan2_id"), name: r.get::<Option<String>, _>("n2").unwrap_or_default(), avatar: r.get("a2") },
        r1: r.get("r1"),
        r2: r.get("r2"),
        default_win: r.get::<i64, _>("default_win") != 0,
    }
}

impl Db {
    /// The latest played officials of every team, newest first: a score in,
    /// or a default win.
    pub async fn recent_results(&self, limit: i64, format: hl_core::GameFormat) -> Result<Vec<ResultRow>> {
        let rows = sqlx::query(&format!(
            "{RESULT_SELECT}
              WHERE m.time IS NOT NULL AND (m.r1 IS NOT NULL OR m.default_win <> 0) AND c.format = ?2
              ORDER BY m.time DESC, m.match_id DESC
              LIMIT ?1"
        ))
        .bind(limit)
        .bind(format.as_str())
        .fetch_all(self.pool())
        .await?;
        Ok(rows.iter().map(result_row).collect())
    }

    /// Every official of ETF2L's other Highlander tournaments (stage `Cup`:
    /// the one-night, Experimental, Nations' and preseason cups), by time.
    pub async fn cup_results(&self, format: hl_core::GameFormat) -> Result<Vec<ResultRow>> {
        let rows = sqlx::query(&format!("{RESULT_SELECT} WHERE c.stage = 'Cup' AND c.format = ?1 ORDER BY m.time IS NULL, m.time, m.match_id"))
            .bind(format.as_str())
            .fetch_all(self.pool())
            .await?;
        Ok(rows.iter().map(result_row).collect())
    }

    /// Every official of one season, played or still to come, by time; the
    /// ones not yet given a date last.
    pub async fn season_results(&self, season: i64, format: hl_core::GameFormat) -> Result<Vec<ResultRow>> {
        let rows = sqlx::query(&format!("{RESULT_SELECT} WHERE c.season = ?1 AND c.format = ?2 ORDER BY m.time IS NULL, m.time, m.match_id"))
            .bind(season)
            .bind(format.as_str())
            .fetch_all(self.pool())
            .await?;
        Ok(rows.iter().map(result_row).collect())
    }

    /// Whether a log is one of the owner's stored matches, which the app
    /// can open itself.
    pub async fn has_match(&self, log_id: i64) -> Result<bool> {
        Ok(sqlx::query_scalar::<_, i64>("SELECT 1 FROM match WHERE log_id = ?1").bind(log_id).fetch_optional(self.pool()).await?.is_some())
    }

    /// One official, played or not, as the results list has it.
    pub async fn league_match(&self, match_id: i64) -> Result<Option<ResultRow>> {
        let row = sqlx::query(&format!("{RESULT_SELECT} WHERE m.match_id = ?1")).bind(match_id).fetch_optional(self.pool()).await?;
        Ok(row.as_ref().map(result_row))
    }

    /// An official's format as its competition has it: "sixes" or
    /// "highlander"; `None` for one not read.
    pub async fn league_match_format(&self, match_id: i64) -> Result<Option<String>> {
        Ok(sqlx::query_scalar(
            "SELECT c.format FROM etf2l_season_match m JOIN etf2l_competition c ON c.competition_id = m.competition_id WHERE m.match_id = ?1",
        )
        .bind(match_id)
        .fetch_optional(self.pool())
        .await?)
    }

    /// An official's maps in the order played.
    pub async fn league_match_maps(&self, match_id: i64) -> Result<Vec<MatchMap>> {
        let rows = sqlx::query("SELECT map, clan1, clan2, golden_cap FROM etf2l_season_map WHERE match_id = ?1 ORDER BY match_order")
            .bind(match_id)
            .fetch_all(self.pool())
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| MatchMap { map: r.get("map"), clan1: r.get("clan1"), clan2: r.get("clan2"), golden_cap: r.get::<i64, _>("golden_cap") != 0 })
            .collect())
    }

    /// Who played an official.
    pub async fn league_match_players(&self, match_id: i64) -> Result<Vec<MatchPlayerRow>> {
        let rows = sqlx::query("SELECT account_id, team_id, name FROM etf2l_season_player WHERE match_id = ?1 ORDER BY team_id, name")
            .bind(match_id)
            .fetch_all(self.pool())
            .await?;
        Ok(rows
            .into_iter()
            .map(|r| MatchPlayerRow { account_id: r.get::<i64, _>("account_id") as u32, team_id: r.get("team_id"), name: r.get("name") })
            .collect())
    }

    /// The first team `account` played an official for after `after`, as a
    /// rostered player, not a merc; `prefer`'s first if they ever did.
    pub async fn later_team(&self, account: u32, after: i64, prefer: Option<i64>, format: hl_core::GameFormat) -> Result<Option<LaterTeam>> {
        let row = sqlx::query(
            "SELECT p.team_id, t.name, m.match_id, m.time, c.season
               FROM etf2l_season_player p
               JOIN etf2l_season_match m ON m.match_id = p.match_id
               JOIN etf2l_competition c ON c.competition_id = m.competition_id
               JOIN etf2l_team t ON t.team_id = p.team_id
              WHERE p.account_id = ?1 AND p.team_id IS NOT NULL AND m.time > ?2 AND c.format = ?4
              ORDER BY p.team_id IS ?3 DESC, m.time, m.match_id
              LIMIT 1",
        )
        .bind(i64::from(account))
        .bind(after)
        .bind(prefer)
        .bind(format.as_str())
        .fetch_optional(self.pool())
        .await?;
        Ok(row.map(|r| LaterTeam { team_id: r.get("team_id"), name: r.get("name"), match_id: r.get("match_id"), time: r.get("time"), season: r.get("season") }))
    }

    /// An official's logs: the owner's, linked by their context, and the
    /// league sample's; each once, the owner's first.
    pub async fn league_match_logs(&self, match_id: i64) -> Result<Vec<MatchLog>> {
        let rows = sqlx::query(
            "SELECT c.log_id, m.map, 1 AS stored, COALESCE(m.played_at, 0) AS at FROM match_context c LEFT JOIN match m ON m.log_id = c.log_id
              WHERE c.etf2l_match_id = ?1
             UNION
             SELECT l.log_id, l.map, EXISTS (SELECT 1 FROM match m WHERE m.log_id = l.log_id), l.played_at FROM league_log l
              WHERE l.etf2l_match_id = ?1 AND l.log_id NOT IN (SELECT log_id FROM match_context WHERE etf2l_match_id = ?1)
             UNION
             SELECT s.log_id, s.map, EXISTS (SELECT 1 FROM match m WHERE m.log_id = s.log_id), s.played_at FROM sixes_league_log s
              WHERE s.etf2l_match_id = ?1 AND s.log_id NOT IN (SELECT log_id FROM match_context WHERE etf2l_match_id = ?1)
             ORDER BY at",
        )
        .bind(match_id)
        .fetch_all(self.pool())
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| MatchLog { log_id: r.get("log_id"), map: r.get("map"), stored: r.get::<i64, _>("stored") != 0 })
            .collect())
    }

    /// Teams whose name holds `query`, any case: exact and prefix matches
    /// first, then the ones that played most recently. The names are
    /// compared here, not in SQL: SQLite's `lower()` and `LIKE` fold only
    /// ASCII, so a Cyrillic name was found by its own case alone (LG-14).
    pub async fn search_teams(&self, query: &str, limit: i64) -> Result<Vec<TeamHit>> {
        let q = query.trim().to_lowercase();
        if q.is_empty() {
            return Ok(Vec::new());
        }
        let names: Vec<(i64, String)> = sqlx::query("SELECT team_id, name FROM etf2l_team").fetch_all(self.pool()).await?.into_iter().map(|r| (r.get("team_id"), r.get("name"))).collect();
        // (rank, id): 0 exact, 1 starts with, 2 holds.
        let found: Vec<(u8, i64)> = names
            .iter()
            .filter_map(|(id, name)| {
                let n = name.to_lowercase();
                n.contains(&q).then(|| (if n == q { 0 } else if n.starts_with(&q) { 1 } else { 2 }, *id))
            })
            .collect();
        if found.is_empty() {
            return Ok(Vec::new());
        }
        let rank: HashMap<i64, u8> = found.iter().map(|(r, id)| (*id, *r)).collect();
        let ids = serde_json::to_string(&found.iter().map(|(_, id)| *id).collect::<Vec<_>>())?;
        let rows = sqlx::query(
            "SELECT t.team_id, t.name, t.country, t.avatar,
                    (SELECT COUNT(*) FROM etf2l_season_match m WHERE m.clan1_id = t.team_id OR m.clan2_id = t.team_id) AS officials,
                    (SELECT MAX(c.season) FROM etf2l_season_match m JOIN etf2l_competition c ON c.competition_id = m.competition_id
                      WHERE (m.clan1_id = t.team_id OR m.clan2_id = t.team_id) AND c.season < 100 AND c.format = 'highlander') AS last_season,
                    (SELECT MAX(m.time) FROM etf2l_season_match m WHERE m.clan1_id = t.team_id OR m.clan2_id = t.team_id) AS last_played
               FROM etf2l_team t
              WHERE t.team_id IN (SELECT value FROM json_each(?1))",
        )
        .bind(ids)
        .fetch_all(self.pool())
        .await?;
        let mut hits: Vec<TeamHit> = rows
            .into_iter()
            .map(|r| TeamHit {
                team_id: r.get("team_id"),
                name: r.get("name"),
                country: r.get("country"),
                avatar: r.get("avatar"),
                officials: r.get("officials"),
                last_season: r.get("last_season"),
                last_played: r.get("last_played"),
            })
            .collect();
        hits.sort_by(|a, b| rank[&a.team_id].cmp(&rank[&b.team_id]).then(b.last_played.cmp(&a.last_played)).then(a.team_id.cmp(&b.team_id)));
        hits.truncate(limit.max(0) as usize);
        Ok(hits)
    }

    /// How many played matches (from `min_season` on) have not had their own
    /// page read: a count, not the rows (LG-8).
    pub async fn count_season_matches_without_detail(&self, min_season: i64, format: hl_core::GameFormat) -> Result<i64> {
        Ok(sqlx::query_scalar(
            "SELECT COUNT(*) FROM etf2l_season_match m JOIN etf2l_competition c ON c.competition_id = m.competition_id
             WHERE m.detail_fetched = 0 AND m.default_win = 0 AND c.season >= ?1 AND c.format = ?2",
        )
        .bind(min_season)
        .bind(format.as_str())
        .fetch_one(self.pool())
        .await?)
    }
}

#[cfg(test)]
mod tests {
    use crate::Db;

    #[tokio::test]
    async fn etf2l_names_take_the_latest_from_either_roster() {
        let db = Db::connect_in_memory().await.unwrap();
        for sql in [
            "INSERT INTO etf2l_match (match_id, time) VALUES (1, 100), (2, 300)",
            "INSERT INTO etf2l_roster (match_id, account_id, name) VALUES (1, 7, 'old'), (2, 7, 'owner era'), (1, 8, '  '), (1, 9, 'nine')",
            "INSERT INTO etf2l_season_match (match_id, competition_id, time, clan1_id, clan2_id) VALUES (10, 1, 200, 1, 2), (11, 1, 400, 1, 2)",
            "INSERT INTO etf2l_season_player (match_id, account_id, name) VALUES (10, 7, 'between'), (11, 9, 'nine renamed'), (10, 8, 'eight')",
        ] {
            sqlx::query(sql).execute(db.pool()).await.unwrap();
        }
        let names = db.etf2l_names().await.unwrap();
        assert_eq!(names.get(&7).map(String::as_str), Some("owner era"), "time 300 beats 200 and 100");
        assert_eq!(names.get(&8).map(String::as_str), Some("eight"), "a blank name is skipped");
        assert_eq!(names.get(&9).map(String::as_str), Some("nine renamed"));
    }

    #[tokio::test]
    async fn results_are_newest_first_and_teams_found_by_name() {
        let db = Db::connect_in_memory().await.unwrap();
        for sql in [
            "INSERT INTO etf2l_competition (competition_id, season, season_name, division, stage, name, fetched_at) VALUES (1, 36, 'Autumn 2026', 'Open', 'regular', 'HL 36', 0)",
            "INSERT INTO etf2l_team (team_id, name) VALUES (1, 'Comp Chaos'), (2, 'Chaos Theory'), (3, 'BRETT'), (4, '100%_real')",
            "INSERT INTO etf2l_season_match (match_id, competition_id, time, clan1_id, clan2_id, r1, r2) VALUES (10, 1, 100, 1, 3, 4, 0), (11, 1, 300, 2, 3, 1, 3), (12, 1, 500, 1, 2, NULL, NULL)",
        ] {
            sqlx::query(sql).execute(db.pool()).await.unwrap();
        }
        let r = db.recent_results(10, hl_core::GameFormat::Highlander).await.unwrap();
        assert_eq!(r.iter().map(|x| x.match_id).collect::<Vec<_>>(), vec![11, 10], "the unplayed one is left out");
        assert_eq!((r[0].clan1.name.as_str(), r[0].r2), ("Chaos Theory", Some(3)));
        let t = db.search_teams("chaos", 10).await.unwrap();
        assert_eq!(t.iter().map(|x| x.team_id).collect::<Vec<_>>(), vec![2, 1], "prefix first");
        assert_eq!((t[1].officials, t[1].last_season), (2, Some(36)));
        assert_eq!(db.search_teams("%", 10).await.unwrap().len(), 1, "a % is a character, not a wildcard");
        sqlx::query("INSERT INTO etf2l_team (team_id, name) VALUES (77, 'Команда ЁЖ')").execute(db.pool()).await.unwrap();
        assert_eq!(db.search_teams("команда", 10).await.unwrap().len(), 1, "any case, not only ASCII");
        sqlx::query("INSERT INTO etf2l_competition (competition_id, season, season_name, division, stage, name, fetched_at) VALUES (2, 36, 'Autumn 2026', 'Low', 'Playoffs', 'HL 36 Low Playoffs', 0)").execute(db.pool()).await.unwrap();
        sqlx::query("INSERT INTO etf2l_season_match (match_id, competition_id, time, clan1_id, clan2_id, r1, r2, round) VALUES (13, 2, 600, 3, 4, 6, 0, 'Grand Final')").execute(db.pool()).await.unwrap();
        let playoff = db.league_match(13).await.unwrap().unwrap();
        assert_eq!((playoff.division.as_deref(), playoff.stage.as_str()), (Some("Low"), "Playoffs"), "the competition's division");
        sqlx::query("DELETE FROM etf2l_season_match WHERE match_id = 13").execute(db.pool()).await.unwrap();
        let s = db.season_results(36, hl_core::GameFormat::Highlander).await.unwrap();
        assert_eq!(s.iter().map(|x| x.match_id).collect::<Vec<_>>(), vec![10, 11, 12], "the whole season, the unplayed one too");
        assert!(db.season_results(35, hl_core::GameFormat::Highlander).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn a_stored_6v6_season_never_reaches_a_highlander_reader() {
        // The 6v6 plan, P2: season numbers are per format (Highlander's 36,
        // 6v6's 53), so every whole-season reader says which it wants.
        use hl_core::GameFormat::{Highlander, Sixes};
        let db = Db::connect_in_memory().await.unwrap();
        for sql in [
            "INSERT INTO etf2l_competition (competition_id, season, season_name, division, stage, name, fetched_at) VALUES (1, 36, 'Autumn 2026', 'High', 'regular', 'HL 36', 0)",
            "INSERT INTO etf2l_competition (competition_id, season, season_name, division, stage, name, fetched_at, format) VALUES (2, 53, 'Autumn 2026', '', 'regular', '6v6 Season 53', 0, 'sixes')",
            "INSERT INTO etf2l_team (team_id, name) VALUES (1, 'HL One'), (2, 'HL Two'), (3, 'Six One'), (4, 'Six Two')",
            "INSERT INTO etf2l_season_match (match_id, competition_id, time, clan1_id, clan2_id, r1, r2) VALUES (10, 1, 100, 1, 2, 4, 0), (20, 2, 200, 3, 4, 3, 1)",
            "INSERT INTO etf2l_season_player (match_id, account_id, team_id, name) VALUES (10, 7, 1, 'seven'), (20, 7, 3, 'seven')",
        ] {
            sqlx::query(sql).execute(db.pool()).await.unwrap();
        }
        let ids = |r: Vec<super::ResultRow>| r.into_iter().map(|x| x.match_id).collect::<Vec<_>>();
        assert_eq!(db.competitions(Highlander).await.unwrap().iter().map(|c| c.season).collect::<Vec<_>>(), vec![36]);
        assert_eq!(db.competitions(Sixes).await.unwrap().iter().map(|c| c.season).collect::<Vec<_>>(), vec![53]);
        assert_eq!(ids(db.recent_results(10, Highlander).await.unwrap()), vec![10]);
        assert_eq!(ids(db.recent_results(10, Sixes).await.unwrap()), vec![20]);
        assert!(db.season_results(53, Highlander).await.unwrap().is_empty());
        assert_eq!(db.season_matches(None, None, Highlander).await.unwrap().len(), 1);
        assert_eq!(db.season_lineups(53, Highlander).await.unwrap().len(), 0);
        assert_eq!(db.later_team(7, 0, None, Highlander).await.unwrap().map(|t| t.team_id), Some(1), "the 6v6 team is not a Highlander move");
        assert_eq!(db.newest_etf2l_season().await.unwrap(), Some(36), "the newest Highlander season, not 6v6's 53");
        // The owner's 6v6 officials, with their rosters, find a 6v6 log's match.
        let six = db.season_officials_of(7, Sixes).await.unwrap();
        assert_eq!((six.len(), six[0].match_id, six[0].roster.get(&7)), (1, 20, Some(&3)));
        assert_eq!(db.season_officials_of(7, Highlander).await.unwrap().iter().map(|o| o.match_id).collect::<Vec<_>>(), vec![10]);
    }
}
