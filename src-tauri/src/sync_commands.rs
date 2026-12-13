//! Sync, reprocess and the match list.
//!
//! Sync and reprocess run for minutes, so the commands return immediately and
//! the work streams its progress to the UI as events:
//!
//! ```text
//! sync://progress   Progress        many times
//! sync://done       SyncSummary     once, on success
//! sync://error      CmdError        once, on failure
//! ```

use crate::error::{CmdError, CmdResult};
use crate::AppState;
use hl_db::{IndexStats, MatchFilter, MatchPage};
use hl_ingest::{Progress, SyncOptions, SyncSummary};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

const EV_PROGRESS: &str = "sync://progress";
const EV_DONE: &str = "sync://done";
const EV_ERROR: &str = "sync://error";

/// Clears the busy flag however the task ends — success, error or panic.
pub(crate) struct BusyGuard(Arc<AtomicBool>);

impl BusyGuard {
    pub(crate) fn acquire(flag: &Arc<AtomicBool>) -> Option<Self> {
        flag.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| BusyGuard(flag.clone()))
    }
}

impl Drop for BusyGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

/// Watch a background job and say so when it panics. The busy guard is
/// released by the unwinding, but without this no event ever reached the
/// window, so the sync card spun until the app was restarted. The
/// `JoinHandle` used to be thrown away.
pub(crate) fn watch_panic(
    app: AppHandle,
    handle: tauri::async_runtime::JoinHandle<()>,
    cancel_slot: Option<Arc<std::sync::Mutex<Option<tokio::sync::oneshot::Sender<()>>>>>,
) {
    tauri::async_runtime::spawn(async move {
        if let Err(e) = handle.await {
            tracing::error!(error = %e, "a background job stopped unexpectedly");
            if let Some(slot) = cancel_slot {
                *slot.lock().unwrap_or_else(|p| p.into_inner()) = None;
            }
            let _ = app.emit(EV_ERROR, CmdError::new("internal", "The job stopped unexpectedly. See the log in the data folder; try again."));
        }
    });
}

/// What `sync://done` carries. Reprocess reuses it with `fetched = 0`.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Done {
    kind: &'static str,
    fetched: usize,
    failed: usize,
    stats: IndexStats,
    /// What every step of the sync did, for the card (Flashy: "make the
    /// sync toast be more descriptive"); `None` for a rebuild.
    report: Option<SyncReport>,
}

/// One sync, step by step: what each brought in. Every count is this sync's
/// own; zero means the step had nothing to do.
#[derive(serde::Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct SyncReport {
    /// Logs of the parts combined logs were built from, for their maps.
    parts_fetched: usize,
    /// Raw server logs: every kill with its time, classes and positions.
    raw_fetched: usize,
    raw_kills: usize,
    /// Logs given their demos.tf demo.
    demos_tf_linked: usize,
    /// Logs found on logs.tf to belong to a combined log.
    combined_parts: usize,
    /// ETF2L: officials' results and match pages read.
    etf2l_results: usize,
    /// The league sample's new officials: logs downloaded and rated.
    league_logs: usize,
    league_rated: usize,
    etf2l_details: usize,
    /// Demos on this machine linked to matches, and read for aim and routes.
    demos_linked: usize,
    demos_read: usize,
    demos_cleaned: usize,
    /// How long the whole sync took.
    seconds: u64,
    /// Steps that failed outright, and why, for the card's warnings.
    problems: Vec<String>,
}

/// A sync's share of the league catch-up: steps (a log, a server log, a
/// match page each) and seconds.
const LEAGUE_STEPS_PER_SYNC: usize = 400;
const LEAGUE_SECS_PER_SYNC: u64 = 120;

/// How current the league data is, for Settings > League data.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LeagueFreshness {
    pub newest: Option<i64>,
    pub officials: i64,
    pub to_download: i64,
}

#[tauri::command]
pub async fn league_freshness(state: State<'_, AppState>) -> CmdResult<LeagueFreshness> {
    let (newest, officials, to_download) = state.db.league_freshness().await?;
    Ok(LeagueFreshness { newest, officials, to_download })
}

/// Settings > Older seasons: which seasons are held and how far, and the
/// logs.tf dump's index their logs are found in.
#[tauri::command]
pub async fn old_seasons_status(state: State<'_, AppState>) -> CmdResult<hl_ingest::old_seasons::Status> {
    Ok(hl_ingest::old_seasons::status(&state.db).await?)
}

/// Use this file as the logs.tf dump's index (`hl logsdump`'s index-v2).
#[tauri::command]
pub async fn set_logs_dump_index(state: State<'_, AppState>, path: String) -> CmdResult<hl_ingest::old_seasons::Status> {
    if !std::path::Path::new(&path).is_file() {
        return Err(CmdError::new("not_found", "That file is not there."));
    }
    state.db.set_setting(hl_ingest::old_seasons::INDEX_KEY, &path).await?;
    Ok(hl_ingest::old_seasons::status(&state.db).await?)
}

/// Add one season from before the league sample's window (Flashy, for
/// Clark): ETF2L's results and who played, each match's logs found in the
/// dump's index, then downloaded and rated, telling the window each step.
#[tauri::command]
pub async fn import_old_season(app: AppHandle, state: State<'_, AppState>, season: i64) -> CmdResult<OldSeasonAdded> {
    let _guard = BusyGuard::acquire(&state.busy).ok_or_else(|| CmdError::new("busy", "A sync is running; add the season when it is done."))?;
    let index = hl_ingest::old_seasons::index_path(&state.db)
        .await?
        .ok_or_else(|| CmdError::new("no_index", "The logs.tf dump's index is not on this computer."))?;
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    let say = |what: &str| {
        let _ = app.emit("oldseason://progress", serde_json::json!({ "what": what }));
    };
    let imported = hl_ingest::old_seasons::import(&state.db, &state.sources, &weights, &index, season, |w| say(w)).await?;
    let caught = hl_ingest::league_sample::catch_up(&state.db, &state.sources, &weights, 20_000, 3_600, |what, c| {
        let _ = app.emit("oldseason://progress", serde_json::json!({ "what": what, "logs": c.logs }));
    })
    .await?;
    Ok(OldSeasonAdded { imported, caught })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OldSeasonAdded {
    pub imported: hl_ingest::old_seasons::Imported,
    pub caught: hl_ingest::league_sample::CatchUp,
}

/// Settings > League data: catch up with ETF2L's officials now, as far as
/// it goes, telling the window each step (Flashy: "someone could also
/// manually update the snapshot for themselves").
#[tauri::command]
pub async fn update_league(app: AppHandle, state: State<'_, AppState>) -> CmdResult<hl_ingest::league_sample::CatchUp> {
    let _guard = BusyGuard::acquire(&state.busy).ok_or_else(|| CmdError::new("busy", "A sync is running; it updates the league too."))?;
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    Ok(hl_ingest::league_sample::catch_up(&state.db, &state.sources, &weights, 20_000, 3_600, |what, c| {
        let _ = app.emit("league://progress", serde_json::json!({ "what": what, "logs": c.logs, "raw": c.raw, "rosters": c.rosters }));
    })
    .await?)
}

#[tauri::command]
pub async fn sync_start(app: AppHandle, state: State<'_, AppState>, full: bool) -> CmdResult<()> {
    let guard = BusyGuard::acquire(&state.busy)
        .ok_or_else(|| CmdError::new("busy", "A sync is already running."))?;
    let me = state
        .db
        .get_me()
        .await?
        .ok_or_else(|| CmdError::new("missing_config", "Set your SteamID before syncing."))?;

    let db = state.db.clone();
    let sources = state.sources.clone();
    let db_path = state.db_path.clone();
    let weights_path = state.db_path.with_file_name("weights.toml");
    // Cancel (Flashy): the button fires this, and the work below is dropped
    // at its next await. A log is stored in one transaction, so a match
    // half-written rolls back; what landed before stays, and the next sync
    // carries on from there.
    let (cancel, mut cancelled) = tokio::sync::oneshot::channel::<()>();
    *state.sync_cancel.lock().unwrap() = Some(cancel);
    let cancel_slot = state.sync_cancel.clone();

    let startup = state.startup.clone();
    let watch_app = app.clone();
    let handle = tauri::async_runtime::spawn(async move {
        let _guard = guard;
        // The jobs the app starts with (rating, fights, the demo index) are
        // still running for a little after launch; two of them at once
        // would rewrite the same tables.
        let _startup = startup.lock().await;
        let emitter = app.clone();
        let opts = SyncOptions { full, max_fetch: None };
        let began = std::time::Instant::now();
        let mut report = SyncReport::default();
        let (weights, _) = hl_rating::Weights::load(&weights_path);
        // Cancelling stops the work up to the demo pass. The last two steps
        // -- deleting the demos that were read, and re-rating everything --
        // are not cancellable: dropped midway, the first leaves files and
        // rows out of step and the second leaves ratings partly rewritten.
        let work = async {
            // A copy first: a sync rewrites derived tables, and the file is
            // the only thing here that cannot be fetched again.
            if let Err(e) = hl_ingest::backup::run(&db, &db_path, false).await {
                tracing::warn!(error = %format!("{e:#}"), "database backup failed");
            }
            let summary = hl_ingest::sync(&db, &sources, me, &opts, &weights, |p: Progress| {
                let _ = emitter.emit(EV_PROGRESS, p);
            })
            .await?;
            // Parts of combined logs: best effort, like ETF2L. When logs.tf is
            // not answering the round maps come from the other sources.
            match hl_ingest::maps::fetch_parts(&db, &sources, |p: Progress| {
                let _ = emitter.emit(EV_PROGRESS, p);
            })
            .await
            {
                Ok(p) => {
                    report.parts_fetched = p.fetched;
                    if p.gave_up {
                        tracing::warn!(failed = p.failed, "logs.tf not answering; parts wait for the next sync");
                    }
                    // Combined logs' scores from their parts (F1).
                    match hl_ingest::parts::rescore_combined(&db).await {
                        Ok(n) if n > 0 => tracing::info!(matches = n, "combined logs scored from their parts"),
                        Ok(_) => {}
                        Err(e) => tracing::warn!(error = %format!("{e:#}"), "combined logs not scored from their parts"),
                    }
                }
                Err(e) => {
                    tracing::warn!(error = %format!("{e:#}"), "part fetch failed");
                    report.problems.push(format!("combined logs' parts: {e:#}"));
                }
            }
            // Raw logs: every kill with time, classes and positions. Newest
            // first; the first sync fetches the whole history (~15 min).
            //
            // From here on every step is best effort, like the sources above
            // (audit, 12 Nov 2026): one of them failing used to end the whole
            // sync, so the logs it had just stored were never re-rated and
            // the card showed one error instead of what had worked.
            match hl_ingest::kills::fetch(&db, &sources, Some(hl_ingest::RAW_PER_SYNC), |p: Progress| {
                let _ = emitter.emit(EV_PROGRESS, p);
            })
            .await
            {
                Ok(raw) => {
                    if raw.failed > 0 {
                        tracing::warn!(failed = raw.failed, "some raw logs could not be fetched; next sync retries");
                    }
                    report.raw_fetched = raw.fetched;
                    report.raw_kills = raw.kills;
                }
                Err(e) => problem(&mut report.problems, "raw logs", &e),
            }
            // ETF2L itself was fetched inside the sync, before the queue:
            // what it says decides which logs are worth downloading. Sorting
            // the downloaded ones into officials, scrims and pugs needs their
            // player lists, so that part happens here.
            if let Err(e) = hl_ingest::etf2l::derive_context(&db, me).await {
                problem(&mut report.problems, "sorting matches into officials, scrims and pugs", &e);
            }
            // Your name and picture for the top bar; a failure keeps the old ones.
            let stage = |what| {
                let _ = emitter.emit(EV_PROGRESS, Progress::Stage { what });
            };
            stage("Refreshing your profile");
            if let Err(e) = hl_ingest::owner::refresh(&db, &sources, me).await {
                tracing::warn!(error = %format!("{e:#}"), "owner profile refresh failed");
            }
            // Which demos.tf demo each log is, for the ones trends.tf never
            // linked -- 30% of them here. Best effort: demos.tf being down
            // costs those links, not the sync.
            stage("Matching demos.tf");
            match hl_ingest::demostf::index(&db, &sources, me).await {
                Ok(f) => {
                    report.demos_tf_linked = f.matched;
                    if f.matched > 0 {
                        tracing::info!(listed = f.listed, matched = f.matched, "demos.tf demos matched to logs");
                    }
                }
                Err(e) => {
                    tracing::warn!(error = %format!("{e:#}"), "demos.tf lookup failed");
                    report.problems.push(format!("demos.tf: {e:#}"));
                }
            }

            // Combined logs whose parts nobody listed (Flashy: the S36 High
            // final, one 116-minute upload): the parts found on logs.tf, a
            // few logs a sync, each searched once.
            stage("Finding combined logs' parts");
            {
                let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
                let since = now - 60 * 86_400;
                let done: std::collections::HashSet<i64> =
                    db.get_setting("parts_searched").await.ok().flatten().map(|s| s.split(',').filter_map(|x| x.parse().ok()).collect()).unwrap_or_default();
                let listed = db.combined_without_parts(since).await;
                let candidates = listed.as_ref().cloned().unwrap_or_default();
                // Only the ids still waiting are kept: one older than the
                // window, or whose parts turned up, is never asked about
                // again, and the list used to grow by every one for good.
                let mut searched: std::collections::HashSet<i64> = done.iter().copied().filter(|l| candidates.contains(l)).collect();
                let (weights, _) = hl_rating::Weights::load(&weights_path);
                for log_id in candidates.iter().copied().filter(|l| !done.contains(l)).take(3) {
                    match hl_ingest::sync::find_parts(&db, &sources, &weights, log_id).await {
                        Ok(f) => {
                            tracing::info!(log_id, candidates = f.candidates, added = f.added, "combined log: parts looked for");
                            report.combined_parts += f.added;
                            // Only when every candidate was looked at: one
                            // logs.tf could not give this time may be the part
                            // that is missing, so it is searched again.
                            if f.failed == 0 {
                                searched.insert(log_id);
                            }
                        }
                        Err(e) => tracing::warn!(log_id, error = %format!("{e:#}"), "combined log: parts not looked for"),
                    }
                }
                // Not written when the list could not be read: an empty one
                // would forget every log already searched.
                if listed.is_ok() {
                    let list: Vec<String> = searched.iter().map(|x| x.to_string()).collect();
                    let _ = db.set_setting("parts_searched", &list.join(",")).await;
                }
            }

            // Q29: every team's season, from ETF2L. Best effort, and a few
            // dozen match pages a sync, so a year fills in over a few syncs.
            stage("Reading ETF2L seasons");
            match hl_ingest::leagues::fetch(&db, &sources, |_, _| {}).await {
                Ok(s) => {
                    tracing::info!(competitions = s.competitions, results = s.results, details = s.details, "ETF2L seasons read");
                    report.etf2l_results = s.results;
                    report.etf2l_details = s.details;
                }
                Err(e) => {
                    tracing::warn!(error = %format!("{e:#}"), "ETF2L seasons could not be read");
                    report.problems.push(format!("ETF2L seasons: {e:#}"));
                }
            }
            // The same for 6v6, for someone who plays it (the 6v6 plan, P2):
            // its seasons' teams, results and lineups, and the rosters that
            // find a 6v6 official trends.tf did not link.
            if db.formats_played().await.is_ok_and(|f| f.contains(&hl_core::GameFormat::Sixes)) {
                // Each 6v6 log's roles (P3): from its own JSON, no request.
                match hl_ingest::roles::refresh(&db, 2000).await {
                    Ok(n) if n > 0 => tracing::info!(logs = n, "6v6 roles worked out"),
                    Ok(_) => {}
                    Err(e) => report.problems.push(format!("6v6 roles: {e:#}")),
                }
                // The 6v6 rating's preview (P6), on the stored 6v6 logs.
                match hl_ingest::sixes_rating::rate_all(&db).await {
                    Ok(n) => tracing::info!(ratings = n, "6v6 preview ratings"),
                    Err(e) => report.problems.push(format!("6v6 ratings: {e:#}")),
                }
                stage("Reading ETF2L's 6v6 seasons");
                match hl_ingest::leagues::fetch_sixes(&db, &sources, hl_ingest::leagues::SEASONS_BACK, hl_ingest::leagues::DETAILS_PER_SYNC / 2, |_, _| {}).await {
                    Ok(s) => {
                        tracing::info!(competitions = s.competitions, results = s.results, details = s.details, "ETF2L 6v6 seasons read");
                        report.etf2l_results += s.results;
                        report.etf2l_details += s.details;
                    }
                    Err(e) => {
                        tracing::warn!(error = %format!("{e:#}"), "ETF2L 6v6 seasons could not be read");
                        report.problems.push(format!("ETF2L 6v6 seasons: {e:#}"));
                    }
                }
            }

            // The league's newest officials (Flashy): everyone's logs of the
            // officials played since the last sync, so the season tables,
            // medals and MVPs keep up between releases. Capped, so a sync
            // never becomes a whole download: what is left waits for the
            // next one, or Settings > League data.
            stage("Updating the league's officials");
            {
                let (weights, _) = hl_rating::Weights::load(&weights_path);
                match hl_ingest::league_sample::catch_up(&db, &sources, &weights, LEAGUE_STEPS_PER_SYNC, LEAGUE_SECS_PER_SYNC, |_, _| {}).await {
                    Ok(c) => {
                        tracing::info!(logs = c.logs, raw = c.raw, rated = c.rated, done = c.done, "league caught up");
                        report.league_logs = c.logs;
                        report.league_rated = c.rated;
                    }
                    Err(e) => {
                        tracing::warn!(error = %format!("{e:#}"), "league catch-up failed");
                        report.problems.push(format!("league officials: {e:#}"));
                    }
                }
            }

            // New logs can link to demos already on disk. This also places
            // every log on the real clock, which the round maps use.
            if let Some(tf) = db.get_config().await?.tf_path {
                stage("Scanning your demos folder");
                match hl_ingest::index_demos(&db, std::path::Path::new(&tf)).await {
                    Ok(s) => {
                        report.demos_linked = s.links;
                        let _ = emitter.emit(EV_DEMOS_INDEXED, &s);
                    }
                    Err(e) => problem(&mut report.problems, "scanning your demos folder", &e),
                }
            }
            // Every round's map, then the rating: kills are valued on their map.
            stage("Resolving each round's map");
            if let Err(e) = hl_ingest::maps::resolve_all(&db).await {
                problem(&mut report.problems, "each round's map", &e);
            }
            if let Err(e) = hl_ingest::fights::derive_all(&db, false, |done, total| {
                let _ = emitter.emit(EV_PROGRESS, Progress::Fights { done, total });
            })
            .await
            {
                problem(&mut report.problems, "fights", &e);
            }
            // Aim from any newly linked demo. Seconds a demo, and a demo the
            // parser cannot read must not fail the whole sync.
            match hl_ingest::aim::derive_all(&db, me, false, |done, total, log_id, what| {
                let _ = emitter.emit(EV_PROGRESS, Progress::ReadingDemos { done, total, log_id, what });
            })
            .await
            {
                Ok(s) => {
                    report.demos_read = s.read;
                    if s.read > 0 {
                        tracing::info!(read = s.read, kills = s.kills, "aim read from demos");
                    }
                }
                Err(e) => {
                    tracing::warn!(error = %format!("{e:#}"), "reading aim from demos failed");
                    report.problems.push(format!("reading demos: {e:#}"));
                }
            }
            anyhow::Ok(summary)
        };
        let result = tokio::select! {
            r = work => r,
            Ok(()) = &mut cancelled => {
                tracing::info!("sync cancelled");
                *cancel_slot.lock().unwrap() = None;
                let _ = app.emit(EV_ERROR, CmdError::new("cancelled", "Sync cancelled."));
                return;
            }
        };
        // From here on there is nothing to cancel: the button has nothing to
        // reach, and `sync_cancel` says so.
        *cancel_slot.lock().unwrap() = None;
        drop(cancelled);

        // Asked for in Settings: a demo that has been read is 80 MB doing
        // nothing. It is swept here, right after the pass, and nowhere else
        // -- this is the only point where "the app has finished with it" is
        // certainly true. Not after a failed sync: the demo pass may not
        // have run.
        if result.is_ok() && db.auto_delete_demos().await.unwrap_or(false) {
            match sweep_read_demos(&db).await {
                Ok(n) => {
                    report.demos_cleaned = n;
                    if n > 0 {
                        tracing::info!(deleted = n, "downloaded demos cleaned up");
                    }
                }
                Err(e) => tracing::warn!(error = %format!("{e:#}"), "demo cleanup failed"),
            }
        }
        // Every sync ends by re-rating: new matches shift the baselines. A
        // sync that failed part-way re-rates too (audit, 12 Nov 2026): the
        // logs it stored before the failure are kept, and were left on the
        // stored baselines until the next sync that got all the way through.
        let rated = hl_ingest::rate_all(&db, Some(me), &weights, |p: Progress| {
            let _ = emitter.emit(EV_PROGRESS, p);
        })
        .await;
        let result = match (result, rated) {
            (Ok(summary), Ok(_)) => Ok(summary),
            (Ok(_), Err(e)) => Err(e),
            (Err(e), rated) => {
                if let Err(r) = rated {
                    tracing::warn!(error = %format!("{r:#}"), "re-rating after a failed sync failed too");
                }
                Err(e)
            }
        };
        report.seconds = began.elapsed().as_secs();
        remember_run(&db, "sync", &result.as_ref().map(|s| (s.fetched, s.failed)).map_err(|e| format!("{e:#}")), &report).await;

        match result {
            Ok(SyncSummary { fetched, failed, stats }) => {
                let _ = app.emit(EV_DONE, Done { kind: "sync", fetched, failed, stats, report: Some(report) });
            }
            Err(e) => {
                let _ = app.emit(EV_ERROR, CmdError::from(e));
            }
        }
    });
    watch_panic(watch_app, handle, Some(state.sync_cancel.clone()));
    Ok(())
}

#[tauri::command]
pub async fn reprocess_start(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    let guard = BusyGuard::acquire(&state.busy)
        .ok_or_else(|| CmdError::new("busy", "A sync is already running."))?;
    let db_path = state.db_path.clone();
    spawn_job(app, &state, guard, "reprocess", true, move |db, emitter| {
        Box::pin(async move {
            // A rebuild rewrites every derived table; keep a copy of what was.
            if let Err(e) = hl_ingest::backup::run(&db, &db_path, false).await {
                tracing::warn!(error = %format!("{e:#}"), "database backup failed");
            }
            hl_ingest::reprocess(&db, |p: Progress| {
                let _ = emitter.emit(EV_PROGRESS, p);
            })
            .await?;
            hl_ingest::kills::rederive_all(&db, |p: Progress| {
                let _ = emitter.emit(EV_PROGRESS, p);
            })
            .await?;
            if let Some(me) = db.get_me().await? {
                let _ = emitter.emit(EV_PROGRESS, Progress::Stage { what: "Reading ETF2L" });
                hl_ingest::etf2l::derive_context(&db, me).await?;
            }
            let _ = emitter.emit(EV_PROGRESS, Progress::Stage { what: "Resolving each round's map" });
            hl_ingest::maps::resolve_all(&db).await?;
            hl_ingest::fights::derive_all(&db, true, |done, total| {
                let _ = emitter.emit(EV_PROGRESS, Progress::Fights { done, total });
            })
            .await?;
            // Every log's player numbers, the league sample's too (audit, 12
            // Nov 2026): they were only ever filled where missing, so a fix to
            // how they are read never reached the season tables of the logs
            // already stored, however many rebuilds ran.
            hl_ingest::logstat::refill_all(&db, |done, total| {
                let _ = emitter.emit(EV_PROGRESS, Progress::PlayerNumbers { done, total });
            })
            .await?;
            anyhow::Ok(())
        })
    });
    Ok(())
}

/// Settings > Data: the rating pass alone (audit, 12 Nov 2026). A rebuild
/// re-reads every log first, which is the long part; after a change to the
/// weights, or to see a new model's numbers, the rating is all that moves.
#[tauri::command]
pub async fn rerate_start(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    let guard = BusyGuard::acquire(&state.busy)
        .ok_or_else(|| CmdError::new("busy", "A sync is already running."))?;
    spawn_job(app, &state, guard, "rerate", true, |_, _| Box::pin(async { anyhow::Ok(()) }));
    Ok(())
}

/// Settings > Demos: every demo on this machine read again for aim, routes
/// and deaths, not only the ones read at an older version. About 16 s a demo,
/// so it says which match it is on, and it stops when asked. The rating
/// reads none of this, so nothing is re-rated after.
#[tauri::command]
pub async fn reread_demos_start(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    let me = state
        .db
        .get_me()
        .await?
        .ok_or_else(|| CmdError::new("missing_config", "Set your SteamID first."))?;
    let guard = BusyGuard::acquire(&state.busy)
        .ok_or_else(|| CmdError::new("busy", "A sync is already running."))?;
    spawn_job(app, &state, guard, "demos", false, move |db, emitter| {
        Box::pin(async move {
            let s = hl_ingest::aim::derive_all(&db, me, true, |done, total, log_id, what| {
                let _ = emitter.emit(EV_PROGRESS, Progress::ReadingDemos { done, total, log_id, what });
            })
            .await?;
            tracing::info!(read = s.read, kills = s.kills, "every demo read again");
            anyhow::Ok(())
        })
    });
    Ok(())
}

type JobFuture = std::pin::Pin<Box<dyn std::future::Future<Output = anyhow::Result<()>> + Send>>;

/// Runs a rebuild-like job in the background: `work`, stoppable from the
/// sync card, then -- when `rate` -- the rating pass, which is not.
///
/// The rating is written in four steps (baselines, scales, ratings, the
/// league's ratings). The rebuild used to be stoppable anywhere, the rating
/// included, so a stop between two of them left the new baselines next to
/// the old ratings (audit, 12 Nov 2026). A sync already kept its re-rating
/// out of reach of the button; the rebuild now does too.
fn spawn_job(
    app: AppHandle,
    state: &AppState,
    guard: BusyGuard,
    kind: &'static str,
    rate: bool,
    work: impl FnOnce(hl_db::Db, AppHandle) -> JobFuture + Send + 'static,
) {
    let db = state.db.clone();
    let weights_path = state.db_path.with_file_name("weights.toml");
    // Stoppable like a sync, through the same `sync_cancel` command: only one
    // of them runs at a time (the busy guard), so one slot serves them all.
    let (cancel, mut cancelled) = tokio::sync::oneshot::channel::<()>();
    *state.sync_cancel.lock().unwrap() = Some(cancel);
    let cancel_slot = state.sync_cancel.clone();
    let watch_slot = state.sync_cancel.clone();
    let startup = state.startup.clone();
    let watch_app = app.clone();
    let handle = tauri::async_runtime::spawn(async move {
        let _guard = guard;
        let _startup = startup.lock().await;
        let began = std::time::Instant::now();
        let result = tokio::select! {
            r = work(db.clone(), app.clone()) => r,
            Ok(()) = &mut cancelled => {
                // What was done so far is stored; the next run brings the rest
                // up to date, and a rebuild's backup is there if it matters.
                tracing::info!(kind, "job cancelled");
                *cancel_slot.lock().unwrap() = None;
                let _ = app.emit(EV_ERROR, CmdError::new("cancelled", "Stopped."));
                return;
            }
        };
        *cancel_slot.lock().unwrap() = None;
        drop(cancelled);
        let result = match result {
            Ok(()) if rate => {
                let (weights, _) = hl_rating::Weights::load(&weights_path);
                let me = db.get_me().await.ok().flatten();
                hl_ingest::rate_all(&db, me, &weights, |p: Progress| {
                    let _ = app.emit(EV_PROGRESS, p);
                })
                .await
                .map(|_| ())
            }
            other => other,
        };
        let report = SyncReport { seconds: began.elapsed().as_secs(), ..SyncReport::default() };
        let outcome = result.as_ref().map(|()| (0, 0)).map_err(|e| format!("{e:#}"));
        remember_run(&db, kind, &outcome, &report).await;
        match result.and(db.index_stats().await) {
            Ok(stats) => {
                let _ = app.emit(EV_DONE, Done { kind, fetched: 0, failed: 0, stats, report: None });
            }
            Err(e) => {
                let _ = app.emit(EV_ERROR, CmdError::from(e));
            }
        }
    });
    watch_panic(watch_app, handle, Some(watch_slot));
}

/// One finished sync or job, for Settings > Diagnostics' history.
#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RunRecord {
    pub kind: String,
    /// Unix seconds, when it finished.
    pub at: i64,
    pub seconds: u64,
    pub fetched: usize,
    pub failed: usize,
    /// Why it stopped, when it failed.
    pub error: Option<String>,
    /// The steps that failed while the rest carried on.
    pub problems: Vec<String>,
}

