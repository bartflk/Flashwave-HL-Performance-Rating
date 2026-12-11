import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { formatDate } from "../../lib/format";
import { t } from "../../lib/i18n";
import { roleClass, unitLabel } from "../../lib/gameformat";
import { cardFileName, ratingTone, type CardSpec } from "../../lib/sharecard";
import { ClassIcon } from "../ClassIcon";
import { RatingValue } from "../RatingValue";
import { Help } from "../StatTip";
import { ShareButton } from "./ShareButton";
import "../analysis/analysis.css";
import "./fun.css";

const HL_ORDER = ["scout", "soldier", "pyro", "demoman", "heavyweapons", "engineer", "medic", "sniper", "spy"];
const SIXES_ORDER = ["flank_scout", "pocket_scout", "pocket", "roamer", "demoman", "medic"];

/**
 * Q99: the team of the week, per division: the best-rated player on each
 * class (or 6v6 role) that week of the season, from the league's rated
 * officials. A card for the league home, shareable.
 */
export function TeamOfWeek({ sixes, onPlayer, onMatch, prefer }: { sixes: boolean; onPlayer?: (accountId: number) => void; onMatch?: (matchId: number) => void; prefer?: string | null }) {
  const [season, setSeason] = useState<number | null>(null);
  const q = useQuery({ queryKey: ["team_of_week", sixes, season], queryFn: () => api.getTeamOfWeek(sixes, season), staleTime: 30 * 60_000 });
  const [week, setWeek] = useState<number | null>(null);
  const [division, setDivision] = useState<string | null>(null);
  const data = q.data;
  if (!data || data.weeks.length === 0) return null;
  const w = data.weeks.find((x) => x.week === week) ?? data.weeks[0];
  const div = w.divisions.find((d) => d.division === division) ?? w.divisions.find((d) => d.division === prefer) ?? w.divisions[0];
  if (!div) return null;
  const order = sixes ? SIXES_ORDER : HL_ORDER;
  const picks = [...div.picks].sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot));
  const seasonName = data.seasons.find((s) => s[0] === data.season)?.[1] ?? "";

  const card = (): CardSpec => ({
    kicker: t("Team of the week · {0}", { "0": `${sixes ? "6v6" : "Highlander"} S${data.season ?? ""}` }),
    title: t("Week {0} · {1}", { "0": w.week, "1": div.division }),
    rows: picks.map((p) => ({ left: `${unitLabel(p.slot)} · ${p.name ?? "?"}${p.team ? ` (${p.team})` : ""}`, right: p.rating.toFixed(2), tone: ratingTone(p.rating) })),
    who: seasonName,
  });

  return (
    <section className="panel e2-panel fn-panel fn-totw">
      <header className="fn-head">
        <h2>
          {t("Team of the week")}
          <Help>{t("The best average rating on each class that week, over the maps of ten minutes or more each player played on it, from the league's rated officials.")}</Help>
        </h2>
        <ShareButton card={card} name={cardFileName("team-of-the-week", data.season, w.week, div.division)} />
      </header>
      <div className="fn-totw-pick">
        {data.seasons.length > 1 && (
          <select value={data.season ?? ""} onChange={(e) => (setSeason(Number(e.target.value)), setWeek(null))} aria-label={t("Season")}>
            {data.seasons.map(([s, name]) => (
              <option key={s} value={s}>
                {t("Season {0}", { "0": s })} {name ? `· ${name}` : ""}
              </option>
            ))}
          </select>
        )}
        <select value={w.week} onChange={(e) => setWeek(Number(e.target.value))} aria-label={t("Week")}>
          {data.weeks.map((x) => (
            <option key={x.week} value={x.week}>
              {t("Week {0}", { "0": x.week })} · {formatDate(x.from)}
            </option>
          ))}
        </select>
        <select value={div.division} onChange={(e) => setDivision(e.target.value)} aria-label={t("Division")}>
          {w.divisions.map((d) => (
            <option key={d.division} value={d.division}>
              {d.division}
            </option>
          ))}
        </select>
      </div>
      <ul className="fn-totw-list">
        {picks.map((p) => (
          <li key={p.slot}>
            <span className="fn-totw-cls" title={unitLabel(p.slot)}>
              <ClassIcon cls={roleClass(p.slot)} size={20} />
            </span>
            <span className="fn-totw-who">
              {onPlayer ? (
                <button className="fn-link" onClick={() => onPlayer(p.accountId)}>
                  {p.name ?? "?"}
                </button>
              ) : (
                <strong>{p.name ?? "?"}</strong>
              )}
              <span className="muted">{[p.team, sixes ? unitLabel(p.slot) : null].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="fn-totw-maps muted">{t("{0} maps", { "0": p.maps })}</span>
            {onMatch ? (
              <button className="fn-link fn-totw-r" onClick={() => onMatch(p.matchId)} title={t("Open the match")}>
                <RatingValue v={p.rating} />
              </button>
            ) : (
              <span className="fn-totw-r">
                <RatingValue v={p.rating} />
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
