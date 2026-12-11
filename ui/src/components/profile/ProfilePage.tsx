import { DeepPanels } from "../players/DeepPanels";
import { PROFILE_KEEP_MS } from "../../lib/cachetimes";
import { ApiError } from "../ApiError";
import { RatingValue } from "../RatingValue";
import { useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import {
  type ComponentSummary,
  type ContextKind,
  type ContextSplit,
  type GameRef,
  type Headline,
  type Official,
  type OppositionBand, type DivisionBand,
  type PlayerProfile,
  type Profile,
  type SixesProfile,
} from "../../api/types";
import { Achievements, DivisionBadge, type HeaderFormat, PlayerHeader, RecentOfficials, RosterChip, SeasonsTable, TeamAvatar, TournamentsTable, TeamStays, TrendsCareer } from "../players/PlayerProfile";
import { Etf2lMark } from "../Etf2lMark";
import { LogsTfCareer } from "../players/LogsTfCareer";
import { goTo, openLeagueMatch, openPlayer, openSixesMatch } from "../../lib/goto";
import "../players/players.css";
import { PlayerStatsCard } from "../players/PlayerStats";
import { TeammatesPanel } from "./TeammatesPanel";
import { LivesOnMapTab } from "../players/LivesOnMap";
import { capitalize, formatDate, rating, ratingPercent, splitMap } from "../../lib/format";
import { KIND_LABEL, KIND_PLURAL } from "../ContextBadge";
import { bounds, usePeriod } from "../../lib/period";
import { PeriodPicker } from "../PeriodPicker";
import { AimPanel } from "./AimPanel";
import { FightsPanel } from "./FightsPanel";
import { SeasonsPanel } from "./SeasonsPanel";
import { TrendChart } from "./TrendChart";
import { ClassIcon } from "../ClassIcon";
import { Fold } from "../Fold";
import "./profile.css";
import { t, tx, k } from "../../lib/i18n";
import { roleClass, unitLabel, type GameFormat } from "../../lib/gameformat";
import { SixesSeasonsPanel } from "../sixes/SixesSeasonsPanel";
import { SixesDeepPanel } from "../sixes/SixesDeep";
import { tierOf } from "../etf2l/Brackets";
import { Help, ComponentTip, StatTip } from "../StatTip";
import type { GlossaryKey } from "../../lib/glossary";
import { SortTh, useSort } from "../../lib/sort";
import { Loading, Refreshing } from "../Spinner";
import { RecordsTab } from "../fun/RecordsTab";
import { RivalsTab, OwnMapPool } from "../fun/RivalsTab";
import { WrappedBanner } from "../fun/WrappedPage";
import { CoachLine } from "../fun/CoachLine";

/** Below this many rated games a profile is shown, but flagged as thin. */
const THIN_SAMPLE = 20;

/**
 * The owner's profile: Highlander by class, or 6v6 by role (`format`), the
 * same page either way (Flashy: "please bring them up to standard").
 */
export function ProfilePage({
  steamid,
  onOpenMatch,
  format = "hl",
  accountId = null,
}: {
  steamid: string | null;
  onOpenMatch: (logId: number) => void;
  format?: GameFormat;
  /** Someone else's 6v6 profile (ETF2L › 6v6 › Players), not the owner's. */
  accountId?: number | null;
}) {
  const sixes = format === "6s";
  const other = sixes && accountId !== null;
  const [cls, setCls] = useState<string | null>(null);
  const [kind, setKind] = useState<ContextKind | null>(null);
  const period = usePeriod();
  const { from, to } = bounds(period);
  const [savedTab, setTabState] = useState<PfTab>(readTab);
  // Someone else's page has Overview, Rating and Career only.
  // ...and In depth in 6v6 (the parity pass), as Highlander's player page has it.
  const tab: PfTab = other && savedTab !== "overview" && savedTab !== "rating" && savedTab !== "career" && savedTab !== "depth" ? "overview" : savedTab;
  const setTab = (v: PfTab) => {
    setTabState(v);
    try {
      localStorage.setItem(TAB_KEY, v);
    } catch {
      // Blocked storage: the tab still changes.
    }
  };
  const q = useQuery({
    queryKey: ["profile", format, accountId, cls, kind, from, to],
    queryFn: () => (sixes ? api.getProfileSixes(cls, kind, from, to, accountId) : api.getProfile(cls, kind, from, to)),
    placeholderData: keepPreviousData,
  });
  // The split is over every game, so the last one seen stays valid while a
  // filter with no games (no Engineer officials, say) shows an empty profile.
  const lastSplit = useRef<ContextSplit[]>([]);
  if (q.data?.profile) lastSplit.current = q.data.profile.contexts;

  const own = useOwnProfile(other ? null : steamid);
  const theirs = useQuery({ queryKey: ["player_profile", accountId], queryFn: () => api.getPlayerProfile(accountId!), enabled: other, staleTime: PROFILE_KEEP_MS }).data ?? null;
  const me = other ? theirs : own;
  const ownAccount = other ? null : steamid ? accountOf(steamid) : null;
  // Your own 6v6 page: the header's team and medals are your 6v6 ones.
  // Someone else's 6v6 page too (the parity pass): its header showed their
  // Highlander team and medals.
  const sixesOwn = useQuery({ queryKey: ["sixes_profile", other ? accountId : null], queryFn: () => api.getSixesProfile(other ? accountId : null), enabled: sixes }).data;
  const sixesHeader: HeaderFormat | null = sixes && sixesOwn ? headerOf(sixesOwn, q.data?.classes[0]?.[0] ?? null) : null;

  if (q.isPending) return <div className="profile-page"><Loading>{t("Loading profile…")}</Loading></div>;
  if (q.isError) return <div className="profile-page"><ApiError error={q.error} /></div>;

  const { classes, profile, fights } = q.data;
  const active = cls ?? profile?.class ?? classes[0]?.[0] ?? null;
  const hero = me ? <PlayerHeader p={me} own={!other} format={sixesHeader ?? undefined} aside={profile && <Signature p={profile} />} /> : null;

  if (classes.length === 0) {
    return (
      <div className="profile-page">
        {hero}
        <div className="panel">
          <h2>{t("No ratings yet")}</h2>
          <p className="hint" style={{ marginTop: 6 }}>
            {other ? t("No rated 6v6 game of theirs is stored yet: they fill in as the 6v6 league sample downloads.") : t("Press Sync, or Rebuild in Settings.")}
          </p>
        </div>
      </div>
    );
  }

  // The class, kind and period apply to these; Career and Teammates are
  // about you, not one class.
  // 6v6's In depth is by role too.
  const classBound = tab === "overview" || tab === "rating" || tab === "fights" || tab === "maps" || tab === "records" || (sixes && tab === "depth");
  const aim = q.data.aim || q.data.life;

  return (
    <div className={q.isPlaceholderData ? "profile-page refetching" : "profile-page"}>
      {hero}

      <nav className="pf-tabs" role="tablist" aria-label={t("Profile sections")}>
        {/* Someone else's: what is about them, not about your own logs. */}
        {PF_TABS.filter(([id]) => (id !== "career" || me) && (!other || id === "overview" || id === "rating" || id === "career" || id === "depth")).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "pf-tab on" : "pf-tab"} onClick={() => setTab(id)}>
            {t(label)}
          </button>
        ))}
      </nav>

      {classBound && (
        <div className="pf-toolbar has-refresh">
          <Refreshing on={q.isPlaceholderData} />
          <nav className="class-tabs" aria-label={t("Class")}>
            {classes.map(([c, n]) => (
              <button
                key={c}
                className={c === active ? "class-tab active" : "class-tab"}
                onClick={() => {
                  setCls(c);
                  lastSplit.current = [];
                }}
                title={n < THIN_SAMPLE ? t("Only {n} rated games — read with care", { n: n }) : undefined}
              >
                <ClassIcon cls={roleClass(c)} size={20} /> {unitLabel(c)} <span className="count">{n}</span>
              </button>
            ))}
          </nav>
          {/* Records are every game's: the kind and period do not apply. */}
          {tab !== "records" && (
            <div className="profile-filters">
              <KindFilter kind={kind} onChange={setKind} split={lastSplit.current} />
              <PeriodPicker sixes={sixes} />
            </div>
          )}
        </div>
      )}

      {classBound && !profile && (
        <div className="panel">
          <p className="hint">{tx("No rated {active} {1}{2}.", { "1": kind ? t(KIND_PLURAL[kind]).toLowerCase() : t("games"), "2": period.kind !== "all" ? t(" in this period") : "", active: unitLabel(active) })}</p>
        </div>
      )}

      {tab === "overview" && !other && <WrappedBanner onOpen={() => goTo("wrapped")} />}
      {tab === "overview" && profile && <Overview p={profile} me={me} headline={q.data.headline ?? null} onOpenMatch={onOpenMatch} onKind={setKind} onCareer={() => setTab("career")} sixes={sixes} />}

      {tab === "rating" && (
        <>
          {/* The card another player's page shows, on your own too (Flashy,
              16 Nov 2026): the rating on the league scale, the bars and
              your ranks per season. Highlander's; 6v6 has its own below. */}
          {!sixes && ownAccount !== null && active && (
            <section className="panel own-rating-card">
              <header>
                <h2>{t("Rating card")}</h2>
              </header>
              <PlayerStatsCard accountId={ownAccount} cls={active} />
            </section>
          )}
          {profile && (
            <>
              {!other && profile.components.length > 0 && <CoachLine items={profile.components} labelOf={rustText} />}
              <Fold id="profile-components">
                <Components items={profile.components} formWindow={Math.min(profile.formWindow, profile.games)} />
              </Fold>
              <Opposition bands={profile.opposition} byDivision={profile.byDivision ?? []} />
            </>
          )}
          {sixes ? (
            !other && <SixesSeasonsPanel />
          ) : (
            active && (
              <Fold id="profile-seasons">
                <SeasonsPanel cls={active} />
              </Fold>
            )
          )}
        </>
      )}

      {/* 6v6 too (the parity pass): fights, aim and lives in the role. */}
      {tab === "fights" && profile && (
        <>
          {fights && (
            <Fold id="profile-fights">
              <FightsPanel card={fights} cls={profile.class} />
            </Fold>
          )}
          {aim && (
            <Fold id="profile-aim">
              <AimPanel aim={q.data.aim} life={q.data.life} aimAll={q.data.aimAll} lifeAll={q.data.lifeAll} cls={profile.class} />
            </Fold>
          )}
          {!fights && !aim && (
            <div className="panel">
              <p className="hint">{t("Nothing read yet for this class: fights come from your matches' server logs, aim from their STV demos.")}</p>
            </div>
          )}
        </>
      )}

      {tab === "maps" && (
        <>
          {!other && <OwnMapPool sixes={sixes} who={me?.name ?? t("you")} />}
          {profile && <Tendencies cls={roleClass(profile.class)} sixes={sixes} />}
          {/* Q68 (Emiel): your own routes, without looking yourself up
              under Players; in 6v6, your 6v6 matches' (the parity pass). */}
          {ownAccount !== null && (
            <section className="panel">
              <h2>{t("Lives on a map")}</h2>
              <LivesOnMapTab key={sixes ? "6s" : "hl"} accountId={ownAccount} name={me?.name ?? t("you")} sixes={sixes} />
            </section>
          )}
        </>
      )}

      {tab === "depth" && ownAccount !== null && !sixes && <DeepPanels accountId={ownAccount} />}
      {tab === "depth" && sixes && active && <SixesDeepPanel role={active} account={other ? accountId : null} />}

      {tab === "career" && me && (sixes ? <SixesCareer me={me} s={sixesOwn ?? null} /> : <Career me={me} />)}

      {tab === "records" && !other && <RecordsTab sixes={sixes} slot={active} who={me?.name ?? t("you")} onOpenMatch={onOpenMatch} />}
      {tab === "rivals" && !other && <RivalsTab who={me?.name ?? t("you")} onPlayer={openPlayer} />}

      {tab === "teammates" && (
        <section className="panel">
          <TeammatesPanel sixes={sixes} />
        </section>
      )}
    </div>
  );
}

