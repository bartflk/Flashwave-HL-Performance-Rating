/**
 * Asking the app to open a page from somewhere deep inside another one --
 * the "How ratings work" link on a match's class matchups -- without passing
 * a navigation callback down through every component in between.
 */
import { setTabFormat } from "./gameformat";

const EVENT = "hl:goto";

export type Destination = "rating" | "etf2l" | "rgl" | "settings" | "wrapped" | "compare" | "scout";

const SETTINGS_EVENT = "hl:settings-section";
let pendingSettingsSection: string | null = null;

/** Settings, scrolled to one section: a notification's "Open Backups". */
export function openSettingsSection(id: string) {
  pendingSettingsSection = id;
  goTo("settings");
  window.dispatchEvent(new CustomEvent<string>(SETTINGS_EVENT, { detail: id }));
}

/** For Settings: the section asked for before it was first shown. */
export function takePendingSettingsSection(): string | null {
  const id = pendingSettingsSection;
  pendingSettingsSection = null;
  return id;
}

/** For Settings: a section asked for while it is mounted. */
export function onOpenSettingsSection(open: (id: string) => void): () => void {
  const handler = (e: Event) => {
    pendingSettingsSection = null;
    open((e as CustomEvent<string>).detail);
  };
  window.addEventListener(SETTINGS_EVENT, handler);
  return () => window.removeEventListener(SETTINGS_EVENT, handler);
}

/*
 * What the ETF2L tab was last asked to open, for when it is not shown yet.
 * One request at a time: a newer one replaces an older, so a request the tab
 * never took cannot come back at a later mount, and the tab never has two
 * kinds to choose between.
 */
type Asked = { kind: "player" | "team" | "season" | "tournament" | "league-match" | "sixes-match"; value: number | string };
let pending: Asked | null = null;
const ask = (kind: Asked["kind"], value: number | string) => {
  pending = { kind, value };
};
function take<T extends number | string>(kind: Asked["kind"]): T | null {
  if (pending?.kind !== kind) return null;
  const v = pending.value as T;
  pending = null;
  return v;
}

const SIXES_MATCH_EVENT = "hl:sixes-match";

/** A 6v6 official's page, in the ETF2L tab in 6v6 (the parity pass): from a
 *  6v6 profile's Career. */
export function openSixesMatch(matchId: number) {
  ask("sixes-match", matchId);
  setTabFormat("etf2l", "6s");
  goTo("etf2l");
  window.dispatchEvent(new CustomEvent<number>(SIXES_MATCH_EVENT, { detail: matchId }));
}

/** For the 6v6 tab: the official asked for before it was first shown. */
export function takePendingSixesMatch(): number | null {
  return take<number>("sixes-match");
}

/** For the 6v6 tab: an official asked for while it is mounted. */
export function onOpenSixesMatch(open: (matchId: number) => void): () => void {
  const handler = (e: Event) => {
    pending = null;
    open((e as CustomEvent<number>).detail);
  };
  window.addEventListener(SIXES_MATCH_EVENT, handler);
  return () => window.removeEventListener(SIXES_MATCH_EVENT, handler);
}

const PLAYER_EVENT = "hl:player";

/** The ETF2L tab's Players, on one player's profile (Q40's "Open profile"). */
export function openPlayer(accountId: number) {
  ask("player", accountId);
  goTo("etf2l");
  window.dispatchEvent(new CustomEvent<number>(PLAYER_EVENT, { detail: accountId }));
}

/** For the Players page: the player asked for before it was first shown. */
export function takePendingPlayer(): number | null {
  return take<number>("player");
}

/** For the ETF2L tab: whether a player is waiting to be shown, so it opens
 *  on Players. Leaves the player for the Players page to take. */
export function hasPendingPlayer(): boolean {
  return pending?.kind === "player";
}

/** For the ETF2L tab: a player was asked for, so show Players. Unlike
 *  `onOpenPlayer` it leaves the player for the Players page to take. */
export function onPlayerAsked(show: () => void): () => void {
  const handler = () => show();
  window.addEventListener(PLAYER_EVENT, handler);
  return () => window.removeEventListener(PLAYER_EVENT, handler);
}

