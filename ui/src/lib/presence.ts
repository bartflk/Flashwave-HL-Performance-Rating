import { useSyncExternalStore } from "react";
import { api } from "../api/client";
import type { FunGame } from "../api/types";
import { k, t } from "./i18n";
import { unitLabel } from "./gameformat";
import { mapKey } from "./fun";

/**
 * Q101: Discord rich presence. Off until switched on in Settings; then the
 * app tells the Discord client on this PC your last rated match and which
 * page is open. Nothing leaves the PC but through Discord itself.
 */
const KEY = "hl.discord";
let on = (() => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
})();
const listeners = new Set<() => void>();
let page = "";
let last: string | null = null;

export function presenceOn(): boolean {
  return on;
}

export function setPresenceOn(v: boolean) {
  on = v;
  try {
    localStorage.setItem(KEY, v ? "1" : "0");
  } catch {
    // Blocked storage: the choice lasts until the app closes.
  }
  listeners.forEach((f) => f());
  void push(true);
}

export function usePresence(): boolean {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => on,
  );
}

/** What each page says. */
const PAGES: Record<string, string> = {
  matches: k("Looking through matches"),
  profile: k("On their profile"),
  etf2l: k("Following ETF2L"),
  rgl: k("Following RGL"),
  settings: k("In settings"),
  rating: k("Reading how ratings work"),
  wrapped: k("Watching their year Wrapped"),
  compare: k("Comparing players"),
  match: k("Reading a match"),
};

/** The page open now: called by the app on every move. */
export function presencePage(p: string) {
  if (p === page) return;
  page = p;
  void push(false);
}

/** The last rated match, as Discord's first line. */
function lastLine(games: FunGame[]): string | null {
  const g = [...games].reverse().find((x) => x.rating !== null && x.timeS >= 600);
  if (!g) return null;
  const slot = g.sixes ? g.role : g.class;
  const map = mapKey(g.map);
  return t("Last match: {0} as {1} on {2}", { "0": (g.rating ?? 0).toFixed(2), "1": slot ? unitLabel(slot) : "?", "2": map.charAt(0).toUpperCase() + map.slice(1) });
}

let timer: number | undefined;
/** Whether Discord is showing something of ours. */
let shown = false;

async function push(now: boolean) {
  if (timer !== undefined) window.clearTimeout(timer);
  const go = async () => {
    try {
      if (!on) {
        // Cleared once, when switched off; nothing to send while it stays off.
        if (shown) await api.setDiscordPresence(null, null);
        shown = false;
        return;
      }
      shown = true;
      if (last === null) last = lastLine(await api.getFunGames());
      await api.setDiscordPresence(last ?? "Flashwave.tf", t(PAGES[page] ?? PAGES.matches));
    } catch {
      // Discord closed, or no Discord app in this build: nothing to show.
    }
  };
  if (now) await go();
  else timer = window.setTimeout(() => void go(), 1500);
}

/** After a sync: the last match may have changed. */
export function presenceRefresh() {
  last = null;
  void push(false);
}