/**
 * Career in 6v6 (the parity pass): the 6v6 officials, seasons, medals and
 * best games, where Highlander's Career showed Highlander's -- the 6v6
 * page's Career had shown the Highlander officials and medals.
 */
function SixesCareer({ me, s }: { me: PlayerProfile; s: SixesProfile | null }) {
  if (!s) return <div className="panel"><Loading>{t("Loading…")}</Loading></div>;
  const tier = (division: string) => Math.floor(tierOf(division));
  const sixesTeams = me.etf2lTeams.filter((r) => (r.kind ?? "").toLowerCase().includes("6v6"));
  return (
    <div className="pf-grid">
      <div className="pf-main">
        <section className="panel">
          <header className="pf-card-head">
            <h2>
              <Etf2lMark size={14} /> {t("Matches played")}
            </h2>
            <span className="muted">{tx("{0} officials", { "0": s.officials.length })}</span>
          </header>
          <OfficialsByCompetition officials={s.officials} onOpen={openSixesMatch} empty={t("No ETF2L 6v6 official in the seasons read.")} />
        </section>
        <section className="panel">
          <h2>{t("Teams by season")}</h2>
          {s.seasons.length === 0 ? (
            <p className="hint">{t("No ETF2L 6v6 season read yet.")}</p>
          ) : (
            <div className="table-wrap">
              <table className="match-table">
                <thead>
                  <tr>
                    <th>{t("Season")}</th>
                    <th>{t("Division")}</th>
                    <th>{t("Team")}</th>
                    <th className="num" title={t("Matches won, drawn and lost")}>{t("W–D–L")}</th>
                  </tr>
                </thead>
                <tbody>
                  {s.seasons.map((l) => (
                    <tr key={`${l.season}-${l.division}-${l.teamId}`}>
                      <td className="nowrap">{l.seasonName || tx("Season {0}", { "0": l.season })}</td>
                      <td>
                        <DivisionBadge d={{ name: l.division, tier: tier(l.division) }} />
                      </td>
                      <td>{l.team}</td>
                      <td className="num">
                        <span className="team-won">{l.won}</span>–<span className="muted">{l.drawn}</span>–<span className="team-lost">{l.lost}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      <aside className="pf-side">
        {sixesTeams.length > 0 && (
          <section className="panel pf-card">
            <h2>{t("Registered teams")}</h2>
            <div className="pf-rosters">
              {sixesTeams.map((r) => (
                <RosterChip key={r.id} r={r} />
              ))}
            </div>
          </section>
        )}
        <section className="panel pf-card">
          <h2>{tx("Medals ({0})", { "0": s.medals.length })}</h2>
          {s.medals.length === 0 ? (
            <p className="hint">{t("No top-three finish in the 6v6 seasons read.")}</p>
          ) : (
            <ul className="pf-sx-medals">
              {s.medals.map((m) => (
                <li key={`${m.season}-${m.teamId}-${m.division}`}>
                  <span className={`pf-sx-place ${m.place === 1 ? "pp-gold" : m.place === 2 ? "pp-silver" : "pp-bronze"}`}>{m.place === 1 ? t("1st") : m.place === 2 ? t("2nd") : t("3rd")}</span>
                  <DivisionBadge d={{ name: m.division, tier: tier(m.division) }} />
                  <span className="pf-sx-medal-what">
                    {m.team} <span className="muted">· {m.seasonName || tx("Season {0}", { "0": m.season })}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}

/** Your 6v6 seasons and medals as the header shows them. */
function headerOf(s: SixesProfile, role: string | null): HeaderFormat {
  const tier = (division: string) => Math.floor(tierOf(division));
  const newest = s.seasons[0] ?? null;
  return {
    current: newest
      ? { season: newest.season, seasonName: newest.seasonName, division: newest.division, tier: tier(newest.division), team: { id: newest.teamId, name: newest.team, avatar: null }, played: newest.won + newest.drawn + newest.lost, won: newest.won, lost: newest.lost, place: null }
      : null,
    medals: s.medals.map((m) => ({ season: m.season, seasonName: m.seasonName, division: m.division, tier: tier(m.division), place: m.place, team: { id: m.teamId, name: m.team, avatar: null }, how: "" })),
    // Every official played, its side known or not (the parity pass).
    officials: s.officials.length,
    seasons: new Set(s.officials.map((o) => o.season)).size,
    role,
  };
}

/** The profile's sections, as tabs: one page was ~8,000 px of panels. */
type PfTab = "overview" | "rating" | "depth" | "fights" | "maps" | "records" | "rivals" | "career" | "teammates";
const PF_TABS: Array<[PfTab, string]> = [
  ["overview", k("Overview")],
  ["rating", k("Rating")],
  ["depth", k("In depth")],
  ["fights", k("Fights & aim")],
  ["maps", k("Maps")],
  ["records", k("Records")],
  ["rivals", k("Rivals")],
  ["career", k("Career")],
  ["teammates", k("Teammates")],
];
const TAB_KEY = "hl.profile.tab";

/** The tab last open, per machine; Overview when there is none. */
function readTab(): PfTab {
  try {
    const v = localStorage.getItem(TAB_KEY);
    if (v && PF_TABS.some(([id]) => id === v)) return v as PfTab;
  } catch {
    // Blocked storage: start on Overview.
  }
  return "overview";
}

/** Your own player profile: the one anyone could look up, with you in it. */
function useOwnProfile(steamid: string | null): PlayerProfile | null {
  const id = steamid ? accountOf(steamid) : null;
  const q = useQuery({ queryKey: ["player_profile", id], queryFn: () => api.getPlayerProfile(id!), enabled: id !== null, staleTime: PROFILE_KEEP_MS });
  return q.data ?? null;
}

/** SteamID64 to the account number the catalogue keys players by. */
function accountOf(steamid64: string): number | null {
  try {
    return Number(BigInt(steamid64) - 76561197960265728n);
  } catch {
    return null;
  }
}

/** The number you are, on the class you are looking at: beside your name. */
function Signature({ p }: { p: Profile }) {
  const delta = p.prevFormAvg === null ? null : p.formAvg - p.prevFormAvg;
  return (
    <div className="pp-sig">
      <span className="pp-sig-label">
        <ClassIcon cls={roleClass(p.class)} size={18} /> {tx("{0} rating", { "0": unitLabel(p.class) })}
        {p.filter && <span className="muted"> · {t(KIND_PLURAL[p.filter]).toLowerCase()}</span>}
      </span>
      <span className="pp-sig-value">{rating(p.careerAvg)}</span>
      <span className="pp-sig-sub">
        {tx("form {0}", { "0": rating(p.formAvg) })}
        {delta !== null && <span className={delta >= 0 ? "kpi-delta up" : "kpi-delta down"}> {delta >= 0 ? "▲" : "▼"}{Math.abs(delta).toFixed(2)}</span>}
      </span>
      <span className="pp-sig-sub muted">
        {tx("{0} rated games", { "0": p.games })}
        {p.winRate !== null && ` · ${t("{0}% won", { "0": p.winRate.toFixed(0) })}`}
      </span>
    </div>
  );
}

/** All games, or one kind. Counts come from the unfiltered split. */
function KindFilter(props: { kind: ContextKind | null; onChange: (k: ContextKind | null) => void; split: ContextSplit[] }) {
  const { kind, onChange, split } = props;
  const count = (k: ContextKind) => split.find((s) => s.kind === k)?.games;
  const total = split.reduce((n, s) => n + s.games, 0);
  const opts: Array<[ContextKind | null, string, number | undefined]> = [
    [null, k("All games"), total || undefined],
    ["official", KIND_PLURAL.official, count("official")],
    ["scrim", KIND_PLURAL.scrim, count("scrim")],
    ["pug", KIND_PLURAL.pug, count("pug")],
  ];
  return (
    <div className="kind-filter">
      <div className="segmented" role="tablist" aria-label={t("Kind of game")}>
        {opts.map(([k, label, n]) => (
          <button
            key={label}
            role="tab"
            aria-selected={kind === k}
            className={kind === k ? "seg active" : "seg"}
            onClick={() => onChange(k)}
          >
            {t(label)}
            {n !== undefined && <span className="count"> {n}</span>}
          </button>
        ))}
      </div>
      {kind && <span className="hint">{tx("Everything below counts {0} only.", { "0": t(KIND_PLURAL[kind]).toLowerCase() })}</span>}
    </div>
  );
}

/**
 * The same class across officials, scrims and pugs: one row each, average
 * rating on a track with the 1.00 line, games and win rate beside it.
 * Always over every game, whatever the filter.
 */
function KindSplit(props: { split: ContextSplit[]; active: ContextKind | null; onKind: (k: ContextKind | null) => void }) {
  const { split, active, onKind } = props;
  if (split.length < 2) return null;
  return (
    <section className="panel kind-split">
      <header>
        <h2>{t("Officials, scrims and pugs")}<Help>{t("Average rating by kind of game, over every game on this class. Click one to filter.")}</Help></h2>
      </header>
      <div className="ks-rows">
        {split.map((s) => (
          <button
            key={s.kind}
            className={active === s.kind ? "ks-row active" : "ks-row"}
            onClick={() => onKind(active === s.kind ? null : s.kind)}
            aria-pressed={active === s.kind}
          >
            <span className="ks-label">{t(KIND_PLURAL[s.kind])}</span>
            <span className="ks-track" aria-hidden>
              <span className="comp-mid" />
              <span className={`ks-fill ks-${s.kind}`} style={{ width: `${ratingPercent(s.avg)}%` }} />
            </span>
            <span className="ks-value">{rating(s.avg)}</span>
            <span className="ks-meta muted">
              {tx("{games} game{1}{2}", { "1": s.games === 1 ? "" : "s", "2": s.winRate !== null && t(" · {0}% won", { "0": s.winRate.toFixed(0) }), games: s.games })}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * Who the games were against.
 *
 * The opposite number on your class, averaged over their *other* games, is
 * the only honest read of how hard a match was — and Highlander hands it to
 * us for nothing, because there is exactly one of each class a side.
 *
 * It is shown rather than folded into the rating. Measured over 8,679
 * performances: facing an opponent 0.20 better costs 0.076 rating points,
 * and correcting for it leaves how well a player's games predict each other
 * completely unchanged. Opponent strength swings more between one of your
 * own games and the next than it does between players, so there is no
 * standing difficulty to subtract — only something worth knowing.
 */
function Opposition({ bands, byDivision }: { bands: OppositionBand[]; byDivision: DivisionBand[] }) {
  if (bands.length < 2 && byDivision.length === 0) return null;
  const label: Record<OppositionBand["band"], string> = {
    weaker: t("Weaker opponents"),
    even: t("An even match"),
    stronger: t("Stronger opponents"),
  };
  return (
    <section className="panel kind-split">
      <header>
        <h2>{t("Who you played")}<Help>{t("Your rating by how good the opposite number was, averaged over their other games.")}</Help></h2>
      </header>
      <div className="ks-rows">
        {bands.map((b) => (
          <div key={b.band} className="ks-row">
            <span className="ks-label">{label[b.band]}</span>
            <span className="ks-track" aria-hidden>
              <span className="comp-mid" />
              <span className={`ks-fill ks-${b.band}`} style={{ width: `${ratingPercent(b.avg)}%` }} />
            </span>
            <span className="ks-value">{rating(b.avg)}</span>
            <span className="ks-meta muted">{tx("vs {0} · {games} game{2}{3}", { "0": rating(b.opponentAvg), "2": b.games === 1 ? "" : "s", "3": b.winRate !== null && t(" · {0}% won", { "0": b.winRate.toFixed(0) }), games: b.games })}
            </span>
          </div>
        ))}
      </div>
      {byDivision.length > 0 && (
        <>
          <p className="hint ks-sub">{t("By their ETF2L division at the time: the opposite number's, from the officials read.")}</p>
          <div className="ks-rows">
            {byDivision.map((b) => (
              <div key={b.tier} className="ks-row">
                <span className="ks-label">
                  <span className={`div-badge div-t${Math.min(b.tier, 4)}`}>{b.division}</span>
                </span>
                <span className="ks-track" aria-hidden>
                  <span className="comp-mid" />
                  <span className="ks-fill ks-even" style={{ width: `${ratingPercent(b.avg)}%` }} />
                </span>
                <span className="ks-value">{rating(b.avg)}</span>
                <span className="ks-meta muted">
                  {tx("{games} game{1}{2}", { games: b.games, "1": b.games === 1 ? "" : "s", "2": b.winRate !== null && t(" · {0}% won", { "0": b.winRate.toFixed(0) }) })}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

/**
 * Where you play (Q28): per map with drawn callouts, where your fights on
 * this class ended -- every match with a server log -- and, where STVs
 * exist, where you stood and how you moved. Zones read by your own side:
 * "Own Left" is your team's Left whichever colour you were.
 */
function Tendencies({ cls, sixes = false }: { cls: string; sixes?: boolean }) {
  const q = useQuery({ queryKey: ["tendencies", cls, sixes], queryFn: () => api.getTendencies(cls, sixes), staleTime: 5 * 60_000 });
  const maps = q.data ?? [];
  if (maps.length === 0) return null;
  return (
    <section className="panel tendencies">
      <header>
        <h2>{t("Where you play")}<Help>{t("By callout, on your own side of the map. Fights: where your kills and deaths happened, every match. Standing: where you spent your time alive, from STV demos.")}</Help></h2>
      </header>
      <div className="tend-maps">
        {maps.map((m) => {
          const fights = m.fights.reduce((a, f) => a + f.kills + f.deaths, 0) + m.unzoned;
          const top = m.fights.slice(0, 6);
          const most = Math.max(1, ...top.map((f) => f.kills + f.deaths));
          return (
            <article key={m.map} className="tend-map">
              <h3>
                {capitalize(m.map)}
                {m.draft && <span className="muted tend-draft"> · {t("draft callouts")}</span>}
              </h3>
              <p className="hint">
                {tx("{0} matches", { "0": m.matches })}
                {m.stvs > 0 && ` · ${t("{0} STV · {1} min alive", { "0": m.stvs, "1": Math.round(m.aliveS / 60) })}`}
              </p>
              {top.length > 0 && (
                <ul className="tend-bars">
                  {top.map((f) => (
                    <li key={f.zone} title={t("{0} kills, {1} deaths", { "0": f.kills, "1": f.deaths })}>
                      <span className="tend-zone">{f.zone}</span>
                      <span className="tend-track" aria-hidden>
                        <i className="tend-k" style={{ width: `${(100 * f.kills) / most}%` }} />
                        <i className="tend-d" style={{ width: `${(100 * f.deaths) / most}%` }} />
                      </span>
                      <span className="tend-n muted">{Math.round((100 * (f.kills + f.deaths)) / Math.max(1, fights))}%</span>
                    </li>
                  ))}
                </ul>
              )}
              {m.time.length > 0 && (
                <p className="tend-stand">
                  <span className="muted">{t("Standing")}: </span>
                  {m.time
                    .slice(0, 4)
                    .map((z) => `${z.zone} ${Math.round(z.share * 100)}%`)
                    .join(" · ")}
                </p>
              )}
              {m.paths.length > 0 && (
                <p className="tend-stand">
                  <span className="muted">{t("Moves")}: </span>
                  {m.paths
                    .slice(0, 3)
                    .map((p) => `${p.from} → ${p.to} (${p.times}×)`)
                    .join(" · ")}
                </p>
              )}
            </article>
          );
        })}
      </div>
      <p className="hint tend-legend">
        <i className="tend-k" /> {t("kills")} <i className="tend-d" /> {t("deaths")}
      </p>
    </section>
  );
}

/**
 * The first look: the headline numbers across the top; the rating over time
 * and the best and worst games beside a column of the officials/scrims/pugs
 * split and your latest officials -- the HLTV/FACEIT profile shape.
 */
function Overview(props: {
  p: Profile;
  me: PlayerProfile | null;
  headline: Headline | null;
  onOpenMatch: (logId: number) => void;
  onKind: (k: ContextKind | null) => void;
  onCareer: () => void;
  sixes?: boolean;
}) {
  const { p, me, headline, onOpenMatch, onKind, onCareer, sixes = false } = props;
  const thin = p.games < THIN_SAMPLE;
  const scope = p.filter ? t(KIND_PLURAL[p.filter]).toLowerCase() : t("games");
  return (
    <>
      {thin && (
        <p className="thin-note">{tx("Only {games} rated {1} {scope}. Treat these numbers as a rough sketch, not a verdict.", { "1": unitLabel(p.class), games: p.games, scope: scope })}</p>
      )}
      <Kpis p={p} winRate={!headline} />
      {headline && <HeadlineStrip h={headline} cls={p.class} />}
      <div className="pf-grid">
        <div className="pf-main">
          <Fold id="profile-trend">
            <TrendChart points={p.trend} rollingWindow={p.rollingWindow} onOpen={onOpenMatch} />
          </Fold>
          <section className="games-grid">
            <GameList title={t("Best games")} games={p.best} onOpen={onOpenMatch} />
            <GameList title={t("Worst games")} games={p.worst} onOpen={onOpenMatch} />
          </section>
        </div>
        <aside className="pf-side">
          <KindSplit split={p.contexts} active={p.filter} onKind={onKind} />
          {sixes ? (
            <section className="panel pf-card">
              <header className="pf-card-head">
                <h2>
                  <Etf2lMark size={14} /> {t("Recent officials")}
                </h2>
              </header>
              <RecentSixesOfficials p={p} onOpenMatch={onOpenMatch} />
            </section>
          ) : me && (
            <section className="panel pf-card">
              <header className="pf-card-head">
                <h2>
                  <Etf2lMark size={14} /> {t("Recent officials")}
                </h2>
                <button className="linkish" onClick={onCareer}>
                  {t("All in Career")} ›
                </button>
              </header>
              <RecentOfficials p={me} count={5} />
            </section>
          )}
        </aside>
      </div>
    </>
  );
}

/**
 * The owner's latest 6v6 officials in this role, from the profile's own
 * games: the Highlander card reads ETF2L's Highlander officials instead.
 */
function RecentSixesOfficials({ p, onOpenMatch }: { p: Profile; onOpenMatch: (logId: number) => void }) {
  const recent = p.trend.filter((g) => g.kind === "official").slice(-5).reverse();
  if (recent.length === 0) return <p className="hint">{t("No 6v6 official in this role yet.")}</p>;
  return (
    <ul className="pp-matches">
      {recent.map((g) => {
        const m = splitMap(g.map);
        return (
          <li
            key={g.logId}
            className={`pp-open${g.result === "W" ? " won" : g.result === "L" ? " lost" : ""}`}
            role="link"
            tabIndex={0}
            onClick={() => onOpenMatch(g.logId)}
            onKeyDown={(e) => e.key === "Enter" && onOpenMatch(g.logId)}
            title={t("Open the match and its logs")}
          >
            <span className="pp-vs">
              <strong>{m.name ?? t("Unknown map")}</strong>
            </span>
            <span className="muted pp-where">{g.playedAt ? formatDate(g.playedAt, true) : ""}</span>
            <span className="pp-score">
              <RatingValue v={g.score} />
            </span>
            <span className="pp-go" aria-hidden>
              ›
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The plain numbers beside the rating, as trends.tf leads with them (Flashy:
 * "damage per minute, accuracy, time played, wins and losses ... at a
 * glance"): over the same games as the rest of the page.
 */
function HeadlineStrip({ h, cls }: { h: Headline; cls: string }) {
  const hours = Math.floor(h.seconds / 3600);
  const minutes = Math.round((h.seconds % 3600) / 60);
  const decided = h.won + h.lost;
  const kd = h.deaths > 0 ? h.kills / h.deaths : null;
  const tiles: Array<[GlossaryKey, string, React.ReactNode, React.ReactNode, string?]> = [
    ["timePlayed", t("Time played"), tx("{0} h {1} m", { "0": hours, "1": minutes }), tx("{0} games as {1}", { "0": h.games, "1": unitLabel(cls) })],
    [
      "record",
      t("Record"),
      <>
        <span className="pf-w">{h.won}</span>–<span className="pf-l">{h.lost}</span>
        {h.tied > 0 && <span className="muted">–{h.tied}</span>}
      </>,
      decided > 0 ? t("{0}% won", { "0": ((100 * h.won) / decided).toFixed(1) }) : "",
      "rec",
    ],
    ["dpm", t("Damage / min"), h.dpm !== null ? h.dpm.toFixed(0) : "–", tx("{0} damage", { "0": h.damage.toLocaleString() })],
    [
      "accuracy",
      t("Accuracy"),
      h.accuracy !== null ? `${(h.accuracy * 100).toFixed(0)}%` : "–",
      h.accuracy !== null ? tx("over {0} logs with accuracy stats", { "0": h.accuracyGames }) : t("no log here has accuracy stats"),
    ],
    ["kd", t("K / D"), kd !== null ? kd.toFixed(2) : "–", tx("{0} kills · {1} assists · {2} deaths", { "0": h.kills, "1": h.assists, "2": h.deaths })],
  ];
  return (
    <section className="pf-headline" aria-label={t("Headline numbers")}>
      {tiles.map(([tip, label, value, sub, kind]) => (
        <div key={label} className={kind ? `pf-hl ${kind}` : "pf-hl"}>
          <span className="pf-hl-label">
            <StatTip k={tip}>{label}</StatTip>
          </span>
          <span className="pf-hl-value">{value}</span>
          {sub && <span className="pf-hl-sub">{sub}</span>}
        </div>
      ))}
    </section>
  );
}

function Kpis({ p, winRate = true }: { p: Profile; winRate?: boolean }) {
  const delta = p.prevFormAvg === null ? null : p.formAvg - p.prevFormAvg;
  const scope = p.filter ? t(KIND_PLURAL[p.filter]).toLowerCase() : t("games");
  return (
    <section className="kpis">
      <div className="kpi hero">
        <span className="kpi-label">
          <StatTip k="form">{tx("Form · last {0} {scope}", { "0": Math.min(p.formWindow, p.games), scope: scope })}</StatTip>
        </span>
        <span className="kpi-value">{rating(p.formAvg)}</span>
        {delta !== null && (
          <span className={delta >= 0 ? "kpi-delta up" : "kpi-delta down"}>
            {tx("{0} {1} vs the {formWindow} before", { "0": delta >= 0 ? "▲" : "▼", "1": Math.abs(delta).toFixed(2), formWindow: p.formWindow })}
          </span>
        )}
      </div>
      <div className="kpi">
        <span className="kpi-label">
          <StatTip k="career">{t("Career")}</StatTip>
        </span>
        <span className="kpi-value">{rating(p.careerAvg)}</span>
        <span className="kpi-sub">{tx("{games} rated {scope}", { games: p.games, scope: scope })}</span>
      </div>
      {/* The headline row's record says it already, when it is there. */}
      {winRate && p.winRate !== null && (
        <div className="kpi">
          <span className="kpi-label">
            <StatTip k="winRate">{t("Win rate")}</StatTip>
          </span>
          <span className="kpi-value">{p.winRate.toFixed(0)}%</span>
          <span className="kpi-sub">{t("ties excluded")}</span>
        </div>
      )}
      {/* Career records span every kind of game, so they only show unfiltered. */}
      {p.filter === null &&
        p.extras.map((e) => (
          <div className="kpi" key={e.label} title={e.hint ? extraText(e.hint) : undefined}>
            <span className="kpi-label">{extraText(e.label)}</span>
            <span className="kpi-value">{e.value}</span>
            {e.detail && <span className="kpi-sub">{extraText(e.detail)}</span>}
          </div>
        ))}
    </section>
  );
}

/**
 * Career, the way etf2l.org lays a player out: every official by
 * competition, newest first, then the teams season by season and trends.tf's
 * count; beside them the teams registered now, the team history from the
 * transfers, and the medals.
 */
function Career({ me }: { me: PlayerProfile }) {
  return (
    <div className="pf-grid">
      <div className="pf-main">
        <section className="panel">
          <header className="pf-card-head">
            <h2>
              <Etf2lMark size={14} /> {t("Matches played")}
            </h2>
            <span className="muted">{tx("{0} officials", { "0": me.officials.length })}</span>
          </header>
          <OfficialsByCompetition officials={me.officials} />
        </section>
        <section className="panel">
          <h2>{t("logs.tf career")}</h2>
          <LogsTfCareer accountId={me.accountId} />
        </section>
        <section className="panel">
          <h2>{t("Teams by season")}</h2>
          <SeasonsTable p={me} />
        </section>
        <section className="panel">
          <h2>{t("Tournaments")}</h2>
          <TournamentsTable p={me} />
        </section>
        <section className="panel">
          <h2>{t("ETF2L officials on trends.tf")}</h2>
          <TrendsCareer accountId={me.accountId} />
        </section>
      </div>
      <aside className="pf-side">
        {me.etf2lTeams.length > 0 && (
          <section className="panel pf-card">
            <h2>{t("Registered teams")}</h2>
            <div className="pf-rosters">
              {me.etf2lTeams.map((r) => (
                <RosterChip key={r.id} r={r} />
              ))}
            </div>
          </section>
        )}
        <section className="panel pf-card pf-stays">
          <TeamStays accountId={me.accountId} />
        </section>
        <section className="panel pf-card">
          <h2>{tx("Achievements ({0})", { "0": me.medals.length + (me.mvps?.length ?? 0) })}</h2>
          <Achievements medals={me.medals} mvps={me.mvps ?? []} />
        </section>
      </aside>
    </div>
  );
}

/** Every official, grouped by competition as etf2l.org's "Matches played":
 *  the newest competition open, the rest folded with their record. */
function OfficialsByCompetition({ officials, onOpen = openLeagueMatch, empty }: { officials: Official[]; onOpen?: (matchId: number) => void; empty?: string }) {
  const groups: Array<{ name: string; rows: Official[] }> = [];
  for (const o of officials) {
    const g = groups.find((x) => x.name === o.competition);
    if (g) g.rows.push(o);
    else groups.push({ name: o.competition, rows: [o] });
  }
  if (groups.length === 0) return <p className="hint">{empty ?? t("No ETF2L official in the seasons read.")}</p>;
  return (
    <div className="pf-comps">
      {groups.map((g, i) => {
        const won = g.rows.filter((o) => o.won === true).length;
        const lost = g.rows.filter((o) => o.won === false).length;
        const first = g.rows[0];
        return (
          <details key={g.name} className="pf-comp" open={i === 0}>
            <summary>
              <span className="pf-comp-caret" aria-hidden>
                ›
              </span>
              {first.division && first.tier !== null ? <DivisionBadge d={{ name: first.division, tier: first.tier }} /> : <span />}
              <span className="pf-comp-name">{g.name}</span>
              <span className="muted pf-comp-n">{tx("{0} officials", { "0": g.rows.length })}</span>
              <span className="pf-comp-wl">
                <span className="w">{won}</span>–<span className="l">{lost}</span>
              </span>
            </summary>
            <ul className="pf-comp-rows">
              {g.rows.map((o) => (
                <li key={o.matchId}>
                  <button className={o.won === true ? "won" : o.won === false ? "lost" : undefined} onClick={() => onOpen(o.matchId)} title={t("Open the match and its logs")}>
                    <span className="muted pf-when">{o.time ? formatDate(o.time, true) : "–"}</span>
                    <span className="muted pf-round">{o.round ?? ""}</span>
                    <span className="pf-teams">
                      <TeamAvatar src={o.team.avatar} /> {o.team.name} <span className="muted">{t("vs")}</span> <TeamAvatar src={o.opponent.avatar} /> <strong>{o.opponent.name}</strong>
                    </span>
                    <span className="pf-score">
                      {o.scoreFor ?? "–"} : {o.scoreAgainst ?? "–"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        );
      })}
    </div>
  );
}

/**
 * Where you sit on each part of the rating, as a percentile of the players you
 * face. The bar is recent form; the tick is your career. Ordered by weight, so
 * the parts that move the rating most come first.
 */
function Components({ items, formWindow }: { items: ComponentSummary[]; formWindow: number }) {
  if (items.length === 0) return null;
  const weakest = items.reduce((a, b) => (b.formPct < a.formPct ? b : a));
  const strongest = items.reduce((a, b) => (b.formPct > a.formPct ? b : a));

  return (
    <section className="panel comps">
      <header className="comps-head">
        <div>
          <h2>{t("What the rating is made of")}<Help>{t("Percentile against the players you face, 0–100. Deaths are flipped: higher always means better.")}</Help></h2>
        </div>
        <div className="legend">
          <span>
            {tx("{0} last {formWindow} games", { "0": <span className="swatch-bar" />, formWindow: formWindow })}</span>
          <span>
            {tx("{0} career", { "0": <span className="swatch-tick" /> })}</span>
        </div>
      </header>

      <div className="comp-rows">
        {items.map((c) => (
          <div className="comp-row" key={c.component}>
            <div className="comp-label">
              <ComponentTip component={c.component} label={rustText(c.label)} weight={c.weight} />
              {c === weakest && <span className="tag weak">{t("weakest")}</span>}
              {c === strongest && <span className="tag strong">{t("strongest")}</span>}
            </div>
            <span className="comp-weight muted">{Math.round(c.weight * 100)}%</span>
            <div
              className="comp-track"
              role="img"
              aria-label={t("{label}: {1} recently, {2} career", { "1": c.formPct.toFixed(0), "2": c.careerPct.toFixed(0), label: rustText(c.label) })}
            >
              <span className="comp-mid" />
              <span className="comp-fill" style={{ width: `${c.formPct}%` }} />
              <span className="comp-career" style={{ left: `${c.careerPct}%` }} />
            </div>
            <span className="comp-value">{c.formPct.toFixed(0)}</span>
            <span className="comp-raw muted">
              {fmtRaw(c)} <span className="unit">{c.unit ? rustText(c.unit) : ""}</span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function GameList(props: { title: string; games: GameRef[]; onOpen: (logId: number) => void }) {
  const { title, games: all, onOpen } = props;
  const sort = useSort(`games-${title}`, all, {
    rating: (g) => g.score,
    date: (g) => g.playedAt,
    map: (g) => splitMap(g.map).name ?? null,
    result: (g) => g.result ?? null,
    kind: (g) => g.kind ?? g.league ?? null,
  });
  const games = sort.sorted;
  return (
    <section className="panel">
      <h2>{title}</h2>
      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="match-table">
          <thead>
            <tr>
              <SortTh k="rating" s={sort} className="num" tip="rating">{t("Rating")}</SortTh>
              <SortTh k="date" s={sort}>{t("Date")}</SortTh>
              <SortTh k="map" s={sort}>{t("Map")}</SortTh>
              <SortTh k="result" s={sort}>{t("Result")}</SortTh>
              <SortTh k="kind" s={sort}>{t("Kind")}</SortTh>
            </tr>
          </thead>
          <tbody>
            {games.map((g) => {
              const { mode, name } = splitMap(g.map);
              return (
                <tr key={g.logId} className="clickable" tabIndex={0} onClick={() => onOpen(g.logId)} onKeyDown={(e) => e.key === "Enter" && onOpen(g.logId)}>
                  <td className="num game-score"><RatingValue v={g.score} /></td>
                  <td className="muted nowrap">{formatDate(g.playedAt, true)}</td>
                  <td className="nowrap" title={g.map ?? undefined}>
                    {mode && <span className="mode">{mode}</span>}
                    {name ?? <span className="muted">{t("unknown")}</span>}
                  </td>
                  <td>{g.result && <span className={`result result-${g.result}`}>{g.result}</span>}</td>
                  <td>
                    {g.kind ? (
                      <span className={`badge badge-${g.kind}`}>
                        {g.kind === "official" && <Etf2lMark size={12} />}
                        {g.kind === "official" ? t("ETF2L") : KIND_LABEL[g.kind].toUpperCase()}
                      </span>
                    ) : (
                      g.league && <span className="badge badge-league">{g.league.toUpperCase()}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function fmtRaw(c: ComponentSummary): string {
  if (c.component === "headshot_share" || c.component === "untraded" || c.component === "space") return `${c.formRaw.toFixed(0)}%`;
  if (c.component === "heal" || c.component === "dpm") return c.formRaw.toFixed(0);
  return c.formRaw.toFixed(2);
}

/**
 * The career cards come from Rust with their numbers and class already in
 * the text (rating.rs, career extras), so the few shapes it builds are
 * recognised here and translated whole. Anything else is looked up as is.
 */
/**
 * Text the 6v6 profile's Rust sends (sixes_profile.rs: component labels and
 * units, career cards), each its own t() call so the translation script
 * finds it.
 */
const RUST_TEXT: Record<string, () => string> = {
  "Round impact": () => t("Round impact"),
  "per 10 min": () => t("per 10 min"),
  "Kills": () => t("Kills"),
  "Assists": () => t("Assists"),
  "Deaths": () => t("Deaths"),
  "Damage per minute": () => t("Damage per minute"),
  "dmg/min": () => t("dmg/min"),
  "Pressure": () => t("Pressure"),
  "Space created": () => t("Space created"),
  "of the team's damage taken": () => t("of the team's damage taken"),
  "Airshots": () => t("Airshots"),
  "Damage ratio": () => t("Damage ratio"),
  "dealt per taken": () => t("dealt per taken"),
  "Medic picks": () => t("Medic picks"),
  "Deaths beside the Medic": () => t("Deaths beside the Medic"),
  "Sticky kills": () => t("Sticky kills"),
  "Sentry kills": () => t("Sentry kills"),
  "Reflect kills": () => t("Reflect kills"),
  "Engineer deaths": () => t("Engineer deaths"),
  "Headshot share": () => t("Headshot share"),
  "of kills": () => t("of kills"),
  "Backstabs": () => t("Backstabs"),
  "Healing per minute": () => t("Healing per minute"),
  "heal/min": () => t("heal/min"),
  "Übers against theirs": () => t("Übers against theirs"),
  "more": () => t("more"),
  "Drops against theirs": () => t("Drops against theirs"),
  "Deaths against theirs": () => t("Deaths against theirs"),
  "Advantages lost": () => t("Advantages lost"),
  "per game": () => t("per game"),
  "Airshots, career": () => t("Airshots, career"),
  "Kills, career": () => t("Kills, career"),
  "Assists, career": () => t("Assists, career"),
  "Healing per minute, career": () => t("Healing per minute, career"),
  "Enemies you hit in the air, across every rated game in this role.": () => t("Enemies you hit in the air, across every rated game in this role."),
  "Enemy Medics you killed, across every rated game in this role.": () => t("Enemy Medics you killed, across every rated game in this role."),
  "Kills across every rated game in this role.": () => t("Kills across every rated game in this role."),
  "Assists across every rated game in this role.": () => t("Assists across every rated game in this role."),
  "Your healing per minute, averaged over every rated game as Medic.": () => t("Your healing per minute, averaged over every rated game as Medic."),
};

/** A label or unit from Rust in the user's language. */
function rustText(s: string): string {
  return RUST_TEXT[s]?.() ?? t(s);
}

function extraText(s: string): string {
  let m = /^([\d.]+) per game$/.exec(s);
  if (m) return t("{0} per game", { "0": m[1] });
  m = /^([+-]?\d+) net$/.exec(s);
  if (m) return t("{0} net", { "0": m[1] });
  m = /^vs enemy (\w+), career$/.exec(s);
  if (m) return t("vs enemy {0}, career", { "0": unitLabel(m[1]) });
  m = /^Your kills on the enemy (\w+) against their kills on you, across every rated game as \w+\.$/.exec(s);
  if (m) return t("Your kills on the enemy {0} against their kills on you, across every rated game as {0}.", { "0": unitLabel(m[1]) });
  m = /^over (\d+) games$/.exec(s);
  if (m) return t("over {0} games", { "0": m[1] });
  return rustText(s);
}
