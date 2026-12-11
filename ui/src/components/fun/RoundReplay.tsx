import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { MatchDetail, Overview, ReplayDemo, ReplayRound } from "../../api/types";
import { t } from "../../lib/i18n";
import { ApiError } from "../ApiError";
import { Loading } from "../Spinner";
import { Help } from "../StatTip";
import "../analysis/analysis.css";
import "./fun.css";

const CLASS_LETTER = ["", "Sc", "Sn", "So", "De", "Me", "He", "Py", "Sp", "En"];
const SPEEDS = [1, 2, 4, 8];
/** Numbers per player per frame (see `fun.rs`). */
const PER = 6;

interface Dot {
  x: number;
  y: number;
  yaw: number;
  alive: boolean;
  team: number;
  cls: number;
  ubered: boolean;
  health: number;
  charge: number;
}

function dotAt(r: ReplayRound, slot: number, f: number): Dot {
  const i = Math.max(0, Math.min(r.frames.length - 1, Math.floor(f)));
  const j = Math.min(r.frames.length - 1, i + 1);
  const a = r.frames[i];
  const b = r.frames[j];
  const k = f - i;
  const o = slot * PER;
  const state = a[o + 3];
  const alive = (state & 1) === 1;
  const nextAlive = (b[o + 3] & 1) === 1;
  // Moving between two live frames: drawn in between, so 4 frames a second
  // still reads as motion. A respawn jumps.
  const lerp = alive && nextAlive && Math.hypot(b[o] - a[o], b[o + 1] - a[o + 1]) < 600;
  const x = lerp ? a[o] + (b[o] - a[o]) * k : a[o];
  const y = lerp ? a[o + 1] + (b[o + 1] - a[o + 1]) * k : a[o + 1];
  return { x, y, yaw: a[o + 2], alive, team: ((state >> 1) & 3) + 1, cls: (state >> 3) & 15, ubered: ((state >> 7) & 1) === 1, health: a[o + 4], charge: a[o + 5] };
}

/**
 * Q96: any round of the STV played back from above, on the map's overview:
 * every player's position four times a second, kills as they land, play,
 * pause, scrub and follow one player. The demo without TF2 open.
 */
export function RoundReplay({ d }: { d: MatchDetail }) {
  const demos = useQuery({ queryKey: ["replay_demos", d.logId], queryFn: () => api.getReplayDemos(d.logId), staleTime: 10 * 60_000 });
  const [demoId, setDemoId] = useState<number | null>(null);
  const demo = demos.data?.find((x) => x.demoId === demoId) ?? demos.data?.[0] ?? null;
  if (demos.isError) return (
    <section className="panel"><h2>{t("Round replay")}</h2><ApiError error={demos.error} /></section>
  );
  if (!demos.data || !demo) return null;
  return (
    <section className="panel fn-panel">
      <header className="fn-head">
        <h2>
          {t("Round replay")}
          <Help>{t("Every player's position from the STV demo, four times a second, on the map from above. Kills show as crosses where the victim fell. Space plays and pauses.")}</Help>
        </h2>
        {demos.data.length > 1 && (
          <select value={demo.demoId} onChange={(e) => setDemoId(Number(e.target.value))} aria-label={t("Demo")}>
            {demos.data.map((x, i) => (
              <option key={x.demoId} value={x.demoId}>
                {t("Demo {0}", { "0": i + 1 })} · {x.map ?? ""}
              </option>
            ))}
          </select>
        )}
      </header>
      <Player key={demo.demoId} demo={demo} fallbackMap={d.map} />
    </section>
  );
}

