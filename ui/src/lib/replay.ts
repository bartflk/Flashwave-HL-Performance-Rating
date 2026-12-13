// The round replay's reading of a round (Flashy, 13 Dec 2026: health,
// buildings, hits, points, a scoreboard, a free camera). Pure functions over
// `ReplayRound`, kept apart from drawing so they can be tested.

import type { ReplayDemo, ReplayPoint, ReplayRound } from "../api/types";

/** Numbers per player per frame (see `fun.rs` `REPLAY_PER`). */
export const PER = 9;

/** tf_demo_parser's class numbers to the emblems in public/classes. */
export const CLASS_ICON = ["", "scout", "sniper", "soldier", "demoman", "medic", "heavy", "pyro", "spy", "engineer"];
/** The order TF2's scoreboard lists classes in. */
export const CLASS_ORDER = [1, 3, 7, 4, 6, 9, 5, 2, 8];

export interface Dot {
  x: number;
  y: number;
  yaw: number;
  alive: boolean;
  team: number;
  cls: number;
  ubered: boolean;
  cloaked: boolean;
  disguised: boolean;
  health: number;
  maxHealth: number;
  charge: number;
  /** Slot being healed, or -1. */
  healing: number;
  ping: number;
}

const clampFrame = (r: ReplayRound, f: number) => Math.max(0, Math.min(r.frames.length - 1, f));

/** One player at fractional frame `f`, moved smoothly between frames. */
export function dotAt(r: ReplayRound, slot: number, f: number): Dot {
  const i = Math.floor(clampFrame(r, f));
  const j = Math.min(r.frames.length - 1, i + 1);
  const a = r.frames[i];
  const b = r.frames[j];
  const k = clampFrame(r, f) - i;
  const o = slot * PER;
  const state = a[o + 3];
  const alive = (state & 1) === 1;
  const nextAlive = (b[o + 3] & 1) === 1;
  // Between two live frames: drawn in between. A respawn jumps.
  const lerp = alive && nextAlive && Math.hypot(b[o] - a[o], b[o + 1] - a[o + 1]) < 600;
  let yaw = a[o + 2];
  if (lerp) {
    let d = b[o + 2] - a[o + 2];
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    yaw = a[o + 2] + d * k;
  }
  return {
    x: lerp ? a[o] + (b[o] - a[o]) * k : a[o],
    y: lerp ? a[o + 1] + (b[o + 1] - a[o + 1]) * k : a[o + 1],
    yaw,
    alive,
    team: ((state >> 1) & 3) + 1,
    cls: (state >> 3) & 15,
    ubered: ((state >> 7) & 1) === 1,
    cloaked: ((state >> 8) & 1) === 1,
    disguised: ((state >> 9) & 1) === 1,
    health: a[o + 4],
    charge: a[o + 5],
    maxHealth: a[o + 6] || 0,
    healing: (a[o + 7] ?? 0) - 1,
    ping: a[o + 8] ?? 0,
  };
}

/** Seconds a Sniper Rifle takes to charge fully from the moment of scoping. */
export const SCOPE_FULL = 3.3;
/** Seconds the charge stays shown, fading, after unscoping. */
export const SCOPE_FADE = 0.6;

const scopedAt = (r: ReplayRound, slot: number, i: number) => i >= 0 && i < r.frames.length && ((r.frames[i][slot * PER + 3] >> 10) & 1) === 1;

/**
 * A Sniper's scope at fractional frame `f`: whether he is scoped and how far
 * the charge has come (0 to 1). STV demos do not carry the rifle's charge, so
 * it is counted from the moment he scoped; a hit he lands starts it again, as
 * the shot does in the game. Just after unscoping, the charge he had is
 * returned with `fade` running from 1 down to 0. Null when neither.
 */
