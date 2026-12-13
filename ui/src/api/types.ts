// Mirrors the serde shapes in `src-tauri` and `hl-core`.
//
// Hand-written for now. Once the type surface grows past a handful of structs
// (M1, when match data lands) generate these from Rust with ts-rs or specta
// instead of maintaining two copies.

/** SteamID64, as a string: it exceeds JavaScript's safe integer range. */
export type SteamId64 = string;

export interface AppConfig {
  steamid: SteamId64 | null;
  tfPath: string | null;
}

export interface DemoDir {
  path: string;
  demoCount: number;
}

export interface TfPathInfo {
  path: string;
  valid: boolean;
  /** Both `tf` and `tf/demos` — real installs accumulate demos in each. */
  demoDirs: DemoDir[];
  cfgDir: string | null;
  /** Total across every entry in `demoDirs`. */
  demoCount: number;
  notes: string[];
}

/** The owner's name and picture, from ETF2L or Steam's public profile. */
export interface Owner {
  steamid64: string;
  name: string | null;
  /** A data: URL. */
  avatar: string | null;
}

export interface AppStatus {
  version: string;
  dbPath: string;
  ready: boolean;
  config: AppConfig;
  /** Set only when this database is empty and a backup beside it is not. */
  restore: RestoreOffer | null;
}

/** Why the app is asking before it does anything else, and what it can offer. */
export interface RestoreOffer {
  /** `empty` — the database opened and holds nothing.
   *  `unreadable` — it would not open at all and was moved aside. */
  reason: "empty" | "unreadable";
  /** Where the unreadable file went: `<path>|<the error>`. */
  setAside: string | null;
  /** The backup on offer; null when there is nothing to go back to. */
  backup: BackupOffer | null;
}

export interface BackupOffer {
  path: string;
  bytes: number;
  /** Unix seconds. */
  madeAt: number;
  /** Matches inside it. */
  matches: number;
}

/** What every failed command rejects with. */
export interface CmdError {
  kind: string;
  message: string;
}

export function isCmdError(e: unknown): e is CmdError {
  return typeof e === "object" && e !== null && "kind" in e && "message" in e;
}

