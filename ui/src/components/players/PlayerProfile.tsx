import { DeepPanels } from "./DeepPanels";
import { PROFILE_KEEP_MS } from "../../lib/cachetimes";
import { ApiError } from "../ApiError";
import { friendlyError } from "../../lib/apierror";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { type Career, type CatDivision, type Etf2lRoster, type Medal, type Mvp, type Official, type PlayerProfile as Profile, type PlayerSeason } from "../../api/types";
import { formatDate, formatMonth, formatStay } from "../../lib/format";
import { openLeagueMatch, openTournament, openCompare, openRgl } from "../../lib/goto";
import "../fun/fun.css";
import { ClassIcon } from "../ClassIcon";
import { roleClass, unitLabel } from "../../lib/gameformat";
import { classLabel } from "../analysis/common";
import { locale, t, tx } from "../../lib/i18n";
import { PlayerStatsCard, RankChip } from "./PlayerStats";
import { MedalGlyph } from "./MedalGlyph";
import { Country } from "../Country";
import { BookmarkButton } from "../Bookmarks";
import { LivesOnMapTab } from "./LivesOnMap";
import { Etf2lMark } from "../Etf2lMark";
import { RglMark } from "../RglMark";
import { LogsTfCareer } from "./LogsTfCareer";
import { SortTh, useSort } from "../../lib/sort";
import { Loading } from "../Spinner";
import { StatTip } from "../StatTip";
import { Backdrop } from "../Backdrop";
import { BanTag } from "../BanTag";

/**
 * A player's profile, HLTV-style (Q35, Flashy; PLAN §26): who they are,
 * their teams season by season, their divisions and medals, their
 * officials -- from the ETF2L officials the league job downloaded and who
 * played them, and ETF2L's own page for the country and declared classes.
 * The medals are worked out from playoff finals and final tables; ETF2L
 * has no awards to fetch.
 */

type Tab = "overview" | "depth" | "teams" | "achievements" | "yours" | "lives";

const PLACE = ["gold", "silver", "bronze"] as const;

export function PlayerProfile({ accountId, yours }: { accountId: number; yours: React.ReactNode }) {
  const q = useQuery({ queryKey: ["player_profile", accountId], queryFn: () => api.getPlayerProfile(accountId), staleTime: PROFILE_KEEP_MS });
  const [tab, setTab] = useState<Tab>("overview");
  if (q.isPending) return <div className="panel"><Loading>{t("Loading…")}</Loading></div>;
  if (q.isError) return <div className="panel"><ApiError error={q.error} /></div>;
  const p = q.data;
  return (
    <>
      <PlayerHeader p={p} />
      <div className="panel pp-body">
        <nav className="pp-tabs" role="tablist">
          {(
            [
              ["overview", t("Overview")],
              ["depth", t("In depth")],
              ["teams", t("Teams")],
              ["achievements", tx("Achievements ({0})", { "0": p.medals.length + (p.mvps?.length ?? 0) })],
              ["yours", t("In your matches")],
              ["lives", t("Lives on a map")],
            ] as [Tab, React.ReactNode][]
          ).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "pp-tab on" : "pp-tab"} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
          {/* Q92: side by side with you. */}
          <button className="km-chip pp-compare" onClick={() => openCompare(null, p.accountId)} title={t("Compare them with you, side by side")}>
            {t("Compare with me")}
          </button>
        </nav>
        {tab === "overview" && <Overview p={p} />}
        {tab === "depth" && <DeepPanels accountId={p.accountId} />}
        {tab === "teams" && (
          <>
            <TeamStays accountId={p.accountId} />
            <SeasonsTable p={p} />
            <h3 className="pp-sub">{t("Tournaments")}</h3>
            <TournamentsTable p={p} />
          </>
        )}
        {tab === "achievements" && <Achievements medals={p.medals} mvps={p.mvps ?? []} />}
        {tab === "yours" && yours}
        {tab === "lives" && <LivesOnMapTab accountId={p.accountId} name={p.name} />}
      </div>
    </>
  );
}

/**
 * Who they are: picture, name, division, team, medals. `aside` takes the
 * right-hand column (your own profile puts your numbers there, above the
 * links), and `own` dresses it as yours: the main class behind the name.
 */
/** What the header shows instead of Highlander's on a 6v6 page (Flashy
 *  chose to show the 6v6 team and medals there). */
