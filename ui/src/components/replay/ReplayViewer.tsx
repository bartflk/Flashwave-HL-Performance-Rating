import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { ReplayDemo, ReplayRound } from "../../api/types";
import { t } from "../../lib/i18n";
import {
  aliveCounts,
  CLASS_ICON,
  CLASS_ORDER,
  clock,
  dotAt,
  frameOfTick,
  kothClocks,
  PER,
  pointsAt,
  capProgress,
  respawnIn,
  rosterOf,
  statsBefore,
  statsUpTo,
  thisLife,
  tickOfFrame,
  ubersOf,
  weaponName,
} from "../../lib/replay";
import { ApiError } from "../ApiError";
import { Loading } from "../Spinner";
import { Help } from "../StatTip";
import { useMapIcons } from "../analysis/mapIcons";
import { drawScene, LAYERS_DEFAULT, type Layers, type Mark, type Spot, type View, type Zone } from "./draw";
import "./replay.css";

/** The speed slider's stops, slowest first; 1 is real time. */
const SPEEDS = [0.1, 0.2, 0.25, 0.33, 0.4, 0.5, 0.6, 0.75, 0.9, 1, 1.25, 1.5, 2, 3, 4];
const SPEED_KEY = "hl.replay.speed";
const CAMERA_KEY = "hl.replay.camera";
const speedText = (s: number) => `${s}×`;
type Camera = "action" | "map" | "follow" | "free";
type Tool = "arrow" | "pen" | "circle" | "note" | null;

const LAYERS_KEY = "hl.replay.layers";
function loadLayers(): Layers {
  try {
    return { ...LAYERS_DEFAULT, ...(JSON.parse(localStorage.getItem(LAYERS_KEY) ?? "{}") as Partial<Layers>) };
  } catch {
    return LAYERS_DEFAULT;
  }
}
const marksKey = (demoId: number, round: number) => `hl.replay.marks.${demoId}.${round}`;
function loadMarks(demoId: number, round: number): Mark[] {
  try {
    return JSON.parse(localStorage.getItem(marksKey(demoId, round)) ?? "[]") as Mark[];
  } catch {
    return [];
  }
}

/**
 * The round replay (Flashy, 13 Dec 2026, "take A"): the map fills the stage,
 * the score at the top, both teams in the corners, a dock of controls at the
 * bottom. Health, buildings, hits, heal beams and the points on the map; a
 * scoreboard on Tab; a free camera to drag and zoom; review mode with lanes
 * and drawings kept on this PC.
 */
export function ReplayViewer({ demo, fallbackMap, me }: { demo: ReplayDemo; fallbackMap: string | null; me: number | null }) {
  const [round, setRound] = useState(demo.rounds[0]?.n ?? 1);
  const map = demo.map ?? fallbackMap ?? "";
  const ov = useQuery({ queryKey: ["overview", map], queryFn: () => api.getMapOverview(map), enabled: map !== "", staleTime: Infinity });
  const q = useQuery({ queryKey: ["replay_round", demo.demoId, round], queryFn: () => api.getReplayRound(demo.demoId, round), staleTime: 10 * 60_000 });
  if (demo.rounds.length === 0) return <p className="hint">{t("No round found in this demo.")}</p>;
  if (q.isError) return <ApiError error={q.error} />;
  if (q.data === null) return <p className="hint">{t("This round could not be read.")}</p>;
  if (!q.data) return <Loading>{t("Reading the round from the demo…")}</Loading>;
  return <Stage key={`${demo.demoId}-${round}`} r={q.data} demo={demo} map={map} round={round} setRound={setRound} overviewData={ov.data ?? null} me={me} />;
}

interface StageProps {
  r: ReplayRound;
  demo: ReplayDemo;
  map: string;
  round: number;
  setRound: (n: number) => void;
  overviewData: { image: string; minX: number; maxY: number; size: number; aspect: number } | null;
  me: number | null;
}

