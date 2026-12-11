import { useSyncExternalStore } from "react";
import { api } from "../api/client";
import { newBests, type NewBest } from "./fun";

/**
 * Q90: after a sync, the records its new matches set ("new best Sniper
 * match: 1.65 on Product"), for a card in the corner with a share button.
 * Measured against the newest match seen at the last look, kept in
 * localStorage; the first look ever only remembers where it is.
 */
const KEY = "hl.records.seen";
let found: NewBest[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((f) => f());

export async function checkNewBests() {
  try {
    const games = await api.getFunGames();
    if (games.length === 0) return;
    const newest = Math.max(...games.map((g) => g.playedAt));
    let seen: number | null = null;
    try {
      const v = localStorage.getItem(KEY);
      seen = v === null ? null : Number(v);
    } catch {
      seen = null;
    }
    try {
      localStorage.setItem(KEY, String(newest));
    } catch {
      // Blocked storage: the next look compares against nothing and says nothing.
    }
    if (seen === null || !Number.isFinite(seen) || newest <= seen) return;
    const bests = newBests(games, seen + 1);
    if (bests.length === 0) return;
    found = bests;
    emit();
  } catch {
    // A failed look costs a card, nothing else.
  }
}

export function dismissNewBests() {
  found = [];
  emit();
}

export function useNewBests(): NewBest[] {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => found,
  );
}
