import { dismissNewBests, useNewBests } from "../../lib/newbest";
import { t } from "../../lib/i18n";
import { unitLabel } from "../../lib/gameformat";
import { formatDate } from "../../lib/format";
import { cardFileName, ratingTone, type CardSpec } from "../../lib/sharecard";
import { mapLabel } from "./RecordsTab";
import { ShareButton } from "./ShareButton";

const fmt = (v: number, decimals: number) => (decimals === 2 ? v.toFixed(2) : Math.round(v).toLocaleString());

/** Q90: the records a sync's new matches set, in the corner, shareable. */
export function NewBestCard({ onOpenMatch }: { onOpenMatch: (logId: number) => void }) {
  const bests = useNewBests();
  if (bests.length === 0) return null;
  const top = bests[0];
  const shown = bests.slice(0, 4);
  const card = (): CardSpec => ({
    kicker: t("New personal best · {0}", { "0": unitLabel(top.slot) }),
    title: t(top.record.def.label),
    subtitle: `${mapLabel(top.record.game.map)} · ${formatDate(top.record.game.playedAt, true)}`,
    big: { value: fmt(top.record.value, top.record.def.decimals), label: t("was {0}", { "0": fmt(top.previous, top.record.def.decimals) }), tone: top.record.def.key === "rating" ? ratingTone(top.record.value) : "accent" },
    stats: [
      { label: t("Kills"), value: String(top.record.game.kills) },
      { label: t("Deaths"), value: String(top.record.game.deaths) },
      { label: t("Damage"), value: top.record.game.dmg.toLocaleString() },
      { label: t("Rating"), value: top.record.game.rating === null ? "–" : top.record.game.rating.toFixed(2), tone: ratingTone(top.record.game.rating) },
    ],
  });
  return (
    <div className="dl dl-done">
      <div className="dl-head">
        <span className="dl-title">{bests.length === 1 ? t("New personal best") : t("{0} new personal bests", { "0": bests.length })}</span>
        <button className="dl-close" onClick={() => dismissNewBests()} title={t("Dismiss")}>
          ×
        </button>
      </div>
      <ul className="dl-report">
        {shown.map((b) => (
          <li key={`${b.slot}-${b.record.def.key}`}>
            {t("{0} as {1}: {2} on {3} (was {4})", {
              "0": t(b.record.def.label),
              "1": unitLabel(b.slot),
              "2": fmt(b.record.value, b.record.def.decimals),
              "3": mapLabel(b.record.game.map),
              "4": fmt(b.previous, b.record.def.decimals),
            })}
          </li>
        ))}
      </ul>
      <div className="fn-row">
        <button className="dl-go" onClick={() => onOpenMatch(top.record.game.logId)}>
          {t("Open the match")}
        </button>
        <ShareButton card={card} name={cardFileName("new-best", top.slot, top.record.def.key)} />
      </div>
    </div>
  );
}
