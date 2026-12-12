import { test } from "node:test";
import assert from "node:assert/strict";
import {
  achievements,
  coachPick,
  goalProgress,
  highlights,
  isCombinedMap,
  matchMap,
  knownMaps,
  mapKey,
  mapPool,
  newBests,
  ratingStreak,
  recordCommand,
  records,
  toCsv,
  winStreak,
  wrapped,
  wrappedYear,
  yearSpan,
} from "../src/lib/fun.ts";
import type { Analysis, ComponentSummary, FunGame, KillView } from "../src/api/types.ts";

let id = 0;
const g = (over: Partial<FunGame> = {}): FunGame => ({
  logId: ++id,
  playedAt: 1_000_000 + id * 1000,
  map: "koth_product_final",
  title: null,
  class: "sniper",
  role: null,
  timeS: 1800,
  kills: 10,
  deaths: 10,
  assists: 2,
  dmg: 6000,
  heal: 0,
  airshots: 0,
  headshots: 4,
  backstabs: 0,
  longestStreak: 3,
  rating: 1.0,
  won: true,
  kind: "scrim",
  sixes: false,
  ...over,
});

test("a record needs ten minutes for a rating or a per-minute number, and a tie keeps the first", () => {
  const short = g({ rating: 3.0, timeS: 300, dmg: 9000 });
  const first = g({ rating: 1.4 });
  const tie = g({ rating: 1.4 });
  const r = records([short, first, tie], "sniper");
  const best = r.find((x) => x.def.key === "rating");
  assert.equal(best?.game.logId, first.logId);
  assert.equal(r.find((x) => x.def.key === "damage")?.game.logId, short.logId, "a total counts however short the game");
  assert.equal(r.find((x) => x.def.key === "dpm")?.value, 200, "6000 in 30 minutes, the short game left out");
});

test("class-only records stay on their class", () => {
  const r = records([g({ class: "soldier", airshots: 3, headshots: 0 })], "soldier");
  assert.ok(r.some((x) => x.def.key === "airshots"));
  assert.ok(!r.some((x) => x.def.key === "headshots"));
});

test("a new best is one that beats an earlier game on the same class, never a first game", () => {
  const old = g({ rating: 1.2, playedAt: 100 });
  const newer = g({ rating: 1.5, playedAt: 200 });
  const firstScout = g({ class: "scout", rating: 1.9, playedAt: 210 });
  const bests = newBests([old, newer, firstScout], 150);
  const rating = bests.find((b) => b.record.def.key === "rating");
  assert.equal(rating?.record.game.logId, newer.logId);
  assert.equal(rating?.previous, 1.2);
  assert.ok(!bests.some((b) => b.slot === "scout"));
});

test("streaks skip what they say nothing about", () => {
  const games = [g({ rating: 1.1 }), g({ rating: 1.2, timeS: 200 }), g({ rating: 1.3 }), g({ rating: 0.9 }), g({ rating: 1.0 })];
  const s = ratingStreak(games);
  assert.equal(s.best, 2, "the short game neither counts nor breaks the run");
  assert.equal(s.current, 1);
  const w = winStreak([g({ won: true }), g({ won: null }), g({ won: true }), g({ won: false })]);
  assert.equal(w.best, 2, "a draw is skipped");
  assert.equal(w.current, 0);
});

test("an achievement is dated by the game that earned it", () => {
  const games = Array.from({ length: 120 }, (_, i) => g({ playedAt: 10_000 + i }));
  const century = achievements(games).find((a) => a.def.id === "century");
  assert.ok(century?.earned);
  assert.equal(century?.earnedAt, 10_099, "the hundredth game");
  const lifer = achievements(games).find((a) => a.def.id === "lifer");
  assert.equal(lifer?.earned, false);
  assert.equal(lifer?.value, 120);
});

test("a goal averages the games since it was set, on its class", () => {
  const goal = { id: "x", slot: "sniper", sixes: false, stat: "rating" as const, target: 1.1, from: 500 };
  const games = [g({ playedAt: 100, rating: 2 }), g({ playedAt: 600, rating: 1.0 }), g({ playedAt: 700, rating: 1.3 }), g({ playedAt: 800, class: "spy", rating: 0.1 })];
  const p = goalProgress(goal, games);
  assert.equal(p.games, 2);
  assert.ok(Math.abs((p.average ?? 0) - 1.15) < 1e-9);
  assert.deepEqual(p.line.map((x) => Math.round(x * 100)), [100, 115]);
  assert.equal(p.reached, true);
});

