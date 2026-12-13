import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { CmdError, Overview, ScoutMapCompare, ScoutMapDetail, ScoutPlan, ScoutPlanStep, ScoutRecord, ScoutReport, ScoutRunStep } from "../../api/types";
import { formatDate } from "../../lib/format";
import { onScout, openReplayOf, scoutBuilt, scoutTarget } from "../../lib/goto";
import { t } from "../../lib/i18n";
import { classLabel } from "../analysis/common";
import { ClassIcon } from "../ClassIcon";
import { Loading } from "../Spinner";
import { Help } from "../StatTip";
import { mapLabel } from "./RecordsTab";
import "../analysis/analysis.css";
import "./fun.css";

/**
 * The full scouting report (Flashy, 13 Dec 2026): the opponent's scrims and
 * officials since their season started, their demos read, and what they
 * show: their maps beside yours, where their Sniper holds, the ways their
 * Spy walks, every class's rollout, and each match to open in the replay.
 */
export function ScoutPage({ onBack, onOpenMatch }: { onBack: () => void; onOpenMatch: (logId: number) => void }) {
  const [target, setTarget] = useState(scoutTarget());
  useEffect(() => onScout(() => setTarget(scoutTarget())), []);
  if (!target) return null;
  return <ScoutFor key={target.teamId} teamId={target.teamId} fixtureTime={target.fixtureTime} build={target.build} onBack={onBack} onOpenMatch={onOpenMatch} />;
}

function ScoutFor({ teamId, fixtureTime, build, onBack, onOpenMatch }: { teamId: number; fixtureTime: number | null; build: boolean; onBack: () => void; onOpenMatch: (logId: number) => void }) {
  const qc = useQueryClient();
  const [building, setBuilding] = useState(build);
  const report = useQuery({ queryKey: ["scout_report", teamId], queryFn: () => api.getScoutReport(teamId), enabled: !building, staleTime: Infinity });
  const team = useQuery({ queryKey: ["team", teamId], queryFn: () => api.getTeam(teamId), staleTime: 5 * 60_000 });
  const name = report.data?.teamName || team.data?.name || "";

  if (building) {
    return (
      <ScoutImport
        teamId={teamId}
        name={name}
        fixtureTime={fixtureTime}
        onClose={() => {
          void qc.invalidateQueries({ queryKey: ["scout_report", teamId] });
          void qc.invalidateQueries({ queryKey: ["scout_head", teamId] });
          setBuilding(false);
        }}
      />
    );
  }
  return (
    <div className="fn-compare-page">
      <div className="fn-wrapped-bar">
        <button className="ts-back" onClick={onBack}>
          <span aria-hidden>‹</span> {t("Back")}
        </button>
        <h1 className="fn-wrapped-title">{name ? t("Scouting {0}", { "0": name }) : t("Scouting report")}</h1>
        <button onClick={() => setBuilding(true)}>{report.data ? t("Update the report") : t("Build the report")}</button>
      </div>
      {report.isPending && <Loading>{t("Reading their demos…")}</Loading>}
      {report.data === null && (
        <section className="panel fn-panel">
          <p className="hint">{t("No report on this team yet.")}</p>
        </section>
      )}
      {report.data && <Report r={report.data} onOpenMatch={onOpenMatch} />}
    </div>
  );
}

// ---- The import screen ----------------------------------------------------

type Phase = { at: "logs"; done: number; of: number; found: number } | { at: "demos"; page: number } | { at: "import"; step: ScoutRunStep | null } | { at: "done" } | { at: "error"; error: string };

const mb = (b: number) => `${Math.round(b / 1_000_000)}`;

