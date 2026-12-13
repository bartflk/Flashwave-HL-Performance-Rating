import { useSyncExternalStore } from "react";

/**
 * Q103: a colour-blind palette. Red against green carries "good" and "bad"
 * across the app -- ratings, the stat scale, wins and losses -- and is the
 * pair the common colour blindness types (deuteranopia, protanopia) cannot
 * tell apart. With this on, those become blue against orange, which they
 * can; RED and BLU stay as they are, as the game draws them.
 *
 * A preference about this screen, kept in localStorage like the theme, and
 * set on `<html>` as `data-cvd` before the first paint.
 */
const KEY = "hl.cvd";
let on = (() => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
})();
const listeners = new Set<() => void>();

function apply() {
  if (typeof document === "undefined" || !document.documentElement.setAttribute) return;
  if (on) document.documentElement.setAttribute("data-cvd", "1");
  else document.documentElement.removeAttribute?.("data-cvd");
}
apply();

export function cvdOn(): boolean {
  return on;
}

export function setCvd(v: boolean) {
  on = v;
  try {
    localStorage.setItem(KEY, v ? "1" : "0");
  } catch {
    // Blocked storage: the choice lasts until the app closes.
  }
  apply();
  listeners.forEach((f) => f());
}

export function useCvd(): boolean {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => on,
  );
}