test("map names lose their prefix and version", () => {
  assert.equal(mapKey("pl_upward_f12"), "upward");
  assert.equal(mapKey("koth_product_final"), "product");
  assert.equal(mapKey("koth_proot_b6c"), "proot");
  assert.equal(mapKey("pl_vigil_rc10"), "vigil");
  assert.equal(mapKey("cp_steel_f12"), "steel");
  assert.equal(mapKey("pl_swiftwater_final1"), "swiftwater");
  assert.equal(mapKey("koth_product_rcx"), "product");
  assert.equal(mapKey(null), "");
});

test("the map pool counts a map's versions as one", () => {
  const rows = mapPool([g({ map: "pl_upward_f11", won: true }), g({ map: "pl_upward_f12", won: false }), g({ map: "koth_product_final" })]);
  assert.equal(rows[0].map, "upward");
  assert.equal(rows[0].games, 2);
  assert.equal(rows[0].won, 1);
  assert.equal(rows[0].lost, 1);
});

test("Wrapped is about the year asked for, and December already counts", () => {
  assert.equal(wrappedYear(new Date(2026, 11, 12)), 2026);
  assert.equal(wrappedYear(new Date(2027, 0, 5)), 2026);
  const [from] = yearSpan(2026);
  const inYear = [g({ playedAt: from + 86400 * 40, rating: 1.6 }), g({ playedAt: from + 86400 * 41, longestStreak: 12 }), g({ playedAt: from + 86400 * 42 })];
  const before = g({ playedAt: from - 10, rating: 3.0 });
  const w = wrapped([before, ...inYear], 2026, [{ accountId: 1, name: "a", onMe: 9, byMe: 2, matches: 3 }, { accountId: 2, name: "b", onMe: 1, byMe: 7, matches: 3 }], [{ accountId: 3, name: "c", games: 4, won: 4 }]);
  assert.equal(w.games, 3);
  assert.equal(w.best?.rating, 1.6, "last year's game left out");
  assert.equal(w.longestStreak?.longestStreak, 12);
  assert.equal(w.nemesis?.name, "a");
  assert.equal(w.victim?.name, "b");
  assert.equal(w.duo, null, "fewer than five games together");
  assert.equal(w.topClass?.slot, "sniper");
  assert.equal(w.months[1], 1.2, "February's three rated games");
});

const kill = (over: Partial<KillView>): KillView => ({
  t: 0,
  roundNum: 1,
  killer: 1,
  victim: 11,
  assister: null,
  killerClass: "soldier",
  victimClass: "scout",
  weapon: "tf_projectile_rocket",
  custom: null,
  killerPos: null,
  victimPos: null,
  distance: null,
  map: null,
  jump: { demoId: 1, tick: 6667 },
  tags: null,
  ...over,
});

test("highlights find a triple kill and keep its kills from being listed again", () => {
  const a = {
    players: [
      { accountId: 1, team: "Red" },
      { accountId: 11, team: "Blue" },
    ],
    rounds: [{ roundNum: 1, startS: 0, endS: 300 }],
    state: { redAlive: Array(400).fill(9), blueAlive: Array(400).fill(9), redCharge: [], blueCharge: [], advantage: [] },
    kills: [kill({ t: 10 }), kill({ t: 14, victim: 12 }), kill({ t: 19, victim: 13, tags: { drop: true } as KillView["tags"] })],
  } as unknown as Analysis;
  const m = highlights(a);
  assert.equal(m[0].kind, "multikill");
  assert.equal(m[0].kills, 3);
  assert.ok(!m.some((x) => x.kind === "drop"), "the drop is inside the triple");
});

