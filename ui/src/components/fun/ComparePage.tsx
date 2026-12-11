import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { ClassStats, PlayerProfile, PlayerStats } from "../../api/types";
import { comparePair, onCompare } from "../../lib/goto";
import { t } from "../../lib/i18n";
import { classLabel } from "../analysis/common";
import { cardFileName, ratingTone, type CardSpec } from "../../lib/sharecard";
import { ClassIcon } from "../ClassIcon";
import { DivisionBadge } from "../players/PlayerProfile";
import { RatingValue } from "../RatingValue";
import { Loading } from "../Spinner";
import { Help } from "../StatTip";
import { GROUP_LABEL } from "../players/PlayerStats";
import { ShareButton } from "./ShareButton";
import "../analysis/analysis.css";
import "./fun.css";

/** Player search, for either side. */
function Pick({ value, onPick, label }: { value: PlayerProfile | null; onPick: (id: number) => void; label: string }) {
  const [q, setQ] = useState("");
  const hits = useQuery({ queryKey: ["search_catalogue", q], queryFn: () => api.searchCatalogue(q), enabled: q.trim().length >= 2, staleTime: 60_000 });
  return (
    <div className="fn-pick">
      <span className="fn-kicker">{label}</span>
      <div className="fn-pick-who">
        {value?.avatar && <img src={value.avatar} alt="" className="fn-avatar" />}
        <strong>{value?.name ?? t("Pick a player")}</strong>
      </div>
      <input className="fn-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search a name…")} aria-label={t("Search a name")} />
      {q.trim().length >= 2 && hits.data && (
        <ul className="fn-hits">
          {hits.data.slice(0, 8).map((h) => (
            <li key={h.accountId}>
              <button
                onClick={() => {
                  onPick(h.accountId);
                  setQ("");
                }}
              >
                {h.mainClass && <ClassIcon cls={h.mainClass} size={16} />}
                <span>{h.name}</span>
                {h.highest && <DivisionBadge d={h.highest} />}
              </button>
            </li>
          ))}
          {hits.data.length === 0 && <li className="hint">{t("No player by that name.")}</li>}
        </ul>
      )}
    </div>
  );
}

function useSide(id: number | null) {
  const profile = useQuery({ queryKey: ["player_profile", id], queryFn: () => api.getPlayerProfile(id!), enabled: id !== null });
  const stats = useQuery({ queryKey: ["player_stats", id], queryFn: () => api.getPlayerStats(id!), enabled: id !== null });
  return { profile: profile.data ?? null, stats: stats.data ?? null, loading: id !== null && (profile.isPending || stats.isPending) };
}


/**
 * Q92: two players side by side on one class: their rating on the league's
 * scale, now and over a career, the parts it is made of, where they ranked
 * each season, and their league record.
 */
export function ComparePage({ me, onBack }: { me: number | null; onBack: () => void }) {
  const [pair, setPair] = useState<[number | null, number | null]>(() => {
    const [a, b] = comparePair();
    return [a ?? me, b];
  });
  useEffect(
    () =>
      onCompare(() => {
        const [a, b] = comparePair();
        setPair([a ?? me, b]);
      }),
    [me],
  );
  const A = useSide(pair[0]);
  const B = useSide(pair[1]);
  const shared = (A.stats?.classes ?? []).filter((c) => (B.stats?.classes ?? []).some((d) => d.class === c.class));
  const [cls, setCls] = useState<string | null>(null);
  const pickCls = cls && shared.some((c) => c.class === cls) ? cls : (shared[0]?.class ?? A.stats?.classes[0]?.class ?? null);
  const a = A.stats?.classes.find((c) => c.class === pickCls) ?? null;
  const b = B.stats?.classes.find((c) => c.class === pickCls) ?? null;

  const card = (): CardSpec => ({
    kicker: t("Head to head · {0}", { "0": classLabel(pickCls ?? "") }),
    title: `${A.profile?.name ?? "?"} vs ${B.profile?.name ?? "?"}`,
    rows: [
      { left: t("Rating, last 3 months"), right: `${fmt(a?.recent)} · ${fmt(b?.recent)}` },
      { left: t("Rating, career"), right: `${fmt(a?.career)} · ${fmt(b?.career)}` },
      { left: t("Best match"), right: `${fmt(a?.best)} · ${fmt(b?.best)}` },
      { left: t("Rated matches"), right: `${a?.games ?? 0} · ${b?.games ?? 0}` },
      ...(a && b ? a.groups.slice(0, 3).map(([g, v]) => ({ left: groupName(g), right: `${Math.round(v)} · ${Math.round(b.groups.find((x) => x[0] === g)?.[1] ?? 0)}` })) : []),
    ],
    who: t("Ratings on the ETF2L league scale"),
  });

  return (
    <div className="fn-compare-page">
      <div className="fn-wrapped-bar">
        <button className="ts-back" onClick={onBack}>
          <span aria-hidden>‹</span> {t("Back")}
        </button>
        <h1 className="fn-wrapped-title">{t("Compare players")}</h1>
        {a && b && <ShareButton card={card} name={cardFileName("compare", A.profile?.name, B.profile?.name, pickCls)} />}
      </div>
      <div className="fn-two">
        <section className="panel fn-panel">
          <Pick value={A.profile} onPick={(id) => setPair([id, pair[1]])} label={t("Left")} />
        </section>
        <section className="panel fn-panel">
          <Pick value={B.profile} onPick={(id) => setPair([pair[0], id])} label={t("Right")} />
        </section>
      </div>
      {(A.loading || B.loading) && <Loading>{t("Loading both players…")}</Loading>}
      {A.profile && B.profile && A.stats && B.stats && (
        <>
          <section className="panel fn-panel">
            <header className="fn-head">
              <h2>
                {t("On one class")}
                <Help>{t("Ratings on the league's scale, from every official log held: the same numbers as each player's rating card.")}</Help>
              </h2>
              <nav className="class-tabs" aria-label={t("Class")}>
                {(shared.length > 0 ? shared : A.stats.classes).map((c) => (
                  <button key={c.class} className={c.class === pickCls ? "class-tab active" : "class-tab"} onClick={() => setCls(c.class)}>
                    <ClassIcon cls={c.class} size={18} /> {classLabel(c.class)}
                  </button>
                ))}
              </nav>
            </header>
            {shared.length === 0 && <p className="hint">{t("They have no rated class in common: showing the left player's.")}</p>}
            <CompareRows a={a} b={b} />
          </section>
          <div className="fn-two">
            <RecordSide p={A.profile} s={A.stats} cls={pickCls} />
            <RecordSide p={B.profile} s={B.stats} cls={pickCls} />
          </div>
        </>
      )}
    </div>
  );
}

