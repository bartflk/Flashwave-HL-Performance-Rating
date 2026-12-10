import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { MatchDetail, Team } from "../../api/types";
import { asMatchups, roleRows, type RoleRow } from "../../lib/sixesmatchups";
import { RATING_GAP_FULL, teamLabel } from "../../lib/format";
import { roleClass, roleLabel, unitLabel } from "../../lib/gameformat";
import { openRatingGuide, sixesComponent } from "../../lib/sixesguide";
import { t, tx } from "../../lib/i18n";
import { PlayerPopCard, usePlayerCard } from "../players/PlayerPopCard";
import { SideDivisions, useMatchDivisions } from "./Divisions";
import { Help, StatTip } from "../StatTip";
import { MatchupRow, type RowUnit } from "./Matchups";

/**
 * A 6v6 match's matchups (audit P2, Flashy: "the audit [should] check for
 * differences between highlander and 6's"): role against role -- the
 * pockets, the roamers, the two Scouts by role, the Demomen and the Medics --
 * on the 6v6 rating, where the class matchups paired nine Highlander classes
 * and said "not rated yet" for ratings 6v6 never gets.
 *
 * Drawn by Highlander's own row and breakdown (ivg, 18 Nov 2026: "adapt 6s
 * class matchups to match hl"): head-to-head kills in the middle, and each
 * row opening into both players' cards, what decided it, and every part
 * mirrored with its raw number, its bar and its swing.
 */
export function SixesMatchups({ d }: { d: MatchDetail }) {
  const roles = useQuery({ queryKey: ["match_roles", d.logId], queryFn: () => api.getMatchRoles(d.logId), staleTime: 5 * 60_000 }).data ?? [];
  const ratingsQ = useQuery({ queryKey: ["sixes_ratings", d.logId], queryFn: () => api.getSixesRatings({ logId: d.logId }), staleTime: 5 * 60_000 });
  const guide = useQuery({ queryKey: ["sixes_rating_guide"], queryFn: api.getSixesRatingGuide, staleTime: 5 * 60_000 }).data;
  // The kills behind head-to-head: the same query the round timeline reads.
  const analysis = useQuery({ queryKey: ["analysis", d.logId], queryFn: () => api.getMatchAnalysis(d.logId) }).data;
  const divisions = useMatchDivisions(d.logId);
  const card = usePlayerCard();
  const [open, setOpen] = useState<string | null>(null);
  const rows = roleRows(d, roles, ratingsQ.data ?? []);
  if (rows.length === 0) return null;
  const left = d.leftTeam;
  const right: Team = left === "Red" ? "Blue" : "Red";
  const us = d.myTeam !== null;
  const maxGap = Math.max(RATING_GAP_FULL, ...rows.map((r) => Math.abs(r.diff ?? 0)));
  const won = (w: RoleRow["winner"]) => rows.filter((r) => r.winner === w).length;
  const rated = rows.some((r) => r.diff !== null);
  const matchups = asMatchups(d, rows, analysis?.kills ?? null, (k) => {
    const c = sixesComponent(k);
    return { label: c.label, unit: c.unit };
  });
  const isMe = (accountId: number) => d.players.some((x) => x.accountId === accountId && x.isMe);
  const unitOf = (role: string): RowUnit => ({
    icon: roleClass(role),
    label: roleLabel(role)?.short ?? unitLabel(role),
    title: roleLabel(role)?.long ?? unitLabel(role),
    tip: (component, label, weight) => {
      const c = sixesComponent(component);
      return (
        <StatTip
          entry={{
            label,
            what: c.description,
            how: t("{0}% of this role's 6v6 rating. Each game's number becomes a percentile against the role's games in the league; where fewer is better it is flipped.", { "0": Math.round(weight * 100) }),
            source: ["logs.tf"],
          }}
        >
          {label}
        </StatTip>
      );
    },
    hint: t("Percentile against the role's games in the league; deaths flipped so longer is better."),
  });
  return (
    <section className="panel mu">
      <header className="mu-head">
        <div>
          <h2>
            {t("Role matchups")}
            <Help>{t("Ratings measure individual play, not who won the match. Click a row for the working.")}</Help>
          </h2>
          <p className="hint">
            {rated
              ? tx("{0} won {1}, {2} won {3}{4}.", {
                  "0": us ? t("You") : teamLabel(left),
                  "1": won("left"),
                  "2": us ? t("they") : teamLabel(right),
                  "3": won("right"),
                  "4": won("even") > 0 ? t(", {even} even", { even: won("even") }) : "",
                })
              : t("No 6v6 ratings for this match yet: a role needs 5 minutes or more.")}
          </p>
          <SideDivisions d={d} divisions={divisions} />
        </div>
        <div className="mu-head-right">
          {guide && <span className="model-tag">{tx("6v6 model {0} · one model per role", { "0": guide.modelVersion })}</span>}
          <button className="km-chip mu-guide-link" onClick={() => openRatingGuide("6s")}>
            {t("How ratings work →")}
          </button>
        </div>
      </header>
      <div className="mu-table">
        <div className="mu-cols" aria-hidden>
          <span />
          <span className={`team-${left.toLowerCase()} mu-col-l`}>
            {us ? t("Us") : ""} {teamLabel(left)}
          </span>
          <span className="mu-col-c">{t("head-to-head")}</span>
          <span className={`team-${right.toLowerCase()} mu-col-r`}>
            {teamLabel(right)} {us ? t("Them") : ""}
          </span>
          <span />
        </div>
        {matchups.map(({ m, perPct }) => (
          <MatchupRow
            key={m.class}
            m={m}
            left={left}
            right={right}
            maxGap={maxGap}
            perPct={perPct}
            open={open === m.class}
            onToggle={() => setOpen(open === m.class ? null : m.class)}
            divisions={divisions}
            onName={(side, cls) => card.open({ accountId: side.accountId, name: side.name, cls, isMe: isMe(side.accountId) })}
            unit={unitOf(m.class)}
          />
        ))}
      </div>
      {card.target && <PlayerPopCard target={card.target} divisions={divisions} onClose={card.close} />}
    </section>
  );
}