test("an outnumbered kill is a clutch", () => {
  const red = Array(400).fill(9);
  const blue = Array(400).fill(9);
  red[50] = 5;
  const a = {
    players: [{ accountId: 1, team: "Red" }],
    rounds: [{ roundNum: 1, startS: 0, endS: 300 }],
    state: { redAlive: red, blueAlive: blue, redCharge: [], blueCharge: [], advantage: [] },
    kills: [kill({ t: 50.4 })],
  } as unknown as Analysis;
  const m = highlights(a);
  assert.equal(m[0].kind, "clutch");
  assert.equal(m[0].score, 4, "four down");
});

test("the record command starts five seconds early", () => {
  assert.equal(recordCommand({ demoId: 1, tick: 1000 }, 66.67), "demo_gototick 667; demo_resume; startmovie highlight_1000");
  assert.ok(recordCommand({ demoId: 1, tick: 10 }).startsWith("demo_gototick 0;"));
});

test("the coach picks the heaviest part furthest below the median", () => {
  const c = (component: string, weight: number, formPct: number) => ({ component, label: component, unit: "", weight, formPct, careerPct: 50, formRaw: 0 }) as ComponentSummary;
  assert.equal(coachPick([c("a", 10, 40), c("b", 30, 45), c("c", 50, 60)])?.component, "b");
  assert.equal(coachPick([c("a", 10, 60)]), null, "everything above the median");
});

test("the CSV quotes what needs it and defuses formulas", () => {
  const csv = toCsv([g({ map: 'koth_"x",y', kind: null })]);
  const [head, row] = csv.trim().split("\r\n");
  assert.ok(head.startsWith("log_id,played_at,format"));
  assert.ok(row.includes('"koth_""x"",y"'));
  const evil = toCsv([g({ map: "=HYPERLINK(1)" })]);
  assert.ok(evil.includes("'=HYPERLINK(1)"));
});

test("combined logs are told from single maps", () => {
  const known = knownMaps([g({ map: "cp_cornyard_rc4" }), g({ map: "koth_proplant_v8" }), g({ map: "koth_cascade_v2" })], ["pl_vigil_rc10", "pl_upward_f12", "koth_product_final", "cp_steel_f12", "koth_ashville_final"]);
  for (const m of ["Vigil + cascade", "Upward+product", "Prod,vigil,ash", "Vigil ashville", "Cornyard-valor", "Proplant-cascade", "Proot-product"]) {
    assert.equal(isCombinedMap(m, known), true, m);
  }
  for (const m of ["pl_vigil_rc10", "koth_cascade_v2", "cp_cornyard_rc4", "koth_lakeside_final"]) {
    assert.equal(isCombinedMap(m, known), false, m);
  }
});

test("a map's variants and short names are matched to it", () => {
  const known = ["product", "proplant", "vigil", "upward", "ashville"];
  assert.equal(matchMap("Product_rcx", known), "product");
  assert.equal(matchMap("koth_product_final", known), "product");
  assert.equal(matchMap("prod", known), "product");
  assert.equal(matchMap("pro", known), "pro", "three letters is too short to guess");
  assert.equal(matchMap("cp_trainsawlaser", known), "trainsawlaser", "an unknown map stays itself");
  assert.equal(matchMap("vigil", known), "vigil");
});

test("the fuller Wrapped: officials, the year before, the persona and the busiest day", () => {
  const [from] = yearSpan(2026);
  const [prevFrom] = yearSpan(2025);
  const d = (days: number, hour = 20) => from + days * 86400 + hour * 3600;
  const games = [
    g({ playedAt: d(10), kind: "official", won: true, kills: 20, deaths: 10, class: "medic" }),
    g({ playedAt: d(10, 21), kind: "official", won: false, kills: 10, deaths: 10, class: "medic" }),
    g({ playedAt: d(10, 22), won: true, class: "medic" }),
    g({ playedAt: d(30), won: true, class: "sniper", timeS: 600 }),
    g({ playedAt: prevFrom + 86400, rating: 0.9 }),
  ];
  const w = wrapped(games, 2026, [], []);
  assert.equal(w.officialsWon, 1);
  assert.equal(w.officialsLost, 1);
  assert.equal(w.busiestDay?.games, 3);
  assert.equal(w.persona?.title, "The Lifeline", "Medic was played longest");
  assert.equal(w.prev?.games, 1);
  assert.equal(w.classes[0].slot, "medic");
  assert.ok(w.kd !== null && Math.abs(w.kd - 50 / 40) < 1e-9);
});
