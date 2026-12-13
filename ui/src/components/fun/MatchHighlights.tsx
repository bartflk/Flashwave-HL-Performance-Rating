import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { MatchDetail } from "../../api/types";
import { highlights } from "../../lib/fun";
import { t } from "../../lib/i18n";
import { Help } from "../StatTip";
import { MomentList } from "./RecordsTab";
import "../analysis/analysis.css";
import "./fun.css";

/**
 * A match's highlights (Q94): multi-kills, Medics dropped, picks into a
 * charge, kills while outnumbered, headshot runs and round-winning kills,
 * from the kills in context. With a demo each one copies the console line
 * that jumps there and records it.
 */
export function MatchHighlights({ d }: { d: MatchDetail }) {
  const q = useQuery({ queryKey: ["analysis", d.logId], queryFn: () => api.getMatchAnalysis(d.logId) });
  // Yours first (Flashy): everyone's is one click away.
  const [mineOnly, setMineOnly] = useState(true);
  const all = useMemo(() => (q.data ? highlights(q.data) : []), [q.data]);
  if (!q.data || all.length === 0) return null;
  const me = q.data.players.find((p) => p.isMe)?.accountId ?? null;
  const shown = mineOnly && me !== null ? all.filter((m) => m.killer === me) : all;
  const names = new Map(q.data.players.map((p) => [p.accountId, p.name]));
  return (
    <section className="panel fn-panel">
      <header className="fn-head">
        <h2>
          {t("Highlights")}
          <Help>{t("The moments worth recording, best first. With a demo, Copy record command copies a console line: jump five seconds before it, play, and record with startmovie.")}</Help>
        </h2>
        {me !== null && (
          <div className="km-seg" role="group" aria-label={t("Whose")}>
            <button className={mineOnly ? "on" : ""} onClick={() => setMineOnly(true)}>
              {t("Yours")}
            </button>
            <button className={!mineOnly ? "on" : ""} onClick={() => setMineOnly(false)}>
              {t("Everyone")}
            </button>
          </div>
        )}
      </header>
      {shown.length === 0 ? <p className="hint">{t("No highlight of yours in this match.")}</p> : <MomentList moments={shown.slice(0, 15)} names={names} />}
    </section>
  );
}