function ScoutImport({ teamId, name, fixtureTime, onClose }: { teamId: number; name: string; fixtureTime: number | null; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>({ at: "logs", done: 0, of: 0, found: 0 });
  const [plan, setPlan] = useState<ScoutPlan | null>(null);
  const [tries, setTries] = useState(0);
  const [summary, setSummary] = useState<{ demos: number; logsOnly: number; failed: number } | null>(null);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    let live = true;
    let off: (() => void) | null = null;
    void (async () => {
      off = await api.onScout({
        onPlan: (s: ScoutPlanStep) => {
          if (!live) return;
          setPhase(s.step === "logs" ? { at: "logs", done: s.done, of: s.of, found: s.found } : { at: "demos", page: s.page });
        },
        onProgress: (s) => {
          if (live && s.teamId === teamId) setPhase({ at: "import", step: s });
        },
        onDone: (s) => {
          if (!live || s.teamId !== teamId) return;
          setSummary(s);
          setPhase({ at: "done" });
        },
        onError: (e) => {
          if (live && e.teamId === teamId) setPhase({ at: "error", error: e.error.message });
        },
      });
      scoutBuilt();
      try {
        const p = await api.scoutPlan(teamId, fixtureTime);
        if (!live) return;
        setPlan(p);
        if (!p.logs.some((l) => l.state === "todo")) {
          setPhase({ at: "done" });
          return;
        }
        setPhase({ at: "import", step: null });
        setStarted(true);
        await api.scoutStart(teamId);
      } catch (e) {
        if (live) setPhase({ at: "error", error: (e as CmdError).message ?? String(e) });
      }
    })();
    return () => {
      live = false;
      off?.();
    };
  }, [teamId, fixtureTime, tries]);

  const officials = plan?.logs.filter((l) => l.kind === "official").length ?? 0;
  const scrims = (plan?.logs.length ?? 0) - officials;
  // The bar: finding is the first tenth, importing the rest.
  let frac = 0;
  let line = "";
  if (phase.at === "logs") {
    frac = phase.of > 0 ? (phase.done / phase.of) * 0.07 : 0;
    line = phase.of > 0 ? t("Searching logs.tf for each of their players: {0} of {1}, {2} matches so far", { "0": phase.done, "1": phase.of, "2": phase.found }) : t("Reading their roster…");
  } else if (phase.at === "demos") {
    frac = 0.08;
    line = t("Finding their demos on demos.tf");
  } else if (phase.at === "import") {
    const s = phase.step;
    const part = s && s.ofBytes ? s.bytes / s.ofBytes : 0;
    frac = 0.1 + (s && s.total > 0 ? ((s.done + (s.stage === "download" ? part * 0.85 : s.stage === "read" ? 0.92 : 0)) / s.total) * 0.9 : 0);
    if (s && s.map) {
      const kind = s.kind === "official" ? t("Official") : t("Scrim");
      const what =
        s.stage === "download" ? (s.ofBytes ? t("downloading {0} of {1} MB", { "0": mb(s.bytes), "1": mb(s.ofBytes) }) : t("downloading {0} MB", { "0": mb(s.bytes) })) : s.stage === "read" ? t("reading the demo") : t("reading the log");
      line = `${t("Match {0} of {1}", { "0": s.done + 1, "1": s.total })} · ${kind} · ${mapLabel(s.map)} · ${what}`;
    } else line = t("Starting…");
  } else if (phase.at === "done") frac = 1;

  return (
    <div className="fn-scout-import" role="dialog" aria-modal aria-label={t("Building the scouting report")}>
      <div className="fn-scout-import-box">
        <span className="fn-kicker">{t("Scouting report")}</span>
        <h1 className="fn-scout-import-title">{name || t("Their team")}</h1>
        {plan && (
          <p className="fn-scout-import-found">
            {t("Since {0}: {1} officials and {2} scrims, {3} demos to read", { "0": formatDate(plan.since, true), "1": officials, "2": scrims, "3": plan.toDownload })}
            <Help>{t("Their matches since ten days before their first match of their latest regular season (a cup does not count as one): every log on logs.tf with five or more of their roster in it, their ETF2L match logs counted as officials. Each match's STV comes from demos.tf; a demo is downloaded, checked against its log, read and deleted again, and what was read stays.")}</Help>
          </p>
        )}
        <div className="fn-scout-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(frac * 100)}>
          <i style={{ width: `${Math.max(2, frac * 100)}%` }} />
        </div>
        <div className="fn-scout-import-line">
          <span>{phase.at === "done" ? t("Done") : phase.at === "error" ? t("Stopped") : line}</span>
          <span className="fn-scout-pct">{Math.round(frac * 100)}%</span>
        </div>
        {phase.at === "done" && summary && (
          <p className="fn-scout-import-found">{t("{0} demos read, {1} matches from their logs alone, {2} failed", { "0": summary.demos, "1": summary.logsOnly, "2": summary.failed })}</p>
        )}
        {phase.at === "error" && <p className="fn-neg">{phase.error}</p>}
        <div className="fn-scout-import-actions">
          {phase.at === "error" && <button
              onClick={() => {
                setStarted(false);
                setTries((n) => n + 1);
              }}
            >
              {t("Try again")}
            </button>}
          {phase.at === "done" ? (
            <button className="primary" onClick={onClose}>
              {t("Open the report")}
            </button>
          ) : phase.at === "import" && started ? (
            <button onClick={() => void api.scoutCancel()}>{t("Stop after this match")}</button>
          ) : (
            phase.at === "error" && <button onClick={onClose}>{t("Close")}</button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---- The report -----------------------------------------------------------

const pct = (r: ScoutRecord) => (r.won + r.lost > 0 ? r.won / (r.won + r.lost) : null);

function Rec({ r }: { r: ScoutRecord }) {
  if (r.played === 0) return <span className="muted">–</span>;
  const p = pct(r);
  return (
    <span>
      <strong>
        {r.won}–{r.lost}
      </strong>
      {p !== null && <span className="muted"> · {Math.round(p * 100)}%</span>}
      <span className="muted fn-count">
        {" "}
        · {t("{0} off., {1} scr.", { "0": r.officials, "1": r.scrims })}
      </span>
    </span>
  );
}

function edge(m: ScoutMapCompare): "theirs" | "ours" | null {
  const a = pct(m.theirs);
  const b = pct(m.ours);
  if (a === null || m.theirs.won + m.theirs.lost < 3) return null;
  if (b === null) return a >= 0.6 ? "theirs" : null;
  if (a - b >= 0.2) return "theirs";
  if (b - a >= 0.2) return "ours";
  return null;
}

function Report({ r, onOpenMatch }: { r: ScoutReport; onOpenMatch: (logId: number) => void }) {
  const officials = r.matches.filter((m) => m.kind === "official").length;
  const demos = r.matches.filter((m) => m.hasDemo).length;
  const [mapPick, setMapPick] = useState<string | null>(null);
  const detail = r.detail.find((d) => d.map === mapPick) ?? r.detail[0] ?? null;
  return (
    <>
      <div className="fn-tiles fn-scout-tiles">
        <div className="fn-tile">
          <span className="fn-tile-label">{t("Official maps")}</span>
          <span className="fn-tile-value">{officials}</span>
        </div>
        <div className="fn-tile">
          <span className="fn-tile-label">{t("Scrim maps")}</span>
          <span className="fn-tile-value">{r.matches.length - officials}</span>
        </div>
        <div className="fn-tile">
          <span className="fn-tile-label">{t("Demos read")}</span>
          <span className="fn-tile-value">{demos}</span>
        </div>
        <div className="fn-tile">
          <span className="fn-tile-label">{t("Since")}</span>
          <span className="fn-tile-value">{formatDate(r.since, true)}</span>
        </div>
      </div>

      <section className="panel fn-panel">
        <header className="fn-head">
          <h2>{t("Their lineup")}</h2>
        </header>
        <ul className="fn-scout-roster">
          {r.roster.map((p) => (
            <li key={p.accountId}>
              <ClassIcon cls={p.class} size={18} />
              <span className="fn-scout-roster-name">{p.name || p.accountId}</span>
              <span className="muted fn-count">{t("{0} games", { "0": p.games })}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel fn-panel">
        <header className="fn-head">
          <h2>
            {t("Their maps and yours")}
            <Help>{t("Each side's record on the map since the same day: theirs from every match found, yours from your own officials and scrims (pugs left out). A map is marked theirs or yours when one side wins it a fifth more often, over three games or more.")}</Help>
          </h2>
        </header>
        <div className="fn-table-wrap">
          <table className="fn-table">
            <thead>
              <tr>
                <th>{t("Map")}</th>
                <th>{r.teamName || t("Them")}</th>
                <th>{t("You")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {r.maps.map((m) => {
                const e = edge(m);
                return (
                  <tr key={m.map}>
                    <td>{mapLabel(m.map)}</td>
                    <td>
                      <Rec r={m.theirs} />
                    </td>
                    <td>
                      <Rec r={m.ours} />
                    </td>
                    <td>{e && <span className={e === "theirs" ? "fn-tag fn-scout-tag-theirs" : "fn-tag fn-scout-tag-ours"}>{e === "theirs" ? t("Their map") : t("Your map")}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {detail && (
        <section className="panel fn-panel">
          <header className="fn-head">
            <h2>
              {t("On the map")}
              <Help>{t("Read from their STV demos, four positions a second. A hold is a spot their Sniper stood still on for eight seconds or more in all; a route is one Spy life; a rollout is each player's first twenty seconds of a round. Places are named from the map's callouts where it has them.")}</Help>
            </h2>
            <div className="km-seg" role="group" aria-label={t("Map")}>
              {r.detail.map((d) => (
                <button key={d.map} className={d.map === detail.map ? "active" : ""} onClick={() => setMapPick(d.map)}>
                  {mapLabel(d.map)} <span className="muted fn-count">{d.demos}</span>
                </button>
              ))}
            </div>
          </header>
          <MapDetail key={detail.map} d={detail} />
        </section>
      )}

      <section className="panel fn-panel">
        <header className="fn-head">
          <h2>{t("Their matches")}</h2>
        </header>
        <div className="fn-table-wrap">
          <table className="fn-table">
            <thead>
              <tr>
                <th>{t("Date")}</th>
                <th>{t("Kind")}</th>
                <th>{t("Map")}</th>
                <th className="num">{t("Score")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {r.matches.map((m) => (
                <tr key={m.logId}>
                  <td>{formatDate(m.playedAt, true)}</td>
                  <td>{m.kind === "official" ? t("Official") : t("Scrim")}</td>
                  <td>
                    <button className="fn-link" onClick={() => onOpenMatch(m.logId)}>
                      {mapLabel(m.map)}
                    </button>
                  </td>
                  <td className="num">
                    {m.score ? (
                      <span className={m.score[0] > m.score[1] ? "fn-pos" : m.score[0] < m.score[1] ? "fn-neg" : ""}>
                        {m.score[0]}–{m.score[1]}
                      </span>
                    ) : (
                      "–"
                    )}
                  </td>
                  <td className="num">
                    {m.hasDemo ? (
                      <button className="fn-scout-replay" onClick={() => openReplayOf(m.logId, onOpenMatch)}>
                        {t("Replay")}
                      </button>
                    ) : (
                      <span className="muted fn-count" title={m.note ?? undefined}>
                        {m.state === "failed" ? t("Failed") : m.state === "todo" ? t("Not read yet") : t("Log only")}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// ---- One map: Sniper, Spy, rollouts --------------------------------------

const CLASS_COLOUR: Record<string, string> = {
  scout: "#e8c547",
  soldier: "#e0763e",
  pyro: "#e2534b",
  demoman: "#b06ad8",
  heavyweapons: "#c9a27a",
  engineer: "#e6a33a",
  medic: "#7fd18a",
  sniper: "#5ab0e8",
  spy: "#9aa7b8",
};
const clsName = (c: string) => classLabel(c === "heavyweapons" ? "heavy" : c);
const ROLL_ORDER = ["scout", "soldier", "pyro", "demoman", "heavyweapons", "engineer", "medic", "sniper", "spy"];

type Side = 0 | 2 | 3;

function MapDetail({ d }: { d: ScoutMapDetail }) {
  const ov = useQuery({ queryKey: ["overview", d.map], queryFn: () => api.getMapOverview(d.map), staleTime: Infinity });
  const overview = ov.data ?? null;
  const [side, setSide] = useState<Side>(0);
  const on = (team: number) => side === 0 || team === side;
  const rollouts = d.rollouts.filter((r) => on(r.team));
  const rollClasses = ROLL_ORDER.filter((c) => d.rollouts.some((r) => r.class === c));
  const [shown, setShown] = useState<Set<string>>(() => new Set(rollClasses));
  const holds = d.sniper.holds.filter((h) => h.side === side);
  const kills = d.sniper.kills.filter((k) => on(k[4]));
  const routes = d.spy.routes.filter((r) => on(r.team));
  const stabs = d.spy.stabs.filter((s) => on(s[2]));
  const isKoth = d.map.startsWith("koth") || d.map.startsWith("koth_");
  const ground = { overview, footprint: d.footprint, cell: d.cell };
  return (
    <>
      {d.sided && (
        <div className="fn-scout-side">
          <div className="km-seg" role="group" aria-label={t("Side")}>
            <button className={side === 0 ? "active" : ""} onClick={() => setSide(0)}>
              {t("Both sides")}
            </button>
            <button className={side === 3 ? "active" : ""} onClick={() => setSide(3)}>
              {t("Attacking")}
            </button>
            <button className={side === 2 ? "active" : ""} onClick={() => setSide(2)}>
              {t("Defending")}
            </button>
          </div>
        </div>
      )}
      <div className="fn-scout-map">
        <div className="fn-scout-cell">
          <h3 className="fn-sub">
            {t("Sniper")} {d.sniper.names.length > 0 && <span className="fn-count">· {d.sniper.names.join(", ")}</span>}
          </h3>
          <ScoutCanvas
            {...ground}
            draw={(ctx, px) => {
              ctx.lineWidth = 1;
              ctx.strokeStyle = "rgba(90, 176, 232, 0.3)";
              for (const k of kills) {
                const [ax, ay] = px(k[0], k[1]);
                const [bx, by] = px(k[2], k[3]);
                ctx.beginPath();
                ctx.moveTo(ax, ay);
                ctx.lineTo(bx, by);
                ctx.stroke();
              }
              ctx.fillStyle = "rgba(232, 106, 98, 0.9)";
              for (const k of kills) {
                const [bx, by] = px(k[2], k[3]);
                ctx.beginPath();
                ctx.arc(bx, by, 2.5, 0, Math.PI * 2);
                ctx.fill();
              }
              const most = Math.max(1, ...holds.map((h) => h.seconds));
              holds.forEach((h, i) => {
                const [x, y] = px(h.x, h.y);
                const r = 8 + 14 * Math.sqrt(h.seconds / most);
                ctx.fillStyle = "rgba(90, 176, 232, 0.35)";
                ctx.strokeStyle = "#5ab0e8";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(x, y, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = "#fff";
                ctx.font = "700 12px sans-serif";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText(String(i + 1), x, y);
              });
            }}
          />
          {holds.length === 0 ? (
            <p className="hint">{t("No Sniper holds in these demos.")}</p>
          ) : (
            <ol className="fn-scout-list">
              {holds.map((h, i) => (
                <li key={i}>
                  <span className="fn-scout-n">{i + 1}</span>
                  <span className={h.callout ? "fn-scout-what" : "fn-scout-what muted"}>{h.callout ?? t("Spot {0}", { "0": i + 1 })}</span>
                  <span className="muted fn-count">{t("{0}% of his time", { "0": Math.round(h.share * 100) })}</span>
                  <span className="muted fn-count">{t("{0} kills", { "0": h.kills })}</span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="fn-scout-cell">
          <h3 className="fn-sub">
            {t("Spy")} {d.spy.names.length > 0 && <span className="fn-count">· {d.spy.names.join(", ")}</span>}
          </h3>
          <ScoutCanvas
            {...ground}
            draw={(ctx, px) => {
              ctx.lineWidth = 2;
              ctx.lineJoin = "round";
              ctx.strokeStyle = "rgba(196, 206, 222, 0.3)";
              for (const route of routes) {
                ctx.beginPath();
                route.points.forEach((p, i) => {
                  const [x, y] = px(p[0], p[1]);
                  if (i === 0) ctx.moveTo(x, y);
                  else ctx.lineTo(x, y);
                });
                ctx.stroke();
              }
              ctx.fillStyle = "#e8c547";
              for (const s of stabs) {
                const [x, y] = px(s[0], s[1]);
                ctx.beginPath();
                ctx.arc(x, y, 3.5, 0, Math.PI * 2);
                ctx.fill();
              }
            }}
          />
          <p className="fn-scout-legend">
            <span>
              <i className="fn-scout-key" style={{ background: "rgba(196, 206, 222, 0.8)" }} /> {t("{0} lives", { "0": routes.length })}
            </span>
            <span>
              <i className="fn-scout-key" style={{ background: "#e8c547" }} /> {t("{0} kills", { "0": stabs.length })}
            </span>
          </p>
          {d.spy.passed.length > 0 && (
            <ol className="fn-scout-list">
              {d.spy.passed.map((p) => (
                <li key={p.callout}>
                  <span className="fn-scout-what">{p.callout}</span>
                  <span className="muted fn-count">{t("in {0}% of his lives", { "0": Math.round(p.share * 100) })}</span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="fn-scout-cell fn-scout-wide">
          <h3 className="fn-sub">
            {isKoth ? t("Rollouts") : t("Round starts")} <span className="fn-count">· {t("{0} rounds", { "0": d.rounds })}</span>
          </h3>
          <div className="fn-scout-classes">
            {rollClasses.map((c) => (
              <button
                key={c}
                className={shown.has(c) ? "class-tab active" : "class-tab"}
                onClick={() =>
                  setShown((s) => {
                    const n = new Set(s);
                    if (n.has(c)) n.delete(c);
                    else n.add(c);
                    return n;
                  })
                }
              >
                <i className="fn-scout-key" style={{ background: CLASS_COLOUR[c] }} />
                <ClassIcon cls={c} size={16} /> {clsName(c)}
              </button>
            ))}
          </div>
          <div className="fn-scout-roll">
            <ScoutCanvas
              {...ground}
              draw={(ctx, px) => {
                ctx.lineWidth = 2;
                ctx.lineJoin = "round";
                for (const r of rollouts) {
                  if (!shown.has(r.class)) continue;
                  ctx.strokeStyle = CLASS_COLOUR[r.class] ?? "#ccc";
                  ctx.globalAlpha = 0.5;
                  ctx.beginPath();
                  r.points.forEach((p, i) => {
                    const [x, y] = px(p[0], p[1]);
                    if (i === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                  });
                  ctx.stroke();
                  const last = r.points[r.points.length - 1];
                  const [x, y] = px(last[0], last[1]);
                  ctx.globalAlpha = 0.95;
                  ctx.fillStyle = CLASS_COLOUR[r.class] ?? "#ccc";
                  ctx.beginPath();
                  ctx.arc(x, y, 3, 0, Math.PI * 2);
                  ctx.fill();
                }
                ctx.globalAlpha = 1;
              }}
            />
            <table className="fn-table fn-scout-reach">
              <thead>
                <tr>
                  <th>{t("Class")}</th>
                  <th>
                    <span className="fn-th-help">
                      {t("At twenty seconds")}
                      <Help>{t("Where each class was twenty seconds into a round, by the map's callouts, and how often.")}</Help>
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.rolloutSummary.map((c) => (
                  <tr key={c.class}>
                    <td>
                      <span className="fn-scout-cls">
                        <ClassIcon cls={c.class} size={16} /> {clsName(c.class)}
                      </span>
                    </td>
                    <td>
                      {c.reached.length === 0 ? (
                        <span className="muted">{t("No callouts on this map")}</span>
                      ) : (
                        c.reached
                          .slice(0, 3)
                          .map((p) => `${p.callout} ${Math.round(p.share * 100)}%`)
                          .join(" · ")
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}

/** A map in game units: its overview where there is one, else the outline
 *  of everywhere anyone stood; framed on the outline so the three drawings
 *  of a map line up. */
function ScoutCanvas({
  overview,
  footprint,
  cell,
  draw,
}: {
  overview: Overview | null;
  footprint: Array<[number, number]>;
  cell: number;
  draw: (ctx: CanvasRenderingContext2D, px: (x: number, y: number) => [number, number]) => void;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!overview) return;
    const i = new Image();
    i.onload = () => setImg(i);
    i.src = overview.image;
  }, [overview]);
  const box = useMemo(() => {
    if (footprint.length === 0) {
      if (overview) return { minX: overview.minX, maxY: overview.maxY, w: overview.size, h: overview.size * (overview.aspect || 1) };
      return { minX: 0, maxY: 1, w: 1, h: 1 };
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [cx, cy] of footprint) {
      minX = Math.min(minX, cx * cell);
      maxX = Math.max(maxX, (cx + 1) * cell);
      minY = Math.min(minY, cy * cell);
      maxY = Math.max(maxY, (cy + 1) * cell);
    }
    const pad = 300;
    const side = Math.max(maxX - minX, maxY - minY) + pad * 2;
    return { minX: (minX + maxX) / 2 - side / 2, maxY: (minY + maxY) / 2 + side / 2, w: side, h: side };
  }, [footprint, cell, overview]);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const size = c.clientWidth || 420;
    const dpr = window.devicePixelRatio || 1;
    c.width = size * dpr;
    c.height = size * dpr;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const px = (x: number, y: number): [number, number] => [((x - box.minX) / box.w) * size, ((box.maxY - y) / box.h) * size];
    if (overview && img) {
      const [x0, y0] = px(overview.minX, overview.maxY);
      const [x1, y1] = px(overview.minX + overview.size, overview.maxY - overview.size * (overview.aspect || 1));
      ctx.globalAlpha = 0.8;
      ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0);
      ctx.globalAlpha = 1;
    } else {
      // No overview: the ground anyone walked, as a light silhouette.
      const s = (cell / box.w) * size + 0.6;
      ctx.fillStyle = "rgba(220, 210, 190, 0.13)";
      for (const [cx, cy] of footprint) {
        const [x, y] = px(cx * cell, (cy + 1) * cell);
        ctx.fillRect(x, y, s, s);
      }
    }
    draw(ctx, px);
  }, [box, img, overview, draw, footprint, cell]);

  return <canvas ref={ref} className="fn-scout-canvas" />;
}
