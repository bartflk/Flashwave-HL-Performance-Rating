// Browser-mode stand-in for the Rust backend.
//
// Active only when the page is open outside Tauri (`npm run ui` in a plain
// browser), so UI work does not require a Rust rebuild. Inside the app window
// this file is never used.

import type { Api, StvHandlers, SyncHandlers } from "./client";
/** The mock activity feed's position, and its verbose switch. */
const mockActivity = { seq: 0, verbose: false };
import match4109131 from "./fixtures/match_4109131.json";
import match4114301 from "./fixtures/match_4114301.json";
import match4111116 from "./fixtures/match_4111116.json";
// `hl guide --json`: the live models, as the built app serves them.
import ratingGuide from "./fixtures/rating_guide.json";
import sixesGuideJson from "./fixtures/sixes_guide.json";
import seasonsOverview from "./fixtures/seasons_overview.json";
import seasonPodiums33 from "./fixtures/season_podiums_33.json";
import seasonTable34 from "./fixtures/season_table_34_open_demoman.json";
import playerDeepFlashy from "./fixtures/player_deep_flashy.json";
import dataAudit31 from "./fixtures/data_audit_31_low.json";
import headToHeadS33 from "./fixtures/head_to_head_s33_final.json";
import sixesSeason53 from "./fixtures/sixes_season_53.json";
import sixesMatches53 from "./fixtures/sixes_matches_53.json";
import seasonBreakdown33 from "./fixtures/season_breakdown_flashy_33.json";
import statScales from "./fixtures/stat_scales.json";
import teamHonours35600 from "./fixtures/team_honours_35600.json";
import teamTransfers35600 from "./fixtures/team_transfers_35600.json";
import teamInfo35600 from "./fixtures/team_info_35600.json";
import upcomingFixtures from "./fixtures/fixtures.json";
import newsPosts from "./fixtures/news.json";
import newsHtml from "./fixtures/news_html.json";
import recruitment from "./fixtures/recruitment.json";
import playerTeams139131191 from "./fixtures/player_teams_139131191.json";
import cart4109131 from "./fixtures/cart_4109131.json";
import match3863290 from "./fixtures/match_3863290.json";
import analysis3863290 from "./fixtures/analysis_3863290.json";
import mapviewAshville from "./fixtures/mapview_ashville.json";
import profileSniper from "./fixtures/profile_sniper.json";
import profileEngineer from "./fixtures/profile_engineer.json";
import teammatesTeam from "./fixtures/teammates_team.json";
import analysis4109131 from "./fixtures/analysis_4109131.json";
import mapviewUpward from "./fixtures/mapview_upward.json";
import teammatesAll from "./fixtures/teammates_all.json";
import seasonsSniper from "./fixtures/seasons_sniper.json";
import fightsSniper from "./fixtures/fights_sniper.json";
import leagues from "./fixtures/leagues.json";
import team37805 from "./fixtures/team_37805.json";
import type {
  Diagnostics,
  ModelShift,
  Tournament,
  SeasonTable,
  PlayerDeep,
  DataReport,
  HeadToHead,
  SeasonBreakdown,
  StorageOverview,
  OldSeasonsStatus,
  OldSeasonAdded,
  StoragePart,
  StatScales,
  LogsTfCareer,
  LogsTfPlayer,
  Bookmark,
  BuildingRow,
  CmdError,
  MassBatch,
  MassCandidate,
  MassRunStep,
  MassSearchStep,
  MassSummary,
  ScoutPlan,
  ScoutReport,
  LifeOnMap,
  LivesOnMap as LivesOnMapView,
  MapPlayer,
  GappyMatch,
  StvCoverage,
  StvPart,
  MapWithLives,
  DemoIndexSummary,
  ReRead,
  Fixture,
  NewsItem,
  NewsPost,
  RglPlayer,
  RglPlayerMore,
  RglPlayerHit,
  RglRanking,
  RglSeasonCard,
  RglTeamHit,
  RglSeason,
  RglSeasonItem, RglBan, RglMatch, RglMatchMore, SixesSeason, SixesMatches, StoredRole, Stint, SixesMatchStats, SixesRatingRow, SixesProfile, SixesSampleStatus, SixesBoardRow, SixesHonours, FormatsPlayed, StoredFormat, RglMatchStats, RglAward, RglSideTotals,
  RglTeamPage,
  RglTeamSeason,
  RglTeamHistory,
  ResultRow,
  TeamHit,
  LeagueMatch,
  Etf2lMatchPage,
  Recruitment,
  RecruitDetail,
  NewLogs,
  MatchSides,
  Stay,
  TeamInfo,
  TeamTransfers,
  SpyReport,
  MatchDemoStats,
  DemoLinked,
  DemosTfFound,
  FoundParts,
  Etf2lRefreshed,
  LeagueSides,
  DailyCheck,
  LeagueFreshness,
  LeagueCatchUp,
  Ledger,
  CalloutFile,
  PositionsView,
  MapTendencies,
  LeagueView,
  TeamView,
  DemoImported,
  CartView,
  Analysis,
  AppConfig,
  AppStatus,
  ContextKind,
  IndexStats,
  MatchContext,
  MapView,
  MatchDetail,
  Overview,
  OverviewImage,
  Placement,
  MapsOverview,
  PresetCheck,
  Profile,
  MatchPage,
  MatchQuery,
  MatchSummary,
  ProfileResponse,
  Teammates,
  TfPathInfo,
  FightsCard,
  SeasonsView, StvStage, RatingGuide, SixesGuide, SixesHit, LeagueSample, LeagueActivity, CatalogueHit, PlayerProfile, PlayerStats, Rankings, LeagueCup, LeagueCupPage, CupResult, MatchDivisions, CareerView, SeasonTile, Podium, TeamHonours, TeamEtf2l, ActivityLine, ActivitySite, EtfBan, RglLink } from "./types";

// Starts configured, since setup is not what you are usually iterating on.
// Append `?setup` to the URL to start from the first-run screen instead.
const startInSetup = typeof location !== "undefined" && location.search.includes("setup");
const state: AppConfig = startInSetup
  ? { steamid: null, tfPath: null }
  : {
      steamid: "76561198099396919",
      tfPath: "D:\\SteamLibrary\\steamapps\\common\\Team Fortress 2\\tf",
    };

// URLs only: Vite serves the files, nothing is read into the bundle.
const OVERVIEW_URLS = import.meta.glob("../../../overviews/*.png", { query: "?url", import: "default", eager: true }) as Record<string, string>;

// more.tf's placement for the maps the browser preview has fixtures on.
const MOCK_PLACEMENTS: Record<string, [number, number, number]> = {
  upward: [5.5, -4956, 2216],
  ashville: [8, -7322, 4101],
  vigil: [7.5, -5802, 4940],
  proot: [7.75, -7054, 3968],
};

function mockPlacement(base: string): Placement | null {
  const p = MOCK_PLACEMENTS[base];
  if (!p) return null;
  const [s, x, y] = p;
  const size = 1024 * s;
  return { minX: x + 910 * s - size / 2, maxY: y - 512 * s + size / 2, size };
}

const delay = <T,>(value: T, ms = 120): Promise<T> =>
  new Promise((resolve) => setTimeout(() => resolve(value), ms));

// The repo's callout seeds, as the app ships them; a saved copy lives in
// localStorage so the editor can be worked on in a browser.
const CALLOUT_SEEDS = import.meta.glob("../../../callouts/*.json", { eager: true, import: "default" }) as Record<string, CalloutFile>;

function mapBase(map: string): string {
  const m = map.toLowerCase().replace(/^(koth|pl|cp|ctf|pass)_/, "");
  return m.split("_")[0];
}

function mockCallouts(map: string, saved?: CalloutFile): CalloutFile {
  const base = mapBase(map);
  let mine = saved ?? null;
  if (!mine) {
    try {
      const raw = localStorage.getItem(`hl.mock.callouts.${base}`);
      mine = raw ? (JSON.parse(raw) as CalloutFile) : null;
    } catch {
      mine = null;
    }
  }
  if (mine) return { ...mine, map: base, origin: "yours" };
  const seed = Object.entries(CALLOUT_SEEDS).find(([path]) => path.endsWith(`/${base}.json`))?.[1];
  if (seed) return { ...seed, origin: "built in" };
  return { map: base, draft: false, source: "", zones: [], names: [], origin: "none" };
}

// Numbers taken from a real install, so browser-mode layout matches reality.
function fakeTfPath(path: string, valid: boolean): TfPathInfo {
  if (!valid) {
    return {
      path,
      valid,
      demoDirs: [],
      cfgDir: null,
      demoCount: 0,
      notes: [
        "No TF2 marker files found here (expected gameinfo.txt, tf2_misc_dir.vpk or cfg/).",
      ],
    };
  }
  const demoDirs = [
    { path, demoCount: 6 },
    { path: `${path}\\demos`, demoCount: 95 },
  ];
  return {
    path,
    valid,
    demoDirs,
    cfgDir: `${path}\\cfg`,
    demoCount: demoDirs.reduce((n, d) => n + d.demoCount, 0),
    notes: demoDirs.map((d) => `${d.demoCount} demo file(s) in \`${d.path}\`.`),
  };
}

// ---- real match fixtures -----------------------------------------------------

// Exported from the real database with `hl match <id> --json`, so browser mode
// renders genuine matches rather than invented ones.
// JSON imports widen tuples to arrays, so the cast goes through `unknown`. Safe
// here: these files are the Rust serializer's own output.
// Contexts as the real context pass classified these three.
const FIXTURE_CONTEXT: Record<number, MatchContext> = {
  4109131: {
    kind: "official",
    etf2lMatchId: 92883,
    linkMethod: "trends",
    teamName: "DD14",
    oppName: "ЭТО МОЁ БОЛОТО",
    regulars: 3,
    official: {
      competition: "Highlander Season 36 (Autumn 2026): High",
      category: "Highlander Season",
      division: "High",
      tier: 1,
      week: 1,
      round: "Round 1",
      score: [4, 2],
      defaultWin: false,
    },
  },
  4111116: { kind: "pug", etf2lMatchId: null, linkMethod: null, teamName: null, oppName: null, regulars: 2, official: null },
  4114301: { kind: "pug", etf2lMatchId: null, linkMethod: null, teamName: null, oppName: null, regulars: 0, official: null },
  3863290: {
    kind: "official",
    etf2lMatchId: 90482,
    linkMethod: "trends",
    teamName: "SBQRRA",
    oppName: "Champions of Light",
    regulars: 8,
    official: {
      competition: "Highlander Season 33 (Spring 2025): Low Playoffs",
      category: "Highlander Season",
      division: "Low",
      tier: 3,
      week: null,
      round: "Grand Final",
      score: [6, 3],
      defaultWin: false,
    },
  },
};

// Maps as the round-map pass resolved them; the grand final spans three.
const FIXTURE_SEGMENTS: Record<number, MatchDetail["segments"]> = {
  3863290: [
    { map: "koth_ashville_final1", firstRound: 1, lastRound: 6, rounds: 6, redWins: 2, blueWins: 4 },
    { map: "pl_vigil_rc10", firstRound: 7, lastRound: 10, rounds: 4, redWins: 3, blueWins: 1 },
    { map: "koth_proot_b5b", firstRound: 11, lastRound: 17, rounds: 7, redWins: 3, blueWins: 4 },
  ],
};

/** 4109131 is a real combined log: these are the parts it was built from. */
const FIXTURE_PARTS: Record<number, MatchDetail["parts"]> = {
  4109131: [
    { logId: 4109086, title: "serveme.tf #1563599 RED vs BLU", map: "koth_product_final", playedAt: 1757619000, durationS: 778, playerCount: 18 },
    { logId: 4109098, title: "serveme.tf #1563599 RED vs BLU", map: "pl_vigil_rc10", playedAt: 1757620200, durationS: 916, playerCount: 18 },
    { logId: 4109125, title: "serveme.tf #1563599 RED vs BLU", map: "pl_vigil_rc10", playedAt: 1757621600, durationS: 1122, playerCount: 18 },
  ],
};

const FIXTURES: MatchDetail[] = [match4109131, match4114301, match4111116, match3863290].map((f) => {
  const d = f as unknown as MatchDetail;
  const segments = FIXTURE_SEGMENTS[d.logId] ?? [
    { map: d.map, firstRound: 1, lastRound: d.rounds.length, rounds: d.rounds.length, redWins: 0, blueWins: 0 },
  ];
  return { ...d, context: FIXTURE_CONTEXT[d.logId] ?? null, segments, parts: FIXTURE_PARTS[d.logId] ?? [] };
});

// ---- fake match history -----------------------------------------------------

/** Deterministic PRNG so the fake list is stable across reloads. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

// Weighted towards the real map pool and the real class split (mostly Sniper).
const MAPS = ["koth_product_final", "pl_vigil_rc10", "pl_upward_f12", "koth_proot_b5b",
  "koth_ashville_final1", "cp_steel_f12", "pl_swiftwater_final1", null];
const CLASSES = ["sniper", "sniper", "sniper", "sniper", "sniper", "engineer", "spy", "medic"];

/** The two real fixtures, as list rows, ahead of the generated ones. */
const FIXTURE_ROWS: MatchSummary[] = FIXTURES.map((d) => {
  const me = d.players.find((p) => p.isMe) ?? null;
  return {
    logId: d.logId,
    playedAt: d.playedAt,
    map: d.map,
    title: d.title,
    durationS: d.durationS,
    format: d.format,
    league: d.league,
    etf2lMatchId: d.etf2lMatchId,
    demosTfId: d.demosTfId,
    parts: d.parts?.length ?? 0,
    rating: me?.rating?.score ?? null,
    classCount: null,
    redScore: d.redScore,
    blueScore: d.blueScore,
    hasDemo: d.demos.length > 0,
    context: d.context,
    maps: d.segments.map((s) => s.map).filter((m): m is string => m !== null),
    me: me && d.result
      ? {
          team: me.team,
          mainClass: me.mainClass,
          kills: me.kills,
          deaths: me.deaths,
          assists: me.assists,
          dmg: me.dmg,
          timeS: me.timeS,
          result: d.result,
        }
      : null,
  };
});

let newestLooks = 0;

let rereadListeners: Array<(s: { logId: number; step: string }) => void> = [];

const MOCK_HITS: CatalogueHit[] = [
  { accountId: 139131191, name: "Flashy", highest: { name: "Mid", tier: 2 }, mainClass: "sniper", medals: [1, 0, 0], officials: 25, lastSeen: 1_790_532_000 },
  { accountId: 227974365, name: "rzeke", highest: { name: "Premiership", tier: 0 }, mainClass: "spy", medals: [2, 1, 1], officials: 88, lastSeen: 1_790_532_000 },
  { accountId: 164932866, name: "Mifune", highest: { name: "High", tier: 1 }, mainClass: "engineer", medals: [0, 1, 0], officials: 41, lastSeen: 1_789_000_000 },
  // Only in your pugs, never in an official: greyed in the lists (Q74).
  { accountId: 412000001, name: "Flamingo", highest: null, mainClass: "scout", medals: [0, 0, 0], officials: 0, lastSeen: 1_789_500_000 },
];

const mockTeam = (id: number, name: string) => ({ id, name, avatar: null });
function mockProfile(accountId: number): PlayerProfile {
  const hit = MOCK_HITS.find((h) => h.accountId === accountId) ?? MOCK_HITS[0];
  const dd = mockTeam(37805, "DD14"), sbq = mockTeam(35600, "SBQRRA");
  return {
    accountId,
    steamid64: "76561198099396919",
    name: hit.name,
    aliases: ["flashy", "SBQR flashy", "FlashBangy"],
    country: "Netherlands",
    avatar: null,
    declaredClasses: ["Sniper"],
    playedClasses: [["sniper", 690], ["engineer", 30], ["scout", 16]],
    mainClass: hit.mainClass,
    current: { season: 36, seasonName: "Autumn 2026", division: "High", tier: 1, team: dd, played: 5, won: 4, lost: 1, place: null },
    highest: hit.highest,
    medals: [{ season: 33, seasonName: "Spring 2025", division: "Low", tier: 3, place: 1, team: sbq, how: "Grand Final 6-3" }],
    // From `hl mvp --json` on a copy, 21 October 2026.
    mvps: [
      { season: 30, seasonName: "Autumn 2023", division: "Open", tier: 4, class: "sniper", accountId, team: sbq, won: true, event: false, kind: "class", score: 1.12, seasonRating: 1.12, officials: 6, seasonMaps: 17, finalRating: null, finalMaps: 0, playoffsRating: null, playoffsMaps: 0 },
    ],
    seasons: [
      { season: 36, seasonName: "Autumn 2026", division: "High", tier: 1, team: dd, played: 5, won: 4, lost: 1, place: null },
      { season: 34, seasonName: "Summer 2025", division: "Mid", tier: 2, team: sbq, played: 6, won: 4, lost: 2, place: null },
      { season: 33, seasonName: "Spring 2025", division: "Low", tier: 3, team: sbq, played: 9, won: 7, lost: 2, place: 1 },
    ],
    officials: [
      { matchId: 93055, competition: "Highlander Season 36", tier: 2, time: 1_790_532_000, season: 36, division: "High", stage: "regular", round: "Week 5", team: dd, opponent: mockTeam(1, "TWS"), scoreFor: 4, scoreAgainst: 2, won: true },
      { matchId: 92011, competition: "Highlander Season 36", tier: 2, time: 1_789_900_000, season: 36, division: "High", stage: "regular", round: "Week 4", team: dd, opponent: mockTeam(2, "ЭТО МОЁ БОЛОТО"), scoreFor: 1, scoreAgainst: 5, won: false },
      { matchId: 98003, competition: "Crit or Treat! Highlander One-Night-Cup", tier: null, time: 1_793_476_600, season: 36, division: "Werewolves", stage: "Cup", round: "Grand Final", team: dd, opponent: mockTeam(5, "Gibus and The Gang"), scoreFor: 2, scoreAgainst: 1, won: true },
      { matchId: 98001, competition: "Crit or Treat! Highlander One-Night-Cup", tier: null, time: 1_793_473_000, season: 36, division: "Werewolves", stage: "Cup", round: "Round 1", team: dd, opponent: mockTeam(2, "TWS"), scoreFor: 2, scoreAgainst: 0, won: true },
      { matchId: 97002, competition: "Highlander Experimental Cup #10", tier: null, time: 1_780_600_000, season: 35, division: "Open", stage: "Cup", round: "Round 2", team: sbq, opponent: mockTeam(10, "Huntsmen"), scoreFor: 1, scoreAgainst: 3, won: false },
      { matchId: 85001, competition: "Highlander Season 33 Playoffs", tier: 4, time: 1_757_000_000, season: 33, division: "Low", stage: "Playoffs", round: "Grand Final", team: sbq, opponent: mockTeam(3, "Gibus and The Gang"), scoreFor: 6, scoreAgainst: 3, won: true },
    ],
    etf2lId: 97913,
    // An api-v2 /player answer, 3 October 2026.
    registered: 1_402_247_571,
    etf2lTitle: "Player",
    etf2lTeams: [
      { id: 35849, name: "The 9 Stooges", tag: "9S", kind: "Highlander Fun Team", country: "Croatia", avatar: "https://etf2l.org/wp-content/uploads/avatars/657792a02e49d.png" },
      { id: 37805, name: "DD14", tag: "DD14", kind: "Highlander", country: "Netherlands", avatar: null },
    ],
    bans: [],
  };
}

const tier = (tier: number, division: string, matches: number, logs: number, json: number, maps: number) => ({
  tier, division, matches, logs, jsonLogstf: Math.round(json / 4), jsonDropstf: json - Math.round(json / 4), jsonMoretf: Math.round(json / 10), raw: Math.round(json / 3), rawMissing: 2, maps, rosters: Math.round(matches / 2), oldest: 1_724_000_000, newest: 1_790_538_131,
});
let leagueSample: LeagueSample = {
  enabled: true,
  officials: 2950,
  rostersRead: 1210,
  players: 3480,
  discoveredAt: 1_790_700_000,
  logsListed: 5695,
  tiers: [tier(0, "Premiership", 78, 177, 140, 8), tier(1, "High", 83, 186, 90, 9), tier(2, "Mid", 124, 277, 60, 12), tier(3, "Low", 145, 322, 20, 9), tier(4, "Open", 154, 327, 0, 11)],
  bytes: 21_000_000,
  logstfResting: false,
  targetPerTier: 300,
};

/** Q69: the browser build's mass imports, for the page's life. */
type MassHandlers = {
  onSearch: (s: MassSearchStep) => void;
  onProgress: (s: MassRunStep) => void;
  onDone: (s: MassSummary) => void;
  onError: (e: { batchId: number; error: CmdError }) => void;
};
let massListeners: MassHandlers[] = [];
let mockBatches: MassBatch[] = [];
let mockMassCancel = false;

/** Q60: the browser build's bookmarks, for the page's life. */
let mockBookmarks: Bookmark[] = [{ kind: "season", id: 46, label: "Season 46", added: 0 }];

