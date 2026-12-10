import { useMemo, useState } from "react";
import { ApiError } from "../ApiError";
import { friendlyText } from "../../lib/apierror";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { Etf2lMatchPage, Fixture, LeagueMatch, LineupPlayer, ResultRow, TeamRosterRow } from "../../api/types";
import { formatDate, rating } from "../../lib/format";
import { openPlayer, openTeam } from "../../lib/goto";
import { openOnKey } from "../../lib/rows";
import { t, tx } from "../../lib/i18n";
import { CLASS_ORDER } from "../analysis/common";
import { ClassIcon } from "../ClassIcon";
import { Seg } from "../analysis/MapChrome";
import { DivisionBadge } from "../players/PlayerProfile";
import { TeamAvatar, useFixtures, wl } from "../teams/TeamsPage";
import { useYourTeams } from "../teams/YourTeams";
import { Countdown, clockTime, fullDate } from "./Countdown";
import { laneOf, tierOf } from "./Brackets";
import { CommentList } from "./Recruitment";
import { WeekCalendar } from "./Calendar";
import { CareerChip, OpponentStrength, useLineupRatings, type StrengthSource } from "../match/OpponentStrength";
import { roleClass, unitLabel } from "../../lib/gameformat";
import { Etf2lMark } from "../Etf2lMark";
import { Loading, Spinner } from "../Spinner";
import { balanceWrap } from "../../lib/balance";

/**
 * The ETF2L tab's Matches (Q74, Flashy; PLAN §27): what is coming, with a
 * countdown each, and what was just played; and a page for one official --
 * its score or countdown, maps, lineups with ratings, head-to-head, logs.
 */

/** A row the whole of which opens the match; a team's name opens the team. */
function rowKeys(open: () => void) {
  return {
    role: "link",
    tabIndex: 0,
    onClick: open,
    onKeyDown: openOnKey(open),
  } as const;
}

function TeamLink({ x, onTeam }: { x: { id: number; name: string; avatar: string | null }; onTeam: (id: number) => void }) {
  return (
    <button
      className="e2-team"
      onClick={(e) => {
        e.stopPropagation();
        onTeam(x.id);
      }}
      title={t("Open {0}", { "0": x.name })}
    >
      <TeamAvatar src={x.avatar} />
      <span>{x.name}</span>
    </button>
  );
}

/**
 * The cup a match is part of, or null for a league season's own divisions
 * (Flashy: "the main divisions are open to prem, the zombies and whatever are
 * just halloween ones, there should be like a destinction that they are just
 * for a fun cup"). A one-night cup's brackets have names of their own
 * (Vampires, Werewolves), which are not league tiers.
 */
export function cupOf(competition: string | undefined): string | null {
  if (!competition || !/cup/i.test(competition)) return null;
  return competition.split(":")[0].trim();
}

/** A match's division: the league's in its tier's colour, a cup's marked as one. */
function MatchDivision({ division, tier, competition }: { division: string | null; tier: number | null; competition?: string }) {
  const cup = cupOf(competition);
  if (!division) return null;
  if (cup)
    return (
      <span className="div-badge div-cup" title={t("{0}: a cup's bracket, not a league division", { "0": cup })}>
        <span className="div-cup-tag">{t("Cup")}</span>
        {division}
      </span>
    );
  return tier !== null ? <DivisionBadge d={{ name: division, tier }} /> : null;
}

export function FixtureRow(props: { f: Fixture; mine: Set<number>; onTeam: (id: number) => void; onOpen: () => void; showDay?: boolean; showRound?: boolean }) {
  const { f, mine, onTeam, onOpen, showDay, showRound } = props;
  const ours = mine.has(f.clan1.id) || mine.has(f.clan2.id);
  return (
    <li className={`e2-fx${ours ? " ours" : ""}${showRound ? " with-round" : ""}`} {...rowKeys(onOpen)} title={t("Open the match")}>
      <span className="e2-fx-time" title={fullDate(f.time)}>
        {showDay && <span className="muted">{formatDate(f.time)} </span>}
        {clockTime(f.time)}
      </span>
      <Countdown time={f.time} />
      <span className="e2-fx-div">
        <MatchDivision division={f.division} tier={f.tier} competition={f.competition} />
      </span>
      <span className="e2-fx-teams">
        <TeamLink x={f.clan1} onTeam={onTeam} />
        <span className="e2-vs">{t("vs")}</span>
        <TeamLink x={f.clan2} onTeam={onTeam} />
      </span>
      {showRound && <span className="e2-fx-round muted">{f.week !== null ? t("Week {0}", { "0": f.week }) : (f.round ?? "")}</span>}
      <span className="e2-fx-h2h muted" title={t("Head-to-head in officials")}>
        {f.h2h.played > 0 ? wl(f.h2h) : ""}
      </span>
    </li>
  );
}

