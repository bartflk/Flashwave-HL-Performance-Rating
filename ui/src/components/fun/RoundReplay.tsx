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

/** tf_demo_parser's class numbers to the emblems in public/classes. */
const CLASS_ICON = ["", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer"];

interface Spot {
  x: number;
  y: number;
  r: number;
  name: string;
  cls: number;
  team: number;
  health: number;
  charge: number;
  mine: boolean;
}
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
      <Player key={demo.demoId} demo={demo} fallbackMap={d.map} me={d.players.find((p) => p.isMe)?.accountId ?? null} />
    </section>
  );
}

function Player({ demo, fallbackMap, me }: { demo: ReplayDemo; fallbackMap: string | null; me: number | null }) {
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
      {q.data && <Stage key={`${demo.demoId}-${round}`} r={q.data} demo={demo} overview={ov.data ?? null} me={me} />}
      {q.data === null && <p className="hint">{t("This round could not be read.")}</p>}
    </div>
  );
}

function Stage({ r, demo, overview, me }: { r: ReplayRound; demo: ReplayDemo; overview: Overview | null; me: number | null }) {
  // The class emblems, drawn on each player's disc.
  const icons = useRef<Array<HTMLImageElement | null>>([]);
  const [iconsReady, setIconsReady] = useState(0);
  useEffect(() => {
    icons.current = CLASS_ICON.map((k) => {
      if (!k) return null;
      const i = new Image();
      i.onload = () => setIconsReady((n) => n + 1);
      i.src = `/classes/${k}.png`;
      return i;
    });
  }, []);
  // Where each player was drawn, for the name on hover.
  const spots = useRef<Spot[]>([]);
  const [hover, setHover] = useState<Spot | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [f, setF] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [follow, setFollow] = useState<number | null>(null);
  // Follow the action (Flashy: a whole tall map left everyone tiny), or the whole map.
  const [view, setView] = useState<"action" | "map">("action");
  // Redrawn at its new size when the window or full screen changes.
  const [size, setSize] = useState(0);
  useEffect(() => {
    const bump = () => setSize((n) => n + 1);
    window.addEventListener("resize", bump);
    document.addEventListener("fullscreenchange", bump);
    return () => {
      window.removeEventListener("resize", bump);
      document.removeEventListener("fullscreenchange", bump);
    };
  }, []);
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
  // The view: where the players went this round, with room around it, not
  // the whole map (Flashy's tall overview left everyone a few pixels wide).
  const full = useMemo(() => (overview ? { minX: overview.minX, maxY: overview.maxY, w: overview.size, h: overview.size * (overview.aspect || 1) } : null), [overview]);
  const box = useMemo(() => {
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
    if (!Number.isFinite(minX)) return full ?? { minX: 0, maxY: 0, w: 1, h: 1 };
    // A margin, then no narrower than 4:3 either way, so a corridor fight
    // is not a sliver.
    const pad = 350;
    let w = maxX - minX + 2 * pad;
    let h = maxY - minY + 2 * pad;
    if (w < h * 0.75) w = h * 0.75;
    if (h < w * 0.6) h = w * 0.6;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    let v = { minX: cx - w / 2, maxY: cy + h / 2, w, h };
    if (full) {
      // Inside the picture: slid in where it pokes out, never larger.
      const fw = Math.min(v.w, full.w);
      const fh = Math.min(v.h, full.h);
      const x0 = Math.min(Math.max(v.minX, full.minX), full.minX + full.w - fw);
      const y1 = Math.max(Math.min(v.maxY, full.maxY), full.maxY - full.h + fh);
      v = { minX: x0, maxY: y1, w: fw, h: fh };
    }
    return v;
  }, [full, r.frames]);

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
    // A fixed 16:10 stage as wide as the panel allows.
    // The whole width of the panel, and as tall as the window leaves room
    // for under the controls (Flashy: "the window could be bigger"); the
    // whole screen in full screen.
    const full_ = document.fullscreenElement === wrap.current;
    const W = Math.round(c.parentElement?.parentElement?.clientWidth ?? 900);
    const H = Math.round(Math.min(full_ ? window.innerHeight - 70 : W * 0.62, full_ ? Infinity : Math.max(380, window.innerHeight - 230)));
    const A = W / H;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
      c.style.width = `${W}px`;
      c.style.height = `${H}px`;
    }
    // The camera: the players over the three seconds around now, or the
    // followed player, or the whole round's ground.
    let cam = { cx: box.minX + box.w / 2, cy: box.maxY - box.h / 2, w: Math.max(box.w, box.h * A) };
    if (view === "action") {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      const from = Math.max(0, Math.floor(f) - 6);
      const to = Math.min(r.frames.length - 1, Math.ceil(f) + 6);
      for (let k = from; k <= to; k++) {
        const fr = r.frames[k];
        for (let o = 0; o < fr.length; o += PER) {
          if ((fr[o + 3] & 1) !== 1) continue;
          if (follow !== null && o / PER !== follow) continue;
          x0 = Math.min(x0, fr[o]); x1 = Math.max(x1, fr[o]);
          y0 = Math.min(y0, fr[o + 1]); y1 = Math.max(y1, fr[o + 1]);
        }
      }
      if (Number.isFinite(x0)) {
        const pad = 450;
        const w = Math.max(x1 - x0 + 2 * pad, (y1 - y0 + 2 * pad) * A, follow !== null ? 2400 : 1800);
        cam = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w };
      }
    }
    const camH = cam.w / A;
    const vb = { minX: cam.cx - cam.w / 2, maxY: cam.cy + camH / 2, w: cam.w, h: camH };
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const style = getComputedStyle(document.documentElement);
    const v = (n: string, fb: string) => style.getPropertyValue(n).trim() || fb;
    ctx.fillStyle = "#0d0c0b";
    ctx.fillRect(0, 0, W, H);
    if (img.current && imgReady && full) {
      // The part of the picture in view, clipped to the picture.
      const iw = img.current.naturalWidth;
      const ih = img.current.naturalHeight;
      const wx0 = Math.max(vb.minX, full.minX);
      const wx1 = Math.min(vb.minX + vb.w, full.minX + full.w);
      const wy1 = Math.min(vb.maxY, full.maxY);
      const wy0 = Math.max(vb.maxY - vb.h, full.maxY - full.h);
      if (wx1 > wx0 && wy1 > wy0) {
        const sx = ((wx0 - full.minX) / full.w) * iw;
        const sy = ((full.maxY - wy1) / full.h) * ih;
        const sw = ((wx1 - wx0) / full.w) * iw;
        const sh = ((wy1 - wy0) / full.h) * ih;
        const dx = ((wx0 - vb.minX) / vb.w) * W;
        const dy = ((vb.maxY - wy1) / vb.h) * H;
        ctx.drawImage(img.current, sx, sy, sw, sh, dx, dy, ((wx1 - wx0) / vb.w) * W, ((wy1 - wy0) / vb.h) * H);
      }
    }
    const px = (x: number) => ((x - vb.minX) / vb.w) * W;
    const py = (y: number) => ((vb.maxY - y) / vb.h) * H;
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

    // Both teams in strong colours, so each reads on any map: a disc in
    // the team's colour with the class's emblem on it and a dark rim.
    const red = "#e0473c";
    const blu = "#3d8ee6";
    const drawn: Spot[] = [];
    // Your player last, on top.
    const order = [...demo.players].sort((a, b) => Number(a.accountId === me) - Number(b.accountId === me));
    for (const p of order) {
      const dt = dotAt(r, p.slot, f);
      if (!dt.alive || dt.cls === 0) continue;
      const x = px(dt.x);
      const y = py(dt.y);
      const colour = dt.team === 2 ? red : blu;
      const mine = p.accountId !== null && p.accountId === me;
      const R = follow === p.slot || mine ? 17 : 14;
      // Facing: a wedge out of the disc.
      const a = (-dt.yaw * Math.PI) / 180;
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (R + 8), y + Math.sin(a) * (R + 8));
      ctx.lineTo(x + Math.cos(a + 0.55) * (R - 1), y + Math.sin(a + 0.55) * (R - 1));
      ctx.lineTo(x + Math.cos(a - 0.55) * (R - 1), y + Math.sin(a - 0.55) * (R - 1));
      ctx.closePath();
      ctx.fill();
      // An ubered player glows.
      if (dt.ubered) {
        ctx.beginPath();
        ctx.arc(x, y, R + 6, 0, Math.PI * 2);
        ctx.fillStyle = dt.team === 2 ? "rgba(255,90,80,0.45)" : "rgba(90,160,255,0.45)";
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(x, y, R, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(0,0,0,0.75)";
      ctx.stroke();
      const icon = icons.current[dt.cls];
      if (icon?.complete && icon.naturalWidth > 0) {
        const s = R * 1.6;
        ctx.drawImage(icon, x - s / 2, y - s / 2, s, s);
      }
      // You, and whoever is followed: a ring in the accent.
      if (mine || follow === p.slot) {
        ctx.beginPath();
        ctx.arc(x, y, R + 3.5, 0, Math.PI * 2);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = mine ? "#ffffff" : v("--accent", "#e0763a");
        ctx.stroke();
      }
      // A Medic's charge, as an arc round the disc.
      if (dt.cls === 5 && dt.charge > 0) {
        ctx.strokeStyle = dt.charge >= 100 ? "#ffd84a" : "rgba(255,216,74,0.6)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, R + 7, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * Math.min(100, dt.charge)) / 100);
        ctx.stroke();
      }
      if (follow === p.slot) {
        ctx.font = `600 12px ${v("--font-text", "sans-serif")}`;
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "bottom";
        ctx.fillText(p.name, x, y - R - 9);
      }
      drawn.push({ x, y, r: R, name: p.name, cls: dt.cls, team: dt.team, health: dt.health, charge: dt.charge, mine });
    }
    spots.current = drawn;
  }, [f, box, full, imgReady, overview, r, demo, follow, me, iconsReady, view, size]);

  const secs = (fr: number) => {
    const s = (fr * r.step) / demo.tickRate;
    return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  };
  const teams = [2, 3].map((tm) => demo.players.filter((p) => r.frames.some((fr) => ((fr[p.slot * PER + 3] >> 1) & 3) + 1 === tm && (fr[p.slot * PER + 3] >> 3) & 15)));

  return (
    <div className="fn-stagewrap" ref={wrap}>
      <div className="fn-canvas-wrap">
        <canvas
          ref={canvas}
          className={hover ? "fn-canvas on-player" : "fn-canvas"}
          onClick={() => setPlaying((p) => !p)}
          onMouseMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect();
            const mx = e.clientX - b.left;
            const my = e.clientY - b.top;
            let best: Spot | null = null;
            for (const s of spots.current) if (Math.hypot(s.x - mx, s.y - my) <= s.r + 4 && (!best || Math.hypot(s.x - mx, s.y - my) < Math.hypot(best.x - mx, best.y - my))) best = s;
            setHover(best);
          }}
          onMouseLeave={() => setHover(null)}
        />
        {hover && (
          <div className={`fn-tip team-${hover.team === 2 ? "red" : "blu"}`} style={{ left: hover.x, top: hover.y - hover.r - 10 }}>
            <img src={`/classes/${CLASS_ICON[hover.cls]}.png`} alt="" width={16} height={16} />
            <strong>{hover.name}</strong>
            {hover.mine && <span className="fn-tip-you">{t("you")}</span>}
            <span className="muted">{t("{0} HP", { "0": hover.health })}</span>
            {hover.cls === 5 && <span className="muted">{t("{0}% charge", { "0": hover.charge })}</span>}
          </div>
        )}
      </div>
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
        <div className="km-seg" role="group" aria-label={t("View")}>
          <button className={view === "action" ? "on" : ""} onClick={() => setView("action")}>
            {t("Action")}
          </button>
          <button className={view === "map" ? "on" : ""} onClick={() => setView("map")}>
            {t("Whole map")}
          </button>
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
        <button
          className="km-chip fn-full"
          onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void wrap.current?.requestFullscreen())}
          aria-label={t("Full screen")}
          title={t("Full screen")}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden focusable="false">
            <path fill="currentColor" d="M4 4h6v2H6v4H4V4Zm10 0h6v6h-2V6h-4V4ZM4 14h2v4h4v2H4v-6Zm14 0h2v6h-6v-2h4v-4Z" />
          </svg>
        </button>
      </div>
    </div>
  );
}