export interface HeaderFormat {
  current: PlayerSeason | null;
  medals: Medal[];
  /** 6v6 officials played, and in how many seasons. */
  officials: number;
  seasons: number;
  /** The role played most, in place of the main class. */
  role: string | null;
}

export function PlayerHeader({ p, aside, own, format }: { p: Profile; aside?: React.ReactNode; own?: boolean; format?: HeaderFormat }) {
  const medals = format ? format.medals : p.medals;
  const mvps = format ? [] : (p.mvps ?? []);
  const current = format ? format.current : p.current;
  const titles = medalTitles(medals);
  const played = p.mainClass;
  const declared = p.declaredClasses.map((c) => c.toLowerCase()).filter((c) => c !== played);
  // Every name they went by, as its own pill (Flashy: "the names need to
  // have a different background so its easier to differentiate").
  const [allAliases, setAllAliases] = useState(false);
  const shownAliases = allAliases ? p.aliases : p.aliases.slice(0, 8);
  // When the profile opened: a ban that runs out while it is open can wait.
  const [openedAt] = useState(() => Date.now() / 1000);
  const banned = p.bans.find((b) => b.end === null || b.end > openedAt);
  return (
    <div className={own ? "panel pp-head pp-own has-backdrop" : "panel pp-head has-backdrop"}>
      <Backdrop />
      <div className="pp-top">
        <div className="pp-avatar">{p.avatar ? <img src={p.avatar} alt="" /> : <span>{p.name.slice(0, 1).toUpperCase()}</span>}</div>
        <div className="pp-who">
          <div className="pp-name-row">
            <h2 className="pp-name">{p.name}</h2>
            <BookmarkButton b={{ kind: "player", id: p.accountId, label: p.name, sub: p.highest?.name ?? null }} />
            {format ? current?.tier != null && <DivisionBadge d={{ name: current.division, tier: current.tier }} /> : p.highest && <DivisionBadge d={p.highest} />}
            {p.etf2lTitle && p.etf2lTitle !== "Player" && <span className="pp-role">{p.etf2lTitle}</span>}
            {banned ? (
              <span className="pp-banned" title={banned.reason ?? undefined}>
                {banned.end ? t("Banned until {0}", { "0": formatDate(banned.end, true) }) : t("Banned")}
              </span>
            ) : (
              // ETF2L's list of every active ban, for a page read before it.
              <BanTag accountId={p.accountId} />
            )}
          </div>
          {shownAliases.length > 0 && (
            <div className="pp-aka">
              <span className="pp-aka-label">{t("Also known as")}</span>
              {shownAliases.map((a, i) => (
                <span key={`${a}-${i}`} className={`pp-alias pp-alias-${i % 5}`}>
                  {a}
                </span>
              ))}
              {p.aliases.length > shownAliases.length && (
                <button className="pp-alias pp-alias-more" onClick={() => setAllAliases(true)}>
                  {t("+{0} more", { "0": p.aliases.length - shownAliases.length })}
                </button>
              )}
            </div>
          )}
          <div className="pp-meta">
            {p.country && (
              <span className="pp-chip" title={t("Country")}>
                <Country raw={p.country} />
              </span>
            )}
            {format ? (
              <span className="pp-chip" title={t("The 6v6 role played most")}>
                {format.role ? (
                  <>
                    <ClassIcon cls={roleClass(format.role)} size={16} /> {unitLabel(format.role)}
                  </>
                ) : (
                  <span className="muted">{t("Main role")} –</span>
                )}
              </span>
            ) : (
            <span className="pp-chip" title={t("Most played in the logs held: your matches and the league sample")}>
              {played ? (
                <>
                  <ClassIcon cls={played} size={16} /> {classLabel(played)}
                </>
              ) : (
                <span className="muted">{t("Main class")} –</span>
              )}
              {declared.length > 0 && (
                <span className="muted" title={t("Signed up as on ETF2L")}>
                  {" "}· {t("signed up as")} {declared.map((c) => classLabel(c)).join(", ")}
                </span>
              )}
            </span>
            )}
            {current ? (
              <span className="pp-chip pp-chip-team" title={format ? t("Current 6v6 team") : t("Current team")}>
                <TeamAvatar src={current.team.avatar} />
                <strong>{current.team.name}</strong>
                <span className="muted">
                  {current.division} · {seasonShort(current.season, current.seasonName)}
                </span>
              </span>
            ) : format ? (
              <span className="pp-chip muted">{t("No ETF2L 6v6 official in the seasons read")}</span>
            ) : (
              <span className="pp-chip muted">{t("No ETF2L official in the seasons read")}</span>
            )}
            <span className="pp-chip" title={format ? t("6v6 officials") : t("Officials")}>
              <Etf2lMark size={13} />
              {format
                ? tx("{0} in {1} season{2}", { "0": format.officials, "1": format.seasons, "2": format.seasons === 1 ? "" : "s" })
                : tx("{0} in {1} season{2}", { "0": p.officials.length, "1": new Set(p.seasons.map((s) => s.season)).size, "2": new Set(p.seasons.map((s) => s.season)).size === 1 ? "" : "s" })}
              {p.registered !== null && <span className="muted"> · {t("on ETF2L since {0}", { "0": monthYear(p.registered) })}</span>}
            </span>
            {!format && <RglChip accountId={p.accountId} steamid64={p.steamid64} />}
          </div>
          {p.etf2lTeams.length > 0 && (
            <div className="pp-rosters-row">
              <span className="pp-rosters-label">{t("ETF2L rosters")}</span>
              {p.etf2lTeams.map((r) => (
                <RosterChip key={r.id} r={r} />
              ))}
            </div>
          )}
          {!format && <HeaderRanks accountId={p.accountId} />}
          {(titles.length > 0 || mvpTitles(mvps).length > 0) && (
            <div className="pp-titles">
              {/* One explanation per kind, not one per badge (Flashy). */}
              {titles.length > 0 && (
                <StatTip k="medal">
                  <span className="pp-title-group">
                    {titles.map(([label, n, place]) => (
                      <span key={label} className={`pp-title pp-${PLACE[place - 1]}`}>
                        <MedalGlyph size={18} place={place} />
                        {n}× {label}
                      </span>
                    ))}
                  </span>
                </StatTip>
              )}
              {mvpTitles(mvps).length > 0 && (
                <StatTip k="mvp">
                  <span className="pp-title-group">
                    {mvpTitles(mvps).map(([label, n]) => (
                      <span key={label} className="pp-title pp-mvp">
                        <span className="pp-mvp-star" aria-hidden>★</span>
                        {n}× {label}
                      </span>
                    ))}
                  </span>
                </StatTip>
              )}
            </div>
          )}
        </div>
        {aside && <div className="pp-side">{aside}</div>}
      </div>
      <div className="pp-foot">
        {medals.length + mvps.length > 0 ? (
          <div className="pp-trophies" aria-label={t("Medals")}>
            {medals.map((m, i) => (
              <MedalIcon key={i} m={m} />
            ))}
            {mvps.map((m, i) => (
              <MvpIcon key={`mvp-${i}`} m={m} />
            ))}
          </div>
        ) : (
          <span />
        )}
        <ProfileLinks p={p} />
      </div>
    </div>
  );
}