const RUN_HISTORY_KEY: &str = "run_history";
/// The newest this many are kept.
const RUN_HISTORY_KEEP: usize = 20;

/// Each sync's card used to be the only record of it, gone once dismissed:
/// "drops.tf failed three syncs running" could not be seen anywhere.
async fn remember_run(db: &hl_db::Db, kind: &str, outcome: &Result<(usize, usize), String>, report: &SyncReport) {
    let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
    let (fetched, failed, error) = match outcome {
        Ok((f, x)) => (*f, *x, None),
        Err(e) => (0, 0, Some(e.clone())),
    };
    let record = RunRecord { kind: kind.to_string(), at, seconds: report.seconds, fetched, failed, error, problems: report.problems.clone() };
    let runs = with_run(run_history(db).await, record);
    if let Ok(json) = serde_json::to_string(&runs) {
        if let Err(e) = db.set_setting(RUN_HISTORY_KEY, &json).await {
            tracing::warn!(error = %format!("{e:#}"), "sync history not saved");
        }
    }
}

/// The history with `record` first, the oldest dropped past the cap.
fn with_run(mut runs: Vec<RunRecord>, record: RunRecord) -> Vec<RunRecord> {
    runs.insert(0, record);
    runs.truncate(RUN_HISTORY_KEEP);
    runs
}

async fn run_history(db: &hl_db::Db) -> Vec<RunRecord> {
    db.get_setting(RUN_HISTORY_KEY).await.ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

/// A step that failed while the sync carried on: in the log, and on the card.
fn problem(problems: &mut Vec<String>, what: &str, e: &anyhow::Error) {
    tracing::warn!(error = %format!("{e:#}"), step = what, "sync step failed; carrying on");
    problems.push(format!("{what}: {e:#}"));
}

/// Settings > Diagnostics: what a tester can copy into Discord when
/// something is off (audit, 12 Nov 2026), in one place.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostics {
    pub version: &'static str,
    pub model: &'static str,
    pub data_dir: String,
    /// This run's log file; `None` when it could not be opened.
    pub log_file: Option<String>,
    pub log_dir: String,
    pub stats: IndexStats,
    /// The owner's ratings under each model this database holds, oldest first.
    pub rated: Vec<(String, i64)>,
    pub sources: Vec<hl_db::SourceState>,
    /// The newest syncs, rebuilds and re-rates, newest first.
    pub runs: Vec<RunRecord>,
}

#[tauri::command]
pub async fn get_diagnostics(state: State<'_, AppState>) -> CmdResult<Diagnostics> {
    let data_dir = state.db_path.parent().map(std::path::Path::to_path_buf).unwrap_or_default();
    let rated = match state.db.get_me().await? {
        Some(me) => state.db.rating_versions(me.account_id()).await?,
        None => Vec::new(),
    };
    Ok(Diagnostics {
        version: crate::DISPLAY_VERSION,
        model: hl_rating::MODEL_VERSION,
        data_dir: data_dir.display().to_string(),
        log_file: crate::applog::path().map(|p| p.display().to_string()),
        log_dir: crate::applog::dir(&data_dir).display().to_string(),
        stats: state.db.index_stats().await?,
        rated,
        sources: state.db.sync_states().await?,
        runs: run_history(&state.db).await,
    })
}

/// The last lines of this run's log file, for the Problems page's report.
#[tauri::command]
pub async fn recent_log(lines: Option<usize>) -> CmdResult<String> {
    let lines = lines.unwrap_or(200).min(2000);
    // Copied to be pasted somewhere: no key or SteamID from a URL's query.
    let text = tauri::async_runtime::spawn_blocking(move || crate::applog::recent(lines)).await.unwrap_or_default();
    Ok(text.lines().map(hl_ingest::activity::scrub).collect::<Vec<_>>().join("\n"))
}

/// How the owner's ratings moved from one model to another.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelShift {
    pub before: String,
    pub after: String,
    pub classes: Vec<hl_db::ClassShift>,
    pub games: Vec<hl_db::GameShift>,
}

/// The owner's games under the model before this one and this one (Flashy:
/// "more features tacked on some of the data"). Older ratings are kept when
/// the model changes, so this costs one query. `None` when there is no older
/// model to compare with.
#[tauri::command]
pub async fn get_model_shift(state: State<'_, AppState>) -> CmdResult<Option<ModelShift>> {
    let Some(me) = state.db.get_me().await? else { return Ok(None) };
    let versions = state.db.rating_versions(me.account_id()).await?;
    let after = hl_rating::MODEL_VERSION;
    let now = hl_db::model_number(after);
    let Some((before, _)) = versions.iter().rev().find(|(v, _)| hl_db::model_number(v) < now) else { return Ok(None) };
    let (classes, games) = state.db.model_shift(me.account_id(), before, after, 8).await?;
    if classes.is_empty() {
        return Ok(None);
    }
    Ok(Some(ModelShift { before: before.clone(), after: after.to_string(), classes, games }))
}

