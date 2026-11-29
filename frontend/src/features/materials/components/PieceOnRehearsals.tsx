/**
 * @file PieceOnRehearsals.tsx
 * @description A piece page's "Na próbach": every rehearsal of the project
 * whose plan takes this piece, in date order, each a link to that evening.
 * A row reads the day ("Dziś", "Jutro", the date), the row's clock, and what
 * became of it once the evening is over (przerobiony, pominięty).
 *
 * The two readers are told different things, as the plan's contract says: a
 * manager sees every clock and the conductor's minutes; a singer sees only the
 * clocks the conductor anchored, never the budget, and only the rehearsals
 * they are called to (their schedule already holds no others).
 * @module features/materials/components/PieceOnRehearsals
 */

import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

import type { RehearsalPlanItem } from "@/shared/types";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { Text } from "@/shared/ui/primitives/typography";

const DAY_MS = 86_400_000;

const daysUntil = (value: string): number => {
  const day = new Date(value);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((day.getTime() - today.getTime()) / DAY_MS);
};

/** What both readers' rehearsals share; the plan is the evening's own. */
export interface PieceRehearsal {
  readonly id: string | number;
  readonly date_time: string;
  readonly timezone?: string | null;
  readonly plan?: readonly RehearsalPlanItem[] | null;
}

interface PieceOnRehearsalsProps {
  readonly pieceId: string;
  readonly rehearsals: readonly PieceRehearsal[];
  readonly hrefOf: (rehearsalId: string) => string;
  /** The manager's reading: every clock, and the minutes the conductor gave it. */
  readonly asManager: boolean;
}

export const PieceOnRehearsals = ({
  pieceId,
  rehearsals,
  hrefOf,
  asManager,
}: PieceOnRehearsalsProps): React.JSX.Element => {
  const { t } = useTranslation();

  const rows = useMemo(
    () =>
      rehearsals
        .flatMap((rehearsal) =>
          (rehearsal.plan ?? [])
            .filter((row) => row.piece !== null && String(row.piece) === pieceId)
            .map((row) => ({ rehearsal, row })),
        )
        .sort(
          (a, b) =>
            a.rehearsal.date_time.localeCompare(b.rehearsal.date_time) || a.row.position - b.row.position,
        ),
    [rehearsals, pieceId],
  );

  if (rows.length === 0) {
    return (
      <Text as="p" size="md" color="graphite">
        {t("materials.piece_page.rehearsals_none", "Żadna próba nie ma go jeszcze w planie.")}
      </Text>
    );
  }

  return (
    <ul className="flex flex-col border-t border-hairline">
      {rows.map(({ rehearsal, row }) => {
        const zone = rehearsal.timezone ?? undefined;
        const days = daysUntil(rehearsal.date_time);
        const day =
          days === 0
            ? t("materials.piece_page.rehearsal_today", "Dziś")
            : days === 1
              ? t("materials.piece_page.rehearsal_tomorrow", "Jutro")
              : formatLocalizedDate(rehearsal.date_time, { weekday: "long", day: "numeric", month: "long" }, undefined, zone);
        const clock = row.clock && (asManager || !row.clock_derived) ? row.clock : null;
        const minutes =
          asManager && row.minutes
            ? t("materials.piece_page.duration_min", "{{count}} min", { count: row.minutes })
            : null;
        const fate =
          row.done === true
            ? t("materials.piece_page.rehearsal_done", "przerobiony")
            : row.done === false
              ? t("materials.piece_page.rehearsal_skipped", "pominięty")
              : row.is_reserve
                ? t("materials.piece_page.rehearsal_reserve", "jeśli starczy czasu")
                : null;

        return (
          <li key={row.id}>
            <Link
              to={hrefOf(String(rehearsal.id))}
              className="flex items-baseline justify-between gap-4 rounded-sm border-b border-hairline py-2.5 text-ethereal-graphite outline-none transition-colors duration-200 hover:text-ethereal-ink focus-ring"
            >
              <Text as="span" size="base" weight="medium" color="inherit" className="first-letter:uppercase">
                {clock ? `${day}, ${clock}` : day}
                {minutes && (
                  <Text as="span" size="base" color="muted">
                    {" · "}
                    {minutes}
                  </Text>
                )}
              </Text>
              {fate && (
                <Text as="span" size="sm" color="muted" className="shrink-0">
                  {fate}
                </Text>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
};
