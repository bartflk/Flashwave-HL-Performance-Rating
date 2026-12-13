/**
 * The fun features' arithmetic (PLAN.md Q88-Q103): personal records, streaks,
 * achievements, goals, the map pool, Wrapped, a match's highlights and the
 * export. Pure functions over the games the app already holds, so each is
 * tested in test/fun.test.ts and drawn by components/fun/.
 */
import type { Analysis, ComponentSummary, Duel, FunGame, Jump, PeriodMate } from "../api/types";
import { k } from "./i18n";

/** A per-minute number or a rating needs this much of the game: a five
 *  minute stint can rate 3.00. */
export const MIN_TIME_S = 10 * 60;

/** The class (Highlander) or role (6v6) a game counts under. */
export const slotOf = (g: FunGame): string | null => (g.sixes ? g.role : g.class);

// ---- Records (Q90) ------------------------------------------------------------

export type RecordKey = "rating" | "kills" | "dpm" | "kd" | "streak" | "airshots" | "headshots" | "backstabs" | "damage" | "heal";

export interface RecordDef {
  key: RecordKey;
  label: string;
  /** The game's value, or null where it does not count. */
  of: (g: FunGame) => number | null;
  /** Only for these classes; every class when missing. */
  classes?: string[];
  decimals: number;
}

const perMin = (v: number, g: FunGame) => (g.timeS >= MIN_TIME_S ? (v * 60) / g.timeS : null);

export const RECORDS: RecordDef[] = [
  { key: "rating", label: k("Best rating"), of: (g) => (g.timeS >= MIN_TIME_S ? g.rating : null), decimals: 2 },
  { key: "kills", label: k("Most kills"), of: (g) => g.kills, decimals: 0 },
  { key: "dpm", label: k("Highest DPM"), of: (g) => perMin(g.dmg, g), decimals: 0 },
  { key: "damage", label: k("Most damage"), of: (g) => g.dmg, decimals: 0 },
  { key: "kd", label: k("Best K/D"), of: (g) => (g.timeS >= MIN_TIME_S && g.kills >= 5 ? g.kills / Math.max(1, g.deaths) : null), decimals: 2 },
  { key: "streak", label: k("Longest killstreak"), of: (g) => g.longestStreak, decimals: 0 },
  { key: "airshots", label: k("Most airshots"), of: (g) => g.airshots, classes: ["soldier", "demoman"], decimals: 0 },
  { key: "headshots", label: k("Most headshots"), of: (g) => g.headshots, classes: ["sniper"], decimals: 0 },
  { key: "backstabs", label: k("Most backstabs"), of: (g) => g.backstabs, classes: ["spy"], decimals: 0 },
  { key: "heal", label: k("Most healing"), of: (g) => g.heal, classes: ["medic"], decimals: 0 },
];

export interface PersonalRecord {
  def: RecordDef;
  value: number;
  game: FunGame;
}

/** Whether `def` applies to `slot` (a 6v6 role reads as its class). */
function applies(def: RecordDef, slot: string | null): boolean {
  if (!def.classes) return true;
  const cls = slot === null ? null : slotClass(slot);
  return cls === null || def.classes.includes(cls);
}

/** A 6v6 role's class: "pocket" is a Soldier, "flank" a Scout. */
export function slotClass(slot: string): string {
  const s = slot.toLowerCase();
  if (s.includes("soldier") || s === "pocket" || s === "roamer") return "soldier";
  if (s.includes("scout") || s === "flank") return "scout";
  if (s.startsWith("off:")) return s.slice(4);
  return s;
}

/** Your best game on each record, in one class or role (`null`: every game). */
export function records(games: FunGame[], slot: string | null): PersonalRecord[] {
  const pool = slot === null ? games : games.filter((g) => slotOf(g) === slot);
  const out: PersonalRecord[] = [];
  for (const def of RECORDS) {
    if (!applies(def, slot)) continue;
    let best: PersonalRecord | null = null;
    for (const g of pool) {
      if (def.classes && !def.classes.includes(slotClass(slotOf(g) ?? ""))) continue;
      const v = def.of(g);
      if (v === null || v <= 0) continue;
      // The first to reach it keeps it: a tie is not a new record.
      if (!best || v > best.value) best = { def, value: v, game: g };
    }
    if (best) out.push(best);
  }
  return out;
}

export interface NewBest {
  record: PersonalRecord;
  slot: string;
  /** The record it beat. */
  previous: number;
}

/**
 * Records set by games played at or after `since`, on a class or role you had
 * already played before: a first game is not a "new best". The best of them
 * first, by how far each beat the old one.
 */
