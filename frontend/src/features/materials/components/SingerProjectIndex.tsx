/**
 * @file SingerProjectIndex.tsx
 * @description A project's index as a singer reads it: the title (the first
 * page's entry), the day, the hour and the venue, the concert day's plan as an
 * entry of its own (`Plan dnia`, its page `SingerDayPage`), then the programme:
 * `Nuty`, the score stand with where the reader stopped (`StandIndexEntry`),
 * and the pieces in the order they will be sung, each an entry to its page. A singer's
 * index stops there: the preparation (cast, crew, budget) is the office's.
 *
 * It carries no next-rehearsal card, unlike a manager's. A singer's first page
 * is that rehearsal (`SingerNextRehearsal`), so the card would repeat the page
 * beside it; and the index stands while the pages turn, so a card shown only
 * beside the piece pages would move the programme under the travelling stroke.
 * @module features/materials/components/SingerProjectIndex
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import {
  ShellIndex,
  ShellIndexEntry,
  ShellIndexHeading,
  ShellIndexPiece,
  ShellIndexPieces,
  ShellIndexPlace,
} from "@/shared/ui/composites/ShellIndex";

import { formatClockDuration } from "@/features/projects/lib/programDuration";
import type { MaterialsDashboardItem } from "../types/materials.dto";
import { materialsDayPath, materialsPiecePath, materialsProjectPath, materialsStandPath } from "../lib/materialsViews";
import { StandIndexEntry } from "../stand/StandIndexEntry";

interface SingerProjectIndexProps {
  readonly entry: MaterialsDashboardItem;
}

export const SingerProjectIndex = ({ entry }: SingerProjectIndexProps): React.JSX.Element => {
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
      <Text as="p" size={null} weight="medium" color="graphite" className="mb-2 text-[14.5px] leading-[1.45]">
        {day}, {hour}
        {project.location && (
          <>
            <br />
            {project.location.name}
          </>
        )}
      </Text>
      <div className="mb-5">
        <ShellIndexPlace to={materialsDayPath(project.id)} label={t("materials.day.index_entry", "Plan dnia")} />
      </div>

      <ShellIndexHeading>{t("projects.editor.tabs.program", "Program")}</ShellIndexHeading>
      {programme.length > 0 && project.status !== "DONE" && (
        <StandIndexEntry
          projectId={project.id}
          to={materialsStandPath(project.id)}
          titleOf={(pieceId) => programme.find(({ item }) => item.piece.id === pieceId)?.item.piece.title ?? null}
        />
      )}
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