/// The current ETF2L 6v6 season's tables (prototype: hl_ingest::sixes).
#[tauri::command]
pub async fn get_sixes_season(state: State<'_, AppState>) -> CmdResult<Option<hl_ingest::sixes::SixesSeason>> {
    Ok(hl_ingest::sixes::current_season(&state.sources).await?)
}

/// A 6v6 log's roles: pocket, roamer, flank and pocket Scout, off-class
/// time (the 6v6 plan, P3).
#[tauri::command]
pub async fn get_match_roles(state: State<'_, AppState>, log_id: i64) -> CmdResult<Vec<hl_db::StoredRole>> {
    Ok(state.db.roles_of_log(log_id).await?)
}

/// A 6v6 log's off-class stints: when, which round, with how many mates
/// off-classing beside (the 6v6 plan, P3).
#[tauri::command]
pub async fn get_match_stints(state: State<'_, AppState>, log_id: i64) -> CmdResult<Vec<hl_ingest::roles::Stint>> {
    Ok(hl_ingest::roles::match_stints(&state.db, log_id).await?)
}

/// A 6v6 log's own numbers by role and the Medics side by side (the 6v6
/// plan, P4).
#[tauri::command]
pub async fn get_sixes_match_stats(state: State<'_, AppState>, log_id: i64) -> CmdResult<Option<hl_ingest::sixes_stats::SixesMatchStats>> {
    Ok(hl_ingest::sixes_stats::of_log(&state.db, log_id).await?)
}

/// The 6v6 preview ratings of one log, or of one player (the 6v6 plan, P6).
#[tauri::command]
pub async fn get_sixes_ratings(state: State<'_, AppState>, log_id: Option<i64>, account_id: Option<u32>) -> CmdResult<Vec<hl_db::SixesRatingRow>> {
    Ok(state.db.sixes_ratings(&hl_ingest::sixes_rating::model_version(), log_id, account_id).await?)
}

/// The owner's 6v6 profile: best games and officials by season (the 6v6 plan, P7).
#[tauri::command]
/// The owner's, or (`account`) anyone's: a 6v6 profile's header and Career
/// (the parity pass) are someone else's too.
pub async fn get_sixes_profile(state: State<'_, AppState>, account: Option<u32>) -> CmdResult<hl_ingest::sixes_rating::SixesProfile> {
    let who = match account {
        Some(a) => a,
        None => state.db.get_me().await?.ok_or_else(|| anyhow::anyhow!("no owner set"))?.account_id(),
    };
    Ok(hl_ingest::sixes_rating::profile(&state.db, who).await?)
}

/// A player's 6v6 numbers in depth, in one role: each season against their
/// division's, each map against the league's (the parity pass). The owner's
/// when `account` is not given.
#[tauri::command]
pub async fn get_sixes_deep(state: State<'_, AppState>, role: String, account: Option<u32>) -> CmdResult<hl_ingest::sixes_deep::SixesDeep> {
    let who = match account {
        Some(a) => a,
        None => state.db.get_me().await?.ok_or_else(|| anyhow::anyhow!("no owner set"))?.account_id(),
    };
    Ok(hl_ingest::sixes_deep::player(&state.db, who, &role).await?)
}

/// One 6v6 season's medals and MVPs by division (the 6v6 plan, P7).
#[tauri::command]
pub async fn get_sixes_honours(state: State<'_, AppState>, season: i64) -> CmdResult<Vec<hl_ingest::sixes_rating::DivisionHonours>> {
    Ok(hl_ingest::sixes_rating::season_honours(&state.db, season).await?)
}

/// Set your own role in one of your 6v6 matches by hand, or (`null`) go back
/// to the worked-out one (the 6v6 plan, question 18: own matches only).
#[tauri::command]
pub async fn set_own_role(state: State<'_, AppState>, log_id: i64, role: Option<String>) -> CmdResult<Vec<hl_db::StoredRole>> {
    let me = state.db.get_me().await?.ok_or_else(|| anyhow::anyhow!("no owner set"))?;
    let role = match role.as_deref() {
        Some(r) => Some(hl_core::Role::parse(r).ok_or_else(|| anyhow::anyhow!("not a role: {r}"))?),
        None => None,
    };
    hl_ingest::roles::set_own_role(&state.db, log_id, me.account_id(), role).await?;
    // The preview follows the corrected role on the next rating pass.
    Ok(state.db.roles_of_log(log_id).await?)
}

/// The 6v6 Players board for one role or off-class (the 6v6 plan, P7).
#[tauri::command]
pub async fn get_sixes_board(state: State<'_, AppState>, role: String) -> CmdResult<Vec<hl_ingest::sixes_rating::BoardRow>> {
    Ok(hl_ingest::sixes_rating::board(&state.db, &role).await?)
}

/// The 6v6 player search: everyone rated in 6v6 or on a 6v6 lineup (audit F1).
#[tauri::command]
pub async fn search_sixes_players(state: State<'_, AppState>, term: String) -> CmdResult<Vec<hl_ingest::sixes_rating::SixesHit>> {
    Ok(hl_ingest::sixes_rating::search(&state.db, &term).await?)
}

/// Where the 6v6 league sample stands (the 6v6 plan, P5).
#[tauri::command]
pub async fn get_sixes_sample(state: State<'_, AppState>) -> CmdResult<hl_ingest::sixes_sample::Status> {
    Ok(hl_ingest::sixes_sample::status(&state.db).await?)
}

/// Start or pause the 6v6 league sample's background download.
#[tauri::command]
pub async fn set_sixes_sample(state: State<'_, AppState>, on: bool) -> CmdResult<hl_ingest::sixes_sample::Status> {
    hl_ingest::sixes_sample::set_enabled(&state.db, on).await?;
    tracing::info!(on, "6v6 league sample switched");
    Ok(hl_ingest::sixes_sample::status(&state.db).await?)
}

/// The current ETF2L 6v6 season's officials by week (the 6v6 plan, P2).
#[tauri::command]
pub async fn get_sixes_matches(state: State<'_, AppState>) -> CmdResult<Option<hl_ingest::sixes::SixesMatches>> {
    Ok(hl_ingest::sixes::season_matches(&state.sources).await?)
}

/// Every class's model as the rating uses it, for the "How ratings work"
/// page: built from the live weights, so the page follows every retune.
#[tauri::command]
pub async fn get_rating_guide(state: State<'_, AppState>) -> CmdResult<hl_rating::guide::ModelGuide> {
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    Ok(hl_rating::guide::guide(&weights))
}

/// "How ratings work" for 6v6: each role's model from the 6v6 weights, and
/// which of its parts are measured yet.
#[tauri::command]
pub async fn get_sixes_rating_guide(state: State<'_, AppState>) -> CmdResult<hl_ingest::sixes_guide::SixesGuide> {
    Ok(hl_ingest::sixes_guide::guide(&state.db).await?)
}

/// Where the league sample stands (Settings).
#[tauri::command]
pub async fn get_league_sample(state: State<'_, AppState>) -> CmdResult<hl_ingest::league_sample::Status> {
    Ok(hl_ingest::league_sample::status(&state.db, &state.sources).await?)
}

/// What the league sample's job is doing right now: the live bar.
#[tauri::command]
pub async fn get_league_activity(state: State<'_, AppState>) -> CmdResult<crate::league::Activity> {
    Ok(crate::league::snapshot(&state.league_activity, &state.sources))
}

/// Switch the league sample's background download on or off.
#[tauri::command]
pub async fn set_league_sample(state: State<'_, AppState>, on: bool) -> CmdResult<()> {
    // Dev builds only, like the downloader itself.
    if !cfg!(debug_assertions) {
        return Ok(());
    }
    Ok(hl_ingest::league_sample::set_enabled(&state.db, on).await?)
}

/// The newest log the owner is in, and whether a sync has seen it yet.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewestLog {
    pub log_id: i64,
    pub source: &'static str,
    pub known: bool,
}

/// What the startup look found: new logs, in a format the owner plays,
/// since the app was last opened, before any sync.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewLogs {
    /// Logs you are in, in a format you play, that are not stored yet.
    pub count: usize,
    pub source: &'static str,
    /// When the app was last opened before now, if it has been.
    pub since: Option<i64>,
}

/// Asked once when the app opens: one small request for your recent logs,
/// and how many in a format you play are new. The window then syncs only
/// when there is something to sync (Flashy). It counted Highlander's alone
/// until 0.14.1: new 6v6 games never started a sync (Depruu).
#[tauri::command]
pub async fn check_new_logs(state: State<'_, AppState>) -> CmdResult<Option<NewLogs>> {
    let Some(me) = state.db.get_me().await? else { return Ok(None) };
    let since = state.db.get_setting("last_opened_at").await?.and_then(|v| v.parse().ok());
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
    state.db.set_setting("last_opened_at", &now.to_string()).await?;
    let (logs, source) = state.sources.recent_logs(&me.to_steamid64(), 30).await?;
    let played = state.db.formats_played().await?;
    let mut count = 0;
    for (id, format) in logs {
        if format.is_some_and(|f| played.contains(&f)) && !state.db.is_indexed(id).await? {
            count += 1;
        }
    }
    Ok(Some(NewLogs { count, source, since }))
}

/// One small request: is there a log newer than what is stored? What the
/// app asks every few seconds after a match, rather than syncing each time.
#[tauri::command]
pub async fn newest_log(state: State<'_, AppState>) -> CmdResult<Option<NewestLog>> {
    let me = state
        .db
        .get_me()
        .await?
        .ok_or_else(|| CmdError::new("missing_config", "Set your SteamID before syncing."))?;
    let Some((log_id, source)) = state.sources.newest_log(&me.to_steamid64()).await? else { return Ok(None) };
    Ok(Some(NewestLog { log_id, source, known: state.db.is_indexed(log_id).await? }))
}

/// Stop the running sync. `false` when there is none to stop (a rebuild is
/// not stopped this way: it rewrites every table and must finish), or when
/// the sync has reached its last steps, which must finish too.
#[tauri::command]
pub async fn sync_cancel(state: State<'_, AppState>) -> CmdResult<bool> {
    Ok(state.sync_cancel.lock().unwrap().take().is_some_and(|tx| tx.send(()).is_ok()))
}

#[tauri::command]
pub async fn sync_busy(state: State<'_, AppState>) -> CmdResult<bool> {
    Ok(state.busy.load(Ordering::Acquire))
}

#[tauri::command]
pub async fn index_stats(state: State<'_, AppState>) -> CmdResult<IndexStats> {
    Ok(state.db.index_stats().await?)
}

// A Tauri command takes its arguments flat, one per field the UI sends.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn list_matches(
    state: State<'_, AppState>,
    format: Option<String>,
    kind: Option<String>,
    from: Option<i64>,
    to: Option<i64>,
    limit: i64,
    offset: i64,
    sort: Option<String>,
    ascending: Option<bool>,
    class: Option<String>,
    map: Option<String>,
    stv_only: Option<bool>,
) -> CmdResult<MatchPage> {
    let me = state.db.get_me().await?;
    let filter = MatchFilter {
        format,
        kind,
        from,
        to,
        sort,
        class,
        map,
        stv_only: stv_only.unwrap_or(false),
        ascending: ascending.unwrap_or(false),
        model_version: hl_rating::MODEL_VERSION.to_string(),
        // Bound the page size so a bad argument cannot pull the whole table.
        limit: limit.clamp(1, 500),
        offset: offset.max(0),
        order_values: None,
    };
    // Class %: DPM or accuracy as a percentile of the class on its map,
    // worked out here and ordered by in SQL.
    let stat = match filter.sort.as_deref() {
        Some("dpm_pct") => Some(hl_ingest::stat_scale::Stat::Dpm),
        Some("acc_pct") => Some(hl_ingest::stat_scale::Stat::Accuracy),
        _ => None,
    };
    let mut filter = filter;
    if let (Some(stat), Some(me)) = (stat, me) {
        let values = hl_ingest::stat_scale::own_percentiles(&state.db, me.account_id(), stat).await?;
        filter.order_values = Some(serde_json::to_string(&values).map_err(anyhow::Error::from)?);
    }
    Ok(state.db.list_matches(me.map(|m| m.account_id()), &filter).await?)
}

/// Everything the match page shows. `None` when the log is not stored yet.
///
/// Weights are re-read on every call, so edits to `weights.toml` show up the
/// next time a match is opened.
#[tauri::command]
pub async fn get_match(state: State<'_, AppState>, log_id: i64) -> CmdResult<Option<hl_ingest::MatchView>> {
    let me = state.db.get_me().await?;
    let (weights, warning) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    let Some(mut detail) = hl_ingest::match_detail(&state.db, log_id, me, &weights).await? else {
        return Ok(None);
    };
    detail.weights_warning = warning;
    Ok(Some(hl_ingest::view_of(&state.db, log_id, detail).await?))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileResponse {
    /// Classes with rated games, most played first: `(class, games)`.
    pub classes: Vec<(String, i64)>,
    pub profile: Option<hl_rating::Profile>,
    /// Kills in context against the players you face, under the same filters.
    pub fights: Option<hl_ingest::seasons::FightsCard>,
    /// What your demos say about your aim under the same filters (PLAN §14),
    /// and over everything read, to compare against.
    pub aim: Option<hl_db::AimTotals>,
    pub life: Option<hl_db::LifeTotals>,
    pub aim_all: Option<hl_db::AimTotals>,
    pub life_all: Option<hl_db::LifeTotals>,
    /// Time played, record, DPM, accuracy: the at-a-glance numbers.
    pub headline: Option<hl_ingest::Headline>,
}

/// The owner's profile on one class, defaulting to their most-rated class.
#[tauri::command]
pub async fn get_profile(
    state: State<'_, AppState>,
    class: Option<String>,
    kind: Option<String>,
    from: Option<i64>,
    to: Option<i64>,
) -> CmdResult<ProfileResponse> {
    let me = state
        .db
        .get_me()
        .await?
        .ok_or_else(|| CmdError::new("missing_config", "Set your SteamID first."))?;
    let classes = hl_ingest::rated_classes(&state.db, me).await?;
    let chosen = match class.or_else(|| classes.first().map(|(c, _)| c.clone())) {
        Some(c) => Some(hl_core::TfClass::parse(&c)?),
        None => None,
    };
    let period = match (from, to) {
        (None, None) => None,
        (f, t) => Some((f.unwrap_or(i64::MIN), t.unwrap_or(i64::MAX))),
    };
    let (profile, fights, headline) = match chosen {
        Some(c) => (
            hl_ingest::load_profile(&state.db, me, c, kind.as_deref(), period).await?,
            hl_ingest::seasons::fights_card(&state.db, me, c, kind.as_deref(), from, to).await?,
            hl_ingest::headline(&state.db, me, c, kind.as_deref(), period).await?,
        ),
        None => (None, None, None),
    };
    // The same filters, over what the demos say (PLAN §14).
    let class_name = chosen.map(|c| c.as_str());
    let scope = hl_db::AimFilter {
        me: me.account_id(),
        log_id: None,
        class: class_name,
        kind: kind.as_deref(),
        from,
        to,
        sixes: false,
    };
    let everything = hl_db::AimFilter { me: me.account_id(), class: class_name, ..Default::default() };
    Ok(ProfileResponse {
        classes,
        profile,
        fights,
        aim: state.db.aim_totals(&scope).await?,
        life: state.db.life_totals(&scope).await?,
        aim_all: state.db.aim_totals(&everything).await?,
        life_all: state.db.life_totals(&everything).await?,
        headline,
    })
}

/// [`ProfileResponse`] for 6v6 (Flashy: "please bring them up to
/// standard"): `classes` holds the roles played, the profile is the same
/// summary by role, and fights in context, aim and lives in the role, as
/// Highlander's in a class (the parity pass; your own page only).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SixesProfileResponse {
    pub classes: Vec<(String, i64)>,
    pub profile: Option<serde_json::Value>,
    pub fights: Option<hl_ingest::seasons::FightsCard>,
    pub aim: Option<hl_db::AimTotals>,
    pub life: Option<hl_db::LifeTotals>,
    pub aim_all: Option<hl_db::AimTotals>,
    pub life_all: Option<hl_db::LifeTotals>,
    pub headline: Option<hl_ingest::Headline>,
}

