import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { MatchDetail } from "../../api/types";
import { t } from "../../lib/i18n";
import { ApiError } from "../ApiError";
import { Help } from "../StatTip";
import { ReplayViewer } from "../replay/ReplayViewer";
import "../analysis/analysis.css";
import "./fun.css";

/**
 * Q96, then take A (Flashy, 13 Dec 2026): any round of the STV played back
 * from above, with health, buildings, hits, heal beams, the points, a
 * scoreboard, a free camera and review mode. The demo without TF2 open.
 */
export function RoundReplay({ d }: { d: MatchDetail }) {
  const demos = useQuery({ queryKey: ["replay_demos", d.logId], queryFn: () => api.getReplayDemos(d.logId), staleTime: 10 * 60_000 });
  const [demoId, setDemoId] = useState<number | null>(null);
  const demo = demos.data?.find((x) => x.demoId === demoId) ?? demos.data?.[0] ?? null;
  if (demos.isError)
    return (
      <section className="panel">
        <h2>{t("Round replay")}</h2>
        <ApiError error={demos.error} />
      </section>
    );
  if (!demos.data || !demo) return null;
  return (
    <section className="panel fn-panel">
      <header className="fn-head">
        <h2>
          {t("Round replay")}
          <Help>{t("Every player from the STV demo on the map from above: health round each player, buildings, hits, heal beams and the control points. Rockets, pipes, stickies, arrows and flares show in flight for demos read by this version; a hitscan shot that missed (scattergun, rifle, minigun) is not in an STV demo, so only its hits show.")}</Help>
        </h2>
        {demos.data.length > 1 && (
          <select value={demo.demoId} onChange={(e) => setDemoId(Number(e.target.value))} aria-label={t("Demo")}>
            {demos.data.map((x, i) => (
              <option key={x.demoId} value={x.demoId}>
                {t("Demo {0}", { "0": i + 1 })} · {x.map ?? ""}
              </option>
            ))}
          </select>
        )}
      </header>
      <ReplayViewer key={demo.demoId} demo={demo} fallbackMap={d.map} me={d.players.find((p) => p.isMe)?.accountId ?? null} />
    </section>
  );
}
