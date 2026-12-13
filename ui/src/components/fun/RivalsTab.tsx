import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { Duel, FunGame } from "../../api/types";
import { isCombinedMap, knownMaps, mapKey, mapPool, matchMap, yearSpan, type MapPoolRow } from "../../lib/fun";
import { t } from "../../lib/i18n";
import { cardFileName, ratingTone, type CardSpec } from "../../lib/sharecard";
import { SortTh, useSort } from "../../lib/sort";
import { ApiError } from "../ApiError";
import { RatingValue } from "../RatingValue";
import { Loading } from "../Spinner";
import { Help } from "../StatTip";
import { mapLabel, useFunGames } from "./RecordsTab";
import { ShareButton } from "./ShareButton";
import "../analysis/analysis.css";
import "./fun.css";

type Span = "all" | "year" | "90d";

function spanBounds(s: Span): [number, number] {
  const now = Math.floor(Date.now() / 1000);
  if (s === "year") return yearSpan(new Date().getFullYear());
  if (s === "90d") return [now - 90 * 86400, now + 86400];
  return [0, now + 86400];
}

/** Below this many kills between you, a player is not a rival yet. */
const MIN_KILLS = 6;

/**
 * Nemesis and rivalries (Q93): who killed you most, who you killed most, and
 * your record against everyone you meet often, from every kill in your
 * matches' server logs.
 */
