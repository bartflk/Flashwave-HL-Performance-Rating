import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useFormatsPlayed } from "../lib/gameformat";
import { dismissSixesNotice, useSixesNoticeDismissed } from "../lib/sixesnotice";
import { friendlyText } from "../lib/apierror";
import { saveFormats } from "./FormatsPicker";
import { ActivityWaterfall } from "./ActivityWaterfall";
import { copyReport } from "../lib/report";
import { dismissDownload, useDownloads, type Download } from "../lib/downloads";
import { cancelSync, dismissSync, fractionOf, labelOf, matchOf, phaseOf, useSyncStatus } from "../lib/sync";
import { dismissDemoSeen, useDemoSeen } from "../lib/demowatch";
import { dismissNewLogs, useNewLogs } from "../lib/newlogs";
import { dismissEtf2lCheck, useEtf2lCheck } from "../lib/etf2lcheck";
import { dismissStorage, gb, useStorageNotice } from "../lib/storagewatch";
import { openSettingsSection } from "../lib/goto";
import { formatDate } from "../lib/format";
import { checkForUpdate, dismissUpdate, installUpdate, restartNow, useUpdate } from "../lib/update";
import { t, tx } from "../lib/i18n";
import { Spinner } from "./Spinner";
import type { JobKind, SyncReport } from "../api/types";
import { NewBestCard } from "./fun/NewBestCard";
import { WrappedNoticeCard } from "./fun/WrappedNoticeCard";
import { useWrappedShown } from "../lib/wrappednotice";
import { useNewBests } from "../lib/newbest";

/** The card's title while a job runs, once it is done, and once it is stopped. */
function jobTitle(kind: JobKind, when: "running" | "done" | "cancelled"): string {
  switch (kind) {
    case "reprocess":
      return when === "running" ? t("Rebuilding") : when === "done" ? t("Rebuilt") : t("Rebuild cancelled");
    case "rerate":
      return when === "running" ? t("Re-rating") : when === "done" ? t("Re-rated") : t("Re-rate cancelled");
    case "demos":
      return when === "running" ? t("Reading demos") : when === "done" ? t("Demos read") : t("Demo reading stopped");
    case "startup":
      return when === "running" ? t("Rating on the new model") : t("Rated on the new model");
    default:
      return when === "running" ? t("Syncing") : when === "done" ? t("Sync finished") : t("Sync cancelled");
  }
}

/**
 * The corner: everything running in the background, one card each.
 *
 * A sync and a demo download both take minutes in the backend whatever the
 * window is showing, and you should be able to walk away and keep reading
 * other matches while they run. So they live here rather than in the page
 * that started them, and say what they are doing and when they are done.
 */
export function Notifications({ onOpenMatch }: { onOpenMatch: (logId: number) => void }) {
  const downloads = useDownloads();
  const sync = useSyncStatus();
  const demo = useDemoSeen();
  const fresh = useNewLogs();
  const update = useUpdate();
  const etf2l = useEtf2lCheck();
  const storage = useStorageNotice();
  const played = useFormatsPlayed();
  const bests = useNewBests();
  const wrappedNotice = useWrappedShown("notice");
  const sixesDismissed = useSixesNoticeDismissed();
  const sixes = played.sixesEnabled && !sixesDismissed;
  const quiet = update.state === "idle" || update.state === "checking" || update.state === "current";
  if (downloads.length === 0 && sync.state === "idle" && !demo && !fresh && !etf2l && !storage && !sixes && quiet && bests.length === 0 && !wrappedNotice) return null;

  return (
    <div className="downloads" role="status" aria-live="polite">
      <UpdateCard />
      <WrappedNoticeCard />
      {sixes && <SixesCard />}
      <NewLogsCard />
      <Etf2lCheckCard />
      <StorageCard />
      <NewBestCard onOpenMatch={onOpenMatch} />
      <DemoSeenCard />
      <SyncCard />
      {downloads.map((d) => (
        <DownloadCard key={d.logId} d={d} onOpenMatch={onOpenMatch} />
      ))}
    </div>
  );
}

/**
 * What the daily ETF2L check changed (Flashy): a medal won since the last
 * look -- "DD14 won S36 High" -- or moved to ETF2L's own final standings.
 */