#[tauri::command]
pub async fn get_profile_sixes(
    state: State<'_, AppState>,
    role: Option<String>,
    kind: Option<String>,
    from: Option<i64>,
    to: Option<i64>,
    account: Option<u32>,
) -> CmdResult<SixesProfileResponse> {
    let me = state
        .db
        .get_me()
        .await?
        .ok_or_else(|| CmdError::new("missing_config", "Set your SteamID first."))?;
    // Someone else (ETF2L › 6v6 › Players): their games in your logs and in
    // the 6v6 league sample.
    let other = account.filter(|a| *a != me.account_id());
    let roles = match other {
        Some(a) => hl_ingest::sixes_profile::player_roles(&state.db, a).await?,
        None => hl_ingest::sixes_profile::roles(&state.db, me).await?,
    };
    let period = match (from, to) {
        (None, None) => None,
        (f, t) => Some((f.unwrap_or(i64::MIN), t.unwrap_or(i64::MAX))),
    };
    let chosen = role.or_else(|| roles.first().map(|(r, _)| r.clone()));
    let (profile, headline) = match (chosen.as_deref(), other) {
        (Some(r), Some(a)) => hl_ingest::sixes_profile::load_player(&state.db, a, r, kind.as_deref(), period).await?,
        (Some(r), None) => hl_ingest::sixes_profile::load(&state.db, me, r, kind.as_deref(), period).await?,
        (None, _) => (None, None),
    };
    // Your own: fights in context from the server logs, aim and lives from
    // the demos, in your 6v6 matches in this role (the 6v6 parity pass;
    // Highlander's Fights & aim tab). Someone else's page has no such tab.
    let (Some(r), None) = (chosen.as_deref(), other) else {
        return Ok(SixesProfileResponse { classes: roles, profile, fights: None, aim: None, life: None, aim_all: None, life_all: None, headline });
    };
    let fights = hl_ingest::seasons::sixes_fights_card(&state.db, me, r, kind.as_deref(), from, to).await?;
    let scope = hl_db::AimFilter { me: me.account_id(), log_id: None, class: Some(r), kind: kind.as_deref(), from, to, sixes: true };
    let everything = hl_db::AimFilter { me: me.account_id(), class: Some(r), sixes: true, ..Default::default() };
    Ok(SixesProfileResponse {
        classes: roles,
        profile,
        fights,
        aim: state.db.aim_totals(&scope).await?,
        life: state.db.life_totals(&scope).await?,
        aim_all: state.db.aim_totals(&everything).await?,
        life_all: state.db.life_totals(&everything).await?,
        headline,
    })
}

/// What the app is doing (Settings › Activity log, the sync card's
/// waterfall): the feed's lines after `since`, every site's requests this
/// run, and whether debug lines are in.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityView {
    pub lines: Vec<hl_ingest::activity::Line>,
    pub sites: Vec<hl_ingest::activity::Site>,
    pub verbose: bool,
}

#[tauri::command]
pub async fn get_activity(since: Option<u64>, limit: Option<usize>) -> CmdResult<ActivityView> {
    Ok(ActivityView {
        lines: hl_ingest::activity::since(since.unwrap_or(0), limit.unwrap_or(hl_ingest::activity::CAP)),
        sites: hl_ingest::activity::sites(),
        verbose: hl_ingest::activity::verbose(),
    })
}

/// Every active ETF2L ban, for the "Banned" tag beside names (Flashy: "we
/// need to add etf2l bans and have them applied if they have them active").
/// Answers from what is stored at once; a list over a day old is read again
/// in the background, one pass at a time.
#[tauri::command]
pub async fn get_etf2l_bans(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Vec<hl_ingest::bans::Ban>> {
    static READING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let (bans, stale) = hl_ingest::bans::active(&state.db).await?;
    if stale && !READING.swap(true, std::sync::atomic::Ordering::SeqCst) {
        let (db, sources) = (state.db.clone(), state.sources.clone());
        tauri::async_runtime::spawn(async move {
            match hl_ingest::bans::refresh(&db, &sources).await {
                // The first answer on a new install was empty and the UI kept
                // it for a quarter of an hour (audit F5): it asks again now.
                Ok(_) => refreshed(&app, "etf2l_bans"),
                Err(e) => tracing::warn!(error = %e, "ETF2L bans could not be read"),
            }
            READING.store(false, std::sync::atomic::Ordering::SeqCst);
        });
    }
    Ok(bans)
}

/// Data a command answered from storage was read again in the background:
/// the UI drops its copy of `what` (a query key) and asks again.
pub const EV_REFRESHED: &str = "data://refreshed";

pub(crate) fn refreshed(app: &AppHandle, what: &str) {
    let _ = app.emit(EV_REFRESHED, what);
}

/// Which of your matches were RGL matches, for their RGL context (Flashy
/// chose "B now": context, not officials). Answers from what is stored at
/// once; over a day old, worked out again in the background, one pass at a
/// time, as gently as every RGL read.
#[tauri::command]
pub async fn get_rgl_own_links(app: AppHandle, state: State<'_, AppState>) -> CmdResult<Vec<hl_ingest::rgl_own::RglLink>> {
    static READING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let (links, stale) = hl_ingest::rgl_own::stored(&state.db).await?;
    if stale && !READING.swap(true, std::sync::atomic::Ordering::SeqCst) {
        if let Some(me) = state.db.get_me().await? {
            let (db, sources) = (state.db.clone(), state.sources.clone());
            tauri::async_runtime::spawn(async move {
                match hl_ingest::rgl_own::refresh(&db, &sources, me).await {
                    Ok(_) => refreshed(&app, "rgl_own_links"),
                    Err(e) => tracing::warn!(error = %e, "RGL matches among your logs could not be worked out"),
                }
                READING.store(false, std::sync::atomic::Ordering::SeqCst);
            });
        } else {
            READING.store(false, std::sync::atomic::Ordering::SeqCst);
        }
    }
    Ok(links)
}

/// Debug lines into the feed too, or not; for this run.
#[tauri::command]
pub async fn set_activity_verbose(on: bool) -> CmdResult<bool> {
    hl_ingest::activity::set_verbose(on);
    tracing::info!(on, "verbose activity log switched");
    Ok(on)
}

/// The demos the app downloaded and still holds (PLAN Q23).
#[tauri::command]
pub async fn downloaded_demos(state: State<'_, AppState>) -> CmdResult<Vec<hl_db::DownloadedDemo>> {
    Ok(state.db.downloaded_demos(hl_ingest::aim::VERSION, hl_ingest::aim::TIMELINE_VERSION).await?)
}

/// What one round of cleanup did.
#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Cleaned {
    pub deleted: usize,
    pub bytes: i64,
    /// Demos left alone because the app has not finished reading them.
    pub skipped: usize,
}

/// Delete downloaded demos to reclaim space (PLAN Q23).
///
/// `only` names one demo; without it every downloaded demo goes. Deleting
/// is safe in the one sense that matters: the row stays, with the demos.tf
/// id on it, so anything removed here can be fetched again. What does not
/// come back on its own is a future pass version's chance to re-read it --
/// so a demo the current pass has *not* finished with is left alone unless
/// `force` says otherwise.
///
/// A POV demo is never touched. Those are the player's own recordings, TF2
/// wrote them, and `downloaded_demos` does not list them.
#[tauri::command]
pub async fn delete_downloaded_demos(
    state: State<'_, AppState>,
    only: Option<i64>,
    force: bool,
) -> CmdResult<Cleaned> {
    let all = state.db.downloaded_demos(hl_ingest::aim::VERSION, hl_ingest::aim::TIMELINE_VERSION).await?;
    let mut out = Cleaned::default();
    for d in all.iter().filter(|d| only.is_none_or(|id| id == d.demo_id)) {
        if !d.read && !force {
            out.skipped += 1;
            continue;
        }
        let Some((path, already)) = state.db.demo_path(d.demo_id).await? else { continue };
        if already {
            continue;
        }
        match std::fs::remove_file(&path) {
            Ok(()) => {}
            // Already gone from disk is the state we wanted; record it.
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(e) => {
                tracing::warn!(path = %path, error = %e, "could not delete demo");
                continue;
            }
        }
        state.db.mark_demo_deleted(d.demo_id).await?;
        out.deleted += 1;
        out.bytes += d.size_bytes;
    }
    Ok(out)
}

/// Copies of the database, newest first, with where they live.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backups {
    pub dir: String,
    pub items: Vec<hl_ingest::backup::Backup>,
}

#[tauri::command]
pub async fn list_backups(state: State<'_, AppState>) -> CmdResult<Backups> {
    Ok(Backups {
        dir: hl_ingest::backup::dir(&state.db_path).to_string_lossy().into_owned(),
        items: hl_ingest::backup::list(&state.db_path),
    })
}

/// The database, its copies and what else lies beside them (Flashy: a
/// tester's folder had reached 14 GB, and nothing in the app said so).
#[tauri::command]
pub async fn get_storage_overview(state: State<'_, AppState>) -> CmdResult<hl_ingest::backup::Overview> {
    Ok(hl_ingest::backup::overview(&state.db_path))
}

/// What the database is made of, by part. Reads the whole file: seconds.
#[tauri::command]
pub async fn get_storage_breakdown(state: State<'_, AppState>) -> CmdResult<Vec<hl_ingest::backup::Part>> {
    Ok(hl_ingest::backup::breakdown(&state.db).await?)
}

/// Delete one copy, or a half-written or set-aside file, the overview lists.
#[tauri::command]
pub async fn delete_backup(state: State<'_, AppState>, path: String) -> CmdResult<u64> {
    Ok(hl_ingest::backup::delete(&state.db_path, &path)?)
}

/// Whether every log ever played is downloaded, rather than the recent years
/// plus every official.
#[tauri::command]
pub async fn all_history(state: State<'_, AppState>) -> CmdResult<bool> {
    Ok(state.db.all_history().await?)
}

/// Turn the full history on or off. Turning it on does not fetch anything by
/// itself: the next sync sees a longer queue.
#[tauri::command]
pub async fn set_all_history(state: State<'_, AppState>, on: bool) -> CmdResult<bool> {
    state.db.set_all_history(on).await?;
    tracing::info!(on, "history policy changed");
    Ok(on)
}

/// Whether a downloaded demo is deleted once it has been read (PLAN Q23).
#[tauri::command]
pub async fn auto_delete_demos(state: State<'_, AppState>) -> CmdResult<bool> {
    Ok(state.db.auto_delete_demos().await?)
}

#[tauri::command]
pub async fn set_auto_delete_demos(state: State<'_, AppState>, on: bool) -> CmdResult<bool> {
    state.db.set_auto_delete_demos(on).await?;
    tracing::info!(on, "demo cleanup policy changed");
    Ok(on)
}

/// The formats the owner plays, and whether this build has 6v6 at all (the
/// 6v6 plan, P0: 6v6 stays hidden in release builds until its rating ships).
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormatsPlayed {
    pub formats: Vec<hl_core::GameFormat>,
    pub sixes_enabled: bool,
}

#[tauri::command]
pub async fn formats_played(state: State<'_, AppState>) -> CmdResult<FormatsPlayed> {
    Ok(FormatsPlayed { formats: state.db.formats_played().await?, sixes_enabled: hl_core::format::SIXES_ENABLED })
}

#[tauri::command]
pub async fn set_formats_played(state: State<'_, AppState>, formats: Vec<hl_core::GameFormat>) -> CmdResult<FormatsPlayed> {
    let formats = state.db.set_formats_played(&formats).await?;
    tracing::info!(?formats, "formats played changed");
    Ok(FormatsPlayed { formats, sixes_enabled: hl_core::format::SIXES_ENABLED })
}

/// Delete every downloaded demo the pass has finished with.
///
/// Shared by the sweep after a sync and by the Settings button, so "has
/// been read" means the same thing in both. A demo still needed is left,
/// and so is every POV demo -- `downloaded_demos` only lists files the app
/// fetched and can fetch again.
async fn sweep_read_demos(db: &hl_db::Db) -> anyhow::Result<usize> {
    let mut n = 0;
    // A mass import the owner chose to keep (Q69) is not swept.
    let kept: std::collections::HashSet<i64> = db.kept_mass_demo_ids().await?.into_iter().collect();
    for d in db.downloaded_demos(hl_ingest::aim::VERSION, hl_ingest::aim::TIMELINE_VERSION).await? {
        if !d.read || kept.contains(&d.demo_id) {
            continue;
        }
        let Some((path, already)) = db.demo_path(d.demo_id).await? else { continue };
        if already {
            continue;
        }
        // Already gone from disk is the state we were aiming for.
        if let Err(e) = std::fs::remove_file(&path) {
            if e.kind() != std::io::ErrorKind::NotFound {
                tracing::warn!(path = %path, error = %e, "could not delete demo");
                continue;
            }
        }
        db.mark_demo_deleted(d.demo_id).await?;
        n += 1;
    }
    Ok(n)
}

/// Copy the database now, whatever the last copy's age.
#[tauri::command]
pub async fn backup_now(state: State<'_, AppState>) -> CmdResult<Option<hl_ingest::backup::Backup>> {
    Ok(hl_ingest::backup::run(&state.db, &state.db_path, true).await?)
}

/// Write a copy of the database wherever the person chose.
///
/// The automatic copies live beside the database and the uninstaller can
/// take them with it, so the advice has always been to keep one elsewhere.
/// This is how. The path comes from the file dialog in the window.
#[tauri::command]
pub async fn save_backup_as(state: State<'_, AppState>, path: String) -> CmdResult<hl_ingest::backup::Backup> {
    Ok(hl_ingest::backup::save_as(&state.db, std::path::Path::new(&path)).await?)
}

/// Your name and profile picture, as stored.
#[tauri::command]
pub async fn get_owner(state: State<'_, AppState>) -> CmdResult<Option<hl_ingest::owner::Owner>> {
    match state.db.get_me().await? {
        Some(me) => Ok(Some(hl_ingest::owner::load(&state.db, me).await?)),
        None => Ok(None),
    }
}

/// Seasons from your officials, newest first.
#[tauri::command]
/// `format` "sixes": 6v6's seasons (the parity pass); else Highlander's.
pub async fn list_seasons(state: State<'_, AppState>, format: Option<String>) -> CmdResult<Vec<hl_ingest::seasons::Season>> {
    if format.as_deref() == Some("sixes") {
        return Ok(hl_ingest::seasons::list_sixes(&state.db).await?);
    }
    Ok(hl_ingest::seasons::list(&state.db).await?)
}

/// One class, season by season.
#[tauri::command]
pub async fn get_seasons(state: State<'_, AppState>, class: String) -> CmdResult<hl_ingest::seasons::SeasonsView> {
    let me = state
        .db
        .get_me()
        .await?
        .ok_or_else(|| CmdError::new("missing_config", "Set your SteamID first."))?;
    Ok(hl_ingest::seasons::by_season(&state.db, me, hl_core::TfClass::parse(&class)?).await?)
}

// ---- teammates and context ---------------------------------------------------

/// Your ETF2L teams and regular teammates. `all` includes pugs.
#[tauri::command]
pub async fn get_teammates(state: State<'_, AppState>, all: bool, sixes: Option<bool>) -> CmdResult<hl_ingest::teammates::Teammates> {
    let me = state
        .db
        .get_me()
        .await?
        .ok_or_else(|| CmdError::new("missing_config", "Set your SteamID first."))?;
    let scope = if all { hl_ingest::teammates::Scope::All } else { hl_ingest::teammates::Scope::Team };
    Ok(hl_ingest::teammates::load_format(&state.db, me, scope, sixes.unwrap_or(false)).await?)
}

/// The analysis views for one match, built from its raw log. `None` without one.
#[tauri::command]
pub async fn get_match_analysis(
    state: State<'_, AppState>,
    log_id: i64,
) -> CmdResult<Option<hl_ingest::analysis::Analysis>> {
    let me = state.db.get_me().await?;
    Ok(hl_ingest::analysis::load(&state.db, log_id, me).await?)
}

/// What the demo says about one player's aim in one match (PLAN §14): every
/// kill it could answer for, and the averages over them. Empty without a demo.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AimResponse {
    /// Whose aim this is. The owner's unless the caller asked for someone
    /// else, so the cards can never be captioned with the wrong name.
    pub player: u32,
    /// The match has an STV demo. Only an STV carries all eighteen players'
    /// angles, so it is the difference between "nothing for this player" and
    /// "nothing for anyone but you" — and the UI has to say which.
    pub stv: bool,
    pub kills: Vec<hl_db::AimRow>,
    pub deaths: Vec<hl_db::DeathRow>,
    pub totals: Option<hl_db::AimTotals>,
    pub life: Option<hl_db::LifeTotals>,
    /// The same averages over every match with a demo, to compare against.
    pub career: Option<hl_db::AimTotals>,
    pub career_life: Option<hl_db::LifeTotals>,
}

/// Q44, Q45: every player's ping and every Pyro's reflects, from the match's
/// kept demo timelines. `None` when it has none to read.
#[tauri::command]
pub async fn get_demo_stats(state: State<'_, AppState>, log_id: i64) -> CmdResult<Option<hl_ingest::demostats::DemoStats>> {
    Ok(hl_ingest::demostats::for_log(&state.db, log_id).await?)
}

/// Q27: hits on fully cloaked Spies, from the match's kept STV timelines.
/// `None` when it has none to read.
#[tauri::command]
pub async fn get_spychecks(state: State<'_, AppState>, log_id: i64) -> CmdResult<Option<hl_ingest::spy::SpyReport>> {
    Ok(hl_ingest::spy::for_log(&state.db, log_id).await?)
}

/// Q11: the cart in a numbers advantage, from the match's kept STV
/// timelines. `None` for a match with no cart to read.
#[tauri::command]
pub async fn get_cart(state: State<'_, AppState>, log_id: i64, map: Option<String>) -> CmdResult<Option<hl_ingest::cart::CartView>> {
    let data = data_folder(&state);
    Ok(hl_ingest::cart::for_log(&state.db, log_id, map.as_deref().map(|m| (data.as_path(), m))).await?)
}

