import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { wrapped, wrappedYear, yearSpan, type Wrapped } from "../../lib/fun";
import { formatDate } from "../../lib/format";
import { t, tx } from "../../lib/i18n";
import { unitLabel, roleClass } from "../../lib/gameformat";
import { cardFileName, ratingTone, type CardSpec } from "../../lib/sharecard";
import { ApiError } from "../ApiError";
import { ClassIcon } from "../ClassIcon";
import { RatingValue } from "../RatingValue";
import { Loading } from "../Spinner";
import { mapLabel, useFunGames } from "./RecordsTab";
import { ShareButton } from "./ShareButton";
import "../analysis/analysis.css";
import "./fun.css";

const MONTHS = Array.from({ length: 12 }, (_, m) => new Date(2026, m, 1).toLocaleDateString(undefined, { month: "short" }));

interface Slide {
  id: string;
  body: ReactNode;
  card: () => CardSpec;
}

/**
 * Wrapped (Q88, Flashy: "first: it is December"): your year in cards, one
 * at a time, each saved or copied as an image. Built from your own matches;
 * nothing leaves the app until you share a card.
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
            <article className="fn-slide" key={`${year}-${slide.id}`}>
              {slide.body}
            </article>
            <button className="fn-nav" onClick={() => setI((x) => Math.min(n - 1, x + 1))} disabled={i >= n - 1} aria-label={t("Next card")}>
              ›
            </button>
          </div>
          <div className="fn-wrapped-foot">
            <span className="hint">{t("Card {0} of {1} · arrow keys to move", { "0": i + 1, "1": n })}</span>
            <ShareButton card={slide.card} name={cardFileName("wrapped", year, slide.id, name)} label={t("Share this card")} />
          </div>
        </>
      )}
    </div>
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

function buildSlides(w: Wrapped, name: string, onOpenMatch: (logId: number) => void): Slide[] {
  const y = w.year;
  const kicker = (s: string) => `${t("{0} Wrapped", { "0": y })} · ${s}`;
  const out: Slide[] = [];
  const winPct = w.won + w.lost > 0 ? Math.round((w.won / (w.won + w.lost)) * 100) : null;

  out.push({
    id: "year",
    body: (
      <>
        <span className="fn-kicker">{t("Your year")}</span>
        <h2 className="fn-slide-title">{tx("{0}, this was your {1}", { "0": name, "1": <span className="fn-accent" key="y">{y}</span> })}</h2>
        <div className="fn-bigs">
          <Big value={w.games.toLocaleString()} label={t("matches")} />
          <Big value={Math.round(w.hours).toLocaleString()} label={t("hours on the server")} />
          <Big value={w.officials.toLocaleString()} label={t("officials")} />
          {winPct !== null && <Big value={`${winPct}%`} label={t("won")} />}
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

  if (w.topClass) {
    const c = w.topClass;
    out.push({
      id: "class",
      body: (
        <>
          <span className="fn-kicker">{t("Your class")}</span>
          <div className="fn-slide-hero">
            <ClassIcon cls={roleClass(c.slot)} size={96} />
            <h2 className="fn-slide-title">{unitLabel(c.slot)}</h2>
          </div>
          <div className="fn-bigs">
            <Big value={`${Math.round(c.share * 100)}%`} label={t("of your time")} />
            <Big value={Math.round(c.hours).toLocaleString()} label={t("hours")} />
          </div>
        </>
      ),
      card: () => ({ kicker: kicker(t("Your class")), title: unitLabel(c.slot), big: { value: `${Math.round(c.share * 100)}%`, label: t("of the year"), tone: "accent" }, stats: [{ label: t("Hours"), value: Math.round(c.hours).toLocaleString() }], who: name }),
    });
  }

  if (w.topMap) {
    const m = w.topMap;
    out.push({
      id: "map",
      body: (
        <>
          <span className="fn-kicker">{t("Your map")}</span>
          <h2 className="fn-slide-title fn-huge">{mapLabel(m.map)}</h2>
          <div className="fn-bigs">
            <Big value={m.games} label={t("matches there")} />
            <Big value={m.won} label={t("won")} />
          </div>
        </>
      ),
      card: () => ({ kicker: kicker(t("Your map")), title: mapLabel(m.map), big: { value: String(m.games), label: t("matches"), tone: "accent" }, stats: [{ label: t("Won"), value: String(m.won) }], who: name }),
    });
  }

  if (w.best) {
    const b = w.best;
    out.push({
      id: "best",
      body: (
        <>
          <span className="fn-kicker">{t("Your best match")}</span>
          <div className="fn-bigs">
            <Big value={<RatingValue v={b.rating ?? 0} />} label={t("rating")} />
          </div>
          <h2 className="fn-slide-title">
            {mapLabel(b.map)} · {formatDate(b.playedAt, true)}
          </h2>
          <p className="fn-slide-note">
            {b.class && <>{unitLabel(b.sixes ? (b.role ?? b.class) : b.class)} · </>}
            {t("{0} kills, {1} deaths, {2} assists", { "0": b.kills, "1": b.deaths, "2": b.assists })}
          </p>
          <button className="km-chip" onClick={() => onOpenMatch(b.logId)}>
            {t("Open the match")}
          </button>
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
          { label: t("Damage"), value: b.dmg.toLocaleString() },
        ],
        who: name,
      }),
    });
  }

  if (w.months.some((v) => v !== null)) {
    const max = Math.max(...w.months.map((v) => v ?? 0));
    const min = Math.min(...w.months.filter((v): v is number => v !== null));
    const base = Math.max(0, min - 0.15);
    out.push({
      id: "months",
      body: (
        <>
          <span className="fn-kicker">{t("Month by month")}</span>
          <h2 className="fn-slide-title">
            {w.bestMonth !== null ? tx("Your best month was {0}", { "0": <span className="fn-accent" key="m">{new Date(y, w.bestMonth, 1).toLocaleDateString(undefined, { month: "long" })}</span> }) : t("Your rating, month by month")}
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
          <p className="fn-slide-note">{t("Average rating of each month with three or more rated matches.")}</p>
        </>
      ),
      card: () => ({
        kicker: kicker(t("Month by month")),
        title: w.bestMonth !== null ? t("Best month: {0}", { "0": new Date(y, w.bestMonth, 1).toLocaleDateString(undefined, { month: "long" }) }) : t("Rating by month"),
        bars: { title: t("Average rating"), items: w.months.map((v, m) => ({ label: MONTHS[m], value: v })), base, highlight: w.bestMonth, decimals: 2 },
        who: name,
      }),
    });
  }

  if (w.nemesis || w.victim) {
    out.push({
      id: "rivals",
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

  if (w.duo) {
    const d = w.duo;
    const pct = Math.round((d.won / Math.max(1, d.games)) * 100);
    out.push({
      id: "duo",
      body: (
        <>
          <span className="fn-kicker">{t("Your partner in crime")}</span>
          <h2 className="fn-slide-title fn-huge">{d.name}</h2>
          <div className="fn-bigs">
            <Big value={d.games} label={t("matches together")} />
            <Big value={`${pct}%`} label={t("won together")} />
          </div>
        </>
      ),
      card: () => ({ kicker: kicker(t("Your partner in crime")), title: d.name, big: { value: String(d.games), label: t("matches together"), tone: "accent" }, stats: [{ label: t("Won together"), value: `${pct}%` }], who: name }),
    });
  }

  out.push({
    id: "numbers",
    body: (
      <>
        <span className="fn-kicker">{t("By the numbers")}</span>
        <div className="fn-bigs fn-bigs-4">
          <Big value={w.kills.toLocaleString()} label={t("kills")} />
          <Big value={w.damage.toLocaleString()} label={t("damage")} />
          {w.headshots > 0 && <Big value={w.headshots.toLocaleString()} label={t("headshots")} />}
          {w.airshots > 0 && <Big value={w.airshots.toLocaleString()} label={t("airshots")} />}
          {w.longestStreak && <Big value={w.longestStreak.longestStreak} label={t("longest killstreak")} />}
          <Big value={w.hotStreak} label={t("1.00+ matches in a row")} />
        </div>
      </>
    ),
    card: () => ({
      kicker: kicker(t("By the numbers")),
      title: name,
      stats: [
        { label: t("Kills"), value: w.kills.toLocaleString() },
        { label: t("Damage"), value: w.damage.toLocaleString() },
        ...(w.headshots > 0 ? [{ label: t("Headshots"), value: w.headshots.toLocaleString() }] : []),
        ...(w.airshots > 0 ? [{ label: t("Airshots"), value: w.airshots.toLocaleString() }] : []),
        ...(w.longestStreak ? [{ label: t("Longest killstreak"), value: String(w.longestStreak.longestStreak) }] : []),
        { label: t("1.00+ in a row"), value: String(w.hotStreak) },
      ],
      who: name,
    }),
  });

  // The whole year on one card, last.
  out.push({
    id: "summary",
    body: (
      <>
        <span className="fn-kicker">{t("That was {0}", { "0": y })}</span>
        <h2 className="fn-slide-title">{t("{0}'s year on one card", { "0": name })}</h2>
        <ul className="fn-summary">
          <li><span>{t("Matches")}</span><strong>{w.games.toLocaleString()}</strong></li>
          <li><span>{t("Hours")}</span><strong>{Math.round(w.hours).toLocaleString()}</strong></li>
          {w.topClass && <li><span>{t("Class")}</span><strong>{unitLabel(w.topClass.slot)}</strong></li>}
          {w.topMap && <li><span>{t("Map")}</span><strong>{mapLabel(w.topMap.map)}</strong></li>}
          {w.best && <li><span>{t("Best match")}</span><strong><RatingValue v={w.best.rating ?? 0} /> · {mapLabel(w.best.map)}</strong></li>}
          {w.nemesis && <li><span>{t("Nemesis")}</span><strong>{w.nemesis.name}</strong></li>}
          {w.duo && <li><span>{t("Duo")}</span><strong>{w.duo.name}</strong></li>}
        </ul>
        <p className="fn-slide-note">{t("Share it with the button below.")}</p>
      </>
    ),
    card: () => ({
      kicker: kicker(t("The year on one card")),
      title: t("{0}'s {1}", { "0": name, "1": y }),
      stats: [
        { label: t("Matches"), value: w.games.toLocaleString() },
        { label: t("Hours"), value: Math.round(w.hours).toLocaleString() },
        ...(w.topClass ? [{ label: t("Class"), value: unitLabel(w.topClass.slot) }] : []),
        ...(w.topMap ? [{ label: t("Map"), value: mapLabel(w.topMap.map) }] : []),
        ...(w.best ? [{ label: t("Best rating"), value: (w.best.rating ?? 0).toFixed(2), tone: ratingTone(w.best.rating) }] : []),
        ...(winPct !== null ? [{ label: t("Won"), value: `${winPct}%` }] : []),
        ...(w.nemesis ? [{ label: t("Nemesis"), value: w.nemesis.name }] : []),
        ...(w.duo ? [{ label: t("Duo"), value: w.duo.name }] : []),
      ],
      who: name,
    }),
  });
  return out;
}

/** The banner on the profile that opens Wrapped, in December and January. */
export function WrappedBanner({ onOpen }: { onOpen: () => void }) {
  const now = new Date();
  if (now.getMonth() !== 11 && now.getMonth() !== 0) return null;
  const year = wrappedYear(now);
  return (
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
  );
}
