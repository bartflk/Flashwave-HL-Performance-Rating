import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { Fixture, TeamRosterRow, TeamView } from "../../api/types";
import { mapKey } from "../../lib/fun";
import { openScout } from "../../lib/goto";
import { t, tx } from "../../lib/i18n";
import { roleClass, unitLabel } from "../../lib/gameformat";
import { cardFileName, ratingTone, type CardSpec } from "../../lib/sharecard";
import { ClassIcon } from "../ClassIcon";
import { RatingValue } from "../RatingValue";
import { Loading } from "../Spinner";
import { Help } from "../StatTip";
import { mapLabel } from "./RecordsTab";
import { ShareButton } from "./ShareButton";
import "../analysis/analysis.css";
import "./fun.css";

const HL_ORDER = ["scout", "soldier", "pyro", "demoman", "heavyweapons", "engineer", "medic", "sniper", "spy"];
const SIXES_ORDER = ["scout", "soldier", "demoman", "medic"];

/** A team's lineup in its newest season: one player per class, the one with
 *  the most officials on it, and their rating there. */
function lineup(team: TeamView | null | undefined, sixes: boolean): Array<{ cls: string; p: TeamRosterRow; rating: number | null; officials: number }> {
  if (!team) return [];
  const season = team.seasons?.[0]?.[0];
  const rows = (team.roster ?? [])
    .map((p) => {
      const s = (p.seasons ?? []).find((x) => x.season === season);
      return s && s.class ? { cls: s.class, p, rating: s.rating, officials: s.officials } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const order = sixes ? SIXES_ORDER : HL_ORDER;
  const out: typeof rows = [];
  for (const cls of order) {
    const on = rows.filter((r) => r.cls === cls).sort((a, b) => b.officials - a.officials);
    out.push(...on.slice(0, sixes && (cls === "scout" || cls === "soldier") ? 2 : 1));
  }
  return out;
}

const avg = (xs: Array<number | null>) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

/**
 * Q91: a scouting report on your next official. The opponent's lineup this
 * season and each player's rating on their class, beside yours; the maps
 * they win and lose, the fixture's maps marked; their form; and a win chance
 * fitted on every ETF2L official's result.
 */
export function Scouting({ f, side, sixes, onTeam }: { f: Fixture; side: number; sixes: boolean; onTeam: (id: number) => void }) {
  const opp = f.clan1.id === side ? f.clan2 : f.clan1;
  const us = f.clan1.id === side ? f.clan1 : f.clan2;
  const theirs = useQuery({ queryKey: ["team", opp.id], queryFn: () => api.getTeam(opp.id), staleTime: 5 * 60_000 });
  const ours = useQuery({ queryKey: ["team", us.id], queryFn: () => api.getTeam(us.id), staleTime: 5 * 60_000 });
  const head = useQuery({ queryKey: ["scout_head", opp.id], queryFn: () => api.getScoutHead(opp.id), staleTime: 60_000 });
  const chance = useQuery({ queryKey: ["win_chance", us.id, opp.id], queryFn: () => api.getWinChance(us.id, opp.id), staleTime: 30 * 60_000 });
  if (theirs.isPending || ours.isPending) return <Loading>{t("Reading both teams…")}</Loading>;
  const a = lineup(ours.data, sixes);
  const b = lineup(theirs.data, sixes);
  const avgA = avg(a.map((x) => x.rating));
  const avgB = avg(b.map((x) => x.rating));
  const fixtureMaps = new Set(f.maps.map(mapKey));
  const theirMaps = (theirs.data?.maps ?? []).filter((m) => m.record.played > 0).sort((x, y) => y.record.played - x.record.played);
  const ourMaps = new Map((ours.data?.maps ?? []).map((m) => [mapKey(m.map), m]));
  const form = (theirs.data?.results ?? []).filter((r) => r.scoreFor !== null && r.scoreAgainst !== null).slice(0, 6);
  const c = chance.data;

  const card = (): CardSpec => ({
    kicker: t("Scouting report · {0}", { "0": f.round ?? (f.season !== null ? t("Season {0}", { "0": f.season }) : "") }),
    title: t("{0} vs {1}", { "0": us.name, "1": opp.name }),
    subtitle: f.maps.length > 0 ? f.maps.map(mapLabel).join(" · ") : undefined,
    big: c ? { value: `${Math.round(c.chance * 100)}%`, label: t("win chance for {0}", { "0": us.name }), tone: c.chance >= 0.5 ? "pos" : "neg" } : undefined,
    stats: [
      { label: t("{0} lineup", { "0": us.name }), value: avgA === null ? "–" : avgA.toFixed(2), tone: ratingTone(avgA) },
      { label: t("{0} lineup", { "0": opp.name }), value: avgB === null ? "–" : avgB.toFixed(2), tone: ratingTone(avgB) },
      { label: t("Head-to-head"), value: `${f.h2h.won}–${f.h2h.lost}` },
      { label: t("Their form"), value: form.slice(0, 5).map((r) => ((r.scoreFor ?? 0) > (r.scoreAgainst ?? 0) ? "W" : (r.scoreFor ?? 0) < (r.scoreAgainst ?? 0) ? "L" : "D")).join(" ") || "–" },
    ],
    who: us.name,
  });

  return (
    <section className="panel fn-panel fn-scout">
      <header className="fn-head">
        <h2>
          {t("Scouting report")}
          <Help>{t("Lineups are each team's most-played player on every class this season, with their rating on it. The win chance is from this season's results: each team's strength from rounds won against whom, turned into a chance by how often the stronger team won every ETF2L official.")}</Help>
        </h2>
        <div className="fn-tools">
          {head.data ? (
            <button onClick={() => openScout(opp.id, f.time, false)}>{t("Open the scouting report")}</button>
          ) : (
            <button onClick={() => openScout(opp.id, f.time, true)}>{t("Build a scouting report")}</button>
          )}
          <ShareButton card={card} name={cardFileName("scouting", opp.name)} />
        </div>
      </header>

      {c ? (
        <div className="fn-chance">
          <div className="fn-chance-names">
            <span>{us.name}</span>
            <span>{opp.name}</span>
          </div>
          <div className="fn-chance-bar" role="img" aria-label={t("{0}% win chance", { "0": Math.round(c.chance * 100) })}>
            <i className="us" style={{ width: `${c.chance * 100}%` }}>
              {Math.round(c.chance * 100)}%
            </i>
            <i className="them">{Math.round((1 - c.chance) * 100)}%</i>
          </div>
          <p className="hint">
            {t("Strength this season {0} against {1}, from {2} and {3} officials. The stronger team won {4}% of {5} officials this was measured on.", {
              "0": c.strength[0].toFixed(2),
              "1": c.strength[1].toFixed(2),
              "2": c.games[0],
              "3": c.games[1],
              "4": Math.round(c.favouriteWon * 100),
              "5": c.measuredOn.toLocaleString(),
            })}
          </p>
        </div>
      ) : (
        !chance.isPending && <p className="hint fn-chance-none">{t("No win chance yet: both teams need three or more results this season.")}</p>
      )}

      <div className="fn-two">
        <div>
          <h3 className="fn-sub">{t("Lineups")}</h3>
          {a.length === 0 && b.length === 0 && <p className="hint">{t("No lineup of this season read yet.")}</p>}
          <table className="fn-table fn-lineups" hidden={a.length === 0 && b.length === 0}>
            <thead>
              <tr>
                <th>{us.name}</th>
                <th className="num">{t("Rating")}</th>
                <th aria-label={t("Class")} />
                <th className="num">{t("Rating")}</th>
                <th>
                  <button className="fn-link" onClick={() => onTeam(opp.id)}>
                    {opp.name}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {(sixes ? SIXES_ORDER : HL_ORDER).flatMap((cls) => {
                const n = sixes && (cls === "scout" || cls === "soldier") ? 2 : 1;
                const as = a.filter((x) => x.cls === cls);
                const bs = b.filter((x) => x.cls === cls);
                return Array.from({ length: n }, (_, i) => {
                  const x = as[i];
                  const y = bs[i];
                  if (!x && !y) return null;
                  const edge = x?.rating != null && y?.rating != null ? x.rating - y.rating : null;
                  return (
                    <tr key={`${cls}-${i}`}>
                      <td className={edge !== null && edge >= 0.05 ? "fn-strong" : ""}>{x?.p.name ?? <span className="muted">–</span>}</td>
                      <td className="num">{x?.rating != null ? <RatingValue v={x.rating} /> : <span className="muted">–</span>}</td>
                      <td className="fn-lineup-cls" title={unitLabel(cls)}>
                        <ClassIcon cls={roleClass(cls)} size={18} />
                      </td>
                      <td className="num">{y?.rating != null ? <RatingValue v={y.rating} /> : <span className="muted">–</span>}</td>
                      <td className={edge !== null && edge <= -0.05 ? "fn-strong" : ""}>{y?.p.name ?? <span className="muted">–</span>}</td>
                    </tr>
                  );
                });
              })}
              <tr className="fn-total">
                <td>{t("Average")}</td>
                <td className="num">{avgA === null ? "–" : <RatingValue v={avgA} />}</td>
                <td />
                <td className="num">{avgB === null ? "–" : <RatingValue v={avgB} />}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
        <div>
          <h3 className="fn-sub">{tx("{0}'s maps", { "0": opp.name })}</h3>
          {theirMaps.length === 0 ? (
            <p className="hint">{t("No map of theirs read yet.")}</p>
          ) : (
            <table className="fn-table">
              <thead>
                <tr>
                  <th>{t("Map")}</th>
                  <th className="num">{t("Them")}</th>
                  <th className="num">{t("Rounds")}</th>
                  <th className="num">{t("You")}</th>
                </tr>
              </thead>
              <tbody>
                {theirMaps.slice(0, 10).map((m) => {
                  const mine = ourMaps.get(mapKey(m.map));
                  const pct = m.record.won / Math.max(1, m.record.won + m.record.lost);
                  return (
                    <tr key={m.map} className={fixtureMaps.has(mapKey(m.map)) ? "fn-picked" : ""}>
                      <td>
                        {mapLabel(m.map)}
                        {fixtureMaps.has(mapKey(m.map)) && <span className="fn-tag">{t("this match")}</span>}
                        {!m.inPool && <span className="muted"> · {t("not in the pool")}</span>}
                      </td>
                      <td className="num">
                        <span className={pct >= 0.6 ? "fn-neg" : pct <= 0.4 ? "fn-pos" : ""}>
                          {m.record.won}–{m.record.lost}
                        </span>
                      </td>
                      <td className="num muted">
                        {m.roundsFor}:{m.roundsAgainst}
                      </td>
                      <td className="num">{mine && mine.record.played > 0 ? `${mine.record.won}–${mine.record.lost}` : <span className="muted">–</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {form.length > 0 && (
            <>
              <h3 className="fn-sub">{t("Their latest results")}</h3>
              <ul className="fn-form">
                {form.map((r) => {
                  const res = (r.scoreFor ?? 0) > (r.scoreAgainst ?? 0) ? "W" : (r.scoreFor ?? 0) < (r.scoreAgainst ?? 0) ? "L" : "D";
                  return (
                    <li key={r.matchId} className={`fn-form-${res}`} title={`${r.opponent} ${r.scoreFor}:${r.scoreAgainst}`}>
                      <span className="fn-form-res">{res}</span>
                      <span className="fn-form-opp">{r.opponent}</span>
                      <span className="muted">
                        {r.scoreFor}:{r.scoreAgainst}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