function Etf2lCheckCard() {
  const c = useEtf2lCheck();
  if (!c) return null;
  const place = (p: number) => (p === 1 ? t("won") : p === 2 ? t("runner-up in") : t("3rd in"));
  const shown = c.changed.slice(0, 6);
  return (
    <div className="dl dl-done">
      <div className="dl-head">
        <span className="dl-title">{t("ETF2L checked")}</span>
        <button className="dl-close" onClick={() => dismissEtf2lCheck()} title={t("Dismiss")}>
          ×
        </button>
      </div>
      <p className="dl-label">{c.changed.length === 1 ? t("1 medal is new") : t("{0} medals are new", { "0": c.changed.length })}</p>
      <ul className="dl-report">
        {shown.map((m) => (
          <li key={`${m.season}-${m.division}-${m.place}-${m.teamId}`} title={m.how}>
            {t("{team} {placed} {division}, {season}", { team: m.team, placed: place(m.place), division: m.division, season: m.seasonName || `S${m.season}` })}
          </li>
        ))}
      </ul>
      {c.changed.length > shown.length && <p className="dl-sub">{t("and {0} more", { "0": c.changed.length - shown.length })}</p>}
      <p className="dl-sub dl-took">{t("Medals checked against ETF2L's final standings in {0} divisions.", { "0": c.confirmed })}</p>
    </div>
  );
}

/**
 * Backups piling up or the app's folder growing (Flashy: "a notification if
 * you have more than 2 backups and also notify you if you exceed 5 gb"),
 * with the way to Settings > Backups, where copies are deleted.
 */
function StorageCard() {
  const s = useStorageNotice();
  if (!s) return null;
  return (
    <div className="dl dl-running">
      <div className="dl-head">
        <span className="dl-title">{t("Storage")}</span>
        <button className="dl-close" onClick={() => dismissStorage()} title={t("Dismiss")}>
          ×
        </button>
      </div>
      {s.tooMany && <p className="dl-label">{t("{0} backups kept, {1} together", { "0": s.backups, "1": gb(s.backupsBytes) })}</p>}
      {s.tooBig && <p className="dl-label">{t("The app takes {0} on disk", { "0": gb(s.total) })}</p>}
      <p className="dl-sub">{t("Settings › Backups shows what takes the room, and deletes the copies you do not need.")}</p>
      <button
        className="dl-go"
        onClick={() => {
          openSettingsSection("backups");
          dismissStorage();
        }}
      >
        {t("Open Backups")}
      </button>
    </div>
  );
}

/**
 * 6v6 has arrived (Flashy: "a notification after the new update and an easy
 * way to change to 6's, or show people where to change this setting"): turn
 * it on from the card, or open the setting. Shown once, until dismissed.
 */
