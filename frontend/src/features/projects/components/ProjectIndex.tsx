/**
 * @file ProjectIndex.tsx
 * @description A project's index, as a manager reads it in the sheet's
 * column (`ShellSheet`), in the slip that drops from the shelf tab below
 * 1280 px, and at the head of the first page on a phone. In the order the
 * project will be sung:
 *
 * - The title, the first page's entry. It links to the first page and takes
 *   the gold stroke there. It is edited in place through a pencil that shows on
 *   hover and on focus, a target apart from the link, so a click on the title
 *   always goes where it says.
 * - The byline: a chip for a state off the resting one (Szkic, Po terminie,
 *   Zakończony, Odwołany), the day and the hour, then the venue.
 * - `Do ogłoszenia` with its count, while edits the cast has not heard about
 *   wait in the queue: quiet, since it is a pending decision, not a fault, and
 *   here on every page of the project, since an edit on any page can queue one.
 * - The next rehearsal, the column's one alabaster surface.
 * - `Program`, a heading that is itself an entry (the programme's section),
 *   then `Nuty`, the score stand with where the reader stopped
 *   (`StandIndexEntry`), over the pieces in programme order, each an entry
 *   to its page (`projectPiecePath`).
 * - `Przygotowanie`: Próby, Obsada, Ekipa, Budżet, Szczegóły, each with its
 *   size where it has one.
 * @module features/projects/components/ProjectIndex
 */

import React, { Suspense, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pencil } from "lucide-react";

import type { Project, Rehearsal } from "@/shared/types";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { Badge } from "@/shared/ui/primitives/Badge";
import { InlineEditable } from "@/shared/ui/primitives/InlineEditable";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import {
  ShellIndex,
  ShellIndexCard,
  ShellIndexEntry,
  ShellIndexHeading,
  ShellIndexPiece,
  ShellIndexPieces,
  ShellIndexPlace,
} from "@/shared/ui/composites/ShellIndex";

import { useUpdateProject } from "../api/project.queries";
import {
  useProjectCrewAssignments,
  useProjectParticipations,
  useProjectPiecesDictionary,
  useProjectProgram,
  useProjectRehearsals,
} from "../api/project.read.queries";
import { PROJECT_STATUS } from "../constants/projectDomain";
import { isProjectOverdue } from "../lib/projectListScope";
import { getLocationLabel } from "../lib/projectPresentation";
import { StandIndexEntry } from "@/features/materials/stand/StandIndexEntry";

import { projectHubPath, projectPiecePath, projectScorePath, rehearsalPagePath } from "../lib/projectHubRoutes";
import { formatClockDuration } from "../lib/programDuration";

/** The server's column (`Project.title`); it stores no more. */
const TITLE_MAX_LENGTH = 200;

const TITLE_CLASS = "text-[30px] leading-[1.05] tracking-normal text-balance lining-nums cover-wide:text-display-sm";

const DAY_MS = 86_400_000;

/** A rehearsal still counts as next until it has ended. */
const endOf = (rehearsal: Rehearsal): number => {
  const start = new Date(rehearsal.date_time).getTime();
  if (rehearsal.end_date_time) return new Date(rehearsal.end_date_time).getTime();
  return start + (rehearsal.duration_minutes ?? 0) * 60_000;
};

/** Whole calendar days from today to a moment, in the reader's own clock. */
const daysUntil = (value: string): number => {
  const day = new Date(value);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((day.getTime() - today.getTime()) / DAY_MS);
};

const clockOf = (value: string, timeZone?: string): string =>
  formatLocalizedDate(value, { hour: "2-digit", minute: "2-digit" }, undefined, timeZone);

/** "niedziela, 11 października", with the year only when it is not this one. */
export const projectDayLabel = (value: string, timeZone?: string): string =>
  formatLocalizedDate(
    value,
    {
      weekday: "long",
      day: "numeric",
      month: "long",
      ...(new Date(value).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}),
    },
    undefined,
    timeZone,
  );

interface ProjectIndexProps {
  readonly project: Project;
  readonly todayStart: Date;
  /** Edits the cast has not been told about; 0 hides the line. */
  readonly pendingChangeCount: number;
  readonly onAnnounce: () => void;
}

