import { test } from "node:test";
import assert from "node:assert/strict";
import { aliveCounts, capProgress, dotAt, kothClocks, PER, pointsAt, respawnIn, scopeAt, statsUpTo, thisLife, ubersOf, weaponName } from "../src/lib/replay.ts";
import type { ReplayPoint, ReplayRound } from "../src/api/types.ts";

// state: bit 0 alive, bits 1-2 team - 1, bits 3-6 class.
const st = (alive: boolean, team: number, cls: number) => Number(alive) | ((team - 1) << 1) | (cls << 3);
const player = (x: number, y: number, alive: boolean, team: number, cls: number, health = 150, charge = 0) => [x, y, 0, st(alive, team, cls), health, charge, 150, 0, 30];

function round(frames: number[][]): ReplayRound {
  return { from: 0, step: 10, frames, kills: [], feed: [], hurts: [], heals: [], objects: frames.map(() => []), points: [], pointSpots: [], shots: [] };
}

test("a player between two frames is drawn between them, a respawn jumps", () => {
  const r = round([player(0, 0, true, 2, 1), player(100, 0, true, 2, 1), player(5000, 0, true, 2, 1)]);
  assert.equal(dotAt(r, 0, 0.5).x, 50);
  assert.equal(dotAt(r, 0, 1.5).x, 100, "a jump of thousands of units is a respawn, not a run");
  assert.equal(PER, 9);
});

test("a dead player's respawn counts the seconds to the next live frame", () => {
  const r = round([player(0, 0, false, 2, 1), player(0, 0, false, 2, 1), player(0, 0, false, 2, 1), player(0, 0, true, 2, 1)]);
  assert.equal(respawnIn(r, 0, 0, 1), 3);
  assert.equal(respawnIn(r, 0, 3, 1), null);
});

test("the scoreboard counts kills, assists and damage up to the moment shown", () => {
  const r = round([[...player(0, 0, true, 2, 1), ...player(0, 0, true, 3, 3), ...player(0, 0, true, 3, 5)]]);
  r.feed = [
    { tick: 10, killer: 0, victim: 1, assister: -1, weapon: "scattergun", flags: 0 },
    { tick: 50, killer: 1, victim: 0, assister: 2, weapon: "tf_projectile_rocket", flags: 0 },
  ];
  r.hurts = [
    [5, 0, 1, 60, 0],
    [40, 1, 0, 90, 0],
  ];
  const at20 = statsUpTo(r, 3, 20);
  assert.deepEqual(at20[0], [1, 0, 0, 60, 0]);
  assert.deepEqual(at20[1], [0, 1, 0, 0, 0]);
  const at60 = statsUpTo(r, 3, 60);
  assert.deepEqual(at60[1], [1, 1, 0, 90, 0]);
  assert.deepEqual(at60[2], [0, 0, 1, 0, 0]);
});

test("this life starts at the last respawn", () => {
  const frames = [player(0, 0, true, 2, 1), player(0, 0, false, 2, 1), player(0, 0, true, 2, 1), player(0, 0, true, 2, 1)];
  const r = round(frames);
  r.feed = [
    { tick: 0, killer: 0, victim: 1, assister: -1, weapon: "x", flags: 0 },
    { tick: 25, killer: 0, victim: 1, assister: -1, weapon: "x", flags: 0 },
  ];
  assert.deepEqual(thisLife(r, 0, 3), { since: 2, kills: 1, damage: 0 });
});

const pt = (tick: number, owner: number, capping = 0): ReplayPoint => ({ tick, cp: 0, name: "", owner, capping, cappers: 1, capTime: 10, blocked: false });

test("a KOTH clock runs down only while its team owns the point", () => {
  // RED owns from tick 100 to 400, BLU from 400; 100 ticks a second.
  const points = [pt(100, 2), pt(400, 3)];
  const c = kothClocks(points, 0, 600, 100);
  assert.equal(c.red, 177);
  assert.equal(c.blu, 178);
});

test("the point's state is its last change, and a capture's progress grows with time", () => {
  const points = [pt(100, 0, 3), pt(300, 3)];
  assert.equal(pointsAt(points, 200)[0].capping, 3);
  assert.equal(pointsAt(points, 350)[0].owner, 3);
  assert.equal(capProgress(points[0], 600, 100), 0.5);
});

test("alive counts and übers are read from the frames", () => {
  const medic = (charge: number) => player(0, 0, true, 3, 5, 150, charge);
  const r = round([[...player(0, 0, true, 2, 1), ...medic(100)], [...player(0, 0, false, 2, 1), ...medic(100)], [...player(0, 0, false, 2, 1), ...medic(80)]]);
  assert.deepEqual(aliveCounts(r, 2), [[1, 1], [0, 1], [0, 1]]);
  assert.deepEqual(ubersOf(r, 2), [{ frame: 2, team: 3, slot: 1 }]);
});

test("weapon names read as words", () => {
  assert.equal(weaponName("tf_projectile_rocket"), "rocket");
  assert.equal(weaponName("sniperrifle"), "rifle");
  assert.equal(weaponName("obj_sentrygun3"), "sentry");
});

test("a Sniper's charge counts from scoping, starts again on a hit and fades after unscoping", () => {
  // Rate 10 ticks a second, one frame a second (step 10). Scoped for frames 1 to 4.
  const sniper = (scoped: boolean) => {
    const p = player(0, 0, true, 2, 2);
    p[3] |= Number(scoped) << 10;
    return p;
  };
  const r = round([sniper(false), sniper(true), sniper(true), sniper(true), sniper(true), sniper(false), sniper(false)]);
  assert.equal(scopeAt(r, 0, 0, 10), null);
  const two = scopeAt(r, 0, 3, 10)!;
  assert.equal(two.scoped, true);
  assert.ok(Math.abs(two.charge - 2 / 3.3) < 1e-9, "two seconds of a 3.3 second charge");
  r.hurts = [[25, 0, 1, 90, 4]];
  assert.ok(Math.abs(scopeAt(r, 0, 3, 10)!.charge - 0.5 / 3.3) < 1e-9, "a hit starts the charge again");
  r.hurts = [];
  const after = scopeAt(r, 0, 5.3, 10)!;
  assert.equal(after.scoped, false);
  assert.ok(after.fade > 0 && after.fade < 1);
  assert.equal(scopeAt(r, 0, 6, 10), null, "gone once the fade is over");
});
