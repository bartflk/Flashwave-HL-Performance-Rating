import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { FunGame } from "../../api/types";
import { wrapped, wrappedYear, yearSpan, type Wrapped } from "../../lib/fun";
import { formatDate } from "../../lib/format";
import { t, tx } from "../../lib/i18n";
import { unitLabel, roleClass } from "../../lib/gameformat";
import { cardFileName, ratingTone, type CardSpec } from "../../lib/sharecard";
import { dismissWrappedNotices } from "../../lib/wrappednotice";
import { BACKDROP_MAPS, backdropUrl, type BackdropMap } from "../../lib/theme";
import { ApiError } from "../ApiError";
import { ClassIcon } from "../ClassIcon";
import { RatingValue } from "../RatingValue";
import { Loading } from "../Spinner";
import { mapLabel, useFunGames } from "./RecordsTab";
import { ShareButton } from "./ShareButton";
import "../analysis/analysis.css";
import "./fun.css";

const MONTHS = Array.from({ length: 12 }, (_, m) => new Date(2026, m, 1).toLocaleDateString(undefined, { month: "short" }));
const monthLong = (y: number, m: number) => new Date(y, m, 1).toLocaleDateString(undefined, { month: "long" });
// 4 Jan 2026 was a Sunday: day i of the week is 4 + i January.
const weekdayLong = (d: number) => new Date(2026, 0, 4 + d).toLocaleDateString(undefined, { weekday: "long" });

type Tone = "accent" | "red" | "blu" | "gold" | "green" | "violet";

interface Slide {
  id: string;
  tone: Tone;
  /** The map screenshot behind the card; the card's default when missing. */
  bg?: BackdropMap | null;
  body: ReactNode;
  card: () => CardSpec;
}

/**
 * Wrapped (Q88, Flashy: "first: it is December"; "make the wrapped a bit
 * nicer ... put in some nicer stats too"): your year in cards, one at a
 * time, each with its own colour, the numbers counting up, maps behind the
 * map cards, and each saved or copied as an image.
 */