export function newBests(games: FunGame[], since: number): NewBest[] {
  const out: NewBest[] = [];
  const slots = new Set(games.map(slotOf).filter((s): s is string => s !== null));
  for (const slot of slots) {
    const before = games.filter((g) => g.playedAt < since && slotOf(g) === slot);
    if (before.length === 0) continue;
    const old = new Map(records(before, slot).map((r) => [r.def.key, r.value]));
    for (const r of records(games, slot)) {
      const prev = old.get(r.def.key);
      if (r.game.playedAt >= since && prev !== undefined && r.value > prev) out.push({ record: r, slot, previous: prev });
    }
  }
  return out.sort((a, b) => b.record.value / b.previous - a.record.value / a.previous);
}

// ---- Streaks (Q98) --------------------------------------------------------------

export interface Streak {
  current: number;
  best: number;
  /** When the best run ended. */
  bestEnded: number | null;
}

/** Runs of games that pass `test`, oldest first; a game it says nothing about
 *  (`null`) is skipped rather than breaking the run. */
export function streak(games: FunGame[], test: (g: FunGame) => boolean | null): Streak {
  let run = 0;
  let best = 0;
  let bestEnded: number | null = null;
  for (const g of [...games].sort((a, b) => a.playedAt - b.playedAt)) {
    const ok = test(g);
    if (ok === null) continue;
    run = ok ? run + 1 : 0;
    if (run > best) {
      best = run;
      bestEnded = g.playedAt;
    }
  }
  return { current: run, best, bestEnded };
}

/** Games rated 1.00 or better in a row. */
export const ratingStreak = (games: FunGame[]) => streak(games, (g) => (g.rating === null || g.timeS < MIN_TIME_S ? null : g.rating >= 1));
/** Wins in a row; a draw is skipped. */
export const winStreak = (games: FunGame[]) => streak(games, (g) => g.won);

// ---- Achievements (Q97) -------------------------------------------------------------

export interface AchievementDef {
  id: string;
  name: string;
  how: string;
  /** Where you stand, towards `target`. */
  progress: (games: FunGame[]) => number;
  target: number;
  /** Bronze, silver or gold: how rare it is. */
  tier: 1 | 2 | 3;
}

const sum = (games: FunGame[], f: (g: FunGame) => number) => games.reduce((s, g) => s + f(g), 0);
const rated = (games: FunGame[]) => games.filter((g) => g.rating !== null && g.timeS >= MIN_TIME_S);
const HL_CLASSES = ["scout", "soldier", "pyro", "demoman", "heavyweapons", "engineer", "medic", "sniper", "spy"];

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "century", name: k("Century"), how: k("Play 100 matches"), progress: (g) => g.length, target: 100, tier: 1 },
  { id: "veteran", name: k("Veteran"), how: k("Play 500 matches"), progress: (g) => g.length, target: 500, tier: 2 },
  { id: "lifer", name: k("Lifer"), how: k("Play 1,000 matches"), progress: (g) => g.length, target: 1000, tier: 3 },
  { id: "official", name: k("Official business"), how: k("Play 50 officials"), progress: (g) => g.filter((x) => x.kind === "official").length, target: 50, tier: 2 },
  { id: "standout", name: k("Standout"), how: k("Rate 1.50 or better in a match"), progress: (g) => Math.max(0, ...rated(g).map((x) => x.rating ?? 0)), target: 1.5, tier: 1 },
  { id: "legend", name: k("Legendary"), how: k("Rate 2.00 or better in a match"), progress: (g) => Math.max(0, ...rated(g).map((x) => x.rating ?? 0)), target: 2, tier: 3 },
  { id: "onfire", name: k("On fire"), how: k("Rate 1.00 or better five matches in a row"), progress: (g) => ratingStreak(g).best, target: 5, tier: 1 },
  { id: "unstoppable", name: k("Unstoppable"), how: k("Rate 1.00 or better ten matches in a row"), progress: (g) => ratingStreak(g).best, target: 10, tier: 3 },
  { id: "winrun", name: k("Winning run"), how: k("Win five matches in a row"), progress: (g) => winStreak(g).best, target: 5, tier: 1 },
  { id: "rampage", name: k("Rampage"), how: k("A killstreak of ten in one match"), progress: (g) => Math.max(0, ...g.map((x) => x.longestStreak)), target: 10, tier: 2 },
  { id: "untouchable", name: k("Untouchable"), how: k("Ten kills and at most one death in a match of ten minutes or more"), progress: (g) => (g.some((x) => x.timeS >= MIN_TIME_S && x.kills >= 10 && x.deaths <= 1) ? 1 : 0), target: 1, tier: 3 },
  { id: "wrecking", name: k("Wrecking ball"), how: k("Deal 10,000 damage in one match"), progress: (g) => Math.max(0, ...g.map((x) => x.dmg)), target: 10000, tier: 2 },
  { id: "headhunter", name: k("Headhunter"), how: k("1,000 headshots"), progress: (g) => sum(g, (x) => x.headshots), target: 1000, tier: 2 },
  { id: "airborne", name: k("Airborne"), how: k("100 airshots"), progress: (g) => sum(g, (x) => x.airshots), target: 100, tier: 2 },
  { id: "backstabber", name: k("Backstabber"), how: k("100 backstabs"), progress: (g) => sum(g, (x) => x.backstabs), target: 100, tier: 2 },
  { id: "fieldmedic", name: k("Field medic"), how: k("Heal 1,000,000 health"), progress: (g) => sum(g, (x) => x.heal), target: 1_000_000, tier: 2 },
  { id: "allround", name: k("Jack of all trades"), how: k("A rated Highlander match of ten minutes on all nine classes"), progress: (g) => new Set(rated(g).filter((x) => !x.sixes && HL_CLASSES.includes(x.class ?? "")).map((x) => x.class)).size, target: 9, tier: 3 },
  { id: "tourist", name: k("Tourist"), how: k("Win on 15 different maps"), progress: (g) => new Set(g.filter((x) => x.won === true && x.map).map((x) => mapKey(x.map))).size, target: 15, tier: 1 },
  { id: "sixpack", name: k("Six pack"), how: k("Play 100 6v6 matches"), progress: (g) => g.filter((x) => x.sixes).length, target: 100, tier: 1 },
];

