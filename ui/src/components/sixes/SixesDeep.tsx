import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { SixesDeep } from "../../api/types";
import { capitalize, rating } from "../../lib/format";
import { unitLabel } from "../../lib/gameformat";
import { t, tx } from "../../lib/i18n";
import { SortTh, useSort } from "../../lib/sort";
import { tierOf } from "../etf2l/Brackets";
import { DivisionBadge } from "../players/PlayerProfile";
import { RatingValue } from "../RatingValue";
import { Loading } from "../Spinner";
import { ApiError } from "../ApiError";
import { Help } from "../StatTip";

/**
 * In depth for 6v6 (the parity pass: Highlander's In depth tab): one role's
 * rating each season against the division's, and on each map against the
 * league's, from the 6v6 ratings of every ETF2L 6v6 official in the league
 * sample and the player's own matches.
 */
export function SixesDeepPanel({ role, account = null }: { role: string; account?: number | null }) {
  const q = useQuery({ queryKey: ["sixes_deep", role, account], queryFn: () => api.getSixesDeep(role, account), staleTime: 5 * 60_000 });
  if (q.isPending) {
    return (
      <div className="panel">
        <Loading>{t("Loading…")}</Loading>
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className="panel">
        <ApiError error={q.error} />
      </div>
    );
  }
  return (
    <>
      <BySeason d={q.data} />
      <ByMap d={q.data} />
    </>
  );
}

/** The player's rating minus the yardstick's, coloured as a rating is. */
function Gap({ mine, theirs }: { mine: number; theirs: number | null }) {
  if (theirs === null) return <span className="muted">–</span>;
  const d = mine - theirs;
  const tone = Math.abs(d) < 0.03 ? "rt-even" : d > 0 ? "rt-pos" : "rt-neg";
  return (
    <span className={`rt ${tone}`}>
      {d >= 0 ? "+" : "−"}
      {Math.abs(d).toFixed(2)}
    </span>
  );
}

function BySeason({ d }: { d: SixesDeep }) {
  const sort = useSort("sixes-deep-seasons", d.seasons, {
    season: (s) => s.season,
    games: (s) => s.games,
    rating: (s) => s.rating,
    division: (s) => s.divisionRating,
    gap: (s) => (s.divisionRating === null ? null : s.rating - s.divisionRating),
    rank: (s) => s.rank,
  });
  return (
    <section className="panel">
      <h2>
        {t("By season")}
        <Help>{t("Each ETF2L 6v6 season's officials in this role, against every other player in the role in the same division that season.")}</Help>
      </h2>
      {d.seasons.length === 0 ? (
        <p className="hint">{tx("No rated ETF2L 6v6 official as {0} yet: a season shows once its officials are rated.", { "0": unitLabel(d.role) })}</p>
      ) : (
        <div className="table-wrap">
          <table className="match-table">
            <thead>
              <tr>
                <SortTh k="season" s={sort}>{t("Season")}</SortTh>
                <th>{t("Division")}</th>
                <SortTh k="games" s={sort} className="num">{t("Maps")}</SortTh>
                <SortTh k="rating" s={sort} className="num">{t("Rating")}</SortTh>
                <SortTh k="division" s={sort} className="num">{t("Division's")}</SortTh>
                <SortTh k="gap" s={sort} className="num">{t("Gap")}</SortTh>
                <SortTh k="rank" s={sort} className="num">{t("Rank")}</SortTh>
              </tr>
            </thead>
            <tbody>
              {sort.sorted.map((s) => (
                <tr key={`${s.season}-${s.division}`}>
                  <td className="nowrap">{s.seasonName || tx("Season {0}", { "0": s.season })}</td>
                  <td>
                    <DivisionBadge d={{ name: s.division, tier: Math.floor(tierOf(s.division)) }} />
                  </td>
                  <td className="num">{s.games}</td>
                  <td className="num strong">
                    <RatingValue v={s.rating} />
                  </td>
                  <td className="num muted" title={t("{0} maps", { "0": s.divisionGames })}>
                    {s.divisionRating === null ? "–" : rating(s.divisionRating)}
                  </td>
                  <td className="num">
                    <Gap mine={s.rating} theirs={s.divisionRating} />
                  </td>
                  <td className="num nowrap" title={t("Among the division's players in this role that season with 3 maps or more, by average rating.")}>
                    {s.rank === null ? <span className="muted">–</span> : tx("#{0} of {1}", { "0": s.rank, "1": s.ranked })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ByMap({ d }: { d: SixesDeep }) {
  const sort = useSort("sixes-deep-maps", d.maps, {
    map: (m) => m.map,
    games: (m) => m.games,
    rating: (m) => m.rating,
    league: (m) => m.leagueRating,
    gap: (m) => (m.leagueRating === null ? null : m.rating - m.leagueRating),
  });
  if (d.maps.length === 0) return null;
  return (
    <section className="panel">
      <h2>
        {t("By map")}
        <Help>{t("Every rated game in this role on each map, against the league's: every ETF2L 6v6 official on it, in any division.")}</Help>
      </h2>
      <div className="table-wrap">
        <table className="match-table">
          <thead>
            <tr>
              <SortTh k="map" s={sort}>{t("Map")}</SortTh>
              <SortTh k="games" s={sort} className="num">{t("Maps")}</SortTh>
              <SortTh k="rating" s={sort} className="num">{t("Rating")}</SortTh>
              <SortTh k="league" s={sort} className="num">{t("League's")}</SortTh>
              <SortTh k="gap" s={sort} className="num">{t("Gap")}</SortTh>
            </tr>
          </thead>
          <tbody>
            {sort.sorted.map((m) => (
              <tr key={m.map}>
                <td>{capitalize(m.map)}</td>
                <td className="num">{m.games}</td>
                <td className="num strong">
                  <RatingValue v={m.rating} />
                </td>
                <td className="num muted" title={t("{0} maps", { "0": m.leagueGames })}>
                  {m.leagueRating === null ? "–" : rating(m.leagueRating)}
                </td>
                <td className="num">
                  <Gap mine={m.rating} theirs={m.leagueRating} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
