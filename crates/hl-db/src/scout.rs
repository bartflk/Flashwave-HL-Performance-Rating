//! The full scouting report's matches (Flashy, 13 Dec 2026): the opponent's
//! scrims and officials this season, and what became of each.

use crate::Db;
use anyhow::Result;
use serde::Serialize;

/// One of the opponent's matches in a report.
#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct ScoutLog {
    pub log_id: i64,
    pub map: String,
    pub played_at: i64,
    /// `official` or `scrim`.
    pub kind: String,
    /// How many of their roster played in it.
    pub roster: i64,
    pub demos_tf_id: Option<i64>,
    pub demo_id: Option<i64>,
    /// `todo`, `done`, `log` or `failed`.
    pub state: String,
    pub note: Option<String>,
}

/// A report's head: from when, built when, the roster it looked for.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoutHead {
    pub team_id: i64,
    pub since: i64,
    pub built_at: i64,
    pub roster: Vec<u32>,
}

fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

impl Db {
    /// Start (or restart) a team's report: its head, and the matches found.
    /// Matches already read keep their state; the rest are replaced.
    pub async fn put_scout_plan(&self, team_id: i64, since: i64, roster: &[u32], logs: &[ScoutLog]) -> Result<()> {
        let mut tx = self.pool().begin().await?;
        sqlx::query(
            "INSERT INTO scout_report (team_id, since, built_at, roster_json) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(team_id) DO UPDATE SET since = excluded.since, built_at = excluded.built_at, roster_json = excluded.roster_json",
        )
        .bind(team_id)
        .bind(since)
        .bind(now())
        .bind(serde_json::to_string(roster)?)
        .execute(&mut *tx)
        .await?;
        sqlx::query("DELETE FROM scout_log WHERE team_id = ?1 AND state NOT IN ('done', 'log')")
            .bind(team_id)
            .execute(&mut *tx)
            .await?;
        for l in logs {
            sqlx::query(
                "INSERT INTO scout_log (team_id, log_id, map, played_at, kind, roster, demos_tf_id, state)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'todo')
                 ON CONFLICT(team_id, log_id) DO UPDATE SET
                    kind = excluded.kind, roster = excluded.roster,
                    demos_tf_id = COALESCE(scout_log.demos_tf_id, excluded.demos_tf_id),
                    state = CASE WHEN scout_log.state = 'log' AND scout_log.demo_id IS NULL AND excluded.demos_tf_id IS NOT NULL
                                 THEN 'todo' ELSE scout_log.state END",
            )
            .bind(team_id)
            .bind(l.log_id)
            .bind(&l.map)
            .bind(l.played_at)
            .bind(&l.kind)
            .bind(l.roster)
            .bind(l.demos_tf_id)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    pub async fn scout_head(&self, team_id: i64) -> Result<Option<ScoutHead>> {
        let row: Option<(i64, i64, String)> = sqlx::query_as("SELECT since, built_at, roster_json FROM scout_report WHERE team_id = ?1")
            .bind(team_id)
            .fetch_optional(self.pool())
            .await?;
        Ok(row.map(|(since, built_at, roster)| ScoutHead { team_id, since, built_at, roster: serde_json::from_str(&roster).unwrap_or_default() }))
    }

    /// A team's matches, newest first.
    pub async fn scout_logs(&self, team_id: i64) -> Result<Vec<ScoutLog>> {
        Ok(sqlx::query_as(
            "SELECT log_id, map, played_at, kind, roster, demos_tf_id, demo_id, state, note
               FROM scout_log WHERE team_id = ?1 ORDER BY played_at DESC",
        )
        .bind(team_id)
        .fetch_all(self.pool())
        .await?)
    }

    pub async fn set_scout_log(&self, team_id: i64, log_id: i64, state: &str, demo_id: Option<i64>, note: Option<&str>) -> Result<()> {
        sqlx::query("UPDATE scout_log SET state = ?3, demo_id = COALESCE(?4, demo_id), note = ?5 WHERE team_id = ?1 AND log_id = ?2")
            .bind(team_id)
            .bind(log_id)
            .bind(state)
            .bind(demo_id)
            .bind(note)
            .execute(self.pool())
            .await?;
        Ok(())
    }

    /// Each log's team for each of these players: `(log_id, account_id, team)`.
    pub async fn scout_sides(&self, log_ids: &[i64]) -> Result<Vec<(i64, i64, String, Option<String>)>> {
        let mut out = Vec::new();
        for id in log_ids {
            let rows: Vec<(i64, i64, String, Option<String>)> =
                sqlx::query_as("SELECT log_id, account_id, team, main_class FROM match_player WHERE log_id = ?1")
                    .bind(id)
                    .fetch_all(self.pool())
                    .await?;
            out.extend(rows);
        }
        Ok(out)
    }

    /// A match's score as stored: `(red, blue)`.
    pub async fn scout_score(&self, log_id: i64) -> Result<Option<(Option<i64>, Option<i64>)>> {
        Ok(sqlx::query_as("SELECT red_score, blue_score FROM match WHERE log_id = ?1").bind(log_id).fetch_optional(self.pool()).await?)
    }

    /// Your matches since `since`: `(log_id, map, played_at, kind, your team, red, blue)`.
    pub async fn scout_own_maps(&self, me: u32, since: i64) -> Result<Vec<(i64, String, i64, Option<String>, String, Option<i64>, Option<i64>)>> {
        Ok(sqlx::query_as(
            "SELECT m.log_id, COALESCE(m.map, ''), COALESCE(m.played_at, 0), c.kind, p.team, m.red_score, m.blue_score
               FROM match m JOIN log_index i ON i.log_id = m.log_id
               JOIN match_player p ON p.log_id = m.log_id AND p.account_id = ?1
               LEFT JOIN match_context c ON c.log_id = m.log_id
              WHERE i.superseded_by IS NULL AND m.played_at >= ?2",
        )
        .bind(i64::from(me))
        .bind(since)
        .fetch_all(self.pool())
        .await?)
    }
}