export function scopeAt(r: ReplayRound, slot: number, f: number, rate: number): { scoped: boolean; charge: number; fade: number } | null {
  const fc = clampFrame(r, f);
  const i = Math.floor(fc);
  const perFrame = r.step / rate;
  const charge = (end: number, endFrac: number) => {
    let a = end;
    while (scopedAt(r, slot, a - 1)) a--;
    const startTick = tickOfFrame(r, a);
    const endTick = tickOfFrame(r, end + endFrac);
    let from = startTick;
    for (const h of r.hurts) if (h[1] === slot && h[0] > from && h[0] <= endTick) from = h[0];
    return Math.max(0, Math.min(1, (endTick - from) / rate / SCOPE_FULL));
  };
  if (scopedAt(r, slot, i)) return { scoped: true, charge: charge(i, fc - i), fade: 1 };
  // Unscoped: shown fading for a moment after the last scoped frame.
  const back = Math.ceil(SCOPE_FADE / perFrame);
  for (let k = i - 1; k >= Math.max(0, i - back); k--) {
    if (!scopedAt(r, slot, k)) continue;
    const since = (fc - (k + 1)) * perFrame;
    if (since > SCOPE_FADE) return null;
    return { scoped: false, charge: charge(k, 1), fade: 1 - since / SCOPE_FADE };
  }
  return null;
}

export const frameOfTick = (r: ReplayRound, tick: number) => (tick - r.from) / r.step;
export const tickOfFrame = (r: ReplayRound, f: number) => r.from + f * r.step;

