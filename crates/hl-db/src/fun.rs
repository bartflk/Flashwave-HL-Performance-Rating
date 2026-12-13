//! The reads behind the fun features (PLAN.md Q88-Q103): every game of the
//! owner's with its numbers, the kills between them and each opponent, and
//! who they played beside. Wrapped, records, nemesis, the map pool report,
//! achievements, goals and export are all built from these.

use crate::{Db, Result};
use sqlx::Row;

/// One of the owner's games, as the fun features read it.
#[derive(Debug, Clone, PartialEq)]
pub struct FunGameRow {
    pub log_id: i64,
    pub played_at: i64,
    pub map: Option<String>,
    pub title: Option<String>,
    pub class: Option<String>,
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
    /// On the main class (Highlander) or the main role (6v6).
    pub rating: Option<f64>,
    /// `Some(true)` won, `Some(false)` lost, `None` drawn or unknown.
    pub won: Option<bool>,
    pub kind: Option<String>,
    pub sixes: bool,
    /// 6v6: the main role rated in the game.
    pub role: Option<String>,
    pub team: String,
}

impl Db {
    /// Every game of the owner's that is a match of its own (combined
    /// logs' parts left out), both formats, oldest first.
    pub async fn fun_games(&self, me: u32, hl_version: &str, sixes_version: &str) -> Result<Vec<FunGameRow>> {
        let rows = sqlx::query(
            "SELECT p.log_id, COALESCE(m.played_at, 0) AS played_at, m.map, m.title, p.main_class, p.time_s,
                    p.kills, p.deaths, p.assists, p.dmg, p.heal, p.airshots, p.headshots, p.backstabs, p.lks,
                    COALESCE(r.score, (SELECT MAX(s.rating) FROM sixes_rating s WHERE s.log_id = p.log_id AND s.account_id = p.account_id
                                        AND s.model_version = ?3 AND s.role NOT LIKE 'off:%')) AS rating,
                    (SELECT s.role FROM sixes_rating s WHERE s.log_id = p.log_id AND s.account_id = p.account_id
                      AND s.model_version = ?3 AND s.role NOT LIKE 'off:%' ORDER BY s.minutes DESC LIMIT 1) AS role, p.team,
                    CASE WHEN m.red_score IS NULL OR m.blue_score IS NULL OR m.red_score = m.blue_score THEN NULL
                         WHEN (p.team = 'Red') = (m.red_score > m.blue_score) THEN 1 ELSE 0 END AS won,
                    c.kind, COALESCE(i.format_override, i.format) = 'sixes' AS sixes
               FROM match_player p
               JOIN match m ON m.log_id = p.log_id
               JOIN log_index i ON i.log_id = p.log_id
               LEFT JOIN match_context c ON c.log_id = p.log_id
               LEFT JOIN rating r ON r.log_id = p.log_id AND r.account_id = p.account_id AND r.class = p.main_class AND r.model_version = ?2
              WHERE p.account_id = ?1 AND i.superseded_by IS NULL
              ORDER BY m.played_at, p.log_id",
        )
        .bind(i64::from(me))
        .bind(hl_version)
        .bind(sixes_version)
        .fetch_all(self.pool())
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| FunGameRow {
                log_id: r.get("log_id"),
                played_at: r.get("played_at"),
                map: r.get("map"),
                title: r.get("title"),
                class: r.get("main_class"),
                time_s: r.get("time_s"),
                kills: r.get("kills"),
                deaths: r.get("deaths"),
                assists: r.get("assists"),
                dmg: r.get("dmg"),
                heal: r.get("heal"),
                airshots: r.get("airshots"),
                headshots: r.get("headshots"),
                backstabs: r.get("backstabs"),
                longest_streak: r.get("lks"),
                rating: r.get("rating"),
                won: r.get::<Option<i64>, _>("won").map(|w| w == 1),
                kind: r.get("kind"),
                sixes: r.get::<i64, _>("sixes") == 1,
                role: r.get("role"),
                team: r.get("team"),
            })
            .collect())
    }

    /// Kills between the owner and everyone else in their games, live rounds
    /// only, in a time window: `(account, name, their kills on me, my kills
    /// on them, matches together)`, the most-met first.
    pub async fn duels_with(&self, me: u32, from: i64, to: i64) -> Result<Vec<(u32, String, i64, i64, i64)>> {
        let rows = sqlx::query(
            "WITH k AS (
                SELECT e.log_id, e.killer, e.victim FROM kill_event e
                  JOIN match m ON m.log_id = e.log_id
                  JOIN log_index i ON i.log_id = e.log_id
                 WHERE e.live = 1 AND i.superseded_by IS NULL AND (e.killer = ?1 OR e.victim = ?1)
                   AND e.killer != e.victim AND COALESCE(m.played_at, 0) BETWEEN ?2 AND ?3
             ), other AS (
                SELECT CASE WHEN killer = ?1 THEN victim ELSE killer END AS account,
                       SUM(victim = ?1) AS on_me, SUM(killer = ?1) AS by_me, COUNT(DISTINCT log_id) AS matches
                  FROM k GROUP BY account
             )
             SELECT o.account, o.on_me, o.by_me, o.matches,
                    (SELECT p.name FROM match_player p JOIN match m ON m.log_id = p.log_id WHERE p.account_id = o.account
                      ORDER BY m.played_at DESC LIMIT 1) AS name
               FROM other o
              ORDER BY o.on_me + o.by_me DESC
              LIMIT 200",
        )
        .bind(i64::from(me))
        .bind(from)
        .bind(to)
        .fetch_all(self.pool())
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| {
                (
                    r.get::<i64, _>("account") as u32,
                    r.get::<Option<String>, _>("name").unwrap_or_default(),
                    r.get("on_me"),
                    r.get("by_me"),
                    r.get("matches"),
                )
            })
            .collect())
    }

    /// Who played on the owner's side in a time window: `(account, name,
    /// games together, games won together)`, the most games first.
    pub async fn teammates_between(&self, me: u32, from: i64, to: i64) -> Result<Vec<(u32, String, i64, i64)>> {
        let rows = sqlx::query(
            "SELECT q.account_id AS account, MAX(q.name) AS name, COUNT(*) AS games,
                    SUM(CASE WHEN m.red_score IS NOT NULL AND m.blue_score IS NOT NULL AND m.red_score != m.blue_score
                              AND (p.team = 'Red') = (m.red_score > m.blue_score) THEN 1 ELSE 0 END) AS won
               FROM match_player p
               JOIN match_player q ON q.log_id = p.log_id AND q.team = p.team AND q.account_id != p.account_id
               JOIN match m ON m.log_id = p.log_id
               JOIN log_index i ON i.log_id = p.log_id
              WHERE p.account_id = ?1 AND i.superseded_by IS NULL AND COALESCE(m.played_at, 0) BETWEEN ?2 AND ?3
              GROUP BY q.account_id
              ORDER BY games DESC
              LIMIT 50",
        )
        .bind(i64::from(me))
        .bind(from)
        .bind(to)
        .fetch_all(self.pool())
        .await?;
        Ok(rows
            .into_iter()
            .map(|r| (r.get::<i64, _>("account") as u32, r.get::<Option<String>, _>("name").unwrap_or_default(), r.get("games"), r.get("won")))
            .collect())
    }

    /// The map a demo was recorded on.
    pub async fn demo_map(&self, demo_id: i64) -> Result<Option<String>> {
        Ok(sqlx::query_scalar("SELECT map FROM demo WHERE demo_id = ?1").bind(demo_id).fetch_optional(self.pool()).await?)
    }

    /// The seasons of a format with rated league games, newest first.
    pub async fn rated_league_seasons(&self, format: &str) -> Result<Vec<(i64, String)>> {
        Ok(sqlx::query_as(
            // Newest first by when the season was played, not by its number:
            // a tournament stored as "season 134" (AFA 2025) came before
            // Season 36 and was the page's default.
            "SELECT c.season, MAX(c.season_name) FROM etf2l_competition c
               LEFT JOIN etf2l_season_match m ON m.competition_id = c.competition_id
              WHERE c.format = ?1 AND c.stage = 'regular'
              GROUP BY c.season ORDER BY COALESCE(MAX(m.time), 0) DESC, c.season DESC",
        )
        .bind(format)
        .fetch_all(self.pool())
        .await?)
    }

    /// Every league game of a season, rated, with its week and division:
    /// `(week, division, tier, account, class or role, minutes, rating,
    /// match, team, played at)`. Highlander reads `rating`, 6v6
    /// `sixes_rating` (main roles only).
    pub async fn week_games(&self, sixes: bool, version: &str, season: i64) -> Result<Vec<WeekGame>> {
        let (table, slot, value, extra) = if sixes {
            ("sixes_rating", "r.role", "r.rating", "AND r.role NOT LIKE 'off:%'")
        } else {
            ("rating", "r.class", "r.score", "")
        };
        let format = if sixes { "sixes" } else { "highlander" };
        let sql = format!(
            "SELECT m.week, m.division, m.tier, r.account_id, {slot} AS slot, r.minutes, {value} AS rating, m.match_id,
                    (SELECT ro.team_id FROM etf2l_roster ro WHERE ro.match_id = m.match_id AND ro.account_id = r.account_id) AS team_id,
                    COALESCE(m.time, 0) AS time
               FROM {table} r
               JOIN (SELECT log_id, etf2l_match_id FROM league_log
                     UNION SELECT log_id, etf2l_match_id FROM sixes_league_log
                     UNION SELECT log_id, etf2l_match_id FROM log_index WHERE etf2l_match_id IS NOT NULL AND superseded_by IS NULL) l ON l.log_id = r.log_id
               JOIN etf2l_season_match m ON m.match_id = l.etf2l_match_id
               JOIN etf2l_competition c ON c.competition_id = m.competition_id
              WHERE c.format = ?2 AND c.season = ?3 AND r.model_version = ?1 AND m.week IS NOT NULL {extra}"
        );
        let rows = sqlx::query(&sql).bind(version).bind(format).bind(season).fetch_all(self.pool()).await?;
        Ok(rows
            .into_iter()
            .map(|r| WeekGame {
                week: r.get("week"),
                division: r.get::<Option<String>, _>("division").unwrap_or_default(),
                tier: r.get("tier"),
                account_id: r.get::<i64, _>("account_id") as u32,
                slot: r.get("slot"),
                minutes: r.get("minutes"),
                rating: r.get("rating"),
                match_id: r.get("match_id"),
                team_id: r.get("team_id"),
                time: r.get("time"),
            })
            .collect())
    }

}

