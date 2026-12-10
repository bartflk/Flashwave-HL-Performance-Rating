import { Fragment, useEffect, useRef, useState } from "react";
import { ApiError } from "./ApiError";
import { friendlyText } from "../lib/apierror";
import { RatingValue } from "./RatingValue";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { type ContextKind, type MatchSummary, type MyLine, type StatScales, type Tournament } from "../api/types";
import { useTournamentDividers } from "../lib/tourneys";
import { DivisionBadge } from "./players/PlayerProfile";
import { tierOf as divisionTier } from "./etf2l/Brackets";
import { Etf2lMark } from "./Etf2lMark";
import { capitalize, clock, formatDate, splitMap } from "../lib/format";
import { ColumnPicker, useColumns, type PickerCol } from "./ColumnPicker";
import { RankBySwitch, useRankBy } from "./RankBy";
import { TierPill } from "./TierPill";
import { tierOf, useStatScales } from "../lib/tiers";
import { startSync, useSyncStatus } from "../lib/sync";
import { bounds, setPeriod, usePeriod } from "../lib/period";
import { toastError } from "../lib/toast";
import { KindPicker } from "./ContextBadge";
import { RglLinkTag } from "./RglLinkTag";
import { ClassIcon } from "./ClassIcon";
import { PeriodPicker } from "./PeriodPicker";
import { t, k, locale } from "../lib/i18n";
import { Refreshing, Spinner } from "./Spinner";
import { useSaved } from "../lib/saved";
import { balanceWrap } from "../lib/balance";

const PAGE = 50;

type View = "highlander" | ContextKind | "all";

const VIEWS: Array<{ id: View; label: string; hint?: string }> = [
  { id: "highlander", label: k("Highlander") },
  { id: "official", label: k("Officials"), hint: k("ETF2L officials") },
  { id: "scrim", label: k("Scrims"), hint: k("Team games: most of your side are regular teammates or your ETF2L roster") },
  { id: "pug", label: k("Pugs"), hint: k("Pugs, lobbies and mixes: a different team every game") },
  { id: "all", label: k("All formats"), hint: k("Every format but 6v6, which has its own list") },
];

/** The 6v6 list's views (the 6v6 plan, P1): 6v6's own officials, scrims and
 *  pugs, never mixed with Highlander's (question 4: "separate tab like HL"). */
const SIXES_VIEWS: Array<{ id: View; label: string; hint?: string }> = [
  { id: "highlander", label: k("6v6"), hint: k("Every 6v6 match") },
  { id: "official", label: k("Officials"), hint: k("ETF2L officials") },
  { id: "scrim", label: k("Scrims"), hint: k("Team games: most of your side are regular teammates") },
  { id: "pug", label: k("Pugs"), hint: k("Pugs and mixes, tf2pickup and TF2Center among them: a different team every game") },
];

/** The sortable columns, in table order. `null` sorts by date. */
const SORTS: Array<{ key: string; label: string; num?: boolean; title?: string }> = [{ key: "date", label: k("Date") }];

/** Your numbers in each match, one column each, the keys the backend sorts
 *  on (Flashy: "add the columns button to the other tables too ... kills
 *  per 30 minutes and stuff like that. i want all the stats possible").
 *  K / D / A, damage, DPM and rating show unless turned off. */