export interface AchievementState {
  def: AchievementDef;
  value: number;
  earned: boolean;
  /** When the game that earned it was played. */
  earnedAt: number | null;
}

/** Every achievement, with when it was earned: the first game after which
 *  the games so far reach the target. */
export function achievements(games: FunGame[]): AchievementState[] {
  const sorted = [...games].sort((a, b) => a.playedAt - b.playedAt);
  return ACHIEVEMENTS.map((def) => {
    const value = def.progress(sorted);
    const earned = value >= def.target;
    let earnedAt: number | null = null;
    if (earned) {
      // The shortest prefix that reaches it: a binary search, as progress
      // never falls when a game is added.
      let lo = 1;
      let hi = sorted.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (def.progress(sorted.slice(0, mid)) >= def.target) hi = mid;
        else lo = mid + 1;
      }
      earnedAt = sorted[lo - 1]?.playedAt ?? null;
    }
    return { def, value, earned, earnedAt };
  });
}

// ---- Goals (Q98) -------------------------------------------------------------------

export type GoalStat = "rating" | "dpm" | "kd" | "kills";

export interface Goal {
  id: string;
  /** Class or role; null for every game. */
  slot: string | null;
  sixes: boolean;
  stat: GoalStat;
  target: number;
  /** Counted from here (unix seconds). */
  from: number;
}

export const GOAL_STATS: Array<[GoalStat, string]> = [
  ["rating", k("Rating")],
  ["dpm", k("DPM")],
  ["kd", k("K/D")],
  ["kills", k("Kills per 30 min")],
];

function goalValue(stat: GoalStat, g: FunGame): number | null {
  if (g.timeS < MIN_TIME_S) return null;
  switch (stat) {
    case "rating":
      return g.rating;
    case "dpm":
      return (g.dmg * 60) / g.timeS;
    case "kd":
      return g.kills / Math.max(1, g.deaths);
    case "kills":
      return (g.kills * 1800) / g.timeS;
  }
}

export interface GoalProgress {
  games: number;
  /** The average since the goal's start; null without a game. */
  average: number | null;
  /** The running average after each game, for the line to the target. */
  line: number[];
  reached: boolean;
}

export function goalProgress(goal: Goal, games: FunGame[]): GoalProgress {
  const pool = games
    .filter((g) => g.sixes === goal.sixes && g.playedAt >= goal.from && (goal.slot === null || slotOf(g) === goal.slot))
    .sort((a, b) => a.playedAt - b.playedAt);
  const line: number[] = [];
  let total = 0;
  let n = 0;
  for (const g of pool) {
    const v = goalValue(goal.stat, g);
    if (v === null) continue;
    total += v;
    n += 1;
    line.push(total / n);
  }
  const average = n > 0 ? total / n : null;
  return { games: n, average, line, reached: average !== null && average >= goal.target };
}

const GOALS_KEY = "hl.goals";