#[tauri::command]
pub async fn get_aim(
    state: State<'_, AppState>,
    log_id: i64,
    player: Option<u32>,
) -> CmdResult<AimResponse> {
    let me = state.db.get_me().await?.map_or(0, |m| m.account_id());
    // No player named, or a zero from a page that has not resolved one yet,
    // means the owner: the same answer this command always gave.
    let who = player.filter(|p| *p != 0).unwrap_or(me);
    let this = hl_db::AimFilter { me: who, log_id: Some(log_id), ..Default::default() };
    let all = hl_db::AimFilter { me: who, ..Default::default() };
    Ok(AimResponse {
        player: who,
        stv: state.db.demos_for_log(log_id).await?.iter().any(|d| d.kind == "stv"),
        kills: state.db.aim_for_log(log_id, who).await?,
        deaths: state.db.deaths_for_log(log_id, who).await?,
        totals: state.db.aim_totals(&this).await?,
        life: state.db.life_totals(&this).await?,
        career: state.db.aim_totals(&all).await?,
        career_life: state.db.life_totals(&all).await?,
    })
}

/// What the match list's filters can offer: the classes and maps you have
/// actually played, most played first.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayedFilters {
    pub classes: Vec<(String, i64)>,
    pub maps: Vec<(String, i64)>,
}

/// Counted under the list's own filters (Q59): the same query the list
/// sends, its paging and sort unused.
#[tauri::command]
pub async fn played_filters(
    state: State<'_, AppState>,
    format: Option<String>,
    kind: Option<String>,
    from: Option<i64>,
    to: Option<i64>,
    class: Option<String>,
    map: Option<String>,
    stv_only: Option<bool>,
) -> CmdResult<PlayedFilters> {
    let Some(me) = state.db.get_me().await? else {
        return Ok(PlayedFilters { classes: Vec::new(), maps: Vec::new() });
    };
    let filter = MatchFilter { format, kind, from, to, class, map, stv_only: stv_only.unwrap_or(false), ..Default::default() };
    let (classes, maps) = state.db.played_classes_and_maps(me.account_id(), &filter).await?;
    Ok(PlayedFilters { classes, maps })
}

/// The scoreboards of the logs a combined log was built from. A part with no
/// stored data comes back without one; `fetch_part` gets it.
#[tauri::command]
pub async fn get_parts(state: State<'_, AppState>, log_id: i64) -> CmdResult<Vec<hl_ingest::parts::PartScore>> {
    let me = state.db.get_me().await?;
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    Ok(hl_ingest::parts::scores(&state.db, log_id, me, &weights).await?)
}

/// Fetch one part's log from logs.tf and score it.
#[tauri::command]
pub async fn fetch_part(state: State<'_, AppState>, part_id: i64) -> CmdResult<Option<hl_ingest::MatchView>> {
    let me = state.db.get_me().await?;
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    Ok(hl_ingest::parts::fetch(&state.db, &state.sources, part_id, me, &weights).await?)
}

/// Where you walked in one match, one route per life (PLAN §14). Empty
/// without a demo for it.
/// Every sentry, dispenser and teleporter a match's demos saw (Emiel).
#[tauri::command]
pub async fn get_buildings(state: State<'_, AppState>, log_id: i64) -> CmdResult<Vec<hl_ingest::buildings::Building>> {
    Ok(hl_ingest::buildings::for_log(&state.db, log_id).await?)
}

#[tauri::command]
pub async fn get_paths(state: State<'_, AppState>, log_id: i64) -> CmdResult<Vec<hl_db::PathRow>> {
    Ok(state.db.paths_for_log(log_id).await?)
}

/// A map's outline from every stored kill on it, plus your own kill and death
/// spots across all your matches there. `None` with too few kills.
#[tauri::command]
pub async fn get_map_view(state: State<'_, AppState>, map: String) -> CmdResult<Option<hl_ingest::mapview::MapView>> {
    let me = state.db.get_me().await?;
    Ok(hl_ingest::mapview::load(&state.db, &map, me).await?)
}

/// The overview image for a map: the player's own from the app's `overviews`
/// folder, else the built-in one, when its placement is known. `None`
/// otherwise: the kill map then draws the outline from kills.
#[tauri::command]
pub async fn get_map_overview(state: State<'_, AppState>, map: String) -> CmdResult<Option<hl_ingest::overview::Overview>> {
    let dir = state.db_path.with_file_name("overviews");
    if let Some(o) = hl_ingest::overview::load(&dir, &map)? {
        return Ok(Some(o));
    }
    // No image for it: one drawn from the player's own map file, if TF2 has
    // it (made once, a second or two, then kept).
    let Ok(tf) = tf_path(&state).await else { return Ok(None) };
    let made = tokio::task::spawn_blocking(move || -> anyhow::Result<Option<hl_ingest::overview::Overview>> {
        let Some((geo, png)) = hl_ingest::mapgeo::load(&tf, &dir, &map)? else { return Ok(None) };
        Ok(Some(hl_ingest::overview::Overview {
            map_base: hl_core::maps::map_base(&map),
            min_x: geo.min_x,
            max_y: geo.max_y,
            size: geo.size,
            aspect: geo.aspect,
            image: hl_ingest::mapgeo::data_url(&png)?,
            source: "your map file",
        }))
    })
    .await
    .map_err(|e| anyhow::anyhow!("{e}"))?;
    match made {
        Ok(o) => Ok(o),
        Err(e) => {
            tracing::warn!(error = %format!("{e:#}"), "drawing a map from its file failed");
            Ok(None)
        }
    }
}

/// What a map's own file says about it (control points, capture zones,
/// spawn rooms, the payload track), when TF2 has the file.
#[tauri::command]
pub async fn get_map_geo(state: State<'_, AppState>, map: String) -> CmdResult<Option<hl_ingest::mapgeo::MapGeo>> {
    let dir = state.db_path.with_file_name("overviews");
    let Ok(tf) = tf_path(&state).await else { return Ok(None) };
    let got = tokio::task::spawn_blocking(move || hl_ingest::mapgeo::load(&tf, &dir, &map)).await.map_err(|e| anyhow::anyhow!("{e}"))?;
    match got {
        Ok(g) => Ok(g.map(|(geo, _)| geo)),
        Err(e) => {
            tracing::warn!(error = %format!("{e:#}"), "reading a map file failed");
            Ok(None)
        }
    }
}

#[tauri::command]
pub async fn rawlog_stats(state: State<'_, AppState>) -> CmdResult<hl_db::RawlogStats> {
    Ok(state.db.rawlog_stats().await?)
}

/// The tournaments the owner played, with the stretch of the match list
/// each heads (Flashy: tournament dividers in the match list).
#[tauri::command]
pub async fn my_tournaments(state: State<'_, AppState>) -> CmdResult<Vec<hl_ingest::tournaments::Tournament>> {
    Ok(hl_ingest::tournaments::mine(&state.db).await?)
}

#[tauri::command]
pub async fn context_counts(state: State<'_, AppState>) -> CmdResult<hl_db::ContextCounts> {
    Ok(state.db.context_counts(hl_ingest::etf2l::PLAYER_KEY).await?)
}

// ---- demos -----------------------------------------------------------------

const EV_DEMOS_INDEXED: &str = "demos://indexed";
const EV_STV_PROGRESS: &str = "stv://progress";
const EV_STV_DONE: &str = "stv://done";
const EV_STV_ERROR: &str = "stv://error";
const EV_STV_QUEUED: &str = "stv://queued";
/// What happens between the last byte and "ready": linking, reading, keeping.
const EV_STV_STAGE: &str = "stv://stage";

pub(crate) async fn tf_path(state: &AppState) -> CmdResult<std::path::PathBuf> {
    let tf = state
        .db
        .get_config()
        .await?
        .tf_path
        .ok_or_else(|| CmdError::new("missing_config", "Set your TF2 folder first."))?;
    Ok(std::path::PathBuf::from(tf))
}

/// Rescan the TF2 folder for demos and relink them. Header reads only, so
/// this is quick (~0.6 s for 100 demos) and safe to run on every sync.
#[tauri::command]
pub async fn scan_demos(app: AppHandle, state: State<'_, AppState>) -> CmdResult<hl_ingest::DemoIndexSummary> {
    // A sync indexes the folder itself; scanning at the same time rewrites
    // the same links. Nothing to report then, which is not an error.
    let Some(_guard) = BusyGuard::acquire(&state.busy) else { return Ok(Default::default()) };
    let tf = tf_path(&state).await?;
    let summary = hl_ingest::index_demos(&state.db, &tf).await?;
    let _ = app.emit(EV_DEMOS_INDEXED, &summary);
    Ok(summary)
}

/// Your other demo folders (Flashy): an archive, demoreviews.
#[tauri::command]
pub async fn get_demo_folders(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    Ok(hl_ingest::extra_demo_dirs(&state.db).await?)
}

/// Keep these as your other demo folders, then rescan: every demo in them,
/// subfolders included, is matched to its log like those in `tf/demos`.
#[tauri::command]
pub async fn set_demo_folders(app: AppHandle, state: State<'_, AppState>, folders: Vec<String>) -> CmdResult<hl_ingest::DemoIndexSummary> {
    let mut keep: Vec<String> = Vec::new();
    for f in folders.into_iter().map(|f| f.trim().to_string()).filter(|f| !f.is_empty()) {
        if !std::path::Path::new(&f).is_dir() {
            return Err(CmdError::new("not_found", format!("{f} is not a folder.")));
        }
        if !keep.contains(&f) {
            keep.push(f);
        }
    }
    hl_ingest::set_extra_demo_dirs(&state.db, &keep).await?;
    let tf = tf_path(&state).await?;
    let summary = hl_ingest::index_demos(&state.db, &tf).await?;
    let _ = app.emit(EV_DEMOS_INDEXED, &summary);
    Ok(summary)
}

#[tauri::command]
pub async fn demo_stats(state: State<'_, AppState>) -> CmdResult<hl_db::DemoStats> {
    Ok(state.db.demo_stats().await?)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct StvProgress {
    log_id: i64,
    bytes: u64,
    total: Option<u64>,
}

/// One step after the download, for the card's step list. `step` is
/// "linking", "reading", "keeping" or "saving"; the rest only where they
/// mean something.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct StvStage {
    log_id: i64,
    step: &'static str,
    demo: Option<usize>,
    of: Option<usize>,
    kind: Option<String>,
    pct: Option<u8>,
}

impl StvStage {
    fn linking(log_id: i64) -> Self {
        StvStage { log_id, step: "linking", demo: None, of: None, kind: None, pct: None }
    }

