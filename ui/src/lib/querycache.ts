/**
 * What the app has read stays read (Flashy, 12 Dec 2026: "a lot of
 * re-loading on profile eventho there is nothing new to load, i would like
 * this to be cached and only added towards even after application
 * restart").
 *
 * The data behind almost every page is the app's own database, and it only
 * changes when something writes to it: a sync, the startup re-rate, the
 * league sample's background job, or a button the user pressed. So a query
 * stays fresh until one of those says otherwise (`refreshLocal`), instead of
 * going stale after five seconds and being asked again on every visit.
 * Pages that show live state (storage, the league job, diagnostics) keep
 * asking each time; the community sites keep their own times.
 *
 * The answers are also kept on disk (IndexedDB), so the app opens with them
 * after a restart and only fetches what changed since.
 */
import { dehydrate, hydrate, type Query, type QueryClient, type QueryKey } from "@tanstack/react-query";

/** Asked again every time they are shown: they report what is happening now. */
export const LIVE_KEYS = [
  "storage_overview",
  "storage_breakdown",
  "diagnostics",
  "league_sample",
  "league_activity",
  "league_freshness",
  "old_seasons",
  "demo_folders",
  "downloaded_demos",
  "mass_batches",
  "missing_stv_parts",
  "failed_logs",
  "data_audit",
  "model_shift",
  "auto_delete_demos",
  "stv_coverage",
  "sixes_sample",
  "app_status",
];

/** From the community sites, with their own refresh times: a sync does not change them. */
function external(k: string): boolean {
  return (
    k.startsWith("rgl") ||
    [
      "fixtures",
      "news",
      "recruit_post",
      "recruitment",
      "trends_career",
      "logstf_career",
      "overviewImage",
      "overview",
      "mapsOverview",
      "map_geo",
      "team_info",
      "team_transfers",
      "team_etf2l",
      "sixes_matches",
      "sixes_season",
      "league_match",
      "match_page",
      "recent_results",
      "discord_available",
      "owner",
      "rating_guide",
      "sixes_rating_guide",
    ].includes(k)
  );
}

const head = (key: QueryKey) => String(key[0] ?? "");

/** After the database changed (a sync, the startup re-rate): every page
 *  built from it is read again when shown, the open ones now. */
export function refreshLocal(qc: QueryClient) {
  void qc.invalidateQueries({ predicate: (q) => !external(head(q.queryKey)) });
}

/** The same, to await. */
export function refreshLocalAsync(qc: QueryClient): Promise<void> {
  return qc.invalidateQueries({ predicate: (q) => !external(head(q.queryKey)) });
}

/** What the league sample's job changes as it downloads and rates. */
const LEAGUE_KEYS = new Set([
  "player_stats",
  "player_profile",
  "rankings",
  "seasons_overview",
  "season_results",
  "season_podiums",
  "team",
  "team_honours",
  "team_of_week",
  "win_chance",
  "sixes_board",
  "sixes_deep",
  "sixes_profile",
  "sixes_honours",
  "tournaments",
  "tournament",
]);
const LEAGUE_EVERY_MS = 10 * 60_000;
let leagueAt = 0;

/** The league job reported progress: its pages refresh, at most every ten
 *  minutes, so a long download does not keep reloading them. */
export function refreshLeague(qc: QueryClient) {
  const now = Date.now();
  if (now - leagueAt < LEAGUE_EVERY_MS) return;
  leagueAt = now;
  void qc.invalidateQueries({ predicate: (q) => LEAGUE_KEYS.has(head(q.queryKey)) });
}

/** The defaults: fresh until told otherwise, live pages always asked. */
export function configureCache(qc: QueryClient) {
  qc.setDefaultOptions({ queries: { refetchOnWindowFocus: false, staleTime: Infinity, gcTime: 60 * 60_000 } });
  for (const k of LIVE_KEYS) qc.setQueryDefaults([k], { staleTime: 0 });
}

// ---- On disk -------------------------------------------------------------------

const DB = "flashwave-cache";
const STORE = "queries";
const KEY = "state";

/** Too big, or too quick to read again, to be worth keeping on disk. */
const NOT_KEPT = new Set(["analysis", "match", "replay_round", "replay_demos", "positions", "aim", "spychecks", "cart", "demostats", "demo_stats", "mapview", "lives_maps", "match_openings", "search_catalogue", "search_teams", "search_sixes"]);

function keep(q: Query): boolean {
  const k = head(q.queryKey);
  return q.state.status === "success" && q.state.data !== undefined && !external(k) && !LIVE_KEYS.includes(k) && !NOT_KEPT.has(k);
}

function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

async function read(): Promise<{ version: string; state: unknown } | null> {
  const db = await open();
  return new Promise((ok) => {
    const r = db.transaction(STORE).objectStore(STORE).get(KEY);
    r.onsuccess = () => ok(r.result ?? null);
    r.onerror = () => ok(null);
  });
}

async function write(value: { version: string; state: unknown } | null) {
  const db = await open();
  await new Promise<void>((ok) => {
    const tx = db.transaction(STORE, "readwrite");
    if (value) tx.objectStore(STORE).put(value, KEY);
    else tx.objectStore(STORE).delete(KEY);
    tx.oncomplete = () => ok();
    tx.onerror = () => ok();
  });
}

let version = "";

/** Before the first render: what the last session read. */
export async function restoreCache(qc: QueryClient) {
  try {
    const saved = await read();
    if (saved?.state) {
      version = saved.version;
      hydrate(qc, saved.state);
    }
  } catch {
    // No IndexedDB, or a damaged copy: start empty, as before.
  }
  let timer: number | undefined;
  qc.getQueryCache().subscribe((e) => {
    if (e.type !== "updated" && e.type !== "removed") return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      try {
        void write({ version, state: dehydrate(qc, { shouldDehydrateQuery: keep }) });
      } catch {
        // A value that cannot be stored costs the next start a fetch.
      }
    }, 2000);
  });
}

/** Once the app's version is known: a copy from another version is
 *  dropped, as its answers may have another shape. */
export function checkCacheVersion(qc: QueryClient, appVersion: string) {
  if (version === appVersion) return;
  const hadOld = version !== "";
  version = appVersion;
  if (hadOld) {
    void write(null);
    qc.removeQueries({ predicate: (q) => !external(head(q.queryKey)) && !LIVE_KEYS.includes(head(q.queryKey)) });
  }
}
