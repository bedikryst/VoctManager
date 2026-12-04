/**
 * @file RehearsalPlanReadView.tsx
 * @description The evening's plan as whoever may plan it reads it between
 * edits, laid in the sheet's grammar (`.ai/04` § Inside the sheet): the
 * section's italic label "Plan", its budget beside it — the minutes against
 * the evening's length — and its one action, "Edytuj plan", at the right.
 * Under the label the publication caption says whether the choir has it; the
 * send itself is the page head's gold (`Wyślij plan chórowi`), never a second
 * button here. Once the evening has started the rows are the debrief's
 * checklist too (`onMarkItem`), so a past evening shows its plan once, with
 * its ticks; while it runs, the row the clock has reached is ruled in ink.
 * A past evening without a plan says it had none; its one action, where the
 * caller offers it, writes down afterwards what was rehearsed.
 *
 * The rows come from the plan read the editor writes to, so the read view
 * shows a save the moment it lands; the rehearsal's own copy stands in until
 * that read arrives. A stand-in who may not plan never gets here — they read
 * `RehearsalPlanTimeline` at stand size, without the publication.
 * @module features/rehearsals/components/plan/RehearsalPlanReadView
 */

import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/shared/lib/utils";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Button } from "@/shared/ui/primitives/Button";
import { Caption, Text } from "@/shared/ui/primitives/typography";
import type { Rehearsal } from "@/shared/types";
import { useRehearsalPlan } from "../../api/plan.queries";
import { eveningClocksOf, plannedMinutes, rowLengths } from "../../lib/rehearsalPlan";
import { PlanBudget } from "./PlanBudget";
import { RehearsalPlanTimeline } from "./RehearsalPlanTimeline";
import { usePlanPublication } from "./usePlanPublication";

interface RehearsalPlanReadViewProps {
  readonly rehearsal: Rehearsal;
  /** `stand` for a leader reading it at the music stand. */
  readonly size?: "default" | "stand";
  /** The evening is over: an empty plan is a record, not a plan still to come. */
  readonly isOver?: boolean;
  /** Opens the editor; absent → the section offers no action. */
  readonly onEdit?: () => void;
  /** Ticks one row off after the fact; absent before the downbeat, or for a reader who may not. */
  readonly onMarkItem?: (itemId: string, done: boolean) => Promise<unknown>;
  /** The row the clock has reached while the evening runs. */
  readonly currentId?: string | null;
  readonly className?: string;
}

export const RehearsalPlanReadView = ({
  rehearsal,
  size = "default",
  isOver = false,
  onEdit,
  onMarkItem,
  currentId = null,
  className,
}: RehearsalPlanReadViewProps): React.JSX.Element => {
  const { t } = useTranslation();
  const planQuery = useRehearsalPlan(String(rehearsal.id));
  const publication = usePlanPublication(rehearsal, planQuery.data);
  const rows = useMemo(
    () => planQuery.data?.rows ?? rehearsal.plan ?? [],
    [planQuery.data?.rows, rehearsal.plan],
  );
  // The same budget the editor states, so a save changes nothing about it:
  // the main rows' lengths, the ones their clocks imply included.
  const planned = useMemo(() => {
    const { start, end } = eveningClocksOf(rehearsal);
    const main = rows
      .filter((row) => !row.is_reserve)
      .map((row) => ({ startsAt: row.starts_at || null, minutes: row.minutes }));
    return plannedMinutes(rowLengths(main, start, end));
  }, [rows, rehearsal]);
  const hasRows = rows.length > 0;

  return (
    <section className={cn("flex flex-col", className)}>
      <SectionLabel
        // A past evening without a plan says so once, in the sentence below.
        count={
          hasRows ? (
            <PlanBudget planned={planned} length={rehearsal.duration_minutes ?? null} />
          ) : isOver ? undefined : (
            t("rehearsals.plan.empty.title", "Bez planu")
          )
        }
        action={
          onEdit &&
          (!hasRows && isOver ? (
            <Button variant="outline" casing="sentence" className="h-10 py-0" onClick={onEdit}>
              {t("rehearsals.plan.record", "Zapisz, co było ćwiczone")}
            </Button>
          ) : (
            <Button variant="ghost" casing="sentence" className="h-10 py-0" onClick={onEdit}>
              {hasRows ? t("rehearsals.plan.edit", "Edytuj plan") : t("rehearsals.plan.compose", "Ułóż plan")}
            </Button>
          ))
        }
      >
        {t("rehearsals.evening.plan", "Plan")}
      </SectionLabel>

      {publication.caption && (
        <Caption color={publication.caption.attention ? "default" : "muted"} className="mb-4 block">
          {publication.caption.text}
        </Caption>
      )}

      {hasRows ? (
        <RehearsalPlanTimeline
          rows={rows}
          size={size}
          onMark={onMarkItem}
          currentId={currentId}
          className="pt-2"
        />
      ) : (
        <Text size="sm" color="muted" className="italic">
          {isOver
            ? t("rehearsals.evening.plan_none", "Ta próba nie miała planu.")
            : t("rehearsals.evening.plan_empty", "Plan tej próby nie został jeszcze ułożony.")}
        </Text>
      )}
    </section>
  );
};