function Stage({ r, demo, map, round, setRound, overviewData, me }: StageProps) {
  const stage = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const icons = useRef<Array<HTMLImageElement | null>>([]);
  const buildIcons = useMapIcons();
  const [iconsReady, setIconsReady] = useState(0);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [f, setF] = useState(0);
  const [playing, setPlaying] = useState(false);
  // The speed last chosen, kept between replays.
  const [speed, setSpeedRaw] = useState(() => {
    const v = Number(localStorage.getItem(SPEED_KEY));
    return SPEEDS.includes(v) ? v : 1;
  });
  const setSpeed = (v: number) => {
    setSpeedRaw(v);
    try {
      localStorage.setItem(SPEED_KEY, String(v));
    } catch {
      /* storage full or off: the speed is still used this time */
    }
  };
  const nudgeSpeed = (d: number) => setSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, SPEEDS.indexOf(speed) + d))]);
  // Free camera by default (Flashy: "i wanted a free cam"), on the whole map
  // until it is moved; the last camera picked is kept, Follow aside.
  const [camera, setCameraRaw] = useState<Camera>(() => {
    try {
      const v = localStorage.getItem(CAMERA_KEY);
      if (v === "action" || v === "map" || v === "free") return v;
    } catch {
      /* storage off: the default */
    }
    return "free";
  });
  const setCamera = (v: Camera) => {
    setCameraRaw(v);
    if (v === "follow") return;
    try {
      localStorage.setItem(CAMERA_KEY, v);
    } catch {
      /* storage full or off: the camera is still used this time */
    }
  };
  const [free, setFree] = useState<{ cx: number; cy: number; w: number } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  // Players switched off in the team boxes (Flashy): not drawn, rows faded.
  const [hidden, setHidden] = useState<Set<number>>(() => new Set());
  const toggleHidden = (slot: number) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(slot)) n.delete(slot);
      else n.add(slot);
      return n;
    });
  const [layers, setLayers] = useState<Layers>(loadLayers);
  const [menu, setMenu] = useState(false);
  const [board, setBoard] = useState(false);
  const [boardScope, setBoardScope] = useState<"round" | "match">("round");
  const [review, setReview] = useState(false);
  const [tool, setTool] = useState<Tool>(null);
  const [marks, setMarks] = useState<Mark[]>(() => loadMarks(demo.demoId, round));
  const [draft, setDraftState] = useState<Mark | null>(null);
  // The drawing in progress, read by the pointer handlers between renders.
  const draftRef = useRef<Mark | null>(null);
  const setDraft = (m: Mark | null) => {
    draftRef.current = m;
    setDraftState(m);
  };
  const [noteAt, setNoteAt] = useState<{ x: number; y: number; w: [number, number]; tick: number } | null>(null);
  const [size, setSize] = useState({ w: 900, h: 560 });
  const [isFull, setIsFull] = useState(false);
  const spots = useRef<Spot[]>([]);
  const view = useRef<View>({ minX: 0, maxY: 0, w: 1, h: 1 });
  const drag = useRef<{ x: number; y: number; moved: boolean; cam: { cx: number; cy: number; w: number } } | null>(null);

  const last = r.frames.length - 1;
  const fps = demo.tickRate / r.step;
  const players = demo.players.length;
  const tick = tickOfFrame(r, f);
  const roster = useMemo(() => rosterOf(r, players), [r, players]);
  const geo = useQuery({ queryKey: ["map_geo", map], queryFn: () => api.getMapGeo(map), enabled: map !== "", staleTime: Infinity });
  const zones = useQuery({ queryKey: ["callouts", map], queryFn: () => api.getCallouts(map), enabled: layers.callouts && map !== "", staleTime: Infinity });

  useEffect(() => {
    icons.current = CLASS_ICON.map((k) => {
      if (!k) return null;
      const i = new Image();
      i.onload = () => setIconsReady((n) => n + 1);
      i.src = `/classes/${k}.png`;
      return i;
    });
  }, []);
  useEffect(() => {
    if (!overviewData) return;
    const i = new Image();
    i.onload = () => setImg(i);
    i.src = overviewData.image;
  }, [overviewData]);
  useEffect(() => {
    try {
      localStorage.setItem(LAYERS_KEY, JSON.stringify(layers));
    } catch {
      // Storage blocked: the choice lasts this session.
    }
  }, [layers]);
  useEffect(() => {
    try {
      localStorage.setItem(marksKey(demo.demoId, round), JSON.stringify(marks));
    } catch {
      // As above.
    }
  }, [marks, demo.demoId, round]);

  // The stage's size: the panel's width and as tall as the window allows; the
  // whole screen in full screen.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const full = document.fullscreenElement === el;
      setIsFull(full);
      const w = el.clientWidth;
      const h = full ? window.innerHeight : Math.round(Math.max(460, Math.min(window.innerHeight - 190, w * 0.62)));
      setSize({ w, h });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    document.addEventListener("fullscreenchange", measure);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      document.removeEventListener("fullscreenchange", measure);
      window.removeEventListener("resize", measure);
    };
  }, []);

  // The boxes over the map sit above the dock, however tall review makes it.
  useEffect(() => {
    const d = dock.current;
    const el = stage.current;
    if (!d || !el) return;
    const set = () => el.style.setProperty("--rv-dock", `${d.offsetHeight + 14}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(d);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prev = performance.now();
    const step = (now: number) => {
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
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, fps, last]);

  const full = useMemo(() => (overviewData ? { minX: overviewData.minX, maxY: overviewData.maxY, w: overviewData.size, h: overviewData.size * (overviewData.aspect || 1) } : null), [overviewData]);
  // Where the round happened, with room round it.
  const ground = useMemo(() => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const fr of r.frames) {
      for (let o = 0; o < fr.length; o += PER) {
        if ((fr[o + 3] & 1) !== 1) continue;
        x0 = Math.min(x0, fr[o]); x1 = Math.max(x1, fr[o]);
        y0 = Math.min(y0, fr[o + 1]); y1 = Math.max(y1, fr[o + 1]);
      }
    }
    if (!Number.isFinite(x0)) return full ? { cx: full.minX + full.w / 2, cy: full.maxY - full.h / 2, w: full.w, h: full.h } : { cx: 0, cy: 0, w: 4000, h: 3000 };
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0 + 900, h: y1 - y0 + 900 };
  }, [r.frames, full]);

  // Without an overview, the ground everyone walked this round.
  const footprint = useMemo(() => {
    if (overviewData) return null;
    const cell = 96;
    const seen = new Set<string>();
    const cells: Array<[number, number]> = [];
    for (let k = 0; k < r.frames.length; k += 2) {
      const fr = r.frames[k];
      for (let o = 0; o < fr.length; o += PER) {
        if ((fr[o + 3] & 1) !== 1) continue;
        const cx = Math.floor(fr[o] / cell);
        const cy = Math.floor(fr[o + 1] / cell);
        const key = `${cx},${cy}`;
        if (!seen.has(key)) {
          seen.add(key);
          cells.push([cx, cy]);
        }
      }
    }
    return { cells, cell };
  }, [r.frames, overviewData]);

  // The camera for this frame.
  const A = size.w / size.h;
  const cam = useMemo(() => {
    if (camera === "free" && free) return free;
    if (camera === "map" || camera === "free") return { cx: ground.cx, cy: ground.cy, w: Math.max(ground.w, ground.h * A) };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const from = Math.max(0, Math.floor(f) - 6);
    const to = Math.min(last, Math.ceil(f) + 6);
    for (let k = from; k <= to; k++) {
      const fr = r.frames[k];
      for (let o = 0; o < fr.length; o += PER) {
        if ((fr[o + 3] & 1) !== 1) continue;
        if (camera === "follow" && selected !== null && o / PER !== selected) continue;
        x0 = Math.min(x0, fr[o]); x1 = Math.max(x1, fr[o]);
        y0 = Math.min(y0, fr[o + 1]); y1 = Math.max(y1, fr[o + 1]);
      }
    }
    if (!Number.isFinite(x0)) return { cx: ground.cx, cy: ground.cy, w: Math.max(ground.w, ground.h * A) };
    if (camera === "follow" && selected !== null) {
      const d = dotAt(r, selected, f);
      return { cx: d.x, cy: d.y, w: 2200 };
    }
    const pad = 500;
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: Math.max(x1 - x0 + 2 * pad, (y1 - y0 + 2 * pad) * A, 1900) };
  }, [camera, free, ground, A, f, last, r, selected]);

  // Draw.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const W = size.w;
    const H = size.h;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
      c.style.width = `${W}px`;
      c.style.height = `${H}px`;
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const h = cam.w / A;
    const vb = { minX: cam.cx - cam.w / 2, maxY: cam.cy + h / 2, w: cam.w, h };
    view.current = vb;
    const zs: Zone[] = (zones.data?.zones ?? []).map((z) => ({ name: z.name, points: z.points.map((p) => [p[0], p[1]] as [number, number]) }));
    spots.current = drawScene(ctx, W, H, {
      r,
      map,
      demo,
      f,
      view: vb,
      overview: img && full ? { img, ...full } : null,
      icons: icons.current,
      buildIcons,
      layers,
      selected,
      me,
      zones: zs,
      marks: draft ? [...marks, draft] : marks,
      footprint,
      geo: geo.data ?? null,
      hidden,
    });
  }, [f, cam, A, size, img, full, r, map, demo, layers, selected, me, zones.data, marks, draft, iconsReady, buildIcons, footprint, geo.data, hidden]);

  const toWorld = (mx: number, my: number): [number, number] => {
    const v = view.current;
    return [v.minX + (mx / size.w) * v.w, v.maxY - (my / size.h) * v.h];
  };
  const jump = (frame: number) => setF(Math.max(0, Math.min(last, frame)));
  const kills = r.feed;
  const nextKill = (dir: 1 | -1) => {
    const now = tickOfFrame(r, f);
    const k = dir === 1 ? kills.find((x) => x.tick > now + 1) : [...kills].reverse().find((x) => x.tick < now - r.step);
    if (k) jump(frameOfTick(r, k.tick) - 2);
  };
  const toggleFull = () => (document.fullscreenElement ? void document.exitFullscreen() : void stage.current?.requestFullscreen());
  const goFree = () => {
    setFree({ cx: cam.cx, cy: cam.cy, w: cam.w });
    setCamera("free");
  };
  const zoom = (k: number) => {
    const base = camera === "free" && free ? free : { cx: cam.cx, cy: cam.cy, w: cam.w };
    setFree({ ...base, w: Math.max(600, Math.min(30000, base.w * k)) });
    setCamera("free");
  };

  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key;
    if (k === " ") setPlaying((p) => !p);
    else if (k === "ArrowRight") jump(f + 5 * fps);
    else if (k === "ArrowLeft") jump(f - 5 * fps);
    else if (k === ".") jump(f + 1);
    else if (k === ",") jump(f - 1);
    else if (k === "Tab") setBoard((b) => !b);
    else if (k === "f" || k === "F") toggleFull();
    else if (k === "0") goFree();
    else if (k === "+" || k === "=") zoom(0.8);
    else if (k === "-") zoom(1.25);
    else if (k === "[") nudgeSpeed(-1);
    else if (k === "]") nudgeSpeed(1);
    else if (k === "k" || k === "K") nextKill(1);
    else if (k === "j" || k === "J") nextKill(-1);
    else if (k === "Escape" && (tool || board || menu)) {
      setTool(null);
      setBoard(false);
      setMenu(false);
    } else return;
    e.preventDefault();
  };

  // The teams' rows, in TF2's class order.
  const teamRows = (team: number) =>
    demo.players
      .filter((p) => roster[p.slot]?.team === team && roster[p.slot]?.cls)
      .sort((a, b) => CLASS_ORDER.indexOf(roster[a.slot].cls) - CLASS_ORDER.indexOf(roster[b.slot].cls));
  const red = teamRows(2);
  const blu = teamRows(3);
  const dots = demo.players.map((p) => dotAt(r, p.slot, f));
  const nameOf = (slot: number) => demo.players[slot]?.name ?? "";
  const teamOf = (slot: number) => roster[slot]?.team ?? 0;

  // The score: rounds won before this one.
  const won = (team: number) => demo.rounds.filter((x) => x.n < round && x.winner === team).length;
  const isKoth = map.startsWith("koth_");
  const koth = isKoth ? kothClocks(r.points, r.from, tick, demo.tickRate) : null;
  const pts = pointsAt(r.points, tick);
  const capping = pts.find((p) => p.capping);

  const uberOf = (team: number) => {
    const med = demo.players.find((p) => roster[p.slot]?.team === team && dots[p.slot].cls === 5 && dots[p.slot].alive);
    if (!med) return t("No Medic");
    const d = dots[med.slot];
    return d.ubered ? t("Übered") : t("Über {0}%", { "0": d.charge });
  };

  const feedNow = r.feed.filter((k) => k.tick <= tick && (tick - k.tick) / demo.tickRate < 8).slice(-5);
  const markers = useMemo(() => {
    const out: Array<{ at: number; kind: "kill" | "uber" | "point" | "note"; team: number }> = [];
    for (const k of r.feed) out.push({ at: frameOfTick(r, k.tick) / last, kind: "kill", team: k.killer >= 0 ? teamOf(k.killer) : 0 });
    for (const u of ubersOf(r, players)) out.push({ at: u.frame / last, kind: "uber", team: u.team });
    let owner = 0;
    for (const p of r.points) {
      if (p.owner !== owner) {
        owner = p.owner;
        out.push({ at: frameOfTick(r, p.tick) / last, kind: "point", team: p.owner });
      }
    }
    for (const m of marks) out.push({ at: frameOfTick(r, m.tick) / last, kind: "note", team: 0 });
    return out.filter((m) => m.at >= 0 && m.at <= 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, players, last, marks]);

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    stage.current?.focus();
    const b = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - b.left;
    const my = e.clientY - b.top;
    if (review && tool) {
      const w = toWorld(mx, my);
      if (tool === "note") {
        setNoteAt({ x: mx, y: my, w, tick });
        return;
      }
      setDraft({ id: `${Date.now()}`, tick, kind: tool, points: [w, w] });
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // A pointer the window no longer tracks: the drag still works inside the canvas.
      }
      return;
    }
    drag.current = { x: e.clientX, y: e.clientY, moved: false, cam: { cx: cam.cx, cy: cam.cy, w: cam.w } };
    try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // A pointer the window no longer tracks: the drag still works inside the canvas.
      }
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d0 = draftRef.current;
    if (d0) {
      const b = e.currentTarget.getBoundingClientRect();
      const w = toWorld(e.clientX - b.left, e.clientY - b.top);
      setDraft({ ...d0, points: d0.kind === "pen" ? [...d0.points, w] : [d0.points[0], w] });
      return;
    }
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    d.moved = true;
    const k = d.cam.w / size.w;
    setFree({ cx: d.cam.cx - dx * k, cy: d.cam.cy + dy * k, w: d.cam.w });
    setCamera("free");
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const done = draftRef.current;
    if (done) {
      const p0 = done.points[0];
      const p1 = done.points[done.points.length - 1];
      if (Math.hypot(p0[0] - p1[0], p0[1] - p1[1]) > 20) setMarks((m) => [...m, done]);
      setDraft(null);
      return;
    }
    const d = drag.current;
    drag.current = null;
    if (d?.moved) return;
    const b = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - b.left;
    const my = e.clientY - b.top;
    const hit = spots.current.find((s) => Math.hypot(s.x - mx, s.y - my) <= s.r + 6);
    if (hit) setSelected((s) => (s === hit.slot ? null : hit.slot));
    else setPlaying((p) => !p);
  };
  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const [wx, wy] = toWorld(e.clientX - b.left, e.clientY - b.top);
    const base = camera === "free" && free ? free : { cx: cam.cx, cy: cam.cy, w: cam.w };
    const k = e.deltaY > 0 ? 1.15 : 1 / 1.15;
    const w = Math.max(600, Math.min(30000, base.w * k));
    // Zoom round the cursor: the point under it stays under it.
    setFree({ cx: wx + (base.cx - wx) * (w / base.w), cy: wy + (base.cy - wy) * (w / base.w), w });
    setCamera("free");
  };

  const cls = (slot: number) => CLASS_ICON[dots[slot]?.cls || roster[slot]?.cls || 0];

  return (
    <div className={`rv${isFull ? " rv-full" : ""}`} ref={stage} tabIndex={0} onKeyDown={onKey} style={{ height: size.h }} aria-label={t("Round replay")}>
      <canvas
        ref={canvas}
        className={`rv-canvas${tool ? " rv-drawing" : ""}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onWheel={onWheel}
      />

      <div className="rv-bug">
        <div className="rv-bug-score">
          <span className="rv-bug-red">
            <b>RED</b>
            <strong>{won(2)}</strong>
          </span>
          <span className="rv-bug-clock">
            <strong>{clock(f / fps)}</strong>
            <small>{t("Round {0}", { "0": round })}</small>
          </span>
          <span className="rv-bug-blu">
            <strong>{won(3)}</strong>
            <b>BLU</b>
          </span>
        </div>
        <div className="rv-bug-sub">
          {koth && (
            <>
              <span className="rv-pill red">{clock(koth.red)}</span>
              <span className="rv-pill blu">{clock(koth.blu)}</span>
            </>
          )}
          {capping && (
            <span className={`rv-pill ${capping.capping === 2 ? "red" : "blu"}`}>
              {t("{0} capping {1}%", { "0": capping.capping === 2 ? "RED" : "BLU", "1": Math.round(capProgress(capping, tick, demo.tickRate) * 100) })}
            </span>
          )}
        </div>
      </div>

      {layers.teams && (
        <>
          <TeamBox team={2} title={`RED · ${t("{0} alive", { "0": red.filter((p) => dots[p.slot].alive).length })}`} uber={uberOf(2)} rows={red} dots={dots} r={r} f={f} fps={fps} selected={selected} hidden={hidden} onToggle={toggleHidden} cls={cls} />
          <TeamBox team={3} title={`BLU · ${t("{0} alive", { "0": blu.filter((p) => dots[p.slot].alive).length })}`} uber={uberOf(3)} rows={blu} dots={dots} r={r} f={f} fps={fps} selected={selected} hidden={hidden} onToggle={toggleHidden} cls={cls} />
        </>
      )}

      {layers.feed && feedNow.length > 0 && (
        <div className="rv-feed" aria-live="polite">
          {feedNow.map((k) => (
            <div key={`${k.tick}-${k.victim}`} className={k.killer === selected || k.victim === selected ? "rv-kill on" : "rv-kill"}>
              {k.killer >= 0 && <span className={teamOf(k.killer) === 2 ? "red" : "blu"}>{nameOf(k.killer)}</span>}
              <span className="muted">
                {weaponName(k.weapon)}
                {k.flags & 4 ? ` · ${t("headshot")}` : k.flags & 8 ? ` · ${t("backstab")}` : ""}
              </span>
              <span className={teamOf(k.victim) === 2 ? "red" : "blu"}>{nameOf(k.victim)}</span>
            </div>
          ))}
        </div>
      )}

      {selected !== null && <PlayerCard slot={selected} demo={demo} r={r} f={f} dots={dots} cls={cls} team={teamOf(selected)} following={camera === "follow"} onClose={() => setSelected(null)} />}

      {camera === "free" && (
        <MiniMap img={img} full={full} ground={ground} view={view.current} r={r} f={f} onGo={(x, y) => setFree((v) => ({ cx: x, cy: y, w: v?.w ?? cam.w }))} />
      )}
      {camera === "free" && (
        <div className="rv-zoom">
          <button onClick={() => zoom(0.8)} aria-label={t("Zoom in")}>+</button>
          <button onClick={() => zoom(1.25)} aria-label={t("Zoom out")}>−</button>
        </div>
      )}


      {noteAt && (
        <input
          className="rv-note-input"
          style={{ left: noteAt.x, top: noteAt.y }}
          autoFocus
          placeholder={t("Note")}
          aria-label={t("Note")}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") setNoteAt(null);
            if (e.key === "Enter") {
              const text = e.currentTarget.value.trim();
              if (text) setMarks((m) => [...m, { id: `${Date.now()}`, tick: noteAt.tick, kind: "note", points: [noteAt.w], text }]);
              setNoteAt(null);
            }
          }}
          onBlur={() => setNoteAt(null)}
        />
      )}

      {menu && <LayersMenu layers={layers} setLayers={setLayers} onClose={() => setMenu(false)} />}

      {board && <Scoreboard demo={demo} r={r} tick={tick} f={f} fps={fps} round={round} scope={boardScope} setScope={setBoardScope} red={red} blu={blu} dots={dots} cls={cls} onClose={() => setBoard(false)} />}

      <div className={`rv-dock${review ? " rv-dock-review" : ""}`} ref={dock}>
        <div className="rv-scrub">
          <div className="rv-marks" aria-hidden>
            {markers.map((m, i) => (
              <i key={i} className={`rv-mark ${m.kind} t${m.team}`} style={{ left: `${m.at * 100}%` }} />
            ))}
          </div>
          <input type="range" min={0} max={last} step={0.25} value={f} onChange={(e) => setF(Number(e.target.value))} aria-label={t("Time in the round")} />
        </div>
        <div className="rv-row">
          <button className="rv-play on" onClick={() => (f >= last ? (setF(0), setPlaying(true)) : setPlaying((p) => !p))} aria-label={playing ? t("Pause") : t("Play")}>
            {playing ? "❚❚" : "▶"}
          </button>
          <span className="rv-time">
            {clock(f / fps)} <span className="muted">/ {clock(last / fps)}</span>
          </span>
          <div className="rv-rounds" role="tablist" aria-label={t("Round")}>
            {demo.rounds.map((x) => (
              <button key={x.n} role="tab" aria-selected={x.n === round} className={`${x.n === round ? "on" : ""} w${x.winner}`} onClick={() => setRound(x.n)} title={x.winner === 2 ? t("RED won") : x.winner === 3 ? t("BLU won") : undefined}>
                {x.n}
              </button>
            ))}
          </div>
          <button onClick={() => nextKill(-1)} aria-label={t("Previous kill")} title={t("Previous kill")}>
            ‹
          </button>
          <button onClick={() => nextKill(1)} aria-label={t("Next kill")} title={t("Next kill")}>
            ›
          </button>
          <div className="rv-right">
            <div className="rv-speed" role="group" aria-label={t("Speed")}>
              <button onClick={() => nudgeSpeed(-1)} disabled={speed === SPEEDS[0]} aria-label={t("Slower")} title={t("Slower")}>
                −
              </button>
              <input
                type="range"
                min={0}
                max={SPEEDS.length - 1}
                step={1}
                value={SPEEDS.indexOf(speed)}
                onChange={(e) => setSpeed(SPEEDS[Number(e.target.value)])}
                aria-label={t("Speed")}
                aria-valuetext={speedText(speed)}
              />
              <button onClick={() => nudgeSpeed(1)} disabled={speed === SPEEDS[SPEEDS.length - 1]} aria-label={t("Faster")} title={t("Faster")}>
                +
              </button>
              <button className="rv-speed-v" onClick={() => setSpeed(1)} title={t("Back to real time")}>
                {speedText(speed)}
              </button>
            </div>
            <select
              value={camera}
              onChange={(e) => {
                const v = e.target.value as Camera;
                if (v === "free") goFree();
                else setCamera(v);
              }}
              aria-label={t("Camera")}
            >
              <option value="action">{t("Action")}</option>
              <option value="map">{t("Whole map")}</option>
              <option value="follow" disabled={selected === null}>
                {selected === null ? t("Follow (pick a player)") : t("Follow {0}", { "0": nameOf(selected) })}
              </option>
              <option value="free">{t("Free camera")}</option>
            </select>
            <button className={menu ? "on" : ""} onClick={() => setMenu((m) => !m)}>
              {t("Layers")}
            </button>
            <button
              className={review ? "on" : ""}
              onClick={() => {
                setReview((v) => !v);
                setTool(null);
              }}
            >
              {t("Review")}
            </button>
            <button className={board ? "on" : ""} onClick={() => setBoard((b) => !b)}>
              {t("Scoreboard")}
            </button>
            <button onClick={() => void navigator.clipboard?.writeText(`demo_gototick ${Math.round(tick)}`)} title={t("Copy demo_gototick for this moment")}>
              {t("Copy tick")}
            </button>
            <button onClick={toggleFull} aria-label={isFull ? t("Exit full screen") : t("Full screen")} title={isFull ? t("Exit full screen") : t("Full screen")}>
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden focusable="false">
                <path fill="currentColor" d="M4 4h6v2H6v4H4V4Zm10 0h6v6h-2V6h-4V4ZM4 14h2v4h4v2H4v-6Zm14 0h2v6h-6v-2h4v-4Z" />
              </svg>
            </button>
            <Help label={t("Keys")}>
              {t("Space plays and pauses · ← → five seconds · , . one frame · Tab the scoreboard · F full screen · 0 free camera · + − zoom · J K the previous and next kill · [ ] slower and faster · drag to move the map, the wheel to zoom · click a player to pick them.")}
            </Help>
          </div>
        </div>
        {review && (
          <div className="rv-tools" role="group" aria-label={t("Draw")}>
            <span className="rv-tools-label">{t("Draw")}</span>
            {(["arrow", "pen", "circle", "note"] as const).map((k) => (
              <button key={k} className={tool === k ? "on" : ""} onClick={() => setTool((x) => (x === k ? null : k))} aria-label={{ arrow: t("Arrow"), pen: t("Pen"), circle: t("Circle"), note: t("Note") }[k]} title={{ arrow: t("Arrow"), pen: t("Pen"), circle: t("Circle"), note: t("Note") }[k]}>
                {{ arrow: "↗", pen: "✎", circle: "◯", note: "T" }[k]}
              </button>
            ))}
            <button onClick={() => setMarks((m) => m.filter((x) => Math.abs(x.tick - tick) / demo.tickRate > 5))} aria-label={t("Clear the drawings here")} title={t("Clear the drawings here")}>
              ⌫
            </button>
          </div>
        )}
        {review && <Lanes r={r} players={players} last={last} f={f} marks={marks} onJump={jump} teamOf={teamOf} />}
      </div>
    </div>
  );
}