export function loadGoals(): Goal[] {
  try {
    const v = JSON.parse(localStorage.getItem(GOALS_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((g) => g && typeof g.id === "string" && typeof g.target === "number") : [];
  } catch {
    return [];
  }
}

export function saveGoals(goals: Goal[]) {
  try {
    localStorage.setItem(GOALS_KEY, JSON.stringify(goals));
  } catch {
    // Blocked storage: the goals last until the app closes.
  }
}

// ---- Map pool (Q95) -------------------------------------------------------------------

/** A map's name without its version: "pl_upward_f12" is "upward". */
export function mapKey(map: string | null): string {
  if (!map) return "";
  const parts = map.toLowerCase().split("_");
  const body = parts.length > 1 && /^(cp|pl|koth|ctf|pass|arena|plr|tc)$/.test(parts[0]) ? parts.slice(1) : parts;
  // Drop trailing version pieces: f12, b6c, rc10, final, a3, v2...
  while (body.length > 1 && /^(final\d*|[abfrv]c?\d+[a-z]?|rc[a-z0-9]*|\d+)$/.test(body[body.length - 1])) body.pop();
  return body.join("_");
}

/**
 * Whether a log's map field names several maps: a combined upload ("vigil +
 * cascade", "prod,vigil,ash", "vigil ashville"), or two known maps joined by
 * a hyphen ("cornyard-valor"). `known` is every single map name seen.
 */
export function isCombinedMap(map: string | null, known: Set<string>): boolean {
  if (!map) return false;
  const raw = map.trim().toLowerCase();
  if (/[+,&/|]|\s/.test(raw)) return true;
  const key = mapKey(raw);
  const parts = key.split("-").filter(Boolean);
  if (parts.length >= 2 && parts.filter((p) => known.has(p) || [...known].some((k) => k.startsWith(p) && p.length >= 4)).length >= 1) return true;
  return false;
}

/** The single map names among some games and a league's pools. */
export function knownMaps(games: FunGame[], pools: string[]): Set<string> {
  const out = new Set(pools.map(mapKey));
  for (const g of games) {
    const k = mapKey(g.map);
    if (k && !/[+,&/|\s-]/.test(g.map?.toLowerCase() ?? "")) out.add(k);
  }
  return out;
}

/**
 * The map a log's map field means, among `known` names: itself when known,
 * else the longest known name it starts with ("product_rcx" is product), or
 * the known name it abbreviates ("prod" is product, four letters or more).
 * Unknown names are kept as they are.
 */
export function matchMap(map: string | null, known: Iterable<string>): string {
  const key = mapKey(map);
  if (!key) return "";
  const names = [...known];
  if (names.includes(key)) return key;
  let best = "";
  for (const k of names) {
    if (k.length > best.length && key.startsWith(k) && /^[^a-z]?/.test(key.slice(k.length))) best = k;
  }
  if (best) return best;
  if (key.length >= 4) {
    const hits = names.filter((k) => k.startsWith(key));
    if (hits.length === 1) return hits[0];
  }
  return key;
}

export interface MapPoolRow {
  map: string;
  games: number;
  won: number;
  lost: number;
  /** Average rating in rated games of ten minutes or more. */
  rating: number | null;
  /** The last five rated games' average, against the earlier ones. */
  trend: number | null;
}

/** Your record and rating on each map, the most played first. */
export function mapPool(games: FunGame[], resolve: (map: string | null) => string = mapKey): MapPoolRow[] {
  const by = new Map<string, FunGame[]>();
  for (const g of games) {
    const m = resolve(g.map);
    if (!m) continue;
    by.set(m, [...(by.get(m) ?? []), g]);
  }
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const rows: MapPoolRow[] = [];
  for (const [map, gs] of by) {
    const sorted = [...gs].sort((a, b) => a.playedAt - b.playedAt);
    const ratings = rated(sorted).map((g) => g.rating as number);
    const recent = avg(ratings.slice(-5));
    const earlier = ratings.length > 5 ? avg(ratings.slice(0, -5)) : null;
    rows.push({
      map,
      games: gs.length,
      won: gs.filter((g) => g.won === true).length,
      lost: gs.filter((g) => g.won === false).length,
      rating: avg(ratings),
      trend: recent !== null && earlier !== null ? recent - earlier : null,
    });
  }
  return rows.sort((a, b) => b.games - a.games || a.map.localeCompare(b.map));
}

// ---- Wrapped (Q88) ------------------------------------------------------------------------

export interface Wrapped {
  year: number;
  games: number;
  hours: number;
  officials: number;
  won: number;
  lost: number;
  kills: number;
  damage: number;
  headshots: number;
  airshots: number;
  topClass: { slot: string; hours: number; share: number } | null;
  topMap: { map: string; games: number; won: number } | null;
  best: FunGame | null;
  longestStreak: FunGame | null;
  /** Average rating by month, January first; null for a month without one. */
  months: Array<number | null>;
  bestMonth: number | null;
  nemesis: Duel | null;
  victim: Duel | null;
  duo: PeriodMate | null;
  first: FunGame | null;
  last: FunGame | null;
  /** The best run of 1.00+ games in the year. */
  hotStreak: number;
  // ---- the fuller Wrapped (Flashy: "put in some nicer stats too") ----
  deaths: number;
  assists: number;
  heal: number;
  backstabs: number;
  /** Kills over deaths, the year's totals. */
  kd: number | null;
  /** Damage a minute over the year's matches of ten minutes or more. */
  dpm: number | null;
  /** Average rating over the year's rated matches. */
  rating: number | null;
  /** The three classes (or roles) played longest. */
  classes: Array<{ slot: string; hours: number; share: number }>;
  /** The three maps played most, single maps only. */
  maps: MapPoolRow[];
  /** A full map name for the top map, for its picture. */
  topMapRaw: string | null;
  /** Officials won and lost. */
  officialsWon: number;
  officialsLost: number;
  winStreak: number;
  /** 0 Sunday to 6 Saturday: the day most played. */
  weekday: number | null;
  /** The hour most matches started in, 0-23. */
  hour: number | null;
  /** The day with the most matches. */
  busiestDay: { at: number; games: number } | null;
  /** Most kills and best DPM in one match. */
  mostKills: FunGame | null;
  bestDpm: FunGame | null;
  /** Personal records set this year, on any class, and achievements earned. */
  recordsSet: number;
  achievementsEarned: string[];
  /** Players met: everyone with a kill between you. */
  opponents: number;
  /** The three most frequent teammates. */
  mates: PeriodMate[];
  /** The year before, for comparison; null without matches then. */
  prev: { games: number; hours: number; rating: number | null } | null;
  persona: { title: string; line: string } | null;
}

/** The year's start and end, local time, as unix seconds. */
export function yearSpan(year: number): [number, number] {
  return [new Date(year, 0, 1).getTime() / 1000, new Date(year + 1, 0, 1).getTime() / 1000 - 1];
}

/** The year Wrapped is about: this one from December on, last year before. */
export function wrappedYear(now: Date = new Date()): number {
  return now.getMonth() >= 11 ? now.getFullYear() : now.getFullYear() - 1;
}

/** The year's big games come from officials and scrims when there are
 *  enough of them: a 65-kill pug on a fun map is not a best match. */
function team(games: FunGame[]): FunGame[] {
  // A combined log holds several maps' kills: never one match's best.
  const known = knownMaps(games, []);
  const single = games.filter((g) => !isCombinedMap(g.map, known));
  const real = single.filter((g) => g.kind === "official" || g.kind === "scrim");
  return real.length >= 5 ? real : single;
}

export function wrapped(all: FunGame[], year: number, duels: Duel[], mates: PeriodMate[]): Wrapped {
  const [from, to] = yearSpan(year);
  const games = all.filter((g) => g.playedAt >= from && g.playedAt <= to).sort((a, b) => a.playedAt - b.playedAt);
  const time = new Map<string, number>();
  for (const g of games) {
    const s = slotOf(g);
    if (s) time.set(s, (time.get(s) ?? 0) + g.timeS);
  }
  const totalTime = sum(games, (g) => g.timeS);
  const topSlot = [...time.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  const known = knownMaps(games, []);
  const singles = games.filter((g) => !isCombinedMap(g.map, known));
  const pool = mapPool(singles, (m) => matchMap(m, known));
  const r = rated(games);
  const months: Array<number | null> = Array.from({ length: 12 }, (_, m) => {
    const xs = r.filter((g) => new Date(g.playedAt * 1000).getMonth() === m).map((g) => g.rating as number);
    return xs.length >= 3 ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  });
  let bestMonth: number | null = null;
  months.forEach((v, i) => {
    if (v !== null && (bestMonth === null || v > (months[bestMonth] ?? -1))) bestMonth = i;
  });
  const maxBy = <T,>(xs: T[], f: (x: T) => number): T | null => xs.reduce<T | null>((b, x) => (b === null || f(x) > f(b) ? x : b), null);
  return {
    year,
    games: games.length,
    hours: totalTime / 3600,
    officials: games.filter((g) => g.kind === "official").length,
    won: games.filter((g) => g.won === true).length,
    lost: games.filter((g) => g.won === false).length,
    kills: sum(games, (g) => g.kills),
    damage: sum(games, (g) => g.dmg),
    headshots: sum(games, (g) => g.headshots),
    airshots: sum(games, (g) => g.airshots),
    topClass: topSlot ? { slot: topSlot[0], hours: topSlot[1] / 3600, share: totalTime > 0 ? topSlot[1] / totalTime : 0 } : null,
    topMap: pool[0] ? { map: pool[0].map, games: pool[0].games, won: pool[0].won } : null,
    best: maxBy(team(r), (g) => g.rating as number),
    longestStreak: maxBy(team(games).filter((g) => g.longestStreak > 0), (g) => g.longestStreak),
    months,
    bestMonth,
    nemesis: maxBy(duels.filter((d) => d.onMe > 0), (d) => d.onMe),
    victim: maxBy(duels.filter((d) => d.byMe > 0), (d) => d.byMe),
    duo: maxBy(mates.filter((m) => m.games >= 5), (m) => m.games),
    first: games[0] ?? null,
    last: games[games.length - 1] ?? null,
    hotStreak: ratingStreak(games).best,
    ...fuller(all, games, year, time, totalTime, pool, singles, r, duels, mates),
  };
}

const PERSONA: Record<string, [string, string]> = {
  scout: [k("The Flanker"), k("Fast in, faster out: the Scout was your home.")],
  soldier: [k("The Rocketeer"), k("Rockets, jumps and pressure: a Soldier's year.")],
  pyro: [k("The Firestarter"), k("Reflects, puffs and flames: you kept the Pyro burning.")],
  demoman: [k("The Demolitionist"), k("Stickies on every choke: the Demoman was yours.")],
  heavyweapons: [k("The Wall"), k("Nobody walked through you: a Heavy's year.")],
  engineer: [k("The Architect"), k("Sentries up, teleporters down: you built the year.")],
  medic: [k("The Lifeline"), k("Every push started with your charge.")],
  sniper: [k("The Marksman"), k("One shot, one pick: the Sniper was your class.")],
  spy: [k("The Shadow"), k("Nobody saw you coming: a Spy's year.")],
  pocket: [k("The Pocket"), k("Glued to your Medic, all year long.")],
  roamer: [k("The Roamer"), k("Ahead of the push, hunting picks.")],
  pocket_scout: [k("The Combo Scout"), k("Right beside the Medic, cleaning up.")],
  flank_scout: [k("The Flanker"), k("Off the side, picking off whoever strayed.")],
};

function fuller(all: FunGame[], games: FunGame[], year: number, time: Map<string, number>, totalTime: number, pool: MapPoolRow[], singles: FunGame[], r: FunGame[], duels: Duel[], mates: PeriodMate[]) {
  const maxBy = <T,>(xs: T[], f: (x: T) => number): T | null => xs.reduce<T | null>((b, x) => (b === null || f(x) > f(b) ? x : b), null);
  const deaths = sum(games, (g) => g.deaths);
  const kills = sum(games, (g) => g.kills);
  const long = games.filter((g) => g.timeS >= MIN_TIME_S);
  const longTime = sum(long, (g) => g.timeS);
  const classes = [...time.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([slot, s]) => ({ slot, hours: s / 3600, share: totalTime > 0 ? s / totalTime : 0 }));
  const top = pool[0]?.map ?? null;
  const rawCount = new Map<string, number>();
  for (const g of singles) if (g.map && mapKey(g.map) === top) rawCount.set(g.map, (rawCount.get(g.map) ?? 0) + 1);
  const topMapRaw = [...rawCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const count = <T,>(xs: T[]) => {
    const m = new Map<T, number>();
    for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
  };
  const day = (g: FunGame) => new Date(g.playedAt * 1000);
  const weekday = count(games.map((g) => day(g).getDay()))?.[0] ?? null;
  const hour = count(games.map((g) => day(g).getHours()))?.[0] ?? null;
  const busiest = count(games.map((g) => day(g).toDateString()));
  const busiestAt = busiest ? (games.find((g) => day(g).toDateString() === busiest[0])?.playedAt ?? 0) : 0;
  const officials = games.filter((g) => g.kind === "official");
  const [from, to] = yearSpan(year);
  // Records: on each class, whether this year's best beat everything before.
  let recordsSet = 0;
  for (const slot of new Set(all.map(slotOf).filter((x): x is string => x !== null))) {
    for (const rec of records(all.filter((g) => g.playedAt <= to), slot)) if (rec.game.playedAt >= from) recordsSet += 1;
  }
  const achievementsEarned = achievements(all.filter((g) => g.playedAt <= to))
    .filter((a) => a.earnedAt !== null && a.earnedAt >= from)
    .map((a) => a.def.name);
  const [pf, pt] = yearSpan(year - 1);
  const before = all.filter((g) => g.playedAt >= pf && g.playedAt <= pt);
  const avg = (xs: FunGame[]) => (xs.length ? sum(xs, (g) => g.rating as number) / xs.length : null);
  const topSlot = classes[0]?.slot ?? null;
  const persona = topSlot ? (PERSONA[topSlot] ?? PERSONA[slotClass(topSlot)] ?? null) : null;
  return {
    deaths,
    assists: sum(games, (g) => g.assists),
    heal: sum(games, (g) => g.heal),
    backstabs: sum(games, (g) => g.backstabs),
    kd: deaths > 0 ? kills / deaths : null,
    dpm: longTime > 0 ? (sum(long, (g) => g.dmg) * 60) / longTime : null,
    rating: avg(r),
    classes,
    maps: pool.slice(0, 3),
    topMapRaw,
    officialsWon: officials.filter((g) => g.won === true).length,
    officialsLost: officials.filter((g) => g.won === false).length,
    winStreak: winStreak(games).best,
    weekday,
    hour,
    busiestDay: busiest ? { at: busiestAt, games: busiest[1] } : null,
    mostKills: maxBy(team(games), (g) => g.kills),
    bestDpm: maxBy(team(long), (g) => g.dmg / g.timeS),
    recordsSet,
    achievementsEarned,
    opponents: duels.length,
    mates: [...mates].sort((a, b) => b.games - a.games).slice(0, 3),
    prev: before.length ? { games: before.length, hours: sum(before, (g) => g.timeS) / 3600, rating: avg(rated(before)) } : null,
    persona: persona ? { title: persona[0], line: persona[1] } : null,
  };
}

// ---- Highlights (Q94) ------------------------------------------------------------------------

export type MomentKind = "multikill" | "drop" | "intoCharge" | "clutch" | "headshots" | "roundWinner";

export interface Moment {
  kind: MomentKind;
  killer: number;
  /** Game seconds of the first kill in it. */
  t: number;
  /** Seconds into its round. */
  roundT: number;
  roundNum: number;
  kills: number;
  /** Where to jump in the demo; null without one. */
  jump: Jump | null;
  score: number;
}

/** Kills this close together are one multi-kill. */
const MULTI_GAP_S = 8;

/**
 * A match's moments worth recording, from its kills in context: multi-kills,
 * Medics dropped, players picked into a ready charge, kills while
 * outnumbered, headshot runs and the kill that won a round. The best first.
 */
export function highlights(a: Analysis): Moment[] {
  const out: Moment[] = [];
  const team = new Map(a.players.map((p) => [p.accountId, p.team]));
  const kills = a.kills.filter((x) => x.killer !== x.victim && x.killer !== 0).sort((x, y) => x.t - y.t);

  // Multi-kills: a run by one player inside a round.
  const byKiller = new Map<number, typeof kills>();
  for (const x of kills) byKiller.set(x.killer, [...(byKiller.get(x.killer) ?? []), x]);
  for (const [killer, ks] of byKiller) {
    let i = 0;
    while (i < ks.length) {
      let j = i + 1;
      while (j < ks.length && ks[j].roundNum === ks[i].roundNum && ks[j].t - ks[j - 1].t <= MULTI_GAP_S) j++;
      const n = j - i;
      if (n >= 3) out.push({ roundT: 0, kind: "multikill", killer, t: ks[i].t, roundNum: ks[i].roundNum, kills: n, jump: ks[i].jump, score: n >= 5 ? 9 : n === 4 ? 6 : 3.5 });
      // Headshot runs: three or more headshots in a round.
      i = j;
    }
    const byRound = new Map<number, typeof kills>();
    for (const x of ks.filter((x) => x.custom === "headshot")) byRound.set(x.roundNum, [...(byRound.get(x.roundNum) ?? []), x]);
    for (const [roundNum, hs] of byRound) {
      if (hs.length >= 3) out.push({ roundT: 0, kind: "headshots", killer, t: hs[0].t, roundNum, kills: hs.length, jump: hs[0].jump, score: 1.5 + hs.length * 0.5 });
    }
  }

  for (const x of kills) {
    if (x.tags?.drop) out.push({ roundT: 0, kind: "drop", killer: x.killer, t: x.t, roundNum: x.roundNum, kills: 1, jump: x.jump, score: 3 });
    else if (x.tags?.intoCharge) out.push({ roundT: 0, kind: "intoCharge", killer: x.killer, t: x.t, roundNum: x.roundNum, kills: 1, jump: x.jump, score: 2 });
    // Outnumbered by two or more when it landed.
    const sec = Math.floor(x.t);
    const mine = team.get(x.killer);
    const red = a.state.redAlive[sec];
    const blue = a.state.blueAlive[sec];
    if (mine && red !== undefined && blue !== undefined) {
      const [us, them] = mine === "Red" ? [red, blue] : [blue, red];
      if (them - us >= 2) out.push({ roundT: 0, kind: "clutch", killer: x.killer, t: x.t, roundNum: x.roundNum, kills: 1, jump: x.jump, score: 2 + (them - us - 2) });
    }
  }

  // The last kill of each round, by the side left standing.
  const lastOf = new Map<number, (typeof kills)[number]>();
  for (const x of kills) lastOf.set(x.roundNum, x);
  for (const x of lastOf.values()) {
    const span = a.rounds.find((r) => r.roundNum === x.roundNum);
    if (span && span.endS - x.t <= 3) out.push({ roundT: 0, kind: "roundWinner", killer: x.killer, t: x.t, roundNum: x.roundNum, kills: 1, jump: x.jump, score: 1.5 });
  }

  // A moment inside a bigger one by the same player is left out.
  const kept = out
    .sort((x, y) => y.score - x.score || x.t - y.t)
    .filter((m, i, all) => !all.slice(0, i).some((b) => b.killer === m.killer && b.kind === "multikill" && m.kind !== "multikill" && m.t >= b.t && m.t <= b.t + MULTI_GAP_S * b.kills));
  const start = new Map(a.rounds.map((r) => [r.roundNum, r.startS]));
  return kept.map((m) => ({ ...m, roundT: Math.max(0, m.t - (start.get(m.roundNum) ?? 0)) }));
}

export const MOMENT_LABEL: Record<MomentKind, string> = {
  multikill: k("Multi-kill"),
  drop: k("Medic dropped"),
  intoCharge: k("Picked into their charge"),
  clutch: k("Outnumbered kill"),
  headshots: k("Headshot run"),
  roundWinner: k("Round-winning kill"),
};

/** The console line that starts recording a moment, five seconds before it. */
export function recordCommand(j: Jump, tickRate = 66.67): string {
  return `demo_gototick ${Math.max(0, Math.round(j.tick - 5 * tickRate))}; demo_resume; startmovie highlight_${j.tick}`;
}

// ---- Coach line (Q100) ------------------------------------------------------------------------

/** The part of the rating that would lift it most if raised to the median:
 *  the largest weight times the distance below the 50th percentile. */
export function coachPick(items: ComponentSummary[]): ComponentSummary | null {
  let best: ComponentSummary | null = null;
  let gain = 0;
  for (const c of items) {
    const g = c.weight * Math.max(0, 50 - c.formPct);
    if (g > gain) {
      gain = g;
      best = c;
    }
  }
  return best;
}

// ---- Export (Q102) ------------------------------------------------------------------------------

const COLUMNS: Array<[string, (g: FunGame) => string | number | null]> = [
  ["log_id", (g) => g.logId],
  ["played_at", (g) => new Date(g.playedAt * 1000).toISOString()],
  ["format", (g) => (g.sixes ? "6v6" : "highlander")],
  ["kind", (g) => g.kind],
  ["map", (g) => g.map],
  ["class", (g) => g.class],
  ["role", (g) => g.role],
  ["minutes", (g) => Math.round(g.timeS / 6) / 10],
  ["result", (g) => (g.won === true ? "W" : g.won === false ? "L" : "")],
  ["rating", (g) => g.rating],
  ["kills", (g) => g.kills],
  ["deaths", (g) => g.deaths],
  ["assists", (g) => g.assists],
  ["damage", (g) => g.dmg],
  ["heal", (g) => g.heal],
  ["airshots", (g) => g.airshots],
  ["headshots", (g) => g.headshots],
  ["backstabs", (g) => g.backstabs],
  ["longest_killstreak", (g) => g.longestStreak],
  ["logs_tf", (g) => `https://logs.tf/${g.logId}`],
];

function csvCell(v: string | number | null): string {
  if (v === null) return "";
  const s = String(v);
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@]/.test(s) && typeof v === "string" ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(games: FunGame[]): string {
  const head = COLUMNS.map((c) => c[0]).join(",");
  const rows = games.map((g) => COLUMNS.map(([, f]) => csvCell(f(g))).join(","));
  return [head, ...rows].join("\r\n") + "\r\n";
}

export function toJson(games: FunGame[]): string {
  return JSON.stringify(games.map((g) => Object.fromEntries(COLUMNS.map(([n, f]) => [n, f(g)]))), null, 2);
}