const FAKE_MATCHES: MatchSummary[] = (() => {
  const r = rng(42);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const out: MatchSummary[] = [];
  let t = 1_789_675_330;
  for (let i = 0; i < 180; i++) {
    t -= Math.floor(3_600 * (4 + r() * 60));
    const official = r() < 0.07;
    const kind: ContextKind = official ? "official" : r() < 0.75 ? "scrim" : "pug";
    const cls = pick(CLASSES);
    const opp = pick(["Valhalla", "Olutlaatikko", "The Openhatters", "BLEU", null]);
    const dur = Math.floor(1_200 + r() * 1_800);
    const [red, blue] = [Math.floor(r() * 4), Math.floor(r() * 4)];
    const team: "Red" | "Blue" = r() < 0.5 ? "Red" : "Blue";
    const [mine, theirs] = team === "Red" ? [red, blue] : [blue, red];
    const kills = Math.floor(4 + r() * 32);
    out.push({
      logId: 4_122_234 - i * 17,
      playedAt: t,
      map: pick(MAPS),
      title: official
        ? `ETF2L HL S36 High - DD14 vs ${pick(["TWS", "GOYDA", "9S", "Kebab"])}`
        : pick(["serveme.tf #1563599 RED vs BLU", "TF2Center Lobby #1330112", "pro vs noob scrim"]),
      durationS: dur,
      parts: 0,
      // A rating, not a percentile: a spread around 1.00 like the real one.
      rating: Math.round((0.6 + r() * 0.9) * 100) / 100,
      classCount: null,
      format: "highlander",
      league: official ? "etf2l" : null,
      etf2lMatchId: official ? 92_883 - i : null,
      demosTfId: r() < 0.82 ? 1_507_898 - i : null,
      redScore: red,
      blueScore: blue,
      hasDemo: r() < 0.15,
      maps: [],
      context: {
        kind,
        etf2lMatchId: official ? 92_883 - i : null,
        linkMethod: official ? "trends" : null,
        teamName: kind === "pug" ? null : "SBQRRA",
        oppName: kind === "pug" ? null : opp,
        regulars: kind === "pug" ? Math.floor(r() * 3) : 5 + Math.floor(r() * 4),
        official: official
          ? {
              competition: "Highlander Season 35 (Spring 2026): Division 2",
              category: "Highlander Season",
              division: "Division 2",
              tier: 2,
              week: 1 + (i % 7),
              round: `Week ${1 + (i % 7)}`,
              score: mine > theirs ? [2, 0] : [0, 2],
              defaultWin: false,
            }
          : null,
      },
      me: {
        team,
        mainClass: cls,
        kills,
        deaths: Math.floor(3 + r() * 25),
        assists: Math.floor(r() * 12),
        dmg: Math.floor(kills * (180 + r() * 260)),
        timeS: dur,
        result: mine > theirs ? "W" : mine < theirs ? "L" : "T",
      },
    });
  }
  return [...FIXTURE_ROWS, ...out, ...fakeSixes()].sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0));
})();

/** Season 53's tables from its real results, as a stored 6v6 season. */
function sixesLeague(): LeagueView {
  const ms = (sixesMatches53 as unknown as SixesMatches).matches.filter((m) => m.played && m.r1 !== null && m.r2 !== null);
  const by = new Map<string, Map<number, LeagueView["divisions"][number]["teams"][number]>>();
  for (const m of ms) {
    const d = m.division ?? "";
    const t = by.get(d) ?? new Map();
    by.set(d, t);
    for (const [c, us, them] of [[m.clan1, m.r1!, m.r2!], [m.clan2, m.r2!, m.r1!]] as const) {
      const row = t.get(c.id) ?? { teamId: c.id, name: c.name, avatar: c.avatar, record: { played: 0, won: 0, lost: 0, drawn: 0 }, scoreFor: 0, scoreAgainst: 0 };
      row.record.played += 1;
      if (us > them) row.record.won += 1;
      else if (us < them) row.record.lost += 1;
      else row.record.drawn += 1;
      row.scoreFor += us;
      row.scoreAgainst += them;
      t.set(c.id, row);
    }
  }
  const divisions = [...by.entries()].map(([division, t]) => ({
    division,
    teams: [...t.values()].sort((a, b) => b.record.won - a.record.won || b.scoreFor - b.scoreAgainst - (a.scoreFor - a.scoreAgainst)),
  }));
  const season = { season: 53, name: "Autumn 2026", divisions: divisions.map((d) => d.division), pool: [] };
  return { seasons: [season], season, divisions, pendingDetails: 0 };
}

/** Made-up 6v6 matches for the browser build's 6v6 list (the 6v6 plan, P1):
 *  6v6's maps and classes, tf2pickup and TF2Center pugs, no rating yet. */
function fakeSixes(): MatchSummary[] {
  const r = rng(66);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const maps = ["cp_process_f12", "cp_sunshine", "cp_gullywash_f9", "cp_metalworks_f7", "cp_granary_pro_rc17a3", "koth_product_final", "koth_bagel_rc13"];
  const out: MatchSummary[] = [];
  let t = 1_789_600_000;
  for (let i = 0; i < 36; i++) {
    t -= Math.floor(3_600 * (6 + r() * 70));
    const official = r() < 0.12;
    const kind: ContextKind = official ? "official" : r() < 0.5 ? "scrim" : "pug";
    const map = pick(maps);
    const koth = map.startsWith("koth_");
    const dur = Math.floor(900 + r() * 1_100);
    const [red, blue] = koth ? (r() < 0.5 ? [3, Math.floor(r() * 3)] : [Math.floor(r() * 3), 3]) : [Math.floor(r() * 6), Math.floor(r() * 6)];
    const team: "Red" | "Blue" = r() < 0.5 ? "Red" : "Blue";
    const [mine, theirs] = team === "Red" ? [red, blue] : [blue, red];
    const kills = Math.floor(6 + r() * 30);
    out.push({
      logId: 4_100_000 - i * 23,
      playedAt: t,
      map,
      title: official
        ? `ETF2L 6v6 S52 Div 3 - DD14 vs ${pick(["Kebab", "fuzzy", "Pandemonium"])}`
        : kind === "pug"
          ? pick(["tf2pickup.eu #48211", "TF2Center Lobby #1330950", "tf2pickup.eu #48302"])
          : "serveme.tf #1570021 RED vs BLU",
      durationS: dur,
      parts: 0,
      rating: null,
      classCount: null,
      format: "sixes",
      league: official ? "etf2l" : null,
      etf2lMatchId: official ? 91_200 - i : null,
      demosTfId: r() < 0.6 ? 1_506_000 - i : null,
      redScore: red,
      blueScore: blue,
      hasDemo: false,
      maps: [],
      context: {
        kind,
        etf2lMatchId: official ? 91_200 - i : null,
        linkMethod: official ? "trends" : null,
        teamName: null,
        oppName: null,
        regulars: kind === "pug" ? Math.floor(r() * 2) : 3 + Math.floor(r() * 3),
        official: null,
      },
      me: {
        team,
        mainClass: pick(["soldier", "soldier", "scout", "demoman", "medic"]),
        kills,
        deaths: Math.floor(5 + r() * 22),
        assists: Math.floor(r() * 14),
        dmg: Math.floor(kills * (220 + r() * 240)),
        timeS: dur,
        result: mine > theirs ? "W" : mine < theirs ? "L" : "T",
      },
    });
  }
  return out;
}

const fakeStats = (pending: number): IndexStats => ({
  indexed: 1494,
  superseded: 480,
  highlander: 666,
  sixes: 117,
  other: 17,
  unclassified: 214,
  officials: 58,
  fetched: 759 - pending,
  normalized: 759 - pending,
  sixesFetched: 117,
  pending,
  failed: 0,
  outsideWindow: allHistory ? 0 : 282,
});

// The full-history setting, for the Settings panel's dialog.
let allHistory = false;
let autoDelete = false;
let mockFormats: StoredFormat[] = ["highlander", "sixes"];
let mockSixesSample: SixesSampleStatus = {
  enabled: false,
  seasonsBack: 12,
  counts: { listed: 9412, downloaded: 3180, missing: 41, oldest: 1_605_000_000, newest: 1_794_590_000 },
  discoveredAt: 1_794_600_000,
};

let handlers: SyncHandlers | null = null;
let stvHandlers: StvHandlers | null = null;
const stvQueue: number[] = [];

function announceStv() {
  stvQueue.forEach((logId, position) => stvHandlers?.onQueued({ logId, position }));
}

/**
 * What the backend does once the file is down, at a watchable pace: link it,
 * read your recording and the server's (each then kept as a timeline), save.
 */
function afterDownload(logId: number, then: () => void) {
  const steps: Array<Partial<StvStage> & { step: StvStage["step"] }> = [{ step: "linking" }];
  for (const [demo, kind] of [[1, "pov"], [2, "stv"]] as const) {
    for (let pct = 0; pct <= 95; pct += 5) steps.push({ step: "reading", demo, of: 2, kind, pct });
    steps.push({ step: "keeping", demo, of: 2 });
  }
  steps.push({ step: "saving" });
  let i = 0;
  const next = () => {
    const s = steps[i++];
    if (!s) return then();
    stvHandlers?.onStage({ logId, demo: null, of: null, kind: null, pct: null, ...s });
    setTimeout(next, s.step === "reading" ? 90 : 500);
  };
  next();
}

/** Download whatever is at the head of the queue, then move on to the next. */
function runStv() {
  const logId = stvQueue[0];
  if (logId === undefined) return;
  const total = 48_000_000;
  let bytes = 0;
  const step = () => {
    bytes = Math.min(total, bytes + 6_000_000);
    stvHandlers?.onProgress({ logId, bytes, total });
    if (bytes < total) {
      setTimeout(step, 150);
      return;
    }
    afterDownload(logId, () => {
      stvHandlers?.onDone({ logId, demoId: 999, fileName: "match-20260823-1956-pl_upward_f12.dem", bytes, logShare: 0.37 });
      stvQueue.shift();
      announceStv();
      runStv();
    });
  };
  setTimeout(step, 150);
}
let busy = false;
/** Logs still waiting to be fetched; a completed sync clears it. */
let pending = 24;

/** Walks through every progress stage the real sync emits, quickly. */
let syncTimers: number[] = [];
let demoFolders: string[] = ["E:/TF2 archive/demoreviews"];

function simulateSync(kind: "sync" | "reprocess" | "rerate" | "demos") {
  busy = true;
  const steps: Array<() => void> = [];
  if (kind === "sync") {
    for (const rows of [100, 400, 800, 1200, 1280]) {
      steps.push(() => handlers?.onProgress({ kind: "indexing", source: "trends.tf", rows }));
    }
    steps.push(() => handlers?.onProgress({ kind: "indexing", source: "logs.tf", rows: 0 }));
    steps.push(() =>
      handlers?.onProgress({ kind: "indexed", trendsRows: 1280, logstfRows: 1492, superseded: 480 }),
    );
    // In the real order (sync_start): ETF2L before anything is fetched.
    for (let done = 0; done <= 3; done++) {
      steps.push(() => handlers?.onProgress({ kind: "etf2l", done, total: 3 }));
    }
    for (let done = 0; done <= 24; done += 2) {
      steps.push(() =>
        handlers?.onProgress({ kind: "fetching", done, total: 24, logId: 4_122_234 - done }),
      );
    }
    for (let done = 0; done <= 2; done++) {
      steps.push(() => handlers?.onProgress({ kind: "parts", done, total: 2 }));
    }
    for (let done = 0; done <= 24; done += 6) {
      steps.push(() => handlers?.onProgress({ kind: "rawLogs", done, total: 24 }));
    }
    for (const what of ["Refreshing your profile", "Matching demos.tf", "Reading ETF2L seasons", "Scanning your demos folder", "Resolving each round's map"]) {
      steps.push(() => handlers?.onProgress({ kind: "stage", what }));
      steps.push(() => handlers?.onProgress({ kind: "stage", what }));
    }
    for (let done = 0; done <= 24; done += 8) {
      steps.push(() => handlers?.onProgress({ kind: "fights", done, total: 24 }));
    }
    for (let done = 0; done <= 2; done++) {
      steps.push(() =>
        handlers?.onProgress({
          kind: "readingDemos",
          done,
          total: 2,
          logId: 4_122_234,
          what: { map: "pl_upward", playedAt: 1789401600, kind: "official", opponent: "Kebab" },
        }),
      );
    }
    for (let done = 0; done <= 666; done += 111) {
      steps.push(() => handlers?.onProgress({ kind: "rating", done, total: 666 }));
    }
  } else if (kind === "reprocess") {
    for (let done = 0; done <= 759; done += 69) {
      steps.push(() => handlers?.onProgress({ kind: "reprocessing", done, total: 759 }));
    }
    for (let done = 0; done <= 3_200; done += 800) {
      steps.push(() => handlers?.onProgress({ kind: "playerNumbers", done, total: 3_200 }));
    }
    steps.push(() => handlers?.onProgress({ kind: "stage", what: "Reading every player's numbers" }));
    steps.push(() => handlers?.onProgress({ kind: "rating", done: 759, total: 759 }));
  } else if (kind === "rerate") {
    steps.push(() => handlers?.onProgress({ kind: "stage", what: "Reading every player's numbers" }));
    steps.push(() => handlers?.onProgress({ kind: "stage", what: "Rating the league sample" }));
    steps.push(() => handlers?.onProgress({ kind: "rating", done: 759, total: 759 }));
  } else {
    for (let done = 0; done <= 3; done++) {
      steps.push(() =>
        handlers?.onProgress({ kind: "readingDemos", done, total: 3, logId: 4_122_234, what: { map: "pl_upward", playedAt: 1789401600, kind: "official", opponent: "Kebab" } }),
      );
    }
  }
  steps.push(() => {
    busy = false;
    const fetched = kind === "sync" ? pending : 0;
    if (kind === "sync") pending = 0;
    handlers?.onDone({
      kind,
      fetched,
      failed: 0,
      stats: fakeStats(pending),
      report:
        kind === "sync"
          ? { partsFetched: 7, rawFetched: 12, rawKills: 4_812, demosTfLinked: 3, combinedParts: 8, etf2lResults: 41, etf2lDetails: 6, demosLinked: 1, demosRead: 2, demosCleaned: 0, seconds: 134, problems: [] }
          : null,
    });
  });
  // Slow enough to read each step on the card.
  syncTimers = steps.map((step, i) => window.setTimeout(step, 450 * (i + 1)));
}