    fn from_read(log_id: i64, s: hl_ingest::aim::ReadStep) -> Self {
        use hl_ingest::aim::ReadStep;
        match s {
            ReadStep::Reading { demo, of, kind, pct } => {
                StvStage { log_id, step: "reading", demo: Some(demo), of: Some(of), kind: Some(kind), pct: Some(pct) }
            }
            ReadStep::Keeping { demo, of } => {
                StvStage { log_id, step: "keeping", demo: Some(demo), of: Some(of), kind: None, pct: None }
            }
            ReadStep::Saving => StvStage { log_id, step: "saving", demo: None, of: None, kind: None, pct: None },
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct StvError {
    log_id: i64,
    #[serde(flatten)]
    error: CmdError,
}

/// Where a download is in the queue. 0 is "running now".
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct StvQueued {
    log_id: i64,
    position: usize,
}

/// Demo downloads waiting their turn.
///
/// One at a time is deliberate: a SourceTV demo is a hundred megabytes and
/// the download is followed by parsing it, so two at once would be slower
/// than two in a row and much heavier on demos.tf. What was wrong was the
/// *refusal* -- a second request was answered with "a demo download is
/// already running" and dropped on the floor, while the window had already
/// drawn a card for it. It sat at "0 MB so far" until the user cancelled and
/// started it again, by which time the first had finished. Reported by
/// Gilaric, September 2026.
///
/// Now the second request waits. The queue is the order they were asked for,
/// the head is the one downloading, and everyone is told where they are.
#[derive(Default)]
pub struct DemoQueue {
    waiting: std::sync::Mutex<Vec<i64>>,
}

impl DemoQueue {
    /// Join the queue. `None` if this match is already in it -- clicking
    /// twice is not two downloads.
    fn join(&self, log_id: i64) -> Option<usize> {
        let mut q = self.waiting.lock().ok()?;
        if q.contains(&log_id) {
            return None;
        }
        q.push(log_id);
        Some(q.len() - 1)
    }

    /// Leave, wherever in the queue it was. `true` if it was still there.
    fn leave(&self, log_id: i64) -> bool {
        let Ok(mut q) = self.waiting.lock() else { return false };
        let before = q.len();
        q.retain(|x| *x != log_id);
        q.len() != before
    }

    fn contains(&self, log_id: i64) -> bool {
        self.waiting.lock().map(|q| q.contains(&log_id)).unwrap_or(false)
    }

    /// The queue as it stands, to tell everyone their new position.
    fn positions(&self) -> Vec<i64> {
        self.waiting.lock().map(|q| q.clone()).unwrap_or_default()
    }
}

/// Tell every waiting download where it now is.
fn announce(app: &AppHandle, queue: &DemoQueue) {
    for (position, log_id) in queue.positions().into_iter().enumerate() {
        let _ = app.emit(EV_STV_QUEUED, StvQueued { log_id, position });
    }
}

/// Download the demos.tf STV demo for a match in the background, then index
/// and link it. Progress streams on `stv://progress`.
/// Link a freshly downloaded demo to its match and read it, saying which
/// step it is on: this is the half-minute after the bar reaches 100%, and it
/// used to pass in silence.
async fn index_and_read(app: &AppHandle, db: &hl_db::Db, tf: &std::path::Path, log_id: i64) -> anyhow::Result<()> {
    let _ = app.emit(EV_STV_STAGE, StvStage::linking(log_id));
    hl_ingest::index_demos(db, tf).await?;
    if let Some(me) = db.get_me().await? {
        let emitter = app.clone();
        let routes = hl_ingest::aim::derive_log_with(db, me, log_id, &mut |s| {
            let _ = emitter.emit(EV_STV_STAGE, StvStage::from_read(log_id, s));
        })
        .await?;
        tracing::info!(log_id, routes, "STV demo read");
    }
    Ok(())
}

#[tauri::command]
pub async fn fetch_stv(app: AppHandle, state: State<'_, AppState>, log_id: i64) -> CmdResult<()> {
    // Joining the queue always succeeds; the wait happens in the task. The
    // one thing refused is asking twice for the same match.
    let Some(position) = state.demo_queue.join(log_id) else {
        return Ok(());
    };
    let tf = match tf_path(&state).await {
        Ok(tf) => tf,
        Err(e) => {
            state.demo_queue.leave(log_id);
            return Err(e);
        }
    };
    let db = state.db.clone();
    let sources = state.sources.clone();
    let queue = state.demo_queue.clone();
    let turn = state.demo_turn.clone();
    let _ = app.emit(EV_STV_QUEUED, StvQueued { log_id, position });

    tauri::async_runtime::spawn(async move {
        // Wait for the one in front, however it ends: the permit comes back
        // when the guard is dropped, panic or not.
        let Ok(_permit) = turn.acquire().await else { return };
        // Cancelled while it waited: nothing to do, and no event -- the card
        // is already gone.
        if !queue.contains(log_id) {
            return;
        }
        let emitter = app.clone();
        // Progress events at most every ~1%, not per network chunk.
        let mut last_pct = u64::MAX;
        let result = hl_ingest::fetch_stv(&db, &sources, &tf, log_id, |bytes, total| {
            let pct = total.map(|t| bytes * 100 / t.max(1)).unwrap_or(bytes / 1_000_000);
            if pct != last_pct {
                last_pct = pct;
                let _ = emitter.emit(EV_STV_PROGRESS, StvProgress { log_id, bytes, total });
            }
        })
        .await;
        match result {
            Ok(done) => {
                // The file is on disk; link it, then read it, so the match
                // page has everyone's movement by the time the event lands.
                if let Err(e) = index_and_read(&app, &db, &tf, log_id).await {
                    tracing::warn!(log_id, error = %format!("{e:#}"), "reading the new STV demo failed");
                }
                queue.leave(log_id);
                let _ = app.emit(EV_STV_DONE, done);
            }
            Err(e) => {
                queue.leave(log_id);
                let _ = app.emit(EV_STV_ERROR, StvError { log_id, error: CmdError::from(e) });
            }
        }
        announce(&app, &queue);
    });
    Ok(())
}

/// Drop a download that has not started yet.
///
/// Dismissing a queued card used to hide it and leave the download queued,
/// so it started later for no reason anyone could see. One already running
/// is left alone: the file is half on disk, and stopping it cleanly is a
/// bigger change than this.
#[tauri::command]
pub async fn cancel_stv(app: AppHandle, state: State<'_, AppState>, log_id: i64) -> CmdResult<bool> {
    if state.demo_queue.positions().first() == Some(&log_id) {
        return Ok(false);
    }
    let dropped = state.demo_queue.leave(log_id);
    if dropped {
        announce(&app, &state.demo_queue);
    }
    Ok(dropped)
}

// ---- logs that would not import ---------------------------------------------

/// Every log the sync gave up on, with why.
///
/// The sync has always counted them ("2 failed; next sync retries them") and
/// never said which, so the only way to find out was to read the log file.
#[tauri::command]
pub async fn failed_logs(state: State<'_, AppState>) -> CmdResult<Vec<hl_db::FailedLog>> {
    Ok(state.db.failed_logs().await?)
}

/// Forget a log's failures so the next sync tries it again. With no `log_id`,
/// forget all of them.
#[tauri::command]
pub async fn retry_failed(state: State<'_, AppState>, log_id: Option<i64>) -> CmdResult<u64> {
    match log_id {
        Some(id) => {
            state.db.clear_fetch_error(id).await?;
            Ok(1)
        }
        None => Ok(state.db.clear_all_fetch_errors().await?),
    }
}

/// Fetch one log now, by id or by a logs.tf link.
///
/// This ignores the queue and the attempt count on purpose: a log that has
/// failed three times, or that no index ever listed, is the whole reason this
/// exists. Runs in the foreground — it is one log, and the person is watching.
#[tauri::command]
pub async fn import_log(state: State<'_, AppState>, text: String) -> CmdResult<hl_ingest::Imported> {
    let _guard = BusyGuard::acquire(&state.busy).ok_or_else(|| CmdError::new("busy", "A sync is running; add the log when it has finished."))?;
    let log_id = hl_ingest::parse_log_id(&text).ok_or_else(|| {
        CmdError::new("bad_input", "That is not a log id or a logs.tf link.")
    })?;
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    Ok(hl_ingest::import_log(&state.db, &state.sources, &weights, log_id).await?)
}

pub(crate) fn data_folder(state: &AppState) -> std::path::PathBuf {
    state.db_path.parent().map(|p| p.to_path_buf()).unwrap_or_default()
}

/// Q28: a map's callouts -- the owner's copy, else the built-in seed.
#[tauri::command]
pub async fn get_callouts(state: State<'_, AppState>, map: String) -> CmdResult<hl_ingest::callouts::CalloutFile> {
    Ok(hl_ingest::callouts::load(&data_folder(&state), &map)?)
}

/// Q28: save the owner's copy of a map's callouts.
#[tauri::command]
pub async fn save_callouts(state: State<'_, AppState>, map: String, file: hl_ingest::callouts::CalloutFile) -> CmdResult<hl_ingest::callouts::CalloutFile> {
    Ok(hl_ingest::callouts::save(&data_folder(&state), &map, &file)?)
}

/// Q28: drop the owner's copy and go back to the built-in callouts.
#[tauri::command]
pub async fn reset_callouts(state: State<'_, AppState>, map: String) -> CmdResult<hl_ingest::callouts::CalloutFile> {
    Ok(hl_ingest::callouts::reset(&data_folder(&state), &map)?)
}

/// Q30: the maps a player can pick when saying which map rounds were on.
#[tauri::command]
pub async fn known_maps(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    Ok(hl_ingest::maps::known_maps(&state.db).await?)
}

/// Q30: "this was on ___" for rounds nothing else could place, or `None`
/// to take it back.
#[tauri::command]
pub async fn set_round_map(state: State<'_, AppState>, log_id: i64, rounds: Vec<i64>, map: Option<String>) -> CmdResult<()> {
    // It rewrites rounds that a running sync is also resolving.
    let _guard = BusyGuard::acquire(&state.busy).ok_or_else(|| CmdError::new("busy", "A sync is running; set the map when it has finished."))?;
    Ok(hl_ingest::maps::set_round_map(&state.db, log_id, &rounds, map.as_deref()).await?)
}

/// Q31: every map the app knows, for the Maps section in Settings.
#[tauri::command]
pub async fn maps_overview(state: State<'_, AppState>) -> CmdResult<hl_ingest::mapsettings::MapsOverview> {
    Ok(hl_ingest::mapsettings::list(&state.db, &data_folder(&state)).await?)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewImage {
    image: String,
    aspect: f64,
    placement: Option<hl_ingest::overview::Placement>,
}

/// Q31: a map's image and where it sits now, placed or not, for lining up.
#[tauri::command]
pub async fn overview_image(state: State<'_, AppState>, map: String) -> CmdResult<Option<OverviewImage>> {
    let dir = state.db_path.with_file_name("overviews");
    let base = hl_core::maps::map_base(&map);
    Ok(hl_ingest::overview::image(&dir, &map)?.map(|(image, aspect)| OverviewImage {
        image,
        aspect,
        placement: hl_ingest::overview::placement_for(&dir, &base),
    }))
}

/// Q31: put the player's own top-down image in for a map.
#[tauri::command]
pub async fn import_overview(state: State<'_, AppState>, map: String, path: String) -> CmdResult<()> {
    let dir = state.db_path.with_file_name("overviews");
    Ok(hl_ingest::overview::import(&dir, &map, std::path::Path::new(&path))?)
}

/// Q31: save where the player lined the image up.
#[tauri::command]
pub async fn save_overview_placement(state: State<'_, AppState>, map: String, placement: hl_ingest::overview::Placement) -> CmdResult<()> {
    let dir = state.db_path.with_file_name("overviews");
    Ok(hl_ingest::overview::save_placement(&dir, &map, placement)?)
}

/// Q31: back to the built-in image and placement.
#[tauri::command]
pub async fn remove_overview(state: State<'_, AppState>, map: String) -> CmdResult<()> {
    let dir = state.db_path.with_file_name("overviews");
    Ok(hl_ingest::overview::remove(&dir, &map)?)
}

/// Q32: write a map's callouts to a preset file.
#[tauri::command]
pub async fn export_callouts(state: State<'_, AppState>, map: String, path: String) -> CmdResult<()> {
    Ok(hl_ingest::callouts::export(&data_folder(&state), &map, std::path::Path::new(&path))?)
}

/// Q32: what importing a preset would do. With no map, the file's own.
#[tauri::command]
pub async fn inspect_callouts(state: State<'_, AppState>, map: Option<String>, path: String) -> CmdResult<hl_ingest::callouts::PresetCheck> {
    Ok(hl_ingest::callouts::inspect(&data_folder(&state), map.as_deref(), std::path::Path::new(&path))?)
}

/// Q32: import a preset as the player's own callouts, keeping one Undo.
#[tauri::command]
pub async fn import_callouts(state: State<'_, AppState>, map: String, path: String, any_map: bool) -> CmdResult<hl_ingest::callouts::CalloutFile> {
    Ok(hl_ingest::callouts::import(&data_folder(&state), &map, std::path::Path::new(&path), any_map)?)
}

/// Q32: take the last import back.
#[tauri::command]
pub async fn undo_callouts(state: State<'_, AppState>, map: String) -> CmdResult<hl_ingest::callouts::CalloutFile> {
    Ok(hl_ingest::callouts::undo(&data_folder(&state), &map)?)
}

/// Q28: where each player spent their time, by callout, from the STV.
#[tauri::command]
pub async fn get_positions(state: State<'_, AppState>, log_id: i64, map: String) -> CmdResult<Option<hl_ingest::callouts::PositionsView>> {
    Ok(hl_ingest::callouts::positions(&state.db, &data_folder(&state), log_id, &map).await?)
}

/// Q28: the owner's habits on a class, per map, over every match held.
#[tauri::command]
pub async fn get_tendencies(state: State<'_, AppState>, class: String, sixes: Option<bool>) -> CmdResult<Vec<hl_ingest::callouts::MapTendencies>> {
    let me = state.db.get_me().await?.ok_or_else(|| anyhow::anyhow!("no owner set"))?;
    Ok(hl_ingest::callouts::tendencies(&state.db, &data_folder(&state), me.account_id(), &class, sixes.unwrap_or(false)).await?)
}

/// Q29: one ETF2L Highlander season's division tables; the newest when
/// `season` is not given.
#[tauri::command]
pub async fn get_leagues(state: State<'_, AppState>, season: Option<i64>, format: Option<String>) -> CmdResult<hl_ingest::leagues::SeasonView> {
    let format = format.as_deref().and_then(hl_core::GameFormat::parse).unwrap_or(hl_core::GameFormat::Highlander);
    Ok(hl_ingest::leagues::season(&state.db, season, format).await?)
}

/// Q29: one team's page.
#[tauri::command]
pub async fn get_team(state: State<'_, AppState>, team_id: i64) -> CmdResult<Option<hl_ingest::leagues::TeamView>> {
    Ok(hl_ingest::leagues::team(&state.db, team_id).await?)
}

/// A demo dropped on a match page, linked to that match (Flashy). Checked
/// against the log first: its map, its players, and its kills lining up.
#[tauri::command]
pub async fn link_demo(state: State<'_, AppState>, log_id: i64, path: String) -> CmdResult<hl_ingest::demo_import::DemoLinked> {
    let _guard = BusyGuard::acquire(&state.busy).ok_or_else(|| CmdError::new("busy", "A sync is running; link the demo when it has finished."))?;
    let tf = state
        .db
        .get_config()
        .await?
        .tf_path
        .ok_or_else(|| CmdError::new("missing_config", "Set your TF2 folder in Settings first: the demo is kept in tf/demos."))?;
    let me = state.db.get_me().await?;
    // An old match the sync has not reached has no kills to line the demo
    // up with yet (Q54): fetch its server log first.
    if let Err(e) = hl_ingest::kills::ensure_one(&state.db, &state.sources, log_id).await {
        tracing::warn!(log_id, error = %format!("{e:#}"), "raw log not fetched before linking a demo");
    }
    match hl_ingest::demo_import::link_to_log(&state.db, std::path::Path::new(&tf), std::path::Path::new(&path), log_id, me, |_| {}).await {
        Ok(l) => Ok(l),
        Err(e) => {
            if let Some(w) = e.downcast_ref::<hl_ingest::demo_import::WrongDemo>() {
                return Err(CmdError::new("wrong_demo", w.to_string()));
            }
            Err(e.into())
        }
    }
}

/// Q53 (Emiel): a demo added by its demos.tf link, downloaded and linked to
/// this match with the same checks as a dropped one.
#[tauri::command]
pub async fn link_demostf(state: State<'_, AppState>, log_id: i64, link: String) -> CmdResult<hl_ingest::demo_import::DemoLinked> {
    let id = hl_ingest::demo_import::demostf_id(&link).ok_or_else(|| CmdError::new("wrong_demo", "That is not a demos.tf link: it looks like https://demos.tf/990239."))?;
    let _guard = BusyGuard::acquire(&state.busy).ok_or_else(|| CmdError::new("busy", "A sync is running; add the demo when it has finished."))?;
    let tf = state
        .db
        .get_config()
        .await?
        .tf_path
        .ok_or_else(|| CmdError::new("missing_config", "Set your TF2 folder in Settings first: the demo is kept in tf/demos/stv."))?;
    let me = state.db.get_me().await?;
    match hl_ingest::demo_import::link_demostf(&state.db, &state.sources, std::path::Path::new(&tf), log_id, id, me, |_, _| {}).await {
        Ok(l) => Ok(l),
        Err(e) => {
            if let Some(w) = e.downcast_ref::<hl_ingest::demo_import::WrongDemo>() {
                return Err(CmdError::new("wrong_demo", w.to_string()));
            }
            Err(e.into())
        }
    }
}

/// The ETF2L official a log was, for a log the owner was not in: each
/// colour's team and ETF2L's result.
#[tauri::command]
pub async fn get_league_sides(state: State<'_, AppState>, log_id: i64) -> CmdResult<Option<hl_ingest::leagues::LeagueSides>> {
    Ok(hl_ingest::leagues::league_sides(&state.db, &state.sources, log_id).await?)
}

/// The once-a-day ETF2L check: at startup and when the ETF2L tab opens,
/// a no-op if it ran in the last day or a sync is running.
#[tauri::command]
pub async fn etf2l_daily_check(state: State<'_, AppState>, force: Option<bool>) -> CmdResult<hl_ingest::leagues::DailyCheck> {
    let Some(_guard) = BusyGuard::acquire(&state.busy) else { return Ok(Default::default()) };
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64);
    Ok(hl_ingest::leagues::daily_check(&state.db, &state.sources, now, force.unwrap_or(false)).await?)
}

/// A combined log's ledger: each round's part, map and sides, each part's
/// demo, each map beside ETF2L's result (Q84).
#[tauri::command]
pub async fn get_combined_ledger(state: State<'_, AppState>, log_id: i64) -> CmdResult<Option<hl_ingest::combined::Ledger>> {
    // ETF2L's per-map results need the official the log was; found once and
    // kept, so only the first look asks ETF2L.
    if state.db.league_match_of_log(log_id).await?.is_none() {
        let _ = hl_ingest::leagues::league_sides(&state.db, &state.sources, log_id).await;
    }
    Ok(hl_ingest::combined::ledger(&state.db, log_id).await?)
}

/// Read ETF2L's seasons again now -- results, tables and their placings --
/// so a final played today shows its medals without a whole sync (Flashy:
/// "teams and players with medals to be updated with this, like a
/// refresh").
#[tauri::command]
pub async fn refresh_etf2l(state: State<'_, AppState>) -> CmdResult<hl_ingest::leagues::FetchSummary> {
    let _guard = BusyGuard::acquire(&state.busy).ok_or_else(|| CmdError::new("busy", "A sync is running; it reads ETF2L too."))?;
    Ok(hl_ingest::leagues::fetch(&state.db, &state.sources, |_, _| {}).await?)
}

/// Find the logs a combined log was built from (its maps and halves) on
/// logs.tf and fold them in, for a log stored before they were known.
#[tauri::command]
pub async fn find_parts(state: State<'_, AppState>, log_id: i64) -> CmdResult<hl_ingest::sync::FoundParts> {
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    Ok(hl_ingest::sync::find_parts(&state.db, &state.sources, &weights, log_id).await?)
}

/// Look for a match's demo on demos.tf again, for one uploaded after the
/// log was read (Flashy). Nothing found is not an error: `matched` is 0.
#[tauri::command]
pub async fn refresh_demostf(state: State<'_, AppState>, log_id: i64) -> CmdResult<hl_ingest::demostf::Found> {
    let _guard = BusyGuard::acquire(&state.busy).ok_or_else(|| CmdError::new("busy", "A sync is running; look again when it has finished."))?;
    let me = state.db.get_me().await?.ok_or_else(|| CmdError::new("missing_config", "Set your Steam account in Settings first."))?;
    Ok(hl_ingest::demostf::index_one(&state.db, &state.sources, me, log_id).await?)
}

/// Q63 (Flashy): set a match's kind by hand -- `official`, `scrim` or
/// `pug` -- or give it back to the app with `None`. Kept through syncs.
#[tauri::command]
pub async fn set_match_kind(state: State<'_, AppState>, log_id: i64, kind: Option<String>) -> CmdResult<bool> {
    Ok(state.db.set_match_kind(log_id, kind.as_deref()).await?)
}

/// Q57 (Emiel): the maps a player has lives on in the demos this machine has.
#[tauri::command]
pub async fn lives_maps(state: State<'_, AppState>, account_id: u32, format: Option<String>) -> CmdResult<Vec<hl_ingest::lives::MapWithLives>> {
    Ok(hl_ingest::lives::maps(&state.db, account_id, format.as_deref() == Some("sixes")).await?)
}

/// Q57: every life of theirs on one map, with its class and side.
#[tauri::command]
pub async fn lives_on_map(state: State<'_, AppState>, account_id: u32, map: String, format: Option<String>) -> CmdResult<hl_ingest::lives::LivesOnMap> {
    Ok(hl_ingest::lives::on_map(&state.db, account_id, &map, format.as_deref() == Some("sixes")).await?)
}

/// Who else has routes on a map, to compare a player's round openings with
/// (Flashy: "where both snipers rollout").
#[tauri::command]
pub async fn lives_players(state: State<'_, AppState>, account_id: u32, map: String, format: Option<String>) -> CmdResult<Vec<hl_ingest::lives::MapPlayer>> {
    Ok(hl_ingest::lives::players_on_map(&state.db, &map, account_id, format.as_deref() == Some("sixes")).await?)
}

/// Whoever played `class` (or the player's class, round by round, when
/// `None`) on the other team in the player's rounds on a map: their opposite
/// number's round openings.
#[tauri::command]
pub async fn lives_opposite(state: State<'_, AppState>, account_id: u32, map: String, class: Option<String>, format: Option<String>) -> CmdResult<hl_ingest::lives::LivesOnMap> {
    Ok(hl_ingest::lives::opposite(&state.db, account_id, &map, class.as_deref(), format.as_deref() == Some("sixes")).await?)
}

/// Every life in one match that began with its round: the match page's
/// round openings.
#[tauri::command]
pub async fn match_openings(state: State<'_, AppState>, log_id: i64) -> CmdResult<Vec<hl_ingest::lives::LifeOnMap>> {
    Ok(hl_ingest::lives::match_openings(&state.db, log_id).await?)
}

/// Which of a match's rounds the SourceTV on this machine covers; `None`
/// with no SourceTV linked. From this machine alone.
#[tauri::command]
pub async fn stv_coverage(state: State<'_, AppState>, log_id: i64) -> CmdResult<Option<hl_ingest::stv_parts::Coverage>> {
    Ok(hl_ingest::stv_parts::coverage(&state.db, log_id).await?)
}

/// The parts of a match's SourceTV demos.tf has, kept with the match so
/// fetching its STV takes them all.
#[tauri::command]
pub async fn find_stv_parts(state: State<'_, AppState>, log_id: i64) -> CmdResult<Vec<hl_ingest::stv_parts::Part>> {
    let me = state.db.get_me().await?.ok_or_else(|| CmdError::new("missing_config", "Set your SteamID in Settings first."))?;
    Ok(hl_ingest::stv_parts::find(&state.db, &state.sources, me, log_id).await?)
}

/// Every match whose SourceTV on this machine leaves rounds out (Flashy: "a
/// possibility to check for missing demos").
#[tauri::command]
pub async fn missing_stv_parts(state: State<'_, AppState>) -> CmdResult<Vec<hl_ingest::stv_parts::Gappy>> {
    Ok(hl_ingest::stv_parts::gappy(&state.db).await?)
}

/// Q60 (Clark): a page kept to come back to. `kind` is `match`, `player`,
/// `team` or `season`; `id` is the log, account, team or season number.
/// `label` and `sub` are what the page was called when it was kept, so the
/// list reads without asking anything again.
#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub kind: String,
    pub id: i64,
    pub label: String,
    #[serde(default)]
    pub sub: Option<String>,
    #[serde(default)]
    pub added: i64,
}

const BOOKMARKS_KEY: &str = "bookmarks";

async fn read_bookmarks(db: &hl_db::Db) -> CmdResult<Vec<Bookmark>> {
    // A list that does not parse is treated as empty rather than breaking
    // every page that shows a bookmark button.
    Ok(db.get_setting(BOOKMARKS_KEY).await?.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default())
}

#[tauri::command]
pub async fn get_bookmarks(state: State<'_, AppState>) -> CmdResult<Vec<Bookmark>> {
    read_bookmarks(&state.db).await
}

/// Keep `bookmark` (`on`) or let it go; the list as it now stands, newest first.
#[tauri::command]
pub async fn set_bookmark(state: State<'_, AppState>, bookmark: Bookmark, on: bool) -> CmdResult<Vec<Bookmark>> {
    let mut all = read_bookmarks(&state.db).await?;
    all.retain(|b| !(b.kind == bookmark.kind && b.id == bookmark.id));
    if on {
        let added = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
        all.insert(0, Bookmark { added, ..bookmark });
    }
    let json = serde_json::to_string(&all).map_err(|e| CmdError::new("internal", e.to_string()))?;
    state.db.set_setting(BOOKMARKS_KEY, &json).await?;
    Ok(all)
}

/// Read one match again with this version: its demos from their files, then
/// aim and fights. Holds the sync's turn, as linking a demo does.
#[tauri::command]
pub async fn reread_match(app: AppHandle, state: State<'_, AppState>, log_id: i64) -> CmdResult<hl_ingest::demo_import::ReRead> {
    let _guard = BusyGuard::acquire(&state.busy).ok_or_else(|| CmdError::new("busy", "A sync is running; read the match again when it has finished."))?;
    let me = state.db.get_me().await?;
    // Each step as it starts: an STV takes a while, and the button says which.
    let step = |what: &'static str| {
        let _ = app.emit("reread://step", serde_json::json!({ "logId": log_id, "step": what }));
    };
    Ok(hl_ingest::demo_import::reread_log(&state.db, me, log_id, step).await?)
}

/// Q18: a match from a demo alone, for a server that wrote no log. Runs the
/// passes a sync would for it, so it holds the sync's turn while it does.
#[tauri::command]
pub async fn import_demo(state: State<'_, AppState>, path: String) -> CmdResult<hl_ingest::demo_import::DemoImported> {
    let _guard = BusyGuard::acquire(&state.busy).ok_or_else(|| CmdError::new("busy", "A sync is running; import the demo when it has finished."))?;
    let tf = state
        .db
        .get_config()
        .await?
        .tf_path
        .ok_or_else(|| CmdError::new("missing_config", "Set your TF2 folder in Settings first: the demo is kept in tf/demos."))?;
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    let me = state.db.get_me().await?;
    let tf = std::path::Path::new(&tf);
    let got = match hl_ingest::demo_import::import(&state.db, &weights, tf, std::path::Path::new(&path), me, |_| {}).await {
        Ok(g) => g,
        Err(e) => {
            if let Some(a) = e.downcast_ref::<hl_ingest::demo_import::AlreadyLogged>() {
                return Err(CmdError::new("already_logged", a.to_string()));
            }
            return Err(e.into());
        }
    };
    hl_ingest::demo_import::derive(&state.db, &weights, me, |_| {}).await?;
    Ok(got)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_calendar_is_written_only_as_an_ics_file_of_calendar_text() {
        assert!(check_calendar("C:\\x\\rgl.ics", "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n").is_ok());
        assert!(check_calendar("C:\\x\\RGL.ICS", "BEGIN:VCALENDAR").is_ok());
        assert!(check_calendar("C:\\x\\startup.bat", "BEGIN:VCALENDAR").is_err());
        assert!(check_calendar("C:\\x\\rgl.ics", "echo hi").is_err());
        assert!(check_calendar("rgl.ics", &format!("BEGIN:VCALENDAR{}", "x".repeat(1_000_000))).is_err());
    }

    fn run(at: i64) -> RunRecord {
        RunRecord { kind: "sync".into(), at, seconds: 1, fetched: 0, failed: 0, error: None, problems: vec![] }
    }

    #[test]
    fn the_run_history_keeps_the_newest_twenty_newest_first() {
        let mut runs = Vec::new();
        for at in 0..25 {
            runs = with_run(runs, run(at));
        }
        assert_eq!(runs.len(), RUN_HISTORY_KEEP);
        assert_eq!(runs.first().map(|r| r.at), Some(24));
        assert_eq!(runs.last().map(|r| r.at), Some(5));
    }

    #[test]
    fn a_failed_step_is_written_down_with_its_name() {
        let mut problems = Vec::new();
        problem(&mut problems, "raw logs", &anyhow::anyhow!("timed out"));
        assert_eq!(problems, ["raw logs: timed out"]);
    }

    #[test]
    fn a_queue_keeps_the_order_it_was_asked_in() {
        let q = DemoQueue::default();
        assert_eq!(q.join(1), Some(0), "the first one runs straight away");
        assert_eq!(q.join(2), Some(1));
        assert_eq!(q.join(3), Some(2));
        assert_eq!(q.positions(), vec![1, 2, 3]);
    }

    #[test]
    fn asking_twice_for_the_same_match_is_not_two_downloads() {
        let q = DemoQueue::default();
        assert_eq!(q.join(7), Some(0));
        assert_eq!(q.join(7), None, "a second click changes nothing");
        assert_eq!(q.positions(), vec![7]);
    }

    #[test]
    fn leaving_moves_everyone_behind_up() {
        let q = DemoQueue::default();
        for id in [1, 2, 3] {
            q.join(id);
        }
        assert!(q.leave(2), "it was in the queue");
        assert_eq!(q.positions(), vec![1, 3], "3 is now next, not third");
        assert!(!q.leave(2), "and leaving twice is not an error, just nothing");
        assert!(q.contains(1));
        assert!(!q.contains(2));
    }

    #[test]
    fn a_finished_download_lets_the_next_one_join_again() {
        // The head leaves when it finishes; a match can then be asked for
        // again, which is what re-downloading a demo is.
        let q = DemoQueue::default();
        q.join(5);
        assert_eq!(q.join(5), None);
        q.leave(5);
        assert_eq!(q.join(5), Some(0));
    }
}

// ---- looking other people up (Q14) -----------------------------------------

/// What a player's page shows.
///
/// Everything here is *in your matches*. Their record against people you
/// have never played is not in this database and is not claimed.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerResponse {
    pub summary: hl_db::PlayerSummary,
    /// Their profile on the chosen class, built exactly the way yours is —
    /// same model, same pool, same breakdown.
    pub profile: Option<hl_rating::Profile>,
    /// The class this profile is for; their most played, unless asked.
    pub class: Option<String>,
}

