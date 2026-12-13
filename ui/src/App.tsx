import { useQuery, useQueryClient } from "@tanstack/react-query";
import { checkStorage } from "./lib/storagewatch";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { checkEtf2lDaily } from "./lib/etf2lcheck";
import { lookForNewLogs } from "./lib/newlogs";
import { api } from "./api/client";
import { t, useLanguage, t as tr, tx } from "./lib/i18n";
import { errorMessage } from "./api/types";
import { Setup } from "./components/Setup";
import { Settings } from "./components/Settings";
import { Matches } from "./components/Matches";
import { SyncSummary } from "./components/SyncSummary";
import { MatchPage } from "./components/match/MatchPage";
import { ProfilePage } from "./components/profile/ProfilePage";
import { Etf2lPage } from "./components/etf2l/Etf2lPage";
import { RglPage } from "./components/rgl/RglPage";
import { ToastHost } from "./lib/toast";
import { CalloutDrop } from "./components/CalloutPresets";
import { Notifications } from "./components/Notifications";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { watchDownloads } from "./lib/downloads";
import { watchSync } from "./lib/sync";
import { watchDemos } from "./lib/demowatch";
import { checkForUpdate } from "./lib/update";
import { useNavigation } from "./lib/navigation";
import { refreshSeason } from "./lib/period";
import { onGoTo } from "./lib/goto";
import { RatingGuidePage } from "./components/rating/RatingGuide";
import { OwnerBadge } from "./components/OwnerBadge";
import { RestoreBanner } from "./components/RestoreBanner";
import { BookmarksMenu } from "./components/Bookmarks";
import { HelpMenu } from "./components/HelpMenu";
import { ComparePage } from "./components/fun/ComparePage";
import { ScoutPage } from "./components/fun/ScoutPage";
import { WrappedBanner, WrappedPage } from "./components/fun/WrappedPage";
import { dismissWrapped, useWrappedShown } from "./lib/wrappednotice";
import { presencePage } from "./lib/presence";
import { useCvd } from "./lib/cvd";
import { checkCacheVersion } from "./lib/querycache";
import { checkNewBests } from "./lib/newbest";
import "./App.css";
import "./components/match/match.css";
import { Etf2lMark } from "./components/Etf2lMark";
import { RglMark } from "./components/RglMark";
import { Logo } from "./components/Logo";
import { SixesPage } from "./components/sixes/SixesPage";
import { FORMAT_TABS, useFormatsPlayed, useTabFormats, type FormatTab as FormatTabId } from "./lib/gameformat";
import { FormatTab } from "./components/FormatTab";

type Tab = "matches" | "profile" | "etf2l" | "rgl" | "settings" | "rating" | "wrapped" | "compare" | "scout";

// Settings is not one of these: it is the cog on the far right, where a
// setting belongs, rather than a fourth thing to read.
const TABS: Array<[Tab, string]> = [
  ["matches", "Matches"],
  ["profile", "Profile"],
  // Teams and Players, as one tab laid out like etf2l.org (Q74).
  ["etf2l", "ETF2L"],
  // NA Highlander, a first page so far (PLAN §30).
  ["rgl", "RGL"],
];

