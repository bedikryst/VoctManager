/**
 * @file OpenRolls.tsx
 * @description Terminy's first fold: the evenings that are over with seats
 * nobody entered (`.ai/04` § Inside the sheet, "A calendar runs down from the
 * next date"). Each row says what its roll holds and offers its one-tap fill
 * beside the link to its page: `Wszyscy obecni` on an empty roll,
 * `Pozostali obecni (3)` on a partial one. The fill writes only the gaps
 * (reported absences and lateness stay), is one request, and is undone from
 * its toast; its row leaves the list at once and comes back on the undo.
 * An evening where someone did not come is opened on its page, where an
 * absence is entered by hand.
 * @module features/schedule/manager/OpenRolls
 */

import React from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { rehearsalPagePath } from "@/features/projects/lib/projectHubRoutes";
import { useFillAttendanceGaps, useUndoAttendanceFill } from "@/features/rehearsals/api/rehearsals.queries";
import { sectionNamesLabel } from "@/features/rehearsals/lib/sectionLabels";
import { toastApiError } from "@/shared/api/errors";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { rehearsalHeading } from "../components/RehearsalRow";
import type { RehearsalEntry } from "./datesReading";

interface OpenRollsProps {
  readonly entries: readonly RehearsalEntry[];
  /** An evening whose fill is in flight or done leaves the list at once. */
  readonly onFilled: (eveningId: string) => void;
  /** Its undo, or a failed fill, brings it back. */
  readonly onRestored: (eveningId: string) => void;
}

export const OpenRolls = ({ entries, onFilled, onRestored }: OpenRollsProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const fill = useFillAttendanceGaps();
  const undo = useUndoAttendanceFill();

  const fillRoll = async (entry: RehearsalEntry, what: string): Promise<void> => {
    const rehearsalId = entry.evening.id;
    onFilled(rehearsalId);
    try {
      const written = await fill.mutateAsync({ rehearsalId });
      const ids = written.map((row) => String(row.id));
      toast.success(
        t("schedule.manager.rolls.filled", "{{what}}, {{date}}: wpisano jako obecnych {{count}}.", {
          what,
          date: formatLocalizedDate(entry.at, { day: "numeric", month: "long" }, i18n.language, entry.evening.timezone),
          count: ids.length,
        }),
        {
          id: `calendar-fill:${rehearsalId}`,
          action: {
            label: t("common.actions.undo", "Cofnij"),
            onClick: () => {
              onRestored(rehearsalId);
              undo.mutate(
                { rehearsalId, ids },
                {
                  onError: (error) =>
                    toastApiError(error, t, {
                      fallbackDescription: t("rehearsals.evening.undo_error", "Nie udało się cofnąć wpisu."),
                    }),
                },
              );
            },
          },
        },
      );
    } catch (error) {
      onRestored(rehearsalId);
      toastApiError(error, t, {
        fallbackDescription: t("rehearsals.toast.bulk_error_desc", "Nie udało się zapisać masowej obecności."),
      });
    }
  };

  return (
    <ul className="mb-3 border-t border-hairline">
      {entries.map((entry) => {
        const { evening, project, ordinal } = entry;
        const roll = evening.roll;
        if (!roll) return null;
        const { title } = rehearsalHeading(t, i18n.language, evening.focus, project.title, ordinal);
        const byline = evening.called_sections
          ? t("schedule.manager.rolls.sectional", "{{project}}, {{sections}}", {
              project: project.title,
              sections: sectionNamesLabel(evening.called_sections, t).toLocaleLowerCase(i18n.language),
            })
          : project.title;
        const figure =
          roll.entered === 0
            ? t("schedule.manager.rolls.none_entered", "wezwanych {{count}}, bez wpisów", { count: roll.called })
            : [
                t("schedule.manager.rolls.entered", "{{entered}} z {{called}} wpisanych", {
                  entered: roll.entered,
                  called: roll.called,
                }),
                roll.excused > 0
                  ? t("schedule.manager.rolls.excused", "{{count}} usprawiedliwień", { count: roll.excused })
                  : null,
              ]
                .filter(Boolean)
                .join(", ");
        const zone = evening.timezone;

        return (
          <li
            key={evening.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2 border-b border-hairline py-2.5 md:grid-cols-[6rem_minmax(0,1fr)_minmax(0,15rem)_16.5rem] md:pl-7"
          >
            <span className="hidden md:block">
              <Text as="span" size="sm" weight="medium" className="block tabular-nums text-ethereal-ink">
                {formatLocalizedDate(entry.at, { day: "numeric", month: "short" }, i18n.language, zone)}
              </Text>
              <Text as="span" size="xs" color="muted" className="block">
                {formatLocalizedDate(entry.at, { weekday: "long" }, i18n.language, zone)}
              </Text>
            </span>
            <span className="min-w-0">
              <Text as="span" size="sm" weight="medium" className="block text-ethereal-ink">
                {title}
              </Text>
              <Text as="span" size="sm" color="muted" className="block">
                <span className="md:hidden">
                  {formatLocalizedDate(entry.at, { day: "numeric", month: "short", weekday: "short" }, i18n.language, zone)}
                  {", "}
                </span>
                {byline}
              </Text>
            </span>
            <Text as="span" size="sm" color="graphite" className="col-start-1 tabular-nums md:col-start-auto">
              {figure}
            </Text>
            <span className="col-start-2 row-span-2 row-start-1 flex flex-col items-end gap-1 md:col-start-auto md:row-span-1 md:row-start-auto md:flex-row md:items-center md:justify-end md:gap-4">
              <Button
                variant="outline"
                size="sm"
                casing="sentence"
                disabled={fill.isPending}
                onClick={() => void fillRoll(entry, title)}
              >
                {roll.entered === 0
                  ? t("rehearsals.evening.gold.all_present", "Wszyscy obecni")
                  : t("rehearsals.evening.gold.rest_present", "Pozostali obecni ({{count}})", { count: roll.gaps })}
              </Button>
              <Link
                to={rehearsalPagePath({ projectId: project.id, rehearsalId: evening.id, as: "manager" })}
                className="rounded-control px-1 py-1 text-sm font-medium text-ethereal-graphite underline-offset-4 hover:text-ethereal-ink hover:underline focus-ring"
              >
                {t("schedule.manager.rolls.open", "Otwórz")}
              </Link>
            </span>
          </li>
        );
      })}
    </ul>
  );
};
