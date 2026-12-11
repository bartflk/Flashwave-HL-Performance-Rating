//! The fun features' commands (PLAN.md Q88-Q103).

use crate::error::{CmdError, CmdResult};
use crate::AppState;
use tauri::State;

async fn me(state: &State<'_, AppState>) -> CmdResult<u32> {
    Ok(state
        .db
        .get_me()
        .await?
        .ok_or_else(|| CmdError::new("missing_config", "Set your SteamID first."))?
        .account_id())
}

/// Every game of yours, both formats: records, goals, achievements and
/// Wrapped are worked out from these.
#[tauri::command]
pub async fn get_fun_games(state: State<'_, AppState>) -> CmdResult<Vec<hl_ingest::fun::FunGame>> {
    let me = me(&state).await?;
    Ok(hl_ingest::fun::games(&state.db, me).await?)
}

/// Kills between you and everyone you met, between two times.
#[tauri::command]
pub async fn get_duels(state: State<'_, AppState>, from: i64, to: i64) -> CmdResult<Vec<hl_ingest::fun::Duel>> {
    let me = me(&state).await?;
    Ok(hl_ingest::fun::duels(&state.db, me, from, to).await?)
}

/// Who played on your side between two times.
#[tauri::command]
pub async fn get_period_mates(state: State<'_, AppState>, from: i64, to: i64) -> CmdResult<Vec<hl_ingest::fun::Mate>> {
    let me = me(&state).await?;
    Ok(hl_ingest::fun::mates(&state.db, me, from, to).await?)
}

#[tauri::command]
pub async fn get_team_of_week(state: State<'_, AppState>, sixes: bool, season: Option<i64>) -> CmdResult<hl_ingest::fun::TeamOfTheWeek> {
    Ok(hl_ingest::fun::team_of_the_week(&state.db, sixes, season).await?)
}

#[tauri::command]
pub async fn get_win_chance(state: State<'_, AppState>, team_a: i64, team_b: i64) -> CmdResult<Option<hl_ingest::fun::WinChance>> {
    Ok(hl_ingest::fun::win_chance(&state.db, team_a, team_b).await?)
}

#[tauri::command]
pub async fn get_replay_demos(state: State<'_, AppState>, log_id: i64) -> CmdResult<Vec<hl_ingest::fun::ReplayDemo>> {
    Ok(hl_ingest::fun::replay_demos(&state.db, log_id).await?)
}

#[tauri::command]
pub async fn get_replay_round(state: State<'_, AppState>, demo_id: i64, round: usize) -> CmdResult<Option<hl_ingest::fun::ReplayRound>> {
    Ok(hl_ingest::fun::replay_round(&state.db, demo_id, round).await?)
}

/// Your matches as CSV or JSON, to a file you picked (Q102).
#[tauri::command]
pub async fn write_export(path: String, text: String) -> CmdResult<()> {
    let lower = path.to_ascii_lowercase();
    if !(lower.ends_with(".csv") || lower.ends_with(".json")) {
        return Err(CmdError::new("export_refused", format!("`{path}` is not a .csv or .json file")));
    }
    if text.len() > 200_000_000 {
        return Err(CmdError::new("export_refused", "That export is too large"));
    }
    std::fs::write(&path, text).map_err(|e| CmdError::new("export_write", format!("Could not write `{path}`: {e}")))
}

/// A share card, as a PNG, to a file you picked (Q89).
#[tauri::command]
pub async fn save_png(path: String, bytes: Vec<u8>) -> CmdResult<()> {
    if !path.to_ascii_lowercase().ends_with(".png") {
        return Err(CmdError::new("png_refused", format!("`{path}` is not a .png file")));
    }
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") || bytes.len() > 40_000_000 {
        return Err(CmdError::new("png_refused", "That is not a PNG image"));
    }
    std::fs::write(&path, bytes).map_err(|e| CmdError::new("png_write", format!("Could not write `{path}`: {e}")))
}

/// Discord rich presence (Q101): what Discord shows under your name while
/// the app is open. `None` clears it. Through the Discord client on this PC;
/// nothing is sent anywhere else.
#[tauri::command]
pub async fn set_discord_presence(state: State<'_, AppState>, details: Option<String>, line: Option<String>) -> CmdResult<bool> {
    Ok(state.discord.set(details, line))
}

/// Whether this build can show a Discord presence at all.
#[tauri::command]
pub fn discord_available() -> bool {
    crate::discord::Discord::available()
}