function ProfileLinks({ p }: { p: Profile }) {
  return <ElsewhereLinks steamid64={p.steamid64} etf2lId={p.etf2lId} />;
}

/** A player on every site that has them: ETF2L when known, then trends.tf,
 *  logs.tf, demos.tf, RGL, UGC and Steam. Every player page's header ends
 *  with it (the RGL player page too). */
/** Their newest RGL team and division, when RGL's rosters have them (from
 *  what the scoreboard's divisions already read: no request). Opens their
 *  RGL page. */
function RglChip({ accountId, steamid64 }: { accountId: number; steamid64: string }) {
  const s = useQuery({ queryKey: ["rgl_stint", accountId], queryFn: () => api.getRglStint(accountId) }).data;
  if (!s) return null;
  return (
    <button className="pp-chip pp-chip-team pp-chip-link" title={t("Their RGL page")} onClick={() => openRgl({ kind: "player", steamId: steamid64 })}>
      <RglMark size={13} />
      <strong>{s.teamName}</strong>
      <span className="muted">
        RGL {s.division} · {s.seasonName}
      </span>
    </button>
  );
}

export function ElsewhereLinks({ steamid64, etf2lId }: { steamid64: string; etf2lId: number | null }) {
  const id = steamid64;
  const links: Array<[string, string, boolean]> = [
    ...(etf2lId !== null ? [["ETF2L", `https://etf2l.org/forum/user/${etf2lId}/`, true] as [string, string, boolean]] : []),
    ["trends.tf", `https://trends.tf/player/${id}/`, false],
    ["logs.tf", `https://logs.tf/profile/${id}`, false],
    ["demos.tf", `https://demos.tf/profiles/${id}`, false],
    ["RGL", `https://rgl.gg/Public/PlayerProfile?p=${id}`, false],
    ["UGC", `https://www.ugcleague.com/players_page.cfm?player_id=${id}`, false],
    ["Steam", `https://steamcommunity.com/profiles/${id}`, false],
  ];
  return (
    <nav className="pp-links" aria-label={t("Elsewhere")}>
      {links.map(([label, href, etf2l]) => (
        <a key={label} href={href} target="_blank" rel="noreferrer">
          {etf2l && <Etf2lMark size={12} />}
          {label === "RGL" && <RglMark size={12} />}
          {label} <span aria-hidden>↗</span>
        </a>
      ))}
    </nav>
  );
}

