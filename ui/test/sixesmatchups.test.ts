import { test } from "node:test";
import assert from "node:assert/strict";
import { roleRows } from "../src/lib/sixesmatchups.ts";
import type { MatchDetail, SixesRatingRow, StoredRole } from "../src/api/types.ts";

const player = (accountId: number, team: "Red" | "Blue", timeS = 1800, isMe = false) => ({ accountId, name: `p${accountId}`, team, timeS, isMe });
const d = {
  leftTeam: "Blue",
  players: [player(1, "Blue", 1800, true), player(2, "Blue"), player(3, "Blue", 600), player(11, "Red"), player(12, "Red")],
} as unknown as MatchDetail;
const roles: StoredRole[] = [
  { accountId: 1, role: "medic" },
  { accountId: 2, role: "pocket" },
  { accountId: 3, role: "pocket" },
  { accountId: 11, role: "medic" },
  { accountId: 12, role: "pocket" },
] as StoredRole[];
const r = (accountId: number, role: string, rating: number): SixesRatingRow => ({ logId: 1, accountId, role, rating, score: 50, minutes: 30, parts: "[]" });

test("players are paired role against role, the longer of a swap playing it", () => {
  const rows = roleRows(d, roles, [r(1, "medic", 1.2), r(11, "medic", 1.0), r(2, "pocket", 0.9), r(12, "pocket", 0.91)]);
  assert.deepEqual(rows.map((x) => x.role), ["pocket", "medic"], "team-sheet order, roles nobody played left out");
  const pocket = rows[0];
  assert.equal(pocket.left?.accountId, 2, "30 minutes beats 10");
  assert.equal(pocket.winner, "even", "0.01 apart is even");
  const medic = rows[1];
  assert.equal(medic.winner, "left");
  assert.ok(medic.decisive && medic.involvesMe);
});

test("a role with a rating missing on one side has no winner", () => {
  const rows = roleRows(d, roles, [r(1, "medic", 1.2)]);
  assert.equal(rows.find((x) => x.role === "medic")?.winner, null);
});

test("a Sniper main shows his Sniper rating; a short off-class stint never stands in", async () => {
  const { mainSixesRating } = await import("../src/lib/sixesmatchups.ts");
  const row = (accountId: number, role: string, rating: number, minutes: number) => ({ logId: 1, accountId, role, rating, score: 50, minutes, parts: "[]" });
  const rows = [row(1, "off:sniper", 1.3, 28), row(2, "pocket", 1.1, 25), row(2, "off:heavy", 0.7, 3), row(3, "off:heavy", 0.9, 2)];
  assert.equal(mainSixesRating(rows, 1, 30 * 60)?.rating, 1.3, "the Sniper played all match");
  assert.equal(mainSixesRating(rows, 2, 30 * 60)?.rating, 1.1, "the main role wins over a stint");
  assert.equal(mainSixesRating(rows, 3, 30 * 60), null, "two minutes of Heavy is not a game's rating");
});

test("role matchups as Highlander's: raw numbers, head-to-head kills, swings adding up to the gap", async () => {
  const { asMatchups } = await import("../src/lib/sixesmatchups.ts");
  // Two parts: kills 60% and deaths 40%; [component, percentile, share, raw].
  const parts = (k: number, dd: number) => JSON.stringify([["impact_kills", k, 0.6, 7.5], ["deaths", dd, 0.4, 4.2]]);
  const rate = (accountId: number, rating: number, p: string): SixesRatingRow => ({ logId: 1, accountId, role: "medic", rating, score: 0, minutes: 30, parts: p });
  const ratings = [rate(1, 1.3, parts(80, 60)), rate(11, 0.9, parts(40, 40))];
  const dd = { ...d, players: d.players.map((p) => ({ ...p, kills: p.accountId, deaths: 2, assists: 3, dmg: 100 })) } as unknown as MatchDetail;
  const rows = roleRows(dd, roles, ratings);
  const kills = [{ killer: 1, victim: 11 }, { killer: 1, victim: 11 }, { killer: 11, victim: 1 }, { killer: 2, victim: 11 }];
  const out = asMatchups(dd, rows, kills, (c) => ({ label: c, unit: "u" }));
  const medic = out.find((x) => x.m.class === "medic")!;
  assert.deepEqual(medic.m.headToHead, [2, 1], "only the two Medics' kills on each other");
  assert.equal(medic.m.left?.rating?.parts[0].raw, 7.5, "the raw number is kept");
  assert.equal(medic.m.left?.kills, 1, "kills from the scoreboard");
  const swings = medic.m.left!.rating!.parts.map((a, i) => {
    const b = medic.m.right!.rating!.parts[i];
    return (a.weight * a.percentile - b.weight * b.percentile) * medic.perPct;
  });
  assert.ok(Math.abs(swings.reduce((t, x) => t + x, 0) - 0.4) < 1e-9, "the rows add up to the 0.40 gap");
  assert.equal(asMatchups(dd, rows, null, (c) => ({ label: c, unit: "" }))[0].m.headToHead, null, "no raw log, no head-to-head");
});

test("a 6v6 game's round impact on the rating's scale, from its percentile", async () => {
  const { sixesImpact, probit } = await import("../src/lib/sixesmatchups.ts");
  assert.ok(Math.abs(probit(0.5)) < 1e-9);
  assert.ok(Math.abs(probit(0.8413447) - 1) < 1e-5, "one standard deviation");
  const r = (pct: number | null): SixesRatingRow => ({ logId: 1, accountId: 1, role: "pocket", rating: 1, score: 50, minutes: 30, parts: JSON.stringify(pct === null ? [["dpm", 60, 1, 250]] : [["round_impact", pct, 0.5, 3.1], ["dpm", 60, 0.5, 250]]) });
  assert.equal(sixesImpact(r(50)), 1);
  assert.equal(sixesImpact(r(84.13447)), 1.25, "one standard deviation is 0.25");
  assert.equal(sixesImpact(r(15.86553)), 0.75);
  assert.equal(sixesImpact(r(100)), sixesImpact(r(99.5)), "the ends are held in");
  assert.equal(sixesImpact(r(null)), null, "no server log, no impact");
  assert.equal(sixesImpact(null), null);
});