/// One player's rated league game, for the team of the week.
#[derive(Debug, Clone, PartialEq)]
pub struct WeekGame {
    pub week: i64,
    pub division: String,
    pub tier: Option<i64>,
    pub account_id: u32,
    pub slot: String,
    pub minutes: f64,
    pub rating: f64,
    pub match_id: i64,
    pub team_id: Option<i64>,
    pub time: i64,
}

#[cfg(test)]
mod season_order_tests {
    use crate::Db;

    #[tokio::test]
    async fn seasons_are_newest_first_by_when_they_were_played() {
        let db = Db::connect_in_memory().await.unwrap();
        for sql in [
            "INSERT INTO etf2l_competition (competition_id, season, season_name, division, stage, name, fetched_at, format)
               VALUES (1, 36, 'Autumn 2026', 'High', 'regular', 'HL S36', 0, 'highlander'),
                      (2, 134, 'AFA 2025', 'Main', 'regular', 'AFA', 0, 'highlander'),
                      (3, 35, 'Spring 2026', 'High', 'regular', 'HL S35', 0, 'highlander')",
            "INSERT INTO etf2l_season_match (match_id, competition_id, time, clan1_id, clan2_id)
               VALUES (10, 1, 3000, 1, 2), (11, 2, 1000, 1, 2), (12, 3, 2000, 1, 2)",
        ] {
            sqlx::query(sql).execute(db.pool()).await.unwrap();
        }
        let seasons: Vec<i64> = db.rated_league_seasons("highlander").await.unwrap().into_iter().map(|s| s.0).collect();
        assert_eq!(seasons, vec![36, 35, 134], "AFA 2025, stored as season 134, is the oldest");
    }
}