/** "[9S] The 9 Stooges · hl fun", linking to the team on ETF2L. */
export function RosterChip({ r }: { r: Etf2lRoster }) {
  const kind = r.kind?.replace("Highlander", "HL").replace(" Team", "").toLowerCase();
  return (
    <a className="pp-roster" href={`https://etf2l.org/teams/${r.id}/`} target="_blank" rel="noreferrer" title={[r.name, r.kind, r.country].filter(Boolean).join(" · ")}>
      <TeamAvatar src={r.avatar} />
      {r.tag && <span className="pp-roster-tag">{r.tag}</span>}
      {r.name}
      {kind && <span className="muted"> · {kind}</span>}
    </a>
  );
}

/** "Jun 2014". */
function monthYear(unix: number): string {
  return new Date(unix * 1000).toLocaleDateString(locale(), { month: "short", year: "numeric" });
}

/** The newest season's ranks, best first, beside the name like HLTV's Top 20. */
function HeaderRanks({ accountId }: { accountId: number }) {
  const q = useQuery({ queryKey: ["player_stats", accountId], queryFn: () => api.getPlayerStats(accountId) });
  const ranks = q.data?.ranks ?? [];
  if (ranks.length === 0) return null;
  const newest = ranks[0].season;
  return (
    <div className="pp-ranks">
      {ranks
        .filter((r) => r.season === newest)
        .slice(0, 3)
        .map((r) => (
          <RankChip key={r.class} r={r} accountId={accountId} />
        ))}
    </div>
  );
}

/** "Low winner" x2, "High runner-up" x1, ... best first. */
export function medalTitles(medals: Medal[]): [string, number, number][] {
  const count = new Map<string, [number, number, number]>();
  for (const m of medals) {
    const what = m.place === 1 ? t("{0} winner", { "0": m.division }) : m.place === 2 ? t("{0} runner-up", { "0": m.division }) : t("{0} third", { "0": m.division });
    const e = count.get(what) ?? [0, m.place, m.tier ?? 9];
    e[0] += 1;
    count.set(what, e);
  }
  return [...count.entries()]
    .sort((a, b) => a[1][2] - b[1][2] || a[1][1] - b[1][1])
    .map(([label, [n, place]]) => [label, n, place]);
}

/** An award's name: "Open Season MVP", "Open EVP", "Open Sniper of the season". */
export function awardName(m: Mvp, withDivision = true): string {
  const kind = m.kind ?? (m.event ? "season" : "class");
  if (!withDivision) return kind === "season" ? t("Season MVP") : kind === "evp" ? t("EVP") : t("{0} of the season", { "0": classLabel(m.class) });
  return kind === "season"
    ? t("{0} Season MVP", { "0": m.division })
    : kind === "evp"
      ? t("{0} EVP", { "0": m.division })
      : t("{0} {1} of the season", { "0": m.division, "1": classLabel(m.class) });
}

/** "Open Season MVP" x1, "Low EVP" x2: the Season MVP first, then EVPs, then classes. */
function mvpTitles(mvps: Mvp[]): [string, number][] {
  const order = (m: Mvp) => ({ season: 0, evp: 1, class: 2 })[m.kind ?? (m.event ? "season" : "class")];
  const count = new Map<string, number>();
  for (const m of [...mvps].sort((a, b) => order(a) - order(b))) {
    const what = awardName(m);
    count.set(what, (count.get(what) ?? 0) + 1);
  }
  return [...count.entries()];
}