function Player({ demo, fallbackMap }: { demo: ReplayDemo; fallbackMap: string | null }) {
  const [round, setRound] = useState(demo.rounds[0]?.n ?? 1);
  const map = demo.map ?? fallbackMap ?? "";
  const ov = useQuery({ queryKey: ["overview", map], queryFn: () => api.getMapOverview(map), enabled: map !== "", staleTime: Infinity });
  const q = useQuery({ queryKey: ["replay_round", demo.demoId, round], queryFn: () => api.getReplayRound(demo.demoId, round), staleTime: 10 * 60_000 });
  if (demo.rounds.length === 0) return <p className="hint">{t("No round found in this demo.")}</p>;
  return (
    <div className="fn-replay">
      <div className="fn-replay-rounds" role="tablist" aria-label={t("Round")}>
        {demo.rounds.map((r) => (
          <button key={r.n} role="tab" aria-selected={r.n === round} className={r.n === round ? `fn-round on w${r.winner}` : `fn-round w${r.winner}`} onClick={() => setRound(r.n)} title={r.winner === 2 ? t("RED won") : r.winner === 3 ? t("BLU won") : undefined}>
            {r.n}
          </button>
        ))}
      </div>
      {q.isPending && <Loading>{t("Reading the round from the demo…")}</Loading>}
      {q.isError && <ApiError error={q.error} />}
      {q.data && <Stage key={`${demo.demoId}-${round}`} r={q.data} demo={demo} overview={ov.data ?? null} />}
      {q.data === null && <p className="hint">{t("This round could not be read.")}</p>}
    </div>
  );
}