export const mockApi: Api = {
  updateKind: () => delay("self" as const),
  appStatus: (): Promise<AppStatus> =>
    delay({
      version: "0.1.0-mock",
      dbPath: "C:\\Users\\you\\AppData\\Roaming\\gg.highlander.rating\\hl.sqlite3",
      ready: state.steamid !== null && state.tfPath !== null,
      config: { ...state },
      // The browser mock is never a wiped install; the banner has its own
      // story in the preview when this is filled in by hand.
      restore: null,
    }),

  getConfig: () => delay({ ...state }),

  setSteamId: (input: string) => {
    if (!/^\d{17}$|^\[?U:1:\d+\]?$|^STEAM_[0-5]:[01]:\d+$|profiles\/\d+/i.test(input.trim())) {
      return Promise.reject({ kind: "invalid_steamid", message: `unrecognised format \`${input}\`` });
    }
    // The real backend canonicalises to SteamID64; approximate that by keeping
    // a SteamID64 as typed and standing in for any other format.
    const trimmed = input.trim();
    state.steamid = /^\d{17}$/.test(trimmed) ? trimmed : "76561198099396919";
    return delay({ ...state });
  },

  detectTfPath: () =>
    delay(fakeTfPath("D:\\SteamLibrary\\steamapps\\common\\Team Fortress 2\\tf", true)),

  inspectTfPath: (path: string) => delay(fakeTfPath(path, path.toLowerCase().includes("tf"))),

  setTfPath: (path: string) => {
    const info = fakeTfPath(path, true);
    state.tfPath = info.path;
    return delay(info);
  },

  listMatches: (q: MatchQuery): Promise<MatchPage> => {
    const filtered = FAKE_MATCHES.filter(
      (m) =>
        (q.format === null || m.format === q.format || (q.format.startsWith("!") && m.format !== q.format.slice(1))) &&
        (q.kind === null || m.context?.kind === q.kind) &&
        (q.from === null || (m.playedAt ?? 0) >= q.from) &&
        (q.to === null || (m.playedAt ?? 0) <= q.to) &&
        (!q.stvOnly || m.hasDemo),
    );
    // A class sort (Q61): a made-up count per match, highest first.
    const rows = /^(killed|diedto):/.test(q.sort ?? "")
      ? filtered
          .map((m) => ({ ...m, classCount: m.logId % 7 === 0 ? null : (m.logId * 31 + (q.sort ?? "").length) % 9 }))
          .sort((a, b) => (a.classCount === null ? 1 : b.classCount === null ? -1 : q.ascending ? a.classCount - b.classCount : b.classCount - a.classCount))
      : filtered;
    return delay({ total: rows.length, items: rows.slice(q.offset, q.offset + q.limit) });
  },

  // Generated rows have no detail behind them; they open a real fixture,
  // relabelled, so every row in browser mode leads somewhere.
  getMatch: (logId: number) => {
    const exact = FIXTURES.find((f) => f.logId === logId);
    // The list's second match was stored from more.tf, so its banner can be seen.
    const row = FAKE_MATCHES.find((m) => m.logId === logId);
    const base = exact ?? { ...FIXTURES[0], logId, standIn: logId === FAKE_MATCHES[1]?.logId ? "more.tf" : null };
    // A made-up 6v6 row opens as 6v6 on its own map, with midfights (P1).
    const d = !exact && row?.format === "sixes"
      ? {
          ...base,
          format: "sixes",
          map: row.map,
          title: row.title,
          rounds: base.rounds.map((r, i) => ({ ...r, firstcap: (i * 7 + logId) % 3 === 0 ? ("Blue" as const) : ("Red" as const) })),
          // Two players brought out an off-class for a moment.
          players: base.players.map((p, i) =>
            i === 1 ? { ...p, mainClass: "soldier", classes: [["soldier", 1500], ["engineer", 140], ["heavy", 95]] as Array<[string, number]> }
            : i === 4 ? { ...p, mainClass: "scout", classes: [["scout", 1610], ["sniper", 75]] as Array<[string, number]> }
            : p),
        }
      : base;
    // Fixtures stored before accuracy was read carry none: a spread from
    // the player's id, so the column and its colours can be seen.
    return delay({ ...d, players: d.players.map((p) => (p.accuracy !== undefined ? p : { ...p, accuracy: p.mainClass === "heavy" || p.mainClass === "pyro" ? null : 0.2 + ((p.accountId % 37) / 37) * 0.45 })) });
  },

  // Real profiles exported with `hl profile <class> --json`. Classes without
  // a fixture come back empty, like a class with no rated games.
  // A filtered profile keeps the fixture's numbers but narrows its game lists,
  // which is enough to exercise the layout.
  // Fights from `hl fights sniper --json`; the period narrows nothing here.
  getProfile: (cls: string | null, kind: ContextKind | null = null) => {
    const fights = (cls ?? "sniper") === "sniper" ? (fightsSniper as unknown as FightsCard) : null;
    // Aim only exists for matches with a demo, so the mock carries the real
    // shape of it: a smaller sample than the rating's.
    const aim = { kills: 312, errorDeg: 5.8, beforeDeg: 15.2, flickDeg: 10.4, rangeUnits: 1147, heldShare: 0.24, biasX: 0.6, biasY: 2.4 };
    const aimAll = { kills: 496, errorDeg: 6.3, beforeDeg: 16.5, flickDeg: 11.1, rangeUnits: 1096, heldShare: 0.22, biasX: 0.8, biasY: 2.9 };
    const life = { scopedShare: 0.23, minutes: 412, deaths: 218, nearestMate: 502, aloneShare: 0.08, scopedShareDeaths: 0.51, behindShare: 0.28 };
    const lifeAll = { scopedShare: 0.21, minutes: 640, deaths: 354, nearestMate: 449, aloneShare: 0.1, scopedShareDeaths: 0.49, behindShare: 0.31 };
    const byClass: Record<string, ProfileResponse> = {
      sniper: {
        ...(profileSniper as unknown as ProfileResponse),
        fights,
        aim,
        life,
        aimAll,
        lifeAll,
        headline: { games: 661, seconds: 852_411, won: 339, lost: 302, tied: 20, kills: 9_120, deaths: 6_310, assists: 1_780, damage: 4_901_600, dpm: 345.0, accuracy: 0.36, accuracyGames: 612 },
      },
      engineer: { ...(profileEngineer as unknown as ProfileResponse), fights: null, aim: null, life: null, aimAll: null, lifeAll: null },
    };
    const hit = byClass[cls ?? "sniper"];
    if (!hit?.profile || kind === null)
      return delay(hit ?? { classes: byClass.sniper.classes, profile: null, fights: null, aim: null, life: null, aimAll: null, lifeAll: null });
    const p = hit.profile;
    const trend = p.trend.filter((t) => t.kind === kind);
    const only = <T extends { kind: ContextKind | null }>(xs: T[]) => xs.filter((x) => x.kind === kind);
    return delay({
      ...hit,
      profile: trend.length === 0 ? null : { ...p, filter: kind, games: trend.length, trend, best: only(p.best), worst: only(p.worst) },
    });
  },

  // 6v6 by role: the Sniper fixture's history standing in for a pocket's,
  // with 6v6's own breakdown; what needs 6v6 demos is empty.
  getProfileSixes: (role: string | null, kind: ContextKind | null = null, _from: number | null = null, _to: number | null = null, _account: number | null = null) => {
    const base = profileSniper as unknown as ProfileResponse;
    const r = role ?? "pocket";
    if (!base.profile || !["pocket", "roamer", "off:sniper"].includes(r)) return delay({ classes: [], profile: null, fights: null, aim: null, life: null, aimAll: null, lifeAll: null });
    const comp = (component: string, label: string, unit: string, weight: number, formPct: number, careerPct: number, formRaw: number) => ({ component, label, unit, weight, formPct, careerPct, formRaw });
    const p = base.profile;
    const trend = kind ? p.trend.filter((x) => x.kind === kind) : p.trend;
    return delay({
      classes: [["pocket", 142], ["roamer", 38], ["off:sniper", 6]] as Array<[string, number]>,
      profile: {
        ...p,
        class: r,
        filter: kind,
        trend,
        games: trend.length,
        extras: [
          { label: "Airshots, career", value: "312", detail: "2.20 per game", hint: "Enemies you hit in the air, across every rated game in this role." },
          { label: "Medic picks, career", value: "171", detail: "1.20 per game", hint: "Enemy Medics you killed, across every rated game in this role." },
        ],
        byDivision: [],
        components: [
          comp("impact_kills", "Kills", "per 10 min", 0.28, 61, 55, 7.4),
          comp("space", "Space created", "of the team's damage taken", 0.2, 72, 64, 31.5),
          comp("dpm", "Damage per minute", "dmg/min", 0.16, 58, 52, 262),
          comp("deaths", "Deaths", "per 10 min", 0.12, 44, 47, 5.1),
          comp("airshots", "Airshots", "per 10 min", 0.08, 39, 41, 0.8),
          comp("medic_picks", "Medic picks", "per 10 min", 0.16, 51, 50, 0.6),
        ],
      },
      // Your own page has fights, aim and lives in the role (the parity
      // pass); the Sniper fixture's stand in.
      fights: _account === null ? base.fights : null,
      aim: _account === null ? base.aim : null,
      life: _account === null ? base.life : null,
      aimAll: _account === null ? base.aimAll : null,
      lifeAll: _account === null ? base.lifeAll : null,
      headline: { games: 142, seconds: 290_000, won: 81, lost: 55, tied: 6, kills: 2_410, deaths: 1_620, assists: 1_050, damage: 1_266_000, dpm: 262.0, accuracy: null, accuracyGames: 0 },
    });
  },

  getOwner: () => {
    // Whoever the SteamID was last set to; only the fixtures' owner has a name.
    const id = state.steamid ?? "76561198099396919";
    return delay({ steamid64: id, name: id === "76561198099396919" ? "Flashy" : null, avatar: null });
  },

  // From `hl seasons sniper --json`.
  listSeasons: () => delay((seasonsSniper as unknown as SeasonsView).seasons.map((r) => r.season)),
  getSeasons: (cls: string) => delay({ ...(seasonsSniper as unknown as SeasonsView), class: cls }),

  // One real analysis (the TWS official on Upward); every match opens it.
  getAim: (logId: number, player?: number) => {
    // Plausible readings so the tab can be worked on in a browser: mostly
    // held angles, a few flicks, Sniper ranges.
    const r = rng(logId);
    const kills = Array.from({ length: 18 }, (_, i) => {
      const flick = r() < 0.25 ? 20 + r() * 60 : r() * 6;
      const errorDeg = 0.4 + r() * 2.5;
      const beforeDeg = flick > 10 ? 15 + r() * 40 : r() * 6;
      // A miss has a direction: a slight high-right habit, as a real one is.
      const split = (mag: number, biasX: number, biasY: number) => {
        const a = r() * Math.PI * 2;
        return [mag * Math.cos(a) + biasX, mag * Math.sin(a) + biasY] as const;
      };
      const [dxDeg, dyDeg] = split(errorDeg * 0.7, 0.3, 0.9);
      const [beforeDxDeg, beforeDyDeg] = split(beforeDeg * 0.7, 0.4, 1.1);
      // A path that closes on the head, with a little overshoot on flicks.
      const path: Array<[number, number]> = Array.from({ length: 10 }, (_, j) => {
        const t = j / 9;
        const ease = 1 - Math.pow(1 - t, 2.5);
        const over = flick > 10 && t > 0.6 && t < 0.9 ? -0.25 : 0;
        return [
          beforeDxDeg * (1 - ease + over) + dxDeg * ease,
          beforeDyDeg * (1 - ease + over) + dyDeg * ease,
        ] as [number, number];
      });
      return {
        demoId: 1,
        shooter: player ?? 139131191,
        path,
        tick: 5_000 + i * 1_800,
        atRaw: null,
        roundNum: 1 + (i % 5),
        victim: null,
        errorDeg,
        beforeDeg,
        dxDeg,
        dyDeg,
        beforeDxDeg,
        beforeDyDeg,
        flickDeg: flick,
        rangeUnits: 300 + r() * 1_900,
        height: Math.round((r() - 0.5) * 600),
        victimSeen: r() > 0.1,
        shooterSeen: true,
        headshot: r() > 0.45,
      };
    });
    const seen = kills.filter((k) => k.victimSeen);
    const mean = (f: (k: (typeof kills)[number]) => number) => seen.reduce((n, k) => n + f(k), 0) / seen.length;
    const totals = {
      kills: seen.length,
      errorDeg: mean((k) => k.errorDeg),
      beforeDeg: mean((k) => k.beforeDeg),
      flickDeg: mean((k) => k.flickDeg),
      rangeUnits: mean((k) => k.rangeUnits),
      heldShare: seen.filter((k) => k.beforeDeg <= 3).length / seen.length,
      biasX: mean((k) => k.dxDeg),
      biasY: mean((k) => k.dyDeg),
    };
    const deaths = Array.from({ length: 11 }, (_, i) => ({
      demoId: 1,
      who: player ?? 139131191,
      tick: 6_000 + i * 2_600,
      atRaw: null,
      roundNum: 1 + (i % 5),
      killer: null,
      killerRange: r() < 0.3 ? null : 200 + r() * 1_600,
      // Most deaths come from ahead, a third from beside or behind.
      killerDxDeg: (r() < 0.33 ? 90 + r() * 90 : r() * 60) * (r() < 0.5 ? 1 : -1),
      killerDyDeg: (r() - 0.5) * 30,
      nearestMate: 100 + r() * 1_400,
      matesNear: r() < 0.15 ? 0 : 1 + Math.floor(r() * 3),
      scoped: r() < 0.5,
      seen: true,
    }));
    const life = {
      scopedShare: 0.24,
      minutes: 31,
      deaths: deaths.length,
      nearestMate: deaths.reduce((n, d) => n + (d.nearestMate ?? 0), 0) / deaths.length,
      aloneShare: deaths.filter((d) => d.matesNear === 0).length / deaths.length,
      scopedShareDeaths: deaths.filter((d) => d.scoped).length / deaths.length,
      behindShare: deaths.filter((d) => Math.abs(d.killerDxDeg) > 90).length / deaths.length,
    };
    return delay(
      {
        player: player ?? 139131191,
        stv: true,
        kills,
        deaths,
        totals,
        life,
        career: { ...totals, errorDeg: 2.1, beforeDeg: 16.5, flickDeg: 11.1, rangeUnits: 1096, heldShare: 0.22, biasX: 0.8, biasY: 2.9 },
        careerLife: { ...life, scopedShare: 0.21, nearestMate: 449, aloneShare: 0.1, scopedShareDeaths: 0.49, behindShare: 0.31 },
      },
      200,
    );
  },

  playedFilters: (q?: { format?: string | null; kind?: string | null; class?: string | null; map?: string | null }) => {
    // Narrower filters, smaller counts: enough to see them follow.
    const share = (q?.kind ? 0.3 : 1) * (q?.map ? 0.2 : 1);
    const scale = (rows: Array<[string, number]>, by: number) => rows.map(([n, c]) => [n, Math.max(1, Math.round(c * by))] as [string, number]);
    // The 6v6 list's own classes and maps (the 6v6 plan, P1).
    if (q?.format === "sixes") {
      return delay({
        classes: scale([["soldier", 14], ["scout", 8], ["demoman", 8], ["medic", 6]], share),
        maps: scale([["process", 7], ["sunshine", 6], ["product", 6], ["gullywash", 5], ["metalworks", 5], ["bagel", 4], ["granary", 3]], (q?.kind ? 0.3 : 1) * (q?.class ? 0.5 : 1)),
      });
    }
    return delay({
      classes: scale([
        ["sniper", 646],
        ["engineer", 58],
        ["scout", 21],
        ["spy", 14],
        ["medic", 9],
      ], share),
      maps: scale([
        ["product", 143],
        ["upward", 119],
        ["vigil", 98],
        ["swiftwater", 74],
        ["steel", 41],
        ["proot", 22],
      ], (q?.kind ? 0.3 : 1) * (q?.class ? 0.5 : 1)),
    });
  },

  getParts: (logId: number) => {
    // The combined fixture's three logs, two of them already "fetched": the
    // third exercises the fetch-on-demand path.
    const d = FIXTURES.find((f) => f.logId === logId);
    const parts = d?.parts ?? [];
    return delay(
      parts.map((p, i) => ({
        logId: p.logId,
        title: p.title,
        map: p.map,
        playedAt: p.playedAt,
        durationS: p.durationS,
        // A part is one map, so it has no segments -- the mock used to
        // inherit the combined log's three, which is why the browser never
        // reproduced the crash the built app had.
        detail: i < 2 && d ? ({ ...d, logId: p.logId, map: p.map, parts: [], segments: [] } as MatchDetail) : null,
        // Two rounds per part, as a real combined log splits them.
        parentRounds: [i * 2 + 1, i * 2 + 2],
      })),
      150,
    );
  },
  fetchPart: (partId: number) => {
    const d = FIXTURES[0];
    return delay({ ...d, logId: partId, parts: [], segments: [] } as MatchDetail, 600);
  },

  // Stateful, so the checkbox behaves in a browser the way it behaves in
  // the app. A mock that always answers "off" makes a working toggle look
  // broken, which is exactly the trap the parts fixture set with segments.
  autoDeleteDemos: () => delay(autoDelete),
  setAutoDeleteDemos: (on: boolean) => {
    autoDelete = on;
    return delay(on);
  },

  // Four downloaded STVs, one of them not finished with, so the panel's
  // "left alone" path is reachable in a browser.
  downloadedDemos: () =>
    delay([
      { demoId: 11, fileName: "stv_upward_2026-09-17.dem", sizeBytes: 82_400_000, map: "pl_upward_f12", startUtc: 1758100000, logs: 1, read: true },
      { demoId: 12, fileName: "stv_product_2026-09-14.dem", sizeBytes: 74_100_000, map: "koth_product_final", startUtc: 1757800000, logs: 2, read: true },
      { demoId: 13, fileName: "stv_vigil_2026-09-10.dem", sizeBytes: 69_800_000, map: "pl_vigil_rc9", startUtc: 1757400000, logs: 1, read: true },
      { demoId: 14, fileName: "stv_steel_2026-09-09.dem", sizeBytes: 91_200_000, map: "cp_steel_f12", startUtc: 1757300000, logs: 1, read: false },
    ]),

  deleteDownloadedDemos: (only: number | null = null, force = false) =>
    delay(
      only === null
        ? { deleted: force ? 4 : 3, bytes: force ? 317_500_000 : 226_300_000, skipped: force ? 0 : 1 }
        : { deleted: 1, bytes: 82_400_000, skipped: 0 },
      400,
    ),

  // The buildings beside the first life's teleport, as the routes are laid out.
  getBuildings: async (logId: number) => {
    const paths = await mockApi.getPaths(logId);
    const life = paths[0];
    const [, ax, ay] = life.points[19];
    const [, bx, by] = life.points[20];
    const b = (kind: BuildingRow["kind"], end: BuildingRow["end"], x: number, y: number, team: number): BuildingRow => ({
      demoId: 1, kind, end, team, builder: 1, builderName: "engie", x, y, z: 0, fromTick: 4_000, toTick: 20_000, level: 3,
    });
    return [
      b("teleporter", null, ax + 40, ay - 30, 3),
      b("teleporter", null, bx - 40, by + 30, 3),
      b("sentry", null, bx + 400, by + 250, 3),
      b("dispenser", null, bx + 470, by + 180, 3),
      b("sentry", null, ax - 900, ay - 300, 2),
    ];
  },
  // Q69: a pretend demos.tf, and a pretend run that takes a moment per demo.
  massSearch: async (_accountId: number, map: string, cls: string | null, want: number) => {
    for (let page = 1; page <= 3; page++) {
      massListeners.forEach((h) => h.onSearch({ step: "listing", page, found: page * 9 }));
      await delay(null, 150);
    }
    const out: MassCandidate[] = Array.from({ length: Math.min(want, 40) }, (_, i) => ({
      demosTfId: 1_515_729 - i * 37,
      time: 1_791_313_449 - i * 86_400 * 3,
      durationS: 1500,
      map: `koth_${map}_final`,
      name: `match-${i}.dem`,
      class: cls,
      team: i % 2 === 0 ? "Blue" : "Red",
      here: i === 3,
      localLog: i % 3 === 0 ? 4_115_749 - i : null,
    }));
    return out;
  },
  massStart: async (accountId: number, map: string, cls: string | null, picks: Array<{ demosTfId: number }>) => {
    const batchId = mockBatches.length + 1;
    const batch: MassBatch = {
      batchId,
      accountId,
      map,
      class: cls,
      createdAt: Math.floor(Date.now() / 1000),
      finishedAt: null,
      kept: null,
      demos: picks.map((p) => ({ demosTfId: p.demosTfId, demoId: null, logId: null, status: "queued", error: null, sizeBytes: null })),
    };
    mockBatches.unshift(batch);
    void (async () => {
      for (const [i, d] of batch.demos.entries()) {
        if (mockMassCancel) {
          d.status = "skipped";
          continue;
        }
        for (const f of [0.3, 0.7, 1]) {
          massListeners.forEach((h) => h.onProgress({ batchId, done: i, total: batch.demos.length, demosTfId: d.demosTfId, stage: "download", bytes: f * 60e6, ofBytes: 60e6 }));
          await delay(null, 120);
        }
        const failed = i === 2;
        Object.assign(d, failed ? { status: "failed", error: "has this match's players, but none of its kills line up" } : { status: "done", demoId: 100 + i, logId: 4_100_000 + i, sizeBytes: 60e6 });
      }
      batch.finishedAt = Math.floor(Date.now() / 1000);
      const sum: MassSummary = {
        batchId,
        done: batch.demos.filter((d) => d.status === "done").length,
        failed: batch.demos.filter((d) => d.status === "failed").length,
        skipped: batch.demos.filter((d) => d.status === "skipped").length,
        bytesOnDisk: batch.demos.reduce((n, d) => n + (d.sizeBytes ?? 0), 0),
      };
      mockMassCancel = false;
      massListeners.forEach((h) => h.onDone(sum));
    })();
    return batchId;
  },
  massCancel: async () => {
    mockMassCancel = true;
  },
  massBatches: () => delay(mockBatches.map((b) => ({ ...b, demos: b.demos.map((d) => ({ ...d })) }))),
  massKeep: async (batchId: number, keep: boolean) => {
    const b = mockBatches.find((x) => x.batchId === batchId);
    if (!b) return 0;
    b.kept = keep;
    let freed = 0;
    if (!keep)
      for (const d of b.demos) {
        freed += d.sizeBytes ?? 0;
        d.sizeBytes = null;
      }
    return freed;
  },
  massForget: async (batchId: number) => {
    mockBatches = mockBatches.filter((b) => b.batchId !== batchId);
  },
  // The full scouting report: nothing to scout in the browser.
  scoutPlan: async (teamId: number) => delay<ScoutPlan>({ teamId, since: Math.floor(Date.now() / 1000) - 40 * 86_400, logs: [], toDownload: 0 }, 200),
  scoutStart: async () => {},
  scoutCancel: async () => {},
  getScoutReport: async () => delay<ScoutReport | null>(null, 100),
  getScoutHead: async () => delay(null, 50),
  getMapGeo: async () => delay(null, 50),
  onScout: async () => () => {},
  onMass: async (h: MassHandlers) => {
    massListeners.push(h);
    return () => {
      massListeners = massListeners.filter((x) => x !== h);
    };
  },
  setMatchKind: (logId: number, kind: ContextKind | null) => {
    const m = FAKE_MATCHES.find((x) => x.logId === logId);
    if (!m?.context) return delay(false);
    if (kind === null) m.context = { ...m.context, linkMethod: null };
    else m.context = { ...m.context, kind, linkMethod: "manual" };
    return delay(true, 100);
  },
  livesMaps: (_accountId: number) =>
    delay<MapWithLives[]>([
      { map: "product", name: "koth_product_final", matches: 10, lives: 143 },
      { map: "upward", name: "pl_upward_f12", matches: 4, lives: 57 },
    ]),
  livesPlayers: (_accountId: number, _map: string) =>
    delay<MapPlayer[]>([
      { accountId: 900_001, name: "kawaii", classes: [["sniper", 7], ["scout", 1]], matches: 8, shared: 6 },
      { accountId: 900_002, name: "b4nny", classes: [["scout", 5]], matches: 5, shared: 0 },
    ]),
  stvCoverage: (_logId: number) => delay<StvCoverage | null>({ rounds: [1, 2, 3, 4, 5, 6, 7, 8, 9], covered: [4, 5, 6] }),
  findStvParts: (_logId: number) =>
    delay<StvPart[]>(
      [
        { demosTfId: 1499987, name: "match-20260830-2015-koth_product_final.dem", time: 1788115000, duration: 1080, rounds: [1, 2, 3], here: false },
        { demosTfId: 1500000, name: "match-20260830-2034-koth_product_final.dem", time: 1788116000, duration: 1070, rounds: [4, 5, 6], here: true },
      ],
      600,
    ),
  missingStvParts: () =>
    delay<GappyMatch[]>(
      [
        { logId: 4112795, map: "koth_product_final", playedAt: 1788113751, rounds: 9, covered: [4, 5, 6], missing: [1, 2, 3, 7, 8, 9] },
        { logId: 4109131, map: "pl_upward_f12", playedAt: 1787900000, rounds: 6, covered: [5, 6], missing: [1, 2, 3, 4] },
      ],
      400,
    ),
  livesOpposite: async (_accountId: number, map: string, _cls: string | null) => {
    // The other side of the same lives, so the preview has an opposite.
    const v = await mockApi.livesOnMap(900_003, map);
    return { ...v, lives: v.lives.map((l) => ({ ...l, team: l.team === "Red" ? ("Blue" as const) : ("Red" as const) })) };
  },
  matchOpenings: async (logId: number) => {
    // Six rounds, nine a side, each running out from spawn to a spot and
    // holding it, so the heat has somewhere to build.
    const r = rng(logId % 997);
    const classes = ["scout", "soldier", "pyro", "demoman", "heavy", "engineer", "medic", "sniper", "spy"];
    const lives: LifeOnMap[] = [];
    for (let round = 1; round <= 6; round++)
      for (const team of ["Red", "Blue"] as const)
        classes.forEach((cls, k) => {
          const dir = team === "Red" ? 1 : -1;
          let [x, y] = [team === "Red" ? -2_100 : 2_100, -400 + k * 100];
          const [hx, hy] = [dir * (-1_300 + k * 140 + r() * 200), -700 + k * 160 + r() * 200];
          const points: Array<[number, number]> = [];
          for (let j = 0; j < 160; j++) {
            const run = j < 60;
            x += run ? (hx - x) / (60 - j) + (r() - 0.5) * 40 : (r() - 0.5) * 50;
            y += run ? (hy - y) / (60 - j) + (r() - 0.5) * 40 : (r() - 0.5) * 50;
            points.push([Math.round(x), Math.round(y)]);
          }
          lives.push({ logId, playedAt: 1_790_000_000, demoId: 1, stv: true, accountId: 900_100 + (team === "Red" ? 0 : 9) + k, class: cls, team, roundNum: round, died: true, seconds: 40, points, capped: false, afterEnemyCap: false, midFight: false, openingT: points.map((_, j) => j * 0.25), openingSkip: 0, openingRound: round, firstKill: 18 + r() * 15 });
        });
    return delay(lives, 200);
  },
  livesOnMap: (accountId: number, map: string) => {
    // Wandering routes from each side's half, so the view has a pattern.
    const r = rng(map.length * 7 + (accountId % 97));
    const classes = ["sniper", "sniper", "engineer", "scout", "spy"];
    // Product at Emiel's scale (Q64: about 3,000 lives), Upward small.
    const lives: LifeOnMap[] = Array.from({ length: map === "product" ? 3000 : 60 }, (_, i) => {
      const team = i % 2 === 0 ? "Red" : "Blue";
      let [x, y] = [team === "Red" ? -2_200 + r() * 600 : 1_600 + r() * 600, -800 + r() * 1_600];
      const points: Array<[number, number]> = [];
      for (let j = 0; j < 30 + Math.floor(r() * 60); j++) {
        x += (team === "Red" ? 1 : -1) * r() * 90;
        y += (r() - 0.5) * 120;
        points.push([Math.round(x), Math.round(y)]);
      }
      return { logId: 4_100_000 + (i % 10), playedAt: 1_790_000_000 - (i % 10) * 86_400 * 9, demoId: i % 10, stv: i % 10 === 0, accountId, class: classes[i % classes.length], team, roundNum: 1 + (i % 5), died: r() < 0.7, seconds: points.length / 4, points, capped: i % 4 === 0, afterEnemyCap: i % 6 === 1, midFight: i % 2 === 0, openingT: i % 5 === 0 ? points.map((_, j) => j * 0.5) : [], openingSkip: 0, openingRound: i % 5 === 0 ? 1 + (i % 5) : null, firstKill: i % 5 === 0 ? 12 + (i % 7) * 4 : null };
    });
    return delay<LivesOnMapView>({ map, matches: 10, stvMatches: 1, lives }, 300);
  },
  getPaths: (logId: number) => {
    // A lap of a small loop, so the layer has something to draw in a browser.
    const r = rng(logId);
    const lives = Array.from({ length: 6 }, (_, i) => {
      const cx = -1_000 + r() * 2_000;
      const cy = -1_000 + r() * 2_000;
      const points = Array.from({ length: 40 }, (_, j) => {
        const t = (j / 39) * Math.PI * 2;
        // The first life takes a teleporter half way: a jump across the map.
        const tele = i === 0 && j >= 20 ? 2_600 : 0;
        return [5_000 + i * 900 + j * 16, Math.round(cx + Math.cos(t) * 700) + tele, Math.round(cy + Math.sin(t) * 500), 0] as [
          number,
          number,
          number,
          number,
        ];
      });
      return {
        demoId: 1,
        seq: i,
        accountId: i % 3 === 0 ? 139131191 : 1000 + i,
        fromTick: points[0][0],
        toTick: points[39][0],
        roundNum: 1 + (i % 5),
        died: r() < 0.6,
        points,
        // A long life takes a point or three; a short one takes none.
        caps: (i % 2 === 0
          ? ([
              [43, 1],
              [95, 2],
              [229, 3],
            ] as Array<[number, number]>)
          : []
        ).slice(0, 1 + (i % 3)),
      };
    });
    return delay(lives, 150);
  },

  allHistory: () => delay(allHistory),
  setAllHistory: (on: boolean) => {
    allHistory = on;
    return delay(on);
  },
  // A tester's folder as it was in October 2026: a whole copy of a 2.3 GB
  // database from before, a new one without the league's logs, a copy a
  // sync was cut off writing, and the database a restore replaced.
  getStorageOverview: () => {
    const now = Math.floor(Date.now() / 1000);
    const backups = [
      { path: "C:/data/backups/hl-20261029-201000.sqlite3", bytes: 760_000_000, madeAt: now - 1_800 },
      { path: "C:/data/backups/hl-20261028-190000.sqlite3", bytes: 2_300_000_000, madeAt: now - 90_000 },
    ];
    const strays: StorageOverview["strays"] = [
      { path: "C:/data/backups/hl-20261027-150000.part", bytes: 1_900_000_000, madeAt: now - 190_000, kind: "partial" },
      { path: "C:/data/hl.sqlite3.replaced", bytes: 1_400_000_000, madeAt: now - 600_000, kind: "replaced" },
    ];
    return delay<StorageOverview>({
      dir: "C:/data/backups",
      database: 2_300_000_000,
      backups,
      backupsBytes: backups.reduce((n, b) => n + b.bytes, 0),
      strays,
      straysBytes: strays.reduce((n, b) => n + b.bytes, 0),
      keep: 5,
      budget: 3_000_000_000,
    });
  },
  // Measured on the 25 October copy, in the app's grouping.
  getStorageBreakdown: () =>
    delay<StoragePart[]>([
      { key: "league_logs", label: "League officials' logs: logs.tf JSON and server logs", bytes: 746_000_000, inBackups: false, comesBack: true, tables: [["league_rawlog", 540_000_000], ["league_log_json", 206_000_000]] },
      { key: "ratings", label: "Ratings, baselines and stats", bytes: 289_000_000, inBackups: true, comesBack: false, tables: [["baseline", 134_000_000], ["rating", 103_000_000], ["log_weapon", 15_000_000]] },
      { key: "demos", label: "Demo timelines, aim and positions", bytes: 150_000_000, inBackups: true, comesBack: false, tables: [["demo_timeline", 127_000_000], ["demo_path", 16_000_000]] },
      { key: "your_logs", label: "Your logs, server logs and kills", bytes: 135_000_000, inBackups: true, comesBack: true, tables: [["rawlog", 80_000_000], ["log_raw", 28_000_000], ["kill_event", 22_000_000]] },
      { key: "league", label: "League ratings, seasons, rosters and teams", bytes: 70_000_000, inBackups: true, comesBack: true, tables: [["league_rating", 58_000_000]] },
      { key: "other", label: "Settings, bookmarks and the rest", bytes: 4_000_000, inBackups: true, comesBack: false, tables: [["app_config", 1_000_000]] },
    ]),
  deleteBackup: (path: string) => {
    console.info("would delete", path);
    return delay(1_900_000_000);
  },
  listBackups: () =>
    delay({
      dir: "C:\Users\you\AppData\Roaming\gg.highlander.rating\backups",
      items: [
        { path: "…\hl-20260920-120340.sqlite3", bytes: 183_730_176, madeAt: Math.floor(Date.now() / 1000) - 3_600 },
        { path: "…\hl-20260919-201112.sqlite3", bytes: 182_100_000, madeAt: Math.floor(Date.now() / 1000) - 90_000 },
      ],
    }),
  // Files to try the Reload path with, from localStorage "hl.mock.langFiles"
  // as [{ id, text }]; none by default.
  languageFiles: () => {
    let files: Array<{ id: string; text: string }> = [];
    try {
      files = JSON.parse(localStorage.getItem("hl.mock.langFiles") ?? "[]");
    } catch {
      // Not valid JSON: try it with none.
    }
    return delay({ dir: "C:\\Users\\you\\AppData\\Roaming\\gg.highlander.rating\\lang", files });
  },
  // A few "ETF2L names" for the browser preview: the fixture teammates'
  // names in capitals, so the swap is easy to see.
  etf2lNames: () =>
    delay(
      Object.fromEntries(
        (teammatesAll as unknown as Teammates).teammates.slice(0, 12).map((m) => [String(m.accountId), m.name.toUpperCase()]),
      ),
    ),
  saveLanguageFile: (id: string, text: string) => {
    console.info("would save", `${id}.lang`, `${text.length} characters`);
    return delay({ path: `C:\\Users\\you\\AppData\\Roaming\\gg.highlander.rating\\lang\\${id}.lang`, created: true });
  },
  revealPath: (path: string) => {
    console.info("would reveal", path);
    return delay(undefined as void);
  },
  restoreBackup: (path: string) => {
    console.info("would restore", path);
    return delay(undefined as void);
  },
  declineRestore: () => delay(undefined as void),
  backupNow: () =>
    delay({ path: "…\hl-now.sqlite3", bytes: 183_900_000, madeAt: Math.floor(Date.now() / 1000) }),
  saveBackupAs: async (suggested: string) =>
    delay({ path: "D:/backups/" + suggested, bytes: 183_900_000, madeAt: Math.floor(Date.now() / 1000) }),

  // Spies found now and then, by whoever is not a Spy on the other team.
  getDemoStats: (logId: number) => {
    const m = FIXTURES.find((f) => f.logId === logId) ?? FIXTURES[0];
    const ps = m.players as Array<{ accountId: number; name: string; team: string; mainClass: string | null }>;
    const pyro = ps.find((p) => p.mainClass === "pyro") ?? ps[0];
    const enemy = ps.find((p) => p.team !== pyro.team && p.mainClass === "soldier") ?? ps.find((p) => p.team !== pyro.team) ?? ps[1];
    const line = (i: number) => {
      const base = 15 + ((i * 37) % 70);
      const points: Array<[number, number]> = Array.from({ length: 40 }, (_, k) => [k * 45, base + ((k * 7 + i) % 9) - 4 + (i === 3 && k > 20 && k < 24 ? 55 : 0)]);
      return { accountId: ps[i].accountId, name: ps[i].name, avg: base, median: base, min: base - 4, max: i === 3 ? base + 59 : base + 4, spikes: i === 3 ? ([[900, 1080, base + 59]] as Array<[number, number, number]>) : [], points };
    };
    const reflects = [
      { demoId: 1, atS: 312, jumpTick: 20400, by: pyro.accountId, what: "rocket", outcome: "hit" as const, victims: [enemy.accountId], damage: 84, killed: false, threat: true },
      { demoId: 1, atS: 655, jumpTick: 43100, by: pyro.accountId, what: "pipe", outcome: "miss" as const, victims: [], damage: 0, killed: false, threat: false },
      { demoId: 1, atS: 902, jumpTick: 59400, by: pyro.accountId, what: "rocket", outcome: "hit" as const, victims: [enemy.accountId], damage: 120, killed: true, threat: true },
      { demoId: 1, atS: 1210, jumpTick: 79700, by: pyro.accountId, what: "sticky", outcome: "unknown" as const, victims: [], damage: 0, killed: false, threat: null },
    ];
    return delay<MatchDemoStats>({
      demos: 1,
      stv: true,
      tooOld: 0,
      pings: ps.map((_, i) => line(i)).sort((a, b) => b.avg - a.avg),
      pyros: [{ accountId: pyro.accountId, name: pyro.name, reflects: 4, hits: 2, misses: 1, sentBack: 0, unknown: 1, kills: 1, damage: 204, threats: 2, judged: 3 }],
      reflects,
    });
  },
  getSpychecks: (logId: number) => {
    const m = FIXTURES.find((f) => f.logId === logId) ?? FIXTURES[0];
    const players = m.players as Array<{ accountId: number; name: string; team: string; mainClass: string | null }>;
    const spies = players.filter((p) => p.mainClass === "spy");
    if (spies.length === 0) return delay<SpyReport | null>(null);
    const r = rng(logId + 27);
    const checks: SpyReport["checks"] = [];
    for (let i = 0; i < 24; i++) {
      const spy = spies[Math.floor(r() * spies.length)];
      const foes = players.filter((p) => p.team !== spy.team && p.mainClass !== "spy");
      const by = foes[Math.floor(Math.pow(r(), 1.8) * foes.length)];
      const atS = 60 + i * 70 + r() * 50;
      checks.push({ demoId: 1, atS, jumpTick: Math.round((atS - 5) * 66.67), attacker: by.accountId, spy: spy.accountId, damage: Math.round(10 + r() * 80), killed: r() < 0.2 });
    }
    const tally = new Map<number, { accountId: number; name: string; checks: number; found: number }>();
    for (const c of checks) {
      for (const [id, made] of [[c.attacker, true], [c.spy, false]] as const) {
        const p = players.find((x) => x.accountId === id)!;
        const row = tally.get(id) ?? { accountId: id, name: p.name, checks: 0, found: 0 };
        if (made) row.checks++;
        else row.found++;
        tally.set(id, row);
      }
    }
    const rows = [...tally.values()].sort((a, b) => b.checks - a.checks || b.found - a.found);
    return delay<SpyReport | null>({ demos: 1, players: rows, checks, fading: 31, blinking: 22, marked: 6, cooldown: 14 });
  },

  // From `hl momentum 4109131 --json` on the pl_upward STV: the real view.
  getCart: (logId: number) => {
    const m = FIXTURES.find((f) => f.logId === logId) ?? FIXTURES[0];
    if (!/^pl_/.test(String(m.map ?? ""))) return delay<CartView | null>(null);
    return delay<CartView | null>(cart4109131 as CartView);
  },

  importDemo: (path: string) =>
    delay<DemoImported>(
      {
        logId: -781931655,
        partOf: null,
        title: `${path.split(/[\\/]/).pop()?.replace(/\.dem$/, "")} (from the demo)`,
        map: "koth_proot_b5b",
        playedAt: 1790375521,
        players: 18,
        yours: true,
        rounds: 3,
        kills: 262,
        path,
      },
      900,
    ),

  // From `hl leagues --json` and `hl team 37805 --json` on a real fetch.
  // 6v6's stored season, worked out from Season 53's real results the way
  // the backend works out a stored season's tables.
  getLeagues: (_season?: number, format?: StoredFormat) => delay(format === "sixes" ? sixesLeague() : (leagues as unknown as LeagueView)),
  // From a copy of the database, 3 October 2026: the tiles, S33's podiums
  // and SBQRRA's honours; the banners ETF2L's news had.
  getSeasonsOverview: () => delay(seasonsOverview as unknown as SeasonTile[]),
  getSeasonBanner: (season: number) =>
    delay<string | null>(
      ({
        36: "https://etf2l.org/wp-content/uploads/2026/07/ETF2L_HL_autumn_2026-1024x576.jpg",
        35: "https://etf2l.org/wp-content/uploads/2026/03/ETF2L_HL_SPRING_2026-1024x576.jpg",
        34: "https://etf2l.org/wp-content/uploads/2025/07/ETF2L_HL_SUMMER_2025-1024x576.png",
        33: "https://etf2l.org/wp-content/uploads/2025/03/etf2l_HL_SPRING_25-1024x576.png",
        32: "https://etf2l.org/wp-content/uploads/2024/06/hls32soda-1024x576.png",
        29: "https://etf2l.org/wp-content/uploads/2023/04/etf2l_hl_spring_23-1024x576.png",
        28: "https://etf2l.org/wp-content/uploads/2023/03/ETF2L_HL_winter23-banner.png",
      } as Record<number, string>)[season] ?? null,
    ),
  getSeasonPodiums: () => delay(seasonPodiums33 as unknown as Podium[]),
  getTeamHonours: () => delay(teamHonours35600 as unknown as TeamHonours),
  // The TWS official's sides, as `get_match_sides` gave them on a backup
  // (3 October 2026); every other match is a scrim of DD14's.
  getMatchSides: (logId: number) =>
    delay<MatchSides | null>(
      logId === 4109131
        ? {
            team: { id: 37805, name: "DD14", country: "France", avatar: "https://etf2l.org/wp-content/uploads/avatars/6a18b9b147176.png" },
            opp: { id: 37921, name: "ЭТО МОЁ БОЛОТО", country: "Russia", avatar: "https://etf2l.org/wp-content/uploads/avatars/6aa4884eab429.jpg" },
            season: 36,
            seasonName: "Autumn 2026",
            scheduled: 1_787_512_500,
          }
        : { team: { id: 37805, name: "DD14", country: "France", avatar: "https://etf2l.org/wp-content/uploads/avatars/6a18b9b147176.png" }, opp: null, season: null, seasonName: null, scheduled: null },
    ),
  // SBQRRA's transfers and a player's teams from ETF2L, 3 October 2026.
  getTeamTransfers: () => delay(teamTransfers35600 as unknown as TeamTransfers),
  getTeamInfo: () => delay(teamInfo35600 as unknown as TeamInfo),
  // ETF2L's scheduled matches, 3 October 2026; DD14 given the first one so
  // a team page shows its next match.
  getFixtures: () =>
    delay(
      (upcomingFixtures as unknown as Fixture[]).map((f, i) => {
        // Moved to the days ahead of now, so the countdowns have something to count.
        const time = Math.floor(Date.now() / 1000) + [-1800, 3 * 3600, 26 * 3600, 50 * 3600, 4 * 86400][i % 5] + Math.floor(i / 5) * 86400;
        return i === 0 ? { ...f, time, clan1: { id: 37805, name: "DD14", avatar: null } } : { ...f, time };
      }),
    ),
  // RGL's NA Highlander, as its API answered on 31 October 2026 (cut down).
  getRglSeasons: () => delay<RglSeasonItem[]>([{ id: 198, name: "HL Season 25" }, { id: 193, name: "HL Season 24" }, { id: 183, name: "HL Season 23" }]),
  getRglRanking: (read: number | null = null) => {
    const row = (rank: number, id: number, name: string, tag: string, division: string, tier: string, points: number, change: number | null, pointsChange: number, matches: number, players: string[]) => ({ rank, id, ids: [id], name, tag, division, tier, points, change, pointsChange, matches, players });
    return delay<RglRanking>({
      season: { id: 198, name: "HL Season 25" },
      used: read === 183 ? [{ id: 198, name: "HL Season 25" }, { id: 193, name: "HL Season 24" }, { id: 183, name: "HL Season 23" }] : [{ id: 198, name: "HL Season 25" }, { id: 193, name: "HL Season 24" }],
      offer: read === 183 ? null : { id: 183, name: "HL Season 23" },
      updated: Math.floor(Date.now() / 1000) - 26 * 3600,
      rows: [
        row(1, 14908, "The Amiable Duds", "AD.", "Invite", "Premiership", 1668, 0, 4, 22, ["tonic", "Dr. Phil", "ejs", "Hawk", "mango", "pazzo", "Kaidus", "Syc"]),
        row(2, 14954, "Witness Gaming", "wG", "Invite", "Premiership", 1641, 1, 11, 20, ["zeta", "Rylai", "Bunny", "ohmymaus", "Nort", "cyan"]),
        row(3, 14839, "The Family", "folk", "Invite", "Premiership", 1630, -1, -9, 20, []),
        row(4, 14820, "mandem", "mndm", "Invite", "Premiership", 1584, 2, 18, 18, ["lbz", "Kane", "wiz", "Ridge", "Fable"]),
        row(5, 15215, "BigBrainComp?", "BBC", "Invite", "Premiership", 1561, null, 0, 0, []),
        row(6, 14895, "Never Knows Best", "NKB", "Advanced", "High", 1527, -1, -6, 19, ["Orlo", "dane", "Mika", "nubs"]),
        row(7, 15102, "Cold Open", "CO", "Advanced", "High", 1506, 0, 2, 17, []),
        row(8, 15140, "Sunday Scaries", "SS", "Main", "Mid", 1433, 3, 24, 16, ["jules", "Hopper", "ash"]),
        row(9, 15163, "Late Night Medics", "LNM", "Intermediate", "Low", 1342, -2, -15, 15, []),
        row(10, 15188, "Fresh Spawn", "FS", "Newcomer", "Open", 1221, 1, 7, 12, []),
      ],
    });
  },
  getRglSeason: (id: number) =>
    delay<RglSeason>({
      id,
      name: id === 198 ? "HL Season 25" : "HL Season 24",
      maps: ["pl_vigil_rc10", "koth_product_final", "pl_upward_f12", "koth_lakeside_f5", "cp_steel_f12", "koth_ashville_final2"],
      divisions: id === 198 ? [{ name: "Invite", tier: "Premiership", teams: [{ id: 15215, name: "BigBrainComp?", tag: "BBC", finalRank: null, seeding: 8, teamStatus: "Ready" }] }] : [
        { name: "Invite", tier: "Premiership", teams: [
          { id: 14908, name: "The Amiable Duds", tag: "AD.", finalRank: 1, seeding: null, teamStatus: "Ready" },
          { id: 14954, name: "Witness Gaming", tag: "wG", finalRank: 2, seeding: null, teamStatus: "Ready" },
          { id: 14839, name: "The Family", tag: "folk", finalRank: 3, seeding: null, teamStatus: "Ready" },
          { id: 14820, name: "mandem", tag: "mndm", finalRank: 4, seeding: null, teamStatus: "Ready" },
        ] },
        { name: "Advanced", tier: "High", teams: [
          { id: 14895, name: "Never Knows Best", tag: "NKB", finalRank: 99, seeding: null, teamStatus: "Dead" },
        ] },
      ],
    }),
  getRglTeam: (id: number) =>
    delay<RglTeamPage | null>({
      id,
      name: "The Amiable Duds",
      tag: "AD.",
      seasonId: 193,
      seasonName: "HL Season 24",
      division: "Invite",
      tier: "Premiership",
      finalRank: 1,
      status: "Ready",
      players: [
        { name: "nyxi", steamId: "76561198072302537", isLeader: true, joinedAt: "2026-05-03T03:14:05.557Z", leftAt: null },
        { name: "Joey Lemons", steamId: "76561198068104187", isLeader: true, joinedAt: "2026-05-03T03:16:37.100Z", leftAt: null },
        { name: "civ.", steamId: "76561197981617925", isLeader: false, joinedAt: "2026-05-08T01:27:04.797Z", leftAt: "2026-06-17T20:00:33.587Z" },
      ],
      linked: [12734],
      matches: [
        {
          matchId: 34332,
          matchDate: "2026-06-02T01:30:00.000Z",
          matchName: "Week 1 - Vigil",
          isForfeit: false,
          winner: id,
          teams: [
            { teamId: 14956, teamName: "Run It Back", teamTag: "Rib.", isHome: false },
            { teamId: id, teamName: "The Amiable Duds", teamTag: "AD.", isHome: true },
          ],
          maps: [{ mapName: "pl_vigil_rc10", homeScore: 2, awayScore: 0 }],
        },
        {
          matchId: 34434,
          matchDate: "2026-06-09T01:30:00.000Z",
          matchName: "Week 2 - Product",
          isForfeit: false,
          winner: 14954,
          teams: [
            { teamId: id, teamName: "The Amiable Duds", teamTag: "AD.", isHome: true },
            { teamId: 14954, teamName: "Witness Gaming", teamTag: "wG", isHome: false },
          ],
          maps: [{ mapName: "koth_product_final", homeScore: 1, awayScore: 3 }],
        },
      ],
    }),
  // A round robin of an Invite, and some of the league's bans.
  getRglSeasonMatches: (id: number) => delay<RglMatch[]>(mockRglMatches(id)),
  getRglMatch: (id: number) => delay<RglMatch | null>([...mockRglMatches(198), ...mockRglMatches(193)].find((m) => m.matchId === id) ?? null),
  getSixesSeason: () => delay(sixesSeason53 as unknown as SixesSeason),
  // The mock plays both, so the tab menus can be seen without setup.
  getSixesMatches: () => delay(sixesMatches53 as unknown as SixesMatches),
  // Season 53 is still running: no medals yet; an MVP per division.
  getSixesDeep: (role: string, _account: number | null = null) =>
    delay({
      role,
      seasons: [
        { season: 53, seasonName: "Season 53", division: "Mid", games: 14, rating: 1.08, divisionRating: 1.0, divisionGames: 212, rank: 4, ranked: 22 },
        { season: 52, seasonName: "Season 52", division: "Low", games: 12, rating: 1.17, divisionRating: 0.99, divisionGames: 188, rank: 2, ranked: 19 },
        { season: 51, seasonName: "Season 51", division: "Low", games: 9, rating: 0.94, divisionRating: 1.01, divisionGames: 175, rank: null, ranked: 17 },
      ],
      maps: [
        { map: "process", games: 22, rating: 1.06, leagueRating: 1.0, leagueGames: 1_904 },
        { map: "gullywash", games: 18, rating: 1.12, leagueRating: 1.01, leagueGames: 1_655 },
        { map: "product", games: 15, rating: 0.97, leagueRating: 0.99, leagueGames: 1_420 },
        { map: "sunshine", games: 9, rating: 0.91, leagueRating: 1.0, leagueGames: 1_202 },
        { map: "metalworks", games: 6, rating: 1.21, leagueRating: 1.0, leagueGames: 988 },
      ],
    }),

  getSixesHonours: (_season: number) =>
    delay<SixesHonours[]>(
      sixesLeague().divisions.map((d, i) => ({
        division: d.division,
        medals: [],
        mvp: { accountId: 1000 + i, name: FIXTURES[0].players[i % FIXTURES[0].players.length].name, role: ["pocket", "medic", "demoman", "roamer"][i % 4], games: 4 + i, average: Math.round((1.48 - i * 0.03) * 100) / 100 },
      })),
    ),
  setOwnRole: (_logId: number, role: string | null) =>
    delay<StoredRole[]>(role ? [{ accountId: FIXTURES[0].players.find((p) => p.isMe)?.accountId ?? 0, role, method: "hand", confidence: null, seconds: null, byHand: true }] : []),
  // A 6v6 board from the mock 6v6 match's players, ratings spread around 1.00.
  getSixesBoard: (role: string) =>
    delay<SixesBoardRow[]>(
      FIXTURES[0].players
        .map((p, i) => ({ accountId: p.accountId, name: p.name, games: 3 + ((p.accountId + role.length) % 12), average: Math.round((1.35 - i * 0.04) * 100) / 100, best: Math.round((1.7 - i * 0.03) * 100) / 100 }))
        .slice(0, 12),
    ),
  // The 6v6 league sample, part way through, off until started.
  getSixesSample: () => delay<SixesSampleStatus>({ ...mockSixesSample }),
  setSixesSample: (on: boolean) => {
    mockSixesSample = { ...mockSixesSample, enabled: on };
    return delay<SixesSampleStatus>({ ...mockSixesSample });
  },
  // The owner's 6v6 profile: their best mock 6v6 games and a season line.
  getSixesProfile: () => {
    const sixes = FAKE_MATCHES.filter((m) => m.format === "sixes").slice(0, 5);
    return delay<SixesProfile>({
      best: sixes.map((m, i) => ({ logId: m.logId, role: i % 2 ? "roamer" : "pocket", rating: Math.round((1.42 - i * 0.07) * 100) / 100, map: m.map, playedAt: m.playedAt })),
      medals: [{ season: 52, seasonName: "Summer 2026", division: "Division 3", place: 2, teamId: 3, team: "DD14" }],
      seasons: [
        { season: 53, seasonName: "Autumn 2026", division: "Division 3", teamId: 3, team: "DD14", won: 3, drawn: 1, lost: 1 },
        { season: 52, seasonName: "Summer 2026", division: "Division 3", teamId: 3, team: "DD14", won: 4, drawn: 0, lost: 3 },
      ],
      officials: [
        { matchId: 140_201, time: 1_795_300_000, season: 53, competition: "Autumn 2026: Division 3", division: "Division 3", tier: 4, stage: "regular", round: "Week 5", team: mockTeam(3, "DD14"), opponent: mockTeam(41, "Skill Issue"), scoreFor: 4, scoreAgainst: 2, won: true },
        { matchId: 140_188, time: 1_794_700_000, season: 53, competition: "Autumn 2026: Division 3", division: "Division 3", tier: 4, stage: "regular", round: "Week 4", team: mockTeam(3, "DD14"), opponent: mockTeam(42, "Rollout Gaming"), scoreFor: 2, scoreAgainst: 2, won: null },
        { matchId: 140_170, time: 1_794_100_000, season: 53, competition: "Autumn 2026: Division 3", division: "Division 3", tier: 4, stage: "regular", round: "Week 3", team: mockTeam(3, "DD14"), opponent: mockTeam(43, "Pocket Rockets"), scoreFor: 1, scoreAgainst: 3, won: false },
        { matchId: 133_904, time: 1_786_000_000, season: 52, competition: "Summer 2026: Division 3", division: "Division 3", tier: 4, stage: "regular", round: "Week 7", team: mockTeam(3, "DD14"), opponent: mockTeam(44, "Mid Fight Club"), scoreFor: 4, scoreAgainst: 0, won: true },
      ],
    });
  },
  // Preview ratings: a spread around 1.00 for the mock 6v6 match, and the
  // owner's by role for the 6v6 profile.
  getSixesRatings: (q: { logId?: number; accountId?: number }) => {
    const roles = ["pocket", "roamer", "pocket_scout", "flank_scout", "demoman", "medic"];
    if (q.logId !== undefined) {
      const row = FAKE_MATCHES.find((m) => m.logId === q.logId);
      if (row?.format !== "sixes") return delay<SixesRatingRow[]>([]);
      return delay<SixesRatingRow[]>(
        FIXTURES[0].players.map((p, i) => ({
          logId: q.logId!,
          accountId: p.accountId,
          role: roles[i % 6],
          rating: Math.round((0.7 + ((p.accountId * 7) % 60) / 100) * 100) / 100,
          score: 50,
          minutes: p.timeS / 60,
          parts: JSON.stringify([["dpm", 62, 0.4], ["deaths", 48, 0.3], ["airshots", 71, 0.3]]),
        })),
      );
    }
    const sixes = FAKE_MATCHES.filter((m) => m.format === "sixes");
    return delay<SixesRatingRow[]>(
      sixes.map((m, i) => ({ logId: m.logId, accountId: q.accountId ?? 0, role: i % 3 === 0 ? "roamer" : "pocket", rating: Math.round((0.85 + (i % 7) * 0.06) * 100) / 100, score: 50, minutes: 25, parts: "[]" })),
    );
  },
  // The mock 6v6 match's numbers, from its players (see getMatch).
  getSixesMatchStats: (logId: number) => {
    const row = FAKE_MATCHES.find((m) => m.logId === logId);
    if (row?.format !== "sixes") return delay<SixesMatchStats | null>(null);
    const ps = FIXTURES[0].players;
    const medics = ps.filter((p) => p.mainClass === "medic");
    const deathsOf = (team: string) => medics.find((m) => m.team === team)?.deaths ?? null;
    return delay<SixesMatchStats>({
      players: ps.map((p) => ({
        accountId: p.accountId,
        team: p.team,
        mainClass: p.mainClass,
        minutes: p.timeS / 60,
        dpm: Math.round((p.dmg * 60) / p.timeS),
        dtm: Math.round((p.dmg * 0.9 * 60) / p.timeS),
        damageRatio: 1.11,
        airshots: p.mainClass === "soldier" || p.mainClass === "demoman" ? 3 : 0,
        deaths: p.deaths,
        medicDeaths: p.mainClass === "medic" ? null : deathsOf(p.team),
        stickyKills: p.mainClass === "demoman" ? 9 : 0,
        reflectKills: p.mainClass === "pyro" ? 2 : 0,
        sentryKills: p.mainClass === "engineer" ? 4 : 0,
        medicPicks: p.accountId % 3,
        picks: p.accountId % 5,
        saps: p.mainClass === "spy" ? 2 : 0,
        denies: p.mainClass === "heavy" ? 3 : 0,
        damageTakenShare: p.mainClass === "medic" ? null : Math.round((0.12 + (p.accountId % 9) / 60) * 1000) / 1000,
        firstIn: p.accountId % 7,
        fights: 24,
        forcesProposed: p.accountId % 4,
        backcapsProposed: p.mainClass === "scout" ? 1 : 0,
        sniperComboDamage: p.mainClass === "sniper" ? 1840 : null,
      })),
      medics: medics.slice(0, 2).map((m, i) => ({
        accountId: m.accountId,
        team: m.team,
        ubers: 9 - i,
        drops: i,
        deaths: m.deaths,
        healPerMin: 1180 + i * 40,
        // As the app measures it: the healing over 30 minutes less 14 s a death.
        healPerMinAlive: Math.round(((1180 + i * 40) * 30 * 10) / (30 - (m.deaths * 14) / 60)) / 10,
        aliveMeasured: true,
        advantagesLost: i,
        deathsAfterUber: 1 + i,
        avgBuildS: 66.4 + i * 3,
      })),
    });
  },
  // The mock 6v6 match's two off-classers (see getMatch): when, and beside whom.
  getMatchStints: (logId: number) => {
    const row = FAKE_MATCHES.find((m) => m.logId === logId);
    if (row?.format !== "sixes") return delay<Stint[]>([]);
    const ps = FIXTURES[0].players;
    return delay<Stint[]>([
      { accountId: ps[1].accountId, class: "engineer", startS: 512, endS: 652, round: 3, matesOff: 1, pointsHeld: 1 },
      { accountId: ps[1].accountId, class: "heavy", startS: 1180, endS: 1275, round: 5, matesOff: 0 },
      { accountId: ps[4].accountId, class: "sniper", startS: 530, endS: 605, round: 3, matesOff: 1 },
    ]);
  },
  // A 6v6 match's roles, in the shape the pass stores them: per team, the
  // first Soldier and Scout healed most.
  getMatchRoles: (logId: number) => {
    const row = FAKE_MATCHES.find((m) => m.logId === logId);
    if (row?.format !== "sixes") return delay<StoredRole[]>([]);
    const players = FIXTURES[0].players;
    const roles: StoredRole[] = [];
    for (const team of ["Red", "Blue"]) {
      const side = players.filter((p) => p.team === team);
      side.forEach((p, i) => {
        const role = ["pocket", "roamer", "pocket_scout", "flank_scout", "demoman", "medic"][i];
        if (role) roles.push({ accountId: p.accountId, role, method: i < 4 ? "healspread" : "class", confidence: i < 4 ? 0.31 : null, seconds: p.timeS, byHand: false });
      });
    }
    return delay(roles);
  },
  formatsPlayed: () => delay<FormatsPlayed>({ formats: [...mockFormats], sixesEnabled: true }),
  setFormatsPlayed: (formats: StoredFormat[]) => {
    const kept = (["highlander", "sixes"] as const).filter((f) => formats.includes(f));
    mockFormats = kept.length ? kept : ["highlander"];
    return delay<FormatsPlayed>({ formats: [...mockFormats], sixesEnabled: true });
  },
  getRglMatchMore: (id: number) => {
    const all = [...mockRglMatches(198), ...mockRglMatches(193)];
    const m = all.find((x) => x.matchId === id);
    if (!m) return delay<RglMatchMore | null>(null);
    const roster = (teamId: number) =>
      ["nyxi", "Joey Lemons", "civ.", "b4nny", "Ash", "corsa", "kaidus", "yomps", "habib"].map((name, i) => ({
        name: i === 0 ? name : `${name}${teamId % 7 === 0 ? "" : ` ${teamId % 100}`}`,
        steamId: `7656119800${teamId}${i}`,
        isLeader: i === 0,
        joinedAt: "2026-05-03T03:14:05.557Z",
        leftAt: null,
      }));
    const ids = new Set(m.teams.map((x) => x.teamId));
    const meetings = all
      .filter((x) => x.matchId !== id && x.teams.every((t) => ids.has(t.teamId)))
      .sort((a, b) => (b.matchDate ?? "").localeCompare(a.matchDate ?? ""));
    const played = m.winner !== null && !m.isForfeit;
    const at = m.matchDate ? Date.parse(m.matchDate) / 1000 : 0;
    return delay<RglMatchMore | null>({
      lineups: m.teams.map((x) => ({ teamId: x.teamId, ids: [x.teamId], players: roster(x.teamId) })),
      meetings,
      logs: played
        ? m.maps.flatMap((x, i) => [
            { logId: 4_100_000 + id * 2, title: "serveme.tf #1 - RED vs BLU", map: x.mapName, playedAt: at + 1800 + i * 3600, stored: id % 2 === 0 },
            ...(x.mapName.startsWith("koth_") ? [] : [{ logId: 4_100_001 + id * 2, title: "serveme.tf #1 - BLU vs RED", map: x.mapName, playedAt: at + 3600 + i * 3600, stored: false }]),
          ])
        : [],
      logsWhy: m.isForfeit ? "forfeit" : m.winner === null ? "notPlayed" : null,
    });
  },
  saveCalendar: async (text: string, suggested: string) => {
    console.info("would save the calendar", suggested, `(${text.length} characters)`);
    return delay(`C:\\Users\\you\\Downloads\\${suggested}`);
  },
  getRglMatchStats: (id: number) => {
    const all = [...mockRglMatches(198), ...mockRglMatches(193)];
    const m = all.find((x) => x.matchId === id);
    if (!m) return delay<RglMatchStats | null>(null);
    if (m.winner === null || m.isForfeit) return delay<RglMatchStats | null>({ maps: [], unread: [] });
    const classes = ["scout", "soldier", "pyro", "demoman", "heavy", "engineer", "medic", "sniper", "spy"];
    const names = ["nyxi", "Joey Lemons", "civ.", "b4nny", "Ash", "corsa", "kaidus", "yomps", "habib"];
    const typical: Record<string, number> = { scout: 230, soldier: 290, pyro: 170, demoman: 350, heavy: 420, engineer: 150, medic: 40, sniper: 240, spy: 150 };
    // The same few numbers every time for a match: a hash of its id, the player and the map.
    const roll = (a: number, b: number, c: number) => ((Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453) % 1 + 1) % 1;
    const logIds = m.maps.flatMap((x, i) => [{ logId: 4_100_000 + id * 2, map: x.mapName, i }, ...(x.mapName.startsWith("koth_") ? [] : [{ logId: 4_100_001 + id * 2, map: x.mapName, i }])]);
    const maps = logIds.map(({ logId, map, i }) => {
      const minutes = 22 + Math.round(roll(logId, 1, i) * 8);
      const players = m.teams.flatMap((team, ti) =>
        classes.map((cls, ci) => {
          const r = roll(logId, ti * 9 + ci, 2);
          const dpm = typical[cls] * (0.75 + r * 0.55);
          const damage = Math.round(dpm * minutes);
          const medic = cls === "medic";
          const kills = medic ? Math.round(r * 3) : Math.round((dpm / 11) * (0.8 + r * 0.5));
          const deaths = Math.round(8 + roll(logId, ti * 9 + ci, 3) * 12);
          return {
            steamId: `7656119800${team.teamId}${ci}`,
            name: ci === 0 ? names[ci] : `${names[ci]}${team.teamId % 7 === 0 ? "" : ` ${team.teamId % 100}`}`,
            side: (ti === 0 ? "Red" : "Blue") as "Red" | "Blue",
            teamId: team.teamId,
            class: cls,
            minutes,
            kills,
            assists: Math.round(kills * (medic ? 6 : 0.5)),
            deaths,
            damage,
            dpm,
            dtpm: (damage * (0.9 + roll(logId, ci, 4) * 0.3)) / minutes,
            dpmVs: dpm - typical[cls],
            dpmVsBasis: "archive" as const,
            headshots: cls === "sniper" || cls === "spy" ? Math.round(r * 6) : 0,
            heals: medic ? Math.round(minutes * (380 + r * 140)) : 0,
            ubers: medic ? 3 + Math.round(r * 5) : 0,
            drops: medic ? Math.round(r * 2) : 0,
            rating: Math.round((0.7 + roll(logId, ti * 9 + ci, 5) * 0.75) * 100) / 100,
          };
        }),
      );
      const sum = (side: "Red" | "Blue", f: (p: (typeof players)[number]) => number) => players.filter((p) => p.side === side).reduce((n, p) => n + f(p), 0);
      const total = (side: "Red" | "Blue", teamId: number, score: number) => ({
        side,
        teamId,
        score,
        kills: sum(side, (p) => p.kills),
        deaths: sum(side, (p) => p.deaths),
        damage: sum(side, (p) => p.damage),
        heals: sum(side, (p) => p.heals),
        ubers: sum(side, (p) => p.ubers),
        drops: sum(side, (p) => p.drops),
      });
      const best = (list: typeof players, f: (p: (typeof players)[number]) => number) => list.reduce((a, b) => (f(b) > f(a) ? b : a));
      const award = (p: (typeof players)[number], value: number, basis: RglAward["basis"], extra: number | null): RglAward => ({ steamId: p.steamId, name: p.name, side: p.side, class: p.class, value, basis, extra });
      const mvp = best(players, (p) => p.rating ?? 0);
      const medic = best(players.filter((p) => p.class === "medic"), (p) => p.heals + 500 * p.ubers);
      const frag = best(players, (p) => p.kills);
      const hs = best(players, (p) => p.headshots);
      const home = m.maps[i]?.homeScore ?? 0;
      const away = m.maps[i]?.awayScore ?? 0;
      return {
        logId,
        map,
        minutes,
        sides: [total("Red", m.teams[0].teamId, home), total("Blue", m.teams[1].teamId, away)] as [RglSideTotals, RglSideTotals],
        players,
        awards: { mvp: award(mvp, mvp.rating ?? 0, "rating", null), medicMvp: award(medic, medic.heals, "heals", medic.ubers), topFragger: award(frag, frag.kills, "kills", frag.deaths), mostHeadshots: hs.headshots > 0 ? award(hs, hs.headshots, "headshots", null) : null },
        rated: true,
      };
    });
    return delay<RglMatchStats | null>({ maps, unread: [] });
  },
  getRglBans: (skip: number) =>
    delay<RglBan[]>(
      skip > 0
        ? []
        : [
            { steamId: "76561199122247797", alias: "Goose", createdAt: "2026-10-30T08:22:16.103Z", expiresAt: "2026-11-06T08:22:00.000Z", reason: "Failure to Submit Demos: 1st Offense" },
            { steamId: "76561199884326268", alias: "freak", createdAt: "2026-10-30T00:21:22.293Z", expiresAt: "3026-03-01T00:00:00.000Z", reason: "Permanently banned due to a VAC ban." },
            { steamId: "76561198000000001", alias: "oldtimer", createdAt: "2026-03-01T00:00:00.000Z", expiresAt: "2026-04-01T00:00:00.000Z", reason: "Toxicity" },
          ],
    ),
  getRglSeasonCard: (id: number, _full = false) =>
    delay<RglSeasonCard>({
      id,
      maps: 6,
      teams: id === 198 ? 8 : 10,
      totalTeams: id === 198 ? 42 : 58,
      divisions: id === 198 ? 5 : 6,
      division: "Invite",
      over: id !== 198,
      matches: id === 198 ? 12 : 90,
      // Season 198 is running (week 2); the others ended: spaced by season.
      firstMatch: id === 198 ? Math.floor(Date.now() / 1000) - 9 * 86400 : 1_780_000_000 - (198 - id) * 70 * 86400,
      lastMatch: id === 198 ? Math.floor(Date.now() / 1000) + 60 * 86400 : 1_780_000_000 - (198 - id) * 70 * 86400 + 63 * 86400,
      mapsPerMatch: 2,
      podium: id === 198 ? [] : [
        { id: 14908 + id, name: id === 193 ? "The Amiable Duds" : "Witness Gaming", tag: id === 193 ? "AD." : "wG", finalRank: 1, seeding: null, teamStatus: "Ready" },
        { id: 14954 + id, name: id === 193 ? "Witness Gaming" : "The Family", tag: id === 193 ? "wG" : "folk", finalRank: 2, seeding: null, teamStatus: "Ready" },
        { id: 14839 + id, name: id === 193 ? "The Family" : "mandem", tag: id === 193 ? "folk" : "mndm", finalRank: 3, seeding: null, teamStatus: "Ready" },
      ],
    }),
  searchRglPlayers: (q: string) =>
    delay<RglPlayerHit[]>(
      [
        { steamId: "76561198072302537", name: "nyxi", avatar: null },
        { steamId: "76561197970669109", name: "b4nny", avatar: null },
      ].filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())),
    ),
  searchRglTeams: (q: string) =>
    delay<RglTeamHit[]>(
      [
        { id: 14908, name: "The Amiable Duds", tag: "AD.", seasonId: 193, seasonName: "HL Season 24", division: "Invite", finalRank: 1 },
        { id: 12734, name: "The Amiable Duds", tag: "AD.", seasonId: 183, seasonName: "HL Season 23", division: "Advanced", finalRank: 2 },
      ].filter((x) => x.name.toLowerCase().includes(q.trim().toLowerCase()) || x.tag.toLowerCase().includes(q.trim().toLowerCase())),
    ),
  getRglTeamSeasons: () => delay<RglTeamSeason[]>([{ id: 12734, name: "The Amiable Duds", tag: "AD.", seasonId: 183, seasonName: "HL Season 23", division: "Advanced", finalRank: 2 }]),
  getRglTeamHistory: (id: number, all = false) =>
    delay<RglTeamHistory | null>({
      teamIds: [id, 12734, 11102],
      seasons: [
        { teamId: id, name: "The Amiable Duds", tag: "AD.", seasonId: 193, seasonName: "HL Season 24", division: "Invite", tier: "Premiership", finalRank: 1, record: { won: 8, lost: 1, forfeitsWon: 1, forfeitsLost: 0 } },
        { teamId: 12734, name: "The Amiable Duds", tag: "AD.", seasonId: 183, seasonName: "HL Season 23", division: "Advanced", tier: "High", finalRank: 2, record: { won: 6, lost: 3, forfeitsWon: 0, forfeitsLost: 1 } },
        { teamId: 11102, name: "Duds Inc", tag: "DI", seasonId: 173, seasonName: "HL Season 22", division: "Advanced", tier: "High", finalRank: 3, record: { won: 5, lost: 4, forfeitsWon: 0, forfeitsLost: 0 } },
      ],
      total: { won: 19, lost: 8, forfeitsWon: 1, forfeitsLost: 1 },
      formerNames: ["Duds Inc"],
      firstSeason: "HL Season 22",
      seasonsLinked: all ? 3 : 5,
      capped: false,
      opponents: [
        { name: "Run It Back", tag: "Rib.", won: 4, lost: 1, teamId: 14956, last: "2026-06-02T01:30:00.000Z" },
        { name: "Cat Herders", tag: "CH", won: 2, lost: 3, teamId: 14950, last: "2026-05-12T01:30:00.000Z" },
        { name: "Pocket Aces", tag: null, won: 2, lost: 1, teamId: 14951, last: "2026-04-21T01:30:00.000Z" },
      ],
      maps: [
        { map: "pl_vigil_rc10", won: 9, lost: 2, roundsFor: 22, roundsAgainst: 9 },
        { map: "cp_gullywash_f9", won: 4, lost: 4, roundsFor: 14, roundsAgainst: 15 },
        { map: "koth_product_final", won: 3, lost: 5, roundsFor: 11, roundsAgainst: 16 },
      ],
      matches: [
        {
          matchId: 34332,
          matchDate: "2026-06-02T01:30:00.000Z",
          matchName: "Week 1 - Vigil",
          isForfeit: false,
          winner: id,
          teams: [
            { teamId: 14956, teamName: "Run It Back", teamTag: "Rib.", isHome: false },
            { teamId: id, teamName: "The Amiable Duds", teamTag: "AD.", isHome: true },
          ],
          maps: [{ mapName: "pl_vigil_rc10", homeScore: 2, awayScore: 0 }],
        },
        {
          matchId: 30011,
          matchDate: "2026-02-10T01:30:00.000Z",
          matchName: "Week 4 - Product",
          isForfeit: false,
          winner: 14000,
          teams: [
            { teamId: 14000, teamName: "Run It Back", teamTag: "Rib.", isHome: true },
            { teamId: 12734, teamName: "The Amiable Duds", teamTag: "AD.", isHome: false },
          ],
          maps: [{ mapName: "koth_product_final", homeScore: 3, awayScore: 1 }],
        },
      ],
    }),
  getRglPlayer: (input: string) =>
    delay<RglPlayer | null>(
      input.includes("7656119") || /^\d+$/.test(input.trim())
        ? {
            steamId: "76561198072302537",
            name: "nyxi",
            avatar: null,
            banned: false,
            probation: false,
            seasons: [
              { seasonId: 193, seasonName: "HL Season 24", division: "Invite", tier: "Premiership", teamId: 14908, teamName: "The Amiable Duds", teamTag: "AD.", startedAt: "2026-05-03T03:14:05.557Z", leftAt: null, wins: 9, losses: 1 },
              { seasonId: 183, seasonName: "HL Season 23", division: "Advanced", tier: "High", teamId: 12734, teamName: "The Amiable Duds", teamTag: "AD.", startedAt: "2025-10-03T03:14:05.557Z", leftAt: "2026-01-20T03:14:05.557Z", wins: 7, losses: 4 },
            ],
          }
        : null,
    ),
  getRglPlayerMore: () => {
    const side = (id: number, name: string, home: boolean) => ({ teamId: id, teamName: name, teamTag: null, isHome: home });
    const game = (matchId: number, date: string, week: string, mine: boolean, won: boolean, scores: [number, number], other: [number, string]) => ({
      teamId: 14908,
      match: {
        matchId,
        matchDate: date,
        matchName: week,
        divisionName: "Invite",
        seasonId: 193,
        seasonName: "HL Season 24",
        isForfeit: false,
        winner: won ? 14908 : other[0],
        teams: mine ? [side(14908, "The Amiable Duds", true), side(other[0], other[1], false)] : [side(other[0], other[1], true), side(14908, "The Amiable Duds", false)],
        maps: [{ mapName: "pl_vigil_rc10", homeScore: scores[0], awayScore: scores[1] }],
      },
    });
    return delay<RglPlayerMore>({
      medals: [{ seasonId: 193, seasonName: "HL Season 24", teamId: 14908, teamName: "The Amiable Duds", division: "Invite", place: 1 }],
      form: [
        game(9005, "2026-08-02T02:00:00Z", "Week 8 - Process", true, true, [3, 1], [15001, "Sunday Drivers"]),
        game(9004, "2026-07-26T02:00:00Z", "Week 7 - Gullywash", false, false, [3, 2], [15002, "Hit the Griddy"]),
        game(9003, "2026-07-19T02:00:00Z", "Week 6 - Product", true, true, [2, 0], [15003, "Tea Time"]),
        game(9002, "2026-07-12T02:00:00Z", "Week 5 - Metalworks", true, true, [3, 0], [15004, "Spawn Campers"]),
        game(9001, "2026-07-05T02:00:00Z", "Week 4 - Vigil", false, true, [0, 2], [15005, "Late Night Pugs"]),
      ],
    });
  },
  // ETF2L's Highlander posts, 16 October 2026.
  getNews: () => delay(newsPosts as unknown as NewsItem[]),
  getNewsPost: (id: number) => {
    const item = (newsPosts as unknown as NewsItem[]).find((n) => n.id === id);
    const html = (newsHtml as Record<string, string>)[String(id)];
    return delay<NewsPost | null>(item && html ? { ...item, html } : null);
  },
  // A season's own posts, oldest first: the held posts naming it.
  getSeasonNews: (season: number) =>
    delay(
      (newsPosts as unknown as NewsItem[])
        .filter((n) => new RegExp(`season ${season}(?!\\d)`, "i").test(n.title))
        .sort((a, b) => a.time - b.time),
    ),
  getTournaments: () => delay<LeagueCup[]>(MOCK_CUPS.map(({ results: _r, ...x }) => x)),
  getTournament: (name: string) => delay<LeagueCupPage | null>(MOCK_CUPS.find((x) => x.name === name) ?? null),
  // DD14's season so far, read as everyone's results.
  getRecentResults: (limit = 10) =>
    delay<ResultRow[]>([
      // A one-night fun cup's brackets, as ETF2L's Halloween cup had them.
      ...(["Werewolves", "Zombies", "Vampires"] as const).map((division, i) => ({
        matchId: 99000 + i,
        time: 1_793_480_000 - i * 3600,
        season: 36,
        division,
        tier: i,
        round: "Round 1",
        week: null,
        stage: "Cup",
        competition: "Crit or Treat! Highlander One-Night-Cup",
        clan1: { id: 37805, name: "DD14", avatar: null },
        clan2: { id: 1, name: "TWS", avatar: null },
        r1: 2,
        r2: 1,
        defaultWin: false,
      })),
      ...(team37805 as unknown as TeamView).results.slice(0, limit).map((r) => ({
        matchId: r.matchId,
        time: r.time ?? 0,
        season: r.season,
        division: r.division,
        tier: 2,
        round: r.round,
        week: null,
        stage: r.stage,
        competition: `Highlander Season ${r.season}`,
        clan1: { id: 37805, name: "DD14", avatar: "https://etf2l.org/wp-content/uploads/avatars/6a18b9b147176.png" },
        clan2: { id: r.opponentId, name: r.opponent, avatar: null },
        r1: r.scoreFor,
        r2: r.scoreAgainst,
        defaultWin: r.defaultWin,
      })),
    ]),
  // One of DD14's officials, with DD14's roster as its lineup; a fixture's
  // id is not in the database, so the page reads it from the fixtures.
  // DD14's grand final as etf2l.org showed it on 17 October 2026.
  getMatchPage: (matchId: number) =>
    delay<Etf2lMatchPage | null>({
      link: `https://etf2l.org/matches/${matchId}/`,
      roundFrom: 1792015200,
      roundTo: 1792619940,
      scheduleDeadline: 1792101540,
      resultDeadline: 1792619940,
      scheduled: 1792348500,
      submitted: null,
      submittedBy: null,
      maps: [
        { map: "pl_vigil_rc10", image: "https://etf2l.org/images/maps/pl_vigil_rc10.jpg", score: [1, 0], logs: [4109131] },
        { map: null, image: null, score: null, logs: [] },
        { map: null, image: null, score: null, logs: [] },
      ],
      demos: [{ label: "Map 1 (pl_vigil_rc10): First Person by piro (54 Downloads)", link: "https://etf2l.org/wp-content/uploads/demos/17782" }],
      competition: "Highlander Season 36 (Autumn 2026): High",
      round: "Grand Final",
      teams: [
        { id: 37805, name: "DD14" },
        { id: 37863, name: ":pregnant_man:" },
      ],
      score: null,
      storedLogs: [4109131],
      comments: [
        { author: "ETF2L Staff", teams: "", time: 1792090437, staff: true, html: "<p>Welcome to the Highlander Season 36: High Grand Final!</p><p>This match will be played as a best-of-three.</p><p>DD14 having won the Upper Bracket Final is the higher seed and is Team A.</p><p>Team A bans a map<br />Team B bans a map<br />Team B picks a map<br />Team A picks a map<br />Team A bans a map<br />The remaining map is the decider</p>" },
        { author: "Heed", teams: "MPREG", time: 1792169438, html: "<p>we can play sunday 20 or next week tuesday 20</p>" },
        { author: "Default Date", teams: "", time: 1792170345, staff: true, html: "<p>A default date has been set for this match by ETF2L.<br />The default date is: Sunday, 18 October 2026, 20:35</p>" },
      ],
    }),
  getLeagueMatch: (matchId: number) => {
    const base = team37805 as unknown as TeamView;
    const r = base.results.find((x) => x.matchId === matchId);
    if (!r) return delay<LeagueMatch | null>(null);
    const half = (n: number | null) => (n === null ? 0 : Math.round(n / 2));
    return delay<LeagueMatch | null>({
      matchId: r.matchId,
      competition: `Highlander Season ${r.season}`,
      time: r.time ?? 0,
      season: r.season,
      division: r.division,
      tier: 1,
      round: r.round,
      week: null,
      stage: r.stage,
      clan1: { id: 37805, name: "DD14", avatar: base.avatar },
      clan2: { id: r.opponentId, name: r.opponent, avatar: null },
      r1: r.scoreFor,
      r2: r.scoreAgainst,
      defaultWin: r.defaultWin,
      maps: r.defaultWin ? [] : r.maps.map((map) => ({ map, clan1: half(r.scoreFor), clan2: half(r.scoreAgainst), goldenCap: false })),
      players: [
        ...base.roster.slice(0, 8).map((p) => ({ accountId: p.accountId, name: p.name, teamId: 37805, class: p.class, rating: p.rating })),
        // Two mercs: one the logs put on DD14, who joined it later; one no log places.
        { accountId: 900001, name: "Flashy", teamId: 37805, class: "sniper", rating: 1.12, merc: true, joined: { teamId: 37805, name: "DD14", matchId: 140001, time: 1_789_000_000, season: 37 } },
        { accountId: 900002, name: "Nick", teamId: null, class: null, rating: null, merc: true, joined: { teamId: 31000, name: "TWICE", matchId: 140002, time: 1_789_500_000, season: 37 } },
      ],
      meetings: [{ matchId: 1, time: 1_780_000_000, season: 35, division: "Mid", round: "Week 4", scoreA: 4, scoreB: 2, defaultWin: false }],
      logs: [
        { logId: 4109131, map: r.maps[0] ?? null, stored: true },
        { logId: 4109132, map: r.maps[1] ?? null, stored: false },
      ],
      url: `https://etf2l.org/matches/${r.matchId}/`,
    });
  },
  // ETF2L's Highlander recruitment, 17 October 2026.
  getRecruitment: () => delay(recruitment as unknown as Recruitment),
  // Two posts as etf2l.org drew them on 17 October 2026.
  getRecruitPost: (id: number) =>
    delay<RecruitDetail | null>({
      link: `https://etf2l.org/recruitment/${id}/`,
      posted: Math.floor(Date.now() / 1000) - 26 * 3600,
      postedBy: id % 2 === 0 ? "wavy" : null,
      lastOnline: Math.floor(Date.now() / 1000) - 3 * 3600,
      html: "<p>looking for a MAIN spot in a GOATED team with high ambitions</p><p>hmu on discord: 420slammer</p>",
      history: [
        { action: "Joined", team: "ЭТО МОЁ БОЛОТО [Highlander]", teamId: 37921, time: 1785362973 },
        { action: "Left", team: "strawberry frosted donut [Highlander]", teamId: 37657, time: 1781608150 },
      ],
      comments: [
        { author: "MEGA BABOON", teams: "MNHT", time: Math.floor(Date.now() / 1000) - 20 * 3600, html: "<p>beast</p>" },
        { author: "bluR-", teams: "JOLLY - MPREG", time: Math.floor(Date.now() / 1000) - 16 * 3600, html: "<p>great guy deserves a goat team</p>" },
      ],
    }),
  // A season from the tables' teams: five weeks of groups, then playoffs as
  // ETF2L runs them -- the top three divisions a four-team double
  // elimination, Low and Open an eight-team single elimination and a 3rd
  // place match. The higher seed wins, except where a score says otherwise;
  // the last round is still to come.
  getSeasonResults: (season: number, format?: StoredFormat) => {
    // The stored 6v6 season has no playoffs yet in the browser build.
    if (format === "sixes") return delay<ResultRow[]>([]);
    const v = leagues as unknown as LeagueView;
    const now = Math.floor(Date.now() / 1000);
    const rows: ResultRow[] = [];
    let id = 900000;
    type T = LeagueView["divisions"][number]["teams"][number];
    const team = (x: T) => ({ id: x.teamId, name: x.name, avatar: x.avatar });
    const add = (division: string, tier: number, stage: string, round: string, week: number | null, at: number, a: T, b: T, aWins: boolean | null) => {
      rows.push({
        matchId: id++,
        competition: `Highlander Season ${season}`,
        time: at,
        season,
        division,
        tier: stage === "regular" ? tier : null,
        round,
        week,
        stage,
        clan1: team(a),
        clan2: team(b),
        r1: aWins === null ? null : aWins ? 6 : 2,
        r2: aWins === null ? null : aWins ? 2 : 6,
        defaultWin: false,
      });
      return aWins === null ? null : aWins ? [a, b] : [b, a];
    };
    v.divisions.forEach((d, di) => {
      const ts = d.teams;
      const t0 = now - 8 * 7 * 86400 + di * 3600;
      for (let week = 1; week <= 5; week++) {
        for (let i = 0; i + 1 < ts.length; i += 2) {
          const a = ts[(i + week) % ts.length];
          const b = ts[(i + week + 1) % ts.length];
          if (a.teamId !== b.teamId) add(d.division, di, "regular", `Week ${week}`, week, t0 + (week - 1) * 7 * 86400, a, b, ts.indexOf(a) < ts.indexOf(b));
        }
      }
      const at = (k: number) => t0 + (5 + k) * 7 * 86400;
      if (di < 3 && ts.length >= 4) {
        // Upper Bracket Final (1 v 2), Lower Bracket Semi (3 v 4), then the
        // loser of the first against the winner of the second, then the final.
        const [ubW, ubL] = add(d.division, di, "regular", "Upper Bracket Final", 6, at(0), ts[0], ts[1], false)!;
        const [lsW] = add(d.division, di, "regular", "Lower Bracket Semi Final", 7, at(1), ts[2], ts[3], true)!;
        const lf = add(d.division, di, "regular", "Lower Bracket Final", 8, at(2), ubL, lsW, true)!;
        add(d.division, di, "regular", "Grand Final", 9, di === 0 ? now + 3 * 86400 : at(3), ubW, lf[0], di === 0 ? null : true);
      } else if (ts.length >= 8) {
        const qf = [0, 3, 2, 1].map((k) => add(d.division, di, "Playoffs", "Quarter Final", 1, at(0), ts[k], ts[7 - k], k !== 3)!);
        const sf1 = add(d.division, di, "Playoffs", "Semi-Finals", 2, at(1), qf[0][0], qf[1][0], true)!;
        const sf2 = add(d.division, di, "Playoffs", "Semi-Finals", 2, at(1), qf[2][0], qf[3][0], false)!;
        add(d.division, di, "3rd Place", "3rd Place", 1, at(2), sf1[1], sf2[1], true);
        add(d.division, di, "Playoffs", "Grand Final", 3, now + 2 * 86400, sf1[0], sf2[0], null);
      }
    });
    return delay(rows.sort((x, y) => x.time - y.time));
  },
  searchTeams: (query: string) => {
    const q = query.trim().toLowerCase();
    const all = (leagues as unknown as LeagueView).divisions.flatMap((d) => d.teams);
    return delay<TeamHit[]>(
      q.length < 2
        ? []
        : all
            .filter((x) => x.name.toLowerCase().includes(q))
            .map((x) => ({ teamId: x.teamId, name: x.name, country: null, avatar: x.avatar, officials: x.record.played, lastSeason: 36, lastPlayed: null })),
    );
  },
  checkNewLogs: () => delay<NewLogs | null>({ count: 2, source: "logs.tf", since: Math.floor(Date.now() / 1000) - 2 * 86400 }),
  getPlayerTeams: () => delay(playerTeams139131191 as unknown as Stay[]),
  // SBQRRA's ETF2L page, 3 October 2026.
  getTeamEtf2l: () =>
    delay<TeamEtf2l>({
      description: "\u201cSe ni\u2019 mondo esistesse un po\u2019 di bene\ne ognun si honsiderasse suo fratello\nci sarebbe meno pensieri e meno pene\ne il mondo ne sarebbe assai pi\u00f9 bello\u201d\nP.P.\n\n\u2013 1st Place S30: tiad \u2013 bad \u2013 mob \u2013 steko \u2013 bull \u2013 tonno \u2013 zero \u2013 flashy \u2013 mata\n\u2013 3rd Place S34: Kosta \u2013 scrly \u2013 mob \u2013 bad \u2013 Mathis \u2013 tonno \u2013 eron \u2013 flashy \u2013 belfast\n\nSBQRRA Invicta!",
      awards: [
        { place: "1st", competition: "Highlander Autumn 2023 (Open B)" },
        { place: "1st", competition: "Highlander Winter 2024: Low (Low)" },
        { place: "1st", competition: "Highlander Winter 2024 Preseason Cup (Low A)" },
        { place: "1st", competition: "Highlander Season 33 (Spring 2025): Low Playoffs" },
        { place: "3rd", competition: "Highlander Season 34 (Summer 2025) (Mid)" },
      ],
      url: "https://etf2l.org/teams/35600/",
      fetchedAt: Math.floor(Date.now() / 1000),
    }),
  getTeam: (teamId: number) => {
    const row = (leagues as unknown as LeagueView).divisions.flatMap((d) => d.teams).find((x) => x.teamId === teamId);
    const base = team37805 as unknown as TeamView;
    return delay<TeamView | null>(teamId === base.teamId ? base : row ? { ...base, teamId, name: row.name, avatar: row.avatar, record: row.record } : null);
  },

  getCallouts: (map: string) => delay(mockCallouts(map)),
  saveCallouts: (map: string, file: CalloutFile) => {
    try {
      localStorage.setItem(`hl.mock.callouts.${mapBase(map)}`, JSON.stringify(file));
    } catch {
      // Storage can be blocked; the save only lasts the page then.
    }
    return delay(mockCallouts(map, file));
  },
  knownMaps: () => delay(["koth_ashville_final1", "koth_product_final", "koth_proot_b5b", "cp_steel_f12", "pl_swiftwater_final1", "pl_upward_f12", "pl_vigil_rc10"]),
  setRoundMap: (logId: number, rounds: number[], map: string | null) => {
    console.info("would set", logId, rounds, map);
    return delay(undefined);
  },
  resetCallouts: (map: string) => {
    try {
      localStorage.removeItem(`hl.mock.callouts.${mapBase(map)}`);
    } catch {
      // As above.
    }
    return delay(mockCallouts(map));
  },
  // The owner's Sniper on a copy of the database, 1 October 2026.
  getTendencies: () =>
    delay([
      {
        map: "product", draft: true, matches: 133, unzoned: 900, stvs: 1, aliveS: 900,
        fights: [
          { zone: "Own Left", kills: 734, deaths: 406 }, { zone: "Own China", kills: 375, deaths: 232 }, { zone: "Own Rock", kills: 394, deaths: 204 },
          { zone: "Own Hill", kills: 310, deaths: 111 }, { zone: "Own Valley", kills: 209, deaths: 205 }, { zone: "Own Grass", kills: 153, deaths: 77 },
        ],
        time: [{ zone: "Own Left", share: 0.15 }, { zone: "Point", share: 0.1 }, { zone: "Own Valley", share: 0.09 }, { zone: "Own Concrete", share: 0.09 }, { zone: "Own Rock", share: 0.06 }],
        paths: [{ from: "Own Valley", to: "Own Left", times: 11 }, { from: "Own Valley", to: "Point", times: 7 }, { from: "Own Rock", to: "Own Valley", times: 7 }],
      },
      {
        map: "ashville", draft: true, matches: 70, unzoned: 300, stvs: 0, aliveS: 0,
        fights: [{ zone: "Mid", kills: 268, deaths: 214 }, { zone: "Own Toxic", kills: 203, deaths: 127 }, { zone: "Own Battlements", kills: 163, deaths: 111 }],
        time: [], paths: [],
      },
    ] as MapTendencies[]),
  getPositions: (logId: number, map: string) => {
    const f = mockCallouts(map);
    if (f.zones.length === 0) return delay<PositionsView | null>(null);
    const m = FIXTURES.find((x) => x.logId === logId) ?? FIXTURES[0];
    const r = rng(logId + 28);
    const classes: Record<string, number> = { scout: 1, sniper: 2, soldier: 3, demoman: 4, medic: 5, heavyweapons: 6, pyro: 7, spy: 8, engineer: 9 };
    const players = (m.players as Array<{ accountId: number; name: string; team: string; mainClass: string | null }>).map((p) => {
      const aliveS = 900 + Math.round(r() * 300);
      const picks = [...f.zones].sort(() => r() - 0.5).slice(0, 5);
      let left = aliveS * 0.7;
      const zones = picks.map((z) => {
        const s = Math.round(left * (0.25 + r() * 0.35));
        left -= s;
        return { zone: z.name, seconds: s };
      });
      return { accountId: p.accountId, name: p.name, class: classes[p.mainClass ?? ""] ?? 0, team: p.team === "Red" ? 2 : 3, aliveS, zones };
    });
    return delay<PositionsView | null>({ map: f.map, zones: f.zones.length, draft: f.draft, players });
  },

  rereadMatch: async () => {
    for (const step of ["Reading the demo", "Reading the demo", "Reading aim from the demo", "Reading the server log"]) {
      rereadListeners.forEach((h) => h({ logId: 0, step }));
      await delay(null, 700);
    }
    return { demos: 2, missing: 0, aim: true, fights: true } satisfies ReRead;
  },
  onRereadStep: async (h: (s: { logId: number; step: string }) => void) => {
    rereadListeners.push(h);
    return () => {
      rereadListeners = rereadListeners.filter((x) => x !== h);
    };
  },
  linkDemo: (_logId: number, path: string) =>
    delay<DemoLinked>(
      { demoId: 99, fileName: path.split(/[\\/]/).pop() ?? path, stv: true, killsMatched: 241, logKills: 262, playersShared: 18, path },
      1200,
    ),
  getBookmarks: () => delay([...mockBookmarks], 50),
  setBookmark: (b: Bookmark, on: boolean) => {
    mockBookmarks = mockBookmarks.filter((x) => !(x.kind === b.kind && x.id === b.id));
    if (on) mockBookmarks.unshift({ ...b, added: Math.floor(Date.now() / 1000) });
    return delay([...mockBookmarks], 50);
  },
  getCombinedLedger: (_logId: number) => delay<Ledger | null>(null, 150),
  getLeagueSides: (_logId: number) => delay<LeagueSides | null>(null, 200),
  etf2lDailyCheck: (_force = false) =>
    delay<DailyCheck>(
      {
        ran: true,
        results: 169,
        confirmed: 17,
        changed: [
          { season: 36, seasonName: "Autumn 2026", division: "High", place: 1, teamId: 37805, team: "DD14", how: "Grand Final 6-3" },
          { season: 36, seasonName: "Autumn 2026", division: "High", place: 2, teamId: 37863, team: "mpreg", how: "Grand Final 3-6" },
        ],
      },
      1500,
    ),
  leagueFreshness: () => delay<LeagueFreshness>({ newest: Math.floor(Date.now() / 1000) - 3 * 86400, officials: 3201, toDownload: 160 }, 150),
  // Seasons 12 to 23 as the import left them on the 26 October copy.
  oldSeasonsStatus: () =>
    delay<OldSeasonsStatus>({
      index: "F:/logs.tf database/index-v2.sqlite3",
      seasons: [
        { season: 12, played: 154, linked: 146, logs: 336, downloaded: 336, rated: 336 },
        { season: 13, played: 160, linked: 120, logs: 290, downloaded: 0, rated: 0 },
        ...[24, 25, 26].map((season) => ({ season, played: 300, linked: 290, logs: 700, downloaded: 700, rated: 700 })),
      ],
    }),
  setLogsDumpIndex: (path: string) => delay<OldSeasonsStatus>({ index: path, seasons: [] }),
  importOldSeason: (season: number) =>
    delay<OldSeasonAdded>(
      { imported: { season, competitions: 6, matches: 179, played: 154, withLineups: 147, linked: 146, logs: 336, byRoster: 0, fromTrends: 0, trendsLogs: 0, unlinked: [68059] }, caught: { logs: 336, raw: 336, rosters: 0, searched: 0, rated: 336, done: true } },
      2500,
    ),
  updateLeague: () => delay<LeagueCatchUp>({ logs: 160, raw: 158, rosters: 4, searched: 2, rated: 160, done: true }, 2500),
  onLeagueProgress: async (_cb: (p: { what: string; logs: number; raw: number; rosters: number }) => void) => () => {},
  onOldSeasonProgress: async (_cb: (p: { what: string; logs?: number }) => void) => () => {},
  refreshEtf2l: () => delay<Etf2lRefreshed>({ competitions: 11, results: 168, details: 0, failed: 0, tables: 5 }, 1500),
  findParts: (_logId: number) => delay<FoundParts>({ candidates: 8, added: 0 }, 1200),
  refreshDemostf: (_logId: number) => delay<DemosTfFound>({ listed: 50, matched: 0 }, 1200),
  linkDemostf: (_logId: number, link: string) =>
    delay<DemoLinked>(
      { demoId: 98, fileName: `match-from-${link.split("/").pop()}.dem`, stv: true, killsMatched: 88, logKills: 262, playersShared: 18, path: link },
      1500,
    ),

  getMatchAnalysis: (logId: number) =>
    delay(
      logId === 3863290
        ? (analysis3863290 as unknown as Analysis)
        : { ...(analysis4109131 as unknown as Analysis), logId },
      200,
    ),
  getMapView: (map: string) =>
    delay(
      map.includes("upward")
        ? (mapviewUpward as unknown as MapView)
        : map.includes("ashville")
          ? (mapviewAshville as unknown as MapView)
          : null,
      150,
    ),

  // The map images the app ships (overviews/ in the repo, more.tf's renders).
  getMapOverview: async (map: string): Promise<Overview | null> => {
    const base = Object.keys(MOCK_PLACEMENTS).find((b) => map.includes(b));
    if (!base) return null;
    const url = OVERVIEW_URLS[`../../../overviews/${base}.png`];
    if (!url) return null;
    return { mapBase: base, ...mockPlacement(base)!, aspect: 1, image: url, source: "more.tf" };
  },

  mapsOverview: () =>
    delay<MapsOverview>({
      unknownMatches: 3,
      maps: [
        { base: "product", name: "koth_product_final", matches: 182, image: "built in", placement: "built in", callouts: "built in", zones: 27, unplaced: 0, draft: true, calloutsUndo: false, calloutsAuthor: null },
        { base: "upward", name: "pl_upward_f12", matches: 120, image: "built in", placement: "built in", callouts: "built in", zones: 0, unplaced: 14, draft: true, calloutsUndo: false, calloutsAuthor: null },
        { base: "vigil", name: "pl_vigil_rc10", matches: 96, image: "yours", placement: "yours", callouts: "yours", zones: 12, unplaced: 0, draft: false, calloutsUndo: true, calloutsAuthor: "Flashy" },
        { base: "ashville", name: "koth_ashville_final1", matches: 61, image: "built in", placement: "built in", callouts: "none", zones: 0, unplaced: 0, draft: false, calloutsUndo: false, calloutsAuthor: null },
        { base: "lakeside", name: "koth_lakeside_final", matches: 9, image: "none", placement: "none", callouts: "none", zones: 0, unplaced: 0, draft: false, calloutsUndo: false, calloutsAuthor: null },
      ],
    }),
  overviewImage: async (map: string): Promise<OverviewImage | null> => {
    const base = Object.keys(MOCK_PLACEMENTS).find((b) => map.includes(b));
    const url = base && OVERVIEW_URLS[`../../../overviews/${base}.png`];
    return url ? { image: url, aspect: 1, placement: mockPlacement(base) } : null;
  },
  importOverview: async (map: string) => {
    console.info("would pick an image for", map);
    return delay(true);
  },
  saveOverviewPlacement: (map: string, placement: Placement) => {
    console.info("would save placement", map, placement);
    return delay(undefined);
  },
  exportCallouts: async (map: string) => {
    console.info("would export the callouts of", map);
    return delay(`C:\\Users\\you\\Downloads\\${map}.callouts.json`);
  },
  pickCalloutFile: async () => delay("C:\\Users\\you\\Downloads\\product.callouts.json"),
  inspectCallouts: (map: string | null, path: string) =>
    delay<PresetCheck>({
      map: "product",
      target: map ?? "product",
      zones: 27,
      names: 2,
      draft: false,
      author: "boSe",
      source: path,
      currentOrigin: "built in",
      currentZones: 27,
    }),
  importCallouts: (map: string, path: string, anyMap: boolean) => {
    console.info("would import", path, "onto", map, anyMap ? "(another map's file)" : "");
    return delay(mockCallouts(map));
  },
  undoCallouts: (map: string) => delay(mockCallouts(map)),
  removeOverview: (map: string) => {
    console.info("would remove the image of", map);
    return delay(undefined);
  },

  rawlogStats: () => delay({ stored: 740, pending: 16, missing: 2, bytes: 79_900_000, kills: 226_784 }),

  getFunGames: () => delay(mockFunGames()),
  getDuels: () => delay([
    { accountId: 11, name: "Sandvich Thief", onMe: 41, byMe: 22, matches: 12 },
    { accountId: 12, name: "pocket rocket", onMe: 18, byMe: 37, matches: 15 },
    { accountId: 13, name: "Mr. Paladin", onMe: 25, byMe: 24, matches: 20 },
  ]),
  getPeriodMates: () => delay([
    { accountId: 21, name: "medic main", games: 64, won: 40 },
    { accountId: 22, name: "demoknight", games: 51, won: 29 },
  ]),
  getTeamOfWeek: () => delay({ season: null, seasons: [], weeks: [] }),
  getWinChance: () => delay(null),
  getReplayDemos: () => delay([]),
  getReplayRound: () => delay(null),
  saveExport: async () => null,
  savePng: async () => null,
  setDiscordPresence: async () => false,
  discordAvailable: async () => false,
  copyImage: async (png: Uint8Array) => {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": new Blob([png.slice()], { type: "image/png" }) })]);
  },
  getTeammates: (all: boolean) => delay((all ? teammatesAll : teammatesTeam) as unknown as Teammates),

  myTournaments: () =>
    delay<Tournament[]>([
      { name: "Highlander Season 36 (Autumn 2026)", kind: "season", division: "High", first: 1_787_436_000, last: 1_790_719_200, from: 1_786_831_200, to: 1_790_805_600, officials: 9 },
      { name: "Highlander Experimental Cup #10", kind: "cup", division: "Mid", first: 1_785_621_600, last: 1_786_744_800, from: 1_785_016_800, to: 1_786_831_199, officials: 3 },
    ]),

  contextCounts: () =>
    delay({ officials: 58, scrims: 544, pugs: 156, rosterOfficials: 15, etf2lMatches: 46, etf2lPlayer: 97913, lastFetch: 1_789_700_000 }),

  openExternal: async (url: string) => {
    window.open(url, "_blank", "noopener");
  },

  copyText: async (text: string) => {
    await navigator.clipboard?.writeText(text).catch(() => undefined);
    (window as unknown as { __lastCopied?: string }).__lastCopied = text;
  },

  scanDemos: () =>
    delay({ scanned: 101, unreadable: 0, removed: 0, logsPlaced: 759, links: 26, demosLinked: 25, matchesWithDemo: 23, markers: 883 }),
  demoStats: () =>
    delay({ demos: 101, linked: 25, stv: 0, markers: 883, matchesWithDemo: 23, timelines: 24, timelineBytes: 71_400_000, timelinesFileGone: 3 }),

  // Simulates a download, one at a time, so the queue UI can be exercised
  // in a browser: ask for three and the second and third wait their turn.
  fetchStv: async (logId: number) => {
    if (stvQueue.includes(logId)) return;
    stvQueue.push(logId);
    announceStv();
    if (stvQueue.length === 1) runStv();
  },

  cancelStv: async (logId: number) => {
    if (stvQueue[0] === logId) return false;
    const at = stvQueue.indexOf(logId);
    if (at === -1) return false;
    stvQueue.splice(at, 1);
    announceStv();
    return true;
  },

  // The browser build: `mockNewDemo()` in the console plays the part of TF2.
  onNewDemo: async (h) => {
    (window as unknown as { mockNewDemo: () => void }).mockNewDemo = () => h({ fileName: "flashwav2026-09-28_22-18-30.dem", bytes: 48_000_000 });
    return () => {};
  },

  onDemosIndexed: async () => () => {},

  onStv: async (h) => {
    stvHandlers = h;
    return () => {
      if (stvHandlers === h) stvHandlers = null;
    };
  },

  searchPlayers: async (query: string) => {
    const all = [
      { accountId: 279623496, name: "boSe.", games: 158, lastSeen: 1757621600, topClass: "scout" },
      { accountId: 137154322, name: "W.", games: 24, lastSeen: 1748370090, topClass: "heavy" },
      { accountId: 111222333, name: "Taiga", games: 61, lastSeen: 1756000000, topClass: "medic" },
    ];
    const q = query.toLowerCase();
    return delay(all.filter((p) => p.name.toLowerCase().includes(q) || String(p.accountId) === query));
  },

  getPlayer: async (accountId: number, className: string | null) => {
    const p = (profileSniper as unknown as { profile: Profile }).profile;
    return delay({
      summary: {
        accountId,
        steamid64: "76561198239889224",
        name: "boSe.",
        alsoKnownAs: ["boSe", "Stephane Merveille", "boSih"],
        games: 158,
        firstSeen: 1690000000,
        lastSeen: 1757621600,
        withYou: 151,
        againstYou: 7,
        youBeatThem: 3,
        theyBeatYou: 4,
        classes: [
          { class: "scout", games: 88, avg: 1.14 },
          { class: "heavy", games: 57, avg: 1.22 },
          { class: "engineer", games: 8, avg: 0.93 },
        ],
      },
      profile: { ...p, games: 88, careerAvg: 1.14 },
      class: className ?? "scout",
    });
  },

  failedLogs: () =>
    delay([
      { logId: 4121880, attempts: 2, lastAttemptAt: "2026-10-16 22:14:03", error: "https://logs.tf/api/v1/log/4121880: HTTP 502 Bad Gateway", title: "Highlander: DD14 vs TWICE", map: "koth_product_final", playedAt: 1791000000, gone: false, givenUp: false },
      { logId: 4089847, attempts: 3, lastAttemptAt: "2026-10-01 20:01:00", error: "https://logs.tf/api/v1/log/4089847: HTTP 404 Not Found", title: null, map: "ashville, Upward", playedAt: 1784500000, gone: true, givenUp: true },
      { logId: 3920788, attempts: 3, lastAttemptAt: "2026-10-01 20:01:00", error: "https://logs.tf/api/v1/log/3920788: HTTP 404 Not Found", title: null, map: "combined_3920761_3920785.log", playedAt: 1756200000, gone: true, givenUp: true },
      { logId: 3742421, attempts: 6, lastAttemptAt: "2026-09-01 20:01:00", error: "operation timed out", title: null, map: "pl_vigil_rc10", playedAt: 1730000000, gone: false, givenUp: true },
    ]),
  retryFailed: async () => 1,
  importLog: async (text: string) => {
    // The same rule as the backend's parse_log_id: the last path segment,
    // up to its first non-digit, so a logs.tf link with a #player anchor works.
    const tail = text.trim().replace(/\/+$/, "").split("/").pop() ?? "";
    const logId = Number(/^\d+/.exec(tail)?.[0] ?? 0);
    if (!logId) throw new Error("That is not a log id or a logs.tf link.");
    // 4132222 is the part of a combined log a tester could not find (Q71).
    const partOf = logId === 4132222 ? 4132265 : null;
    return { logId, title: "Highlander", map: "koth_product_final", playedAt: 1758300000, players: 18, yours: true, partOf };
  },

  indexStats: () => delay(fakeStats(pending)),
  syncBusy: () => delay(busy),
  getRatingGuide: () => delay(ratingGuide as unknown as RatingGuide),
  getSixesRatingGuide: () => delay(sixesGuideJson as unknown as SixesGuide),
  // The browser build: a 6v6 average for every other player, on the role asked.
  sixesLineup: (players: Array<{ accountId: number; class: string | null }>) =>
    delay(players.map((p, i) => ({ accountId: p.accountId, class: p.class, rating: i % 3 === 2 ? null : 0.94 + ((p.accountId * 7) % 23) / 100, games: i % 3 === 2 ? 0 : 6 + (p.accountId % 9), onClass: true }))),
  // The browser build: two 6v6 players, found by any part of their name.
  searchSixesPlayers: (term: string) =>
    delay(
      ([
        { accountId: 4401, name: "SchmitShot", role: "pocket", games: 14, average: 1.08 },
        { accountId: 4402, name: "Sossok", role: "medic", games: 9, average: 1.02 },
      ] as SixesHit[]).filter((h) => h.name.toLowerCase().includes(term.trim().toLowerCase())),
    ),
  // The browser build: the numbers from the first discovery run.
  getLeagueSample: () => delay(leagueSample),
  // The browser build: a job partway through, alternating working and waiting.
  getLeagueActivity: () => {
    const t = Math.floor(Date.now() / 1000);
    const working = t % 6 < 2;
    return delay({
      state: working ? "working" : "waiting",
      doing: working ? `Downloading log ${4127300 - (t % 97)} from logs.tf` : null,
      nextAt: working ? null : t + (6 - (t % 6)),
      lastHour: 583,
      logstfRestLeft: null,
      recent: [
        { at: t - 5, text: "Log 4127318 from logs.tf", ok: true },
        { at: t - 11, text: "Who played ETF2L match 93005", ok: true },
        { at: t - 17, text: "Server log of 4127319", ok: true },
        { at: t - 60, text: "logs.tf: HTTP 403 Forbidden", ok: false },
      ],
    } as LeagueActivity);
  },
  // The browser build: three players, the owner's real profile shape.
  searchCatalogue: (query: string) =>
    delay(MOCK_HITS.filter((h) => h.name.toLowerCase().includes(query.trim().toLowerCase()))),
  getPlayerProfile: (accountId: number) => delay(mockProfile(accountId)),
  // The logs.tf summary: the owner's numbers from the real one, and a few others.
  logstfSearch: (query: string) => {
    const q = query.trim().toLowerCase();
    return delay(MOCK_LOGSTF.filter((p) => q.length >= 2 && [p.name, ...p.aliases].some((n) => n.toLowerCase().includes(q))));
  },
  // A career for most players, so the strength bars have something to show.
  logstfLineup: (players: Array<{ accountId: number; class: string | null }>) =>
    delay(
      players.map((p) =>
        p.accountId % 7 === 0
          ? { accountId: p.accountId, class: p.class, rating: null, games: 0, onClass: false }
          : { accountId: p.accountId, class: p.class, rating: 0.86 + ((p.accountId * 37) % 40) / 100, games: 20 + ((p.accountId * 13) % 400), onClass: p.accountId % 5 !== 0 },
      ),
    ),
  logstfCareer: (accountId: number) => {
    const player = MOCK_LOGSTF.find((p) => p.accountId === accountId) ?? null;
    if (!player) return delay(null);
    const career: LogsTfCareer = {
      player,
      classes: [
        { pool: "competitive", class: "sniper", games: 1016, rating: 1.03, form: 0.95, best: 1.61, won: 507, lost: 467, firstYear: 2014, lastYear: 2026, rank: 1496, of: 3767 },
        { pool: "competitive", class: "demoman", games: 14, rating: 1.18, form: 1.18, best: 1.53, won: 6, lost: 6, firstYear: 2014, lastYear: 2026, rank: null, of: null },
        { pool: "pickup", class: "sniper", games: 18, rating: 1.08, form: 1.08, best: 1.37, won: 5, lost: 10, firstYear: 2014, lastYear: 2026, rank: null, of: null },
      ],
      years: [2014, 2015, 2016, 2017, 2018, 2020, 2023, 2024, 2025, 2026].map((year, i) => ({ class: "sniper", year, games: 40 + i * 9, rating: [0.94, 0.98, 1.02, 1.05, 1.01, 1.07, 1.04, 1.06, 1.02, 0.99][i] })),
      builtAt: 1_792_300_000,
      model: "v11",
    };
    return delay(career);
  },
  // The numbers the owner's real profile gave on a copy of the database.
  // The browser build: every player of the match gets a division by the
  // account number, a few from a nearby season.
  getRglStint: async (_accountId: number) => null,
  getMatchDivisions: async (logId: number) => {
    const d = (await mockApi.getMatch(logId)) as MatchDetail | null;
    const names = ["Premiership", "High", "Mid", "Low", "Open"];
    const players: MatchDivisions["players"] = {};
    for (const p of d?.players ?? []) {
      const tier = (p.accountId % 7) % 5;
      players[p.accountId] = { tier, division: names[tier], season: 36, exact: p.accountId % 3 !== 0 };
    }
    return { players, tierNames: { 0: "Premiership", 1: "High", 2: "Mid", 3: "Low", 4: "Open" } };
  },
  // The owner's real trends.tf page, ETF2L officials only, 1 October 2026.
  getTrendsCareer: () =>
    delay({
      career: {
        wins: 68, losses: 40, ties: 2, winrate: 62.73, timeS: 104303,
        classes: [{ class: "sniper", wins: 68, losses: 40, ties: 2, winrate: 62.73, dpm: 342, accuracy: 37, timeS: 104239 }],
        aliases: [["flashy", 1045], ["Flashy", 207], ["SBQR flashy", 16]],
        teams: [{ league: "ETF2L", team: "DD14", competitions: "Highlander Season 36 (Autumn 2026): High", division: "High" }],
      },
      fetchedAt: Math.floor(Date.now() / 1000) - 3600,
      error: null,
      url: "https://trends.tf/player/76561198099396919/?format=highlander&league=etf2l",
    } as CareerView),
  getPlayerStats: () =>
    delay({
      classes: [
        { class: "sniper", games: 664, career: 1.02, recent: 1.0, recentGames: 41, best: 1.65, groups: [["fragging", 46], ["survival", 51], ["teamplay", 59], ["objective", 50]], groupsRecent: true },
        { class: "engineer", games: 29, career: 0.98, recent: 0.94, recentGames: 9, best: 1.39, groups: [["fragging", 67], ["survival", 39], ["teamplay", 45], ["objective", 30]], groupsRecent: true },
        { class: "scout", games: 15, career: 1.05, recent: null, recentGames: 2, best: 1.47, groups: [["fragging", 61], ["survival", 46], ["teamplay", 55], ["objective", 44]], groupsRecent: false },
      ],
      ranks: [
        { season: 34, seasonName: "Summer 2025", division: "Mid", tier: 2, class: "sniper", rank: 6, of: 7, avg: 0.97, games: 66 },
        { season: 33, seasonName: "Spring 2025", division: "Low", tier: 3, class: "sniper", rank: 3, of: 7, avg: 1.1, games: 102 },
      ],
    } as PlayerStats),
  // From `hl season-table 34 4 demoman --json` on a copy, 21 October 2026:
  // every season, division and class answers with it, relabelled.
  getSeasonTable: (season: number | null, tier: number | null, cls: string, stage: string) => {
    const t = seasonTable34 as unknown as SeasonTable;
    const division = t.divisions.find((d) => d[0] === tier) ?? t.divisions.find((d) => d[0] === t.tier)!;
    return delay({ ...t, season: season ?? t.season, seasonName: season ? `Season ${season}` : t.seasonName, tier: division[0], division: division[1], class: cls, stage: stage as SeasonTable["stage"] });
  },
  // From `hl deep` for the preview's player, 21 October 2026.
  getPlayerDeep: (accountId: number, officialsOnly = true) => {
    const d = playerDeepFlashy as unknown as PlayerDeep;
    return delay<PlayerDeep>(
      {
        ...d,
        accountId,
        officialsOnly,
        tooFew: [["demoman", 1], ["pyro", 3]],
        classes: d.classes.map((c) => ({
          ...c,
          coverage: {
            allMaps: officialsOnly ? c.maps * 5 : c.maps,
            officialMaps: officialsOnly ? c.maps : Math.round(c.maps / 5),
            usedMaps: c.maps,
            rawMaps: c.maps - 1,
            ratedMaps: c.maps,
            opponentMaps: c.maps,
            divisionMaps: Math.round(c.maps * 0.8),
            population: 380,
          },
        })),
      },
      1200,
    );
  },
  onDeepProgress: async (_cb: (p: { accountId: number; what: string; done: number; total: number }) => void) => () => {},
  onDataRefreshed: async (_cb: (what: string) => void) => () => {},
  // From `hl data-audit 31 3 --json` on a copy, 22 October 2026.
  // From `hl head-to-head` on the S33 Low Grand Final, 24 October 2026:
  // every pair answers with it, relabelled.
  getHeadToHead: (_logId: number, a: number, b: number) => {
    const h = headToHeadS33 as unknown as HeadToHead;
    return delay({ ...h, accounts: [a, b] as [number, number], logs: h.logs.map((l) => ({ ...l, sides: l.sides.map((s, i) => s && { ...s, accountId: i === 0 ? a : b }) as HeadToHead["logs"][number]["sides"] })) });
  },
  // From `hl season-breakdown 33 3 sniper` for one player, 24 October 2026:
  // every row opens it.
  // From `hl stat-scales` on a copy, 25 October 2026.
  getStatScales: () => delay(statScales as unknown as StatScales),
  getSeasonBreakdown: (_season: number, _tier: number, _cls: string, _accountId: number) => delay(seasonBreakdown33 as unknown as SeasonBreakdown),
  getDataAudit: (season: number) => delay({ ...(dataAudit31 as unknown as DataReport), season }),
  getMatchImpact: (logId: number) => {
    const m = FIXTURES.find((f) => f.logId === logId) ?? FIXTURES[0];
    // A spread around 1.00 that follows the rating, as the real column does.
    return delay(Object.fromEntries(m.players.map((p) => [String(p.accountId), 1 + ((p.rating?.score ?? 1) - 1) * 0.8])));
  },
  getRankings: (season: number | null, tier: number | null, cls: string) =>
    delay({
      season: season ?? 36,
      seasonName: "Autumn 2026",
      division: ["Premiership", "High", "Mid", "Low", "Open"][tier ?? 0],
      tier: tier ?? 0,
      class: cls,
      rows: MOCK_HITS.map((h, i) => ({ rank: i + 1, accountId: h.accountId, name: h.name, team: { id: i, name: ["DD14", "Froyotech", "SBQRRA"][i], avatar: null }, games: 14 - i * 3, avg: 1.24 - i * 0.11 })),
      seasons: [[36, "Autumn 2026"], [35, "Spring 2026"], [34, "Summer 2025"]],
      divisions: [[0, "Premiership"], [1, "High"], [2, "Mid"], [3, "Low"], [4, "Open"]],
    } as Rankings),
  setLeagueSample: async (on: boolean) => {
    leagueSample = { ...leagueSample, enabled: on };
  },
  // The browser build: a new log turns up on the third look.
  newestLog: () => delay({ logId: 4200000, source: "logs.tf", known: ++newestLooks < 3 }),

  getDemoFolders: () => delay([...demoFolders]),
  setDemoFolders: (folders: string[]) => {
    demoFolders = folders;
    return delay<DemoIndexSummary>({ scanned: 120 + 40 * folders.length, unreadable: 0, removed: 0, logsPlaced: 30, links: 30, demosLinked: 30, matchesWithDemo: 30, markers: 12 });
  },
  syncCancel: () => {
    if (!busy) return delay(false);
    for (const id of syncTimers) window.clearTimeout(id);
    syncTimers = [];
    busy = false;
    window.setTimeout(() => handlers?.onError({ kind: "cancelled", message: "Sync cancelled." }), 100);
    return delay(true);
  },

  syncStart: () => {
    if (busy) return Promise.reject({ kind: "busy", message: "A sync is already running." });
    simulateSync("sync");
    return delay(undefined);
  },

  reprocessStart: () => {
    if (busy) return Promise.reject({ kind: "busy", message: "A sync is already running." });
    simulateSync("reprocess");
    return delay(undefined);
  },

  rerateStart: () => {
    if (busy) return Promise.reject({ kind: "busy", message: "A sync is already running." });
    simulateSync("rerate");
    return delay(undefined);
  },

  rereadDemosStart: () => {
    if (busy) return Promise.reject({ kind: "busy", message: "A sync is already running." });
    simulateSync("demos");
    return delay(undefined);
  },

  getDiagnostics: () =>
    delay<Diagnostics>({
      version: "0.14.1-mock beta",
      model: "v14",
      dataDir: "C:/Users/you/AppData/Roaming/tf.flashwave.app",
      logFile: "C:/Users/you/AppData/Roaming/tf.flashwave.app/logs/flashwave.log",
      logDir: "C:/Users/you/AppData/Roaming/tf.flashwave.app/logs",
      stats: fakeStats(pending),
      rated: [["v13", 742], ["v14", 759]],
      sources: [
        { source: "logstf_search", cursor: null, lastRunAt: "2026-11-11 21:04:12", lastError: null },
        { source: "trends", cursor: "1789512000", lastRunAt: "2026-11-12 08:31:40", lastError: "error sending request for url (https://trends.tf/api/v1/logs): operation timed out" },
      ],
      runs: [
        { kind: "sync", at: 1789633900, seconds: 134, fetched: 3, failed: 0, error: null, problems: ["demos.tf: error sending request: operation timed out"] },
        { kind: "rerate", at: 1789630000, seconds: 21, fetched: 0, failed: 0, error: null, problems: [] },
        { kind: "sync", at: 1789547500, seconds: 96, fetched: 0, failed: 1, error: null, problems: [] },
        { kind: "reprocess", at: 1789461000, seconds: 412, fetched: 0, failed: 0, error: "database is locked", problems: [] },
      ],
    }),

  // A made-up feed: a line or two each call, as a sync reading ETF2L and logs.tf would.
  getActivity: (since: number) => {
    const now = Date.now();
    const samples: Array<[ActivityLine["level"], string, string]> = [
      ["http", "etf2l.org", "/competition/812/matches?page · 200 · 312 ms"],
      ["info", "league", "6v6 season 52: Division 3 results read matches=48"],
      ["http", "logs.tf", "/api/v1/log/4115969 · 200 · 188 ms"],
      ["http", "trends.tf", "/api/v1/matches?player · 304 · 96 ms"],
      ["info", "sixes_sample", "6v6 league sample: log stored log_id=4115969"],
      ["http", "drops.tf", "/raw/4115969 · 200 · 441 ms"],
      ["warn", "http", "transient HTTP failure url=demos.tf/api/demos status=503 attempt=0"],
      ["info", "rating", "6v6 ratings rebuilt rated=1342"],
    ];
    mockActivity.seq = Math.max(mockActivity.seq, since);
    const n = 1 + (now % 2);
    const lines: ActivityLine[] = Array.from({ length: n }, () => {
      const [level, source, text] = samples[mockActivity.seq % samples.length];
      mockActivity.seq += 1;
      return { seq: mockActivity.seq, at: now, level, source, text };
    });
    const site = (host: string, requests: number, ok: number, notModified: number, failed: number, avgMs: number, rateRemaining: number | null, restingUntil: number | null = null, lastError: string | null = null): ActivitySite => ({
      host, requests, ok, notModified, notFound: 0, failed, lastStatus: failed && lastError ? "503" : "200", lastAt: now - 2000, lastPath: "/", avgMs, rateRemaining, restingUntil, lastError,
    });
    return delay({
      lines,
      sites: [
        site("etf2l.org", 412, 401, 9, 2, 286, 54),
        site("logs.tf", 1288, 1280, 0, 8, 174, null),
        site("trends.tf", 96, 41, 55, 0, 102, null),
        site("drops.tf", 640, 640, 0, 0, 390, null),
        site("demos.tf", 31, 22, 0, 9, 1210, null, now + 9 * 60_000, "HTTP 503 Service Unavailable"),
        site("rgl.gg", 18, 18, 0, 0, 240, 4),
      ],
      verbose: mockActivity.verbose,
    });
  },
  // Two of the fixtures' players banned, to see the tag: one until a date, one for good.
  // One of the fixtures' matches played as an RGL match, to see its context.
  getRglOwnLinks: () =>
    delay<RglLink[]>([{ logId: 4109131, matchId: 12345, seasonName: "HL Season 25", division: "Advanced", week: "Week 3 - Product", team: "DD14", opponent: "The Amiable Duds", won: true }]),
  getEtf2lBans: () =>
    delay<EtfBan[]>([
      { accountId: 198698486, start: 1790000000, end: 1800000000, reason: "Toxicity" },
      { accountId: 90819112, start: 1790000000, end: null, reason: "Cheating" },
    ]),
  setActivityVerbose: (on: boolean) => {
    mockActivity.verbose = on;
    return delay(on);
  },

  recentLog: () =>
    delay(
      [
        "2026-11-12T08:31:02.114Z  INFO hl_app_lib: Flashwave.tf starting version=\"0.14.1 beta\" model=\"v14\"",
        "2026-11-12T08:31:02.180Z  INFO hl_db: database ready",
        "2026-11-12T08:31:40.502Z  WARN hl_ingest::sync: trends.tf index failed error=operation timed out",
        "2026-11-12T08:32:11.007Z  WARN hl_app_lib::sync_commands: sync step failed; carrying on error=operation timed out step=\"demos.tf\"",
      ].join("\n"),
    ),

  getModelShift: () =>
    delay<ModelShift | null>({
      before: "v13",
      after: "v14",
      classes: [
        { class: "soldier", games: 412, before: 1.08, after: 1.02 },
        { class: "medic", games: 188, before: 0.91, after: 1.04 },
        { class: "demoman", games: 96, before: 1.12, after: 1.1 },
      ],
      games: [
        { logId: 4_121_877, class: "medic", map: "koth_product_final", playedAt: 1789401600, before: 0.62, after: 1.21 },
        { logId: 4_098_331, class: "soldier", map: "pl_upward_f12", playedAt: 1788796800, before: 1.74, after: 1.31 },
        { logId: 4_060_102, class: "medic", map: "cp_steel_f12", playedAt: 1788192000, before: 0.88, after: 1.24 },
      ],
    }),

  onStartupRating: async () => () => {},

  onSync: async (h: SyncHandlers) => {
    handlers = h;
    return () => {
      if (handlers === h) handlers = null;
    };
  },
};