function TeamBox(props: {
  team: number;
  title: string;
  uber: string;
  rows: Array<{ slot: number; name: string }>;
  dots: ReturnType<typeof dotAt>[];
  r: ReplayRound;
  f: number;
  fps: number;
  selected: number | null;
  hidden: Set<number>;
  onToggle: (slot: number) => void;
  cls: (slot: number) => string;
}) {
  const { team, rows, dots } = props;
  return (
    <section className={`rv-team ${team === 2 ? "red" : "blu"}`} aria-label={team === 2 ? "RED" : "BLU"}>
      <header>
        <span>{props.title}</span>
        <span className="rv-team-uber">{props.uber}</span>
      </header>
      {rows.map((p) => {
        const d = dots[p.slot];
        const back = respawnIn(props.r, p.slot, props.f, props.fps);
        const max = d.maxHealth || 150;
        const pct = d.alive ? Math.min(100, (d.health / max) * 100) : 0;
        const colour = d.health > max ? "#8fd3ff" : pct > 50 ? "#6fcf7f" : pct > 25 ? "#e8c547" : "#e86a62";
        return (
          <button
            key={p.slot}
            className={`rv-prow${d.alive ? "" : " dead"}${props.selected === p.slot ? " on" : ""}${props.hidden.has(p.slot) ? " off" : ""}`}
            onClick={() => props.onToggle(p.slot)}
            aria-pressed={!props.hidden.has(p.slot)}
            title={props.hidden.has(p.slot) ? t("Show {0} on the map", { "0": p.name }) : t("Hide {0} on the map", { "0": p.name })}
          >
            <img src={`/classes/${props.cls(p.slot)}.png`} alt="" width={18} height={18} />
            <span className="rv-pname">
              {p.name}
              {d.cls === 5 && d.alive && <span className="muted"> · {d.charge}%</span>}
            </span>
            <span className="rv-pnum">{d.alive ? d.health : back !== null ? `${back}s` : "–"}</span>
            <span className="rv-hbar">
              <i style={{ width: `${pct}%`, background: colour }} />
            </span>
          </button>
        );
      })}
    </section>
  );
}

