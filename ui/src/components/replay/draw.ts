// Drawing one moment of a round on the replay's canvas: the map, buildings,
// the cart and points, hits, heal beams, then every player.

import type { MapGeo, ReplayDemo, ReplayRound } from "../../api/types";
import { capProgress, dotAt, frameOfTick, PER, pointsAt, scopeAt, tickOfFrame, type Dot } from "../../lib/replay";
import { drawIcon, type MapIcons } from "../analysis/mapIcons";

export interface View {
  minX: number;
  maxY: number;
  w: number;
  h: number;
}

export interface Layers {
  health: boolean;
  buildings: boolean;
  hits: boolean;
  shots: boolean;
  beams: boolean;
  facing: boolean;
  sightlines: boolean;
  trails: boolean;
  callouts: boolean;
  drawings: boolean;
  teams: boolean;
  feed: boolean;
}

export const LAYERS_DEFAULT: Layers = {
  health: true,
  buildings: true,
  hits: true,
  shots: true,
  beams: true,
  facing: true,
  sightlines: false,
  trails: true,
  callouts: false,
  drawings: true,
  teams: true,
  feed: true,
};

/** A drawing on the map, in game units, kept at a moment of the round. */
export interface Mark {
  id: string;
  tick: number;
  kind: "arrow" | "pen" | "circle" | "note";
  points: Array<[number, number]>;
  text?: string;
}

export interface Spot {
  slot: number;
  x: number;
  y: number;
  r: number;
}

export interface Zone {
  name: string;
  points: Array<[number, number]>;
}

export interface Scene {
  r: ReplayRound;
  /** The map's name: the payload cart is drawn on payload maps only. */
  map: string;
  demo: ReplayDemo;
  f: number;
  view: View;
  overview: { img: HTMLImageElement; minX: number; maxY: number; w: number; h: number } | null;
  icons: Array<HTMLImageElement | null>;
  /** TF2's building icons, shared with the kill map; null while loading. */
  buildIcons: MapIcons | null;
  layers: Layers;
  selected: number | null;
  me: number | null;
  zones: Zone[];
  marks: Mark[];
  /** Where anyone stood this round, in cells of `cell` units: the map's
   *  outline when it has no overview. */
  footprint: { cells: Array<[number, number]>; cell: number } | null;
  /** The map's own file: exact points, capture zones, spawn rooms, track. */
  geo: MapGeo | null;
  /** Players switched off in the team boxes: not drawn. */
  hidden: Set<number>;
}

const RED = "#e0473c";
const BLU = "#3d8ee6";
const teamColour = (t: number) => (t === 2 ? RED : BLU);
const SENTRY_RANGE = 1100;

function healthColour(d: Dot): string {
  const max = d.maxHealth || 150;
  if (d.health > max) return "#8fd3ff";
  const p = d.health / max;
  return p > 0.5 ? "#6fcf7f" : p > 0.25 ? "#e8c547" : "#e86a62";
}