export const ProjectIndex = ({
  project,
  todayStart,
  pendingChangeCount,
  onAnnounce,
}: ProjectIndexProps): React.JSX.Element => {
  const { t } = useTranslation();

  return (
    <ShellIndex label={t("projects.index.label", "Spis projektu")}>
      <ProjectIndexTitle project={project} />
      <ProjectIndexByline project={project} todayStart={todayStart} />

      {pendingChangeCount > 0 && (
        <button
          type="button"
          onClick={onAnnounce}
          aria-haspopup="dialog"
          aria-label={t("projects.announce.pill_aria", {
            count: pendingChangeCount,
            defaultValue: "Do ogłoszenia: {{count}} zmian",
          })}
          className="-mt-2 mb-5 inline-flex items-center gap-2 self-start rounded-chip text-ethereal-graphite outline-none transition-colors hover:text-ethereal-ink focus-ring"
        >
          <Text as="span" size="base" weight="medium" color="inherit">
            {t("projects.announce.pill", "Do ogłoszenia")}
          </Text>
          <Text
            as="span"
            size="sm"
            weight="semibold"
            color="inherit"
            className="rounded-chip bg-ethereal-ink/8 px-1.5 tabular-nums"
          >
            {pendingChangeCount}
          </Text>
        </button>
      )}

      {/* The relations stream in after the head: the title and the byline are
          the project's own, and the hub has already asked for the rest. */}
      <Suspense fallback={null}>
        <ProjectIndexBody project={project} />
      </Suspense>
    </ShellIndex>
  );
};

const ProjectIndexTitle = ({ project }: { readonly project: Project }): React.JSX.Element => {
  const { t } = useTranslation();
  const updateProject = useUpdateProject();
  const [isEditing, setEditing] = useState(false);
  const titleLabel = t("projects.hub.title_label", "Tytuł projektu");

  if (isEditing) {
    return (
      <Heading as="h2" size={null} aria-label={project.title} className="mb-2.5">
        <InlineEditable
          key={project.id}
          value={project.title}
          autoEdit
          onExit={() => setEditing(false)}
          onSave={(next) => updateProject.mutateAsync({ id: String(project.id), data: { title: next } })}
          validate={(next) => {
            if (!next) return t("projects.hub.title_required", "Tytuł jest wymagany.");
            return next.length > TITLE_MAX_LENGTH
              ? t("projects.hub.title_too_long", "Tytuł może mieć najwyżej {{max}} znaków.", {
                  max: TITLE_MAX_LENGTH,
                })
              : null;
          }}
          ariaLabel={titleLabel}
          variant="headline"
          className={TITLE_CLASS}
        />
      </Heading>
    );
  }

  return (
    <Heading as="h2" size={null} weight="medium" color="default" className={`group/title mb-2.5 ${TITLE_CLASS}`}>
      <ShellIndexEntry to={projectHubPath(project.id)} end className="inline">
        {project.title}
      </ShellIndexEntry>
      <button
        type="button"
        onClick={() => setEditing(true)}
        aria-label={t("projects.index.edit_title", "Zmień tytuł")}
        className="ml-2 inline-flex size-8 -translate-y-1 items-center justify-center rounded-control align-middle text-ethereal-graphite/60 opacity-0 outline-none transition-opacity duration-200 hover:text-ethereal-ink focus-visible:opacity-100 focus-ring group-hover/title:opacity-100"
      >
        <Pencil size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </Heading>
  );
};

const ProjectIndexByline = ({
  project,
  todayStart,
}: {
  readonly project: Project;
  readonly todayStart: Date;
}): React.JSX.Element => {
  const { t } = useTranslation();
  const status = project.status || PROJECT_STATUS.DRAFT;
  const place = getLocationLabel(project.location);
  const day = project.date_time
    ? `${projectDayLabel(project.date_time, project.timezone)}, ${clockOf(project.date_time, project.timezone)}`
    : t("projects.hub.no_date", "Termin nieustalony");

  const chip =
    status === PROJECT_STATUS.DRAFT
      ? { variant: "outline" as const, label: t("projects.badge_draft", "Szkic") }
      : status === PROJECT_STATUS.DONE
        ? { variant: "success" as const, label: t("projects.hub.flag_done", "Zakończony") }
        : status === PROJECT_STATUS.CANCELLED
          ? { variant: "neutral" as const, label: t("projects.row.flag_cancelled", "Odwołany") }
          : isProjectOverdue(project, todayStart)
            ? { variant: "ink" as const, label: t("projects.row.flag_overdue", "Po terminie") }
            : null;

  return (
    <Text as="p" size={null} weight="medium" color="graphite" className="mb-5 text-[14.5px] leading-[1.45]">
      {chip && (
        <Badge variant={chip.variant} className="mr-2 align-[1px]">
          {chip.label}
        </Badge>
      )}
      {day}
      {place && (
        <>
          <br />
          {place}
        </>
      )}
    </Text>
  );
};