export default function App() {
  // Subscribed here, once: nothing below is memoised, so a language change
  // re-renders the whole tree and every `t()` in it reads the new table.
  useLanguage();
  // The colour-blind palette (Q103) recolours what is already drawn.
  useCvd();
  const wrappedBanner = useWrappedShown("banner");
  // Highlander or 6v6 on each tab that has both (the 6v6 plan, P0).
  const played = useFormatsPlayed();
  const fmt = useTabFormats();
  // Set when the user chooses to revisit setup after it is already complete.
  const [forceSetup, setForceSetup] = useState(false);
  // A first run keeps the setup screen up until its last step, even once the
  // SteamID alone has made the app ready.
  const [onboarding, setOnboarding] = useState<boolean | null>(null);
  // Where you are, with back and forward (mouse buttons, Alt+arrows).
  const nav = useNavigation<Tab>("matches");
  const { tab, log: openLog } = nav;
  const setOpenLog = nav.open;
  // A sync and a demo download both keep running while you read other
  // matches, so the app follows them rather than the panel that started one.
  const qc = useQueryClient();
  useEffect(watchDownloads, []);
  // A demo appearing means a match was just played: sync and say so.
  useEffect(watchDemos, []);
  // Look once at startup. Quiet if there is nothing, or if GitHub is down.
  useEffect(() => {
    void checkForUpdate();
  }, []);
  useEffect(() => watchSync(qc), [qc]);
  // A list answered from storage and read again in the background (ETF2L's
  // bans, your RGL matches): show the new one now, not at its next refetch.
  useEffect(() => {
    const off = api.onDataRefreshed((what) => void qc.invalidateQueries({ queryKey: [what] }));
    return () => void off.then((f) => f());
  }, [qc]);
  // "How ratings work", asked for from inside a match page.
  const goRef = useRef(nav.go);
  goRef.current = nav.go;
  useEffect(() => onGoTo((page) => goRef.current(page)), []);
  // Pages stay mounted once visited, so their filters and scroll survive a
  // trip to a match and back.
  const [visited, setVisited] = useState<Set<Tab>>(new Set(["matches"]));
  // Whichever way a tab was reached -- clicked, or back and forward. Set
  // during render, which React re-runs at once, rather than in an effect a
  // frame later.
  if (!visited.has(tab)) setVisited(new Set(visited).add(tab));

  const go = nav.go;

  // Scroll, per place (Flashy audit UI-8): a match opens at its top and Back
  // lands where the list was left. The page itself scrolls, and hiding a
  // page clamps scrollY before an effect can read it, so the last position
  // comes from the scroll events, which only fire a frame later.
  const scrollAt = useRef(new Map<string, number>());
  const lastY = useRef(0);
  const placeKey = `${tab}:${openLog ?? ""}`;
  const placeRef = useRef(placeKey);
  useEffect(() => {
    const onScroll = () => (lastY.current = window.scrollY);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useLayoutEffect(() => {
    if (placeRef.current === placeKey) return;
    scrollAt.current.set(placeRef.current, lastY.current);
    placeRef.current = placeKey;
    const y = openLog !== null ? 0 : (scrollAt.current.get(placeKey) ?? 0);
    window.scrollTo(0, y);
    lastY.current = y;
  }, [placeKey, openLog]);

  const status = useQuery({
    queryKey: ["app_status"],
    queryFn: api.appStatus,
    retry: false,
  });
  // Once the database is open and set up: anything new since last time?
  const ready = status.data?.ready === true && !status.data.restore;
  useEffect(() => {
    if (!ready) return;
    void lookForNewLogs();
    // ETF2L's results and final standings, once a day (Flashy). After the
    // look for new logs: a sync it starts reads ETF2L itself, and asks again
    // when it ends.
    const id = window.setTimeout(() => {
      void checkEtf2lDaily(qc);
      // Backups piling up, or the app's folder over 5 GB (Flashy).
      void checkStorage();
    }, 8_000);
    return () => window.clearTimeout(id);
  }, [ready, qc]);

  // Discord's line follows the page (Q101); only sent when switched on.
  useEffect(() => presencePage(openLog !== null ? "match" : tab), [tab, openLog]);
  const owner = useQuery({ queryKey: ["owner"], queryFn: () => api.getOwner(), enabled: ready, staleTime: 10 * 60_000 });
  // Where the records stood, so the first sync's new bests can be told (Q90).
  useEffect(() => {
    if (ready) void checkNewBests();
  }, [ready]);
  // A cache kept from another version of the app is dropped (querycache.ts).
  useEffect(() => {
    if (status.data?.version) checkCacheVersion(qc, status.data.version);
  }, [status.data?.version, qc]);
  // The saved season's dates follow the live ones (see refreshSeason).
  const seasons = useQuery({ queryKey: ["seasons", false], queryFn: () => api.listSeasons(), staleTime: 60_000, enabled: ready });
  useEffect(() => {
    if (seasons.data) refreshSeason(seasons.data);
  }, [seasons.data]);

  if (status.isPending) {
    return (
      <div className="shell">
        <div className="centered">
          <p className="hint">{tr("Opening database…")}</p>
        </div>
      </div>
    );
  }

  if (status.isError) {
    return (
      <div className="shell">
        <div className="centered">
          <div className="card">
            <h1>{tr("Could not start")}</h1>
            <p className="error" style={{ marginTop: 12 }}>
              {errorMessage(status.error)}
            </p>
            <button style={{ marginTop: 18 }} onClick={() => void status.refetch()}>{tr("Retry")}</button>
          </div>
        </div>
      </div>
    );
  }

  const data = status.data;
  const ownAccount = data.config.steamid ? accountOfSteam(data.config.steamid) : null;
  const ownerName = owner.data?.name ?? tr("You");

  // Before anything else, including setup: a wiped install looks exactly like
  // a new one, and only the backup beside it tells them apart.
  if (data.restore) {
    return (
      <div className="shell">
        <div className="centered">
          <RestoreBanner offer={data.restore} onSettled={() => void status.refetch()} />
        </div>
      </div>
    );
  }

  if (onboarding === null) setOnboarding(!data.ready);

  if (!data.ready || forceSetup || onboarding) {
    return (
      <div className="shell">
        <Setup
          status={data}
          onDone={() => {
            void status.refetch();
            // A changed SteamID must not leave the old account's data on screen.
            if (forceSetup) void qc.invalidateQueries();
          }}
          onClose={
            forceSetup
              ? () => {
                  setForceSetup(false);
                  setOnboarding(false);
                  void qc.invalidateQueries();
                }
              : undefined
          }
          onFinish={() => {
            setForceSetup(false);
            setOnboarding(false);
            go("matches");
          }}
        />
      </div>
    );
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <h1 className="wordmark">
            <Logo />
            <span>{tx("Flashwave{0}", { "0": <span className="hl">{tr(".tf")}</span> })}
            </span>
            <span className="beta-tag" title={tr("Early build: expect rough edges, and please report them")}>{tr("beta")}</span>
          </h1>
          <nav className="tabs">
            {TABS.map(([id, label]) =>
              (FORMAT_TABS as readonly string[]).includes(id) ? (
                <FormatTab
                  key={id}
                  id={id as FormatTabId}
                  label={t(label)}
                  icon={id === "etf2l" ? <Etf2lMark size={15} /> : undefined}
                  active={tab === id}
                  fmt={fmt[id as FormatTabId]}
                  played={played}
                  onOpen={() => go(id)}
                />
              ) : (
                <button key={id} className={tab === id ? "tab active" : "tab"} onClick={() => go(id)}>
                  {id === "rgl" && <RglMark size={15} />}
                  {t(label)}
                </button>
              ),
            )}
          </nav>
        </div>
        <div className="topbar-right">
          <SyncSummary />
          <HelpMenu />
          <BookmarksMenu onOpenMatch={setOpenLog} />
          <OwnerBadge steamid={data.config.steamid} />
          <button
            className={tab === "settings" ? "cog active" : "cog"}
            title={t("Settings")}
            aria-label={t("Settings")}
            aria-pressed={tab === "settings"}
            onClick={() => go(tab === "settings" ? "matches" : "settings")}
          >
            <Cog />
          </button>
        </div>
      </header>

      <div hidden={tab !== "matches" || openLog !== null}>
        {wrappedBanner && (
          <div className="fn-matches-banner">
            <WrappedBanner onOpen={() => go("wrapped")} onClose={() => dismissWrapped("banner")} />
          </div>
        )}
        <ErrorBoundary what="The match list"><Matches key={fmt.matches} format={fmt.matches} onOpen={setOpenLog} /></ErrorBoundary>
      </div>
      {visited.has("profile") && (
        <div hidden={tab !== "profile" || openLog !== null}>
          <ErrorBoundary what="The profile"><ProfilePage key={fmt.profile} format={fmt.profile} steamid={data.config.steamid} onOpenMatch={setOpenLog} /></ErrorBoundary>
        </div>
      )}
      {visited.has("etf2l") && (
        <div hidden={tab !== "etf2l" || openLog !== null}>
          <ErrorBoundary what="ETF2L">
            {fmt.etf2l === "6s" ? <SixesPage onOpenMatch={setOpenLog} /> : <Etf2lPage active={tab === "etf2l" && openLog === null} onOpenMatch={setOpenLog} />}
          </ErrorBoundary>
        </div>
      )}
      {visited.has("rgl") && (
        <div hidden={tab !== "rgl" || openLog !== null}>
          <ErrorBoundary what="RGL"><RglPage active={tab === "rgl" && openLog === null} steamid={data.config.steamid} onOpenMatch={setOpenLog} /></ErrorBoundary>
        </div>
      )}
      {/* Q88 and Q92: full pages, opened from the profile and player pages. */}
      {tab === "wrapped" && openLog === null && (
        <ErrorBoundary what="Wrapped"><WrappedPage name={ownerName} onBack={nav.back} onOpenMatch={setOpenLog} /></ErrorBoundary>
      )}
      {tab === "scout" && openLog === null && (
        <ErrorBoundary what="Scouting report"><ScoutPage onBack={nav.back} onOpenMatch={setOpenLog} /></ErrorBoundary>
      )}
      {tab === "compare" && openLog === null && (
        <ErrorBoundary what="Compare"><ComparePage me={ownAccount} onBack={nav.back} /></ErrorBoundary>
      )}
      {tab === "rating" && openLog === null && (
        <ErrorBoundary what="How ratings work"><RatingGuidePage onBack={nav.back} /></ErrorBoundary>
      )}
      {tab === "settings" && openLog === null && (
        <ErrorBoundary what="Settings"><Settings
          status={data}
          onReconfigure={() => {
            setForceSetup(true);
            go("matches");
          }}
          onOpenMatch={setOpenLog}
        /></ErrorBoundary>
      )}
      {/* "Back" returns to whichever tab the match was opened from. */}
      {openLog !== null && (
        <ErrorBoundary what="The match page" key={openLog}>
          <MatchPage logId={openLog} onBack={nav.close} />
        </ErrorBoundary>
      )}
      <Notifications onOpenMatch={setOpenLog} />
      <ToastHost />
      <CalloutDrop />
    </div>
  );
}

/** A cogwheel, drawn rather than fetched: eight teeth and a hole. */
function Cog() {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden focusable="false">
      <path
        fill="currentColor"
        d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Zm0 6a2.2 2.2 0 1 1 0-4.4 2.2 2.2 0 0 1 0 4.4Z"
      />
      <path
        fill="currentColor"
        d="m20.5 13.6.02-1.6-.02-1.6-2.1-.34a6.6 6.6 0 0 0-.62-1.5l1.24-1.73-2.26-2.26-1.73 1.24a6.6 6.6 0 0 0-1.5-.62L12.9 2.7h-1.8l-.63 2.1c-.53.14-1.03.35-1.5.62L7.24 4.18 4.98 6.44l1.24 1.73c-.27.47-.48.97-.62 1.5l-2.1.33v3.2l2.1.33c.14.53.35 1.03.62 1.5l-1.24 1.73 2.26 2.26 1.73-1.24c.47.27.97.48 1.5.62l.33 2.1h3.2l.33-2.1c.53-.14 1.03-.35 1.5-.62l1.73 1.24 2.26-2.26-1.24-1.73c.27-.47.48-.97.62-1.5l2.1-.33Zm-3.6-.55a5.1 5.1 0 0 1-.78 1.88l-.3.44.97 1.35-.43.43-1.35-.97-.44.3c-.57.38-1.2.64-1.88.78l-.52.1-.26 1.64h-.6l-.26-1.64-.52-.1a5.1 5.1 0 0 1-1.88-.78l-.44-.3-1.35.97-.43-.43.97-1.35-.3-.44a5.1 5.1 0 0 1-.78-1.88l-.1-.52-1.64-.26v-.6l1.64-.26.1-.52c.14-.68.4-1.31.78-1.88l.3-.44-.97-1.35.43-.43 1.35.97.44-.3c.57-.38 1.2-.64 1.88-.78l.52-.1.26-1.64h.6l.26 1.64.52.1c.68.14 1.31.4 1.88.78l.44.3 1.35-.97.43.43-.97 1.35.3.44c.38.57.64 1.2.78 1.88l.1.52 1.64.26v.6l-1.64.26-.1.52Z"
      />
    </svg>
  );
}

/** SteamID64 to the account number. */
function accountOfSteam(steamid64: string): number | null {
  try {
    return Number(BigInt(steamid64) - 76561197960265728n);
  } catch {
    return null;
  }
}