const MOCK_LOGSTF: LogsTfPlayer[] = [
  { accountId: 139131191, steamid64: "76561198099396919", name: "flashy", aliases: ["Flashy", "F l a s h y", "SBQR flashy"], logs: 1130, competitive: 1081, pickup: 49, firstYear: 2014, lastYear: 2026, mainClass: "sniper" },
  { accountId: 40001, steamid64: "76561197960305729", name: "flashbang", aliases: ["fb"], logs: 212, competitive: 40, pickup: 172, firstYear: 2015, lastYear: 2017, mainClass: "soldier" },
  { accountId: 40002, steamid64: "76561197960305730", name: "proximo", aliases: [], logs: 1404, competitive: 1210, pickup: 194, firstYear: 2014, lastYear: 2018, mainClass: "demoman" },
];


/** Two of ETF2L's other tournaments: a one-night fun cup and an Experimental Cup. */
const MOCK_CUPS: LeagueCupPage[] = (() => {
  const team = (id: number, name: string) => ({ id, name, avatar: null });
  const row = (matchId: number, time: number, competition: string, bracket: string, round: string, a: [number, string], b: [number, string], s: [number, number] | null): CupResult => ({
    matchId,
    time,
    season: 36,
    division: bracket,
    tier: null,
    round,
    week: null,
    stage: "Cup",
    competition,
    clan1: team(...a),
    clan2: team(...b),
    r1: s ? s[0] : null,
    r2: s ? s[1] : null,
    defaultWin: false,
    bracket,
  });
  const crit = "Crit or Treat! Highlander One-Night-Cup";
  const ec = "Highlander Experimental Cup #10";
  const critRows = [
    row(98001, 1_793_473_000, crit, "Werewolves", "Round 1", [37805, "DD14"], [2, "TWS"], [2, 0]),
    row(98002, 1_793_473_000, crit, "Zombies", "Round 1", [3, "Kebab"], [4, "mpreg"], [1, 2]),
    row(98003, 1_793_476_600, crit, "Werewolves", "Grand Final", [37805, "DD14"], [5, "Gibus and The Gang"], [2, 1]),
    row(98004, 1_793_476_600, crit, "Zombies", "Grand Final", [4, "mpreg"], [6, "Sandvich Express"], [0, 2]),
  ];
  const ecRows = [
    row(97001, 1_780_000_000, ec, "Mid", "Round 1", [7, "Pyro Pals"], [8, "Ubercharged"], [3, 1]),
    row(97002, 1_780_600_000, ec, "Open", "Round 1", [9, "Bonk Squad"], [10, "Huntsmen"], [2, 2]),
    row(97003, 1_781_200_000, `${ec}: Mid Grand Final`, "Mid", "Grand Final", [7, "Pyro Pals"], [11, "Gunslingers"], [4, 2]),
  ];
  const head = (name: string, kind: LeagueCup["kind"], rows: CupResult[], winners: LeagueCup["winners"]): LeagueCupPage => ({
    name,
    kind,
    first: rows[0].time,
    last: rows[rows.length - 1].time,
    matches: rows.length,
    teams: new Set(rows.flatMap((r) => [r.clan1.id, r.clan2.id])).size,
    brackets: [...new Set(rows.map((r) => r.bracket))],
    winners,
    results: rows,
  });
  return [
    head(crit, "one-night", critRows, [
      { bracket: "Werewolves", team: team(37805, "DD14") },
      { bracket: "Zombies", team: team(6, "Sandvich Express") },
    ]),
    head(ec, "experimental", ecRows, [{ bracket: "Mid", team: team(7, "Pyro Pals") }]),
  ];
})();