type StatCol = PickerCol & { title: string; value: (me: MyLine, m: MatchSummary) => number | null | undefined; fmt?: (v: number) => string };
const perMin = (n: number | undefined, me: MyLine) => (n === undefined || me.timeS <= 0 ? null : (n * 60) / me.timeS);
const per30 = (n: number | undefined, me: MyLine) => (n === undefined || me.timeS <= 0 ? null : (n * 1800) / me.timeS);
const f0 = (v: number) => v.toFixed(0);
const f1 = (v: number) => v.toFixed(1);
const thousands = (v: number) => Math.round(v).toLocaleString();
const STAT_COLS: StatCol[] = [
  { key: "kills", label: "K / D / A", name: k("Kills, deaths, assists"), group: k("Totals"), title: k("Sort by kills"), value: (me) => me.kills },
  { key: "dmg", label: k("Dmg"), name: k("Damage dealt"), group: k("Totals"), title: k("Sort by damage"), value: (me) => me.dmg, fmt: thousands },
  { key: "dt", label: "DT", name: k("Damage taken"), group: k("Totals"), title: k("Damage taken"), value: (me) => me.dt, fmt: thousands, on: false },
  { key: "hr", label: "HR", name: k("Healing received"), group: k("Totals"), title: k("Healing received"), value: (me) => me.hr, fmt: thousands, on: false },
  { key: "heal", label: k("Heals"), name: k("Healing given"), group: k("Totals"), title: k("Healing given, mostly the Medic's"), value: (me) => me.heal, fmt: thousands, on: false },
  { key: "ubers", label: k("Ubers"), name: k("Ubers used"), group: k("Totals"), title: k("Charges used"), value: (me) => me.ubers, on: false },
  { key: "drops", label: k("Drops"), name: k("Ubers dropped"), group: k("Totals"), title: k("Died with a full charge"), value: (me) => me.drops, on: false },
  { key: "headshots", label: "HS", name: k("Headshot kills"), group: k("Totals"), title: k("Headshot kills"), value: (me) => me.headshots, on: false },
  { key: "headshots_hit", label: "HSH", name: k("Headshots landed"), group: k("Totals"), title: k("Headshots landed, kills or not"), value: (me) => me.headshotsHit, on: false },
  { key: "backstabs", label: "BS", name: k("Backstabs"), group: k("Totals"), title: k("Backstabs"), value: (me) => me.backstabs, on: false },
  { key: "airshots", label: "AS", name: k("Airshots"), group: k("Totals"), title: k("Airshots"), value: (me) => me.airshots, on: false },
  { key: "medkits", label: "HP", name: k("Health packs"), group: k("Totals"), title: k("Health packs picked up"), value: (me) => me.medkits, on: false },
  { key: "medkits_hp", label: k("Pack HP"), name: k("Health from packs"), group: k("Totals"), title: k("Health gained from health packs"), value: (me) => me.medkitsHp, fmt: thousands, on: false },
  { key: "sentries", label: k("SG"), name: k("Sentries built"), group: k("Totals"), title: k("Sentries built"), value: (me) => me.sentries, on: false },
  { key: "cpc", label: k("CAP"), name: k("Points captured"), group: k("Totals"), title: k("Points captured"), value: (me) => me.cpc, on: false },
  { key: "sentry_kills", label: k("SG kills"), name: k("Sentries destroyed"), group: k("Totals"), title: k("Sentries destroyed, from the server log"), value: (me) => me.sentryKills ?? null, on: false },
  { key: "lks", label: k("Streak"), name: k("Longest killstreak"), group: k("Totals"), title: k("Longest killstreak"), value: (me) => me.lks, on: false },
  { key: "suicides", label: k("Suicides"), name: k("Suicides"), group: k("Totals"), title: k("Suicides"), value: (me) => me.suicides, on: false },
  { key: "time", label: k("Time"), name: k("Time played"), group: k("Totals"), title: k("Time played"), value: (me) => me.timeS, fmt: (v) => clock(v), on: false },
  { key: "dpm", label: k("DPM"), name: k("Damage per minute"), group: k("Per minute"), title: k("Sort by damage per minute"), value: (me) => perMin(me.dmg, me), fmt: f0 },
  { key: "dtpm", label: "DT/M", name: k("Damage taken per minute"), group: k("Per minute"), title: k("Damage taken per minute"), value: (me) => perMin(me.dt, me), fmt: f0, on: false },
  { key: "hrpm", label: "HR/M", name: k("Healing received per minute"), group: k("Per minute"), title: k("Healing received per minute"), value: (me) => perMin(me.hr, me), fmt: f0, on: false },
  { key: "healpm", label: k("Heals/M"), name: k("Healing given per minute"), group: k("Per minute"), title: k("Healing given per minute"), value: (me) => (me.heal ? perMin(me.heal, me) : null), fmt: f0, on: false },
  { key: "k30", label: "K/30", name: k("Kills per 30 minutes"), group: k("Per 30 minutes"), title: k("Kills per 30 minutes played"), value: (me) => per30(me.kills, me), fmt: f1, on: false },
  { key: "a30", label: "A/30", name: k("Assists per 30 minutes"), group: k("Per 30 minutes"), title: k("Assists per 30 minutes played"), value: (me) => per30(me.assists, me), fmt: f1, on: false },
  { key: "d30", label: "D/30", name: k("Deaths per 30 minutes"), group: k("Per 30 minutes"), title: k("Deaths per 30 minutes played"), value: (me) => per30(me.deaths, me), fmt: f1, on: false },
  { key: "kd", label: "K/D", name: k("Kills per death"), group: k("Ratios"), title: k("Kills per death"), value: (me) => me.kills / Math.max(1, me.deaths), fmt: f1, on: false },
  { key: "kad", label: "KA/D", name: k("Kills and assists per death"), group: k("Ratios"), title: k("Kills and assists per death"), value: (me) => (me.kills + me.assists) / Math.max(1, me.deaths), fmt: f1, on: false },
  { key: "dmgk", label: "DA/K", name: k("Damage per kill"), group: k("Ratios"), title: k("Damage dealt per kill"), value: (me) => (me.kills > 0 ? me.dmg / me.kills : null), fmt: f0, on: false },
  { key: "acc", label: k("Acc"), name: k("Accuracy"), group: k("Ratios"), title: k("Accuracy: hits over shots on your main class, where the log has logs.tf's accuracy stats"), value: (me) => me.accuracy ?? null, fmt: (v) => `${Math.round(v * 100)}%` },
  { key: "rating", label: k("Rating"), name: k("Your rating"), group: k("Rating"), title: k("Sort by your rating on your main class"), value: (_me, m) => m.rating },
];

