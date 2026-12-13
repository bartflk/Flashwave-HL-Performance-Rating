import type { ComponentSummary } from "../../api/types";
import { coachPick } from "../../lib/fun";
import { t, tx } from "../../lib/i18n";
import "../analysis/analysis.css";
import "./fun.css";

/**
 * Q100: what would raise your rating most. The part of it where you sit
 * furthest below the median of the players you face, weighed by how much of
 * the rating it carries, in plain words.
 */
export function CoachLine({ items, labelOf = t }: { items: ComponentSummary[]; labelOf?: (s: string) => string }) {
  const pick = coachPick(items);
  if (!pick) {
    return (
      <div className="fn-coach good">
        <span className="fn-coach-icon" aria-hidden>
          ★
        </span>
        <p>{t("Every part of your rating is at or above the median of the players you face. Keep it up.")}</p>
      </div>
    );
  }
  const pct = Math.round(pick.formPct);
  return (
    <div className="fn-coach">
      <span className="fn-coach-icon" aria-hidden>
        ↑
      </span>
      <p>
        {tx("What would raise your rating most: {0}. You are at the {1} percentile of the players you face, and it carries {2} of the rating.", {
          "0": <strong key="c">{labelOf(pick.label)}</strong>,
          "1": <strong key="p">{ordinal(pct)}</strong>,
          "2": <strong key="w">{`${Math.round(pick.weight * 100)}%`}</strong>,
        })}{" "}
        <span className="muted">{t("Reaching the median there is worth more than the same step anywhere else.")}</span>
      </p>
    </div>
  );
}

function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th";
  return document.documentElement.lang.startsWith("en") ? `${n}${s}` : String(n);
}
