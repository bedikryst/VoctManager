/**
 * @file ProjectRow.tsx
 * @description One project on the list (`RecordRow`, `voice="work"`): the
 * whole row opens its hub, and its one menu finishes, reopens or deletes it.
 *
 * The title is the concert's name in the work voice. Under it, one byline in
 * catalogue form: the day, the venue, the conductor, each stepping out into a
 * fact column of its own as the row widens. Chips appear only for
 * what departs from the shelf's resting state: a draft among published
 * projects, a published project past its day, changes the cast has not been
 * told about, and a cancellation in the archive. A finished project in the
 * archive says nothing, since the tab already does.
 *
 * The figures stand in the columns the list declares (`PROJECT_COLUMNS`):
 * rehearsals held of planned, the cast ("w obsadzie", since a cast may hold
 * players as well as singers) and the crew, and, in a row of 72 rem, the
 * programme's length. A zero leaves its cell empty: a figure that has nothing
 * to count is not a fact about the project. On a phone the figures are the
 * hub's; the row keeps the title, its chips and the byline.
 * @module features/projects/components/ProjectRow
 */

import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ArchiveRestore, CheckCircle2, MoreHorizontal, Trash2 } from "lucide-react";

import type { Project } from "@/shared/types";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { RecordRow, recordActionClass, type RecordColumn } from "@/shared/ui/composites/RecordList";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";

import { PROJECT_STATUS } from "../constants/projectDomain";
import type { ProjectStatusChange } from "../hooks/useProjectDashboard";
import { projectHubPath } from "../lib/projectHubRoutes";
import { isProjectOverdue } from "../lib/projectListScope";
import { getArtistDisplayName, getLocationLabel } from "../lib/projectPresentation";

/**
 * The day, the venue and the conductor as fact columns, then the programme,
 * rehearsals, cast and crew. The conductor steps out of the byline first and
 * the day last, so what stays in the byline keeps its catalogue order.
 */
export const PROJECT_COLUMNS: readonly RecordColumn[] = [
  { width: "fact", from: "7xl" },
  { width: "fact", from: "5xl" },
  { width: "fact", from: "3xl" },
  { width: "lg", from: "6xl" },
  { width: "lg" },
  { width: "lg" },
  { width: "lg", from: "lg" },
];

/** The heads of `PROJECT_COLUMNS`: the fact columns; the figures name themselves. */
export const projectColumnHeads = (t: TFunction): readonly (string | null)[] => [
  t("projects.columns.day", "Termin"),
  t("projects.columns.venue", "Miejsce"),
  t("projects.columns.conductor", "Dyrygent"),
  null,
  null,
  null,
  null,
];

interface ProjectRowProps {
  readonly project: Project;
  /** Midnight today, read once by the page for every row. */
  readonly todayStart: Date;
  readonly onChangeStatus: (project: Project, next: ProjectStatusChange) => void;
  readonly onDelete: (project: Project) => void;
}

export const ProjectRow = React.memo(function ProjectRow({
  project,
  todayStart,
  onChangeStatus,
  onDelete,
}: ProjectRowProps): React.JSX.Element {
  const { t } = useTranslation();
  // The act runs once the menu has closed and handed focus back to its
  // trigger, so a confirmation opened by it takes focus from the row.
  const chosen = useRef<(() => void) | null>(null);
  const choose = (act: () => void) => () => {
    chosen.current = act;
  };

  const status = project.status || PROJECT_STATUS.DRAFT;

  // Only the overdue project is ink: it waits on a decision (finish it or
  // move its day). A draft and changes not yet announced are states the hub
  // walks through, so they stay neutral.
  const flags: React.ReactNode[] = [];
  if (status === PROJECT_STATUS.DRAFT) {
    flags.push(
      <Badge key="draft" variant="neutral">
        {t("projects.badge_draft", "Szkic")}
      </Badge>,
    );
  }
  if (isProjectOverdue(project, todayStart)) {
    flags.push(
      <Badge key="overdue" variant="ink">
        {t("projects.row.flag_overdue", "Po terminie")}
      </Badge>,
    );
  }
  if (project.has_unannounced_changes) {
    flags.push(
      <Badge key="announce" variant="ink">
        {t("projects.announce.badge", "Do ogłoszenia")}
      </Badge>,
    );
  }
  if (status === PROJECT_STATUS.CANCELLED) {
    flags.push(
      <Badge key="cancelled" variant="neutral">
        {t("projects.row.flag_cancelled", "Odwołany")}
      </Badge>,
    );
  }

  const day = project.date_time
    ? formatLocalizedDate(
        project.date_time,
        { day: "numeric", month: "long", year: "numeric" },
        undefined,
        project.timezone,
      )
    : t("projects.hub.no_date", "Termin nieustalony");

  const rehearsalsTotal = project.rehearsals_total ?? 0;
  const rehearsalsHeld = rehearsalsTotal - (project.rehearsals_upcoming ?? 0);
  const pieces = project.pieces_total ?? 0;
  const cast = project.cast_total ?? 0;
  const crew = project.crew_total ?? 0;

  const meta = [
    day,
    getLocationLabel(project.location),
    getArtistDisplayName(project.conductor, project.conductor_name),
    pieces > 0 ? t("projects.row.pieces", "{{count}} utworów", { count: pieces }) : null,
    rehearsalsTotal > 0
      ? t("projects.row.rehearsals", "{{held}} z {{count}} prób", {
          held: rehearsalsHeld,
          count: rehearsalsTotal,
        })
      : null,
    cast > 0 ? t("projects.row.cast", "{{size}} w obsadzie", { size: cast }) : null,
    crew > 0 ? t("projects.row.crew", "{{size}} w ekipie", { size: crew }) : null,
  ];

  return (
    <RecordRow
      open={{ to: projectHubPath(project.id) }}
      title={project.title}
      voice="work"
      flags={flags.length > 0 ? flags : null}
      meta={meta}
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="icon"
              size="icon"
              className={recordActionClass}
              aria-label={t("projects.row.menu_aria", "Więcej: {{title}}", {
                title: project.title,
              })}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            onCloseAutoFocus={() => {
              const act = chosen.current;
              chosen.current = null;
              act?.();
            }}
          >
            {/* A draft cannot be finished: publishing needs its preview, which
                lives in the hub. A cancelled project stays cancelled. */}
            {status === PROJECT_STATUS.ACTIVE && (
              <DropdownMenuItem
                icon={<CheckCircle2 size={16} />}
                onSelect={choose(() => onChangeStatus(project, PROJECT_STATUS.DONE))}
              >
                {t("projects.actions.mark_done", "Zakończ projekt")}
              </DropdownMenuItem>
            )}
            {status === PROJECT_STATUS.DONE && (
              <DropdownMenuItem
                icon={<ArchiveRestore size={16} />}
                onSelect={choose(() => onChangeStatus(project, PROJECT_STATUS.ACTIVE))}
              >
                {t("projects.row.reopen", "Przywróć do przygotowania")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              destructive
              icon={<Trash2 size={16} />}
              onSelect={choose(() => onDelete(project))}
            >
              {t("projects.row.delete", "Usuń projekt")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  );
});