/** A played official on one line: the winner bold, the score between. */
export function ResultLine({ r, mine, onTeam, onOpen }: { r: ResultRow; mine: Set<number>; onTeam: (id: number) => void; onOpen: () => void }) {
  const ours = mine.has(r.clan1.id) || mine.has(r.clan2.id);
  const a = r.r1 ?? 0;
  const b = r.r2 ?? 0;
  return (
    <li className={ours ? "e2-rl ours" : "e2-rl"} {...rowKeys(onOpen)} title={t("Open the match")}>
      <span className="e2-fx-time muted" title={fullDate(r.time)}>
        {formatDate(r.time)}
      </span>
      <span className="e2-fx-div">
        <MatchDivision division={r.division} tier={r.tier} competition={r.competition} />
      </span>
      <span className={a > b ? "e2-rl-side l won" : "e2-rl-side l"}>
        <TeamLink x={r.clan1} onTeam={onTeam} />
      </span>
      <span className="e2-rl-score">
        {r.r1 ?? "–"}
        <span className="e2-rl-dash">:</span>
        {r.r2 ?? "–"}
      </span>
      <span className={b > a ? "e2-rl-side r won" : "e2-rl-side r"}>
        <TeamLink x={r.clan2} onTeam={onTeam} />
      </span>
      <span className="e2-rl-note muted">{r.defaultWin ? t("default") : (r.round ?? "")}</span>
    </li>
  );
}

// ---- The Matches page -----------------------------------------------------

type Mode = "upcoming" | "week" | "results";