function SixesCard() {
  const played = useFormatsPlayed();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = played.formats.includes("6s");

  async function turnOn() {
    setBusy(true);
    setError(null);
    try {
      await saveFormats(qc, [...played.formats, "6s"]);
    } catch (e) {
      setError(friendlyText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="dl dl-running">
      <div className="dl-head">
        <span className="dl-title">{on ? t("6v6 is on") : t("New: 6v6")}</span>
        <button className="dl-close" onClick={() => dismissSixesNotice()} title={t("Dismiss")}>
          ×
        </button>
      </div>
      {on ? (
        <>
          <p className="dl-label">{t("Hover Matches, Profile or ETF2L and choose 6v6.")}</p>
          <p className="dl-sub">{t("Settings › Formats you play turns it off again.")}</p>
          <button className="dl-go" onClick={() => dismissSixesNotice()}>
            {t("Got it")}
          </button>
        </>
      ) : (
        <>
          <p className="dl-label">{t("Your 6v6 games get their own match list, ETF2L 6v6 pages and a rating, kept apart from Highlander.")}</p>
          <p className="dl-sub">{t("Change it any time in Settings › Formats you play.")}</p>
          {error && <p className="dl-sub dl-error">{error}</p>}
          <div className="dl-actions">
            <button className="dl-go primary" disabled={busy} onClick={() => void turnOn()}>
              {t("Turn on 6v6")}
            </button>
            <button
              className="dl-go"
              onClick={() => {
                openSettingsSection("formats");
                dismissSixesNotice();
              }}
            >
              {t("Show me the setting")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Why a sync started by itself: new logs, in a format you play, since the app was last open. */
function NewLogsCard() {
  const n = useNewLogs();
  if (!n) return null;
  return (
    <div className="dl dl-running">
      <div className="dl-head">
        <span className="dl-title">{t("New logs")}</span>
        <button className="dl-close" onClick={() => dismissNewLogs()} title={t("Dismiss")}>
          ×
        </button>
      </div>
      <p className="dl-label">
        {n.count === 1 ? t("1 new log") : t("{0} new logs", { "0": n.count })}
        {n.since !== null && <> {t("since {0}", { "0": formatDate(n.since) })}</>}
      </p>
      <p className="dl-sub">{tx("Syncing them now, from {0}.", { "0": n.source })}</p>
    </div>
  );
}

/**
 * A new version, and the two clicks it takes to be on it.
 *
 * Nothing happens without being asked. The app holds a lock on the
 * database while its window is open, so an installer swapping files under
 * a running process is precisely the shape of the thing that corrupted it
 * twice — download, then restart, in that order and on purpose.
 */
function UpdateCard() {
  const u = useUpdate();
  if (u.state === "idle" || u.state === "checking" || u.state === "current") return null;

  const pct =
    u.state === "downloading" && u.total ? Math.min(100, (u.got / u.total) * 100) : null;

  return (
    <div className={u.state === "failed" ? "dl dl-failed" : "dl dl-running"}>
      <div className="dl-head">
        <span className="dl-title">
          {u.state === "available" && t("Update available")}
          {u.state === "downloading" && t("Downloading update")}
          {u.state === "ready" && t("Update ready")}
          {u.state === "failed" && t("Update failed")}
        </span>
        {/* Not while it downloads: the card would hide, and the next
            progress event would bring it straight back. */}
        {u.state !== "downloading" && (
          <button className="dl-close" onClick={() => dismissUpdate()} title={t("Dismiss")}>
            ×
          </button>
        )}
      </div>

      {u.state === "available" && (
        <>
          <p className="dl-label">{tx("Version {version}", { version: u.version })}</p>
          {u.notes && <p className="dl-sub up-notes">{u.notes.replace(/\s+/g, " ").slice(0, 160)}</p>}
          <button className="dl-go" onClick={() => void installUpdate()}>{u.manual ? t("Open the download page") : t("Download and install")}</button>
        </>
      )}

      {u.state === "downloading" && (
        <>
          <p className="dl-label">{tx("Version {version}", { version: u.version })}</p>
          <div className="dl-bar" aria-hidden>
            <span
              className={pct === null ? "dl-fill dl-unknown" : "dl-fill"}
              style={pct === null ? undefined : { width: `${pct}%` }}
            />
          </div>
          <p className="dl-sub">
            {tx("{0} MB{1}", { "0": (u.got / 1_000_000).toFixed(0), "1": u.total ? t(" of {0} MB", { "0": (u.total / 1_000_000).toFixed(0) }) : t(" so far") })}
          </p>
        </>
      )}

      {u.state === "ready" && (
        <>
          <p className="dl-sub">{tx("Version {version} is installed. Restart to use it.", { version: u.version })}</p>
          <button className="dl-go" onClick={() => void restartNow()}>{t("Restart now")}</button>
        </>
      )}

      {u.state === "failed" && (
        <>
          <p className="dl-sub dl-error">{u.message}</p>
          <button className="dl-go" onClick={() => void checkForUpdate(true)}>{t("Try again")}</button>
        </>
      )}
    </div>
  );
}

/**
 * "You just played a game." Shown from the moment TF2 finishes writing the
 * demo until the match is on the page.
 */
function DemoSeenCard() {
  const d = useDemoSeen();
  const sync = useSyncStatus();
  // Its log is fetched: the sync card beside it says the rest.
  // A cancelled sync, or one dismissed, ends it as well: it would spin for good.
  const fetched = d?.state === "syncing" && sync.state !== "running";
  useEffect(() => {
    if (fetched) dismissDemoSeen();
  }, [fetched]);
  if (!d || fetched) return null;
  const gaveUp = d.state === "gaveup";
  return (
    <div className={gaveUp ? "dl dl-failed" : "dl dl-running"}>
      <div className="dl-head">
        <span className="dl-title">{gaveUp ? t("No log yet") : t("New demo")}</span>
        <button className="dl-close" onClick={() => dismissDemoSeen()} title={t("Dismiss")}>
          ×
        </button>
      </div>
      <p className="dl-label">{d.fileName}</p>
      <p className="dl-sub">
        {!gaveUp && <Spinner />} {gaveUp
          ? t("logs.tf has nothing for this match yet. Press Sync once it is uploaded.")
          : d.state === "waiting"
            ? t("Giving the server a few seconds to upload the log…")
            : d.state === "syncing"
              ? t("The log is up. Fetching it…")
              : t("Looking for the log — logs.tf can take a minute (look {tries}).", { tries: d.tries })}
      </p>
    </div>
  );
}

/**
 * What each step of the sync did (Flashy: "make the sync toast be more
 * descriptive"): one line per step that brought something in, the steps
 * that failed with their reason, and how long it took. A step with nothing
 * to do is left out rather than listed as zero.
 */
function SyncReportList({ r }: { r: SyncReport }) {
  const n = (x: number) => x.toLocaleString();
  const lines: string[] = [];
  if (r.demosTfLinked > 0) lines.push(t("{0} matches linked to their demos.tf demo", { "0": n(r.demosTfLinked) }));
  if (r.combinedParts > 0) lines.push(t("{0} logs found to be parts of combined logs", { "0": n(r.combinedParts) }));
  if (r.partsFetched > 0) lines.push(t("{0} per-map logs of combined logs downloaded", { "0": n(r.partsFetched) }));
  if (r.rawFetched > 0) lines.push(t("{0} raw server logs read ({1} kills)", { "0": n(r.rawFetched), "1": n(r.rawKills) }));
  if (r.etf2lResults > 0 || r.etf2lDetails > 0) lines.push(t("{0} ETF2L results and {1} match pages read", { "0": n(r.etf2lResults), "1": n(r.etf2lDetails) }));
  if ((r.leagueLogs ?? 0) > 0) lines.push(t("{0} logs of the league's newest officials added to the season tables", { "0": n(r.leagueLogs ?? 0) }));
  if (r.demosLinked > 0) lines.push(t("{0} demos from your folder linked to matches", { "0": n(r.demosLinked) }));
  if (r.demosRead > 0) lines.push(t("{0} demos read for aim, routes and deaths", { "0": n(r.demosRead) }));
  if (r.demosCleaned > 0) lines.push(t("{0} read demos deleted, as set in Settings", { "0": n(r.demosCleaned) }));
  const took = r.seconds < 60 ? t("{0} s", { "0": r.seconds }) : t("{0} min {1} s", { "0": Math.floor(r.seconds / 60), "1": r.seconds % 60 });
  return (
    <>
      {lines.length > 0 && (
        <ul className="dl-report">
          {lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
      {r.problems.map((p) => (
        <p key={p} className="dl-sub dl-error">
          {p}
        </p>
      ))}
      <p className="dl-sub dl-took">{t("Took {0}.", { "0": took })}</p>
    </>
  );
}

function SyncCard() {
  const sync = useSyncStatus();
  if (sync.state === "idle") return null;

  const done = sync.state === "done";
  const failed = sync.state === "error";
  const cancelled = sync.state === "cancelled";
  const fraction = sync.state === "running" ? fractionOf(sync.progress) : null;
  const phase = sync.state === "running" ? phaseOf(sync.progress, sync.job) : null;

  return (
    <div className={`dl ${done ? "dl-done" : failed ? "dl-failed" : "dl-running"}`}>
      <div className="dl-head">
        <span className="dl-title">
          {/* A rebuild sends the same events as a sync and only names itself
              at the end, so the phase it is in says which one this is. */}
          {sync.state === "running" && jobTitle(sync.job, "running")}
          {done && jobTitle(sync.result.kind, "done")}
          {failed && t("Sync failed")}
          {cancelled && jobTitle(sync.job, "cancelled")}
        </span>
        {/* A running sync has no close button: stopping it is not something
            this card can do, and a card that hides itself would only make
            the progress harder to find. */}
        {phase && <span className="dl-step">{t("Step {0} of {1}", { "0": phase.step, "1": phase.of })}</span>}
        {sync.state !== "running" && (
          <button className="dl-close" onClick={dismissSync} title={t("Dismiss")}>
            ×
          </button>
        )}
      </div>

      {sync.state === "running" && (
        <>
          {phase && (
            <>
              <p className="dl-phase">{phase.title}</p>
              {phase.about && <p className="dl-sub dl-about">{phase.about}</p>}
            </>
          )}
          <p className="dl-label">{labelOf(sync.progress)}</p>
          {matchOf(sync.progress) && <p className="dl-sub dl-match">{matchOf(sync.progress)}</p>}
          <ActivityWaterfall />
          {/* A rebuild stops like a sync: what it has rewritten stays, and
              the backup taken before it is there if that matters. */}
          {/* The rating pass is never stopped half-way (its four writes
              must land together), so a re-rate and the startup rating,
              which are nothing else, offer no Cancel. */}
          {sync.job !== "startup" && sync.job !== "rerate" && (
            <button className="dl-cancel" onClick={() => void cancelSync()}>
              {t("Cancel")}
            </button>
          )}
          <div className="dl-bar" aria-hidden>
            <span
              className={fraction === null ? "dl-fill dl-unknown" : "dl-fill"}
              style={fraction === null ? undefined : { width: `${Math.round(fraction * 100)}%` }}
            />
          </div>
          {sync.failures > 0 && <p className="dl-sub dl-error">{tx("{failures} failed", { failures: sync.failures })}</p>}
        </>
      )}

      {cancelled && (
        <p className="dl-sub">
          {sync.job === "reprocess"
            ? t("Stopped. Matches rebuilt so far are kept; rebuild again to finish the rest.")
            : sync.job === "demos"
              ? t("Stopped. The demos read so far are kept.")
              : t("Stopped. The matches downloaded so far are kept; the next sync carries on from there.")}
        </p>
      )}

      {done && (
        <p className="dl-sub">
          {sync.result.kind === "reprocess"
            ? t("Every match rebuilt from stored data.")
            : sync.result.kind === "rerate"
              ? t("Every match rated again.")
              : sync.result.kind === "demos"
                ? t("Every demo on this computer read again.")
                : sync.result.kind === "startup"
                  ? t("This version rates differently: your matches are rated on its model now.")
            : sync.result.fetched === 0
              ? t("Up to date — no new matches.")
              : t("{fetched} new match{1}, rated and in the list.", { "1": sync.result.fetched === 1 ? "" : "es", fetched: sync.result.fetched })}
          {sync.result.failed > 0 && (
            <span className="dl-error"> {tx("{failed} failed; next sync retries them.", { failed: sync.result.failed })}</span>
          )}
        </p>
      )}

      {done && sync.result.report && <SyncReportList r={sync.result.report} />}

      {/* What a source could not give us. The sync still finished, so this
          is a note rather than a failure — but it is why a count may look
          short, and it should not need the log file to find out. */}
      {(done || sync.state === "running") &&
        sync.notes.map((n) => (
          <p key={n} className="dl-sub dl-note">
            {n}
          </p>
        ))}

      {failed && <p className="dl-sub dl-error">{sync.message}</p>}
      {failed && (
        <button
          className="dl-cancel dl-report-btn"
          title={t("The error, the app's details and the log's last lines, ready to paste")}
          onClick={() => void copyReport({ what: t("Sync failed"), message: sync.message })}
        >
          {t("Copy report")}
        </button>
      )}
    </div>
  );
}

function DownloadCard({ d, onOpenMatch }: { d: Download; onOpenMatch: (logId: number) => void }) {
  const pct = d.total ? Math.min(100, (d.bytes / d.total) * 100) : null;
  return (
    <div className={`dl dl-${d.state}`}>
      <div className="dl-head">
        <span className="dl-title">
          {d.state === "queued" && t("Waiting to download")}
          {d.state === "running" && (d.stage ? t("Working on the demo") : t("Downloading demo"))}
          {d.state === "done" && t("Demo ready")}
          {d.state === "failed" && t("Download failed")}
        </span>
        {/* Not while it runs: the card would go, and the next progress
            event would bring it back as a bare "log 12345". */}
        {d.state !== "running" && (
          <button className="dl-close" onClick={() => dismissDownload(d.logId)} title={t("Dismiss")}>
            ×
          </button>
        )}
      </div>
      <p className="dl-label">{t(d.label)}</p>

      {d.state === "queued" && (
        <p className="dl-sub">
          {d.position === 1 ? t("Next, once the one before it finishes.") : t("{0} ahead of it in the queue.", { "0": d.position ?? 1 })}
        </p>
      )}

      {d.state === "running" && <DemoSteps d={d} pct={pct} />}

      {d.state === "done" && (
        <>
          <p className="dl-sub">{t("Read and linked: every player's movement is on the match now.")}</p>
          <button
            className="dl-go"
            onClick={() => {
              onOpenMatch(d.logId);
              dismissDownload(d.logId);
            }}
          >{t("Open the match")}</button>
        </>
      )}

      {d.state === "failed" && <p className="dl-sub dl-error">{d.error ?? t("Something went wrong.")}</p>}
    </div>
  );
}

/**
 * Everything between the click and "ready", as a list of steps: the download,
 * then linking, reading and saving. The last three used to happen behind a
 * bar stuck at 100%, which read as the app having hung.
 */
function DemoSteps({ d, pct }: { d: Download; pct: number | null }) {
  const s = d.stage;
  // Which step is under way: the download until the backend says otherwise.
  const at = !s ? 0 : s.step === "linking" ? 1 : s.step === "saving" ? 3 : 2;
  const whose = (kind: string | null) => (kind === "pov" ? t("your recording") : t("the server's recording"));
  const steps: Array<{ label: string; detail?: string; bar?: number | null }> = [
    {
      label: at === 0 ? t("Downloading") : t("Downloaded"),
      detail: at === 0
        ? mb(d.bytes) + (d.total ? t(" of {0} · {1}%", { "0": mb(d.total), "1": pct!.toFixed(0) }) : t(" so far"))
        : mb(d.total ?? d.bytes),
      // Without a total the server never said how big it is, so the bar
      // slides instead of filling.
      bar: at === 0 ? pct : undefined,
    },
    { label: at > 1 ? t("Linked to its match") : t("Linking it to its match") },
    {
      label: at > 2 ? t("Read") : s?.step === "keeping" ? t("Keeping it") : t("Reading the demo"),
      detail:
        at !== 2 || !s
          ? undefined
          : s.step === "keeping"
            ? t("Compressing {0} into its timeline", { "0": whose(s.kind) })
            : (s.of ?? 1) > 1
              ? t("{0}, {1} of {2} · {3}%", { "0": whose(s.kind), "1": s.demo ?? 1, "2": s.of ?? 1, "3": s.pct ?? 0 })
              : t("{0} · {1}%", { "0": whose(s.kind), "1": s.pct ?? 0 }),
      bar: at === 2 && s?.step === "reading" ? s.pct ?? 0 : undefined,
    },
    { label: t("Saving aim, deaths and movement") },
  ];
  return (
    <ol className="dl-steps" aria-live="polite">
      {steps.map((step, i) => (
        <li key={i} className={i < at ? "dl-step done" : i === at ? "dl-step now" : "dl-step todo"}>
          <span className="dl-mark" aria-hidden>
            {i === at && <span className="spin" />}
          </span>
          <span className="dl-step-body">
            <span>{step.label}</span>
            {i === at && step.detail && <span className="dl-sub">{step.detail}</span>}
            {i === at && step.bar !== undefined && (
              <span className="dl-bar" aria-hidden>
                <span className={step.bar === null ? "dl-fill dl-unknown" : "dl-fill"} style={step.bar === null ? undefined : { width: `${step.bar}%` }} />
              </span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

function mb(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(0)} MB`;
}
