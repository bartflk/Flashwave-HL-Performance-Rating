import { useMemo, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { FunGame } from "../../api/types";
import {
  achievements,
  GOAL_STATS,
  goalProgress,
  highlights,
  loadGoals,
  MOMENT_LABEL,
  ratingStreak,
  recordCommand,
  records,
  saveGoals,
  slotOf,
  winStreak,
  type Goal,
  type GoalStat,
  type Moment,
  type PersonalRecord,
} from "../../lib/fun";
import { capitalize, formatDate, splitMap } from "../../lib/format";
import { t, tx } from "../../lib/i18n";
import { unitLabel } from "../../lib/gameformat";
import { ratingTone, cardFileName, type CardSpec } from "../../lib/sharecard";
import { copy } from "../../lib/toast";
import { ApiError } from "../ApiError";
import { ClassIcon } from "../ClassIcon";
import { MedalGlyph } from "../players/MedalGlyph";
import { RatingValue } from "../RatingValue";
import { Loading } from "../Spinner";
import { Help } from "../StatTip";
import { ShareButton } from "./ShareButton";
import { roleClass } from "../../lib/gameformat";
import "../analysis/analysis.css";
import "./fun.css";

/** Your games, both formats; shared by every fun panel. */
export function useFunGames() {
  return useQuery({ queryKey: ["fun_games"], queryFn: () => api.getFunGames(), staleTime: 5 * 60_000 });
}

export const mapLabel = (map: string | null) => capitalize(splitMap(map).name ?? map ?? "");

function fmtRecord(r: PersonalRecord): string {
  return r.def.decimals === 2 ? r.value.toFixed(2) : Math.round(r.value).toLocaleString();
}

/**
 * The Records tab (Q90, Q97, Q98): your best game on every record, your
 * streaks, the goals you set and the achievements you have earned, in the
 * class or role picked above.
 */
export function RecordsTab({ sixes, slot, who, onOpenMatch }: { sixes: boolean; slot: string | null; who: string; onOpenMatch: (logId: number) => void }) {
  const q = useFunGames();
  if (q.isPending) return <Loading>{t("Loading your games…")}</Loading>;
  if (q.isError) return <ApiError error={q.error} />;
  const games = q.data.filter((g) => g.sixes === sixes);
  return (
    <div className="fn-stack">
      <RecordsPanel games={games} slot={slot} who={who} onOpenMatch={onOpenMatch} />
      <div className="fn-two">
        <StreaksPanel games={games} slot={slot} />
        <GoalsPanel games={games} slot={slot} sixes={sixes} />
      </div>
      <AchievementsPanel games={q.data} who={who} />
      <BestMomentsPanel games={games} onOpenMatch={onOpenMatch} />
    </div>
  );
}

function RecordsPanel({ games, slot, who, onOpenMatch }: { games: FunGame[]; slot: string | null; who: string; onOpenMatch: (logId: number) => void }) {
  const [scope, setScope] = useState<"slot" | "all">("slot");
  const s = scope === "slot" ? slot : null;
  const recs = useMemo(() => records(games, s), [games, s]);
  const label = s ? unitLabel(s) : t("every class");
  const card = (): CardSpec => ({
    kicker: t("Personal records · {0}", { "0": label }),
    title: who,
    subtitle: t("{0} matches", { "0": games.filter((g) => s === null || slotOf(g) === s).length.toLocaleString() }),
    stats: recs.slice(0, 8).map((r) => ({ label: t(r.def.label), value: fmtRecord(r), tone: r.def.key === "rating" ? ratingTone(r.value) : null })),
    who,
  });
  return (
    <section className="panel fn-panel">
      <header className="fn-head">
        <h2>
          {t("Personal records")}
          <Help>{t("Your best match on each number. A rating, DPM and K/D need ten minutes or more of the match; a tie keeps the first.")}</Help>
        </h2>
        <div className="fn-tools">
          <div className="km-seg" role="group" aria-label={t("Which games")}>
            <button className={scope === "slot" ? "on" : ""} onClick={() => setScope("slot")} disabled={!slot}>
              {slot ? unitLabel(slot) : t("This class")}
            </button>
            <button className={scope === "all" ? "on" : ""} onClick={() => setScope("all")}>
              {t("Every class")}
            </button>
          </div>
          <ShareButton card={card} name={cardFileName("records", who, s)} />
        </div>
      </header>
      {recs.length === 0 ? (
        <p className="hint">{t("No match to take records from yet.")}</p>
      ) : (
        <div className="fn-records">
          {recs.map((r) => (
            <button key={r.def.key} className="fn-record" onClick={() => onOpenMatch(r.game.logId)} title={t("Open the match")}>
              <span className="fn-record-label">{t(r.def.label)}</span>
              <span className="fn-record-value">{r.def.key === "rating" ? <RatingValue v={r.value} /> : fmtRecord(r)}</span>
              <span className="fn-record-where">
                {slotOf(r.game) && <ClassIcon cls={roleClass(slotOf(r.game) ?? "")} size={14} />}
                {mapLabel(r.game.map)} · {formatDate(r.game.playedAt, true)}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function StreaksPanel({ games, slot }: { games: FunGame[]; slot: string | null }) {
  const pool = slot ? games.filter((g) => slotOf(g) === slot) : games;
  const r = ratingStreak(pool);
  const w = winStreak(games);
  const row = (label: string, cur: number, best: number, ended: number | null, help: string) => (
    <div className="fn-streak">
      <div>
        <span className="fn-streak-label">{label}</span>
        <Help>{help}</Help>
      </div>
      <div className="fn-streak-nums">
        <span className={cur > 0 && cur >= best ? "fn-streak-now hot" : "fn-streak-now"}>
          <strong>{cur}</strong> {t("now")}
        </span>
        <span className="muted">
          {tx("best {0}", { "0": <strong key="b">{best}</strong> })}
          {ended ? ` · ${formatDate(ended, true)}` : ""}
        </span>
      </div>
    </div>
  );
  return (
    <section className="panel fn-panel">
      <header className="fn-head">
        <h2>{t("Streaks")}</h2>
      </header>
      {row(slot ? t("1.00 or better as {0}", { "0": unitLabel(slot) }) : t("1.00 or better"), r.current, r.best, r.bestEnded, t("Matches rated 1.00 or better in a row. A match under ten minutes neither counts nor breaks it."))}
      {row(t("Wins"), w.current, w.best, w.bestEnded, t("Matches won in a row, every class. A draw is skipped."))}
    </section>
  );
}

function GoalsPanel({ games, slot, sixes }: { games: FunGame[]; slot: string | null; sixes: boolean }) {
  const [goals, setGoals] = useState<Goal[]>(loadGoals);
  const [adding, setAdding] = useState(false);
  const [stat, setStat] = useState<GoalStat>("rating");
  const [target, setTarget] = useState("1.10");
  const mine = goals.filter((g) => g.sixes === sixes);
  const update = (next: Goal[]) => {
    setGoals(next);
    saveGoals(next);
  };
  const add = () => {
    const v = Number(target.replace(",", "."));
    if (!Number.isFinite(v) || v <= 0) return;
    update([...goals, { id: `${Date.now()}`, slot, sixes, stat, target: v, from: Math.floor(Date.now() / 1000) - 30 * 86400 }]);
    setAdding(false);
  };
  const statLabel = (s: GoalStat) => t(GOAL_STATS.find((x) => x[0] === s)?.[1] ?? s);
  return (
    <section className="panel fn-panel">
      <header className="fn-head">
        <h2>
          {t("Goals")}
          <Help>{t("A target for an average, counted over the matches from 30 days before you set it. Kept on this PC.")}</Help>
        </h2>
        {!adding && (
          <button className="km-chip" onClick={() => setAdding(true)}>
            + {t("New goal")}
          </button>
        )}
      </header>
      {adding && (
        <div className="fn-goal-form">
          <select value={stat} onChange={(e) => setStat(e.target.value as GoalStat)} aria-label={t("Number")}>
            {GOAL_STATS.map(([s, l]) => (
              <option key={s} value={s}>
                {t(l)}
              </option>
            ))}
          </select>
          <input className="fn-input" value={target} onChange={(e) => setTarget(e.target.value)} aria-label={t("Target")} inputMode="decimal" />
          <span className="hint">{slot ? t("as {0}", { "0": unitLabel(slot) }) : t("every class")}</span>
          <button className="primary" onClick={add}>
            {t("Add")}
          </button>
          <button className="km-chip" onClick={() => setAdding(false)}>
            {t("Cancel")}
          </button>
        </div>
      )}
      {mine.length === 0 && !adding && <p className="hint">{t("No goal yet: set one, say a 1.10 rating as your main class this season.")}</p>}
      <ul className="fn-goals">
        {mine.map((g) => {
          const p = goalProgress(g, games);
          const pct = p.average === null ? 0 : Math.min(100, (p.average / g.target) * 100);
          const dec = g.stat === "dpm" || g.stat === "kills" ? 0 : 2;
          return (
            <li key={g.id} className={p.reached ? "fn-goal reached" : "fn-goal"}>
              <div className="fn-goal-top">
                <span>
                  <strong>{statLabel(g.stat)}</strong> {g.slot ? unitLabel(g.slot) : t("every class")} · {t("target {0}", { "0": g.target.toFixed(dec) })}
                </span>
                <button className="fn-x" onClick={() => update(goals.filter((x) => x.id !== g.id))} aria-label={t("Remove the goal")} title={t("Remove the goal")}>
                  ×
                </button>
              </div>
              <div className="fn-goal-bar" role="img" aria-label={`${Math.round(pct)}%`}>
                <i style={{ width: `${pct}%` }} />
              </div>
              <div className="fn-goal-foot">
                <span>{p.average === null ? t("No match counted yet") : tx("{0} over {1} matches", { "0": <strong key="a">{p.average.toFixed(dec)}</strong>, "1": p.games })}</span>
                {p.line.length > 1 && <Spark line={p.line} target={g.target} />}
                {p.reached && <span className="fn-goal-done">{t("Reached")}</span>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The running average against the target, as a small line. */
function Spark({ line, target }: { line: number[]; target: number }) {
  const W = 120;
  const H = 28;
  const lo = Math.min(...line, target) * 0.97;
  const hi = Math.max(...line, target) * 1.03;
  const y = (v: number) => H - ((v - lo) / (hi - lo || 1)) * H;
  const pts = line.map((v, i) => `${(i / (line.length - 1)) * W},${y(v).toFixed(1)}`).join(" ");
  return (
    <svg className="fn-spark" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden>
      <line x1={0} x2={W} y1={y(target)} y2={y(target)} className="fn-spark-target" />
      <polyline points={pts} className="fn-spark-line" />
    </svg>
  );
}

function AchievementsPanel({ games, who }: { games: FunGame[]; who: string }) {
  const list = useMemo(() => achievements(games), [games]);
  const earned = list.filter((a) => a.earned);
  const card = (): CardSpec => ({
    kicker: t("Achievements"),
    title: who,
    big: { value: `${earned.length}/${list.length}`, label: t("earned"), tone: "accent" },
    rows: [...earned].sort((a, b) => (b.earnedAt ?? 0) - (a.earnedAt ?? 0)).slice(0, 6).map((a) => ({ left: `${t(a.def.name)} · ${t(a.def.how)}`, right: a.earnedAt ? formatDate(a.earnedAt, true) : "" })),
    who,
  });
  return (
    <section className="panel fn-panel">
      <header className="fn-head">
        <h2>
          {t("Achievements")} <span className="muted fn-count">{earned.length}/{list.length}</span>
          <Help>{t("Earned from your own matches, both formats. Bronze, silver and gold by how rare they are.")}</Help>
        </h2>
        <ShareButton card={card} name={cardFileName("achievements", who)} />
      </header>
      <div className="fn-achs">
        {list.map((a) => {
          const pct = Math.min(100, (a.value / a.def.target) * 100);
          return (
            <div key={a.def.id} className={a.earned ? `fn-ach on tier-${a.def.tier}` : "fn-ach"} title={t(a.def.how)}>
              <span className="fn-ach-medal">
                <MedalGlyph size={26} place={(4 - a.def.tier) as 1 | 2 | 3} />
              </span>
              <span className="fn-ach-text">
                <strong>{t(a.def.name)}</strong>
                <span className="muted">{t(a.def.how)}</span>
                {a.earned ? (
                  <span className="fn-ach-when">{a.earnedAt ? t("Earned {0}", { "0": formatDate(a.earnedAt, true) }) : t("Earned")}</span>
                ) : (
                  <span className="fn-ach-bar" aria-label={`${Math.round(pct)}%`}>
                    <i style={{ width: `${pct}%` }} />
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** How many of your latest matches the best moments look through. */
const MOMENT_MATCHES = 15;

function BestMomentsPanel({ games, onOpenMatch }: { games: FunGame[]; onOpenMatch: (logId: number) => void }) {
  const [on, setOn] = useState(false);
  const latest = useMemo(() => [...games].sort((a, b) => b.playedAt - a.playedAt).slice(0, MOMENT_MATCHES), [games]);
  const qs = useQueries({
    queries: latest.map((g) => ({ queryKey: ["analysis", g.logId], queryFn: () => api.getMatchAnalysis(g.logId), enabled: on, staleTime: 10 * 60_000 })),
  });
  const done = qs.filter((q) => !q.isPending).length;
  const moments: Array<Moment & { logId: number; map: string | null }> = [];
  qs.forEach((q, i) => {
    if (!q.data) return;
    const myId = q.data.players.find((p) => p.isMe)?.accountId ?? null;
    for (const m of highlights(q.data)) if (m.killer === myId) moments.push({ ...m, logId: latest[i].logId, map: latest[i].map });
  });
  moments.sort((a, b) => b.score - a.score);
  return (
    <section className="panel fn-panel">
      <header className="fn-head">
        <h2>
          {t("Your best moments")}
          <Help>{t("Multi-kills, Medics dropped, picks into a charge, kills while outnumbered and round-winning kills, from the server logs of your latest matches. With a demo, each copies the console line that records it.")}</Help>
        </h2>
        {!on && (
          <button className="km-chip" onClick={() => setOn(true)}>
            {t("Find them in my last {0} matches", { "0": latest.length })}
          </button>
        )}
      </header>
      {on && done < latest.length && <Loading>{t("Reading match {0} of {1}…", { "0": done + 1, "1": latest.length })}</Loading>}
      {on && done === latest.length && moments.length === 0 && <p className="hint">{t("No highlight found in these matches.")}</p>}
      {moments.length > 0 && <MomentList moments={moments.slice(0, 20)} onOpenMatch={onOpenMatch} />}
    </section>
  );
}

export function MomentList({ moments, onOpenMatch, names }: { moments: Array<Moment & { logId?: number; map?: string | null }>; onOpenMatch?: (logId: number) => void; names?: Map<number, string> }) {
  return (
    <ol className="fn-moments">
      {moments.map((m, i) => (
        <li key={`${m.logId ?? 0}-${m.kind}-${m.t}-${m.killer}`} className="fn-moment">
          <span className="fn-moment-n">{i + 1}</span>
          <span className="fn-moment-what">
            <strong>{momentTitle(m)}</strong>
            <span className="muted">
              {names && <>{names.get(m.killer) ?? "?"} · </>}
              {t("round {0}", { "0": m.roundNum })} · {clock(m.roundT)}
              {m.map ? ` · ${mapLabel(m.map)}` : ""}
            </span>
          </span>
          <span className="fn-moment-tools">
            {m.logId !== undefined && onOpenMatch && (
              <button className="km-chip" onClick={() => onOpenMatch(m.logId!)}>
                {t("Match")}
              </button>
            )}
            {m.jump ? (
              <button className="km-chip" onClick={() => void copy(recordCommand(m.jump!), t("the record command"))} title={t("Copies a console line: jump five seconds before it, play, and record with startmovie")}>
                {t("Copy record command")}
              </button>
            ) : (
              <span className="hint">{t("no demo")}</span>
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function momentTitle(m: Moment): string {
  if (m.kind === "multikill") return m.kills >= 5 ? t("{0} kills in a row", { "0": m.kills }) : m.kills === 4 ? t("Quad kill") : t("Triple kill");
  if (m.kind === "headshots") return t("{0} headshots in one round", { "0": m.kills });
  return t(MOMENT_LABEL[m.kind]);
}

function clock(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
}