/** "Today", "Tomorrow" or the date, for a day's heading. */
function dayLabel(time: number): string {
  const d = new Date(time * 1000);
  const today = new Date();
  const off = Math.round(
    (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000,
  );
  if (off === 0) return t("Today");
  if (off === 1) return t("Tomorrow");
  if (off === -1) return t("Yesterday");
  return new Date(time * 1000).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
}

/** Rows grouped by their local day, in the order given. */
function byDay<T>(rows: T[], time: (r: T) => number): Array<[string, T[]]> {
  const out: Array<[string, T[]]> = [];
  for (const r of rows) {
    const label = dayLabel(time(r));
    const last = out[out.length - 1];
    if (last && last[0] === label) last[1].push(r);
    else out.push([label, [r]]);
  }
  return out;
}

export function MatchesPage({ onTeam, onMatch }: { onTeam: (id: number) => void; onMatch: (id: number, f?: Fixture) => void }) {
  // The week as a calendar first: the upcoming list is on Home already (Flashy).
  const [mode, setMode] = useState<Mode>("week");
  const [division, setDivision] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [limit, setLimit] = useState(60);
  const fixtures = useFixtures();
  const results = useQuery({ queryKey: ["recent_results", limit], queryFn: () => api.getRecentResults(limit), enabled: mode !== "upcoming", placeholderData: keepPreviousData });
  const my = new Set(useYourTeams().map((e) => e.teamId));
  // A division is picked with its cup, as a cup's bracket can share a
  // league division's name.
  const keyOf = (x: { division: string | null; competition?: string }) => `${cupOf(x.competition) ?? ""}\u0000${x.division ?? ""}`;
  const keep = (x: { division: string | null; competition?: string; clan1: { id: number }; clan2: { id: number } }) =>
    (division === "" || keyOf(x) === division) && (!onlyMine || my.has(x.clan1.id) || my.has(x.clan2.id));
  // The league's divisions by tier, then each cup's brackets under its name.
  const divisions = useMemo(() => {
    const all = [...fixtures, ...(results.data ?? [])];
    const groups = new Map<string, Map<string, number>>();
    for (const x of all) {
      if (!x.division) continue;
      const cup = cupOf(x.competition) ?? "";
      const g = groups.get(cup) ?? new Map<string, number>();
      if (!g.has(x.division)) g.set(x.division, x.tier ?? 9);
      groups.set(cup, g);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b)))
      .map(([cup, g]) => ({ cup, divisions: [...g.entries()].sort((a, b) => (cup === "" ? a[1] - b[1] : a[0].localeCompare(b[0]))).map(([d]) => d) }));
  }, [fixtures, results.data]);
  const upcoming = fixtures.filter(keep);
  const played = (results.data ?? []).filter(keep);
  return (
    <>
      <header className="ts-pagehead">
        <span className="ts-eyebrow">{t("ETF2L Highlander")}</span>
        <h1>{t("Matches")}</h1>
      </header>
      <div className="e2-filters" ref={balanceWrap}>
        <Seg
          label={t("Matches")}
          value={mode}
          onChange={setMode}
          options={[
            { v: "week", label: t("Week") },
            { v: "upcoming", label: tx("Upcoming ({0})", { "0": fixtures.length }) },
            { v: "results", label: t("Results") },
          ]}
        />
        <label className="km-field">
          <span>{t("Division")}</span>
          <select value={division} onChange={(e) => setDivision(e.target.value)}>
            <option value="">{t("All divisions")}</option>
            {divisions.map(({ cup, divisions: ds }) => (
              <optgroup key={cup} label={cup === "" ? t("League") : t("{0} (cup)", { "0": cup })}>
                {ds.map((d) => (
                  <option key={d} value={`${cup}\u0000${d}`}>
                    {d}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        {my.size > 0 && (
          <label className="check">
            <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} />
            {t("Only my teams")}
          </label>
        )}
      </div>

      {mode === "upcoming" &&
        (upcoming.length === 0 ? (
          <section className="panel e2-panel">
            <p className="hint">{fixtures.length === 0 ? t("No officials are scheduled on ETF2L right now.") : t("No officials match these filters.")}</p>
          </section>
        ) : (
          byDay(upcoming, (f) => f.time).map(([day, rows]) => (
            <section key={day} className="panel e2-panel">
              <div className="e2-panel-head">
                <h2>{day}</h2>
                <span className="muted">{rows.length === 1 ? t("1 match") : tx("{0} matches", { "0": rows.length })}</span>
              </div>
              <ol className="e2-fixtures">
                {rows.map((f) => (
                  <FixtureRow key={f.matchId} f={f} mine={my} onTeam={onTeam} onOpen={() => onMatch(f.matchId, f)} />
                ))}
              </ol>
            </section>
          ))
        ))}

      {mode === "week" && <WeekCalendar fixtures={upcoming} results={played} mine={my} onMatch={onMatch} />}

      {mode === "results" && (
        <>
          {results.isPending && <Loading>{t("Loading results…")}</Loading>}
          {results.isError && <ApiError error={results.error} />}
          {results.data && played.length === 0 && (
            <section className="panel e2-panel">
              <p className="hint">{t("No results match these filters.")}</p>
            </section>
          )}
          {byDay(played, (r) => r.time).map(([day, rows]) => (
            <section key={day} className="panel e2-panel">
              <div className="e2-panel-head">
                <h2>{day}</h2>
                <span className="muted">{rows.length === 1 ? t("1 match") : tx("{0} matches", { "0": rows.length })}</span>
              </div>
              <ol className="e2-results-list">
                {rows.map((r) => (
                  <ResultLine key={r.matchId} r={r} mine={my} onTeam={onTeam} onOpen={() => onMatch(r.matchId)} />
                ))}
              </ol>
            </section>
          ))}
          {results.data && results.data.length >= limit && (
            <button className="km-chip e2-loadmore" onClick={() => setLimit((l) => l + 60)} disabled={results.isFetching}>
              {results.isFetching ? <><Spinner /> {t("Loading…")}</> : t("Show older results")}
            </button>
          )}
        </>
      )}
    </>
  );
}

// ---- One official ---------------------------------------------------------

const order = (c: string | null) => {
  const i = c ? CLASS_ORDER.indexOf(c === "heavyweapons" ? "heavy" : c) : -1;
  return i < 0 ? 99 : i;
};

/**
 * `sixes` (the parity pass): a 6v6 official, from the 6v6 tab -- each player
 * by their 6v6 role and rating, the sides' strength and each player's chip
 * on the 6v6 ratings, and a name opening `onPlayer` (their 6v6 profile).
 */
export function LeagueMatchPage({
  matchId,
  fixture,
  onTeam,
  onOpenLog,
  sixes = false,
  onPlayer,
}: {
  matchId: number;
  fixture?: Fixture;
  onTeam: (id: number) => void;
  onOpenLog: (logId: number) => void;
  sixes?: boolean;
  onPlayer?: (accountId: number) => void;
}) {
  const q = useQuery({ queryKey: ["league_match", matchId], queryFn: () => api.getLeagueMatch(matchId) });
  // The match's own etf2l.org page: schedule, per-map results, demos, comments.
  const pq = useQuery({ queryKey: ["match_page", matchId], queryFn: () => api.getMatchPage(matchId), staleTime: 2 * 60_000 });
  const page = pq.data ?? null;
  const fromList = useFixtures().find((f) => f.matchId === matchId);
  const fx = fixture ?? fromList;
  if (q.isPending) return <Loading>{t("Loading the match…")}</Loading>;
  if (q.isError) return <ApiError error={q.error} />;
  const m = q.data;
  // Known to the database (played or listed in its season), to ETF2L's list
  // of scheduled matches, or only to its own page on etf2l.org: a player's
  // or team's older officials, from before the seasons read.
  const head = m ?? (fx ? fromFixture(fx) : page ? fromPage(matchId, page) : null);
  if (!head) return pq.isPending ? <Loading>{t("Reading the match's page on ETF2L…")}</Loading> : <p className="hint">{t("This match is not in the officials read so far.")}</p>;
  const played = head.r1 !== null || head.defaultWin;
  const time = fx?.time ?? head.time;
  const maps = m?.maps ?? [];
  const players = m?.players ?? [];
  // Mercs ETF2L lists with no team whose side no log shows: their own row,
  // as ETF2L's "Unrostered".
  const unplaced = players.filter((p) => p.teamId !== head?.clan1.id && p.teamId !== head?.clan2.id);
  const url = m?.url ?? `https://etf2l.org/matches/${matchId}/`;
  const a = head.r1 ?? 0;
  const b = head.r2 ?? 0;
  const of: StrengthSource = sixes ? { format: "sixes", before: time > 0 ? time : Math.floor(Date.now() / 1000) } : { format: "hl" };
  const lineup = (rows: LineupPlayer[]) => <Lineup rows={rows} of={of} onPlayer={onPlayer} />;

  const side = (x: ResultRow["clan1"], end: "l" | "r", won: boolean) => (
    <button className={`e2-nm-team ${end}${played && won ? " won" : ""}`} onClick={() => onTeam(x.id)} title={t("Open {0}", { "0": x.name })}>
      <TeamAvatar src={x.avatar} />
      <span>{x.name}</span>
    </button>
  );

  return (
    <article className="e2-match">
      <section className="e2-nm e2-match-hero">
        <div className="e2-nm-top">
          <span className="e2-nm-what">
            {head.division && head.tier !== null && <DivisionBadge d={{ name: head.division, tier: head.tier }} />}
            <span className="muted">{[t("Season {0}", { "0": head.season }), head.round].filter(Boolean).join(" · ")}</span>
          </span>
          {time > 0 && (
            <span className="muted" title={fullDate(time)}>
              {formatDate(time, true)} · {clockTime(time)}
            </span>
          )}
        </div>
        <div className="e2-nm-row">
          {side(head.clan1, "l", a > b)}
          <div className="e2-nm-mid">
            {played ? (
              <span className="e2-score">
                <span className={a > b ? "won" : undefined}>{head.r1 ?? "–"}</span>
                <span className="e2-rl-dash">:</span>
                <span className={b > a ? "won" : undefined}>{head.r2 ?? "–"}</span>
              </span>
            ) : time > 0 ? (
              <Countdown time={time} big />
            ) : (
              <span className="muted">{t("Not scheduled yet")}</span>
            )}
            {head.defaultWin && <span className="muted">{t("won by default")}</span>}
          </div>
          {side(head.clan2, "r", b > a)}
        </div>
        {!played && (page || fx) && (
          <div className="e2-nm-foot">
            <span className="muted">
              {page && page.maps.length > 0
                ? page.maps.map((x) => x.map ?? t("TBD")).join(" · ")
                : fx && fx.maps.length > 0
                  ? fx.maps.join(" · ")
                  : t("Maps still to be picked")}
            </span>
          </div>
        )}
      </section>

      <div className="e2-match-grid">
        <div className="e2-main">
          {page && page.maps.some((x) => x.map !== null) ? (
            <section className="panel e2-panel">
              <div className="e2-panel-head">
                <h2>{t("Maps")}</h2>
              </div>
              <div className="mp-maps">
                {page.maps.map((x, i) => (
                  <div key={i} className={x.map ? "mp-map" : "mp-map tbd"}>
                    {x.image ? <img src={x.image} alt="" loading="lazy" /> : <span className="mp-map-img" aria-hidden />}
                    <span className="mp-map-name">{x.map ?? t("To be decided")}</span>
                    {x.score && (
                      <span className="e2-map-score">
                        <span className={x.score[0] > x.score[1] ? "won" : undefined}>{x.score[0]}</span>
                        <span className="e2-rl-dash">:</span>
                        <span className={x.score[1] > x.score[0] ? "won" : undefined}>{x.score[1]}</span>
                      </span>
                    )}
                    {x.logs.length > 0 && (
                      <span className="mp-logs">
                        {x.logs.map((id) => {
                          const stored = (m?.logs.some((l) => l.logId === id && l.stored) ?? false) || page.storedLogs.includes(id);
                          return <LogButton key={id} logId={id} label={t("Log")} stored={stored} matchId={matchId} onOpenLog={onOpenLog} />;
                        })}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ) : maps.length > 0 && (
            <section className="panel e2-panel">
              <div className="e2-panel-head">
                <h2>{t("Maps")}</h2>
              </div>
              <ol className="e2-maps">
                {maps.map((x, i) => (
                  <li key={i}>
                    <span className="e2-map-name">{x.map}</span>
                    <span className="e2-map-score">
                      <span className={x.clan1 > x.clan2 ? "won" : undefined}>{x.clan1}</span>
                      <span className="e2-rl-dash">:</span>
                      <span className={x.clan2 > x.clan1 ? "won" : undefined}>{x.clan2}</span>
                    </span>
                    {x.goldenCap && <span className="muted">{t("golden cap")}</span>}
                  </li>
                ))}
              </ol>
            </section>
          )}
          <section className="panel e2-panel">
            <div className="e2-panel-head">
              <h2>{played && players.length > 0 ? t("Lineups") : t("Recent lineups")}</h2>
              {!(played && players.length > 0) && <span className="muted">{t("who played each team's latest officials")}</span>}
            </div>
            {played && players.length > 0 && (
              <OpponentStrength
                sides={[
                  { label: head.clan1.name, tone: "a", players: players.filter((x) => x.teamId === head.clan1.id).map((x) => ({ accountId: x.accountId, class: x.class })) },
                  { label: head.clan2.name, tone: "b", players: players.filter((x) => x.teamId === head.clan2.id).map((x) => ({ accountId: x.accountId, class: x.class })) },
                ]}
                score={[head.r1, head.r2]}
                of={of}
              />
            )}
            <div className="e2-lineups">
              {played && players.length > 0 ? (
                <>
                  <div>
                    <h3 className="e2-lu-team">{head.clan1.name}</h3>
                    {lineup(players.filter((p) => p.teamId === head.clan1.id))}
                  </div>
                  <div>
                    <h3 className="e2-lu-team">{head.clan2.name}</h3>
                    {lineup(players.filter((p) => p.teamId === head.clan2.id))}
                  </div>
                  {unplaced.length > 0 && (
                    <div className="e2-lu-unrostered">
                      <h3 className="e2-lu-team">
                        {t("Unrostered")} <span className="muted">{t("mercs no log puts on a side")}</span>
                      </h3>
                      {lineup(unplaced)}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <h3 className="e2-lu-team">{head.clan1.name}</h3>
                    <RecentLineup teamId={head.clan1.id} of={of} onPlayer={onPlayer} />
                  </div>
                  <div>
                    <h3 className="e2-lu-team">{head.clan2.name}</h3>
                    <RecentLineup teamId={head.clan2.id} of={of} onPlayer={onPlayer} />
                  </div>
                </>
              )}
            </div>
          </section>
          {page && (
            <section className="panel e2-panel">
              <div className="e2-panel-head">
                <h2>{page.comments.length === 1 ? t("1 comment") : tx("{0} comments", { "0": page.comments.length })}</h2>
              </div>
              {page.comments.length === 0 ? <p className="hint">{t("No comments yet.")}</p> : <CommentList comments={page.comments} />}
            </section>
          )}
          {pq.isPending && <Loading>{t("Reading the match's page on ETF2L…")}</Loading>}
        </div>
        <aside className="e2-rail">
          {page && <ScheduleCard page={page} />}
          <Meetings m={m} fx={fx} head={head} />
          {m && m.logs.length > 0 && (
            <section className="panel e2-panel">
              <div className="e2-panel-head">
                <h2>{t("Logs")}</h2>
              </div>
              <div className="e2-logs">
                {m.logs.map((l) => (
                  <LogButton key={l.logId} logId={l.logId} label={l.map ?? `#${l.logId}`} stored={l.stored} matchId={matchId} onOpenLog={onOpenLog} />
                ))}
              </div>
            </section>
          )}
          {page && page.demos.length > 0 && (
            <section className="panel e2-panel">
              <div className="e2-panel-head">
                <h2>{t("Demos")}</h2>
              </div>
              <ul className="mp-demos">
                {page.demos.map((d, i) => (
                  <li key={i}>
                    <button className="e2-more" onClick={() => void api.openExternal(d.link)}>
                      {d.label} ↗
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <button className="km-chip e2-etf2l-link" onClick={() => void api.openExternal(url)}>
            <Etf2lMark size={14} /> {t("Open on ETF2L")} ↗
          </button>
        </aside>
      </div>
    </article>
  );
}

/** A fixture from ETF2L's scheduled list, read as a match not yet in the database. */
function fromFixture(f: Fixture): ResultRow {
  return {
    matchId: f.matchId,
    competition: f.competition,
    time: f.time,
    season: f.season ?? 0,
    division: f.division,
    tier: f.tier,
    round: f.round,
    week: f.week,
    stage: "regular",
    clan1: f.clan1,
    clan2: f.clan2,
    r1: null,
    r2: null,
    defaultWin: false,
  };
}

function Lineup({ rows, of = { format: "hl" }, onPlayer = openPlayer }: { rows: LineupPlayer[]; of?: StrengthSource; onPlayer?: (accountId: number) => void }) {
  // 6v6: `class` is the role played ("pocket"), drawn as its class.
  const sixes = of.format === "sixes";
  const icon = (c: string | null) => (sixes && c ? roleClass(c) : c);
  const sorted = [...rows].sort((x, y) => order(icon(x.class)) - order(icon(y.class)) || x.name.localeCompare(y.name));
  // Each player's logs.tf career beside their rating here (Q78); in 6v6,
  // their 6v6 rating from before this match.
  const { by } = useLineupRatings(rows.map((r) => ({ accountId: r.accountId, class: r.class })), of);
  if (sorted.length === 0) return <p className="hint">{t("Not read yet.")}</p>;
  return (
    <ol className="e2-lineup">
      {sorted.map((p) => (
        <li key={p.accountId}>
          <button onClick={() => onPlayer(p.accountId)} title={sixes && p.class ? `${unitLabel(p.class)} · ${t("Open profile")}` : t("Open profile")}>
            <ClassIcon cls={icon(p.class)} size={20} />
            <span className="e2-lu-name">
              {p.name}
              {p.merc && (
                <span className="e2-lu-merc" title={t("Played for a team they were not on")}>
                  {t("merc")}
                </span>
              )}
            </span>
            <CareerChip r={by.get(p.accountId)} />
            <span className="e2-lu-rating">{rating(p.rating)}</span>
          </button>
          {p.merc && <Joined p={p} />}
        </li>
      ))}
    </ol>
  );
}

/** Whether a merc joined a team later: the one they mercked for, or another. */
function Joined({ p }: { p: LineupPlayer }) {
  if (!p.joined) return <span className="e2-lu-joined muted">{t("No team since, in the seasons read")}</span>;
  const j = p.joined;
  const same = j.teamId === p.teamId;
  return (
    <button className="e2-lu-joined" onClick={() => openTeam(j.teamId)} title={t("Open the team")}>
      <span aria-hidden>↳</span> {same ? t("Joined {0} later", { "0": j.name }) : t("Later joined {0}", { "0": j.name })}
      <span className="muted">
        {" · "}
        {tx("Season {0}", { "0": j.season })} · {formatDate(j.time)}
      </span>
    </button>
  );
}

/** Who played a team's latest officials: its own page's roster, the last nine seen. */
/** `of` 6v6: each player's chip from their 6v6 ratings, not their logs.tf
 *  Highlander career (the parity pass: seen on a 6v6 official ETF2L had
 *  not yet listed the players of). */
function RecentLineup({ teamId, of, onPlayer }: { teamId: number; of?: StrengthSource; onPlayer?: (accountId: number) => void }) {
  const q = useQuery({ queryKey: ["team", teamId], queryFn: () => api.getTeam(teamId) });
  const rows: TeamRosterRow[] = (q.data?.roster ?? []).slice().sort((x, y) => y.lastPlayed - x.lastPlayed);
  if (q.isPending) return <Loading>{t("Loading…")}</Loading>;
  const last = rows[0]?.lastPlayed ?? 0;
  // Everyone in the latest official, else the nine seen most recently.
  const lineup = rows.filter((r) => r.lastPlayed === last).length >= 6 ? rows.filter((r) => r.lastPlayed === last) : rows.slice(0, 9);
  // The roster's class and rating are Highlander's: a 6v6 page shows neither.
  const sixes = of?.format === "sixes";
  return <Lineup rows={lineup.map((r) => ({ accountId: r.accountId, name: r.name, teamId, class: sixes ? null : r.class, rating: sixes ? null : r.rating }))} of={of} onPlayer={onPlayer} />;
}

function Meetings({ m, fx, head }: { m: LeagueMatch | null | undefined; fx?: Fixture; head: ResultRow }) {
  const list = m?.meetings ?? [];
  const won = list.filter((x) => (x.scoreA ?? 0) > (x.scoreB ?? 0)).length;
  const lost = list.filter((x) => (x.scoreB ?? 0) > (x.scoreA ?? 0)).length;
  const record = list.length > 0 ? `${won}–${lost}` : fx && fx.h2h.played > 0 ? wl(fx.h2h) : null;
  return (
    <section className="panel e2-panel">
      <div className="e2-panel-head">
        <h2>{t("Head-to-head")}</h2>
        {record && (
          <span className="e2-h2h-rec" title={t("From {0}'s side", { "0": head.clan1.name })}>
            {record}
          </span>
        )}
      </div>
      {record === null && <p className="hint">{t("First meeting in an official")}</p>}
      {list.length > 0 && (
        <ol className="e2-meetings">
          {list.slice(0, 8).map((x) => (
            <li key={x.matchId}>
              <span className="muted">{x.time ? formatDate(x.time, true) : t("Season {0}", { "0": x.season })}</span>
              <span className="e2-map-score">
                <span className={(x.scoreA ?? 0) > (x.scoreB ?? 0) ? "won" : undefined}>{x.scoreA ?? "–"}</span>
                <span className="e2-rl-dash">:</span>
                <span className={(x.scoreB ?? 0) > (x.scoreA ?? 0) ? "won" : undefined}>{x.scoreB ?? "–"}</span>
              </span>
              <span className="muted">{x.defaultWin ? t("default") : (x.division ?? "")}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// ---- A season's fixtures and results, week by week -------------------------

/** What a round is called in the list: "Week 3", or the playoff stage. */
function roundOf(r: ResultRow): string {
  // A playoff round by its name: its week number is the playoffs' own.
  if (laneOf(r) !== "group" && r.round) return r.round;
  return r.week !== null ? t("Week {0}", { "0": r.week }) : (r.round ?? t("Unscheduled"));
}

export function SeasonFixtures({ season, onTeam, onMatch }: { season: number; onTeam: (id: number) => void; onMatch: (id: number) => void }) {
  const q = useQuery({ queryKey: ["season_results", season], queryFn: () => api.getSeasonResults(season), staleTime: 5 * 60_000 });
  const my = new Set(useYourTeams().map((e) => e.teamId));
  const rows = q.data ?? [];
  // Rounds in the order they were played.
  const rounds = useMemo(() => {
    const out: string[] = [];
    for (const r of rows) {
      const k = roundOf(r);
      if (!out.includes(k)) out.push(k);
    }
    return out;
  }, [rows]);
  // Open on the round being played: the first with a match not yet scored.
  const current = rounds.find((k) => rows.some((r) => roundOf(r) === k && r.r1 === null && !r.defaultWin)) ?? rounds[rounds.length - 1];
  const [picked, setPicked] = useState<string | null>(null);
  const round = picked && rounds.includes(picked) ? picked : current;
  if (q.isPending) return <Loading>{t("Loading the fixtures…")}</Loading>;
  if (rows.length === 0) return null;
  const inRound = rows.filter((r) => roundOf(r) === round);
  const divisions: Array<[string, ResultRow[]]> = [];
  for (const r of [...inRound].sort((a, b) => (a.tier ?? 9) - (b.tier ?? 9))) {
    const d = r.division ?? t("Other");
    const last = divisions[divisions.length - 1];
    if (last && last[0] === d) last[1].push(r);
    else divisions.push([d, [r]]);
  }
  return (
    <>
      <h2 className="ts-section">{t("Fixtures & results")}</h2>
      <div className="e2-rounds" role="tablist" aria-label={t("Round")}>
        {rounds.map((k) => (
          <button key={k} role="tab" aria-selected={k === round} className={k === round ? "on" : undefined} onClick={() => setPicked(k)}>
            {k}
            {k === current && <span className="e2-round-now" aria-hidden />}
          </button>
        ))}
      </div>
      <div className="e2-round-grid">
        {divisions.map(([d, list]) => (
          <section key={d} className="panel e2-panel">
            <div className="e2-panel-head">
              <h2>{d}</h2>
              <span className="muted">{list.length === 1 ? t("1 match") : tx("{0} matches", { "0": list.length })}</span>
            </div>
            <ol className="e2-results-list e2-round-list">
              {list.map((r) =>
                r.r1 !== null || r.defaultWin ? (
                  <ResultLine key={r.matchId} r={r} mine={my} onTeam={onTeam} onOpen={() => onMatch(r.matchId)} />
                ) : (
                  <UpcomingLine key={r.matchId} r={r} mine={my} onTeam={onTeam} onOpen={() => onMatch(r.matchId)} />
                ),
              )}
            </ol>
          </section>
        ))}
      </div>
    </>
  );
}

/** A match of the season not played yet: its date and countdown, the two sides. */
export function UpcomingLine({ r, mine, onTeam, onOpen }: { r: ResultRow; mine: Set<number>; onTeam: (id: number) => void; onOpen: () => void }) {
  const ours = mine.has(r.clan1.id) || mine.has(r.clan2.id);
  return (
    <li className={ours ? "e2-rl ours" : "e2-rl"} {...rowKeys(onOpen)} title={t("Open the match")}>
      <span className="e2-fx-time muted" title={r.time > 0 ? fullDate(r.time) : undefined}>
        {r.time > 0 ? formatDate(r.time) : "—"}
      </span>
      <span className="e2-fx-div">{r.time > 0 && <Countdown time={r.time} />}</span>
      <span className="e2-rl-side l">
        <TeamLink x={r.clan1} onTeam={onTeam} />
      </span>
      <span className="e2-rl-score e2-rl-vs">{t("vs")}</span>
      <span className="e2-rl-side r">
        <TeamLink x={r.clan2} onTeam={onTeam} />
      </span>
      <span className="e2-rl-note muted">{r.time > 0 ? clockTime(r.time) : ""}</span>
    </li>
  );
}

/** When the round runs, its deadlines, when the match is set for and who
 *  sent in the result: the page's header on ETF2L. */
function ScheduleCard({ page }: { page: Etf2lMatchPage }) {
  const at = (v: number | null) => (v ? `${formatDate(v, true)} · ${clockTime(v)}` : null);
  const rows: Array<[string, string | null]> = [
    [t("Scheduled"), at(page.scheduled)],
    [t("Round"), page.roundFrom && page.roundTo ? `${formatDate(page.roundFrom)} – ${formatDate(page.roundTo, true)}` : null],
    [t("Schedule deadline"), at(page.scheduleDeadline)],
    [t("Result deadline"), at(page.resultDeadline)],
    [t("Result sent in"), page.submitted ? `${at(page.submitted)}${page.submittedBy ? ` · ${page.submittedBy}` : ""}` : null],
  ];
  const shown = rows.filter(([, v]) => v !== null);
  if (shown.length === 0) return null;
  return (
    <section className="panel e2-panel">
      <div className="e2-panel-head">
        <h2>{t("Schedule")}</h2>
      </div>
      <dl className="mp-sched">
        {shown.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** An official only its etf2l.org page knows: its teams, score and round,
 *  the season and division read from the competition's name. */
function fromPage(matchId: number, p: Etf2lMatchPage): ResultRow | null {
  if (p.teams.length < 2) return null;
  const comp = p.competition ?? "";
  const season = Number(/Season (\d+)/.exec(comp)?.[1] ?? 0);
  const division = comp.includes(":") ? comp.slice(comp.lastIndexOf(":") + 1).trim() || null : null;
  const team = (x: { id: number; name: string }) => ({ id: x.id, name: x.name, avatar: null });
  return {
    matchId,
    competition: comp,
    time: p.scheduled ?? 0,
    season,
    division,
    tier: division ? Math.floor(tierOf(division)) : null,
    round: p.round,
    week: null,
    stage: /playoff/i.test(comp) ? "Playoffs" : "regular",
    clan1: team(p.teams[0]),
    clan2: team(p.teams[1]),
    r1: p.score ? p.score[0] : null,
    r2: p.score ? p.score[1] : null,
    defaultWin: false,
  };
}

/**
 * A log of an official, opened as a full match page in the app: scoreboard,
 * matchups, kill map (Flashy: "I want to see the log like in the matches
 * page"). One that is not in your matches is fetched first, as "Add a log by
 * hand" does -- it then joins the pool everyone is rated against, and stays
 * out of your match list. logs.tf is a small link beside it.
 */
export function LogButton({ logId, label, stored, matchId, onOpenLog, onFetched }: { logId: number; label: string; stored: boolean; matchId: number; onOpenLog: (logId: number) => void; onFetched?: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    if (stored) return onOpenLog(logId);
    setBusy(true);
    setError(null);
    try {
      await api.importLog(String(logId));
      void qc.invalidateQueries({ queryKey: ["match_page", matchId] });
      void qc.invalidateQueries({ queryKey: ["league_match", matchId] });
      onFetched?.();
      onOpenLog(logId);
    } catch (e) {
      setError(friendlyText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="mp-logbtn">
      <button className="km-chip" onClick={() => void open()} disabled={busy} title={stored ? t("Open the log in the app") : t("Fetch the log and open it in the app")}>
        {busy ? <><Spinner /> {t("Fetching…")}</> : `${label} ›`}
      </button>
      <a
        className="mp-logstf"
        href={`https://logs.tf/${logId}`}
        onClick={(e) => {
          e.preventDefault();
          void api.openExternal(`https://logs.tf/${logId}`);
        }}
        title={t("Open on logs.tf")}
      >
        logs.tf ↗
      </a>
      {error && <span className="error mp-logerr">{error}</span>}
    </span>
  );
}
