/**
 * @file SingerProjectIndex.tsx
 * @description A project's index as a singer reads it: the title (the first
 * page's entry), the day, the hour and the venue, their next rehearsal of it
 * as the column's one alabaster surface, and the programme in the order it
 * will be sung, each piece an entry to its page. A singer's index stops
 * there: the preparation (cast, crew, budget) is the office's.
 * @module features/materials/components/SingerProjectIndex
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import {
  ShellIndex,
  ShellIndexCard,
  ShellIndexEntry,
  ShellIndexHeading,
  ShellIndexPiece,
  ShellIndexPieces,
} from "@/shared/ui/composites/ShellIndex";

import type { ScheduleDashboardRehearsalItem } from "@/features/schedule/types/schedule.dto";
import { formatClockDuration } from "@/features/projects/lib/programDuration";
import type { MaterialsDashboardItem } from "../types/materials.dto";
import { materialsPiecePath, materialsProjectPath } from "../lib/materialsViews";

const DAY_MS = 86_400_000;

const daysUntil = (value: string): number => {
  const day = new Date(value);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((day.getTime() - today.getTime()) / DAY_MS);
};

interface SingerProjectIndexProps {
  readonly entry: MaterialsDashboardItem;
  readonly next: ScheduleDashboardRehearsalItem | null;
}

export const SingerProjectIndex = ({ entry, next }: SingerProjectIndexProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { project } = entry;
  const zone = project.location?.timezone;
  const day = formatLocalizedDate(
    project.date_time,
    { weekday: "long", day: "numeric", month: "long" },
    undefined,
    zone,
  );
  const hour = formatLocalizedDate(project.date_time, { hour: "2-digit", minute: "2-digit" }, undefined, zone);

  let sung = 0;
  const programme = [...entry.program]
    .sort((a, b) => a.order - b.order)
    .map((item) => {
      if (!item.is_encore) sung += 1;
      return { item, number: item.is_encore ? null : sung };
    });

  return (
    <ShellIndex label={t("projects.index.label", "Spis projektu")}>
      <Heading
        as="h2"
        size={null}
        weight="medium"
        color="default"
        className="mb-2.5 text-[30px] leading-[1.05] tracking-normal text-balance lining-nums cover-wide:text-[34px]"
      >
        <ShellIndexEntry to={materialsProjectPath(project.id)} end className="inline">
          {project.title}
        </ShellIndexEntry>
      </Heading>
      <Text as="p" size={null} weight="medium" color="graphite" className="mb-5 text-[14.5px] leading-[1.45]">
        {day}, {hour}
        {project.location && (
          <>
            <br />
            {project.location.name}
          </>
        )}
      </Text>

      {next && <NextRehearsalCard next={next} />}

      <ShellIndexHeading>{t("projects.editor.tabs.program", "Program")}</ShellIndexHeading>
      {programme.length > 0 ? (
        <ShellIndexPieces label={t("projects.index.programme_aria", "Utwory w programie")}>
          {programme.map(({ item, number }) => (
            <ShellIndexPiece
              key={item.piece.id}
              to={materialsPiecePath(project.id, item.piece.id)}
              number={number === null ? t("projects.index.encore", "bis") : String(number)}
              title={item.piece.title}
              composer={item.piece.composer?.full_name || undefined}
              duration={formatClockDuration(item.piece.estimated_duration) ?? undefined}
            />
          ))}
        </ShellIndexPieces>
      ) : (
        <Text as="p" size="base" color="muted">
          {t("materials.project.empty_program", "Program jeszcze się układa.")}
        </Text>
      )}
    </ShellIndex>
  );
};

const NextRehearsalCard = ({ next }: { readonly next: ScheduleDashboardRehearsalItem }): React.JSX.Element => {
  const { t } = useTranslation();
  const { rehearsal } = next;
  const zone = rehearsal.timezone;
  const clock = (value: string): string =>
    formatLocalizedDate(value, { hour: "2-digit", minute: "2-digit" }, undefined, zone);
  const days = daysUntil(rehearsal.date_time);
  const label =
    days <= 0
      ? t("materials.project.next.today", "Dziś")
      : days === 1
        ? t("materials.project.next.tomorrow", "Jutro")
        : t("materials.project.next.later", "Za {{days}} dni", { days });
  const hours = [clock(rehearsal.date_time), rehearsal.end_date_time ? clock(rehearsal.end_date_time) : null]
    .filter(Boolean)
    .join("–");
  const line =
    days <= 0
      ? t("materials.project.next.hours", "Próba {{hours}}", { hours })
      : `${formatLocalizedDate(rehearsal.date_time, { weekday: "long", day: "numeric", month: "long" }, undefined, zone)}, ${clock(rehearsal.date_time)}`;

  return (
    <ShellIndexCard
      to={`/panel/schedule/rehearsal/${rehearsal.id}`}
      label={label}
      line={line}
      detail={rehearsal.location?.name}
    />
  );
};