export function WrappedPage({ name, onBack, onOpenMatch }: { name: string; onBack: () => void; onOpenMatch: (logId: number) => void }) {
  const games = useFunGames();
  const years = useMemo(() => {
    const ys = new Set((games.data ?? []).map((g) => new Date(g.playedAt * 1000).getFullYear()));
    return [...ys].sort((a, b) => b - a);
  }, [games.data]);
  const [year, setYear] = useState(wrappedYear());
  const [from, to] = yearSpan(year);
  const duels = useQuery({ queryKey: ["duels", "y", year], queryFn: () => api.getDuels(from, to), staleTime: 10 * 60_000 });
  const mates = useQuery({ queryKey: ["period_mates", year], queryFn: () => api.getPeriodMates(from, to), staleTime: 10 * 60_000 });
  const [i, setI] = useState(0);
  // Opening Wrapped answers the banner and the notification.
  useEffect(() => dismissWrappedNotices(), []);

  const w = useMemo(() => (games.data ? wrapped(games.data, year, duels.data ?? [], mates.data ?? []) : null), [games.data, year, duels.data, mates.data]);
  const slides = useMemo(() => (w ? buildSlides(w, name, onOpenMatch) : []), [w, name, onOpenMatch]);
  const n = slides.length;

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === "ArrowRight") setI((x) => Math.min(n - 1, x + 1));
      if (e.key === "ArrowLeft") setI((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [n]);

  if (games.isPending) return <div className="fn-wrapped-page"><Loading>{t("Loading your year…")}</Loading></div>;
  if (games.isError) return <div className="fn-wrapped-page"><ApiError error={games.error} /></div>;
  const slide = slides[Math.min(i, n - 1)];

  return (
    <div className="fn-wrapped-page">
      <div className="fn-wrapped-bar">
        <button className="ts-back" onClick={onBack}>
          <span aria-hidden>‹</span> {t("Back")}
        </button>
        <h1 className="fn-wrapped-title">{t("{0} Wrapped", { "0": year })}</h1>
        <select value={year} onChange={(e) => (setYear(Number(e.target.value)), setI(0))} aria-label={t("Year")}>
          {(years.includes(year) ? years : [year, ...years]).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
      {!w || w.games === 0 ? (
        <div className="panel">
          <p className="hint">{t("No match of yours in {0}.", { "0": year })}</p>
        </div>
      ) : (
        <>
          <div className="fn-dots" role="tablist" aria-label={t("Cards")}>
            {slides.map((s, k) => (
              <button key={s.id} role="tab" aria-selected={k === i} className={k === i ? "fn-dot on" : k < i ? "fn-dot seen" : "fn-dot"} onClick={() => setI(k)} aria-label={t("Card {0}", { "0": k + 1 })} />
            ))}
          </div>
          <div className="fn-stage">
            <button className="fn-nav" onClick={() => setI((x) => Math.max(0, x - 1))} disabled={i === 0} aria-label={t("Previous card")}>
              ‹
            </button>
            <article className={`fn-slide tone-${slide.tone}`} key={`${year}-${slide.id}`}>
              <div className="fn-slide-bg" style={{ backgroundImage: `url("${backdropUrl(bgOf(slide))}")` }} aria-hidden />
              <div className="fn-slide-shade" aria-hidden />
              <div className="fn-slide-body">{slide.body}</div>
            </article>
            <button className="fn-nav" onClick={() => setI((x) => Math.min(n - 1, x + 1))} disabled={i >= n - 1} aria-label={t("Next card")}>
              ›
            </button>
          </div>
          <div className="fn-wrapped-foot">
            <ShareButton card={() => ({ ...slide.card(), backdrop: backdropUrl(bgOf(slide)) })} name={cardFileName("wrapped", year, slide.id, name)} label={t("Share this card")} />
          </div>
        </>
      )}
    </div>
  );
}

/** Each card's map screenshot, unless the card names its own map. */
const BG_BY_ID: Record<string, BackdropMap> = {
  year: "upward",
  when: "coldfront",
  class: "badlands",
  map: "swiftwater",
  best: "process",
  months: "coldfront",
  officials: "gravel",
  milestones: "dustbowl",
  rivals: "badlands",
  squad: "swiftwater",
  numbers: "process",
  vs: "dustbowl",
  persona: "gravel",
  summary: "upward",
};
const bgOf = (s: Slide): BackdropMap => s.bg ?? BG_BY_ID[s.id] ?? "upward";

/** The screenshot of a map, when the app has one: "pl_upward_f12" is Upward. */
function backdropFor(map: string | null): BackdropMap | null {
  const key = (map ?? "").toLowerCase();
  return BACKDROP_MAPS.find((b) => key.includes(b)) ?? null;
}

/** A number counting up to its value when the card opens. */
function CountUp({ to, decimals = 0, suffix = "" }: { to: number; decimals?: number; suffix?: string }) {
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [v, setV] = useState(reduce ? to : 0);
  useEffect(() => {
    if (reduce) return;
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 900);
      setV(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, reduce]);
  const shown = decimals > 0 ? v.toFixed(decimals) : Math.round(v).toLocaleString();
  return (
    <>
      {shown}
      {suffix}
    </>
  );
}

function Big({ value, label, tone }: { value: ReactNode; label: string; tone?: string }) {
  return (
    <div className="fn-big">
      <span className={`fn-big-value ${tone ?? ""}`}>{value}</span>
      <span className="fn-big-label">{label}</span>
    </div>
  );
}

/** A small tile: a label, a value, a line under it. */
function Tile({ label, value, sub, onClick }: { label: string; value: ReactNode; sub?: ReactNode; onClick?: () => void }) {
  const inner = (
    <>
      <span className="fn-tile-label">{label}</span>
      <span className="fn-tile-value">{value}</span>
      {sub && <span className="fn-tile-sub">{sub}</span>}
    </>
  );
  return onClick ? (
    <button className="fn-tile" onClick={onClick}>
      {inner}
    </button>
  ) : (
    <div className="fn-tile">{inner}</div>
  );
}

const pct = (a: number, b: number) => (a + b > 0 ? Math.round((a / (a + b)) * 100) : null);
const dpmOf = (g: FunGame) => Math.round((g.dmg * 60) / Math.max(1, g.timeS));
const clock = (h: number) => new Date(2026, 0, 1, h).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

function Delta({ now, before, decimals = 0 }: { now: number | null; before: number | null; decimals?: number }) {
  if (now === null || before === null) return <span className="muted">–</span>;
  const d = now - before;
  const shown = decimals ? Math.abs(d).toFixed(decimals) : Math.round(Math.abs(d)).toLocaleString();
  if (Math.abs(d) < (decimals ? 0.005 : 0.5)) return <span className="muted">=</span>;
  return <span className={d > 0 ? "fn-pos" : "fn-neg"}>{d > 0 ? "▲" : "▼"} {shown}</span>;
}

function buildSlides(w: Wrapped, name: string, onOpenMatch: (logId: number) => void): Slide[] {
  const y = w.year;
  const kicker = (s: string) => `${t("{0} Wrapped", { "0": y })} · ${s}`;
  const out: Slide[] = [];
  const winPct = pct(w.won, w.lost);

  // 1. The year.
  out.push({
    id: "year",
    tone: "accent",
    body: (
      <>
        <span className="fn-kicker">{t("Your year")}</span>
        <div className="fn-year-big" aria-hidden>
          {y}
        </div>
        <h2 className="fn-slide-title">{tx("{0}, this was your {1}", { "0": name, "1": <span className="fn-accent" key="y">{y}</span> })}</h2>
        <div className="fn-bigs">
          <Big value={<CountUp to={w.games} />} label={t("matches")} />
          <Big value={<CountUp to={Math.round(w.hours)} />} label={t("hours on the server")} />
          <Big value={<CountUp to={w.officials} />} label={t("officials")} />
          {winPct !== null && <Big value={<CountUp to={winPct} suffix="%" />} label={t("won")} />}
        </div>
        {w.first && w.last && <p className="fn-slide-note">{t("From {0} to {1}.", { "0": formatDate(w.first.playedAt, true), "1": formatDate(w.last.playedAt, true) })}</p>}
      </>
    ),
    card: () => ({
      kicker: kicker(t("Your year")),
      title: t("{0}'s {1}", { "0": name, "1": y }),
      stats: [
        { label: t("Matches"), value: w.games.toLocaleString() },
        { label: t("Hours"), value: Math.round(w.hours).toLocaleString() },
        { label: t("Officials"), value: w.officials.toLocaleString() },
        { label: t("Won"), value: winPct === null ? "–" : `${winPct}%` },
      ],
      who: name,
    }),
  });

  // 2. When you played.
  if (w.weekday !== null && w.hour !== null) {
    const perWeek = w.games / 52;
    out.push({
      id: "when",
      tone: "violet",
      body: (
        <>
          <span className="fn-kicker">{t("When you played")}</span>
          <h2 className="fn-slide-title">{tx("{0} evenings were made for TF2", { "0": <span className="fn-accent" key="d">{weekdayLong(w.weekday)}</span> })}</h2>
          <div className="fn-tiles">
            <Tile label={t("Favourite day")} value={weekdayLong(w.weekday)} />
            <Tile label={t("Favourite hour")} value={clock(w.hour)} sub={t("when most matches started")} />
            {w.busiestDay && <Tile label={t("Busiest day")} value={t("{0} matches", { "0": w.busiestDay.games })} sub={formatDate(w.busiestDay.at, true)} />}
            <Tile label={t("A week, on average")} value={t("{0} matches", { "0": perWeek.toFixed(1) })} sub={t("{0} hours", { "0": (w.hours / 52).toFixed(1) })} />
          </div>
        </>
      ),
      card: () => ({
        kicker: kicker(t("When you played")),
        title: weekdayLong(w.weekday!),
        subtitle: t("Favourite day"),
        stats: [
          { label: t("Favourite hour"), value: clock(w.hour!) },
          ...(w.busiestDay ? [{ label: t("Busiest day"), value: t("{0} matches", { "0": w.busiestDay.games }) }] : []),
          { label: t("A week, on average"), value: perWeek.toFixed(1) },
        ],
        who: name,
      }),
    });
  }

  // 3. Your classes.
  if (w.classes.length > 0) {
    const c = w.classes[0];
    out.push({
      id: "class",
      tone: "gold",
      body: (
        <>
          <span className="fn-kicker">{t("Your class")}</span>
          <div className="fn-slide-hero">
            <ClassIcon cls={roleClass(c.slot)} size={110} />
            <div>
              <h2 className="fn-slide-title fn-huge">{unitLabel(c.slot)}</h2>
              <p className="fn-slide-note">{t("{0}% of your time, {1} hours.", { "0": Math.round(c.share * 100), "1": Math.round(c.hours) })}</p>
            </div>
          </div>
          <ul className="fn-shares">
            {w.classes.map((x) => (
              <li key={x.slot}>
                <ClassIcon cls={roleClass(x.slot)} size={22} />
                <span className="fn-share-name">{unitLabel(x.slot)}</span>
                <span className="fn-share-bar">
                  <i style={{ width: `${Math.max(3, x.share * 100)}%` }} />
                </span>
                <span className="fn-share-pct">{Math.round(x.share * 100)}%</span>
              </li>
            ))}
          </ul>
        </>
      ),
      card: () => ({
        kicker: kicker(t("Your class")),
        title: unitLabel(c.slot),
        big: { value: `${Math.round(c.share * 100)}%`, label: t("of the year"), tone: "accent" },
        rows: w.classes.map((x) => ({ left: unitLabel(x.slot), right: `${Math.round(x.share * 100)}% · ${Math.round(x.hours)} h` })),
        who: name,
      }),
    });
  }

  // 4. Your maps.
  if (w.maps.length > 0) {
    const m = w.maps[0];
    out.push({
      id: "map",
      tone: "green",
      bg: backdropFor(w.maps[0].map),
      body: (
        <>
          <span className="fn-kicker">{t("Your map")}</span>
          <h2 className="fn-slide-title fn-huge">{mapLabel(m.map)}</h2>
          <div className="fn-bigs">
            <Big value={<CountUp to={m.games} />} label={t("matches there")} />
            <Big value={<CountUp to={m.won} />} label={t("won")} />
            {m.rating !== null && <Big value={<RatingValue v={m.rating} />} label={t("average rating")} />}
          </div>
          {w.maps.length > 1 && (
            <ul className="fn-maprank">
              {w.maps.map((x, k) => (
                <li key={x.map}>
                  <span className="fn-maprank-n">{k + 1}</span>
                  <span className="fn-maprank-name">{mapLabel(x.map)}</span>
                  <span className="muted">{t("{0} matches", { "0": x.games })}</span>
                  <span>
                    {x.won}–{x.lost}
                    {pct(x.won, x.lost) !== null && <span className="muted"> · {pct(x.won, x.lost)}%</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      ),
      card: () => ({
        kicker: kicker(t("Your map")),
        title: mapLabel(m.map),
        big: { value: String(m.games), label: t("matches"), tone: "accent" },
        rows: w.maps.map((x) => ({ left: mapLabel(x.map), right: `${x.won}–${x.lost}${pct(x.won, x.lost) !== null ? ` · ${pct(x.won, x.lost)}%` : ""}` })),
        who: name,
      }),
    });
  }

  // 5. Your best match, and the other big games.
  if (w.best) {
    const b = w.best;
    out.push({
      id: "best",
      tone: "accent",
      bg: backdropFor(b.map),
      body: (
        <>
          <span className="fn-kicker">{t("Your best match")}</span>
          <button className="fn-best" onClick={() => onOpenMatch(b.logId)} title={t("Open the match")}>
            <span className="fn-best-rating">
              <RatingValue v={b.rating ?? 0} />
            </span>
            <div>
              <h2 className="fn-slide-title">
                {mapLabel(b.map)} · {formatDate(b.playedAt, true)}
              </h2>
              <p className="fn-slide-note">
                {b.class && <>{unitLabel(b.sixes ? (b.role ?? b.class) : b.class)} · </>}
                {t("{0} kills, {1} deaths, {2} assists", { "0": b.kills, "1": b.deaths, "2": b.assists })} · {t("{0} DPM", { "0": dpmOf(b) })}
              </p>
            </div>
          </button>
          <div className="fn-tiles">
            {w.mostKills && <Tile label={t("Most kills")} value={w.mostKills.kills} sub={`${mapLabel(w.mostKills.map)} · ${formatDate(w.mostKills.playedAt)}`} onClick={() => onOpenMatch(w.mostKills!.logId)} />}
            {w.bestDpm && <Tile label={t("Highest DPM")} value={dpmOf(w.bestDpm)} sub={`${mapLabel(w.bestDpm.map)} · ${formatDate(w.bestDpm.playedAt)}`} onClick={() => onOpenMatch(w.bestDpm!.logId)} />}
            {w.longestStreak && <Tile label={t("Longest killstreak")} value={w.longestStreak.longestStreak} sub={`${mapLabel(w.longestStreak.map)} · ${formatDate(w.longestStreak.playedAt)}`} onClick={() => onOpenMatch(w.longestStreak!.logId)} />}
          </div>
        </>
      ),
      card: () => ({
        kicker: kicker(t("Your best match")),
        title: mapLabel(b.map),
        subtitle: formatDate(b.playedAt, true),
        big: { value: (b.rating ?? 0).toFixed(2), label: t("rating"), tone: ratingTone(b.rating) },
        stats: [
          { label: t("Kills"), value: String(b.kills) },
          { label: t("Deaths"), value: String(b.deaths) },
          { label: t("Assists"), value: String(b.assists) },
          { label: t("DPM"), value: String(dpmOf(b)) },
        ],
        who: name,
      }),
    });
  }

  // 6. Month by month.
  if (w.months.some((v) => v !== null)) {
    const max = Math.max(...w.months.map((v) => v ?? 0));
    const min = Math.min(...w.months.filter((v): v is number => v !== null));
    const base = Math.max(0, min - 0.15);
    out.push({
      id: "months",
      tone: "blu",
      body: (
        <>
          <span className="fn-kicker">{t("Month by month")}</span>
          <h2 className="fn-slide-title">
            {w.bestMonth !== null ? tx("Your best month was {0}", { "0": <span className="fn-accent" key="m">{monthLong(y, w.bestMonth)}</span> }) : t("Your rating, month by month")}
          </h2>
          <div className="fn-months">
            {w.months.map((v, m) => (
              <div key={m} className={m === w.bestMonth ? "fn-month best" : "fn-month"}>
                <span className="fn-month-v">{v === null ? "" : v.toFixed(2)}</span>
                <span className="fn-month-bar">
                  <i style={{ height: v === null ? 0 : `${Math.max(4, ((v - base) / (max - base || 1)) * 100)}%` }} />
                </span>
                <span className="fn-month-l">{MONTHS[m]}</span>
              </div>
            ))}
          </div>
          <p className="fn-slide-note">
            {w.rating !== null && <>{tx("Your average for the year: {0}.", { "0": <RatingValue key="r" v={w.rating} /> })} </>}
          </p>
        </>
      ),
      card: () => ({
        kicker: kicker(t("Month by month")),
        title: w.bestMonth !== null ? t("Best month: {0}", { "0": monthLong(y, w.bestMonth) }) : t("Rating by month"),
        bars: { title: t("Average rating"), items: w.months.map((v, m) => ({ label: MONTHS[m], value: v })), base, highlight: w.bestMonth, decimals: 2 },
        who: name,
      }),
    });
  }

  // 7. Officials.
  if (w.officials > 0) {
    const op = pct(w.officialsWon, w.officialsLost);
    out.push({
      id: "officials",
      tone: "gold",
      body: (
        <>
          <span className="fn-kicker">{t("Officials")}</span>
          <h2 className="fn-slide-title">{t("When it counted")}</h2>
          <div className="fn-bigs">
            <Big value={<CountUp to={w.officials} />} label={t("officials played")} />
            <Big value={`${w.officialsWon}–${w.officialsLost}`} label={t("won and lost")} />
            {op !== null && <Big value={<CountUp to={op} suffix="%" />} label={t("won")} tone={op >= 50 ? "fn-pos" : ""} />}
          </div>
          <div className="fn-tiles">
            <Tile label={t("Longest winning run")} value={t("{0} matches", { "0": w.winStreak })} sub={t("every match, not only officials")} />
            <Tile label={t("Hottest run")} value={t("{0} matches", { "0": w.hotStreak })} sub={t("rated 1.00 or better in a row")} />
          </div>
        </>
      ),
      card: () => ({
        kicker: kicker(t("Officials")),
        title: t("When it counted"),
        big: op !== null ? { value: `${op}%`, label: t("officials won"), tone: op >= 50 ? "pos" : "neg" } : undefined,
        stats: [
          { label: t("Officials"), value: String(w.officials) },
          { label: t("Won–lost"), value: `${w.officialsWon}–${w.officialsLost}` },
          { label: t("Winning run"), value: String(w.winStreak) },
          { label: t("1.00+ in a row"), value: String(w.hotStreak) },
        ],
        who: name,
      }),
    });
  }

  // 8. Records and achievements.
  if (w.recordsSet > 0 || w.achievementsEarned.length > 0) {
    out.push({
      id: "milestones",
      tone: "violet",
      body: (
        <>
          <span className="fn-kicker">{t("Milestones")}</span>
          <div className="fn-bigs">
            <Big value={<CountUp to={w.recordsSet} />} label={t("personal records set")} />
            <Big value={<CountUp to={w.achievementsEarned.length} />} label={t("achievements earned")} />
          </div>
          {w.achievementsEarned.length > 0 && (
            <ul className="fn-chips">
              {w.achievementsEarned.map((a) => (
                <li key={a}>{t(a)}</li>
              ))}
            </ul>
          )}
        </>
      ),
      card: () => ({
        kicker: kicker(t("Milestones")),
        title: name,
        stats: [
          { label: t("Records set"), value: String(w.recordsSet) },
          { label: t("Achievements"), value: String(w.achievementsEarned.length) },
        ],
        rows: w.achievementsEarned.slice(0, 4).map((a) => ({ left: t(a), right: "★", tone: "accent" as const })),
        who: name,
      }),
    });
  }

  // 9. Rivals.
  if (w.nemesis || w.victim) {
    out.push({
      id: "rivals",
      tone: "red",
      body: (
        <>
          <span className="fn-kicker">{t("Your rivals")}</span>
          <div className="fn-rivals">
            {w.nemesis && (
              <div className="fn-rival">
                <span className="muted">{t("Your nemesis")}</span>
                <strong>{w.nemesis.name}</strong>
                <span>
                  <b className="fn-neg">{w.nemesis.onMe}</b> {t("times they killed you")}
                </span>
              </div>
            )}
            {w.victim && (
              <div className="fn-rival">
                <span className="muted">{t("Your favourite victim")}</span>
                <strong>{w.victim.name}</strong>
                <span>
                  <b className="fn-pos">{w.victim.byMe}</b> {t("times you killed them")}
                </span>
              </div>
            )}
          </div>
          {w.opponents > 0 && <p className="fn-slide-note">{t("You traded kills with {0} different players this year.", { "0": w.opponents.toLocaleString() })}</p>}
        </>
      ),
      card: () => ({
        kicker: kicker(t("Your rivals")),
        title: name,
        rows: [
          ...(w.nemesis ? [{ left: t("Nemesis: {0}", { "0": w.nemesis.name }), right: t("{0} kills on you", { "0": w.nemesis.onMe }), tone: "neg" as const }] : []),
          ...(w.victim ? [{ left: t("Favourite victim: {0}", { "0": w.victim.name }), right: t("{0} kills", { "0": w.victim.byMe }), tone: "pos" as const }] : []),
        ],
        who: name,
      }),
    });
  }

  // 10. The squad.
  if (w.mates.length > 0) {
    out.push({
      id: "squad",
      tone: "green",
      body: (
        <>
          <span className="fn-kicker">{t("Your squad")}</span>
          <h2 className="fn-slide-title">{w.duo ? tx("{0} was by your side the most", { "0": <span className="fn-accent" key="n">{w.duo.name}</span> }) : t("The people you played with")}</h2>
          <ol className="fn-squad">
            {w.mates.map((m, k) => (
              <li key={m.accountId}>
                <span className="fn-squad-n">{k + 1}</span>
                <span className="fn-squad-name">{m.name}</span>
                <span>{t("{0} matches", { "0": m.games })}</span>
                <span className="muted">{t("{0}% won", { "0": Math.round((m.won / Math.max(1, m.games)) * 100) })}</span>
              </li>
            ))}
          </ol>
        </>
      ),
      card: () => ({
        kicker: kicker(t("Your squad")),
        title: w.duo?.name ?? name,
        rows: w.mates.map((m) => ({ left: m.name, right: `${m.games} · ${Math.round((m.won / Math.max(1, m.games)) * 100)}%` })),
        who: name,
      }),
    });
  }

  // 11. By the numbers.
  out.push({
    id: "numbers",
    tone: "blu",
    body: (
      <>
        <span className="fn-kicker">{t("By the numbers")}</span>
        <div className="fn-bigs fn-bigs-grid">
          <Big value={<CountUp to={w.kills} />} label={t("kills")} />
          <Big value={<CountUp to={w.deaths} />} label={t("deaths")} />
          <Big value={<CountUp to={w.assists} />} label={t("assists")} />
          {w.kd !== null && <Big value={<CountUp to={w.kd} decimals={2} />} label={t("K/D")} />}
          <Big value={<CountUp to={w.damage} />} label={t("damage")} />
          {w.dpm !== null && <Big value={<CountUp to={Math.round(w.dpm)} />} label={t("damage a minute")} />}
          {w.heal > 0 && <Big value={<CountUp to={w.heal} />} label={t("healing")} />}
          {w.headshots > 0 && <Big value={<CountUp to={w.headshots} />} label={t("headshots")} />}
          {w.airshots > 0 && <Big value={<CountUp to={w.airshots} />} label={t("airshots")} />}
          {w.backstabs > 0 && <Big value={<CountUp to={w.backstabs} />} label={t("backstabs")} />}
        </div>
      </>
    ),
    card: () => ({
      kicker: kicker(t("By the numbers")),
      title: name,
      stats: [
        { label: t("Kills"), value: w.kills.toLocaleString() },
        { label: t("Deaths"), value: w.deaths.toLocaleString() },
        ...(w.kd !== null ? [{ label: t("K/D"), value: w.kd.toFixed(2) }] : []),
        { label: t("Damage"), value: w.damage.toLocaleString() },
        ...(w.dpm !== null ? [{ label: t("DPM"), value: String(Math.round(w.dpm)) }] : []),
        ...(w.heal > 0 ? [{ label: t("Healing"), value: w.heal.toLocaleString() }] : []),
        ...(w.headshots > 0 ? [{ label: t("Headshots"), value: w.headshots.toLocaleString() }] : []),
        ...(w.airshots > 0 ? [{ label: t("Airshots"), value: w.airshots.toLocaleString() }] : []),
      ],
      who: name,
    }),
  });

  // 12. Against last year.
  if (w.prev) {
    const p = w.prev;
    out.push({
      id: "vs",
      tone: "accent",
      body: (
        <>
          <span className="fn-kicker">{t("Against {0}", { "0": y - 1 })}</span>
          <h2 className="fn-slide-title">{w.rating !== null && p.rating !== null && w.rating > p.rating ? t("You got better") : w.games > p.games ? t("You played more") : t("A year on")}</h2>
          <table className="fn-vs">
            <thead>
              <tr>
                <th />
                <th className="num">{y - 1}</th>
                <th className="num">{y}</th>
                <th className="num" />
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{t("Matches")}</td>
                <td className="num">{p.games.toLocaleString()}</td>
                <td className="num">{w.games.toLocaleString()}</td>
                <td className="num">
                  <Delta now={w.games} before={p.games} />
                </td>
              </tr>
              <tr>
                <td>{t("Hours")}</td>
                <td className="num">{Math.round(p.hours).toLocaleString()}</td>
                <td className="num">{Math.round(w.hours).toLocaleString()}</td>
                <td className="num">
                  <Delta now={w.hours} before={p.hours} />
                </td>
              </tr>
              <tr>
                <td>{t("Average rating")}</td>
                <td className="num">{p.rating === null ? "–" : <RatingValue v={p.rating} />}</td>
                <td className="num">{w.rating === null ? "–" : <RatingValue v={w.rating} />}</td>
                <td className="num">
                  <Delta now={w.rating} before={p.rating} decimals={2} />
                </td>
              </tr>
            </tbody>
          </table>
        </>
      ),
      card: () => ({
        kicker: kicker(t("Against {0}", { "0": y - 1 })),
        title: name,
        rows: [
          { left: t("Matches"), right: `${p.games} → ${w.games}` },
          { left: t("Hours"), right: `${Math.round(p.hours)} → ${Math.round(w.hours)}` },
          { left: t("Average rating"), right: `${p.rating?.toFixed(2) ?? "–"} → ${w.rating?.toFixed(2) ?? "–"}`, tone: w.rating !== null && p.rating !== null ? (w.rating >= p.rating ? "pos" : "neg") : null },
        ],
        who: name,
      }),
    });
  }

  // 13. Who you were.
  if (w.persona && w.classes[0]) {
    const per = w.persona;
    out.push({
      id: "persona",
      tone: "violet",
      body: (
        <>
          <span className="fn-kicker">{t("Your {0} in one word", { "0": y })}</span>
          <div className="fn-slide-hero">
            <ClassIcon cls={roleClass(w.classes[0].slot)} size={96} />
            <h2 className="fn-slide-title fn-huge">{t(per.title)}</h2>
          </div>
          <p className="fn-persona-line">{t(per.line)}</p>
        </>
      ),
      card: () => ({ kicker: kicker(t("Who you were")), title: t(per.title), subtitle: t(per.line), who: name }),
    });
  }

  // 14. The whole year on one card.
  out.push({
    id: "summary",
    tone: "accent",
    body: (
      <>
        <span className="fn-kicker">{t("That was {0}", { "0": y })}</span>
        <h2 className="fn-slide-title">{t("{0}'s year on one card", { "0": name })}</h2>
        <ul className="fn-summary">
          <li><span>{t("Matches")}</span><strong>{w.games.toLocaleString()}</strong></li>
          <li><span>{t("Hours")}</span><strong>{Math.round(w.hours).toLocaleString()}</strong></li>
          {w.classes[0] && <li><span>{t("Class")}</span><strong>{unitLabel(w.classes[0].slot)}</strong></li>}
          {w.maps[0] && <li><span>{t("Map")}</span><strong>{mapLabel(w.maps[0].map)}</strong></li>}
          {w.rating !== null && <li><span>{t("Average rating")}</span><strong><RatingValue v={w.rating} /></strong></li>}
          {w.best && <li><span>{t("Best match")}</span><strong><RatingValue v={w.best.rating ?? 0} /> · {mapLabel(w.best.map)}</strong></li>}
          {w.officials > 0 && <li><span>{t("Officials")}</span><strong>{w.officialsWon}–{w.officialsLost}</strong></li>}
          {w.nemesis && <li><span>{t("Nemesis")}</span><strong>{w.nemesis.name}</strong></li>}
          {w.duo && <li><span>{t("Duo")}</span><strong>{w.duo.name}</strong></li>}
          {w.persona && <li><span>{t("Who you were")}</span><strong>{t(w.persona.title)}</strong></li>}
        </ul>
      </>
    ),
    card: () => ({
      kicker: kicker(t("The year on one card")),
      title: t("{0}'s {1}", { "0": name, "1": y }),
      subtitle: w.persona ? t(w.persona.title) : undefined,
      stats: [
        { label: t("Matches"), value: w.games.toLocaleString() },
        { label: t("Hours"), value: Math.round(w.hours).toLocaleString() },
        ...(w.classes[0] ? [{ label: t("Class"), value: unitLabel(w.classes[0].slot) }] : []),
        ...(w.maps[0] ? [{ label: t("Map"), value: mapLabel(w.maps[0].map) }] : []),
        ...(w.rating !== null ? [{ label: t("Average rating"), value: w.rating.toFixed(2), tone: ratingTone(w.rating) }] : []),
        ...(w.best ? [{ label: t("Best rating"), value: (w.best.rating ?? 0).toFixed(2), tone: ratingTone(w.best.rating) }] : []),
        ...(winPct !== null ? [{ label: t("Won"), value: `${winPct}%` }] : []),
        ...(w.nemesis ? [{ label: t("Nemesis"), value: w.nemesis.name }] : []),
      ],
      who: name,
    }),
  });
  return out;
}

/**
 * The banner that opens Wrapped, in December and January: on the profile,
 * and on Matches with a × (Flashy: "put a banner up on the matches page
 * that you can click away so people can see it").
 */
export function WrappedBanner({ onOpen, onClose }: { onOpen: () => void; onClose?: () => void }) {
  const now = new Date();
  if (now.getMonth() !== 11 && now.getMonth() !== 0) return null;
  const year = wrappedYear(now);
  return (
    <div className="fn-wrapped-banner-wrap">
      <button className="fn-wrapped-banner" onClick={onOpen}>
        <span className="fn-wrapped-banner-y">{year}</span>
        <span className="fn-wrapped-banner-text">
          <strong>{t("Your {0} Wrapped is ready", { "0": year })}</strong>
          <span className="muted">{t("Your year in cards: best match, class, map, nemesis and more, each one shareable.")}</span>
        </span>
        <span className="fn-wrapped-banner-go" aria-hidden>
          ›
        </span>
      </button>
      {onClose && (
        <button className="fn-x fn-wrapped-banner-x" onClick={onClose} aria-label={t("Hide the banner")} title={t("Hide the banner")}>
          ×
        </button>
      )}
    </div>
  );
}