/** A round robin of four Invite teams over three weeks: Season 24 played
 *  out, Season 25 (the live one) from two weeks ago, its last week to come. */
function mockRglMatches(id: number): RglMatch[] {
  const teams = [
    [14908, "The Amiable Duds", "AD."],
    [14954, "Witness Gaming", "wG"],
    [14839, "The Family", "folk"],
    [14820, "mandem", "mndm"],
  ] as const;
  const pairs = [[[0, 1], [2, 3]], [[0, 2], [1, 3]], [[0, 3], [1, 2]]];
  const maps = ["pl_vigil_rc10", "koth_product_final", "pl_upward_f12"];
  const live = id === 198;
  // The live season is on its third week right now: one match started 45 minutes ago, the next in 15.
  const start = live ? Date.now() - 14 * 86_400_000 - 45 * 60_000 : Date.UTC(2026, 5, 2, 1, 30);
  let n = live ? 35000 : 34000;
  return pairs.flatMap((week, w) =>
    week.map(([a, b], i) => {
      const home = (w + i) % 2 === 0;
      const hs = (a + w) % 3 === 0 ? 1 : 3;
      const as = 4 - hs;
      const toCome = live && w === 2;
      return {
        matchId: n++,
        matchDate: new Date(start + 7 * w * 86_400_000 + i * 3_600_000).toISOString(),
        matchName: `Week ${w + 1} - ${maps[w].split("_")[1].replace(/^./, (c) => c.toUpperCase())}`,
        divisionName: "Invite",
        seasonId: id,
        seasonName: live ? "HL Season 25" : "HL Season 24",
        isForfeit: !live && w === 2 && i === 1,
        winner: toCome ? null : hs > as ? teams[a][0] : teams[b][0],
        teams: [
          { teamId: teams[a][0], teamName: teams[a][1], teamTag: teams[a][2], isHome: home },
          { teamId: teams[b][0], teamName: teams[b][1], teamTag: teams[b][2], isHome: !home },
        ],
        maps: [{ mapName: maps[w], homeScore: toCome ? null : home ? hs : as, awayScore: toCome ? null : home ? as : hs }],
      };
    }),
  );
}