/// Search every player the app knows: the ETF2L catalogue and your matches.
#[tauri::command]
pub async fn search_catalogue(state: State<'_, AppState>, query: String) -> CmdResult<Vec<hl_ingest::catalogue::Hit>> {
    Ok(hl_ingest::catalogue::search(&state.db, &query, 30).await?)
}

/// Anyone in thirteen years of logs.tf, by any name they used or their Steam
/// ID: the summary built into the app. The first call unpacks it.
#[tauri::command]
pub async fn logstf_search(query: String) -> CmdResult<Vec<hl_ingest::logstf::LogsTfPlayer>> {
    tauri::async_runtime::spawn_blocking(move || hl_ingest::logstf::search(&query, 30))
        .await
        .map_err(|e| CmdError::new("internal", e.to_string()))
}

/// One player's logs.tf career by class, from the built-in summary.
#[tauri::command]
pub async fn logstf_career(account_id: u32) -> CmdResult<Option<hl_ingest::logstf::LogsTfCareer>> {
    tauri::async_runtime::spawn_blocking(move || hl_ingest::logstf::career(account_id))
        .await
        .map_err(|e| CmdError::new("internal", e.to_string()))
}

/// A player of a lineup, for its strength: who, and what they played.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LineupAsk {
    pub account_id: u32,
    pub class: Option<String>,
}

/// Each player's 6v6 strength before `before` (Unix seconds), for a 6v6
/// lineup's strength (audit P1); `class` is the role asked for.
#[tauri::command]
pub async fn sixes_lineup(state: State<'_, AppState>, players: Vec<LineupAsk>, before: i64) -> CmdResult<Vec<hl_ingest::sixes_rating::SixesLineupRating>> {
    let asks: Vec<(u32, Option<String>)> = players.into_iter().map(|p| (p.account_id, p.class)).collect();
    Ok(hl_ingest::sixes_rating::lineup(&state.db, &asks, before).await?)
}

/// Each player's logs.tf career rating, for a lineup's strength (Q78).
#[tauri::command]
pub async fn logstf_lineup(players: Vec<LineupAsk>) -> CmdResult<Vec<hl_ingest::logstf::LineupRating>> {
    let asks: Vec<(u32, Option<String>)> = players.into_iter().map(|p| (p.account_id, p.class)).collect();
    tauri::async_runtime::spawn_blocking(move || hl_ingest::logstf::lineup(&asks))
        .await
        .map_err(|e| CmdError::new("internal", e.to_string()))
}

/// One player's profile: teams, divisions, medals, officials (Q35).
#[tauri::command]
pub async fn get_player_profile(state: State<'_, AppState>, account_id: u32) -> CmdResult<hl_ingest::catalogue::Profile> {
    Ok(hl_ingest::catalogue::profile(&state.db, &state.sources, account_id).await?)
}

/// Every league season as a tile (the Teams tab's first screen).
#[tauri::command]
pub async fn get_seasons_overview(state: State<'_, AppState>) -> CmdResult<Vec<hl_ingest::catalogue::SeasonTile>> {
    Ok(hl_ingest::catalogue::seasons_overview(&state.db).await?)
}

/// A season's banner from ETF2L's news, looked for once and kept.
#[tauri::command]
/// Shrunk to a small JPEG once; `large` for the season's own header.
pub async fn get_season_banner(state: State<'_, AppState>, season: i64, season_name: String, large: Option<bool>, format: Option<String>) -> CmdResult<Option<String>> {
    let sixes = format.as_deref() == Some("sixes");
    Ok(hl_ingest::catalogue::season_banner_image_of(&state.db, &state.sources, season, &season_name, large.unwrap_or(false), sixes).await?)
}

/// A season's podiums, each division's medals and MVP.
#[tauri::command]
pub async fn get_season_podiums(state: State<'_, AppState>, season: i64) -> CmdResult<Vec<hl_ingest::catalogue::Podium>> {
    Ok(hl_ingest::catalogue::season_podiums(&state.db, season).await?)
}

/// A team's own ETF2L page: its description and ETF2L's list of its awards.
#[tauri::command]
pub async fn get_team_etf2l(state: State<'_, AppState>, team_id: i64) -> CmdResult<hl_ingest::catalogue::TeamEtf2l> {
    Ok(hl_ingest::catalogue::team_etf2l(&state.db, &state.sources, team_id).await?)
}

/// A team's roster history from ETF2L's transfers (Q48), read when due.
#[tauri::command]
pub async fn get_team_transfers(state: State<'_, AppState>, team_id: i64) -> CmdResult<hl_ingest::transfers::TeamTransfers> {
    Ok(hl_ingest::transfers::team_transfers(&state.db, &state.sources, team_id).await?)
}

/// Every upcoming Highlander official, with each pairing's head-to-head (Q48).
#[tauri::command]
pub async fn get_fixtures(state: State<'_, AppState>) -> CmdResult<Vec<hl_ingest::fixtures::Fixture>> {
    Ok(hl_ingest::fixtures::upcoming(&state.db, &state.sources).await?)
}

/// RGL's NA Highlander seasons, for the RGL tab (PLAN §30).
#[tauri::command]
pub async fn get_rgl_seasons(state: State<'_, AppState>) -> CmdResult<Vec<hl_ingest::rgl::RglSeasonItem>> {
    Ok(hl_ingest::rgl::seasons(&state.sources).await?)
}

/// The RGL Highlander power ranking, from the matches the app already has;
/// `read` names one older season to read first (the "Include Season N" button).
#[tauri::command]
pub async fn get_rgl_ranking(state: State<'_, AppState>, read: Option<i64>) -> CmdResult<hl_ingest::rgl_rank::RglRanking> {
    Ok(hl_ingest::rgl_rank::ranking(&state.db, &state.sources, read).await?)
}

/// Every match of an RGL season, for its standings and results.
#[tauri::command]
pub async fn get_rgl_season_matches(state: State<'_, AppState>, id: i64) -> CmdResult<Vec<hl_ingest::rgl::RglMatch>> {
    Ok(hl_ingest::rgl::season_matches(&state.db, &state.sources, id).await?)
}

/// One RGL match, for its page.
#[tauri::command]
pub async fn get_rgl_match(state: State<'_, AppState>, id: i64) -> CmdResult<Option<hl_ingest::rgl::RglMatch>> {
    Ok(hl_ingest::rgl::one_match(&state.db, &state.sources, id).await?)
}

/// An RGL match's lineups, earlier meetings and logs, for its page.
#[tauri::command]
pub async fn get_rgl_match_more(state: State<'_, AppState>, id: i64) -> CmdResult<Option<hl_ingest::rgl::RglMatchMore>> {
    Ok(hl_ingest::rgl::match_more(&state.db, &state.sources, id).await?)
}

/// An RGL match's statistics from its logs (read from the database or drops.tf
/// once, then kept), for the match page's Statistics section.
#[tauri::command]
pub async fn get_rgl_match_stats(state: State<'_, AppState>, id: i64) -> CmdResult<Option<hl_ingest::rgl_stats::RglMatchStats>> {
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    Ok(hl_ingest::rgl_stats::match_stats(&state.db, &state.sources, &weights, id).await?)
}

/// RGL's bans, a page of 50 from `skip`.
#[tauri::command]
pub async fn get_rgl_bans(state: State<'_, AppState>, skip: Option<i64>) -> CmdResult<Vec<hl_ingest::rgl::RglBan>> {
    Ok(hl_ingest::rgl::bans(&state.sources, skip.unwrap_or(0)).await?)
}

/// Write a calendar file (.ics) the user chose a place for in the save dialog.
/// Only that one file is written, and only calendar text: the name must end in
/// `.ics`, and the text must be a calendar of a size a season's matches can be.
#[tauri::command]
pub async fn export_calendar(path: String, text: String) -> CmdResult<()> {
    check_calendar(&path, &text).map_err(|why| CmdError::new("calendar_refused", why))?;
    std::fs::write(&path, text).map_err(|e| CmdError::new("calendar_write", format!("Could not write `{path}`: {e}")))
}

fn check_calendar(path: &str, text: &str) -> Result<(), String> {
    if !path.to_ascii_lowercase().ends_with(".ics") {
        return Err(format!("`{path}` is not an .ics file"));
    }
    if !text.starts_with("BEGIN:VCALENDAR") || text.len() > 1_000_000 {
        return Err("That is not a calendar".into());
    }
    Ok(())
}

/// One RGL season: its maps and each division's teams.
#[tauri::command]
pub async fn get_rgl_season(state: State<'_, AppState>, id: i64) -> CmdResult<hl_ingest::rgl::RglSeason> {
    Ok(hl_ingest::rgl::season(&state.db, &state.sources, id).await?)
}

