import type { MatchDetail, Matchup, Part, SixesRatingRow, Side, StoredRole, Team } from "../api/types";

/** The six roles, as a team sheet lists them. */
const ROLES = ["pocket", "roamer", "flank_scout", "pocket_scout", "demoman", "medic"] as const;
/** A gap this small is even. */
const EVEN = 0.03;

export interface Pick {
  accountId: number;
  name: string;
  rating: SixesRatingRow | null;
}
export interface RoleRow {
  role: string;
  left: Pick | null;
  right: Pick | null;
  diff: number | null;
  winner: "left" | "right" | "even" | null;
  decisive: boolean;
  involvesMe: boolean;
}

/** `[component, percentile, share, raw?]`, as the 6v6 rating stores them. */
export function partsOf(r: SixesRatingRow | null): Array<[string, number, number]> {
  if (!r) return [];
  try {
    return (JSON.parse(r.parts) as Array<[string, number, number]>).map(([c, p, s]) => [c, p, s]);
  } catch {
    return [];
  }
}

/** `[component, percentile, share, raw]`; raw is NaN in a row stored before it was kept. */
export function partsWithRaw(r: SixesRatingRow | null): Array<[string, number, number, number]> {
  if (!r) return [];
  try {
    return (JSON.parse(r.parts) as Array<[string, number, number, number?]>).map(([c, p, s, x]) => [c, p, s, x ?? NaN]);
  } catch {
    return [];
  }
}

/** What one percentile point is worth as a rating when a role's pool scale is
 *  not at hand: 0.25 over a typical role score spread (19 to 26 in the pool). */
const PER_PCT_FALLBACK = 0.25 / 23;

/**
 * The role rows as Highlander's class matchups (ivg: "adapt 6s class
 * matchups to match hl"), so the same row and breakdown draw them: each
 * side's kills, deaths and assists, its parts with their raw numbers, the
 * two players' kills on each other (from the analysis' kills, when the raw
 * log is stored), and what a percentile point is worth -- the rating gap
 * over the score gap, so the rows' swings add up to the gap between the two
 * ratings.
 */
export function asMatchups(
  d: MatchDetail,
  rows: RoleRow[],
  kills: Array<{ killer: number; victim: number }> | null,
  describe: (component: string) => { label: string; unit: string },
): Array<{ m: Matchup; perPct: number }> {
  const side = (p: Pick | null): Side | null => {
    if (!p) return null;
    const row = d.players.find((x) => x.accountId === p.accountId);
    const parts: Part[] = partsWithRaw(p.rating).map(([component, percentile, weight, raw]) => ({ component, ...describe(component), raw, percentile, weight }));
    return {
      accountId: p.accountId,
      name: p.name,
      subs: [],
      timeS: row?.timeS ?? 0,
      kills: row?.kills ?? 0,
      deaths: row?.deaths ?? 0,
      assists: row?.assists ?? 0,
      dmg: row?.dmg ?? 0,
      rating: p.rating ? { class: p.rating.role, score: p.rating.rating, minutes: p.rating.minutes, parts } : null,
    };
  };
  const score = (s: Side | null) => s?.rating?.parts.reduce((t, x) => t + x.percentile * x.weight, 0) ?? null;
  return rows.map((r) => {
    const l = side(r.left);
    const rt = side(r.right);
    const on = (a: number, b: number) => kills!.filter((k) => k.killer === a && k.victim === b).length;
    const h2h: [number, number] | null = kills && r.left && r.right ? [on(r.left.accountId, r.right.accountId), on(r.right.accountId, r.left.accountId)] : null;
    const [sa, sb] = [score(l), score(rt)];
    const ratio = r.diff !== null && sa !== null && sb !== null && Math.abs(sa - sb) >= 1 ? r.diff / (sa - sb) : null;
    const perPct = ratio !== null && ratio > 0 && ratio < 0.05 ? ratio : PER_PCT_FALLBACK;
    return {
      m: { class: r.role, left: l, right: rt, headToHead: h2h, diff: r.diff, winner: r.winner, decisive: r.decisive, involvesMe: r.involvesMe, ratingPerPercentile: perPct },
      perPct,
    };
  });
}

/** Each role's two players, their 6v6 ratings and who won the role. */
export function roleRows(d: MatchDetail, roles: StoredRole[], ratings: SixesRatingRow[]): RoleRow[] {
  const right: Team = d.leftTeam === "Red" ? "Blue" : "Red";
  const pick = (team: Team, role: string): Pick | null => {
    const ps = d.players.filter((p) => p.team === team && roles.some((r) => r.accountId === p.accountId && r.role === role));
    // Two on one role (a swap): whoever played longer.
    const p = [...ps].sort((a, b) => b.timeS - a.timeS)[0];
    if (!p) return null;
    return { accountId: p.accountId, name: p.name, rating: ratings.find((r) => r.accountId === p.accountId && r.role === role) ?? null };
  };
  const rows: RoleRow[] = ROLES.map((role) => {
    const l = pick(d.leftTeam, role);
    const r = pick(right, role);
    const diff = l?.rating && r?.rating ? l.rating.rating - r.rating.rating : null;
    const winner = diff === null ? null : Math.abs(diff) < EVEN ? "even" : diff > 0 ? "left" : "right";
    const me = d.players.find((p) => p.isMe)?.accountId;
    return { role, left: l, right: r, diff, winner, decisive: false, involvesMe: me !== undefined && (l?.accountId === me || r?.accountId === me) };
  });
  // The two widest gaps of the match, when they are real ones.
  const gaps = rows.filter((x) => x.diff !== null && Math.abs(x.diff) >= 0.15).sort((a, b) => Math.abs(b.diff!) - Math.abs(a.diff!));
  for (const g of gaps.slice(0, 2)) g.decisive = true;
  return rows.filter((x) => x.left || x.right);
}


/**
 * The rating a 6v6 player is shown by: their main role's, or -- for a player
 * who played an off-class most of the match, a Sniper main (question 19) --
 * that off-class's (0.14.1: serveme #1572231's Sniper showed "–"). A short
 * off-class stint never stands in for a whole game: it counts only from half
 * the player's `totalS` seconds.
 */
export function mainSixesRating(rows: SixesRatingRow[], accountId: number, totalS: number): SixesRatingRow | null {
  const mine = rows.filter((r) => r.accountId === accountId);
  const main = mine.find((r) => !r.role.startsWith("off:"));
  if (main) return main;
  const off = [...mine].sort((a, b) => b.minutes - a.minutes)[0];
  return off && off.minutes * 60 * 2 >= totalS ? off : null;
}