export function drawScene(ctx: CanvasRenderingContext2D, W: number, H: number, s: Scene): Spot[] {
  const { r, demo, f, view: vb, layers } = s;
  const px = (x: number) => ((x - vb.minX) / vb.w) * W;
  const py = (y: number) => ((vb.maxY - y) / vb.h) * H;
  const scale = W / vb.w;
  const tick = tickOfFrame(r, f);
  const rate = demo.tickRate;
  const fi = Math.max(0, Math.min(r.frames.length - 1, Math.floor(f)));

  ctx.fillStyle = "#0d0c0b";
  ctx.fillRect(0, 0, W, H);
  if (!s.overview && s.footprint) {
    const { cells, cell } = s.footprint;
    const z = cell * scale + 0.6;
    ctx.fillStyle = "#2a2824";
    // One shape for every cell: filled once, so no seams between them.
    ctx.beginPath();
    for (const [cx, cy] of cells) ctx.rect(px(cx * cell), py((cy + 1) * cell), z, z);
    ctx.fill();
  }
  if (s.overview) {
    const o = s.overview;
    const iw = o.img.naturalWidth;
    const ih = o.img.naturalHeight;
    const wx0 = Math.max(vb.minX, o.minX);
    const wx1 = Math.min(vb.minX + vb.w, o.minX + o.w);
    const wy1 = Math.min(vb.maxY, o.maxY);
    const wy0 = Math.max(vb.maxY - vb.h, o.maxY - o.h);
    if (wx1 > wx0 && wy1 > wy0) {
      ctx.drawImage(o.img, ((wx0 - o.minX) / o.w) * iw, ((o.maxY - wy1) / o.h) * ih, ((wx1 - wx0) / o.w) * iw, ((wy1 - wy0) / o.h) * ih, px(wx0), py(wy1), (wx1 - wx0) * scale, (wy1 - wy0) * scale);
    }
  }

  // Callouts: each zone's name at its middle.
  if (layers.callouts) {
    ctx.font = "600 11px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const z of s.zones) {
      if (z.points.length < 3) continue;
      const cx = z.points.reduce((a, p) => a + p[0], 0) / z.points.length;
      const cy = z.points.reduce((a, p) => a + p[1], 0) / z.points.length;
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      const w = ctx.measureText(z.name).width + 8;
      ctx.fillRect(px(cx) - w / 2, py(cy) - 8, w, 16);
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      ctx.fillText(z.name, px(cx), py(cy));
    }
  }

  // From the map's file: spawn rooms faintly in their team's colour, the
  // payload track, each point's capture zone in its owner's colour.
  const pts = pointsAt(r.points, tick);
  if (s.geo) {
    for (const sp of s.geo.spawns) {
      const [x0, y0, x1, y1] = sp.area;
      ctx.fillStyle = sp.team === 2 ? "rgba(224,71,60,0.12)" : sp.team === 3 ? "rgba(61,142,230,0.12)" : "rgba(255,255,255,0.05)";
      ctx.fillRect(px(x0), py(y1), (x1 - x0) * scale, (y1 - y0) * scale);
    }
    if (s.geo.track.length > 1) {
      ctx.beginPath();
      s.geo.track.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(px(x), py(y)) : ctx.lineTo(px(x), py(y))));
      ctx.strokeStyle = "rgba(243,224,138,0.35)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const gp of s.geo.points) {
      const p = pts.find((x) => x.cp === gp.index);
      const owner = p ? p.owner : gp.defaultOwner;
      const fill = owner === 2 ? "rgba(224,71,60,0.32)" : owner === 3 ? "rgba(61,142,230,0.34)" : "rgba(255,255,255,0.12)";
      if (gp.area) {
        const [x0, y0, x1, y1] = gp.area;
        ctx.fillStyle = fill;
        ctx.fillRect(px(x0), py(y1), (x1 - x0) * scale, (y1 - y0) * scale);
        ctx.strokeStyle = "rgba(255,255,255,0.7)";
        ctx.lineWidth = 1.5;
        ctx.strokeRect(px(x0), py(y1), (x1 - x0) * scale, (y1 - y0) * scale);
      }
      const x = px(gp.x);
      const y = py(gp.y);
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fillStyle = owner === 2 ? "#b8433b" : owner === 3 ? "#3e6a8e" : "#5a5f66";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      if (s.geo.points.length > 1) {
        ctx.font = "700 10px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#fff";
        ctx.fillText(String(s.geo.points.indexOf(gp) + 1), x, y + 0.5);
      }
      if (p && p.capping) {
        const prog = capProgress(p, tick, rate);
        ctx.beginPath();
        ctx.arc(x, y, 15, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
        ctx.strokeStyle = teamColour(p.capping);
        ctx.lineWidth = 5;
        ctx.stroke();
      }
      if (p?.blocked && tick - p.tick < rate * 2) {
        ctx.beginPath();
        ctx.arc(x, y, 20, 0, Math.PI * 2);
        ctx.strokeStyle = "#f3e08a";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }
  // Without the file: each point where the players capping it stood.
  for (const spot of s.geo && s.geo.points.length > 0 ? [] : r.pointSpots) {
    const p = pts.find((x) => x.cp === spot.cp);
    const x = px(spot.x);
    const y = py(spot.y);
    const R = Math.max(18, 150 * scale);
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.fillStyle = p?.owner === 2 ? "rgba(224,71,60,0.35)" : p?.owner === 3 ? "rgba(61,142,230,0.38)" : "rgba(255,255,255,0.14)";
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(0,0,0,0.55)";
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.stroke();
    ctx.font = "700 10px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff";
    if (R >= 30) ctx.fillText(r.pointSpots.length > 1 ? String(spot.cp + 1) : "POINT", x, y);
    else if (r.pointSpots.length > 1) ctx.fillText(String(spot.cp + 1), x, y);
    if (p && p.capping) {
      const prog = capProgress(p, tick, rate);
      ctx.beginPath();
      ctx.arc(x, y, R + 4, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
      ctx.strokeStyle = teamColour(p.capping);
      ctx.lineWidth = 6;
      ctx.stroke();
    }
    if (p?.blocked && tick - p.tick < rate * 2) {
      ctx.beginPath();
      ctx.arc(x, y, R + 6, 0, Math.PI * 2);
      ctx.strokeStyle = "#f3e08a";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Buildings and the cart.
  const objs = r.objects[fi] ?? [];
  {
    const teles = new Map<number, Array<[number, number]>>();
    for (let o = 0; o + 7 < objs.length; o += 8) {
      const [kind, wx, wy, team, level, health, flags, builder] = objs.slice(o, o + 8);
      const x = px(wx);
      const y = py(wy);
      const c = teamColour(team);
      if (kind === 4) {
        if (!/^plr?_/.test(s.map)) continue;
        ctx.beginPath();
        ctx.arc(x, y, 11, 0, Math.PI * 2);
        ctx.fillStyle = "#2a3a4a";
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = BLU;
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.font = "700 9px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("CART", x, y);
        continue;
      }
      if (!layers.buildings) continue;
      if (kind === 3) {
        const list = teles.get(builder) ?? [];
        list.push([x, y]);
        teles.set(builder, list);
      }
      if (kind === 1 && !(flags & 1)) {
        ctx.beginPath();
        ctx.arc(x, y, SENTRY_RANGE * scale, 0, Math.PI * 2);
        ctx.fillStyle = team === 2 ? "rgba(224,71,60,0.05)" : "rgba(61,142,230,0.05)";
        ctx.fill();
        ctx.setLineDash([6, 5]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = team === 2 ? "rgba(224,71,60,0.45)" : "rgba(61,142,230,0.45)";
        ctx.stroke();
        ctx.setLineDash([]);
      }
      const S = kind === 1 ? 11 : 9;
      // TF2's own HUD icon in the team's colour; a plain tile if it did not load.
      const name = kind === 1 ? "sentry" : kind === 2 ? "dispenser" : flags & 4 ? "entrance" : flags & 8 ? "exit" : "teleporter";
      const iconH = kind === 1 ? 24 : kind === 2 ? 20 : 15;
      const drawn = drawIcon(ctx, s.buildIcons, name, [x, y], iconH, c, flags & 1 ? 0.5 : 1);
      if (!drawn) {
        ctx.fillStyle = "rgba(14,16,18,0.9)";
        ctx.strokeStyle = c;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x - S, y - S, S * 2, S * 2, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.font = "700 10px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(kind === 1 ? "S" : kind === 2 ? "D" : "T", x, y + 0.5);
      }
      // The level as a small chip beside it; nothing for a teleporter pair.
      if (level > 0 && kind !== 3) {
        ctx.font = "700 9px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "rgba(14,16,18,0.85)";
        ctx.beginPath();
        ctx.arc(x + S + 2, y + S - 2, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.fillText(String(level), x + S + 2, y + S - 1.5);
      }
      const maxHp = [150, 150, 180, 216][level] ?? 216;
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillRect(x - S, y + S + 3, S * 2, 3);
      ctx.fillStyle = health / maxHp > 0.5 ? "#6fcf7f" : "#e8c547";
      ctx.fillRect(x - S, y + S + 3, S * 2 * Math.min(1, health / maxHp), 3);
      if (flags & 2) {
        ctx.beginPath();
        ctx.arc(x + S, y - S, 5, 0, Math.PI * 2);
        ctx.fillStyle = "#e8c547";
        ctx.fill();
      }
    }
    for (const list of teles.values()) {
      if (list.length !== 2) continue;
      ctx.setLineDash([2, 6]);
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(list[0][0], list[0][1]);
      ctx.lineTo(list[1][0], list[1][1]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  const players = demo.players.filter((p) => !s.hidden.has(p.slot));
  const dots = demo.players.map((p) => dotAt(r, p.slot, f));

  // Trails: the last two and a half seconds of everyone alive, faint.
  if (layers.trails) {
    const back = Math.round(2.5 * (rate / r.step));
    for (const p of players) {
      const d = dots[p.slot];
      if (!d.alive || !d.cls) continue;
      ctx.beginPath();
      let started = false;
      for (let k = Math.max(0, fi - back); k <= fi; k++) {
        const o = p.slot * PER;
        const fr = r.frames[k];
        if ((fr[o + 3] & 1) !== 1) {
          started = false;
          continue;
        }
        if (!started) ctx.moveTo(px(fr[o]), py(fr[o + 1]));
        else ctx.lineTo(px(fr[o]), py(fr[o + 1]));
        started = true;
      }
      ctx.strokeStyle = d.team === 2 ? "rgba(240,96,84,0.2)" : "rgba(90,165,245,0.2)";
      ctx.lineWidth = 2.5;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
  }

  // Heal beams.
  if (layers.beams) {
    for (const p of players) {
      const d = dots[p.slot];
      if (!d.alive || d.cls !== 5 || d.healing < 0 || d.healing >= dots.length || s.hidden.has(d.healing)) continue;
      const t = dots[d.healing];
      if (!t.alive) continue;
      ctx.beginPath();
      ctx.moveTo(px(d.x), py(d.y));
      ctx.lineTo(px(t.x), py(t.y));
      ctx.strokeStyle = d.team === 2 ? "rgba(255,110,95,0.55)" : "rgba(110,170,255,0.6)";
      ctx.lineWidth = d.ubered ? 5 : 3;
      ctx.stroke();
    }
  }

  // Sightlines: each Sniper's aim, as a long faint cone.
  if (layers.sightlines) {
    for (const p of players) {
      const d = dots[p.slot];
      if (!d.alive || d.cls !== 2) continue;
      const a = (-d.yaw * Math.PI) / 180;
      const len = 3000 * scale;
      ctx.beginPath();
      ctx.moveTo(px(d.x), py(d.y));
      ctx.lineTo(px(d.x) + Math.cos(a - 0.05) * len, py(d.y) + Math.sin(a - 0.05) * len);
      ctx.lineTo(px(d.x) + Math.cos(a + 0.05) * len, py(d.y) + Math.sin(a + 0.05) * len);
      ctx.closePath();
      ctx.fillStyle = "rgba(243,224,138,0.10)";
      ctx.fill();
      // The exact aim: a thin faint line down the middle of the cone.
      ctx.beginPath();
      ctx.moveTo(px(d.x), py(d.y));
      ctx.lineTo(px(d.x) + Math.cos(a) * len, py(d.y) + Math.sin(a) * len);
      ctx.strokeStyle = "rgba(243,224,138,0.35)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // Hits: a line from shooter to victim for half a second, the damage for one.
  if (layers.hits) {
    ctx.font = "700 12px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    for (const h of r.hurts) {
      const age = (tick - h[0]) / rate;
      if (age < 0) break;
      if (age > 1) continue;
      if (s.hidden.has(h[2]) || (h[1] >= 0 && s.hidden.has(h[1]))) continue;
      const v = dotAt(r, h[2], frameOfTick(r, h[0]));
      const x = px(v.x);
      const y = py(v.y);
      const hot = h[4] & 4 ? "#f3e08a" : h[4] & 1 ? "#ff8a5c" : "#ffe7a8";
      if (h[1] >= 0 && age < 0.5) {
        const a = dotAt(r, h[1], frameOfTick(r, h[0]));
        ctx.globalAlpha = 1 - age * 2;
        ctx.beginPath();
        ctx.moveTo(px(a.x), py(a.y));
        ctx.lineTo(x, y);
        ctx.strokeStyle = hot;
        ctx.lineWidth = h[4] & 4 ? 2 : 1.2;
        ctx.stroke();
      }
      ctx.globalAlpha = Math.max(0, 1 - age);
      ctx.fillStyle = hot;
      ctx.fillText(`−${h[3]}${h[4] & 4 ? " HS" : ""}`, x + 14, y - 12 - age * 18);
      ctx.globalAlpha = 1;
    }
  }

  // Projectiles in flight: where each is now on its path, a short trail
  // behind it, and a burst where it ended.
  if (layers.shots) {
    const look = (what: string, team: number) => {
      if (what === "rocket") return { c: "#ffb27a", r: 3.5 };
      if (what === "sticky") return { c: team === 2 ? "#ff8a80" : "#8fbfff", r: 3 };
      if (what === "pipe") return { c: team === 2 ? "#ff6f61" : "#6fa8ff", r: 3.5 };
      if (what === "arrow" || what === "bolt") return { c: "#f3e08a", r: 2.5 };
      if (what === "flare") return { c: "#ffd04a", r: 3 };
      return { c: "#e6e3de", r: 2.5 };
    };
    for (const sh of r.shots) {
      const P = sh.path;
      if (P.length === 0 || P[0][0] > tick) continue;
      const end = P[P.length - 1][0];
      const L = look(sh.what, sh.team);
      if (tick > end) {
        // The burst: a third of a second where it ended.
        const age = (tick - end) / rate;
        if (sh.ended && age < 0.35 && sh.what !== "arrow" && sh.what !== "bolt") {
          ctx.globalAlpha = 1 - age / 0.35;
          ctx.beginPath();
          ctx.arc(px(P[P.length - 1][1]), py(P[P.length - 1][2]), 6 + age * 60, 0, Math.PI * 2);
          ctx.strokeStyle = L.c;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
        continue;
      }
      // Where it is now, between the two points round this tick.
      let i = 0;
      while (i + 1 < P.length && P[i + 1][0] <= tick) i++;
      const a = P[i];
      const b = P[Math.min(P.length - 1, i + 1)];
      const k = b[0] > a[0] ? (tick - a[0]) / (b[0] - a[0]) : 0;
      const x = px(a[1] + (b[1] - a[1]) * k);
      const y = py(a[2] + (b[2] - a[2]) * k);
      // The trail: a quarter of a second of its path.
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let j = i; j >= 0 && tick - P[j][0] < rate * 0.25; j--) ctx.lineTo(px(P[j][1]), py(P[j][2]));
      ctx.strokeStyle = L.c;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(x, y, L.r, 0, Math.PI * 2);
      ctx.fillStyle = L.c;
      ctx.fill();
    }
  }

  // Kills in the last four seconds, where the victim fell.
  for (const [kt, , victim] of r.kills) {
    const age = (tick - kt) / rate;
    if (age < 0) break;
    if (age > 4) continue;
    const dv = dotAt(r, victim, Math.max(0, frameOfTick(r, kt) - 0.5));
    const x = px(dv.x);
    const y = py(dv.y);
    ctx.globalAlpha = 1 - age / 4;
    ctx.strokeStyle = "#d6763a";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 7, y - 7);
    ctx.lineTo(x + 7, y + 7);
    ctx.moveTo(x + 7, y - 7);
    ctx.lineTo(x - 7, y + 7);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Players, yours and the selected one last, on top.
  const spots: Spot[] = [];
  const order = [...players].sort((a, b) => Number(a.slot === s.selected || a.accountId === s.me) - Number(b.slot === s.selected || b.accountId === s.me));
  for (const p of order) {
    const d = dots[p.slot];
    if (!d.alive || d.cls === 0) continue;
    const x = px(d.x);
    const y = py(d.y);
    const colour = teamColour(d.team);
    const mine = p.accountId !== null && p.accountId === s.me;
    const sel = s.selected === p.slot;
    const R = sel || mine ? 15 : 12;
    ctx.globalAlpha = d.cloaked ? 0.35 : 1;
    if (layers.facing) {
      const a = (-d.yaw * Math.PI) / 180;
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(a) * (R + 11), y + Math.sin(a) * (R + 11));
      ctx.lineTo(x + Math.cos(a + 0.5) * (R + 1), y + Math.sin(a + 0.5) * (R + 1));
      ctx.lineTo(x + Math.cos(a - 0.5) * (R + 1), y + Math.sin(a - 0.5) * (R + 1));
      ctx.closePath();
      ctx.fill();
    }
    if (d.ubered) {
      ctx.beginPath();
      ctx.arc(x, y, R + 9, 0, Math.PI * 2);
      ctx.fillStyle = d.team === 2 ? "rgba(255,90,80,0.45)" : "rgba(90,160,255,0.45)";
      ctx.fill();
    }
    if (layers.health) {
      const max = d.maxHealth || 150;
      ctx.beginPath();
      ctx.arc(x, y, R + 4, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(0,0,0,0.6)";
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, R + 4, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, d.health / max));
      ctx.strokeStyle = healthColour(d);
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, R, 0, Math.PI * 2);
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = d.disguised ? "#f3e08a" : "rgba(0,0,0,0.75)";
    ctx.stroke();
    const icon = s.icons[d.cls];
    if (icon?.complete && icon.naturalWidth > 0) {
      const z = R * 1.6;
      ctx.drawImage(icon, x - z / 2, y - z / 2, z, z);
    }
    if (d.cls === 5 && d.charge > 0) {
      ctx.strokeStyle = d.charge >= 100 ? "#ffd84a" : "rgba(255,216,74,0.6)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, R + 9, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * Math.min(100, d.charge)) / 100);
      ctx.stroke();
    }
    // A Sniper's scope: a ring while scoped, filling as the shot charges, and
    // a short fade after he unscopes.
    if (d.cls === 2) {
      const sc = scopeAt(r, p.slot, f, rate);
      if (sc) {
        const full = sc.charge >= 1;
        ctx.save();
        ctx.globalAlpha *= sc.fade;
        ctx.beginPath();
        ctx.arc(x, y, R + 9, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255,255,255,0.18)";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, R + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sc.charge);
        ctx.strokeStyle = full ? "#ffd84a" : "rgba(255,216,74,0.75)";
        ctx.lineWidth = 3;
        ctx.stroke();
        if (sc.scoped) {
          // Crosshair ticks on the ring while scoped.
          ctx.strokeStyle = full ? "#ffd84a" : "rgba(255,255,255,0.7)";
          ctx.lineWidth = 1.5;
          for (let q = 0; q < 4; q++) {
            const a = (q * Math.PI) / 2;
            ctx.beginPath();
            ctx.moveTo(x + Math.cos(a) * (R + 6), y + Math.sin(a) * (R + 6));
            ctx.lineTo(x + Math.cos(a) * (R + 12), y + Math.sin(a) * (R + 12));
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }
    if (mine || sel) {
      ctx.beginPath();
      ctx.arc(x, y, R + 13, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = sel ? "#3cc4b1" : "#ffffff";
      ctx.stroke();
      ctx.font = "600 12px sans-serif";
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(p.name, x, y - R - 15);
    }
    ctx.globalAlpha = 1;
    spots.push({ slot: p.slot, x, y, r: R });
  }

  // Drawings kept at this moment: shown for five seconds around it.
  if (layers.drawings) {
    for (const m of s.marks) {
      if (Math.abs(tick - m.tick) / rate > 5) continue;
      ctx.strokeStyle = "#f3e08a";
      ctx.fillStyle = "#f3e08a";
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      const P = m.points.map(([x, y]) => [px(x), py(y)] as [number, number]);
      if (m.kind === "circle" && P.length >= 2) {
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.ellipse((P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2, Math.abs(P[1][0] - P[0][0]) / 2 || 1, Math.abs(P[1][1] - P[0][1]) / 2 || 1, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (m.kind === "note" && P.length) {
        ctx.font = "600 12px sans-serif";
        const w = Math.min(240, ctx.measureText(m.text ?? "").width + 16);
        ctx.fillRect(P[0][0], P[0][1], w, 24);
        ctx.fillStyle = "#1a1710";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(m.text ?? "", P[0][0] + 8, P[0][1] + 12, w - 16);
      } else if (P.length >= 2) {
        ctx.beginPath();
        ctx.moveTo(P[0][0], P[0][1]);
        for (const q of P.slice(1)) ctx.lineTo(q[0], q[1]);
        ctx.stroke();
        if (m.kind === "arrow") {
          const [a, b] = [P[P.length - 2], P[P.length - 1]];
          const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
          ctx.beginPath();
          ctx.moveTo(b[0], b[1]);
          ctx.lineTo(b[0] - Math.cos(ang - 0.45) * 16, b[1] - Math.sin(ang - 0.45) * 16);
          ctx.lineTo(b[0] - Math.cos(ang + 0.45) * 16, b[1] - Math.sin(ang + 0.45) * 16);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  }
  return spots;
}