/** What decided it, as numbers. */
export function mvpHow(m: Mvp): string {
  const season = t("season {0} over {1} officials", { "0": (m.seasonRating ?? m.score).toFixed(2), "1": m.officials ?? 0 });
  const parts = [season];
  if (m.finalRating !== null && m.finalRating !== undefined) parts.push(t("Grand Final {0} over {1} logs", { "0": m.finalRating.toFixed(2), "1": m.finalMaps }));
  if (m.playoffsRating !== null) parts.push(t("playoffs {0} over {1}", { "0": m.playoffsRating.toFixed(2), "1": m.playoffsMaps }));
  return parts.join(" · ");
}

function MvpIcon({ m }: { m: Mvp }) {
  const kind = m.kind ?? (m.event ? "season" : "class");
  return (
    <span className={`pp-medal pp-mvp pp-award-${kind}`} title={`${awardName(m, false)} · ${m.division} · ${seasonLong(m.season, m.seasonName)} · ${m.team.name} · ${mvpHow(m)}`}>
      <span className="pp-medal-tile pp-mvp-tile">
        <span className="pp-mvp-star" aria-hidden>{kind === "evp" ? "☆" : "★"}</span>
        {kind === "class" && <ClassIcon cls={m.class} size={18} />}
      </span>
      <span className="pp-medal-label">
        {seasonShort(m.season, m.seasonName)} {shortDivision(m.division)} {kind === "season" ? "MVP" : kind === "evp" ? "EVP" : ""}
      </span>
    </span>
  );
}

function MedalIcon({ m }: { m: Medal }) {
  const kind = PLACE[m.place - 1];
  return (
    <span className={`pp-medal pp-${kind}`} title={`${m.place === 1 ? t("Winner") : m.place === 2 ? t("Runner-up") : t("Third")} · ${m.division} · ${seasonLong(m.season, m.seasonName)} · ${m.team.name} · ${m.how}`}>
      <span className="pp-medal-tile">
        <MedalGlyph size={38} place={m.place} />
      </span>
      <span className="pp-medal-label">
        {seasonShort(m.season, m.seasonName)} {shortDivision(m.division)}
      </span>
    </span>
  );
}

/** "S34", or a season between two numbered ones by its name ("AFA 2025"). */
export function seasonShort(season: number, name?: string): string {
  return season >= 100 ? (name ?? "AFA") : `S${season}`;
}

/** "Season 34 (Summer 2025)", or just "AFA 2025". */
export function seasonLong(season: number, name: string): string {
  return season >= 100 ? name : `${t("Season {0}", { "0": season })} (${name})`;
}

function shortDivision(d: string): string {
  return d === "Premiership" ? "Prem" : d.replace("Division ", "Div ");
}

export function DivisionBadge({ d }: { d: CatDivision }) {
  return (
    // Fresh, 6v6's division for new teams, sits apart from the ladder
    // (the 6v6 plan, question 10).
    <span className={/^fresh/i.test(d.name) ? "div-badge div-fresh" : `div-badge div-t${Math.min(d.tier, 4)}`} title={t("Highest division with three or more officials played")}>
      {shortDivision(d.name)}
    </span>
  );
}

export function TeamAvatar({ src }: { src: string | null }) {
  return src ? <img className="pp-team-avatar" src={src} alt="" /> : <span className="pp-team-avatar" />;
}

function Overview({ p }: { p: Profile }) {
  return (
    <div className="pp-overview">
      <section>
        <h3>{t("Recent officials")}</h3>
        <RecentOfficials p={p} />
      </section>
      <section>
        <h3>{t("Rating")}</h3>
        <PlayerStatsCard accountId={p.accountId} />
        <h3 className="pp-career-title">{t("ETF2L officials on trends.tf")}</h3>
        <TrendsCareer accountId={p.accountId} />
      </section>
      <section className="pp-overview-wide">
        <h3>{t("logs.tf career")}</h3>
        <LogsTfCareer accountId={p.accountId} />
      </section>
    </div>
  );
}