const fmt = (v: number | null | undefined) => (v === null || v === undefined ? "–" : v.toFixed(2));

function groupName(g: string): string {
  return t(GROUP_LABEL[g] ?? g);
}

function CompareRows({ a, b }: { a: ClassStats | null; b: ClassStats | null }) {
  const row = (label: string, x: number | null | undefined, y: number | null | undefined, rating: boolean, max = 2) => {
    const better = x != null && y != null ? (x > y ? "a" : y > x ? "b" : null) : null;
    const w = (v: number | null | undefined) => (v == null ? 0 : Math.min(100, (v / max) * 100));
    return (
      <div className="fn-cmp-row" key={label}>
        <span className={better === "a" ? "fn-cmp-v win" : "fn-cmp-v"}>{x == null ? "–" : rating ? <RatingValue v={x} /> : Math.round(x)}</span>
        <span className="fn-cmp-bar left">
          <i style={{ width: `${w(x)}%` }} className={better === "a" ? "win" : ""} />
        </span>
        <span className="fn-cmp-label">{label}</span>
        <span className="fn-cmp-bar">
          <i style={{ width: `${w(y)}%` }} className={better === "b" ? "win" : ""} />
        </span>
        <span className={better === "b" ? "fn-cmp-v win" : "fn-cmp-v"}>{y == null ? "–" : rating ? <RatingValue v={y} /> : Math.round(y)}</span>
      </div>
    );
  };
  const groups = [...new Set([...(a?.groups ?? []).map((g) => g[0]), ...(b?.groups ?? []).map((g) => g[0])])];
  return (
    <div className="fn-cmp">
      {row(t("Last 3 months"), a?.recent, b?.recent, true)}
      {row(t("Career"), a?.career, b?.career, true)}
      {row(t("Best match"), a?.best, b?.best, true, 3)}
      {row(t("Rated matches"), a?.games, b?.games, false, Math.max(a?.games ?? 1, b?.games ?? 1))}
      {groups.length > 0 && <div className="fn-cmp-sep">{t("What the rating is made of, percentile")}</div>}
      {groups.map((g) => row(groupName(g), a?.groups.find((x) => x[0] === g)?.[1], b?.groups.find((x) => x[0] === g)?.[1], false, 100))}
    </div>
  );
}

function RecordSide({ p, s, cls }: { p: PlayerProfile; s: PlayerStats; cls: string | null }) {
  const ranks = s.ranks.filter((r) => r.class === cls).slice(0, 5);
  const won = p.seasons.reduce((n, x) => n + x.won, 0);
  const lost = p.seasons.reduce((n, x) => n + x.lost, 0);
  return (
    <section className="panel fn-panel">
      <header className="fn-head">
        <h2>{p.name}</h2>
        {p.highest && <DivisionBadge d={p.highest} />}
      </header>
      <dl className="fn-kv">
        <dt>{t("Now")}</dt>
        <dd>{p.current ? `${p.current.team.name} · ${p.current.division}` : "–"}</dd>
        <dt>{t("Officials")}</dt>
        <dd>
          {p.officials.length.toLocaleString()} · {won}–{lost}
        </dd>
        <dt>{t("Seasons")}</dt>
        <dd>{p.seasons.length}</dd>
        <dt>{t("Medals")}</dt>
        <dd>{p.medals.length}</dd>
      </dl>
      {ranks.length > 0 && (
        <>
          <h3 className="fn-sub">{t("Season ranks on {0}", { "0": classLabel(cls ?? "") })}</h3>
          <ul className="fn-ranks">
            {ranks.map((r) => (
              <li key={`${r.season}-${r.division}`}>
                <span>{t("Season {0}", { "0": r.season })}</span>
                <DivisionBadge d={{ name: r.division, tier: r.tier }} />
                <span>
                  <strong>#{r.rank}</strong> <span className="muted">/ {r.of}</span>
                </span>
                <span className={`rt rt-${ratingTone(r.avg)}`}>{r.avg.toFixed(2)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