function PlayerCard({ slot, demo, r, f, dots, cls, team, following, onClose }: { slot: number; demo: ReplayDemo; r: ReplayRound; f: number; dots: ReturnType<typeof dotAt>[]; cls: (s: number) => string; team: number; following: boolean; onClose: () => void }) {
  const d = dots[slot];
  const life = thisLife(r, slot, f);
  const healer = dots.findIndex((x) => x.alive && x.cls === 5 && x.healing === slot);
  const max = d.maxHealth || 150;
  return (
    <section className={`rv-card ${team === 2 ? "red" : "blu"}`} aria-label={demo.players[slot]?.name}>
      <header>
        <img src={`/classes/${cls(slot)}.png`} alt="" width={24} height={24} />
        <div>
          <strong>{demo.players[slot]?.name}</strong>
          <span className="muted">{healer >= 0 ? t("healed by {0}", { "0": demo.players[healer]?.name ?? "" }) : d.alive ? t("{0} ms", { "0": d.ping }) : t("dead")}</span>
        </div>
        {following && <span className="rv-card-tag">{t("Following")}</span>}
        <button className="rv-x" onClick={onClose} aria-label={t("Close")}>
          ×
        </button>
      </header>
      <span className="rv-hbar big">
        <i style={{ width: `${d.alive ? Math.min(100, (d.health / max) * 100) : 0}%`, background: d.health > max ? "#8fd3ff" : "#6fcf7f" }} />
      </span>
      <div className="rv-card-stats">
        <span>
          <b>{d.alive ? `${d.health}/${max}` : "–"}</b>
          {t("health")}
        </span>
        <span>
          <b>{life.kills}</b>
          {t("kills this life")}
        </span>
        <span>
          <b>{life.damage}</b>
          {t("damage this life")}
        </span>
        {d.cls === 5 && (
          <span>
            <b>{d.charge}%</b>
            {t("über")}
          </span>
        )}
      </div>
    </section>
  );
}