const isView = (v: unknown): v is View => VIEWS.some((w) => w.id === v);
const isNameOrNull = (v: unknown): v is string | null => v === null || (typeof v === "string" && v.length > 0);
const isSort = (v: unknown): v is { key: string; ascending: boolean } =>
  !!v && typeof v === "object" && typeof (v as { key: unknown }).key === "string" && typeof (v as { ascending: unknown }).ascending === "boolean";

/**
 * Your matches in one format: Highlander's (the default) or 6v6's, chosen
 * from the Matches tab's menu (the 6v6 plan, P1). Each format keeps its own
 * filters; "highlander" is the id of the format's own first view.
 */
export function Matches({ onOpen, format = "hl" }: { onOpen: (logId: number) => void; format?: "hl" | "6s" }) {
  const six = format === "6s";
  const views = six ? SIXES_VIEWS : VIEWS;
  const key = (name: string) => (six ? `matches6.${name}` : `matches.${name}`);
  // The filters and the order are remembered (useSaved): set once, they hold
  // across tabs and restarts.
  const [view, setView] = useSaved<View>(key("view"), "highlander", (v): v is View => isView(v) && views.some((w) => w.id === v));
  const [pages, setPages] = useState(1);
  // What you played on, and where: both narrow the whole history, not the
  // rows already on screen.
  const [cls, setCls] = useSaved<string | null>(key("class"), null, isNameOrNull);
  const [map, setMap] = useSaved<string | null>(key("map"), null, isNameOrNull);
  const [sort, setSort] = useSaved<{ key: string; ascending: boolean }>(key("sort"), { key: "date", ascending: false }, isSort);
  // Q56 (Emiel): straight to the matches with everyone's movement and aim.
  const [stvOnly, setStvOnly] = useSaved<boolean>(key("stv"), false, (v): v is boolean => typeof v === "boolean");
  const filtered = view !== "highlander" || cls !== null || map !== null || stvOnly;
  const classSort = parseClassSort(sort.key);
  const picker = useColumns("matches", STAT_COLS);
  const statCols = STAT_COLS.filter(picker.shown);
  // Class % (Flashy: "add the class % switch to the matches list too"):
  // DPM and accuracy ordered by where each game stands on its class and map,
  // worked out by the backend across the whole history.
  const [rankBy, pickRank] = useRankBy("matches");
  const hasPct = statCols.some((c) => c.key === "dpm" || c.key === "acc");
  const scales = useStatScales().data;
  // Tournament dividers (Flashy: "separates timelines by the tournaments
  // played"), on a date order only.
  // Highlander's seasons and cups only, so not in the 6v6 list.
  const dividersOn = useTournamentDividers() && !six;
  const tourneys = useQuery({ queryKey: ["my_tournaments"], queryFn: api.myTournaments, staleTime: 10 * 60_000, enabled: dividersOn }).data ?? [];
  const dividers = dividersOn && sort.key === "date" && tourneys.length > 0;
  // The tournament whose stretch a match falls in; the latest to start when
  // two overlap (a preseason cup inside a season's run-up).
  const tourneyOf = (m: MatchSummary): Tournament | undefined =>
    m.playedAt === null ? undefined : tourneys.filter((x) => m.playedAt! >= x.from && m.playedAt! <= x.to).sort((a, b) => b.first - a.first)[0];

  const kind = view === "official" || view === "scrim" || view === "pug" ? view : null;
  const period = usePeriod();
  // Q59 (Emiel): each class's and map's count is of what the other filters
  // show, not of every log.
  // 6v6 is its own list; Highlander's "All formats" is every format but 6v6.
  const fmtParam = six ? "sixes" : view === "all" ? "!sixes" : "highlander";
  const counted = { format: fmtParam, kind, ...bounds(period), class: cls, map, stvOnly };
  const filters = useQuery({
    queryKey: ["played_filters", counted],
    queryFn: () => api.playedFilters(counted),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
  });
  const query = {
    format: fmtParam,
    kind,
    ...bounds(period),
    limit: PAGE * pages,
    offset: 0,
    sort: rankBy === "pct" && (sort.key === "dpm" || sort.key === "acc") ? `${sort.key}_pct` : sort.key,
    ascending: sort.ascending,
    class: cls,
    map,
    stvOnly,
  };

  const matches = useQuery({
    queryKey: ["matches", query],
    queryFn: () => api.listMatches(query),
    // Keep showing the current rows while a refresh is in flight, so a live
    // sync does not blank the table every ten fetches.
    placeholderData: keepPreviousData,
  });

  // Refresh means "is the game I just played here yet": a sync, which asks
  // logs.tf for new logs. The list refreshes itself as they land and again
  // when it finishes.
  const syncing = useSyncStatus().state === "running";
  const refresh = async () => {
    try {
      if (!(await api.syncBusy())) await startSync(false);
    } catch (e) {
      toastError(e);
    }
  };
  const resetFilters = () => {
    setView("highlander");
    setCls(null);
    setMap(null);
    setStvOnly(false);
    setPages(1);
  };

  // What is picked stays on offer when the other filters leave it at none,
  // so it can still be seen and unpicked.
  const keep = (rows: Array<[string, number]> | undefined, picked: string | null) =>
    !rows ? rows : picked && !rows.some(([n]) => n === picked) ? [...rows, [picked, 0] as [string, number]] : rows;
  const mapRows = keep(filters.data?.maps, map) ?? [];
  const classRows = keep(filters.data?.classes, cls) ?? [];

  const items = matches.data?.items ?? [];
  // Q70: the previous rows stay up while a new sort or filter loads; dimmed
  // and labelled, so they are not taken for the result.
  const stale = matches.isPlaceholderData;
  const total = matches.data?.total ?? 0;

  return (
    <section className="matches">
      {/* Every filter has a place and keeps it: the format on the left, the
          two dropdowns in the middle at a fixed width, the count on the
          right, and the classes on their own line underneath. Nothing moves
          when one of them is missing. */}
      <div className="filters">
        <div className="filter-row">
        <div className="segmented" role="tablist">
          {views.map((v) => (
            <button
              key={v.id}
              role="tab"
              aria-selected={view === v.id}
              title={t(v.hint)}
              className={view === v.id ? "seg active" : "seg"}
              onClick={() => {
                setView(v.id);
                setPages(1);
              }}
            >
              {t(v.label)}
            </button>
          ))}
        </div>
        <PeriodPicker range={false} sixes={six} />
        {mapRows.length > 0 && (
          <label className="an-field fi-map">
            <span className="an-label">{t("Map")}</span>
            <select
              value={map ?? ""}
              onChange={(e) => {
                setMap(e.target.value === "" ? null : e.target.value);
                setPages(1);
              }}
            >
              <option value="">{t("Every map")}</option>
              {mapRows.map(([name, n]) => (
                <option key={name} value={name}>
                  {capitalize(name)} ({n})
                </option>
              ))}
            </select>
          </label>
        )}
        <span className="fi-count">
          {matches.isPending ? <><Spinner /> {t("Loading…")}</> : stale ? <><Spinner /> {t("Sorting…")}</> : t("{0} match{1}", { "0": total.toLocaleString(), "1": total === 1 ? "" : "es" })}
          {/* The filters are remembered, so a short list says why, and the
              way back is beside it. The period is the whole app's, and the
              order narrows nothing: both stay. */}
          {filtered && (
            <button
              className="linkish fi-reset"
              title={t("Back to every Highlander match: any class, any map, with or without STV")}
              onClick={resetFilters}
            >
              {t("Reset filters")}
            </button>
          )}
        </span>
        <div className="fi-actions">
        <button
          className={syncing ? "km-chip fi-refresh busy" : "km-chip fi-refresh"}
          onClick={() => void refresh()}
          disabled={syncing}
          title={t("Look for new matches now. A log can take a minute or two to show up on logs.tf after the game.")}
        >
          <span className="fi-refresh-icon" aria-hidden>↻</span>
          {syncing ? t("Syncing…") : t("Refresh")}
        </button>
        <ImportLog onOpen={onOpen} />
        </div>
        </div>

      {/* The row stays when no class matches: With STV is the way out of a
          filter that leaves nothing, so it must not go with the classes. */}
      <div className="class-filter" role="tablist" aria-label={t("Class")} ref={balanceWrap}>
          {classRows.length > 0 && <>
          <button
            role="tab"
            aria-selected={cls === null}
            className={cls === null ? "cf active" : "cf"}
            onClick={() => {
              setCls(null);
              setPages(1);
            }}
          >{t("All classes")}</button>
          {classRows.map(([name, n]) => (
            <button
              key={name}
              role="tab"
              aria-selected={cls === name}
              className={cls === name ? "cf active" : "cf"}
              title={t("{0}: {n} match{2}", { "0": capitalize(name), "2": n === 1 ? "" : "es", n: n })}
              onClick={() => {
                setCls(cls === name ? null : name);
                setPages(1);
              }}
            >
              <ClassIcon cls={name} size={20} />
              <span className="cf-n">{n}</span>
            </button>
          ))}
          <ClassSortPicker sort={sort} onSort={setSort} />
          </>}
          <button
            className={stvOnly ? "km-chip on cf-stv" : "km-chip cf-stv"}
            aria-pressed={stvOnly}
            title={t("Only matches with their SourceTV demo on this machine: everyone's movement, aim and spychecks")}
            onClick={() => {
              setStvOnly((s) => !s);
              setPages(1);
            }}
          >
            {t("With STV")}
          </button>
          {hasPct && <RankBySwitch value={rankBy} onPick={pickRank} stat="DPM" />}
          <ColumnPicker cols={STAT_COLS} state={picker} />
      </div>
      </div>

      {matches.isError && <ApiError error={matches.error} />}

      {!matches.isPending && items.length === 0 && !matches.isError && (
        <div className="empty">
          {stvOnly ? (
            <>
              <p>{t("No match here has its SourceTV demo on this machine.")}</p>
              <p className="hint">{t("Download one from a match's Demo linking panel, or turn off With STV.")}</p>
            </>
          ) : filtered || period.kind !== "all" ? (
            <>
              <p>{t("No matches for these filters.")}</p>
              <p className="hint">
                <button
                  className="linkish"
                  onClick={() => {
                    resetFilters();
                    setPeriod({ kind: "all" });
                  }}
                >
                  {t("Reset filters")}
                </button>
              </p>
            </>
          ) : (
            <>
              <p>{t("No matches yet.")}</p>
              <p className="hint">{t("Press Sync to pull your history from trends.tf and logs.tf.")}</p>
            </>
          )}
        </div>
      )}

      {items.length > 0 && (
        <div className={stale ? "table-wrap stale has-refresh" : "table-wrap has-refresh"} aria-busy={stale}>
          <Refreshing on={stale} />
          <table className="match-table">
            <thead>
              <tr>
                <SortHead col={SORTS[0]} sort={sort} onSort={setSort} />
                <th>{t("Map")}</th>
                <th>{t("Class")}</th>
                <th>{t("Result")}</th>
                {classSort && <SortHead col={{ key: sort.key, label: classSortLabel(classSort), num: true, title: classSortLabel(classSort) }} sort={sort} onSort={setSort} />}
                {statCols.map((c) => (
                  <SortHead key={c.key} col={{ key: c.key, label: c.label, num: true, title: c.title }} sort={sort} onSort={setSort} />
                ))}
                <th>{t("Match")}</th>
              </tr>
            </thead>
            <tbody>
              {/* The season picked as the period, on a divider like a
                  tournament's: where the date order's own dividers already
                  name it, they say it. */}
              {period.kind === "season" && !dividers && <PeriodRow name={period.name} from={period.from} to={period.to} total={total} span={5 + statCols.length + (classSort ? 1 : 0)} />}
              {/* Custom dates too: no tournament divider names those. */}
              {period.kind === "custom" && (period.from !== null || period.to !== null) && (
                <PeriodRow name={t("Custom dates")} from={period.from} to={period.to} total={total} span={5 + statCols.length + (classSort ? 1 : 0)} />
              )}
              {items.map((m, i) => {
                // A divider where the list enters a tournament's stretch,
                // or leaves it (by date only: another order mixes them).
                const here = dividers ? tourneyOf(m) : undefined;
                const before = i > 0 && dividers ? tourneyOf(items[i - 1]) : undefined;
                const span = 5 + statCols.length + (classSort ? 1 : 0);
                return (
                  <Fragment key={m.logId}>
                    {dividers && here !== before && (here || i > 0) && (
                      <TournamentRow t={here ?? null} span={span} />
                    )}
                    <MatchRow m={m} onOpen={onOpen} classCol={!!classSort} cols={statCols} scales={scales} />
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {items.length < total && (
        <button className="load-more" onClick={() => setPages((p) => p + 1)} disabled={matches.isFetching}>
          {matches.isFetching ? <><Spinner /> {t("Loading…")}</> : t("Show {0} more", { "0": Math.min(PAGE, total - items.length) })}
        </button>
      )}
    </section>
  );
}

/** The nine classes as the raw logs name them, in the scoreboard's order. */
const NINE = ["scout", "soldier", "pyro", "demoman", "heavy", "engineer", "medic", "sniper", "spy"];

/** Q61: a `killed:<class>` or `diedto:<class>` sort, read back. */
type ClassSort = { how: "killed" | "diedto"; cls: string };

function parseClassSort(key: string): ClassSort | null {
  const m = /^(killed|diedto):(\w+)$/.exec(key);
  return m ? { how: m[1] as ClassSort["how"], cls: m[2] } : null;
}

function classSortLabel(s: ClassSort): string {
  return s.how === "killed" ? t("Kills on {0}", { "0": capitalize(s.cls) }) : t("Deaths to {0}", { "0": capitalize(s.cls) });
}

/**
 * Q61 (Clark): sort by kills on one class or deaths to one -- "the log
 * where I killed the most Soldiers", "where a Sniper killed me most".
 */
function ClassSortPicker({ sort, onSort }: { sort: { key: string; ascending: boolean }; onSort: (s: { key: string; ascending: boolean }) => void }) {
  return (
    <label className="cf-sort" title={t("Sort by your kills on one class, or your deaths to one, from the server logs")}>
      <select value={parseClassSort(sort.key) ? sort.key : ""} onChange={(e) => onSort({ key: e.target.value || "date", ascending: false })}>
        <option value="">{t("Sort by a class…")}</option>
        <optgroup label={t("Most kills on")}>
          {NINE.map((c) => (
            <option key={c} value={`killed:${c}`}>{classSortLabel({ how: "killed", cls: c })}</option>
          ))}
        </optgroup>
        <optgroup label={t("Most deaths to")}>
          {NINE.map((c) => (
            <option key={c} value={`diedto:${c}`}>{classSortLabel({ how: "diedto", cls: c })}</option>
          ))}
        </optgroup>
      </select>
    </label>
  );
}

/** "1 Feb – 14 Mar 2026". */
function stretch(a: number, b: number): string {
  return `${formatDate(a)} – ${formatDate(b, true)}`;
}

/**
 * A divider in the match list: the tournament the rows below were played
 * around, with its division, its officials' dates and how many; or, where
 * the list leaves one, a quiet line for the games between tournaments.
 */
function TournamentRow({ t: x, span }: { t: Tournament | null; span: number }) {
  if (!x) {
    return (
      <tr className="tourney-row tourney-none" aria-hidden>
        <td colSpan={span}>
          <span className="tourney-rule" />
          <span className="tourney-between">{t("Between tournaments")}</span>
          <span className="tourney-rule" />
        </td>
      </tr>
    );
  }
  return (
    <tr className={`tourney-row tourney-${x.kind}`}>
      <td colSpan={span}>
        <span className="tourney-head">
          <Etf2lMark size={16} />
          <strong className="tourney-name">{x.name}</strong>
          {x.division && <DivisionBadge d={{ name: x.division, tier: Math.floor(divisionTier(x.division)) }} />}
          <span className="tourney-meta">
            {stretch(x.first, x.last)} · {x.officials === 1 ? t("1 official") : t("{0} officials", { "0": x.officials })}
          </span>
        </span>
      </td>
    </tr>
  );
}

/** The period's season above the rows, in a tournament divider's look. */
function PeriodRow({ name, from, to, total, span }: { name: string; from: number | null; to: number | null; total: number; span: number }) {
  // A period's days are UTC days (lib/period), so they are written in UTC:
  // in local time a day's last second is already the next day east of
  // Greenwich, and 10 Sept read as 11. Custom dates may have one end open.
  const day = (x: number, year: boolean) =>
    new Date(x * 1000).toLocaleDateString(locale(), { day: "numeric", month: "short", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
  const when =
    from !== null && to !== null
      ? `${day(from, new Date(from * 1000).getUTCFullYear() !== new Date(to * 1000).getUTCFullYear())} – ${day(to, true)}`
      : from !== null
        ? t("from {0}", { "0": day(from, true) })
        : t("up to {0}", { "0": day(to as number, true) });
  return (
    <tr className="tourney-row tourney-period">
      <td colSpan={span}>
        <span className="tourney-head">
          <strong className="tourney-name">{name}</strong>
          <span className="tourney-meta">
            {when} · {t("{0} match{1}", { "0": total.toLocaleString(), "1": total === 1 ? "" : "es" })}
          </span>
        </span>
      </td>
    </tr>
  );
}

/** A column heading that sorts: click to use it, click again to flip it. */
function SortHead(props: {
  col: { key: string; label: string; num?: boolean; title?: string };
  sort: { key: string; ascending: boolean };
  onSort: (s: { key: string; ascending: boolean }) => void;
}) {
  const { col, sort, onSort } = props;
  const on = sort.key === col.key;
  return (
    <th
      className={`sortable${col.num ? " num" : ""}${on ? " sorted" : ""}`}
      title={col.title ? t(col.title) : t("Sort by date")}
      aria-sort={on ? (sort.ascending ? "ascending" : "descending") : "none"}
      tabIndex={0}
      onClick={() => onSort({ key: col.key, ascending: on ? !sort.ascending : false })}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSort({ key: col.key, ascending: on ? !sort.ascending : false });
        }
      }}
    >
      {t(col.label)}
      {on && <span className="sort-arrow">{sort.ascending ? " ▴" : " ▾"}</span>}
    </th>
  );
}

/**
 * Q58 (Flashy): import a log from here, not only from Settings. A log id
 * or logs.tf link, fetched now; a log you are in opens straight away.
 */
function ImportLog({ onOpen }: { onOpen: (logId: number) => void }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Opens toward the room it has: leftward from the row's right end, or
  // rightward when a narrow window has wrapped the button to the left.
  const [toRight, setToRight] = useState(false);

  // A click anywhere else, or Escape with the focus anywhere, closes it (as
  // the column picker does); the input is disabled while fetching, so its own
  // Escape handler was not enough.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  async function add() {
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const got = await api.importLog(text.trim());
      setText("");
      void qc.invalidateQueries({ queryKey: ["matches"] });
      void qc.invalidateQueries({ queryKey: ["index_stats"] });
      void qc.invalidateQueries({ queryKey: ["failed_logs"] });
      if (got.yours) {
        setOpen(false);
        // A part of a combined log is shown as the combined one (Q71).
        onOpen(got.partOf ?? got.logId);
      } else {
        setNote(t("Added. You are not in this one, so it joins the pool everyone is rated against rather than your match list."));
      }
    } catch (e) {
      setError(friendlyText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fi-import" ref={box}>
      <button
        className={open ? "km-chip on" : "km-chip"}
        onClick={(e) => {
          setToRight(e.currentTarget.getBoundingClientRect().right < 420);
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        title={t("Add a log by its id or logs.tf link")}
      >
        <span aria-hidden>＋</span> {t("Import")}
      </button>
      {open && (
        <div className={toRight ? "fi-import-pop to-right" : "fi-import-pop"} role="dialog" aria-label={t("Import a log")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void add();
            }}
          >
            <input autoFocus value={text} placeholder="https://logs.tf/4042136" onChange={(e) => setText(e.target.value)} disabled={busy} />
            <button type="submit" className="primary" disabled={busy || !text.trim()}>{busy ? <><Spinner /> {t("Fetching…")}</> : t("Add it")}</button>
          </form>
          <span className="hint">{t("A log id or logs.tf link. Fetched now, not at the next sync.")}</span>
          {note && <span className="hint">{note}</span>}
          {error && <span className="error">{error}</span>}
        </div>
      )}
    </div>
  );
}

function MatchRow({ m, onOpen, classCol, cols, scales }: { m: MatchSummary; onOpen: (logId: number) => void; classCol: boolean; cols: StatCol[]; scales: StatScales | undefined }) {
  const me = m.me;
  const [rMine, rTheirs] =
    me?.team === "Blue" ? [m.blueScore, m.redScore] : [m.redScore, m.blueScore];
  // Q55 (Clark): an official shows ETF2L's result; the logs' rounds, which
  // in stopwatch are not the same, are in its tooltip.
  const etf2l = m.context?.kind === "official" ? m.context.official?.score ?? null : null;
  const [mine, theirs] = etf2l ?? [rMine, rTheirs];
  const result = etf2l ? (etf2l[0] > etf2l[1] ? "W" : etf2l[0] < etf2l[1] ? "L" : "T") : me?.result;
  // A combined log's own map field is free text; its resolved maps are not.
  const maps = [...new Set(m.maps)];
  const { mode, name } = splitMap(maps.length === 1 ? maps[0] : m.map);

  return (
    <tr
      className="clickable"
      tabIndex={0}
      onClick={() => onOpen(m.logId)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen(m.logId);
      }}
    >
      <td className="muted nowrap">{formatDate(m.playedAt)}</td>
      <td className="nowrap" title={maps.length > 0 ? maps.join(", ") : m.map ?? t("Map not recorded in the log")}>
        {maps.length > 1 ? (
          <span className="multi-map">
            {maps.map((x) => splitMap(x).name).join(" · ")}
          </span>
        ) : (
          <>
            {mode && <span className={`mode mode-${mode}`}>{mode}</span>}
            <span className={name ? "" : "muted"}>{name ?? t("unknown")}</span>
          </>
        )}
      </td>
      <td className="nowrap class-cell">
        {me?.mainClass ? (
          <>
            <ClassIcon cls={me.mainClass} size={20} /> {capitalize(me.mainClass)}
          </>
        ) : (
          <span className="muted">—</span>
        )}
      </td>
      <td className="nowrap">
        {me ? (
          <span className={`result result-${result}`}>
            {result}{" "}
            <span className="score" title={etf2l ? t("ETF2L's result; rounds in the logs {0}–{1}", { "0": rMine ?? "?", "1": rTheirs ?? "?" }) : undefined}>
              {mine ?? "?"}–{theirs ?? "?"}
            </span>
          </span>
        ) : (
          <span className="muted">{t("not in log")}</span>
        )}
      </td>
      {classCol && (
        <td className="num" title={m.classCount === null ? t("No server log for this match yet") : undefined}>
          {m.classCount ?? <span className="muted">—</span>}
        </td>
      )}
      {cols.map((c) => {
        if (c.key === "kills") return <td key={c.key} className="num nowrap">{me ? `${me.kills} / ${me.deaths} / ${me.assists}` : ""}</td>;
        if (c.key === "rating")
          return (
            <td key={c.key} className="num">
              {m.rating === null ? <span className="muted">–</span> : <span className="sb-rating"><RatingValue v={m.rating} /></span>}
            </td>
          );
        const v = me ? c.value(me, m) : null;
        // DPM and accuracy on their class's colours, on this map where it
        // has a scale: the scoreboard's pills.
        if ((c.key === "dpm" || c.key === "acc") && me && v !== null && v !== undefined)
          return (
            <td key={c.key} className="num">
              <TierPill text={c.fmt ? c.fmt(v) : String(v)} tier={tierOf(scales, me.mainClass, c.key === "dpm" ? "dpm" : "accuracy", v, m.mapKey)} cls={me.mainClass} fmt={c.fmt} />
            </td>
          );
        return (
          <td key={c.key} className="num">
            {v === null || v === undefined ? (me ? <span className="muted">–</span> : "") : c.fmt ? c.fmt(v) : v}
          </td>
        );
      })}
      <td className="title-cell">
        <RglLinkTag logId={m.logId} />
        {m.context ? (
          <KindPicker logId={m.logId} c={m.context} />
        ) : (
          m.league && <span className="badge badge-league">{m.league.toUpperCase()}</span>
        )}
        {m.parts > 0 && (
          <span className="badge badge-parts" title={t("Combined from {parts} logs; open the match to see them", { parts: m.parts })}>
            {m.parts} {m.parts === 1 ? t("log") : t("logs")}
          </span>
        )}
        {m.hasDemo && (
          <span className="badge badge-pov" title={t("Your recording of this match is on this machine")}>{t("POV")}</span>
        )}
        {m.demosTfId && (
          <span className="badge badge-demo" title={t("STV demo on demos.tf (#{demosTfId})", { demosTfId: m.demosTfId })}>{t("STV")}</span>
        )}
        {m.context?.oppName ? (
          <span title={m.title ?? undefined}>
            <span className="muted">{t("vs")}</span> {m.context.oppName}
          </span>
        ) : (
          <span className="muted">{m.title ?? t("log {logId}", { logId: m.logId })}</span>
        )}
      </td>
    </tr>
  );
}