/// An RGL team: roster, results and its other seasons' ids.
#[tauri::command]
pub async fn get_rgl_team(state: State<'_, AppState>, id: i64) -> CmdResult<Option<hl_ingest::rgl::RglTeamPage>> {
    Ok(hl_ingest::rgl::team(&state.db, &state.sources, id).await?)
}

/// An RGL team's other Highlander seasons.
#[tauri::command]
pub async fn get_rgl_team_seasons(state: State<'_, AppState>, ids: Vec<i64>) -> CmdResult<Vec<hl_ingest::rgl::RglTeamSeason>> {
    Ok(hl_ingest::rgl::team_seasons(&state.db, &state.sources, ids).await?)
}

/// An RGL team across its linked seasons: records, titles, opponents, maps.
#[tauri::command]
pub async fn get_rgl_team_history(state: State<'_, AppState>, id: i64, all: Option<bool>) -> CmdResult<Option<hl_ingest::rgl::RglTeamHistory>> {
    // The newest few on their own; the rest when the page asks (RGL's API is
    // a free service: see HISTORY_SEASONS_FIRST).
    let seasons = if all.unwrap_or(false) { usize::MAX } else { hl_ingest::rgl::HISTORY_SEASONS_FIRST };
    Ok(hl_ingest::rgl::team_history(&state.db, &state.sources, id, seasons).await?)
}

/// An RGL season's card: its best division's top three.
#[tauri::command]
pub async fn get_rgl_season_card(state: State<'_, AppState>, id: i64, full: Option<bool>) -> CmdResult<hl_ingest::rgl::RglSeasonCard> {
    Ok(hl_ingest::rgl::season_card(&state.db, &state.sources, id, full.unwrap_or(false)).await?)
}

/// RGL players whose name holds `q`.
#[tauri::command]
pub async fn search_rgl_players(state: State<'_, AppState>, q: String) -> CmdResult<Vec<hl_ingest::rgl::RglPlayerHit>> {
    Ok(hl_ingest::rgl::search_players(&state.sources, &q).await?)
}

/// RGL Highlander teams whose name or tag holds `q`.
#[tauri::command]
pub async fn search_rgl_teams(state: State<'_, AppState>, q: String) -> CmdResult<Vec<hl_ingest::rgl::RglTeamHit>> {
    Ok(hl_ingest::rgl::search_teams(&state.db, &state.sources, &q).await?)
}

/// An RGL player by SteamID or profile link; `None` when not on RGL.
#[tauri::command]
pub async fn get_rgl_player(state: State<'_, AppState>, input: String) -> CmdResult<Option<hl_ingest::rgl::RglPlayer>> {
    Ok(hl_ingest::rgl::player(&state.sources, &input).await?)
}

/// A player's podium finishes and recent results with their teams (a handful of
/// team reads, kept on disk once their seasons are over).
#[tauri::command]
pub async fn get_rgl_player_more(state: State<'_, AppState>, input: String) -> CmdResult<hl_ingest::rgl::RglPlayerMore> {
    Ok(hl_ingest::rgl::player_more(&state.db, &state.sources, &input).await?)
}

/// ETF2L's latest Highlander news (Q74), read at most every half hour.
#[tauri::command]
pub async fn get_news(state: State<'_, AppState>, format: Option<String>) -> CmdResult<Vec<hl_ingest::news::NewsItem>> {
    let format = format.as_deref().and_then(hl_core::GameFormat::parse).unwrap_or(hl_core::GameFormat::Highlander);
    Ok(hl_ingest::news::latest(&state.db, &state.sources, format).await?)
}

/// One ETF2L news post to read in the app (Q74).
#[tauri::command]
pub async fn get_news_post(state: State<'_, AppState>, id: i64) -> CmdResult<Option<hl_ingest::news::NewsPost>> {
    Ok(hl_ingest::news::post(&state.db, &state.sources, id).await?)
}

/// A season's own ETF2L posts, oldest first, for its page.
#[tauri::command]
pub async fn get_season_news(state: State<'_, AppState>, season: i64, season_name: String) -> CmdResult<Vec<hl_ingest::news::NewsItem>> {
    Ok(hl_ingest::news::season(&state.db, &state.sources, season, &season_name).await?)
}

/// The latest played officials of every team (Q74's results).
#[tauri::command]
pub async fn get_recent_results(state: State<'_, AppState>, limit: Option<i64>) -> CmdResult<Vec<hl_db::ResultRow>> {
    Ok(state.db.recent_results(limit.unwrap_or(10).clamp(1, 300), hl_core::GameFormat::Highlander).await?)
}

/// ETF2L's other Highlander tournaments, newest first: the one-night,
/// Experimental, Nations' and preseason cups.
#[tauri::command]
/// `format` "sixes": 6v6's tournaments (the parity pass); else Highlander's.
pub async fn get_tournaments(state: State<'_, AppState>, format: Option<String>) -> CmdResult<Vec<hl_ingest::cups::Tournament>> {
    Ok(hl_ingest::cups::list(&state.db, format_of(format.as_deref())).await?)
}

/// One tournament with all its matches.
#[tauri::command]
pub async fn get_tournament(state: State<'_, AppState>, name: String, format: Option<String>) -> CmdResult<Option<hl_ingest::cups::TournamentPage>> {
    Ok(hl_ingest::cups::page(&state.db, &name, format_of(format.as_deref())).await?)
}

/// "sixes" is 6v6; anything else, or nothing, Highlander.
fn format_of(format: Option<&str>) -> hl_core::GameFormat {
    if format == Some("sixes") {
        hl_core::GameFormat::Sixes
    } else {
        hl_core::GameFormat::Highlander
    }
}

/// ETF2L's Highlander recruitment posts (Q74), read at most every half hour.
#[tauri::command]
pub async fn get_recruitment(state: State<'_, AppState>, format: Option<String>) -> CmdResult<hl_ingest::recruitment::Recruitment> {
    let format = format.as_deref().and_then(hl_core::GameFormat::parse).unwrap_or(hl_core::GameFormat::Highlander);
    Ok(hl_ingest::recruitment::latest(&state.db, &state.sources, format).await?)
}

/// One recruitment post as its etf2l.org page has it: the message, when it
/// was posted, the comments (the API carries none of these).
#[tauri::command]
pub async fn get_recruit_post(state: State<'_, AppState>, id: i64) -> CmdResult<Option<hl_ingest::recruitment::RecruitDetail>> {
    Ok(hl_ingest::recruitment::detail(&state.sources, id).await?)
}

/// Every official of one season, played or to come (Q74's fixtures by week).
#[tauri::command]
pub async fn get_season_results(state: State<'_, AppState>, season: i64, format: Option<String>) -> CmdResult<Vec<hl_db::ResultRow>> {
    let format = format.as_deref().and_then(hl_core::GameFormat::parse).unwrap_or(hl_core::GameFormat::Highlander);
    Ok(state.db.season_results(season, format).await?)
}

/// An official's own etf2l.org page: schedule, per-map results, demos and
/// comments, none of which ETF2L's API carries.
#[tauri::command]
pub async fn get_match_page(state: State<'_, AppState>, match_id: i64) -> CmdResult<Option<hl_ingest::match_page::MatchPage>> {
    Ok(hl_ingest::match_page::page(&state.db, &state.sources, match_id).await?)
}

/// One official for the ETF2L tab's match page (Q74).
#[tauri::command]
pub async fn get_league_match(state: State<'_, AppState>, match_id: i64) -> CmdResult<Option<hl_ingest::league_match::LeagueMatch>> {
    Ok(hl_ingest::league_match::league_match(&state.db, match_id).await?)
}

/// Teams by name (Q74's search).
#[tauri::command]
pub async fn search_teams(state: State<'_, AppState>, query: String) -> CmdResult<Vec<hl_db::TeamHit>> {
    Ok(state.db.search_teams(&query, 20).await?)
}

/// A team as ETF2L's API has it (Q48): tag, links, former names, roles, cups.
#[tauri::command]
pub async fn get_team_info(state: State<'_, AppState>, team_id: i64) -> CmdResult<hl_ingest::team_info::TeamInfo> {
    Ok(hl_ingest::team_info::team_info(&state.db, &state.sources, team_id).await?)
}

/// A player's teams with the dates they were on them (Q48), read when due.
#[tauri::command]
pub async fn get_player_teams(state: State<'_, AppState>, account_id: u32) -> CmdResult<Vec<hl_ingest::transfers::Stay>> {
    Ok(hl_ingest::transfers::player_teams(&state.db, &state.sources, account_id).await?)
}

/// Both teams of a classified match, with ETF2L's logos: the match header.
#[tauri::command]
pub async fn get_match_sides(state: State<'_, AppState>, log_id: i64) -> CmdResult<Option<hl_db::MatchSides>> {
    Ok(state.db.match_sides(log_id).await?)
}

/// A team's medals and its seasons.
#[tauri::command]
pub async fn get_team_honours(state: State<'_, AppState>, team_id: i64) -> CmdResult<hl_ingest::catalogue::TeamHonours> {
    Ok(hl_ingest::catalogue::team_honours(&state.db, team_id).await?)
}

/// A player's career on trends.tf, read once a day (Q37).
#[tauri::command]
pub async fn get_trends_career(state: State<'_, AppState>, account_id: u32) -> CmdResult<hl_ingest::trends_career::CareerView> {
    Ok(hl_ingest::trends_career::career(&state.db, &state.sources, account_id).await?)
}

/// A player's ratings per class, stat bars and ranks (Q36).
#[tauri::command]
pub async fn get_player_stats(state: State<'_, AppState>, account_id: u32) -> CmdResult<hl_ingest::catalogue::PlayerStats> {
    Ok(hl_ingest::catalogue::player_stats(&state.db, account_id).await?)
}

/// One season's ranking of a class in a division (Q36).
#[tauri::command]
pub async fn get_rankings(state: State<'_, AppState>, season: Option<i64>, tier: Option<i64>, class: String) -> CmdResult<hl_ingest::catalogue::Rankings> {
    Ok(hl_ingest::catalogue::rankings(&state.db, season, tier, &class).await?)
}

/// The season rankings page: one season, division and class, every player
/// with every number, ranked by the season rating; `stage` is "all",
/// "regular" or "playoffs".
#[tauri::command]
pub async fn get_season_table(
    state: State<'_, AppState>,
    season: Option<i64>,
    tier: Option<i64>,
    class: String,
    stage: Option<String>,
) -> CmdResult<hl_ingest::season_stats::SeasonTable> {
    Ok(hl_ingest::season_stats::season_table(&state.db, season, tier, &class, stage.as_deref().unwrap_or("all")).await?)
}

/// A player's deeper profile: verdicts, attribute cards, rating by the
/// opposite number's division, attack and defence, weapons.
#[tauri::command]
pub async fn get_player_deep(
    app: AppHandle,
    state: State<'_, AppState>,
    account_id: u32,
    officials_only: Option<bool>,
    refresh: Option<bool>,
) -> CmdResult<hl_ingest::season_stats::PlayerDeep> {
    // Refresh: any log whose numbers were never read is read first.
    if refresh.unwrap_or(false) {
        let _ = app.emit("deep://progress", serde_json::json!({ "accountId": account_id, "what": "Reading logs not read yet", "done": 0, "total": 1 }));
        hl_ingest::logstat::fill_missing(&state.db, None, |_, _| {}).await?;
    }
    Ok(hl_ingest::season_stats::player_deep(&state.db, account_id, officials_only.unwrap_or(true), |what, done, total| {
        let _ = app.emit("deep://progress", serde_json::json!({ "accountId": account_id, "what": what, "done": done, "total": total }));
    })
    .await?)
}

/// Each class's damage per minute and accuracy at fixed percentiles, for the
/// scoreboard's colours.
#[tauri::command]
pub async fn get_stat_scales(state: State<'_, AppState>) -> CmdResult<hl_ingest::stat_scale::StatScales> {
    Ok(hl_ingest::stat_scale::stat_scales(&state.db).await?)
}

/// Why a player's season rating is what it is: every official, the sum,
/// the rating's parts over the season.
#[tauri::command]
pub async fn get_season_breakdown(
    state: State<'_, AppState>,
    season: i64,
    tier: i64,
    class: String,
    account_id: u32,
) -> CmdResult<hl_ingest::season_stats::SeasonBreakdown> {
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    Ok(hl_ingest::season_stats::season_breakdown(&state.db, &weights, season, tier, &class, account_id).await?)
}

/// Two players in one match, log by log, with each rating's full breakdown.
#[tauri::command]
pub async fn get_head_to_head(state: State<'_, AppState>, log_id: i64, a: u32, b: u32) -> CmdResult<hl_ingest::head_to_head::HeadToHead> {
    let (weights, _) = hl_rating::Weights::load(&state.db_path.with_file_name("weights.toml"));
    Ok(hl_ingest::head_to_head::head_to_head(&state.db, &weights, log_id, a, b).await?)
}

/// A season's data check: every played official against ETF2L's record and
/// the logs held (missing maps, double uploads, logs not read).
#[tauri::command]
pub async fn get_data_audit(state: State<'_, AppState>, season: i64, tier: Option<i64>) -> CmdResult<hl_ingest::data_audit::Report> {
    Ok(hl_ingest::data_audit::audit(&state.db, season, tier).await?)
}

/// Every player's impact in one match, on the rating's scale: the
/// scoreboard's column. Empty without a server log.
#[tauri::command]
pub async fn get_match_impact(state: State<'_, AppState>, log_id: i64) -> CmdResult<std::collections::HashMap<u32, f64>> {
    Ok(hl_ingest::season_stats::match_impact(&state.db, log_id).await?)
}

/// RGL's divisions, for players ETF2L has none for: read again in the
/// background once a day, one pass at a time; the asking command answers at
/// once from what is stored, and is told to ask again when the read lands.
async fn rgl_divisions_due(app: &AppHandle, state: &State<'_, AppState>) {
    static READING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if !matches!(hl_ingest::rgl_divs::stored(&state.db).await, Ok((_, true))) || READING.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    let (app, db, sources) = (app.clone(), state.db.clone(), state.sources.clone());
    tauri::async_runtime::spawn(async move {
        match hl_ingest::rgl_divs::refresh(&db, &sources).await {
            Ok(_) => {
                refreshed(&app, "match_divisions");
                refreshed(&app, "rgl_stint");
            }
            Err(e) => tracing::warn!(error = %e, "RGL divisions could not be read"),
        }
        READING.store(false, std::sync::atomic::Ordering::SeqCst);
    });
}

/// Every player's ETF2L division at the time of a match (Q38).
#[tauri::command]
pub async fn get_match_divisions(app: AppHandle, state: State<'_, AppState>, log_id: i64) -> CmdResult<hl_ingest::catalogue::MatchDivisions> {
    rgl_divisions_due(&app, &state).await;
    Ok(hl_ingest::catalogue::match_divisions(&state.db, log_id).await?)
}

/// A player's newest RGL team and division, from the roster lists the
/// scoreboard's divisions are read from (no request).
#[tauri::command]
pub async fn get_rgl_stint(app: AppHandle, state: State<'_, AppState>, account_id: u32) -> CmdResult<Option<hl_ingest::rgl::RglStint>> {
    rgl_divisions_due(&app, &state).await;
    Ok(hl_ingest::rgl_divs::latest(&state.db, account_id).await?)
}

/// Find a player by name or by any form of Steam ID.
#[tauri::command]
pub async fn search_players(state: State<'_, AppState>, query: String) -> CmdResult<Vec<hl_db::PlayerHit>> {
    Ok(state.db.search_players(&query, 25).await?)
}

/// One player's page.
///
/// The profile is `load_profile` with their account instead of the owner's,
/// which is the whole reason this feature is small: they are rated by the
/// same model against the same pool, because that pool is *built* from
/// these players. One asymmetry is worth knowing and is shown in the UI —
/// the owner is held out of the baseline so they are never compared with
/// themselves, and everybody else is in it.
#[tauri::command]
pub async fn get_player(
    state: State<'_, AppState>,
    account_id: u32,
    class: Option<String>,
) -> CmdResult<PlayerResponse> {
    let owner = state
        .db
        .get_me()
        .await?
        .ok_or_else(|| CmdError::new("missing_config", "Set your SteamID first."))?;
    let summary = state
        .db
        .player_summary(account_id, owner.account_id(), hl_rating::MODEL_VERSION)
        .await?
        .ok_or_else(|| CmdError::new("not_found", "Nobody by that id has played in your matches."))?;

    let chosen = match class.or_else(|| summary.classes.first().map(|c| c.class.clone())) {
        Some(c) => Some(hl_core::TfClass::parse(&c)?),
        None => None,
    };
    let them = hl_core::SteamId::from_account_id(account_id);
    let profile = match chosen {
        Some(c) => hl_ingest::load_profile(&state.db, them, c, None, None).await?,
        None => None,
    };
    Ok(PlayerResponse { summary, profile, class: chosen.map(|c| c.as_str().to_string()) })
}
