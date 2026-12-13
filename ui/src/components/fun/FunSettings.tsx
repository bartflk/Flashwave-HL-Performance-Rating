import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { toCsv, toJson } from "../../lib/fun";
import { t } from "../../lib/i18n";
import { setCvd, useCvd } from "../../lib/cvd";
import { presenceOn, setPresenceOn, usePresence } from "../../lib/presence";
import { toast, toastError } from "../../lib/toast";
import { Help } from "../StatTip";
import { Switch } from "../analysis/MapChrome";
import "../analysis/analysis.css";
import "./fun.css";

/** Q102: your matches as a file. */
export function ExportPanel() {
  const [busy, setBusy] = useState<"csv" | "json" | null>(null);
  const run = async (kind: "csv" | "json") => {
    setBusy(kind);
    try {
      const games = await api.getFunGames();
      const day = new Date().toISOString().slice(0, 10);
      const path = await api.saveExport(kind === "csv" ? toCsv(games) : toJson(games), `flashwave-matches-${day}.${kind}`, kind);
      if (path) toast(t("Exported {0} matches", { "0": games.length.toLocaleString() }), path);
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="panel">
      <h2>
        {t("Export your matches")}
        <Help>{t("Every match of yours, both formats, one row each: date, map, class, result, rating, kills, deaths, damage and more, with its logs.tf link. CSV opens in Excel or Google Sheets.")}</Help>
      </h2>
      <div className="fn-row">
        <button className="km-chip" onClick={() => void run("csv")} disabled={busy !== null}>
          {busy === "csv" ? t("Exporting…") : t("Export as CSV")}
        </button>
        <button className="km-chip" onClick={() => void run("json")} disabled={busy !== null}>
          {busy === "json" ? t("Exporting…") : t("Export as JSON")}
        </button>
      </div>
    </div>
  );
}

/** Q103: the colour-blind palette, beside the stat colours. */
export function CvdPanel() {
  const on = useCvd();
  return (
    <div className="panel">
      <h2>
        {t("Colour-blind palette")}
        <Help>{t("Good and bad are shown as blue and orange instead of green and red: ratings, the stat colours, wins and losses. RED and BLU stay as the game draws them.")}</Help>
      </h2>
      <div className="fn-row">
        <Switch on={on} onChange={() => setCvd(!on)}>
          {t("Blue and orange instead of green and red")}
        </Switch>
        <span className="fn-cvd-sample" aria-hidden>
          <span className="rt rt-pos">1.24</span>
          <span className="rt rt-even">1.00</span>
          <span className="rt rt-neg">0.81</span>
        </span>
      </div>
    </div>
  );
}

/** Q101: Discord rich presence, only in a build that has a Discord app. */
export function DiscordPanel() {
  const available = useQuery({ queryKey: ["discord_available"], queryFn: () => api.discordAvailable(), staleTime: Infinity });
  const on = usePresence();
  if (!available.data) return null;
  return (
    <div className="panel">
      <h2>
        {t("Discord status")}
        <Help>{t("Shows your last rated match and what you are looking at under your name in Discord while the app is open, through the Discord app on this PC. Nothing is sent anywhere else.")}</Help>
      </h2>
      <div className="fn-row">
        <Switch on={on} onChange={() => setPresenceOn(!presenceOn())}>
          {t("Show it in Discord")}
        </Switch>
      </div>
    </div>
  );
}