/** Each slot's team and class over the round: the ones it played longest. */
export function rosterOf(r: ReplayRound, players: number): Array<{ team: number; cls: number }> {
  const out: Array<{ team: number; cls: number }> = [];
  for (let s = 0; s < players; s++) {
    const seen = new Map<string, number>();
    for (let f = 0; f < r.frames.length; f += 4) {
      const st = r.frames[f][s * PER + 3];
      const cls = (st >> 3) & 15;
      if (!cls) continue;
      const key = `${((st >> 1) & 3) + 1}-${cls}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
    let best = "0-0";
    let n = 0;
    for (const [k, v] of seen) if (v > n) [best, n] = [k, v];
    const [team, cls] = best.split("-").map(Number);
    out.push({ team: team === 2 || team === 3 ? team : 0, cls });
  }
  return out;
}

/** Seconds until a dead player is alive again, or null when alive or never. */
export function respawnIn(r: ReplayRound, slot: number, f: number, fps: number): number | null {
  const i = Math.floor(clampFrame(r, f));
  if ((r.frames[i][slot * PER + 3] & 1) === 1) return null;
  for (let j = i + 1; j < r.frames.length; j++) if ((r.frames[j][slot * PER + 3] & 1) === 1) return Math.max(0, Math.ceil((j - f) / fps));
  return null;
}

/** Kills, deaths, assists, damage and healing per slot up to tick `tick`. */
export function statsUpTo(r: ReplayRound, players: number, tick: number): Array<[number, number, number, number, number]> {
  const out = Array.from({ length: players }, () => [0, 0, 0, 0, 0] as [number, number, number, number, number]);
  for (const k of r.feed) {
    if (k.tick > tick) break;
    if (k.victim < players) out[k.victim][1]++;
    if (k.killer >= 0 && k.killer < players) out[k.killer][0]++;
    if (k.assister >= 0 && k.assister < players && k.assister !== k.victim) out[k.assister][2]++;
  }
  for (const h of r.hurts) {
    if (h[0] > tick) break;
    if (h[1] >= 0 && h[1] < players) out[h[1]][3] += h[3];
  }
  const f = frameOfTick(r, tick);
  for (const h of r.heals) {
    if (h[0] > f) break;
    if (h[1] < players) out[h[1]][4] += h[2];
  }
  return out;
}

/** The same summed over the rounds before `round`. */
export function statsBefore(demo: ReplayDemo, round: number, players: number): Array<[number, number, number, number, number]> {
  const out = Array.from({ length: players }, () => [0, 0, 0, 0, 0] as [number, number, number, number, number]);
  for (const rd of demo.rounds) {
    if (rd.n >= round || !rd.totals) continue;
    rd.totals.forEach((t, s) => {
      if (s < players) for (let i = 0; i < 5; i++) out[s][i] += t[i];
    });
  }
  return out;
}

/** This life: the frame the player last came alive, and their kills and damage since. */
export function thisLife(r: ReplayRound, slot: number, f: number): { since: number; kills: number; damage: number } {
  let born = Math.floor(clampFrame(r, f));
  while (born > 0 && (r.frames[born - 1][slot * PER + 3] & 1) === 1) born--;
  const from = tickOfFrame(r, born);
  const to = tickOfFrame(r, f);
  let kills = 0;
  let damage = 0;
  for (const k of r.feed) if (k.tick >= from && k.tick <= to && k.killer === slot) kills++;
  for (const h of r.hurts) if (h[0] >= from && h[0] <= to && h[1] === slot) damage += h[3];
  return { since: born, kills, damage };
}

/** Each point's state at `tick`: its last change at or before then. */
export function pointsAt(points: ReplayPoint[], tick: number): ReplayPoint[] {
  const now = new Map<number, ReplayPoint>();
  for (const p of points) {
    if (p.tick > tick) break;
    now.set(p.cp, p);
  }
  return [...now.values()].sort((a, b) => a.cp - b.cp);
}

/** How far a capture has got, 0 to 1, estimated from its start and cap time:
 *  the demo carries the start, not the progress. */
export function capProgress(p: ReplayPoint, tick: number, tickRate: number): number {
  if (!p.capping || p.capTime <= 0) return 0;
  const secs = (tick - p.tick) / tickRate;
  // More cappers take it faster, as in TF2 (up to about twice as fast).
  const rate = 1 + Math.min(1, Math.max(0, p.cappers - 1) * 0.5);
  return Math.max(0, Math.min(0.99, (secs * rate) / p.capTime));
}

/** KOTH: each team's clock at `tick`, three minutes counted down while it owns the point. */
export function kothClocks(points: ReplayPoint[], from: number, tick: number, tickRate: number, start = 180): { red: number; blu: number } {
  let owner = 0;
  let since = from;
  const owned = { 2: 0, 3: 0 } as Record<number, number>;
  for (const p of points) {
    if (p.tick > tick) break;
    if (p.owner !== owner) {
      if (owner === 2 || owner === 3) owned[owner] += p.tick - since;
      owner = p.owner;
      since = p.tick;
    }
  }
  if (owner === 2 || owner === 3) owned[owner] += tick - since;
  return { red: Math.max(0, start - owned[2] / tickRate), blu: Math.max(0, start - owned[3] / tickRate) };
}

/** Players alive per team at each frame: `[red, blu]`. */
export function aliveCounts(r: ReplayRound, players: number): Array<[number, number]> {
  return r.frames.map((fr) => {
    let red = 0;
    let blu = 0;
    for (let s = 0; s < players; s++) {
      const st = fr[s * PER + 3];
      if ((st & 1) !== 1 || !((st >> 3) & 15)) continue;
      if (((st >> 1) & 3) + 1 === 2) red++;
      else blu++;
    }
    return [red, blu];
  });
}

/** Übers: the frame each Medic's charge was popped, and the team. */
export function ubersOf(r: ReplayRound, players: number): Array<{ frame: number; team: number; slot: number }> {
  const out: Array<{ frame: number; team: number; slot: number }> = [];
  for (let s = 0; s < players; s++) {
    let was = false;
    for (let f = 0; f < r.frames.length; f++) {
      const o = s * PER;
      const st = r.frames[f][o + 3];
      const medic = ((st >> 3) & 15) === 5;
      const full = medic && r.frames[f][o + 5] >= 100;
      if (was && medic && r.frames[f][o + 5] < 100 && (st & 1) === 1) out.push({ frame: f, team: ((st >> 1) & 3) + 1, slot: s });
      was = full;
    }
  }
  return out.sort((a, b) => a.frame - b.frame);
}

/** A weapon's log name as a word: `tf_projectile_rocket` → rocket. */
export function weaponName(w: string): string {
  const s = w.replace(/^tf_projectile_/, "").replace(/^tf_weapon_/, "");
  const known: Record<string, string> = {
    sniperrifle: "rifle",
    scattergun: "scattergun",
    minigun: "minigun",
    knife: "knife",
    obj_sentrygun: "sentry",
    obj_sentrygun2: "sentry",
    obj_sentrygun3: "sentry",
    obj_minisentry: "mini-sentry",
    pipe: "pipe",
    pipe_remote: "sticky",
    flamethrower: "flames",
    world: "fall",
  };
  return known[s] ?? s.replace(/_/g, " ");
}

export const clock = (secs: number) => `${Math.floor(Math.max(0, secs) / 60)}:${String(Math.floor(Math.max(0, secs) % 60)).padStart(2, "0")}`;