/** The newest officials, with the score. */
export function RecentOfficials({ p, count = 10 }: { p: Profile; count?: number }) {
  const recent = p.officials.slice(0, count);
  return (
    <>
        {recent.length === 0 && <p className="hint">{t("No ETF2L official in the seasons read.")}</p>}
        <ul className="pp-matches">
          {recent.map((o) => (
            <li
              key={o.matchId}
              className={`pp-open${o.won === true ? " won" : o.won === false ? " lost" : ""}`}
              role="link"
              tabIndex={0}
              onClick={() => openLeagueMatch(o.matchId)}
              onKeyDown={(e) => e.key === "Enter" && openLeagueMatch(o.matchId)}
              title={t("Open the match and its logs")}
            >
              <span className="pp-vs">
                <TeamAvatar src={o.team.avatar} /> {o.team.name} <span className="muted">{t("vs")}</span> <TeamAvatar src={o.opponent.avatar} /> <strong>{o.opponent.name}</strong>
              </span>
              <span className="muted pp-where">
                {o.division && o.tier !== null && <DivisionBadge d={{ name: o.division, tier: o.tier }} />}{" "}
                {o.stage === "Cup" ? o.competition.replace(/:.*$/, "") : seasonShort(o.season)}
                {o.division && o.tier === null ? ` ${o.division}` : ""}
                {o.stage !== "regular" && o.stage !== "Cup" ? ` · ${o.round ?? o.stage}` : o.stage === "Cup" && o.round ? ` · ${o.round}` : ""}
                {o.time ? ` · ${formatDate(o.time, true)}` : ""}
              </span>
              <span className="pp-score">
                {o.scoreFor ?? "–"} : {o.scoreAgainst ?? "–"}
              </span>
              <span className="pp-go" aria-hidden>
                ›
              </span>
            </li>
          ))}
        </ul>
    </>
  );
}

/**
 * What only trends.tf knows (Q37): every Highlander game they played, not
 * only the ones held here. Read when the profile opens, kept a day.
 */
export function TrendsCareer({ accountId }: { accountId: number }) {
  const q = useQuery({ queryKey: ["trends_career", accountId], queryFn: () => api.getTrendsCareer(accountId), staleTime: 60 * 60_000 });
  if (q.isPending) return <Loading>{t("Reading trends.tf…")}</Loading>;
  if (q.isError) return <ApiError error={q.error} className="hint" />;
  const v = q.data;
  const c = v.career;
  const hours = (s: number) => Math.round(s / 3600);
  if (!c || (c.wins + c.losses + c.ties === 0 && c.classes.length === 0)) {
    return v.error ? <ApiError error={v.error} className="hint" /> : <p className="hint">{t("trends.tf has no ETF2L Highlander officials for them.")}</p>;
  }
  return (
    <div className="pp-career">
      <p className="pp-career-head">
        <strong>
          {c.wins}–{c.losses}–{c.ties}
        </strong>{" "}
        {c.winrate !== null && <span>· {tx("{0}% won", { "0": c.winrate.toFixed(1) })}</span>}{" "}
        <span className="muted">· {tx("{0} h in officials", { "0": hours(c.timeS) })}</span>
      </p>
      <TrendsClasses classes={c.classes.filter((x) => x.timeS >= 600).slice(0, 6)} />
      <p className="hint pp-career-foot">
        {v.error && <span title={v.error}>{friendlyError(v.error).text} · </span>}
        {v.fetchedAt !== null && <>{tx("Read {0}", { "0": formatDate(v.fetchedAt, true) })} · </>}
        <a href={v.url} target="_blank" rel="noreferrer">
          {t("From trends.tf ↗")}
        </a>
      </p>
    </div>
  );
}

/** Their teams with the dates they were on them, from ETF2L's transfers (Q48). */
export function TeamStays({ accountId }: { accountId: number }) {
  const q = useQuery({ queryKey: ["player_teams", accountId], queryFn: () => api.getPlayerTeams(accountId), staleTime: 60 * 60_000 });
  const [all, setAll] = useState(false);
  if (!q.data || q.data.length === 0) return null;
  const now = Math.floor(Date.now() / 1000);
  const shown = all ? q.data : q.data.slice(0, 8);
  return (
    <section className="pp-stays">
      <h3>{t("Team history")}</h3>
      <ul>
        {shown.map((s, i) => (
          <li key={`${s.teamId}-${s.from ?? i}`} className={s.to === null ? "on" : undefined}>
            <span className="pp-stay-team">
              <strong>{s.teamName}</strong>
              {s.teamType && <span className="pp-stay-type">{s.teamType.replace("Highlander", "HL")}</span>}
            </span>
            <span className="muted">
              {s.from !== null ? formatMonth(s.from) : t("before the records")} – {s.to !== null ? formatMonth(s.to) : t("now")}
            </span>
            <span className="pp-stay-length">{formatStay((s.to ?? now) - (s.from ?? s.to ?? now))}</span>
          </li>
        ))}
      </ul>
      {q.data.length > shown.length && (
        <button className="linkish" onClick={() => setAll(true)}>
          {tx("Show all {0}", { "0": q.data.length })}
        </button>
      )}
      <p className="hint">{t("From ETF2L's transfers: every team, Highlander or not.")}</p>
    </section>
  );
}