/** For the Players page: a player asked for while it is mounted. */
export function onOpenPlayer(open: (accountId: number) => void): () => void {
  const handler = (e: Event) => {
    pending = null;
    open((e as CustomEvent<number>).detail);
  };
  window.addEventListener(PLAYER_EVENT, handler);
  return () => window.removeEventListener(PLAYER_EVENT, handler);
}

const TEAM_EVENT = "hl:team";

/** The ETF2L tab, on one team's page (from a match header). */
export function openTeam(teamId: number) {
  ask("team", teamId);
  goTo("etf2l");
  window.dispatchEvent(new CustomEvent<number>(TEAM_EVENT, { detail: teamId }));
}

/** For the ETF2L tab: the team asked for before it was first shown. */
export function takePendingTeam(): number | null {
  return take<number>("team");
}

/** For the ETF2L tab: a team asked for while it is mounted. */
export function onOpenTeam(open: (teamId: number) => void): () => void {
  const handler = (e: Event) => {
    pending = null;
    open((e as CustomEvent<number>).detail);
  };
  window.addEventListener(TEAM_EVENT, handler);
  return () => window.removeEventListener(TEAM_EVENT, handler);
}

const SEASON_EVENT = "hl:season";

/** The ETF2L tab, on one season's page (Q60: from a bookmark). */
export function openSeason(season: number) {
  ask("season", season);
  goTo("etf2l");
  window.dispatchEvent(new CustomEvent<number>(SEASON_EVENT, { detail: season }));
}

/** For the ETF2L tab: the season asked for before it was first shown. */
export function takePendingSeason(): number | null {
  return take<number>("season");
}

/** For the ETF2L tab: a season asked for while it is mounted. */
export function onOpenSeason(open: (season: number) => void): () => void {
  const handler = (e: Event) => {
    pending = null;
    open((e as CustomEvent<number>).detail);
  };
  window.addEventListener(SEASON_EVENT, handler);
  return () => window.removeEventListener(SEASON_EVENT, handler);
}

const RGL_EVENT = "hl:rgl";
export type RglPlace = { kind: "team" | "season" | "match"; id: number } | { kind: "player"; steamId: string };
let pendingRgl: RglPlace | null = null;

/** The RGL tab, on one team's, season's, match's or player's page. */
export function openRgl(to: RglPlace) {
  pendingRgl = to;
  goTo("rgl");
  window.dispatchEvent(new CustomEvent<RglPlace>(RGL_EVENT, { detail: to }));
}

/** For the RGL tab: the page asked for before it was first shown. */
export function takePendingRgl(): RglPlace | null {
  const p = pendingRgl;
  pendingRgl = null;
  return p;
}

/** For the RGL tab: a page asked for while it is mounted. */
export function onOpenRgl(open: (to: RglPlace) => void): () => void {
  const handler = (e: Event) => {
    pendingRgl = null;
    open((e as CustomEvent<RglPlace>).detail);
  };
  window.addEventListener(RGL_EVENT, handler);
  return () => window.removeEventListener(RGL_EVENT, handler);
}

const TOURNAMENT_EVENT = "hl:tournament";

/** The ETF2L tab, on one tournament's page (from a player's tournaments). */
export function openTournament(name: string) {
  ask("tournament", name);
  goTo("etf2l");
  window.dispatchEvent(new CustomEvent<string>(TOURNAMENT_EVENT, { detail: name }));
}

/** For the ETF2L tab: the tournament asked for before it was first shown. */
export function takePendingTournament(): string | null {
  return take<string>("tournament");
}

/** For the ETF2L tab: a tournament asked for while it is mounted. */
export function onOpenTournament(open: (name: string) => void): () => void {
  const handler = (e: Event) => {
    pending = null;
    open((e as CustomEvent<string>).detail);
  };
  window.addEventListener(TOURNAMENT_EVENT, handler);
  return () => window.removeEventListener(TOURNAMENT_EVENT, handler);
}

const LEAGUE_MATCH_EVENT = "hl:league-match";

/** The ETF2L tab, on one official's match page, with its logs (Flashy: a
 *  player's or team's latest officials could not be opened). */
