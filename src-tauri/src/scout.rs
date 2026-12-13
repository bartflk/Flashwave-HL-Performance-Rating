//! The full scouting report (Flashy, 13 Dec 2026).
//!
//! `scout_plan` finds the opponent's scrims and officials this season and
//! their demos (progress on `scout://plan`); `scout_start` imports them in
//! the background (`scout://progress`, then `scout://done` or
//! `scout://error`), holding the sync's turn and the demo download turn as
//! a mass import does; `scout_cancel` stops it between matches;
//! `get_scout_report` reads the report from what is stored.

use crate::error::{CmdError, CmdResult};
use crate::sync_commands::{data_folder, tf_path, BusyGuard};
use crate::AppState;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, State};

const EV_PLAN: &str = "scout://plan";
const EV_PROGRESS: &str = "scout://progress";
const EV_DONE: &str = "scout://done";
const EV_ERROR: &str = "scout://error";

#[tauri::command]
pub async fn scout_plan(app: AppHandle, state: State<'_, AppState>, team_id: i64, fixture_time: Option<i64>) -> CmdResult<hl_ingest::scout::Plan> {
    let plan = hl_ingest::scout::plan(&state.db, &state.sources, team_id, fixture_time, |s| {
        let _ = app.emit(EV_PLAN, s);
    })
    .await?;
    crate::sync_commands::refreshed(&app, "scout_head");
    Ok(plan)
}

/// Import the planned matches. Refused while a sync or another import runs.
#[tauri::command]
pub async fn scout_start(app: AppHandle, state: State<'_, AppState>, team_id: i64) -> CmdResult<()> {
    let guard = BusyGuard::acquire(&state.busy).ok_or_else(|| CmdError::new("busy", "A sync is running; build the report when it has finished."))?;
    let tf = tf_path(&state).await?;
    let db = state.db.clone();
    let sources = state.sources.clone();
    let turn = state.demo_turn.clone();
    let cancel = state.scout_cancel.clone();
    cancel.store(false, Ordering::Relaxed);
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    let watch_app = app.clone();
    let handle = tauri::async_runtime::spawn(async move {
        let _guard = guard;
        let Ok(_permit) = turn.acquire().await else { return };
        let me = db.get_me().await.ok().flatten();
        let emitter = app.clone();
        let result = hl_ingest::scout::run(&db, &sources, &weights, &tf, me, team_id, &cancel, |s| {
            let _ = emitter.emit(EV_PROGRESS, s);
        })
        .await;
        // Whatever was imported, the report and the button read it afresh.
        crate::sync_commands::refreshed(&app, "scout_report");
        crate::sync_commands::refreshed(&app, "scout_head");
        match result {
            Ok(sum) => {
                tracing::info!(team_id, demos = sum.demos, logs_only = sum.logs_only, failed = sum.failed, "scouting import finished");
                let _ = app.emit(EV_DONE, sum);
            }
            Err(e) => {
                tracing::warn!(team_id, error = %format!("{e:#}"), "scouting import failed");
                let _ = app.emit(EV_ERROR, serde_json::json!({ "teamId": team_id, "error": CmdError::from(e) }));
            }
        }
    });
    crate::sync_commands::watch_panic(watch_app, handle, None);
    Ok(())
}

#[tauri::command]
pub async fn scout_cancel(state: State<'_, AppState>) -> CmdResult<()> {
    state.scout_cancel.store(true, Ordering::Relaxed);
    Ok(())
}

#[tauri::command]
pub async fn get_scout_report(state: State<'_, AppState>, team_id: i64) -> CmdResult<Option<hl_ingest::scout::ScoutReport>> {
    let me = state.db.get_me().await?.map(|m| m.account_id());
    Ok(hl_ingest::scout::report(&state.db, &data_folder(&state), team_id, me).await?)
}

/// Whether a team has a report, and from when: cheap, for the button.
#[tauri::command]
pub async fn get_scout_head(state: State<'_, AppState>, team_id: i64) -> CmdResult<Option<hl_db::ScoutHead>> {
    Ok(state.db.scout_head(team_id).await?)
}