/** Their teams, season by season. */
/** A season's place in time, for sorting: 134 (AFA 2025, after Season 34)
 *  falls between 34 and 35, as `leagues::season_order` has it. */
export function seasonOrder(season: number): number {
  return season >= 100 ? (season - 100) * 2 + 1 : season * 2;
}

/** A tournament's name from its competition's: "Highlander Experimental Cup
 *  #10: Mid Grand Final" is "Highlander Experimental Cup #10". */
function tournamentOf(competition: string): string {
  return competition.split(":")[0].split(" - ")[0].trim();
}

const FINAL = /^(grand[- ]finals?|finals?)$/i;

/**
 * The cups a player played, beside their seasons (Flashy: "1 day cups and
 * smaller tournaments ... it would show up in the players history"): each
 * tournament and team with the bracket, the record and how far they went.
 */
export function TournamentsTable({ p }: { p: Profile }) {
  const rows = useMemo(() => {
    const out: Array<{ name: string; team: Official["team"]; brackets: string[]; won: number; lost: number; time: number; reached: string; place: 1 | 2 | null }> = [];
    for (const o of p.officials) {
      if (o.stage !== "Cup") continue;
      const name = tournamentOf(o.competition);
      let r = out.find((x) => x.name === name && x.team.id === o.team.id);
      if (!r) {
        // Officials come newest first: the first seen is how far they went.
        const isFinal = FINAL.test((o.round ?? "").trim());
        r = { name, team: o.team, brackets: [], won: 0, lost: 0, time: o.time ?? 0, reached: o.round ?? "", place: isFinal && o.won === true ? 1 : isFinal && o.won === false ? 2 : null };
        out.push(r);
      }
      if (o.division && !r.brackets.includes(o.division)) r.brackets.push(o.division);
      r.won += o.won === true ? 1 : 0;
      r.lost += o.won === false ? 1 : 0;
    }
    return out;
  }, [p.officials]);
  if (rows.length === 0) return <p className="hint">{t("No ETF2L tournament in the data read: one-night, Experimental, Nations' and preseason cups show here.")}</p>;
  return (
    <table className="pp-seasons pp-cups">
      <thead>
        <tr>
          <th>{t("Tournament")}</th>
          <th>{t("Team")}</th>
          <th>{t("Bracket")}</th>
          <th>{t("Record")}</th>
          <th>{t("Reached")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.name}-${r.team.id}`}>
            <td>
              <button className="pp-cup-link" onClick={() => openTournament(r.name)} title={t("Open the tournament")}>
                {r.name}
              </button>
              {r.time > 0 && <span className="muted"> · {formatDate(r.time, true)}</span>}
            </td>
            <td>
              <span className="pp-team">
                <TeamAvatar src={r.team.avatar} />
                {r.team.name}
              </span>
            </td>
            <td className="muted">{r.brackets.join(", ") || "—"}</td>
            <td>
              <span className="w">{r.won}</span>–<span className="l">{r.lost}</span>
            </td>
            <td>
              <span className="pp-cup-reached">
                {r.place && <MedalGlyph size={16} place={r.place} />}
                {r.place === 1 ? t("Won it") : r.place === 2 ? t("Runner-up") : r.reached}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function SeasonsTable({ p }: { p: Profile }) {
  const sort = useSort("player-seasons", p.seasons, {
    season: (s) => seasonOrder(s.season),
    team: (s) => s.team.name,
    division: (s) => (s.tier === null ? null : -s.tier),
    record: (s) => (s.won + s.lost > 0 ? s.won / (s.won + s.lost) : null),
    place: (s) => (s.place ? -s.place : null),
  });
  if (p.seasons.length === 0) return <p className="hint">{t("No ETF2L official in the seasons read.")}</p>;
  return (
    <table className="pp-seasons">
      <thead>
        <tr>
          <SortTh k="season" s={sort}>{t("Season")}</SortTh>
          <SortTh k="team" s={sort}>{t("Team")}</SortTh>
          <SortTh k="division" s={sort}>{t("Division")}</SortTh>
          <SortTh k="record" s={sort}>{t("Record")}</SortTh>
          <SortTh k="place" s={sort}>{t("Placing")}</SortTh>
        </tr>
      </thead>
      <tbody>
        {sort.sorted.map((s) => (
          <tr key={`${s.season}-${s.team.id}`}>
            <td>
              {s.season >= 100 ? s.seasonName : <>S{s.season} <span className="muted">{s.seasonName}</span></>}
            </td>
            <td>
              <span className="pp-team">
                <TeamAvatar src={s.team.avatar} />
                {s.team.name}
                {s.merc && (
                  <span className="muted" title={t("Played for them as a merc, not on their roster: no medal of theirs")}>
                    {" "}· {t("merc")}
                  </span>
                )}
                {s.leftEarly && (
                  <span className="muted" title={t("Left the team before its last match of the season, by ETF2L's transfers: the team's medal is not theirs")}>
                    {" "}· {t("left early")}
                  </span>
                )}
              </span>
            </td>
            <td>{s.tier !== null ? <DivisionBadge d={{ name: s.division, tier: s.tier }} /> : s.division}</td>
            <td>
              {s.won}–{s.lost}
              <span className="muted"> {tx("of {0}", { "0": s.played })}</span>
            </td>
            <td>{s.place ? <span className={`pp-place pp-${PLACE[s.place - 1]}`}>{s.place === 1 ? t("Winner") : s.place === 2 ? t("Runner-up") : t("Third")}</span> : <span className="muted">–</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Achievements({ medals, mvps }: { medals: Medal[]; mvps: Mvp[] }) {
  if (medals.length === 0 && mvps.length === 0) {
    return <p className="hint">{t("No medals in the seasons read. Medals come from ETF2L playoff finals and, where a division has no playoffs, its final table.")}</p>;
  }
  return (
    <ul className="pp-achievements">
      {medals.map((m, i) => (
        <li key={i}>
          <MedalIcon m={m} />
          <span>
            <strong>{m.place === 1 ? t("Winner") : m.place === 2 ? t("Runner-up") : t("Third")}</strong> · {m.division} · {seasonLong(m.season, m.seasonName)}
          </span>
          <span className="pp-team">
            <TeamAvatar src={m.team.avatar} />
            {m.team.name}
          </span>
          <span className="muted">{m.how}</span>
        </li>
      ))}
      {mvps.map((m, i) => (
        <li key={`mvp-${i}`}>
          <MvpIcon m={m} />
          <span>
            <strong>{awardName(m, false)}</strong> · {m.division} · {seasonLong(m.season, m.seasonName)}
          </span>
          <span className="pp-team">
            <TeamAvatar src={m.team.avatar} />
            {m.team.name}
          </span>
          <span className="muted">{mvpHow(m)}</span>
        </li>
      ))}
    </ul>
  );
}

/** trends.tf's numbers by class, sortable (Q79). */
function TrendsClasses({ classes }: { classes: Career["classes"] }) {
  const hours = (s: number) => Math.round(s / 3600);
  const sort = useSort("trends-classes", classes, {
    class: (x) => classLabel(x.class),
    wlt: (x) => x.wins + x.losses + x.ties,
    won: (x) => x.winrate,
    dpm: (x) => x.dpm,
    acc: (x) => x.accuracy,
    hours: (x) => x.timeS,
  });
  return (
      <table className="pp-career-classes">
        <thead>
          <tr>
            <SortTh k="class" s={sort}>{t("Class")}</SortTh>
            <SortTh k="wlt" s={sort} className="num">{t("W–L–T")}</SortTh>
            <SortTh k="won" s={sort} className="num">{t("Won")}</SortTh>
            <SortTh k="dpm" s={sort} className="num" title={t("Damage per minute")}>{t("DPM")}</SortTh>
            <SortTh k="acc" s={sort} className="num" title={t("Accuracy")}>{t("Acc")}</SortTh>
            <SortTh k="hours" s={sort} className="num">{t("Hours")}</SortTh>
          </tr>
        </thead>
        <tbody>
          {sort.sorted.map((x) => (
              <tr key={x.class}>
                <td>
                  <ClassIcon cls={x.class} size={16} /> {classLabel(x.class)}
                </td>
                <td className="num">{x.wins + x.losses + x.ties > 0 ? `${x.wins}–${x.losses}–${x.ties}` : "–"}</td>
                <td className="num">{x.winrate !== null ? `${Math.round(x.winrate)}%` : "–"}</td>
                <td className="num">{x.dpm ?? "–"}</td>
                <td className="num">{x.accuracy !== null ? `${x.accuracy}%` : "–"}</td>
                <td className="num">{hours(x.timeS)}</td>
              </tr>
          ))}
        </tbody>
      </table>
  );
}
