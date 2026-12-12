import { useSyncExternalStore } from "react";
import { wrappedYear } from "./fun";

/**
 * Wrapped's banner on Matches and its notification (Flashy: "put a banner
 * up on the matches page that you can click away so people can see it and
 * a notification"). Shown in December and January, each until closed, once
 * per year; opening Wrapped closes both.
 */
type Which = "banner" | "notice";
const key = (w: Which) => `hl.wrapped.${w}.${wrappedYear()}`;
const listeners = new Set<() => void>();
let version = 0;

function season(): boolean {
  const m = new Date().getMonth();
  return m === 11 || m === 0;
}

function closed(w: Which): boolean {
  try {
    return localStorage.getItem(key(w)) === "1";
  } catch {
    return false;
  }
}

export function dismissWrapped(w: Which) {
  try {
    localStorage.setItem(key(w), "1");
  } catch {
    // Blocked storage: closed until the app closes.
  }
  version += 1;
  listeners.forEach((f) => f());
}

export function dismissWrappedNotices() {
  dismissWrapped("banner");
  dismissWrapped("notice");
}

export function useWrappedShown(w: Which): boolean {
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => version,
  );
  return season() && !closed(w);
}