export function openLeagueMatch(matchId: number) {
  ask("league-match", matchId);
  goTo("etf2l");
  window.dispatchEvent(new CustomEvent<number>(LEAGUE_MATCH_EVENT, { detail: matchId }));
}

/** For the ETF2L tab: the official asked for before it was first shown. */
export function takePendingLeagueMatch(): number | null {
  return take<number>("league-match");
}

/** For the ETF2L tab: an official asked for while it is mounted. */
export function onOpenLeagueMatch(open: (matchId: number) => void): () => void {
  const handler = (e: Event) => {
    pending = null;
    open((e as CustomEvent<number>).detail);
  };
  window.addEventListener(LEAGUE_MATCH_EVENT, handler);
  return () => window.removeEventListener(LEAGUE_MATCH_EVENT, handler);
}

/** Open a page; `section` scrolls to `#guide-<section>` on it once drawn
 *  (a tip's "How it's decided", Q80). */
export function goTo(page: Destination, section?: string) {
  window.dispatchEvent(new CustomEvent<Destination>(EVENT, { detail: page }));
  if (section) {
    let tries = 0;
    const look = () => {
      const el = document.getElementById(`guide-${section}`);
      // Once the page above it has loaded, so the spot does not move after.
      const loading = document.querySelector(".rg-page .loading");
      if (el && (!loading || tries > 40)) el.scrollIntoView({ behavior: "smooth", block: "start" });
      else if (tries++ < 80) window.setTimeout(look, 50);
    };
    window.setTimeout(look, 50);
  }
}

/** For the app shell: call `open` whenever something asks for a page. */
export function onGoTo(open: (page: Destination) => void): () => void {
  const handler = (e: Event) => open((e as CustomEvent<Destination>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}

/** Who Compare shows (Q92): two account numbers, the first usually you. */
let comparing: [number | null, number | null] = [null, null];
const COMPARE_EVENT = "hl:compare";

/** Compare two players side by side. */
export function openCompare(a: number | null, b: number | null) {
  comparing = [a, b];
  goTo("compare");
  window.dispatchEvent(new CustomEvent(COMPARE_EVENT));
}

export function comparePair(): [number | null, number | null] {
  return comparing;
}

export function onCompare(f: () => void): () => void {
  window.addEventListener(COMPARE_EVENT, f);
  return () => window.removeEventListener(COMPARE_EVENT, f);
}

/** The full scouting report's team (Flashy, 13 Dec 2026), and whether to
 *  build it (find and import their matches) on opening. */
let scouting: { teamId: number; fixtureTime: number | null; build: boolean } | null = null;
const SCOUT_EVENT = "hl:scout";

/** The full scouting report on a team: `build` starts its import first. */
export function openScout(teamId: number, fixtureTime: number | null, build: boolean) {
  scouting = { teamId, fixtureTime, build };
  goTo("scout");
  window.dispatchEvent(new CustomEvent(SCOUT_EVENT));
}

export function scoutTarget(): { teamId: number; fixtureTime: number | null; build: boolean } | null {
  return scouting;
}

/** The import has started: going back and forth does not start it again. */
export function scoutBuilt() {
  if (scouting) scouting = { ...scouting, build: false };
}

export function onScout(f: () => void): () => void {
  window.addEventListener(SCOUT_EVENT, f);
  return () => window.removeEventListener(SCOUT_EVENT, f);
}

/** A match page, scrolled to its round replay and the replay opened. */
export function openReplayOf(logId: number, open: (logId: number) => void) {
  open(logId);
  let tries = 0;
  const look = () => {
    const el = document.getElementById("sec-replay");
    if (el) {
      window.dispatchEvent(new CustomEvent("hl:fold-open", { detail: "replay" }));
      // Panels above it keep arriving for a moment: settle on it again
      // until they have.
      for (const ms of [60, 700, 1600, 3000]) window.setTimeout(() => document.getElementById("sec-replay")?.scrollIntoView({ block: "start" }), ms);
    } else if (tries++ < 100) window.setTimeout(look, 80);
  };
  window.setTimeout(look, 80);
}