/** A year of made-up games for the browser preview of the fun features. */
function mockFunGames(): import("./types").FunGame[] {
  const classes = ["sniper", "soldier", "demoman", "scout", "medic"];
  const maps = ["koth_product_final", "pl_upward_f12", "cp_steel_f12", "pl_vigil_rc10", "koth_proot_b6c"];
  const out: import("./types").FunGame[] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const start = Date.UTC(2026, 0, 3) / 1000;
  for (let i = 0; i < 160; i++) {
    const cls = classes[i % 7 === 0 ? 1 + (i % 4) : 0];
    const time = 900 + Math.round(rnd() * 1200);
    const kills = Math.round(rnd() * 30);
    out.push({
      logId: 4_000_000 + i,
      playedAt: start + i * 2.1 * 86400,
      map: maps[i % maps.length],
      title: null,
      class: cls,
      role: null,
      timeS: time,
      kills,
      deaths: Math.round(rnd() * 20),
      assists: Math.round(rnd() * 10),
      dmg: Math.round(time * (3 + rnd() * 4)),
      heal: cls === "medic" ? Math.round(time * 20) : 0,
      airshots: cls === "soldier" ? Math.round(rnd() * 4) : 0,
      headshots: cls === "sniper" ? Math.round(kills * 0.6) : 0,
      backstabs: 0,
      longestStreak: Math.round(rnd() * 9),
      rating: Math.round((0.6 + rnd() * 0.9) * 100) / 100,
      won: rnd() > 0.45,
      kind: i % 3 === 0 ? "official" : i % 3 === 1 ? "scrim" : "pug",
      sixes: false,
    });
  }
  return out;
}
