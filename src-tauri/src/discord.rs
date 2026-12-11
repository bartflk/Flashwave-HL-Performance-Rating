//! Discord rich presence (Q101): "Rated 1.24 as Sniper on Product" under
//! your name in Discord while the app is open. Off until switched on in
//! Settings; it talks only to the Discord client on this PC, through its
//! local pipe. With Discord closed every call quietly does nothing.

use discord_rich_presence::{activity, DiscordIpc, DiscordIpcClient};
use std::sync::Mutex;

/// The Discord application whose name and icon Discord shows. Empty until
/// one is registered for Flashwave.tf: presence is then never attempted.
pub const APP_ID: &str = "";

#[derive(Default)]
pub struct Discord {
    client: Mutex<Option<DiscordIpcClient>>,
    started_ms: Mutex<Option<i64>>,
}

impl Discord {
    /// Whether presence can work at all in this build.
    pub fn available() -> bool {
        !APP_ID.is_empty()
    }

    /// Show `details` and `line`, or clear with `None`. False when Discord
    /// is not running (or presence is not available).
    pub fn set(&self, details: Option<String>, line: Option<String>) -> bool {
        if !Self::available() {
            return false;
        }
        let Ok(mut guard) = self.client.lock() else { return false };
        let Some(details) = details else {
            if let Some(mut c) = guard.take() {
                let _ = c.clear_activity();
                let _ = c.close();
            }
            return true;
        };
        if guard.is_none() {
            let mut c = DiscordIpcClient::new(APP_ID);
            if c.connect().is_err() {
                return false;
            }
            *guard = Some(c);
        }
        let start = *self.started_ms.lock().map(|mut s| *s.get_or_insert_with(now_ms)).as_ref().unwrap_or(&now_ms());
        let mut act = activity::Activity::new().details(details.as_str()).timestamps(activity::Timestamps::new().start(start));
        if let Some(l) = line.as_deref() {
            act = act.state(l);
        }
        let ok = guard.as_mut().is_some_and(|c| c.set_activity(act).is_ok());
        if !ok {
            // Discord was closed since: connect again next time.
            *guard = None;
        }
        ok
    }
}

fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}