const ProjectIndexBody = ({ project }: { readonly project: Project }): React.JSX.Element => {
  const { t } = useTranslation();
  const id = String(project.id);
  const { data: rehearsals } = useProjectRehearsals(id);
  const { data: participations } = useProjectParticipations(id);
  const { data: crew } = useProjectCrewAssignments(id);
  const { data: program } = useProjectProgram(id);
  const { data: pieces } = useProjectPiecesDictionary();

  const ordered = useMemo(
    () => [...rehearsals].sort((a, b) => a.date_time.localeCompare(b.date_time)),
    [rehearsals],
  );
  const nextIndex = ordered.findIndex((rehearsal) => endOf(rehearsal) >= Date.now());
  const next = nextIndex >= 0 ? ordered[nextIndex] : null;

  // Numbered as the programme prints them: the encores carry a word, and
  // the count of the pieces sung before them goes on past them.
  const programme = useMemo(() => {
    let sung = 0;
    return [...program]
      .sort((a, b) => a.order - b.order)
      .map((item) => {
        if (!item.is_encore) sung += 1;
        const piece = pieces.find((candidate) => String(candidate.id) === String(item.piece));
        const composer = piece?.composer;
        return {
          item,
          number: item.is_encore ? null : sung,
          composer: composer ? composer.full_name || [composer.first_name, composer.last_name].filter(Boolean).join(" ") : "",
          duration: formatClockDuration(piece?.estimated_duration),
        };
      });
  }, [program, pieces]);

  // The ensemble on stage: the conductor's own seat and a declined one are
  // not part of it.
  const castSize = participations.filter(
    (part) => part.artist_voice_type !== "DIR" && part.status !== "DEC",
  ).length;

  return (
    <>
      {next && (
        <ShellIndexCard
          to={rehearsalPagePath({ projectId: id, rehearsalId: next.id, as: "manager" })}
          label={nextRehearsalLabel(t, next, nextIndex + 1, ordered.length)}
          line={
            daysUntil(next.date_time) === 0
              ? [clockOf(next.date_time, next.timezone), next.end_date_time && clockOf(next.end_date_time, next.timezone)]
                  .filter(Boolean)
                  .join("–")
              : `${projectDayLabel(next.date_time, next.timezone)}, ${clockOf(next.date_time, next.timezone)}`
          }
          detail={getLocationLabel(next.location) ?? undefined}
        />
      )}

      <ShellIndexHeading to={projectHubPath(id, "program")}>
        {t("projects.editor.tabs.program", "Program")}
      </ShellIndexHeading>
      {programme.length > 0 && project.status !== PROJECT_STATUS.DONE && (
        <StandIndexEntry
          projectId={id}
          to={projectScorePath({ projectId: id, as: "manager" })}
          titleOf={(pieceId) => programme.find(({ item }) => String(item.piece) === pieceId)?.item.piece_title ?? null}
        />
      )}
      {programme.length > 0 ? (
        <ShellIndexPieces label={t("projects.index.programme_aria", "Utwory w programie")}>
          {programme.map(({ item, number, composer, duration }) => (
            <ShellIndexPiece
              key={item.id}
              to={projectPiecePath(id, item.piece)}
              number={number === null ? t("projects.index.encore", "bis") : String(number)}
              title={item.piece_title ?? ""}
              composer={composer || undefined}
              duration={duration ?? undefined}
            />
          ))}
        </ShellIndexPieces>
      ) : (
        <Text as="p" size="base" color="muted" className="mb-5.5">
          {t("projects.index.empty_program", "Program nie ma jeszcze utworów.")}
        </Text>
      )}

      <ShellIndexHeading>{t("projects.index.preparation", "Przygotowanie")}</ShellIndexHeading>
      <ShellIndexPlace
        to={projectHubPath(id, "rehearsals")}
        label={t("projects.editor.tabs.rehearsals", "Próby")}
        count={rehearsals.length}
      />
      <ShellIndexPlace to={projectHubPath(id, "cast")} label={t("projects.editor.tabs.cast", "Obsada")} count={castSize} />
      <ShellIndexPlace
        to={projectHubPath(id, "crew")}
        label={t("projects.editor.tabs.crew", "Ekipa")}
        count={crew.length}
      />
      <ShellIndexPlace to={projectHubPath(id, "budget")} label={t("projects.editor.tabs.budget", "Budżet")} />
      <ShellIndexPlace to={projectHubPath(id, "details")} label={t("projects.editor.tabs.details", "Szczegóły")} />
    </>
  );
};

const nextRehearsalLabel = (
  t: ReturnType<typeof useTranslation>["t"],
  rehearsal: Rehearsal,
  n: number,
  total: number,
): string => {
  const days = daysUntil(rehearsal.date_time);
  if (days <= 0) return t("projects.index.next.today", "Dziś, próba {{n}} z {{total}}", { n, total });
  if (days === 1) return t("projects.index.next.tomorrow", "Jutro, próba {{n}} z {{total}}", { n, total });
  return t("projects.index.next.later", "Za {{days}} dni, próba {{n}} z {{total}}", { days, n, total });
};