export function errorMessage(e: unknown): string {
  if (isCmdError(e)) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

// ---- M1: matches and sync ---------------------------------------------------

export interface MyLine {
  team: "Red" | "Blue";
  mainClass: string | null;
  kills: number;
  deaths: number;
  assists: number;
  dmg: number;
  timeS: number;
  result: "W" | "L" | "T";
  /** Hits over shots on the main class, where the log has 30 shots or more. */
  accuracy?: number | null;
  /** The rest of the owner's line, for the list's optional columns (an
   *  older backend leaves them out). */
  dt?: number;
  hr?: number;
  heal?: number;
  ubers?: number;
  drops?: number;
  headshots?: number;
  headshotsHit?: number;
  backstabs?: number;
  airshots?: number;
  medkits?: number;
  medkitsHp?: number;
  sentries?: number;
  cpc?: number;
  ic?: number;
  lks?: number;
  suicides?: number;
  /** Sentries destroyed, from the server log. */
  sentryKills?: number | null;
}

export interface MatchSummary {
  logId: number;
  playedAt: number | null;
  map: string | null;
  title: string | null;
  durationS: number | null;
  format: string | null;
  league: string | null;
  etf2lMatchId: number | null;
  demosTfId: number | null;
  redScore: number | null;
  blueScore: number | null;
  /** A demo on this machine is linked to the match. */
  hasDemo: boolean;
  /** Null when the owner does not appear in the log. */
  me: MyLine | null;
  /** Official, scrim or pug. Null outside Highlander, or when you did not play. */
  context: MatchContext | null;
  /** The maps played, in order; more than one for a combined log. */
  maps: string[];
  /** How many per-round logs this one was combined from. */
  parts: number;
  /** Your rating in this match on your main class, where it has one. */
  rating: number | null;
  /** The map as the stat scales name it, for the DPM and accuracy colours. */
  mapKey?: string | null;
  /** Under a `killed:`/`diedto:` sort (Q61): your kills on that class, or
   *  deaths to it. Null otherwise, or with no server log. */
  classCount: number | null;
}

export interface MatchPage {
  total: number;
  items: MatchSummary[];
}

export interface IndexStats {
  indexed: number;
  superseded: number;
  highlander: number;
  sixes: number;
  other: number;
  unclassified: number;
  officials: number;
  /** Highlander logs downloaded. */
  fetched: number;
  normalized: number;
  /** 6v6 logs downloaded (the 6v6 plan, P1). */
  sixesFetched: number;
  pending: number;
  failed: number;
  /** Deleted on logs.tf, or out of tries: no longer asked for. */
  givenUp?: number;
  /** Old logs the two-year window is holding back; 0 on full history. */
  outsideWindow: number;
}

/** Streamed on `sync://progress`. Mirrors `hl_ingest::Progress`. */
export type Progress =
  | { kind: "indexing"; source: string; rows: number }
  | { kind: "indexed"; trendsRows: number; logstfRows: number; superseded: number }
  | { kind: "fetching"; done: number; total: number; logId: number }
  | { kind: "fetchFailed"; logId: number; error: string }
  | { kind: "reprocessing"; done: number; total: number }
  | { kind: "rating"; done: number; total: number }
  | { kind: "etf2l"; done: number; total: number }
  | { kind: "rawLogs"; done: number; total: number }
  /** A short stage with no count: named, with an indeterminate bar. */
  | { kind: "stage"; what: string }
  /** Fights: who was in each one, and what each kill's state was. */
  | { kind: "fights"; done: number; total: number }
  /** Demos being read for aim, routes and deaths. The slowest phase there is. */
  | {
      kind: "readingDemos";
      done: number;
      total: number;
      logId: number | null;
      /** The match being read, to name it on the card. */
      what?: { map: string | null; playedAt: number | null; kind: string | null; opponent: string | null } | null;
    }
  /** The per-map logs a combined log was built from. */
  | { kind: "parts"; done: number; total: number }
  /** A source could not be reached; the sync carries on without it. */
  | { kind: "sourceFailed"; source: string; error: string }
  /** Downloading stopped early because the server stopped answering. */
  | { kind: "gaveUp"; source: string; done: number; total: number; what: "logs" | "raw server logs" | "combined logs' parts" }
  /** logs.tf refused us: new logs come from more.tf's copy instead. */
  | { kind: "standIns"; done: number; total: number }
  /** A rebuild reading every log's player numbers again. */
  | { kind: "playerNumbers"; done: number; total: number };

/** One source's last sync, from `sync_state`. */
export interface SourceState {
  source: string;
  cursor: string | null;
  /** UTC, "YYYY-MM-DD HH:MM:SS". */
  lastRunAt: string | null;
  lastError: string | null;
}

/** One finished sync, rebuild or re-rate. */
export interface RunRecord {
  kind: JobKind;
  /** Unix seconds, when it finished. */
  at: number;
  seconds: number;
  fetched: number;
  failed: number;
  error: string | null;
  problems: string[];
}

/** Settings > Diagnostics. */
export interface Diagnostics {
  version: string;
  model: string;
  dataDir: string;
  logFile: string | null;
  logDir: string;
  stats: IndexStats;
  /** [model version, the owner's rated games], oldest first. */
  rated: Array<[string, number]>;
  sources: SourceState[];
  runs: RunRecord[];
}

/** The owner's games under the model before this one and this one. */
export interface ModelShift {
  before: string;
  after: string;
  classes: Array<{ class: string; games: number; before: number; after: number }>;
  games: Array<{ logId: number; class: string; map: string | null; playedAt: number | null; before: number; after: number }>;
}

/** One component of a class's model, for "How ratings work". */
export interface ComponentGuide {
  key: string;
  label: string;
  unit: string;
  higherIsBetter: boolean;
  /** Its share of the class's rating, 0 to 1. */
  share: number;
  group: "fragging" | "survival" | "teamplay" | "objective" | "medic" | "speciality";
  /** logs.tf's summary, or the raw server log. */
  source: "log" | "serverLog";
  description: string;
}

export interface ClassGuide {
  class: string;
  ownModel: boolean;
  /** Biggest share first. */
  components: ComponentGuide[];
}

/** Every class's model as the rating uses it, from the live weights. */
export interface RatingGuide {
  modelVersion: string;
  ratingSpread: number;
  minMinutes: number;
  classes: ClassGuide[];
  /** What killing each class is worth, before map and side. */
  victimValues: [string, number][];
  glossary: ComponentGuide[];
}

/** One answer of the 6v6 player search (hl_ingest::sixes_rating::search). */
export interface SixesHit {
  accountId: number;
  name: string;
  /** The main role with the most rated games. */
  role: string | null;
  games: number;
  average: number | null;
}

/** One part of a 6v6 role's model (hl_ingest::sixes_guide). */
export interface SixesGuideComponent {
  key: string;
  /** Its share of the role's model, 0 to 1. */
  share: number;
  /** What it counts for in a rating today; 0 while not measured. */
  counts: number;
  measured: boolean;
  higherIsBetter: boolean;
}

export interface SixesGuideRole {
  /** "pocket", or "off:heavy" for an off-class. */
  role: string;
  off: boolean;
  /** Biggest share first. */
  components: SixesGuideComponent[];
}

/** "How ratings work" for 6v6: each role's model from the 6v6 weights. */
export interface SixesGuide {
  modelVersion: string;
  minMinutes: number;
  offMinMinutes: number;
  /** The round-win table is measured: round impact counts, kills valued by who died. */
  roundWin: boolean;
  victimValues: [string, number][];
  roles: SixesGuideRole[];
}

/** One ETF2L division's part of the league sample. */
export interface LeagueTier {
  tier: number;
  division: string;
  matches: number;
  logs: number;
  jsonLogstf: number;
  /** From drops.tf (by Icewind): logs.tf's own JSON. */
  jsonDropstf: number;
  jsonMoretf: number;
  raw: number;
  rawMissing: number;
  maps: number;
  rosters: number;
  oldest: number | null;
  newest: number | null;
}

/** An ETF2L team, as a profile shows it. */
export interface CatTeam {
  id: number;
  name: string;
  avatar: string | null;
}

/** A division, and its tier: 0 Premiership, 1 High, 2 Mid, 3 Low, 4 Open. */
export interface CatDivision {
  name: string;
  tier: number;
}

/** One row of a player search across the catalogue. */
export interface CatalogueHit {
  accountId: number;
  name: string;
  highest: CatDivision | null;
  mainClass: string | null;
  /** Gold, silver, bronze. */
  medals: [number, number, number];
  officials: number;
  lastSeen: number | null;
}

export interface PlayerSeason {
  season: number;
  seasonName: string;
  division: string;
  tier: number | null;
  team: CatTeam;
  played: number;
  won: number;
  lost: number;
  place: number | null;
  /** Only ever a merc for this team that season. */
  merc?: boolean;
  /** On the roster, but left before the team's last match of the season (Q48). */
  leftEarly?: boolean;
}

/** One stay on a team, from ETF2L's transfers (Q48). `to` null: still on it. */
export interface Stay {
  teamId: number;
  teamName: string;
  teamType: string | null;
  accountId: number | null;
  name: string;
  /** Null when ETF2L has no join: a founder, or older than its records. */
  from: number | null;
  to: number | null;
}

/** One join or leave on a team's roster. */
export interface TransferRow {
  time: number;
  joined: boolean;
  name: string;
  accountId: number | null;
  /** The leader who made the change, when not the player themselves. */
  by: string | null;
}

/** An upcoming official (Q48), with the pairing's record from clan1's side. */
export interface Fixture {
  matchId: number;
  time: number;
  competition: string;
  season: number | null;
  division: string | null;
  tier: number | null;
  round: string | null;
  week: number | null;
  clan1: { id: number; name: string; avatar: string | null };
  clan2: { id: number; name: string; avatar: string | null };
  /** Empty while the maps are still to be picked. */
  maps: string[];
  h2h: LeagueRecord;
}

/** One ETF2L Highlander news post (Q74). */
export interface NewsItem {
  id: number;
  time: number;
  title: string;
  link: string;
  excerpt: string;
  image: string | null;
}

/** A news post to read: its HTML, built into the page by `NewsPost.tsx`. */
export interface NewsPost extends NewsItem {
  html: string;
}

/** One of RGL's NA Highlander seasons (PLAN §30). */
export interface RglSeasonItem {
  id: number;
  name: string;
}

export interface RglTeam {
  id: number;
  name: string;
  tag: string | null;
  /** RGL's final placing; 99 for a team that dropped out. */
  finalRank: number | null;
  /** Where the team was seeded, in a season still running. */
  seeding: number | null;
  teamStatus: string | null;
}

/** An RGL season: its map pool and each division's teams, best first. */
export interface RglSeason {
  id: number;
  name: string;
  maps: string[];
  divisions: { name: string; tier: string | null; teams: RglTeam[] }[];
}

export interface RglMember {
  name: string;
  steamId: string;
  isLeader: boolean;
  joinedAt: string | null;
  leftAt: string | null;
}

export interface RglMatch {
  matchId: number;
  matchDate: string | null;
  /** "Week 1 - Vigil". */
  matchName: string | null;
  /** RGL's name for the division ("Advanced"). */
  divisionName?: string | null;
  seasonId?: number | null;
  /** "HL Season 25". */
  seasonName?: string | null;
  isForfeit: boolean;
  winner: number | null;
  teams: { teamId: number; teamName: string; teamTag: string | null; isHome: boolean }[];
  maps: { mapName: string; homeScore: number | null; awayScore: number | null }[];
}

/** A match page's lineups, earlier meetings and logs. */
export interface RglMatchMore {
  /** Each team's roster on the match's date, in the match's team order. */
  /** `ids`: the team's ids in the seasons read for meetings, its own first. */
  lineups: { teamId: number; ids: number[]; players: RglMember[] }[];
  /** Earlier matches between the two teams, newest first. */
  meetings: RglMatch[];
  logs: { logId: number; title: string; map: string; playedAt: number; stored: boolean }[];
  /** Why there are no logs, when they were not looked for. */
  logsWhy: "notPlayed" | "forfeit" | "tooSoon" | "resting" | "unavailable" | "noRoster" | null;
}

/** ETF2L 6v6's current season (prototype). */
export interface SixesRow {
  id: number;
  name: string;
  country: string | null;
  mapsPlayed: number;
  mapsWon: number;
  mapsLost: number;
  gcWon: number;
  gcLost: number;
  penalty: number;
  score: number;
  byes: number;
  seededPoints: number;
  dropped: boolean;
}
export interface SixesDivision {
  name: string;
  system: "roundRobin" | "swiss";
  competitionId: number;
  teams: SixesRow[];
}
export interface SixesTeam {
  id: number;
  name: string;
  avatar: string | null;
}

/** One official of the current 6v6 season, played or to come (the 6v6 plan, P2). */
export interface SixesMatch {
  id: number;
  competitionId: number;
  system: "roundRobin" | "swiss";
  division: string | null;
  tier: number | null;
  week: number | null;
  round: string | null;
  time: number | null;
  clan1: SixesTeam;
  clan2: SixesTeam;
  /** ETF2L's score: league points over the two maps (a map won 2, drawn 1). */
  r1: number | null;
  r2: number | null;
  defaultWin: boolean;
  maps: string[];
  played: boolean;
}

export interface SixesMatches {
  season: string;
  matches: SixesMatch[];
}

/** One player's role in a 6v6 log (the 6v6 plan, P3). */
export interface StoredRole {
  accountId: number;
  /** "pocket", "roamer", "pocket_scout", "flank_scout", "demoman", "medic" or "off:<class>". */
  role: string;
  /** "healspread", "class" or "hand". */
  method: string;
  confidence: number | null;
  seconds: number | null;
  byHand: boolean;
}

/** A 6v6 match's numbers (the 6v6 plan, P4). */
export interface SixesPlayerStats {
  accountId: number;
  team: string;
  mainClass: string | null;
  minutes: number;
  dpm: number | null;
  dtm: number | null;
  damageRatio: number | null;
  airshots: number | null;
  deaths: number;
  medicDeaths: number | null;
  stickyKills: number;
  reflectKills: number;
  sentryKills: number;
  /** Enemy Medics killed. */
  medicPicks: number | null;
  /** First kills of a fight; null without the raw log. */
  picks: number | null;
  /** Buildings destroyed as Spy; null without the raw log. */
  saps: number | null;
  /** Soldiers and Demomen killed as Heavy; null without the raw log. */
  denies: number | null;
  /** Übers pressured out, caps without the Medic, Sniper damage on the combo: proposed in P4, agreed by boSe. and rated from s3. */
  forcesProposed?: number | null;
  backcapsProposed?: number | null;
  sniperComboDamage?: number | null;
  /** Space created (question 17): share of the team's damage taken, Medic left out. */
  damageTakenShare?: number | null;
  /** Fights where they were their team's first to take damage, of the team's fights. */
  firstIn?: number | null;
  fights?: number | null;
}

export interface SixesMedicStats {
  accountId: number;
  team: string;
  ubers: number;
  drops: number;
  deaths: number;
  healPerMin: number | null;
  /** Healing over the minutes alive: each death timed to its respawn, or 14 s a death without a server log. */
  healPerMinAlive?: number | null;
  /** The time dead was measured from the server log rather than estimated. */
  aliveMeasured?: boolean;
  advantagesLost: number | null;
  deathsAfterUber: number | null;
  avgBuildS: number | null;
}

export interface SixesMatchStats {
  players: SixesPlayerStats[];
  medics: SixesMedicStats[];
}

/** A 6v6 season's honours in one division (the 6v6 plan, P7). */
export interface SixesHonours {
  division: string;
  /** [place, teamId, name], ETF2L's own placings. */
  medals: Array<[number, number, string]>;
  mvp: { accountId: number; name: string | null; role: string; games: number; average: number } | null;
}

/** One row of the 6v6 Players board (the 6v6 plan, P7). */
export interface SixesBoardRow {
  accountId: number;
  name: string | null;
  games: number;
  average: number;
  best: number;
}

/** Where the 6v6 league sample stands (the 6v6 plan, P5). */
export interface SixesSampleStatus {
  enabled: boolean;
  seasonsBack: number;
  counts: { listed: number; downloaded: number; missing: number; oldest: number | null; newest: number | null };
  discoveredAt: number | null;
}

/** The owner's 6v6 profile beyond ratings by role (the 6v6 plan, P7). */
export interface SixesProfile {
  /** The 6v6 seasons' top three the owner's teams finished in. */
  medals: Array<{ season: number; seasonName: string; division: string; place: number; teamId: number; team: string }>;
  best: Array<{ logId: number; role: string; rating: number; map: string | null; playedAt: number | null }>;
  /** Newest season first. */
  seasons: Array<{ season: number; seasonName: string; division: string; teamId: number; team: string; won: number; drawn: number; lost: number }>;
  /** Every 6v6 official played, newest first (the parity pass's Career). */
  officials: Official[];
}

/** A player's 6v6 numbers in depth, in one role (the parity pass). */
export interface SixesDeep {
  role: string;
  /** Newest season first. */
  /** `rank` of `ranked`: their place among the division's players in the role, 3 maps or more. */
  seasons: Array<{ season: number; seasonName: string; division: string; games: number; rating: number; divisionRating: number | null; divisionGames: number; rank: number | null; ranked: number }>;
  /** Most played first. */
  maps: Array<{ map: string; games: number; rating: number; leagueRating: number | null; leagueGames: number }>;
}

/** A 6v6 preview rating (the 6v6 plan, P6). */
export interface SixesRatingRow {
  logId: number;
  accountId: number;
  role: string;
  rating: number;
  score: number;
  minutes: number;
  /** JSON: [component, percentile, share]. */
  parts: string;
}

/** One stretch on an off-class (the 6v6 plan, P3). */
export interface Stint {
  accountId: number;
  class: string;
  /** Seconds from the first round's start. */
  startS: number;
  endS: number;
  round: number;
  /** Teammates on an off-class at some moment of it. */
  matesOff: number;
  /** On 5CP, the points the team held when it began: 1 is defending their last, 4 attacking the enemy's. */
  pointsHeld?: number | null;
}

/** A format as the backend stores it (the 6v6 plan, P0). */
export type StoredFormat = "highlander" | "sixes";

export interface FormatsPlayed {
  formats: StoredFormat[];
  /** False in a build with 6v6 switched off (release builds until its rating ships). */
  sixesEnabled: boolean;
}

export interface SixesSeason {
  name: string;
  competitions: { id: number; name: string; system: "roundRobin" | "swiss" }[];
  pool: string[];
  divisions: SixesDivision[];
}

/** One of RGL's bans. */
export interface RglBan {
  steamId: string;
  alias: string | null;
  createdAt: string | null;
  /** Far in the future (3026) for a permanent ban. */
  expiresAt: string | null;
  reason: string | null;
}

/** An RGL team's page: roster, results, and its other seasons' ids. */
export interface RglTeamPage {
  id: number;
  name: string;
  tag: string | null;
  seasonId: number;
  seasonName: string | null;
  division: string | null;
  tier: string | null;
  finalRank: number | null;
  status: string | null;
  players: RglMember[];
  linked: number[];
  matches: RglMatch[];
}

export interface RglTeamSeason {
  id: number;
  name: string;
  tag: string | null;
  seasonId: number;
  seasonName: string;
  division: string | null;
  finalRank: number | null;
}

export interface RglPlayerSeason {
  seasonId: number;
  seasonName: string;
  division: string | null;
  tier: string | null;
  teamId: number;
  teamName: string;
  teamTag: string | null;
  startedAt: string | null;
  leftAt: string | null;
  wins: number;
  losses: number;
}

/** An RGL season's card: its best division's top three, best first;
 *  empty while it is played. */
export interface RglSeasonCard {
  id: number;
  maps: number;
  /** Teams in its best division (`division`), not the season's. */
  teams: number;
  /** Teams in every division, byes left out; null when a division could not be read. */
  totalTeams: number | null;
  /** How many divisions it has. */
  divisions: number;
  /** The best division's name ("Invite"), which `teams` counts. */
  division: string | null;
  /** Every division decided. */
  over: boolean;
  /** Matches played or scheduled so far; 0 means it has not started. */
  matches: number;
  /** Its first and last match, unix seconds; null before RGL has scheduled any. */
  firstMatch: number | null;
  lastMatch: number | null;
  /** How many maps a match has, as its first match shows. */
  mapsPerMatch: number | null;
  podium: RglTeam[];
}

/** A player RGL's name search found. */
export interface RglPlayerHit {
  steamId: string;
  name: string;
  avatar: string | null;
}

/** An NA Highlander team RGL's name search found. */
export interface RglTeamHit {
  id: number;
  name: string;
  tag: string | null;
  seasonId: number;
  seasonName: string;
  division: string | null;
  finalRank: number | null;
}

/** An RGL player, NA Highlander's seasons newest first. */
export interface RglPlayer {
  steamId: string;
  name: string;
  avatar: string | null;
  banned: boolean;
  probation: boolean;
  seasons: RglPlayerSeason[];
}

/** Wins and losses, forfeits apart (hl_ingest::rgl::RglRecord). */
export interface RglRecord {
  won: number;
  lost: number;
  forfeitsWon: number;
  forfeitsLost: number;
}

/** A team across its linked seasons (hl_ingest::rgl::team_history). */
export interface RglTeamHistory {
  /** Every id the team played under in the seasons read. */
  teamIds: number[];
  /** Newest first. */
  seasons: {
    teamId: number;
    name: string;
    tag: string | null;
    seasonId: number;
    seasonName: string;
    division: string | null;
    tier: string | null;
    finalRank: number | null;
    record: RglRecord;
  }[];
  total: RglRecord;
  formerNames: string[];
  /** Seasons the team has in all, read or not. */
  seasonsLinked: number;
  firstSeason: string | null;
  /** More seasons exist than were read, so totals cover the newest only. */
  capped: boolean;
  opponents: { name: string; tag: string | null; won: number; lost: number; teamId: number; last: string | null }[];
  maps: { map: string; won: number; lost: number; roundsFor: number; roundsAgainst: number }[];
  /** Every decided match of the seasons read, newest first. */
  matches: RglMatch[];
}

/** A podium finish of a team the player was on at the season's end. */
export interface RglMedal {
  seasonId: number;
  seasonName: string;
  teamId: number;
  teamName: string;
  division: string | null;
  /** 1, 2 or 3. */
  place: number;
}

/** A decided match of a team the player was on, played while they were. */
export interface RglFormMatch {
  /** The player's team in it. */
  teamId: number;
  match: RglMatch;
}

/** What a player's RGL page reads beyond their profile: podiums and recent results. */
export interface RglPlayerMore {
  medals: RglMedal[];
  /** Newest first. */
  form: RglFormMatch[];
}

/** One of ETF2L's other Highlander tournaments: a one-night, Experimental,
 *  Nations' or preseason cup (hl_ingest::cups). */
export interface LeagueCup {
  name: string;
  kind: "preseason" | "one-night" | "experimental" | "nations" | "open" | "other";
  first: number | null;
  last: number | null;
  matches: number;
  teams: number;
  /** Each bracket's name, in the order its first match was played. */
  brackets: string[];
  /** Whoever won each bracket's Grand Final. */
  winners: Array<{ bracket: string; team: { id: number; name: string; avatar: string | null } }>;
}

export interface CupResult extends ResultRow {
  bracket: string;
}

export interface LeagueCupPage extends LeagueCup {
  /** Every match, oldest first. */
  results: CupResult[];
}

/** A played official, any team's (Q74). */
export interface ResultRow {
  matchId: number;
  time: number;
  season: number;
  division: string | null;
  tier: number | null;
  round: string | null;
  week: number | null;
  /** "regular", "Playoffs", "3rd Place", "Qualifiers", "Cup". */
  stage: string;
  /** ETF2L's name for the competition: a league season's, or a cup's. */
  competition: string;
  clan1: { id: number; name: string; avatar: string | null };
  clan2: { id: number; name: string; avatar: string | null };
  r1: number | null;
  r2: number | null;
  defaultWin: boolean;
}

/** An ETF2L recruitment post, Highlander (Q74). */
export interface RecruitPost {
  id: number;
  name: string;
  classes: string[];
  skill: string | null;
  comments: number;
  lastComment: number | null;
  avatar: string | null;
  /** A player's account, to open their profile. */
  accountId: number | null;
  /** A team's ETF2L id, to open its page. */
  teamId: number | null;
  link: string;
}

/** A recruitment post as its page shows it: message, dates, comments. */
export interface RecruitDetail {
  link: string;
  posted: number | null;
  postedBy: string | null;
  lastOnline: number | null;
  /** The message as HTML, built into the page like a news post. */
  html: string;
  history: Array<{ action: string; team: string; teamId: number | null; time: number | null }>;
  comments: EtfComment[];
}

/** A comment under an etf2l.org page; `staff` for ETF2L's own notices. */
export interface EtfComment {
  author: string;
  teams: string;
  time: number | null;
  html: string;
  staff?: boolean;
}

/** An official's etf2l.org page: schedule, maps, demos, comments. */
export interface Etf2lMatchPage {
  link: string;
  roundFrom: number | null;
  roundTo: number | null;
  scheduleDeadline: number | null;
  resultDeadline: number | null;
  scheduled: number | null;
  submitted: number | null;
  submittedBy: string | null;
  maps: Array<{ map: string | null; image: string | null; score: [number, number] | null; logs: number[] }>;
  demos: Array<{ label: string; link: string }>;
  comments: EtfComment[];
  /** The page's own head, for an official older than the seasons read. */
  competition: string | null;
  round: string | null;
  teams: Array<{ id: number; name: string }>;
  score: [number, number] | null;
  /** Logs in the maps that are in your matches: opened in the app. */
  storedLogs: number[];
}

export interface Recruitment {
  players: RecruitPost[];
  teams: RecruitPost[];
}

/** One official for the match page (Q74). */
export interface LeagueMatch extends ResultRow {
  maps: Array<{ map: string; clan1: number; clan2: number; goldenCap: boolean }>;
  players: LineupPlayer[];
  /** Earlier officials between the two, from clan1's side. */
  meetings: Array<{ matchId: number; time: number | null; season: number; division: string | null; round: string | null; scoreA: number | null; scoreB: number | null; defaultWin: boolean }>;
  logs: Array<{ logId: number; map: string | null; stored: boolean }>;
  url: string;
}

/** One player of an official's lineup. */
export interface LineupPlayer {
  accountId: number;
  name: string;
  /** For a merc, the side the logs put them on; null when no log does. */
  teamId: number | null;
  class: string | null;
  rating: number | null;
  /** Played for a team they were not on (ETF2L: "Unrostered"). */
  merc?: boolean;
  /** A merc's first official after this one as a rostered player: the team
   *  they mercked for if they ever joined it, else the first other. */
  joined?: { teamId: number; name: string; matchId: number; time: number; season: number } | null;
}

/** A team found by name (Q74). */
export interface TeamHit {
  teamId: number;
  name: string;
  country: string | null;
  avatar: string | null;
  officials: number;
  lastSeason: number | null;
  lastPlayed: number | null;
}

/** What the startup look found, before any sync. */
export interface NewLogs {
  count: number;
  source: string;
  /** When the app was last opened before now. */
  since: number | null;
}

/** A team as ETF2L's API has it (Q48). */
export interface TeamInfo {
  tag: string | null;
  homepage: string | null;
  steamGroup: string | null;
  /** Oldest first. */
  formerNames: Array<{ from: string; to: string; time: number }>;
  /** Who is on the team now; role as ETF2L has it: Leader, Deputy, Member, Buddy, Inactive. */
  members: Array<{ accountId: number | null; name: string; role: string }>;
  /** Cups entered, newest first; place from ETF2L's awards. */
  cups: Array<{ name: string; division: string | null; tier: number | null; place: string | null; competitionId: number }>;
  fetchedAt: number | null;
}

export interface TeamTransfers {
  /** Newest first. */
  rows: TransferRow[];
  /** The current roster first, longest on the team first; then who left. */
  stays: Stay[];
  fetchedAt: number | null;
}

export interface Medal {
  season: number;
  seasonName: string;
  division: string;
  tier: number | null;
  /** 1 gold, 2 silver, 3 bronze. */
  place: number;
  team: CatTeam;
  how: string;
}

/**
 * A season award (the MVP research, October 2026): the Season MVP (the
 * champions' best), an EVP (one of the division's best seasons, any team),
 * or the best of a class (the top of its season table).
 */
export interface Mvp {
  season: number;
  seasonName: string;
  division: string;
  tier: number | null;
  class: string;
  accountId: number;
  team: CatTeam;
  /** Their team won the division. */
  won: boolean;
  /** The Season MVP. */
  event: boolean;
  kind: "season" | "evp" | "class";
  /** What decided it: the Season MVP's blend, else the season rating. */
  score: number;
  /** Every official on the class, playoffs 1.5x and the final 2x, pulled towards 1.00. */
  seasonRating: number;
  officials: number;
  seasonMaps: number;
  finalRating: number | null;
  /** Logs of the final: one per KOTH round, one per stopwatch half. */
  finalMaps: number;
  playoffsRating: number | null;
  playoffsMaps: number;
}

export interface Official {
  matchId: number;
  time: number | null;
  season: number;
  competition: string;
  division: string;
  tier: number | null;
  stage: string;
  round: string | null;
  team: CatTeam;
  opponent: CatTeam;
  scoreFor: number | null;
  scoreAgainst: number | null;
  won: boolean | null;
}

/** A player's profile (Q35): who they are, their teams, divisions and medals. */
export interface PlayerProfile {
  accountId: number;
  steamid64: string;
  name: string;
  aliases: string[];
  country: string | null;
  avatar: string | null;
  declaredClasses: string[];
  playedClasses: [string, number][];
  mainClass: string | null;
  current: PlayerSeason | null;
  highest: CatDivision | null;
  medals: Medal[];
  /** The events they were MVP of. */
  mvps: Mvp[];
  seasons: PlayerSeason[];
  officials: Official[];
  etf2lId: number | null;
  /** Signed up on ETF2L, unix seconds. */
  registered: number | null;
  /** ETF2L's title for them: "Player", "Admin", ... */
  etf2lTitle: string | null;
  /** The ETF2L teams they are on now, every format. */
  etf2lTeams: Etf2lRoster[];
  bans: Etf2lBan[];
}

export interface Etf2lRoster {
  id: number;
  name: string;
  tag: string | null;
  /** "Highlander", "6v6", "Highlander Fun Team", ... */
  kind: string | null;
  country: string | null;
  avatar: string | null;
}

export interface Etf2lBan {
  start: number | null;
  end: number | null;
  reason: string | null;
}

/** A player's career on trends.tf (Q37): Highlander only. */
export interface Career {
  wins: number;
  losses: number;
  ties: number;
  winrate: number | null;
  timeS: number;
  classes: { class: string; wins: number; losses: number; ties: number; winrate: number | null; dpm: number | null; accuracy: number | null; timeS: number }[];
  aliases: [string, number][];
  teams: { league: string; team: string; competitions: string; division: string }[];
}

export interface CareerView {
  career: Career | null;
  fetchedAt: number | null;
  error: string | null;
  url: string;
}

/** One class of a player's ratings (Q36). */
export interface ClassStats {
  class: string;
  games: number;
  career: number;
  recent: number | null;
  recentGames: number;
  best: number;
  /** Component group -> 0-100: the stat bars. */
  groups: [string, number][];
  groupsRecent: boolean;
}

export interface Rank {
  season: number;
  seasonName: string;
  division: string;
  tier: number;
  class: string;
  rank: number;
  of: number;
  avg: number;
  games: number;
}

export interface PlayerStats {
  classes: ClassStats[];
  ranks: Rank[];
}

export interface Rankings {
  season: number;
  seasonName: string;
  division: string;
  tier: number;
  class: string;
  rows: { /** null under 3 officials: listed, greyed out, not ranked. */ rank: number | null; accountId: number; name: string; team: CatTeam | null; games: number; avg: number }[];
  seasons: [number, string][];
  divisions: [number, string][];
}

/** Every player's ETF2L division at the time of a match (Q38). */
/** A player's stay on an RGL Highlander team, from RGL's roster lists. */
export interface RglStint {
  account: number;
  seasonId: number;
  seasonName: string;
  division: string;
  tier: number;
  from: number;
  to: number | null;
  teamId: number;
  teamName: string;
}

export interface MatchDivisions {
  players: Record<number, { tier: number; division: string; season: number; seasonName?: string; exact: boolean; /** "rgl": no ETF2L division, placed by their RGL one. */ league?: "rgl" }>;
  tierNames: Record<number, string>;
}

/** What the league sample's job is doing right now. */
export interface LeagueActivity {
  state: "starting" | "working" | "waiting" | "resting" | "sync" | "paused" | "done";
  doing: string | null;
  nextAt: number | null;
  lastHour: number;
  logstfRestLeft: number | null;
  /** Newest first. */
  recent: { at: number; text: string; ok: boolean }[];
}

/** Where the league sample stands. */
export interface LeagueSample {
  enabled: boolean;
  /** The player catalogue: officials in the window, rosters read, players named. */
  officials: number;
  rostersRead: number;
  players: number;
  discoveredAt: number | null;
  logsListed: number;
  tiers: LeagueTier[];
  bytes: number;
  logstfResting: boolean;
  targetPerTier: number;
}

/** The newest log the owner is in, and whether a sync has seen it. */
export interface NewestLog {
  logId: number;
  source: string;
  known: boolean;
}

/** What a sync or job is: the sync, a rebuild, the rating pass alone, every
 *  demo read again, or the rating the app runs at startup for a new model. */
export type JobKind = "sync" | "reprocess" | "rerate" | "demos" | "startup";

/** Sent once on `sync://done`. */
export interface SyncDone {
  kind: JobKind;
  fetched: number;
  failed: number;
  stats: IndexStats;
  /** What every step did; null for a rebuild (Flashy: a more descriptive
   *  sync card). */
  report?: SyncReport | null;
}

/** One sync, step by step: this sync's own counts, zero for a step with
 *  nothing to do. */
export interface SyncReport {
  partsFetched: number;
  rawFetched: number;
  rawKills: number;
  demosTfLinked: number;
  combinedParts: number;
  etf2lResults: number;
  etf2lDetails: number;
  /** The league's newest officials: logs downloaded and rated. */
  leagueLogs?: number;
  leagueRated?: number;
  demosLinked: number;
  demosRead: number;
  demosCleaned: number;
  seconds: number;
  /** Steps that failed outright, with the reason. */
  problems: string[];
}

export interface MatchQuery {
  format: string | null;
  kind: ContextKind | null;
  /** Played between these, unix seconds, inclusive. */
  from: number | null;
  to: number | null;
  limit: number;
  offset: number;
  /** date | kills | deaths | assists | dmg | dpm | kd | rating */
  sort: string | null;
  ascending: boolean;
  /** Your main class in the match, e.g. `sniper`. */
  class: string | null;
  /** A map without its version: `upward` matches `pl_upward_f12`. */
  map: string | null;
  /** Only matches with a SourceTV demo on this machine (Q56). */
  stvOnly?: boolean;
}

/** Q57: a map a player has routes on. */
export interface MapWithLives {
  /** Without its version: `product`. */
  map: string;
  /** The newest version played, for the picture. */
  name: string;
  matches: number;
  lives: number;
}

/** Q57: one life on the map. */
export interface LifeOnMap {
  logId: number;
  playedAt: number | null;
  demoId: number;
  stv: boolean;
  /** Whose life it is. */
  accountId: number;
  class: string | null;
  team: "Red" | "Blue" | null;
  roundNum: number | null;
  died: boolean;
  seconds: number;
  /** `[x, y]` in map units, about four a second. */
  points: Array<[number, number]>;
  /** Q67: their team took a point during the life. */
  capped: boolean;
  /** Q67: began within 20 s of the other team taking a point, same round. */
  afterEnemyCap: boolean;
  /** Q67: others were killing each other just before and just after it began. */
  midFight: boolean;
  /** For a life begun with its round: the seconds since the round began of
   *  each of its first `points`, up to 40 s. Empty otherwise. */
  openingT: number[];
  /** The points before the round began, which `openingT` starts after. */
  openingSkip: number;
  /** The round whose opening it is. */
  openingRound: number | null;
  /** Seconds since the round began of its first kill, for such a life. */
  firstKill: number | null;
}

/** Which of a match's rounds the SourceTV on this machine covers. */
export interface StvCoverage {
  rounds: number[];
  covered: number[];
}

/** A part of a match's SourceTV on demos.tf. */
export interface StvPart {
  demosTfId: number;
  name: string;
  time: number | null;
  duration: number | null;
  /** The match's rounds it covers. */
  rounds: number[];
  /** Its file is already on this machine. */
  here: boolean;
}

/** A match whose SourceTV on this machine leaves rounds out. */
export interface GappyMatch {
  logId: number;
  map: string | null;
  playedAt: number | null;
  rounds: number;
  covered: number[];
  missing: number[];
}

/** Someone else with routes on a map, to compare round openings with. */
export interface MapPlayer {
  accountId: number;
  name: string;
  /** The classes they mainly played there, most matches first. */
  classes: Array<[string, number]>;
  matches: number;
  /** Of those, matches the profile's player played too. */
  shared: number;
}

export interface LivesOnMap {
  map: string;
  matches: number;
  stvMatches: number;
  lives: LifeOnMap[];
}

/** Q69: one demo demos.tf has for a player on a map. */
export interface MassCandidate {
  demosTfId: number;
  /** Upload time, unix seconds. */
  time: number;
  durationS: number | null;
  map: string;
  name: string;
  /** The class they played, when a class was searched for. */
  class: string | null;
  team: "Red" | "Blue" | null;
  /** Already on this machine. */
  here: boolean;
  /** Its match is already in the database. */
  localLog: number | null;
}

export type MassSearchStep =
  | { step: "listing"; page: number; found: number }
  | { step: "classes"; checked: number; of: number; hit: boolean };

export interface MassRunStep {
  batchId: number;
  done: number;
  total: number;
  demosTfId: number | null;
  stage: "log" | "download" | "read";
  bytes: number;
  ofBytes: number | null;
}

export interface MassSummary {
  batchId: number;
  done: number;
  failed: number;
  skipped: number;
  bytesOnDisk: number;
}

export interface MassDemo {
  demosTfId: number;
  demoId: number | null;
  logId: number | null;
  status: "queued" | "done" | "failed" | "skipped";
  error: string | null;
  /** On disk; null once deleted. */
  sizeBytes: number | null;
}

export interface MassBatch {
  batchId: number;
  accountId: number;
  map: string;
  class: string | null;
  createdAt: number;
  finishedAt: number | null;
  /** null until asked; then whether the files are kept. */
  kept: boolean | null;
  demos: MassDemo[];
}

/** Q60: a page kept to come back to. */
export type BookmarkKind = "match" | "player" | "team" | "season" | "rgl_team" | "rgl_season";
export interface Bookmark {
  kind: BookmarkKind;
  /** The log, account, team or season number. */
  id: number;
  /** What the page was called when it was kept. */
  label: string;
  sub?: string | null;
  /** Unix seconds. */
  added?: number;
}

/** The match list's filters, for counting what each class and map holds. */
export interface PlayedFilterQuery {
  stvOnly?: boolean;
  format?: string | null;
  kind?: string | null;
  from?: number | null;
  to?: number | null;
  class?: string | null;
  map?: string | null;
}

/** What the match list's filters can offer, most played first. */
export interface PlayedFilters {
  classes: Array<[string, number]>;
  maps: Array<[string, number]>;
}

// ---- M2: match page -----------------------------------------------------------

export type Team = "Red" | "Blue";

export interface LogFlags {
  realDamage: boolean;
  accuracy: boolean;
  hs: boolean;
  hsHit: boolean;
  bs: boolean;
  cp: boolean;
  dt: boolean;
  airshots: boolean;
  hr: boolean;
}

/** One component of a rating. `percentile` is already flipped for
 *  lower-is-better components, so higher is always better. */
export interface Part {
  component: string;
  label: string;
  unit: string;
  raw: number;
  percentile: number;
  /** Share of the rating, 0-1. */
  weight: number;
}

/** The weighted average of the component percentiles, measured against every
 *  other player's performances on the class in your stored matches, and put on
 *  the scale HLTV uses: 1.00 is an average game, one standard deviation is
 *  worth 0.25. The `parts` stay percentiles — they are the working. */
export interface Rating {
  class: string;
  /** Around 1.00. */
  score: number;
  minutes: number;
  parts: Part[];
}

export interface Side {
  accountId: number;
  name: string;
  subs: string[];
  timeS: number;
  kills: number;
  deaths: number;
  assists: number;
  dmg: number;
  rating: Rating | null;
}

export interface Matchup {
  class: string;
  left: Side | null;
  right: Side | null;
  /** [left's kills on right, right's kills on left], when attributable. */
  headToHead: [number, number] | null;
  diff: number | null;
  winner: "left" | "right" | "even" | null;
  decisive: boolean;
  involvesMe: boolean;
  /** One percentile point of a part as a rating on this class's own scale
   *  (every class has its own mean and spread); the match's pooled value
   *  where the server did not send it. */
  ratingPerPercentile?: number;
}

export interface PlayerRow {
  accountId: number;
  steamid64: string;
  name: string;
  team: Team;
  mainClass: string | null;
  classes: Array<[string, number]>;
  /** Each class played, longest first, for the class icons' hover card. */
  classLines?: ClassStat[];
  timeS: number;
  kills: number;
  deaths: number;
  assists: number;
  dmg: number;
  dpm: number;
  dt: number;
  hr: number;
  heal: number;
  ubers: number;
  drops: number;
  headshots: number;
  headshotsHit: number;
  backstabs: number;
  airshots: number;
  cpc: number;
  /** Health packs picked up. */
  medkits: number;
  /** Hits over shots on the main class, 0-1, where the log has logs.tf's accuracy stats. */
  accuracy?: number | null;
  /** Seconds of respawn this player's caps cost their own dead (v11: shown, not rated). */
  spawnDelayS?: number | null;
  /** Sentries and all buildings destroyed, from the server log. */
  sentryKills?: number | null;
  buildingKills?: number | null;
  rating: Rating | null;
  isMe: boolean;
}

export interface EventRow {
  atS: number;
  kind: "pointcap" | "charge" | "drop" | "medic_death" | "round_win" | string;
  team: Team | null;
  player: string | null;
  killer: string | null;
  killerIsMe: boolean;
  medigun: string | null;
  point: number | null;
  /** A killstreak's length, for `killstreak` events. */
  value: string | null;
  /** This moment in a linked demo, 5 s early to show the lead-up. */
  jump: Jump | null;
}

export interface RoundRow {
  roundNum: number;
  startOffsetS: number | null;
  lengthS: number | null;
  winner: Team | null;
  firstcap: Team | null;
  redKills: number | null;
  blueKills: number | null;
  redDmg: number | null;
  blueDmg: number | null;
  redUbers: number | null;
  blueUbers: number | null;
  events: EventRow[];
  /** A stopwatch half: each team wore the other's colour. Teams in this row
   *  are still the stable teams; this only says which colour they wore. */
  coloursSwapped: boolean;
  /** The round's start in a linked demo. */
  jump: Jump | null;
}

export interface MatchDetail {
  logId: number;
  title: string | null;
  map: string | null;
  /** The map as the stat scales name it, for per-map percentiles. */
  mapKey?: string | null;
  playedAt: number | null;
  durationS: number;
  redScore: number;
  blueScore: number;
  flags: LogFlags;
  myTeam: Team | null;
  result: "W" | "L" | "T" | null;
  leftTeam: Team;
  matchups: Matchup[];
  players: PlayerRow[];
  rounds: RoundRow[];
  modelVersion: string;
  /** What one percentile point of a component is worth as a rating, so a
   *  breakdown's swings add up to the gap between two ratings. */
  ratingPerPercentile: number;
  /** False until the first rating pass has built the baselines. */
  rated: boolean;
  format: string | null;
  league: string | null;
  etf2lMatchId: number | null;
  demosTfId: number | null;
  /** SourceTV demos on ETF2L's match page, for a match demos.tf has none of (Q48). */
  etf2lDemos?: number;
  weightsWarning: string | null;
  demos: DemoView[];
  context: MatchContext | null;
  /** The maps played, in order, with rounds won on each (stable teams). */
  segments: Segment[];
  /** The per-round logs this one was combined from; empty for a normal log. */
  parts: PartView[];
  /** Where the log came from while logs.tf refused us ("more.tf"), until the
   *  real one replaces it. Absent from older builds' fixtures. */
  standIn?: string | null;
}

/** One of the logs a combined log was built from. */
export interface PartView {
  logId: number;
  title: string | null;
  map: string | null;
  playedAt: number | null;
  durationS: number | null;
  playerCount: number | null;
}

export interface Segment {
  map: string | null;
  firstRound: number;
  lastRound: number;
  rounds: number;
  redWins: number;
  blueWins: number;
}

// ---- M4: demos --------------------------------------------------------------------

/** Where to jump: open the demo with `playdemo`, then `demo_gototick`. */
export interface Jump {
  demoId: number;
  tick: number;
}

export interface DemoView {
  demoId: number;
  fileName: string;
  /** The argument to `playdemo`, relative to tf. */
  playdemoArg: string;
  kind: "pov" | "stv";
  recorder: string | null;
  durationS: number;
  recordedAt: number | null;
  sizeBytes: number;
  method: string;
  /** Share of this match's rounds inside the demo, 0-1. */
  logShare: number;
  markers: number;
  /** Ticks are estimated (STV), not derived from exact file times. */
  approximate: boolean;
  /** The file was deleted to save space (Q23). Everything read from it is
   *  still on the page; watching it needs it downloaded again. */
  deleted: boolean;
}

export interface DemoStats {
  demos: number;
  linked: number;
  stv: number;
  markers: number;
  matchesWithDemo: number;
  /** Demos kept as timelines (Q3), their size, and how many lost the file. */
  timelines: number;
  timelineBytes: number;
  timelinesFileGone: number;
}

export interface DemoIndexSummary {
  scanned: number;
  unreadable: number;
  removed: number;
  logsPlaced: number;
  links: number;
  demosLinked: number;
  matchesWithDemo: number;
  markers: number;
}

/** A demo TF2 finished writing while the app was open. */
export interface NewDemo {
  fileName: string;
  bytes: number;
}

/** A player found by search — someone who played in one of your matches. */
export interface PlayerHit {
  accountId: number;
  name: string;
  games: number;
  lastSeen: number | null;
  topClass: string | null;
}

export interface PlayerClassRow {
  class: string;
  games: number;
  avg: number;
}

/** The header of another player's page. Everything is "in your matches". */
export interface PlayerSummary {
  accountId: number;
  steamid64: string;
  name: string;
  alsoKnownAs: string[];
  games: number;
  firstSeen: number | null;
  lastSeen: number | null;
  withYou: number;
  againstYou: number;
  youBeatThem: number;
  theyBeatYou: number;
  classes: PlayerClassRow[];
}

export interface PlayerResponse {
  summary: PlayerSummary;
  profile: Profile | null;
  class: string | null;
}

/** A log the sync could not download, and why. */
export interface FailedLog {
  logId: number;
  attempts: number;
  lastAttemptAt: string;
  error: string;
  title: string | null;
  map: string | null;
  playedAt: number | null;
  /** drops.tf and logs.tf both said it does not exist (Q77). */
  gone: boolean;
  /** Deleted, or out of tries: no longer asked for. */
  givenUp: boolean;
}

/** What came back from importing a log by hand. */
export interface Imported {
  logId: number;
  title: string | null;
  map: string | null;
  playedAt: number | null;
  players: number;
  /** False when the owner is not in it: stored, but not in their matches. */
  yours: boolean;
  /** Q71: the combined log this one is a part of; the list shows that one. */
  partOf: number | null;
}

/** Where a queued download sits. 0 means it is the one running. */
export interface StvQueued {
  logId: number;
  position: number;
}

/**
 * A step after a demo's last byte (stv://stage): linking it to its match,
 * reading it (with how far), keeping it as a timeline, saving what it held.
 */
export interface StvStage {
  logId: number;
  step: "linking" | "reading" | "keeping" | "saving";
  /** Which of the match's demos, and of how many: 1 of 2 with a POV and an STV. */
  demo: number | null;
  of: number | null;
  /** "pov" or "stv". */
  kind: string | null;
  pct: number | null;
}

export interface StvProgress {
  logId: number;
  bytes: number;
  total: number | null;
}

export interface StvFetched {
  /** The match it was fetched for. */
  logId: number;
  demoId: number;
  fileName: string;
  bytes: number;
  logShare: number;
}

// ---- M3: profile ------------------------------------------------------------------

export interface TrendPoint {
  logId: number;
  playedAt: number | null;
  map: string | null;
  score: number;
  /** Rolling average ending at this game; null until the window fills. */
  rolling: number | null;
  result: "W" | "L" | "T" | null;
  kind: ContextKind | null;
}

export interface ComponentSummary {
  component: string;
  label: string;
  unit: string;
  weight: number;
  formPct: number;
  careerPct: number;
  formRaw: number;
}

export interface GameRef {
  logId: number;
  playedAt: number | null;
  map: string | null;
  title: string | null;
  league: string | null;
  kind: ContextKind | null;
  result: "W" | "L" | "T" | null;
  score: number;
}

export interface Extra {
  label: string;
  value: string;
  detail: string | null;
  hint: string | null;
}

export interface Profile {
  class: string;
  games: number;
  careerAvg: number;
  formAvg: number;
  prevFormAvg: number | null;
  winRate: number | null;
  /** Oldest first. */
  trend: TrendPoint[];
  components: ComponentSummary[];
  best: GameRef[];
  worst: GameRef[];
  recent: GameRef[];
  formWindow: number;
  rollingWindow: number;
  extras: Extra[];
  /** Every game, split by kind, whatever the profile is filtered to. */
  contexts: ContextSplit[];
  /** The kind the rest of the profile is filtered to. */
  filter: ContextKind | null;
  /** How the player does against weaker, even and stronger opposition. */
  opposition: OppositionBand[];
  /** ...and against opposite numbers of each ETF2L division, top first. */
  byDivision: DivisionBand[];
}

export interface DivisionBand {
  tier: number;
  division: string;
  games: number;
  avg: number;
  winRate: number | null;
}

export interface OppositionBand {
  band: "weaker" | "even" | "stronger";
  games: number;
  /** The player's average rating in those games. */
  avg: number;
  /** What those opponents average over their other games. */
  opponentAvg: number;
  winRate: number | null;
}

export interface ContextSplit {
  kind: ContextKind;
  games: number;
  avg: number;
  winRate: number | null;
}

export interface ProfileResponse {
  /** [class, rated games], most played first. */
  classes: Array<[string, number]>;
  profile: Profile | null;
  /** Kills in context against the players you face, under the same filters. */
  fights: FightsCard | null;
  /** What your demos say, under the same filters and over everything read. */
  aim: AimTotals | null;
  life: LifeTotals | null;
  aimAll: AimTotals | null;
  lifeAll: LifeTotals | null;
  /** Time played, record, DPM, accuracy: the at-a-glance numbers. */
  headline?: Headline | null;
}

/** One class's headline numbers over the profile's games (its kind and period). */
export interface Headline {
  games: number;
  seconds: number;
  won: number;
  lost: number;
  tied: number;
  kills: number;
  deaths: number;
  assists: number;
  damage: number;
  dpm: number | null;
  /** Hits over shots, 0-1, from logs with logs.tf's accuracy stats. */
  accuracy: number | null;
  accuracyGames: number;
}

// ---- Seasons and fights -------------------------------------------------------

/** A season, from your officials in it. */
export interface Season {
  key: string;
  name: string;
  /** Unix seconds, inclusive: six days before the first official to the day after the last. */
  from: number;
  to: number;
  officials: number;
  divisions: string[];
  /** Still being played: `to` is now. */
  ongoing: boolean;
}

export interface PeriodStats {
  games: number;
  officials: number;
  scrims: number;
  pugs: number;
  wins: number;
  losses: number;
  ties: number;
  rating: number | null;
  minutes: number;
  dpm: number | null;
  kd: number | null;
  killsPer10: number | null;
  deathsPer10: number | null;
  /** 0-1 */
  openingWon: number | null;
  /** 0-1 */
  traded: number | null;
  /** 0-1 */
  fightKast: number | null;
}

export interface SeasonsView {
  class: string;
  seasons: Array<{ season: Season; stats: PeriodStats }>;
  allTime: PeriodStats;
}

export interface FightLine {
  label: string;
  unit: string;
  you: number | null;
  pool: number | null;
  /** 1 higher is better, -1 lower is better, 0 neither. */
  better: number;
  hint: string;
}

export interface FightsCard {
  games: number;
  poolGames: number;
  lines: FightLine[];
}

// ---- M5: context and teammates ----------------------------------------------------

export type ContextKind = "official" | "scrim" | "pug";

export interface OfficialInfo {
  competition: string | null;
  category: string | null;
  division: string | null;
  /** 1 is the top tier. */
  tier: number | null;
  week: number | null;
  round: string | null;
  /** ETF2L's score from your side, when your side is known. */
  score: [number, number] | null;
  defaultWin: boolean;
}

/** Both teams of a classified match, for the match header. */
/** What reading a match again did. */
export interface ReRead {
  /** Demos read again from their files. */
  demos: number;
  /** Linked demos whose file is gone; what was read from them is kept. */
  missing: number;
  fights: boolean;
  aim: boolean;
}

export interface MatchSides {
  /** Your side. */
  team: SideTeam | null;
  opp: SideTeam | null;
  season: number | null;
  seasonName: string | null;
  /** When ETF2L had the official scheduled. */
  scheduled: number | null;
}

export interface SideTeam {
  /** ETF2L's team id; null for a scrim side known only by name. */
  id: number | null;
  name: string;
  country: string | null;
  avatar: string | null;
}

export interface MatchContext {
  kind: ContextKind;
  etf2lMatchId: number | null;
  /** How an official was recognised: tagged by trends.tf, or found by
   *  roster; `manual` when the kind was set by hand (Q63). */
  linkMethod: "trends" | "roster" | "manual" | null;
  teamName: string | null;
  oppName: string | null;
  /** Teammates who played with you regularly around then. */
  regulars: number;
  official: OfficialInfo | null;
}

export interface ContextCounts {
  officials: number;
  scrims: number;
  pugs: number;
  rosterOfficials: number;
  etf2lMatches: number;
  etf2lPlayer: number | null;
  lastFetch: number | null;
}

export interface Teammate {
  accountId: number;
  steamid64: string;
  name: string;
  games: number;
  officials: number;
  wins: number;
  losses: number;
  firstPlayed: number;
  lastPlayed: number;
  mainClass: string | null;
  current: boolean;
  teams: string[];
  /** Your average rating in games with them; null with too few rated games. */
  myAvgWith: number | null;
  /** That, minus your average in the other games. */
  myAvgDelta: number | null;
}

export interface CoreMate {
  accountId: number;
  name: string;
  mainClass: string | null;
  games: number;
}

export interface TeamEra {
  teamId: number;
  name: string;
  firstPlayed: number;
  lastPlayed: number;
  games: number;
  officials: number;
  wins: number;
  losses: number;
  myAvg: number | null;
  core: CoreMate[];
}

export interface Teammates {
  games: number;
  teams: TeamEra[];
  teammates: Teammate[];
  minGames: number;
}

// ---- M6: raw logs ------------------------------------------------------------------

export interface RawlogStats {
  /** Kept Highlander logs with their raw server log stored. */
  stored: number;
  pending: number;
  /** logs.tf has no raw file for these. */
  missing: number;
  bytes: number;
  kills: number;
}

// ---- M7: match analysis ------------------------------------------------------------

export interface RoundSpan {
  roundNum: number;
  /** Game seconds: rounds laid end to end, gaps removed. */
  startS: number;
  endS: number;
}

/** One teamfight, in game time (Q7b). */
export interface TeamfightView {
  /** Game seconds at the first kill. */
  t: number;
  roundNum: number;
  arrivals: ArrivalView[];
}

export interface ArrivalView {
  accountId: number;
  /** Seconds after the first kill that they joined; negative if before. */
  joinedS: number;
  diedS: number | null;
}

export interface AnalysisPlayer {
  accountId: number;
  name: string;
  /** Stable team, whatever colour a stopwatch half wore. */
  team: Team;
  mainClass: string | null;
  isMe: boolean;
}

export type Vec3 = [number, number, number];

export interface KillView {
  t: number;
  roundNum: number;
  killer: number;
  victim: number;
  assister: number | null;
  killerClass: string | null;
  victimClass: string | null;
  weapon: string;
  custom: string | null;
  killerPos: Vec3 | null;
  victimPos: Vec3 | null;
  distance: number | null;
  /** The map of the kill's round. */
  map: string | null;
  jump: Jump | null;
  /** What the kill meant; null for kills the fights pass leaves out. */
  tags: KillTags | null;
}

/** What one kill meant (PLAN §11 B). Not exclusive. */
export interface KillTags {
  /** First kill of a fight: more than 10 s after the previous kill. */
  opening: boolean;
  firstOfRound: boolean;
  /** The killer's team lost someone within 3 s. */
  traded: boolean;
  /** The killer died within 3 s. */
  diedAfter: boolean;
  /** Avenged a teammate killed within 3 s before. */
  trade: boolean;
  /** The killer's team already had more players alive. */
  cleanup: boolean;
  /** A combo player killed while their team held a ready charge. */
  intoCharge: boolean;
  /** A Medic killed holding a ready charge. */
  drop: boolean;
  /** The victim's team killed back within 3 s. */
  deathTraded: boolean;
  /** The victim died near a spot they had killed from twice this life. */
  stationary: boolean;
}

/** One player's kills in context for one match. */
export interface FightStats {
  accountId: number;
  rounds: number;
  kills: number;
  deaths: number;
  openingKills: number;
  openingDeaths: number;
  firstPicks: number;
  firstDeaths: number;
  tradedKills: number;
  diedAfterKill: number;
  tradeKills: number;
  cleanupKills: number;
  chargedPicks: number;
  drops: number;
  forces: number;
  deathsBeforeUber: number;
  deathsDuringUber: number;
  deathsAfterUber: number;
  /** Deaths the team traded within 3 s. */
  tradedDeaths: number;
  deathsToSniper: number;
  /** Scout, Spy, Soldier. */
  deathsToFlank: number;
  /** Medic, Demoman, Heavy, Pyro. */
  deathsToCombo: number;
  stationaryDeaths: number;
  /** Fights alive for; those with a kill/assist, survival or traded death;
   *  and the same with survival counted only after a shot. */
  fightsPresent: number;
  fightsKast: number;
  fightsKastEngaged: number;
}

export interface FirstPickView {
  t: number;
  roundNum: number;
  /** Seconds after the round went live (the end of setup in stopwatch). */
  afterS: number;
  killer: number;
  victim: number;
}

export interface ClassDamage {
  accountId: number;
  otherClass: string;
  /** The round it happened in; 0 outside every round. */
  roundNum: number;
  dealt: number;
  taken: number;
}

export interface PlayEvent {
  t: number;
  roundNum: number;
  kind: "charge" | "drop" | "pointcap" | "chat" | "streak" | string;
  team: Team | null;
  player: number | null;
  text: string | null;
  victims: number[];
  teamChat: boolean;
  jump: Jump | null;
}

export interface Analysis {
  logId: number;
  map: string | null;
  durationS: number;
  rounds: RoundSpan[];
  players: AnalysisPlayer[];
  kills: KillView[];
  damage: ClassDamage[];
  damageSeries: Array<{ accountId: number; buckets: number[] }>;
  bucketS: number;
  events: PlayEvent[];
  hasPositions: boolean;
  damageCapped: boolean;
  /** The maps played, in order: one for most logs, two or three when combined. */
  segments: MapSegment[];
  /** Players alive and uber charge per game second, in stable teams. */
  state: StateSeries;
  fights: FightStats[];
  firstPicks: FirstPickView[];
  /** Who turned up to each fight, and when (Q7b). Fights with a side of
   *  three or more only. Optional so an older payload still renders. */
  teamfights?: TeamfightView[];
}

/** One value per game second; index i covers [i, i + 1). */
export interface StateSeries {
  redAlive: number[];
  blueAlive: number[];
  /** 0-99 building, 100 ready, 101 in use, -1 no Medic alive. */
  redCharge: number[];
  blueCharge: number[];
  /** Uber advantage: 1 Red, -1 Blue, 0 neither. */
  advantage: number[];
}

export interface MapSegment {
  map: string | null;
  firstRound: number;
  lastRound: number;
  /** The segment's rounds in play order. */
  rounds: number[];
  startS: number;
  endS: number;
  redWins: number;
  blueWins: number;
}

/** A map overview image and where it sits in game units. */
export interface Overview {
  mapBase: string;
  minX: number;
  maxY: number;
  /** Game units the image spans across. */
  size: number;
  /** Height over width: 1 for the built-in renders. */
  aspect: number;
  /** A data URL (or, in the browser mock, a plain URL). */
  image: string;
  /** Whose image it is, for the line under the map. */
  source: "yours" | "maps.tf2.lol" | "more.tf" | "your map file";
}

/** Where an overview image sits, in game units (Q31). */
export interface Placement {
  minX: number;
  maxY: number;
  size: number;
}

/** A map's image for lining up, placed or not (Q31). */
export interface OverviewImage {
  image: string;
  aspect: number;
  placement: Placement | null;
}

/** "yours", "built in" or "none". */
export type Origin = "yours" | "built in" | "none";

/** One map in the Maps section of Settings (Q31). */
export interface MapRow {
  base: string;
  name: string;
  matches: number;
  image: Origin;
  placement: Origin;
  callouts: Origin;
  zones: number;
  unplaced: number;
  draft: boolean;
  /** Who drew the callouts, where the file says. */
  calloutsAuthor: string | null;
  /** The last callout import can still be taken back. */
  calloutsUndo: boolean;
}

export interface MapsOverview {
  maps: MapRow[];
  /** Matches with a round on no known map. */
  unknownMatches: number;
}

export interface MapView {
  mapBase: string;
  games: number;
  points: number;
  /** Game units at the grid's left and top edges (game y points up). */
  minX: number;
  maxY: number;
  cell: number;
  width: number;
  height: number;
  /** Row-major, row 0 at the top. */
  occupancy: number[];
  myKills: number[];
  myDeaths: number[];
  myGames: number;
}

// ---- PLAN §14: aim from demos -------------------------------------------------

/** One kill, as the demo saw it. Angles in degrees, distances in map units. */
export interface AimRow {
  demoId: number;
  /** Whose kill it was. */
  shooter: number;
  /** The demo's own kill tick. */
  tick: number;
  /** The matching kill in the log's clock, where the log had one. */
  atRaw: number | null;
  /** The round it happened in, where the log's rounds cover it. */
  roundNum: number | null;
  victim: number | null;
  /** View to the victim's head when the kill landed, and a second before. */
  errorDeg: number;
  beforeDeg: number;
  /** Where the crosshair sat over the second before, oldest first and ending
   *  at the shot: pairs of sideways and vertical degrees from the head. */
  path: Array<[number, number]>;
  /** The same miss split in two: positive is right of the head, and above it. */
  dxDeg: number;
  dyDeg: number;
  beforeDxDeg: number;
  beforeDyDeg: number;
  /** How far the view turned in the half second before the shot. */
  flickDeg: number;
  rangeUnits: number;
  height: number;
  /** The demo carried the victim throughout; if not, the numbers are stale. */
  victimSeen: boolean;
  /** And the shooter, whose angles these are. */
  shooterSeen: boolean;
  headshot: boolean;
}

export interface AimTotals {
  kills: number;
  errorDeg: number;
  beforeDeg: number;
  flickDeg: number;
  rangeUnits: number;
  /** Share of kills where the crosshair was within 3° a second before. */
  heldShare: number;
  /** Where the crosshair usually sat: right of the head, and above it. */
  biasX: number;
  biasY: number;
}

/** One death, as the demo saw it. */
export interface DeathRow {
  demoId: number;
  /** Who died. */
  who: number;
  tick: number;
  atRaw: number | null;
  /** The round it happened in, where the log's rounds cover it. */
  roundNum: number | null;
  killer: number | null;
  /** How far away the killer was; null when the demo never carried them. */
  killerRange: number | null;
  /** Where they were relative to your view: right, and above. 180 sideways
   *  is directly behind you. Null when the demo never carried them. */
  killerDxDeg: number | null;
  killerDyDeg: number | null;
  /** Distance to the closest living teammate, and how many were within 900. */
  nearestMate: number | null;
  matesNear: number;
  /** Scoped in at some point in the second before dying. */
  scoped: boolean;
  /** The demo carried them across the whole window. */
  seen: boolean;
}

export interface LifeTotals {
  /** Share of living time spent scoped in. */
  scopedShare: number;
  minutes: number;
  deaths: number;
  nearestMate: number | null;
  /** Share of deaths with nobody within 900 units, and with you scoped. */
  aloneShare: number;
  scopedShareDeaths: number;
  /** Share of deaths where the killer was over 90° from your crosshair. */
  behindShare: number | null;
}

export interface AimResponse {
  /** Whose aim this is: the player asked for, or the owner. */
  player: number;
  /** The match has an STV demo, which is the only kind that carries all
   *  eighteen players' angles. Without one there is nothing for anyone but
   *  the owner, and the tab has to say so rather than look empty. */
  stv: boolean;
  kills: AimRow[];
  deaths: DeathRow[];
  totals: AimTotals | null;
  life: LifeTotals | null;
  /** The same averages over every match with a demo. */
  career: AimTotals | null;
  careerLife: LifeTotals | null;
}

/** One STV demo the app downloaded and still holds on disk (Q23). */
export interface DownloadedDemo {
  demoId: number;
  fileName: string;
  sizeBytes: number;
  map: string | null;
  /** Recording start, unix seconds. */
  startUtc: number | null;
  /** Matches this demo is linked to. */
  logs: number;
  /** Every one of those matches has been read at the current pass version,
   *  so the app is finished with the file. */
  read: boolean;
}

/** What one round of demo cleanup did. */
export interface Cleaned {
  deleted: number;
  bytes: number;
  /** Left alone because the app has not finished reading them. */
  skipped: number;
}

/** A copy of the database, kept beside it. */
export interface Backup {
  path: string;
  bytes: number;
  /** Unix seconds. */
  madeAt: number;
}

/** A file beside the copies that takes room (backup.rs). */
export interface StorageStray {
  path: string;
  bytes: number;
  madeAt: number;
  kind: "partial" | "unreadable" | "replaced";
}

/** The database, its copies and what else lies beside them (backup.rs). */
export interface StorageOverview {
  dir: string;
  database: number;
  backups: Backup[];
  backupsBytes: number;
  strays: StorageStray[];
  straysBytes: number;
  keep: number;
  budget: number;
}

/** One part of what the database holds. */
export interface StoragePart {
  key: string;
  label: string;
  bytes: number;
  inBackups: boolean;
  comesBack: boolean;
  tables: [string, number][];
}

export interface Backups {
  dir: string;
  items: Backup[];
}

/** One life as a route across the map, from your own demo (PLAN §14). */
export interface PathRow {
  demoId: number;
  seq: number;
  /** Whose route it is. */
  accountId: number;
  fromTick: number;
  toTick: number;
  /** The round the life started in. */
  roundNum: number | null;
  /** It ended in a death rather than a round end. */
  died: boolean;
  /** `[tick, x, y, z]` in map units, about four a second. */
  points: Array<[number, number, number, number]>;
  /** Points this player's team captured during the life:
   *  `[seconds into the life, the point's number]`. */
  caps: Array<[number, number]>;
}

/** An engineer building a match's demos saw (Emiel's ticket). */
export interface BuildingRow {
  demoId: number;
  kind: "sentry" | "dispenser" | "teleporter";
  /** A teleporter's end, when the demo was read with it recorded. */
  end: "entrance" | "exit" | null;
  /** 2 RED, 3 BLU. */
  team: number | null;
  builder: number | null;
  builderName: string | null;
  x: number;
  y: number;
  z: number;
  /** Demo ticks, the routes' frame. */
  fromTick: number;
  toTick: number;
  level: number;
}

/** One log a combined log was built from, with its own scoreboard. */
export interface PartScore {
  logId: number;
  title: string | null;
  map: string | null;
  playedAt: number | null;
  durationS: number | null;
  /** Null until the part's log has been fetched from logs.tf. */
  detail: MatchDetail | null;
  /** The combined log's rounds this part covers, matched by start time. */
  parentRounds: number[];
}

/** The user's lang folder and the `.lang` files in it, as text. */
export type LanguageFiles = { dir: string; files: Array<{ id: string; text: string }> };

/** Where a language was saved for editing; `created` is false when a file of that name was already there and was left alone. */
export type SavedLanguageFile = { path: string; created: boolean };

/** Q27: hits on fully cloaked Spies, read off a match's kept STV timelines. */
export interface SpyReport {
  /** STV demos with a timeline: the ones this could be read from. */
  demos: number;
  players: SpyPlayer[];
  /** Oldest first. */
  checks: SpyCheck[];
  /** Hits on a cloaked Spy that did not count, and why. */
  fading: number;
  blinking: number;
  marked: number;
  cooldown: number;
}

export interface SpyPlayer {
  accountId: number;
  /** The name the demo carried, for anyone the log does not. */
  name: string;
  /** Spychecks this player made. */
  checks: number;
  /** Times this player was found while fully cloaked. */
  found: number;
}

/** Q44, Q45: ping and reflects from a match's demo timelines. */
export interface MatchDemoStats {
  demos: number;
  /** Read from STV demos (everyone, every projectile), else POV ones. */
  stv: boolean;
  /** Timelines from before ping and reflects were recorded. */
  tooOld: number;
  pings: PlayerPing[];
  pyros: PyroLine[];
  reflects: ReflectRow[];
}

export interface PlayerPing {
  accountId: number;
  name: string;
  avg: number;
  median: number;
  min: number;
  max: number;
  /** [from s, to s, peak ms] */
  spikes: Array<[number, number, number]>;
  /** [s, ms] */
  points: Array<[number, number]>;
}

export interface PyroLine {
  accountId: number;
  name: string;
  reflects: number;
  hits: number;
  misses: number;
  sentBack: number;
  unknown: number;
  kills: number;
  damage: number;
  threats: number;
  judged: number;
}

export type ReflectOutcome = "hit" | "miss" | "sentBack" | "unknown";

export interface ReflectRow {
  demoId: number;
  atS: number;
  jumpTick: number;
  by: number | null;
  what: string;
  outcome: ReflectOutcome;
  victims: number[];
  damage: number;
  killed: boolean;
  threat: boolean | null;
}

export interface SpyCheck {
  demoId: number;
  /** Seconds into the demo. */
  atS: number;
  /** The demo tick to jump to: a few seconds before the hit. */
  jumpTick: number;
  attacker: number;
  spy: number;
  damage: number;
  killed: boolean;
}

/** Q11: the cart in a numbers advantage, from a match's kept STV timelines. */
export interface CartView {
  /** Up this many players or more counts as up. */
  up: number;
  /** Seconds after a won fight the push is measured over. */
  afterS: number;
  rounds: CartRound[];
  stalls: CartStall[];
  fights: CartFight[];
  /** Q12: every fight of every round, whoever won it. */
  allFights: RoundFight[];
  /** Q12: the cart still ten seconds or more with fights in it. */
  holds: CartHold[];
}

export interface RoundFight {
  round: number;
  fromS: number;
  toS: number;
  lostAttackers: number;
  lostDefenders: number;
}

export interface CartHold {
  demoId: number;
  round: number;
  /** Seconds into the round. */
  fromS: number;
  seconds: number;
  fights: number;
  pushesFailed: number;
  lostAttackers: number;
  lostDefenders: number;
  broke: boolean;
  zone: string | null;
  jumpTick: number;
}

export interface CartRound {
  demoId: number;
  seconds: number;
  movingS: number;
  upS: number;
  upStillS: number;
  /** Of the still seconds, those with no attacker near the cart; the rest
   *  had one there and a defender blocking. */
  upStillEmptyS: number;
  /** Q12: units the cart had come, every two seconds from setup's end. */
  progress: number[];
}

export interface CartStall {
  demoId: number;
  round: number;
  atS: number;
  seconds: number;
  mostUp: number;
  emptyS: number;
  jumpTick: number;
}

export interface CartFight {
  demoId: number;
  round: number;
  nth: number;
  atS: number;
  lostAttackers: number;
  lostDefenders: number;
  windowS: number;
  movingS: number;
  jumpTick: number;
}

/** Q18: a match built from a demo alone. */
export interface DemoImported extends Imported {
  rounds: number;
  kills: number;
  /** Where the demo is kept now (copied into tf/demos when picked from elsewhere). */
  path: string;
}

/** Q29: ETF2L Highlander seasons, every team. */
export interface LeagueSeason {
  season: number;
  name: string;
  divisions: string[];
  pool: string[];
}

export interface LeagueRecord {
  played: number;
  won: number;
  lost: number;
  drawn: number;
}

export interface LeagueTableRow {
  teamId: number;
  name: string;
  avatar: string | null;
  record: LeagueRecord;
  scoreFor: number;
  scoreAgainst: number;
}

export interface LeagueView {
  seasons: LeagueSeason[];
  season: LeagueSeason | null;
  divisions: Array<{ division: string; teams: LeagueTableRow[] }>;
  /** Matches whose own page is still to be read: the per-map numbers are partial until then. */
  pendingDetails: number;
}

export interface TeamMapRecord {
  map: string;
  record: LeagueRecord;
  roundsFor: number;
  roundsAgainst: number;
  inPool: boolean;
}

export interface TeamResult {
  matchId: number;
  season: number;
  division: string;
  stage: string;
  round: string | null;
  time: number | null;
  opponentId: number;
  opponent: string;
  scoreFor: number | null;
  scoreAgainst: number | null;
  defaultWin: boolean;
  maps: string[];
}

/** A league season as a tile on the Teams tab. */
export interface SeasonTile {
  season: number;
  seasonName: string;
  from: number;
  to: number;
  divisions: CatDivision[];
  teams: number;
  matches: number;
  champion: CatTeam | null;
  championDivision: string | null;
  you: PlayerSeason | null;
}

export interface PodiumPlace {
  place: number;
  team: CatTeam;
  how: string;
}

/** One division's podium in a season, and its event MVP. */
export interface Podium {
  division: string;
  tier: number | null;
  medals: PodiumPlace[];
  /** The Season MVP. */
  mvp: Mvp | null;
  mvpName: string | null;
  /** The EVPs and the best of each class, with names. */
  awards?: [Mvp, string][];
  /** Another playoff bracket of the same division holds them. */
  awardsWith?: string | null;
}

export interface TeamSeason {
  season: number;
  seasonName: string;
  division: string;
  tier: number | null;
  played: number;
  won: number;
  lost: number;
  place: number | null;
}

export interface TeamHonours {
  medals: Medal[];
  seasons: TeamSeason[];
}

export interface TeamRosterRow {
  accountId: number;
  name: string;
  matches: number;
  lastPlayed: number;
  /** The class played most for this team in its officials, officials rated on it, and the average there. */
  class: string | null;
  games: number;
  rating: number | null;
  /** The same per season, newest first: the lineup of each season. */
  seasons: { season: number; officials: number; class: string | null; rating: number | null }[];
}

/** A team's own ETF2L page: its description and ETF2L's list of its awards. */
export interface TeamEtf2l {
  description: string | null;
  awards: { place: string; competition: string }[];
  url: string;
  fetchedAt: number;
}

export interface TeamView {
  teamId: number;
  name: string;
  country: string | null;
  avatar: string | null;
  /** The format the team plays (the 6v6 plan, P2); missing from older builds. */
  format?: "highlander" | "sixes";
  /** [season, division], newest first. */
  seasons: Array<[number, string]>;
  record: LeagueRecord;
  maps: TeamMapRecord[];
  results: TeamResult[];
  roster: TeamRosterRow[];
}

/** Q28: one named zone on a map, in game units. */
export interface CalloutZone {
  name: string;
  points: Array<[number, number]>;
}

export interface CalloutFile {
  map: string;
  /** Not yet checked by someone who plays the map. */
  draft: boolean;
  source: string;
  /** Most specific first: a position counts for the first zone holding it. */
  zones: CalloutZone[];
  /** Callouts known by name and not yet drawn. */
  names: string[];
  /** Who drew them, when a shared preset says (Q32). */
  author?: string;
  /** "yours", "built in" or "none". */
  origin: string;
}

/** What importing a callout preset would do (Q32). */
export interface PresetCheck {
  /** The map the file is for. */
  map: string;
  /** The map it would go to. */
  target: string;
  zones: number;
  names: number;
  draft: boolean;
  author: string | null;
  source: string;
  currentOrigin: Origin;
  currentZones: number;
}

/** A player's habits on one map and class, over every match (Q28). */
export interface MapTendencies {
  map: string;
  draft: boolean;
  matches: number;
  fights: { zone: string; kills: number; deaths: number }[];
  unzoned: number;
  stvs: number;
  aliveS: number;
  time: { zone: string; share: number }[];
  paths: { from: string; to: string; times: number }[];
}

export interface PositionsView {
  map: string;
  zones: number;
  draft: boolean;
  players: Array<{
    accountId: number;
    name: string;
    /** 1 Scout ... 9 Engineer. */
    class: number;
    team: number;
    aliveS: number;
    zones: Array<{ zone: string; seconds: number }>;
  }>;
}

/** A demo dropped on a match page and linked to it. */
export interface DemoLinked {
  demoId: number;
  fileName: string;
  stv: boolean;
  /** The log's kills the demo holds, lined up at one offset. */
  killsMatched: number;
  logKills: number;
  playersShared: number;
  path: string;
}

/** Someone in the logs.tf summary built into the app. */
export interface LogsTfPlayer {
  accountId: number;
  steamid64: string;
  name: string;
  /** The other names they used most. */
  aliases: string[];
  /** Highlander logs; of them competitive (officials, team games) and pickup (lobbies, pugs). */
  logs: number;
  competitive: number;
  pickup: number;
  firstYear: number;
  lastYear: number;
  mainClass: string | null;
}

export interface LogsTfClassCareer {
  pool: "competitive" | "pickup";
  class: string;
  games: number;
  rating: number;
  form: number;
  best: number;
  won: number;
  lost: number;
  firstYear: number;
  lastYear: number;
  /** Among the class's regulars (100+ games) in the pool. */
  rank: number | null;
  of: number | null;
}

export interface LogsTfCareer {
  player: LogsTfPlayer;
  classes: LogsTfClassCareer[];
  years: Array<{ class: string; year: number; games: number; rating: number }>;
  builtAt: number;
  model: string;
}

/** One player's logs.tf career rating for a lineup's strength (Q78). */
export interface LineupRating {
  accountId: number;
  class: string | null;
  rating: number | null;
  games: number;
  /** On the class they played here, not their usual one. */
  onClass: boolean;
}

/** A demos.tf lookup for one match: the demos looked at, the logs linked. */
export interface DemosTfFound {
  listed: number;
  matched: number;
}

/** A search for a combined log's parts: logs.tf's logs with its players
 *  then, and how many were parts of it and folded in. */
/** An ETF2L refresh: competitions, results, match pages and tables read. */
export interface Etf2lRefreshed {
  competitions: number;
  results: number;
  details: number;
  failed: number;
  tables: number;
}

export interface FoundParts {
  candidates: number;
  added: number;
}

/** The ETF2L official a log you did not play was: each colour's team and
 *  ETF2L's result, RED first. */
export interface LeagueSides {
  matchId: number;
  red: SideTeam;
  blue: SideTeam;
  redScore: number | null;
  blueScore: number | null;
  division: string | null;
  round: string | null;
  seasonName: string | null;
}

/** A medal the daily ETF2L check found new, or gone to another team. */
export interface MedalChange {
  season: number;
  seasonName: string;
  division: string;
  place: number;
  teamId: number;
  team: string;
  how: string;
}

/** What the once-a-day ETF2L check did; `ran` false when it was skipped. */
export interface DailyCheck {
  ran: boolean;
  results: number;
  confirmed: number;
  changed: MedalChange[];
}

/** A combined log, round by round (Q84): each part's map, game and sides,
 *  its demo, and each map beside ETF2L's result. */
export interface LedgerPart {
  logId: number;
  map: string | null;
  /** "game 1" on a stopwatch map, "whole map" on KOTH. */
  label: string;
  rounds: number[];
  /** This log's own RED is the whole match's BLU; null when it cannot be told. */
  teamsFlipped: boolean | null;
  demosTfId: number | null;
}

export interface LedgerMap {
  map: string;
  firstRound: number;
  lastRound: number;
  redRounds: number;
  blueRounds: number;
  etf2lRed: number | null;
  etf2lBlue: number | null;
  /** null when it cannot be told: no ETF2L result, or a stopwatch map level on rounds. */
  agrees: boolean | null;
  /** The log that is exactly this map (a combine of its games, or its only log). */
  wholeLog: number | null;
  /** Every log of this map, the whole-map one included. */
  logs: number[];
}

export interface Ledger {
  logId: number;
  rounds: Array<{ roundNum: number; map: string | null; part: number | null; coloursSwapped: boolean; winner: string | null }>;
  parts: LedgerPart[];
  maps: LedgerMap[];
  problems: string[];
}

/** How current the league data is: the newest official held, how many are
 *  held, how many logs are still to download. */
export interface LeagueFreshness {
  newest: number | null;
  officials: number;
  toDownload: number;
}

/** What a league catch-up brought in. */
export interface LeagueCatchUp {
  logs: number;
  raw: number;
  rosters: number;
  searched: number;
  rated: number;
  done: boolean;
}

/** Older seasons (old_seasons.rs): what is held, season by season. */
export interface OldSeasonsStatus {
  index: string | null;
  seasons: { season: number; played: number; linked: number; logs: number; downloaded: number; rated: number }[];
}

export interface OldSeasonAdded {
  imported: { season: number; competitions: number; matches: number; played: number; withLineups: number; linked: number; logs: number; byRoster: number; fromTrends: number; trendsLogs: number; unlinked: number[] };
  caught: LeagueCatchUp;
}

// ---- Season rankings and the deeper profile (the MVP research, October 2026)

/** Everything summed over a player's logs on one class. */
export interface StatTotals {
  maps: number;
  timeS: number;
  kills: number;
  deaths: number;
  assists: number;
  dmg: number;
  dt: number;
  heal: number;
  ubers: number;
  drops: number;
  airshots: number;
  headshots: number;
  backstabs: number;
  caps: number;
  medkits: number;
  medkitsHp: number;
  longestStreak: number;
  advLost: number;
  buildS: number | null;
  useS: number | null;
  /** Seconds and maps with a server log, which the next numbers come from. */
  rawTimeS: number;
  rawMaps: number;
  openingKills: number;
  openingDeaths: number;
  firstPicks: number;
  tradeKills: number;
  tradedDeaths: number;
  cleanupKills: number;
  forces: number;
  fightsPresent: number;
  fightsKast: number;
  impact: number;
  impactAttack: number;
  impactDefence: number;
  killsAttack: number;
  deathsAttack: number;
  killsDefence: number;
  deathsDefence: number;
  secsAttack: number;
  secsDefence: number;
  downKills: number;
  multi2: number;
  multi3: number;
  /** Sentries and all buildings destroyed, over the maps with a server log. */
  sentryKills?: number;
  buildingKills?: number;
}

export interface SeasonRow {
  /** From 3 officials; null below, listed after. */
  rank: number | null;
  accountId: number;
  name: string;
  team: CatTeam | null;
  officials: number;
  /** Rated maps (logs) in the stage shown. */
  maps: number;
  /** Enough officials and a playoff place: may take the class award. */
  eligible: boolean;
  /** The average strength of the teams faced, which the rating is adjusted for. */
  opponents?: number | null;
  /** The season rating (ranks and awards) and the plain average. */
  rating: number;
  average: number;
  /** On the rating's scale, and per 30 minutes. */
  impact: number | null;
  impactPer30: number | null;
  awards: ("season" | "evp" | "class")[];
  totals: StatTotals;
}

export interface SeasonTable {
  season: number;
  seasonName: string;
  tier: number;
  division: string;
  class: string;
  stage: "all" | "regular" | "playoffs";
  seasons: [number, string][];
  divisions: [number, string][];
  rows: SeasonRow[];
  impactScale: { mean: number; sd: number };
  /** What the class award asks: officials on the class, and a playoff place. */
  awardOfficials: number;
  playoffsRequired: boolean;
}

/** A number on a profile with the class average, a percentile and a verdict. */
export interface DeepStat {
  key: string;
  value: number;
  average: number;
  percentile: number;
  verdict: "good" | "okay" | "poor";
  lowerBetter: boolean;
}

export interface DeepAttribute {
  key: string;
  score: number;
  stats: DeepStat[];
}

export interface DeepSide {
  killsPer30: number | null;
  deathsPer30: number | null;
  impactPer30: number | null;
  minutes: number;
}

/** What a class's numbers were made from, and what is missing (season_stats.rs). */
export interface DeepCoverage {
  allMaps: number;
  officialMaps: number;
  usedMaps: number;
  rawMaps: number;
  ratedMaps: number;
  opponentMaps: number;
  divisionMaps: number;
  population: number;
}

export interface ClassDeep {
  class: string;
  coverage?: DeepCoverage;
  maps: number;
  minutes: number;
  headline: DeepStat[];
  attributes: DeepAttribute[];
  vsDivisions: { tier: number; division: string; rating: number; maps: number }[];
  attack: DeepSide | null;
  defence: DeepSide | null;
  downKills: number;
  multi2: number;
  multi3: number;
  kast: number | null;
  weapons: { weapon: string; kills: number; dmg: number; accuracy: number | null }[];
  totals: StatTotals;
}

export interface PlayerDeep {
  accountId: number;
  officialsOnly?: boolean;
  classes: ClassDeep[];
  /** Classes left out for too few games: [class, games]. */
  tooFew?: [string, number][];
}

/** A step of working out a player's In depth numbers. */
export interface DeepProgress {
  accountId: number;
  what: string;
  done: number;
  total: number;
}

/** One thing the season data check found (data_audit.rs). */
export interface DataIssue {
  severity: "error" | "warn" | "info";
  code: string;
  matchId: number;
  division: string;
  tier: number | null;
  round: string;
  teams: string;
  detail: string;
  logs: number[];
}

export interface DataReport {
  season: number;
  officials: number;
  logs: number;
  clean: number;
  byCode: Record<string, number>;
  issues: DataIssue[];
}

/** One player's side of a log in a head to head (head_to_head.rs). */
export interface H2hSide {
  accountId: number;
  team: string;
  class: string | null;
  minutes: number;
  rating: number | null;
  score: number | null;
  parts: { component: string; label: string; unit: string; raw: number; percentile: number; weight: number }[];
  impact: number | null;
  kills: number;
  deaths: number;
  assists: number;
  dmg: number;
  /** Kills on each class, and what a kill of that class is worth. */
  victims: [string, number, number][];
  onOther: number;
  /** The scale this side's rating was put on: its class's own. */
  scaleMean?: number | null;
  scaleSd?: number | null;
}

/** Each class's DPM and accuracy at fixed percentiles (stat_scale.rs). */
export interface StatScales {
  percentiles: number[];
  classes: Record<string, ClassScale>;
  /** Class, then map: the same scales on one map, where it has enough games. */
  maps?: Record<string, Record<string, ClassScale>>;
  /** The logs.tf archive the shipped scales came from (logsdump_scales.rs). */
  archive?: { source: string; from: number; to: number; logs: number; games: number } | null;
}

/** One class's (or one class-on-a-map's) scales, and what they were
 *  measured on: games, the officials among them, and their players (an
 *  older backend leaves the last two out). */
export interface ClassScale {
  dpm: number[];
  accuracy: number[];
  dpmGames: number;
  accuracyGames: number;
  dpmOfficials?: number;
  accuracyOfficials?: number;
  dpmPlayers?: number;
  accuracyPlayers?: number;
  /** Made from the logs.tf archive rather than the games held here. */
  archive?: boolean;
}

/** Why a player's season rating is what it is (season_stats.rs). */
export interface SeasonBreakdown {
  officials: {
    matchId: number;
    time: number | null;
    round: string;
    opponent: CatTeam | null;
    result: "won" | "lost" | "draw" | null;
    stageWeight: number;
    maps: string[];
    minutes: number;
    rating: number;
    opponentStrength: number | null;
    adjustment: number;
    adjusted: number;
    ownTeam: boolean;
  }[];
  sumWeighted: number;
  sumWeights: number;
  shrink: number;
  rating: number;
  opponentSlope: number;
  parts: { component: string; label: string; unit: string; raw: number; percentile: number; weight: number; logs: number }[];
}

export interface HeadToHead {
  accounts: [number, number];
  logs: { logId: number; map: string | null; minutes: number; winner: string | null; sides: [H2hSide | null, H2hSide | null] }[];
  scaleMean: number;
  scaleSd: number;
}

/** One class a player played in a log: what the scoreboard's class hover
 *  card shows, accuracy from logs.tf's shots and hits. */
export interface ClassStat {
  class: string;
  timeS: number;
  kills: number;
  deaths: number;
  assists: number;
  dmg: number;
  shots: number;
  hits: number;
}

/** A tournament the owner played, and the stretch of the match list it heads
 *  (tournaments.rs): a week before its first official to the day after its
 *  last. */
export interface Tournament {
  name: string;
  kind: "season" | "cup" | "other";
  division: string | null;
  first: number;
  last: number;
  from: number;
  to: number;
  officials: number;
}

/** An RGL match's statistics, from its logs (read once, kept on disk). */
export interface RglMatchStats {
  maps: RglMapStats[];
  /** Logs that could not be read; asked for again next time. */
  unread: number[];
}

export interface RglMapStats {
  logId: number;
  map: string;
  minutes: number;
  /** RED's and BLU's totals, in that order. */
  sides: [RglSideTotals, RglSideTotals];
  players: RglStatPlayer[];
  awards: RglAwards;
  /** The players carry the app's rating. */
  rated: boolean;
}

export interface RglSideTotals {
  side: "Red" | "Blue";
  /** The RGL team that played this colour, when the rosters say. */
  teamId: number | null;
  score: number;
  kills: number;
  deaths: number;
  damage: number;
  heals: number;
  ubers: number;
  drops: number;
}

export interface RglStatPlayer {
  steamId: string;
  name: string;
  side: "Red" | "Blue";
  teamId: number | null;
  class: string | null;
  minutes: number;
  kills: number;
  assists: number;
  deaths: number;
  damage: number;
  dpm: number | null;
  dtpm: number | null;
  /** DPM minus the class's typical DPM; the basis says what that is. */
  dpmVs: number | null;
  dpmVsBasis: "archive" | "opponent" | null;
  headshots: number;
  heals: number;
  ubers: number;
  drops: number;
  rating: number | null;
}

export interface RglAward {
  steamId: string;
  name: string;
  side: "Red" | "Blue";
  class: string | null;
  value: number;
  basis: "rating" | "kapd" | "heals" | "kills" | "headshots";
  extra: number | null;
}

export interface RglAwards {
  mvp: RglAward | null;
  medicMvp: RglAward | null;
  topFragger: RglAward | null;
  mostHeadshots: RglAward | null;
}

/** One line of the activity feed (hl_ingest::activity): what the app is doing. */
export interface ActivityLine {
  seq: number;
  /** Unix time in milliseconds. */
  at: number;
  level: "error" | "warn" | "info" | "debug" | "http";
  /** A site for a request, else the part of the app. */
  source: string;
  text: string;
}

/** How one site's requests have gone this run. */
export interface ActivitySite {
  host: string;
  requests: number;
  ok: number;
  notModified: number;
  notFound: number;
  failed: number;
  lastStatus: string | null;
  lastAt: number | null;
  lastPath: string | null;
  avgMs: number;
  rateRemaining: number | null;
  restingUntil: number | null;
  lastError: string | null;
}

export interface ActivityView {
  lines: ActivityLine[];
  sites: ActivitySite[];
  verbose: boolean;
}

/** An active ETF2L ban (hl_ingest::bans). */
export interface EtfBan {
  accountId: number;
  start: number | null;
  /** null for a permanent ban. */
  end: number | null;
  reason: string | null;
}

export interface RglRankRow {
  rank: number;
  /** The team's id in the live season. */
  id: number;
  /** Every id RGL gave the team across the seasons counted. */
  ids: number[];
  name: string;
  tag: string | null;
  division: string | null;
  tier: string | null;
  points: number;
  /** Places gained since a week ago; null when it had played nothing then. */
  change: number | null;
  pointsChange: number;
  matches: number;
  /** Current roster, only where the team's page is already kept. */
  players: string[];
}

export interface RglRanking {
  season: RglSeasonItem | null;
  /** The seasons counted, newest first. */
  used: RglSeasonItem[];
  /** The next season that could be included, if one is left. */
  offer: RglSeasonItem | null;
  /** Unix seconds of the newest match counted. */
  updated: number | null;
  rows: RglRankRow[];
}

/** One of your matches that was an RGL match (hl_ingest::rgl_own). */
export interface RglLink {
  logId: number;
  matchId: number;
  seasonName: string | null;
  division: string | null;
  /** "Week 1 - Vigil". */
  week: string | null;
  team: string;
  opponent: string;
  won: boolean | null;
}

// ---- The fun features (PLAN.md Q88-Q103) ------------------------------------

/** One of your games, for records, goals, achievements and Wrapped. */
export interface FunGame {
  logId: number;
  playedAt: number;
  map: string | null;
  title: string | null;
  class: string | null;
  /** 6v6: the main role rated in the game. */
  role: string | null;
  timeS: number;
  kills: number;
  deaths: number;
  assists: number;
  dmg: number;
  heal: number;
  airshots: number;
  headshots: number;
  backstabs: number;
  longestStreak: number;
  rating: number | null;
  won: boolean | null;
  kind: ContextKind | null;
  sixes: boolean;
}

/** Kills between you and one other player. */
export interface Duel {
  accountId: number;
  name: string;
  /** Their kills on you. */
  onMe: number;
  /** Your kills on them. */
  byMe: number;
  matches: number;
}

export interface PeriodMate {
  accountId: number;
  name: string;
  games: number;
  won: number;
}

export interface WeekPick {
  slot: string;
  accountId: number;
  name: string | null;
  teamId: number | null;
  team: string | null;
  rating: number;
  maps: number;
  matchId: number;
}

export interface TeamOfTheWeek {
  season: number | null;
  seasons: Array<[number, string]>;
  weeks: Array<{ week: number; from: number; divisions: Array<{ division: string; tier: number | null; picks: WeekPick[] }> }>;
}

export interface WinChance {
  /** The first team's chance, 0 to 1. */
  chance: number;
  strength: [number, number];
  games: [number, number];
  favouriteWon: number;
  measuredOn: number;
}

export interface ReplayDemo {
  demoId: number;
  map: string | null;
  tickRate: number;
  players: Array<{ slot: number; accountId: number | null; name: string }>;
  /** `totals`, per slot over the round: kills, deaths, assists, damage, healing. */
  rounds: Array<{ n: number; from: number; to: number; winner: number; totals?: Array<[number, number, number, number, number]> }>;
}

export interface ReplayKill {
  tick: number;
  killer: number;
  victim: number;
  assister: number;
  weapon: string;
  /** 1 crit, 4 headshot, 8 backstab. */
  flags: number;
}

export interface ReplayPoint {
  tick: number;
  cp: number;
  name: string;
  /** 0 none, 2 RED, 3 BLU. */
  owner: number;
  capping: number;
  cappers: number;
  capTime: number;
  blocked: boolean;
}

export interface ReplayRound {
  from: number;
  step: number;
  /** Per frame, nine numbers per player in slot order: x, y, yaw, state,
   *  health, charge, max health, healed slot + 1, ping. */
  frames: number[][];
  /** [tick, killer slot or -1, victim slot] */
  kills: Array<[number, number, number]>;
  feed: ReplayKill[];
  /** [tick, attacker or -1, victim, damage, flags: 1 crit, 2 mini-crit, 4 headshot] */
  hurts: Array<[number, number, number, number, number]>;
  /** [frame, healer, amount] */
  heals: Array<[number, number, number]>;
  /** Per frame, eight numbers per object: kind (1 sentry, 2 dispenser, 3 teleporter,
   *  4 cart), x, y, team, level, health, flags (1 building, 2 sapped, 4 entrance, 8 exit), builder + 1. */
  objects: number[][];
  points: ReplayPoint[];
  pointSpots: Array<{ cp: number; x: number; y: number }>;
  /** Projectiles in flight (timelines from version 3; empty before). */
  shots: ReplayShot[];
}

export interface ReplayShot {
  what: string;
  team: number;
  owner: number;
  /** [tick, x, y] */
  path: Array<[number, number, number]>;
  ended: boolean;
}

// ---- The full scouting report (Flashy, 13 Dec 2026) ----------------------

export interface ScoutLog {
  logId: number;
  map: string;
  playedAt: number;
  kind: "official" | "scrim";
  /** How many of their roster played in it. */
  roster: number;
  demosTfId: number | null;
  demoId: number | null;
  state: "todo" | "done" | "log" | "failed";
  note: string | null;
}

export interface ScoutHead {
  teamId: number;
  since: number;
  builtAt: number;
  roster: number[];
}

export interface ScoutPlan {
  teamId: number;
  since: number;
  logs: ScoutLog[];
  toDownload: number;
}

export type ScoutPlanStep = { step: "logs"; done: number; of: number; found: number } | { step: "demos"; page: number };

export interface ScoutRunStep {
  teamId: number;
  done: number;
  total: number;
  logId: number | null;
  map: string | null;
  kind: string | null;
  stage: "log" | "download" | "read" | "finished";
  bytes: number;
  ofBytes: number | null;
}

export interface ScoutRunSummary {
  teamId: number;
  demos: number;
  logsOnly: number;
  failed: number;
  skipped: number;
}

export interface ScoutRecord {
  played: number;
  won: number;
  lost: number;
  officials: number;
  scrims: number;
}

export interface ScoutMapCompare {
  map: string;
  theirs: ScoutRecord;
  ours: ScoutRecord;
}

export interface ScoutMatch {
  logId: number;
  map: string;
  playedAt: number;
  kind: "official" | "scrim";
  state: ScoutLog["state"];
  note: string | null;
  hasDemo: boolean;
  /** Their rounds first. */
  score: [number, number] | null;
}

export interface ScoutRosterPlayer {
  accountId: number;
  name: string;
  class: string | null;
  games: number;
}

export interface ScoutHold {
  x: number;
  y: number;
  seconds: number;
  share: number;
  callout: string | null;
  kills: number;
  /** 0 either side; 2 while they were RED, 3 while BLU. */
  side: number;
}

export interface ScoutPassed {
  callout: string;
  share: number;
}

export interface ScoutSniper {
  holds: ScoutHold[];
  /** [killer x, killer y, victim x, victim y, their team] */
  kills: Array<[number, number, number, number, number]>;
  deaths: Array<[number, number, number]>;
  secondsAlive: number;
  names: string[];
}

export interface ScoutSpy {
  routes: Array<{ team: number; points: Array<[number, number]> }>;
  /** [x, y, their team] */
  stabs: Array<[number, number, number]>;
  deaths: Array<[number, number, number]>;
  passed: ScoutPassed[];
  lives: number;
  names: string[];
}

export interface ScoutRollout {
  class: string;
  /** 2 RED, 3 BLU. */
  team: number;
  logId: number;
  round: number;
  points: Array<[number, number]>;
  reached: string | null;
}

export interface ScoutMapDetail {
  map: string;
  demos: number;
  rounds: number;
  /** Attack and defence: BLU attacks. */
  sided: boolean;
  /** Cells anyone stood in, `cell` units each: the map's outline. */
  footprint: Array<[number, number]>;
  cell: number;
  sniper: ScoutSniper;
  spy: ScoutSpy;
  rollouts: ScoutRollout[];
  rolloutSummary: Array<{ class: string; reached: ScoutPassed[] }>;
}

export interface ScoutReport {
  teamId: number;
  teamName: string;
  format: string;
  since: number;
  builtAt: number;
  roster: ScoutRosterPlayer[];
  matches: ScoutMatch[];
  maps: ScoutMapCompare[];
  detail: ScoutMapDetail[];
}

/** What a map's own file says (read from the TF2 folder with vbsp). */
export interface MapGeo {
  map: string;
  minX: number;
  maxY: number;
  size: number;
  aspect: number;
  points: Array<{ index: number; name: string; x: number; y: number; z: number; area: [number, number, number, number] | null; defaultOwner: number }>;
  spawns: Array<{ team: number; area: [number, number, number, number] }>;
  /** The payload track, [x, y] in order. */
  track: Array<[number, number]>;
}