export function RivalsTab({ who, onPlayer }: { who: string; onPlayer?: (accountId: number) => void }) {
  const [span, setSpan] = useState<Span>("all");
  const [from, to] = spanBounds(span);
  const q = useQuery({ queryKey: ["duels", span], queryFn: () => api.getDuels(from, to), staleTime: 5 * 60_000 });
  const rows = (q.data ?? []).filter((d) => d.onMe + d.byMe >= MIN_KILLS);
  const nemesis = rows.reduce<Duel | null>((b, d) => (!b || d.onMe > b.onMe ? d : b), null);
  const victim = rows.reduce<Duel | null>((b, d) => (!b || d.byMe > b.byMe ? d : b), null);
  const sort = useSort(
    "fun-rivals",
    rows,
    { name: (d) => d.name.toLowerCase(), onMe: (d) => d.onMe, byMe: (d) => d.byMe, edge: (d) => d.byMe / Math.max(1, d.onMe), matches: (d) => d.matches },
    { key: "onMe", dir: "desc" },
  );
  const sorted = sort.sorted;

  const spanLabel = span === "all" ? t("all time") : span === "year" ? String(new Date().getFullYear()) : t("the last 90 days");
  const duelCard = (d: Duel, kind: "nemesis" | "victim"): CardSpec => ({
    kicker: kind === "nemesis" ? t("Nemesis · {0}", { "0": spanLabel }) : t("Favourite victim · {0}", { "0": spanLabel }),
    title: d.name,
    subtitle: t("{0} matches together", { "0": d.matches }),
    big: kind === "nemesis" ? { value: String(d.onMe), label: t("times they killed {0}", { "0": who }), tone: "neg" } : { value: String(d.byMe), label: t("times {0} killed them", { "0": who }), tone: "pos" },
    stats: [
      { label: t("Their kills on you"), value: String(d.onMe), tone: "neg" },
      { label: t("Your kills on them"), value: String(d.byMe), tone: "pos" },
      { label: t("Your edge"), value: (d.byMe / Math.max(1, d.onMe)).toFixed(2) },
    ],
    who,
  });

  return (
    <div className="fn-stack">
      <section className="panel fn-panel">
        <header className="fn-head">
          <h2>
            {t("Nemesis and rivals")}
            <Help>{t("Every kill between you and another player in your matches, in rounds only. Your edge is your kills on them over theirs on you.")}</Help>
          </h2>
          <div className="km-seg" role="group" aria-label={t("Period")}>
            {(["all", "year", "90d"] as Span[]).map((s) => (
              <button key={s} className={span === s ? "on" : ""} onClick={() => setSpan(s)}>
                {s === "all" ? t("All time") : s === "year" ? String(new Date().getFullYear()) : t("90 days")}
              </button>
            ))}
          </div>
        </header>
        {q.isPending && <Loading>{t("Counting kills…")}</Loading>}
        {q.isError && <ApiError error={q.error} />}
        {q.data && rows.length === 0 && <p className="hint">{t("Nobody you have met often enough yet: kills come from your matches' server logs.")}</p>}
        {nemesis && victim && (
          <div className="fn-two fn-duo-cards">
            <DuelCard d={nemesis} kind="nemesis" onPlayer={onPlayer} share={<ShareButton card={() => duelCard(nemesis, "nemesis")} name={cardFileName("nemesis", nemesis.name)} />} />
            <DuelCard d={victim} kind="victim" onPlayer={onPlayer} share={<ShareButton card={() => duelCard(victim, "victim")} name={cardFileName("victim", victim.name)} />} />
          </div>
        )}
      </section>
      {rows.length > 0 && (
        <section className="panel fn-panel">
          <header className="fn-head">
            <h2>{t("Everyone you meet")}</h2>
            <span className="hint">{t("{0} players with {1} or more kills between you", { "0": rows.length, "1": MIN_KILLS })}</span>
          </header>
          <div className="fn-table-wrap">
            <table className="fn-table">
              <thead>
                <tr>
                  <SortTh k="name" s={sort}>{t("Player")}</SortTh>
                  <SortTh k="onMe" s={sort} className="num">{t("Killed you")}</SortTh>
                  <SortTh k="byMe" s={sort} className="num">{t("You killed")}</SortTh>
                  <SortTh k="edge" s={sort} className="num">{t("Edge")}</SortTh>
                  <SortTh k="matches" s={sort} className="num">{t("Matches")}</SortTh>
                </tr>
              </thead>
              <tbody>
                {sorted.slice(0, 100).map((d) => {
                  const edge = d.byMe / Math.max(1, d.onMe);
                  return (
                    <tr key={d.accountId}>
                      <td>{onPlayer ? <button className="fn-link" onClick={() => onPlayer(d.accountId)}>{d.name || "?"}</button> : d.name}</td>
                      <td className="num fn-neg">{d.onMe}</td>
                      <td className="num fn-pos">{d.byMe}</td>
                      <td className="num">
                        <span className={edge >= 1.2 ? "fn-pos" : edge <= 0.83 ? "fn-neg" : ""}>{edge.toFixed(2)}</span>
                      </td>
                      <td className="num muted">{d.matches}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function DuelCard({ d, kind, share, onPlayer }: { d: Duel; kind: "nemesis" | "victim"; share: React.ReactNode; onPlayer?: (accountId: number) => void }) {
  return (
    <div className={`fn-duel ${kind}`}>
      <div className="fn-duel-top">
        <span className="fn-kicker">{kind === "nemesis" ? t("Your nemesis") : t("Your favourite victim")}</span>
        {share}
      </div>
      <button className="fn-duel-name" onClick={() => onPlayer?.(d.accountId)} disabled={!onPlayer}>
        {d.name || "?"}
      </button>
      <div className="fn-duel-nums">
        <span>
          <strong className="fn-neg">{d.onMe}</strong> {t("killed you")}
        </span>
        <span>
          <strong className="fn-pos">{d.byMe}</strong> {t("you killed")}
        </span>
        <span className="muted">{t("{0} matches", { "0": d.matches })}</span>
      </div>
    </div>
  );
}

/**
 * The map pool report (Q95): your record and rating on every map, the most
 * played first, with the trend of your last five games there. What a
 * captain reads before bans.
 */
export function MapPoolPanel({ games, title, who, hint, tools, resolve, note }: { games: FunGame[]; title?: string; who: string; hint?: string; tools?: React.ReactNode; resolve?: (map: string | null) => string; note?: string | null }) {
  const rows = useMemo(() => mapPool(games, resolve), [games, resolve]);
  const winPct = (r: MapPoolRow) => (r.won + r.lost > 0 ? r.won / (r.won + r.lost) : null);
  const sort = useSort(
    "fun-mappool",
    rows,
    { map: (r) => r.map, games: (r) => r.games, win: winPct, rating: (r) => r.rating, trend: (r) => r.trend },
    { key: "games", dir: "desc" },
  );
  const sorted = sort.sorted;
  const card = (): CardSpec => ({
    kicker: t("Map pool"),
    title: who,
    rows: rows.slice(0, 7).map((r) => ({ left: `${mapLabel(r.map)} · ${r.won}–${r.lost}`, right: r.rating === null ? "–" : r.rating.toFixed(2), tone: ratingTone(r.rating) })),
    who,
  });
  return (
    <section className="panel fn-panel">
      <header className="fn-head">
        <h2>
          {title ?? t("Map pool")}
          <Help>{hint ?? t("Your record and average rating on each map, a map's versions counted as one. Trend: your last five rated matches there against the ones before.")}</Help>
        </h2>
        <div className="fn-tools">
          {tools}
          <ShareButton card={card} name={cardFileName("map-pool", who)} />
        </div>
      </header>
      {note && <p className="hint fn-pool-note">{note}</p>}
      {rows.length === 0 && <p className="hint">{t("No match here yet.")}</p>}
      <div className="fn-table-wrap" hidden={rows.length === 0}>
        <table className="fn-table">
          <thead>
            <tr>
              <SortTh k="map" s={sort}>{t("Map")}</SortTh>
              <SortTh k="games" s={sort} className="num">{t("Matches")}</SortTh>
              <SortTh k="win" s={sort} className="num">{t("Won")}</SortTh>
              <SortTh k="rating" s={sort} className="num">{t("Rating")}</SortTh>
              <SortTh k="trend" s={sort} className="num">{t("Trend")}</SortTh>
            </tr>
          </thead>
          <tbody>
            {sorted.map((r) => {
              const w = winPct(r) ?? -1;
              return (
                <tr key={r.map}>
                  <td>{mapLabel(r.map)}</td>
                  <td className="num">{r.games}</td>
                  <td className="num">
                    {r.won}–{r.lost}
                    {w >= 0 && <span className="muted"> · {Math.round(w * 100)}%</span>}
                  </td>
                  <td className="num">{r.rating === null ? <span className="muted">–</span> : <RatingValue v={r.rating} />}</td>
                  <td className="num">
                    {r.trend === null ? (
                      <span className="muted">–</span>
                    ) : (
                      <span className={r.trend >= 0.03 ? "fn-pos" : r.trend <= -0.03 ? "fn-neg" : "muted"}>
                        {r.trend >= 0 ? "▲" : "▼"} {Math.abs(r.trend).toFixed(2)}
                      </span>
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

/** Your own map pool on the profile's Maps tab, for the format shown. */
export function OwnMapPool({ sixes, who }: { sixes: boolean; who: string }) {
  const q = useFunGames();
  const [scope, setScope] = useState<"team" | "all">("team");
  const [official, setOfficial] = useState(true);
  // Every ETF2L season's pool of the format: the official maps.
  const leagues = useQuery({ queryKey: ["leagues", null, sixes ? "sixes" : "highlander"], queryFn: () => api.getLeagues(undefined, sixes ? "sixes" : "highlander"), staleTime: 30 * 60_000 });
  const pools = useMemo(() => [...new Set((leagues.data?.seasons ?? []).flatMap((s) => s.pool ?? []))], [leagues.data]);
  const mine = useMemo(() => (q.data ?? []).filter((g) => g.sixes === sixes), [q.data, sixes]);
  const known = useMemo(() => knownMaps(mine, pools), [mine, pools]);
  const poolKeys = useMemo(() => new Set(pools.map(mapKey)), [pools]);
  // A variant or a short name counts as the map it means (Flashy: "a
  // matching system to what maps it should be applied to").
  const resolve = useMemo(() => (m: string | null) => matchMap(m, known), [known]);
  if (!q.data || mine.length === 0) return null;
  const scoped = mine.filter((g) => scope === "all" || g.kind === "official" || g.kind === "scrim");
  // Combined logs name several maps: their numbers are no one map's.
  const combined = scoped.filter((g) => isCombinedMap(g.map, known));
  const single = scoped.filter((g) => !isCombinedMap(g.map, known));
  const games = official && poolKeys.size > 0 ? single.filter((g) => poolKeys.has(resolve(g.map))) : single;
  const note = combined.length > 0 ? t("{0} combined logs left out: they hold several maps at once.", { "0": combined.length }) : null;
  const tools = (
    <>
      <div className="km-seg" role="group" aria-label={t("Which maps")}>
        <button className={official ? "on" : ""} onClick={() => setOfficial(true)} disabled={poolKeys.size === 0} title={t("Maps from any ETF2L season's map pool")}>
          {t("Official maps")}
        </button>
        <button className={!official ? "on" : ""} onClick={() => setOfficial(false)}>
          {t("All maps")}
        </button>
      </div>
      <div className="km-seg" role="group" aria-label={t("Which games")}>
        <button className={scope === "team" ? "on" : ""} onClick={() => setScope("team")}>
          {t("Officials and scrims")}
        </button>
        <button className={scope === "all" ? "on" : ""} onClick={() => setScope("all")}>
          {t("All games")}
        </button>
      </div>
    </>
  );
  return <MapPoolPanel games={games} who={who} tools={tools} resolve={resolve} note={note} />;
}