function LayersMenu({ layers, setLayers, onClose }: { layers: Layers; setLayers: (f: (l: Layers) => Layers) => void; onClose: () => void }) {
  const rows: Array<[keyof Layers, string]> = [
    ["health", t("Health")],
    ["buildings", t("Buildings")],
    ["shots", t("Shots in flight")],
    ["hits", t("Hits")],
    ["beams", t("Heal beams")],
    ["facing", t("View direction")],
    ["sightlines", t("Sniper sightlines")],
    ["trails", t("Trails, last 5 s")],
    ["callouts", t("Callouts")],
    ["drawings", t("Drawings")],
    ["teams", t("Team boxes")],
    ["feed", t("Kill feed")],
  ];
  return (
    <section className="rv-menu" aria-label={t("Layers")}>
      <header>
        <span>{t("Layers")}</span>
        <button className="rv-x" onClick={onClose} aria-label={t("Close")}>
          ×
        </button>
      </header>
      {rows.map(([k, label]) => (
        <label key={k} className="rv-switch">
          <span>{label}</span>
          <input type="checkbox" checked={layers[k]} onChange={(e) => setLayers((l) => ({ ...l, [k]: e.target.checked }))} />
          <i aria-hidden />
        </label>
      ))}
    </section>
  );
}

function Scoreboard(props: {
  demo: ReplayDemo;
  r: ReplayRound;
  tick: number;
  f: number;
  fps: number;
  round: number;
  scope: "round" | "match";
  setScope: (s: "round" | "match") => void;
  red: Array<{ slot: number; name: string }>;
  blu: Array<{ slot: number; name: string }>;
  dots: ReturnType<typeof dotAt>[];
  cls: (s: number) => string;
  onClose: () => void;
}) {
  const n = props.demo.players.length;
  const now = statsUpTo(props.r, n, props.tick);
  const before = props.scope === "match" ? statsBefore(props.demo, props.round, n) : null;
  const sum = (s: number) => now[s].map((v, i) => v + (before ? before[s][i] : 0));
  const table = (rows: Array<{ slot: number; name: string }>, team: string, label: ReactNode) => (
    <section className={`rv-board-team ${team}`}>
      <header>{label}</header>
      <table className="rv-board-t">
        <thead>
          <tr>
            <th scope="col" style={{ width: "9%" }} />
            <th scope="col" style={{ width: "31%" }}>{t("Player")}</th>
            <th scope="col" style={{ width: "8%" }} className="num">K</th>
            <th scope="col" style={{ width: "8%" }} className="num">D</th>
            <th scope="col" style={{ width: "8%" }} className="num">A</th>
            <th scope="col" style={{ width: "13%" }} className="num">{t("Damage")}</th>
            <th scope="col" style={{ width: "12%" }} className="num">{t("Heals")}</th>
            <th scope="col" style={{ width: "11%" }} className="num">{t("Ping")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const s = sum(p.slot);
            const d = props.dots[p.slot];
            const back = respawnIn(props.r, p.slot, props.f, props.fps);
            return (
              <tr key={p.slot} className={d.alive ? "" : "dead"}>
                <td>
                  <img src={`/classes/${props.cls(p.slot)}.png`} alt="" width={18} height={18} />
                </td>
                <th scope="row">
                  {p.name}
                  {!d.alive && back !== null && <span className="muted"> · {back}s</span>}
                  {d.alive && d.cls === 5 && <span className="muted"> · {d.charge}%</span>}
                </th>
                <td className="num">{s[0]}</td>
                <td className="num">{s[1]}</td>
                <td className="num">{s[2]}</td>
                <td className="num">{s[3].toLocaleString()}</td>
                <td className="num">{s[4] ? s[4].toLocaleString() : "–"}</td>
                <td className="num">{d.ping || "–"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
  return (
    <div className="rv-board" role="dialog" aria-label={t("Scoreboard")}>
      <div className="rv-board-grid">
        {table(props.red, "red", `RED · ${t("{0} alive", { "0": props.red.filter((p) => props.dots[p.slot].alive).length })}`)}
        {table(props.blu, "blu", `BLU · ${t("{0} alive", { "0": props.blu.filter((p) => props.dots[p.slot].alive).length })}`)}
      </div>
      <div className="rv-board-foot">
        <div className="km-seg" role="group" aria-label={t("Which games")}>
          <button className={props.scope === "round" ? "on" : ""} onClick={() => props.setScope("round")}>
            {t("This round")}
          </button>
          <button className={props.scope === "match" ? "on" : ""} onClick={() => props.setScope("match")}>
            {t("Whole match")}
          </button>
        </div>
        <button onClick={props.onClose}>{t("Close")}</button>
      </div>
    </div>
  );
}

function MiniMap({ img, full, ground, view, r, f, onGo }: { img: HTMLImageElement | null; full: { minX: number; maxY: number; w: number; h: number } | null; ground: { cx: number; cy: number; w: number; h: number }; view: View; r: ReplayRound; f: number; onGo: (x: number, y: number) => void }) {
  const c = useRef<HTMLCanvasElement>(null);
  const box = full ?? { minX: ground.cx - ground.w / 2, maxY: ground.cy + ground.h / 2, w: ground.w, h: ground.h };
  const W = 200;
  const H = Math.round(W * (box.h / box.w)) || 120;
  useEffect(() => {
    const el = c.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    el.width = W * dpr;
    el.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0d0c0b";
    ctx.fillRect(0, 0, W, H);
    if (img && full) ctx.drawImage(img, 0, 0, W, H);
    const px = (x: number) => ((x - box.minX) / box.w) * W;
    const py = (y: number) => ((box.maxY - y) / box.h) * H;
    const fr = r.frames[Math.max(0, Math.min(r.frames.length - 1, Math.floor(f)))];
    for (let o = 0; o < fr.length; o += PER) {
      if ((fr[o + 3] & 1) !== 1) continue;
      ctx.fillStyle = ((fr[o + 3] >> 1) & 3) + 1 === 2 ? "#e0473c" : "#3d8ee6";
      ctx.fillRect(px(fr[o]) - 2, py(fr[o + 1]) - 2, 4, 4);
    }
    ctx.strokeStyle = "#3cc4b1";
    ctx.lineWidth = 2;
    // The view, its edges kept inside the minimap so a wide view still shows.
    const x0 = Math.max(1, px(view.minX));
    const y0 = Math.max(1, py(view.maxY));
    const x1 = Math.min(W - 1, px(view.minX + view.w));
    const y1 = Math.min(H - 1, py(view.maxY - view.h));
    if (x1 > x0 && y1 > y0) ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  });
  return (
    <canvas
      ref={c}
      className="rv-mini"
      style={{ width: W, height: H }}
      onClick={(e) => {
        const b = e.currentTarget.getBoundingClientRect();
        onGo(box.minX + ((e.clientX - b.left) / W) * box.w, box.maxY - ((e.clientY - b.top) / H) * box.h);
      }}
      aria-label={t("Minimap")}
    />
  );
}

function Lanes({ r, players, last, f, marks, onJump, teamOf }: { r: ReplayRound; players: number; last: number; f: number; marks: Mark[]; onJump: (f: number) => void; teamOf: (s: number) => number }) {
  const alive = useMemo(() => aliveCounts(r, players), [r, players]);
  const ubers = useMemo(() => ubersOf(r, players), [r, players]);
  const poly = (k: 0 | 1) => {
    const step = Math.max(1, Math.floor(alive.length / 300));
    const pts = ["0,10"];
    for (let i = 0; i < alive.length; i += step) pts.push(`${(i / last) * 100},${10 - Math.min(9, alive[i][k])}`);
    pts.push("100,10");
    return pts.join(" ");
  };
  const segs: Array<{ from: number; to: number; owner: number }> = [];
  let owner = 0;
  let from = 0;
  for (const p of r.points) {
    if (p.owner === owner) continue;
    const at = frameOfTick(r, p.tick);
    segs.push({ from, to: at, owner });
    owner = p.owner;
    from = at;
  }
  segs.push({ from, to: last, owner });
  const pct = (x: number) => `${Math.max(0, Math.min(100, (x / last) * 100))}%`;
  const click = (e: React.MouseEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    onJump(((e.clientX - b.left) / b.width) * last);
  };
  return (
    <div className="rv-lanes">
      <div className="rv-lane">
        <span>{t("Point")}</span>
        <div className="rv-lane-track" onClick={click}>
          {segs.map((s, i) => (
            <i key={i} className={`rv-seg o${s.owner}`} style={{ left: pct(s.from), width: `calc(${pct(s.to)} - ${pct(s.from)})` }} />
          ))}
        </div>
      </div>
      <div className="rv-lane">
        <span className="red">{t("RED alive")}</span>
        <div className="rv-lane-track" onClick={click}>
          <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden>
            <polygon points={poly(0)} fill="rgba(224,71,60,.5)" />
          </svg>
        </div>
      </div>
      <div className="rv-lane">
        <span className="blu">{t("BLU alive")}</span>
        <div className="rv-lane-track" onClick={click}>
          <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden>
            <polygon points={poly(1)} fill="rgba(61,142,230,.5)" />
          </svg>
        </div>
      </div>
      <div className="rv-lane">
        <span>{t("Übers · kills")}</span>
        <div className="rv-lane-track" onClick={click}>
          {ubers.map((u, i) => (
            <i key={`u${i}`} className={`rv-uber t${u.team}`} style={{ left: pct(u.frame) }} />
          ))}
          {r.feed.map((k, i) => (
            <i key={`k${i}`} className={`rv-tick t${k.killer >= 0 ? teamOf(k.killer) : 0}`} style={{ left: pct(frameOfTick(r, k.tick)) }} />
          ))}
        </div>
      </div>
      <div className="rv-lane">
        <span>{t("Notes")}</span>
        <div className="rv-lane-track" onClick={click}>
          {marks.map((m) => (
            <i key={m.id} className="rv-note" style={{ left: pct(frameOfTick(r, m.tick)) }} />
          ))}
        </div>
      </div>
      <i className="rv-playhead" style={{ left: `calc(96px + (100% - 96px) * ${f / last})` }} aria-hidden />
    </div>
  );
}