function Stage({ r, demo, overview }: { r: ReplayRound; demo: ReplayDemo; overview: Overview | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [f, setF] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [follow, setFollow] = useState<number | null>(null);
  const img = useRef<HTMLImageElement | null>(null);
  const [imgReady, setImgReady] = useState(false);
  const last = r.frames.length - 1;
  const fps = demo.tickRate / r.step;

  useEffect(() => {
    if (!overview) return;
    const i = new Image();
    i.onload = () => {
      img.current = i;
      setImgReady(true);
    };
    i.src = overview.image;
  }, [overview]);

  // The world box: the overview's where there is one, else every position
  // in the round with a margin.
  const box = useMemo(() => {
    if (overview) return { minX: overview.minX, maxY: overview.maxY, w: overview.size, h: overview.size * (overview.aspect || 1) };
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const fr of r.frames) {
      for (let o = 0; o < fr.length; o += PER) {
        if ((fr[o + 3] & 1) !== 1) continue;
        minX = Math.min(minX, fr[o]);
        maxX = Math.max(maxX, fr[o]);
        minY = Math.min(minY, fr[o + 1]);
        maxY = Math.max(maxY, fr[o + 1]);
      }
    }
    if (!Number.isFinite(minX)) return { minX: 0, maxY: 0, w: 1, h: 1 };
    const size = Math.max(maxX - minX, maxY - minY) * 1.1 + 200;
    return { minX: (minX + maxX) / 2 - size / 2, maxY: (minY + maxY) / 2 + size / 2, w: size, h: size };
  }, [overview, r.frames]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      const dt = (now - prev) / 1000;
      prev = now;
      setF((x) => {
        const n = x + dt * fps * speed;
        if (n >= last) {
          setPlaying(false);
          return last;
        }
        return n;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, fps, last]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== " " || !wrap.current?.contains(document.activeElement)) return;
      e.preventDefault();
      setPlaying((p) => !p);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  // Draw.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const W = c.clientWidth;
    const H = Math.round(W * (box.h / box.w));
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(W * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
      c.style.height = `${H}px`;
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const style = getComputedStyle(document.documentElement);
    const v = (n: string, fb: string) => style.getPropertyValue(n).trim() || fb;
    ctx.fillStyle = v("--sunken", "#2a241f");
    ctx.fillRect(0, 0, W, H);
    if (img.current && imgReady && overview) ctx.drawImage(img.current, 0, 0, W, H);
    const px = (x: number) => ((x - box.minX) / box.w) * W;
    const py = (y: number) => ((box.maxY - y) / box.h) * H;
    const tick = r.from + f * r.step;

    // Kills in the last four seconds, where the victim fell.
    for (const [kt, , victim] of r.kills) {
      const age = (tick - kt) / demo.tickRate;
      if (age < 0 || age > 4) continue;
      const fi = (kt - r.from) / r.step;
      const dv = dotAt(r, victim, Math.max(0, fi - 0.5));
      const x = px(dv.x);
      const y = py(dv.y);
      ctx.globalAlpha = 1 - age / 4;
      ctx.strokeStyle = v("--death", "#d6763a");
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - 7, y - 7);
      ctx.lineTo(x + 7, y + 7);
      ctx.moveTo(x + 7, y - 7);
      ctx.lineTo(x - 7, y + 7);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    const red = v("--red", "#e86a62");
    const blu = v("--blu", "#86abc9");
    for (const p of demo.players) {
      const dt = dotAt(r, p.slot, f);
      if (!dt.alive || dt.cls === 0) continue;
      const x = px(dt.x);
      const y = py(dt.y);
      const colour = dt.team === 2 ? red : blu;
      const R = follow === p.slot ? 11 : 9;
      // Facing.
      const a = (-dt.yaw * Math.PI) / 180;
      ctx.strokeStyle = colour;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * (R + 9), y + Math.sin(a) * (R + 9));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, R, 0, Math.PI * 2);
      ctx.fillStyle = dt.ubered ? "#f5f5f5" : colour;
      ctx.fill();
      ctx.lineWidth = follow === p.slot ? 3 : 1.5;
      ctx.strokeStyle = follow === p.slot ? v("--accent", "#e0763a") : "rgba(0,0,0,0.6)";
      ctx.stroke();
      ctx.fillStyle = "#111";
      ctx.font = `700 ${R}px ${v("--font-text", "sans-serif")}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(CLASS_LETTER[dt.cls] ?? "", x, y + 0.5);
      // A Medic's charge, as a ring.
      if (dt.cls === 5 && dt.charge > 0) {
        ctx.strokeStyle = dt.charge >= 100 ? "#fff" : "rgba(255,255,255,0.55)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, R + 4, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * Math.min(100, dt.charge)) / 100);
        ctx.stroke();
      }
      if (follow === p.slot) {
        ctx.font = `600 12px ${v("--font-text", "sans-serif")}`;
        ctx.fillStyle = "#fff";
        ctx.textBaseline = "bottom";
        ctx.fillText(p.name, x, y - R - 6);
      }
    }
  }, [f, box, imgReady, overview, r, demo, follow]);

  const secs = (fr: number) => {
    const s = (fr * r.step) / demo.tickRate;
    return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  };
  const teams = [2, 3].map((tm) => demo.players.filter((p) => r.frames.some((fr) => ((fr[p.slot * PER + 3] >> 1) & 3) + 1 === tm && (fr[p.slot * PER + 3] >> 3) & 15)));

  return (
    <div className="fn-stagewrap" ref={wrap}>
      <canvas ref={canvas} className="fn-canvas" onClick={() => setPlaying((p) => !p)} />
      <div className="fn-replay-ctl">
        <button className="km-chip fn-play" onClick={() => (f >= last ? (setF(0), setPlaying(true)) : setPlaying((p) => !p))} aria-label={playing ? t("Pause") : t("Play")}>
          {playing ? "❚❚" : "▶"}
        </button>
        <span className="fn-time">{secs(f)}</span>
        <input className="fn-scrub" type="range" min={0} max={last} step={0.25} value={f} onChange={(e) => setF(Number(e.target.value))} aria-label={t("Time in the round")} />
        <span className="fn-time muted">{secs(last)}</span>
        <div className="km-seg" role="group" aria-label={t("Speed")}>
          {SPEEDS.map((s) => (
            <button key={s} className={speed === s ? "on" : ""} onClick={() => setSpeed(s)}>
              {s}×
            </button>
          ))}
        </div>
        <select value={follow ?? ""} onChange={(e) => setFollow(e.target.value === "" ? null : Number(e.target.value))} aria-label={t("Follow a player")}>
          <option value="">{t("Follow nobody")}</option>
          {teams.map((ps, i) => (
            <optgroup key={i} label={i === 0 ? t("RED") : t("BLU")}>
              {ps.map((p) => (
                <option key={p.slot} value={p.slot}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
    </div>
  );
}
