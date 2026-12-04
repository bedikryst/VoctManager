/**
 * @file ProjectFirstPage.tsx
 * @description A project's first page, the hub's index route. The index
 * column already carries the title, the byline and the next rehearsal, so the
 * page does not repeat them. Top to bottom:
 *
 * - One line of state: the days to the event, set large, then the rehearsals
 *   held and the cast that has confirmed, each as "n z m". A countdown is a
 *   measurement, so nothing on the line is gold.
 * - Beside it, "Dokumenty" (the concert's PDFs and data exports) and the "⋯"
 *   menu with the acts the gold button is not offering: finishing before the
 *   day, reopening a finished project, deleting. Below `md`, "Dokumenty" folds
 *   into the menu.
 * - The state's gold action, and only when the state asks for one:
 *   "Opublikuj projekt" on a draft, "Zakończ projekt" once a published
 *   project's day has passed.
 * - "Wymaga uwagi", the one list of open work (`ProjectAttentionList`).
 * @module features/projects/ProjectFirstPage
 */

import React, { useMemo } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlignLeft,
  ArchiveRestore,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Download,
  FileText,
  MoreHorizontal,
  Music2,
  Trash2,
} from "lucide-react";

import type { Project } from "@/shared/types";
import { useMediaQuery } from "@/shared/lib/dom/useMediaQuery";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { Button } from "@/shared/ui/primitives/Button";
import { Metric, Text } from "@/shared/ui/primitives/typography";

import type { ProjectHubActions, ProjectHubContext } from "./ProjectHubLayout";
import { useProjectParticipations, useProjectRehearsals } from "./api/project.read.queries";
import { PROJECT_EVENT_KIND, PROJECT_STATUS } from "./constants/projectDomain";
import { isProjectOverdue } from "./lib/projectListScope";
import { isPastProjectDate } from "./lib/projectPresentation";
import { ProjectAttentionList } from "./components/ProjectAttentionList";
import { projectHubPath } from "./lib/projectHubRoutes";

const DAY_MS = 86_400_000;

/** The figure beside a label, in the serif's lining figures. */
const Figure = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
  <Metric as="span" size={null} weight="medium" color="default" className="mr-1.5 text-[26px] leading-none">
    {children}
  </Metric>
);

const ProjectStateLine = ({ project }: { readonly project: Project }): React.JSX.Element => {
  const { t } = useTranslation();
  const id = String(project.id);
  const { data: rehearsals } = useProjectRehearsals(id);
  const { data: participations } = useProjectParticipations(id);

  const days = useMemo<number | null>(() => {
    if (!project.date_time) return null;
    const day = new Date(project.date_time);
    if (Number.isNaN(day.getTime())) return null;
    day.setHours(0, 0, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((day.getTime() - today.getTime()) / DAY_MS);
  }, [project.date_time]);

  const kind = project.event_kind ?? PROJECT_EVENT_KIND.CONCERT;
  const held = rehearsals.filter((rehearsal) => isPastProjectDate(rehearsal.date_time)).length;
  // The ensemble on stage: the conductor's own seat and a declined one are
  // not part of it.
  const cast = participations.filter((part) => part.artist_voice_type !== "DIR" && part.status !== "DEC");
  const confirmed = cast.filter((part) => part.status === "CON").length;

  return (
    <div className="flex flex-wrap items-baseline gap-x-6.5 gap-y-1.5 text-ethereal-graphite">
      {days !== null && days > 0 && (
        <Text as="span" size={null} color="inherit" className="font-serif text-[22px] italic leading-none">
          <Metric as="span" size={null} weight="medium" color="default" className="mr-1.5 text-display-lg not-italic leading-none cover-wide:text-display-xl">
            {days}
          </Metric>
          {t("projects.first.days", { count: days, defaultValue: "dni" })}{" "}
          {t(`projects.first.until.${kind}`, "do koncertu")}
        </Text>
      )}
      {days === 0 && (
        <Text as="span" size={null} color="default" className="font-serif text-display-sm italic leading-none">
          {t(`projects.first.day_of.${kind}`, "Dzień koncertu")}
        </Text>
      )}
      {rehearsals.length > 0 && (
        <Text as="span" size={null} color="inherit" className="text-[17px] leading-[1.3]">
          {t("projects.first.rehearsals", "próby")}{" "}
          <Figure>
            {t("projects.first.of", "{{done}} z {{total}}", { done: held, total: rehearsals.length })}
          </Figure>
        </Text>
      )}
      {cast.length > 0 && (
        <Text as="span" size={null} color="inherit" className="text-[17px] leading-[1.3]">
          {t("projects.first.cast", "obsada")}{" "}
          <Figure>{t("projects.first.of", "{{done}} z {{total}}", { done: confirmed, total: cast.length })}</Figure>
        </Text>
      )}
    </div>
  );
};

const ProjectFirstPageMenus = ({
  project,
  actions,
}: {
  readonly project: Project;
  readonly actions: ProjectHubActions;
}): React.JSX.Element => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isWide = useMediaQuery("(min-width: 768px)");
  const status = project.status || PROJECT_STATUS.DRAFT;
  const isOverdue = isProjectOverdue(project, actions.todayStart);
  // A draft cannot be finished (publishing needs its preview) and a cancelled
  // project stays cancelled, as on the list's row.
  const offersFinish = status === PROJECT_STATUS.ACTIVE && !isOverdue;
  const offersReopen = status === PROJECT_STATUS.DONE;

  const documentItems = (
    <>
      <DropdownMenuLabel>{t("projects.exports.documents_group", "Dokumenty (PDF)")}</DropdownMenuLabel>
      <DropdownMenuItem
        icon={<ClipboardList size={15} aria-hidden="true" />}
        description={t("projects.exports.day_card_desc", "Przebieg dnia dla realizacji — na miejscu, przy scenie.")}
        onSelect={() => actions.openDocument("day-card")}
      >
        {t("projects.exports.day_card", "Karta dnia")}
      </DropdownMenuItem>
      {actions.isViewerConductor && (
        <DropdownMenuItem
          icon={<Music2 size={15} aria-hidden="true" />}
          description={t(
            "projects.exports.conductor_sheet_desc",
            "Twój egzemplarz z pulpitu: repertuar, obsada, kto daje ton.",
          )}
          onSelect={() => actions.openDocument("conductor-sheet")}
        >
          {t("projects.exports.conductor_sheet", "Karta dyrygenta")}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        icon={<FileText size={15} aria-hidden="true" />}
        description={t("projects.exports.call_sheet_desc", "Pełny stan przygotowań: braki, obsada, kontakty.")}
        onSelect={() => actions.openDocument("report")}
      >
        {t("projects.exports.call_sheet", "Raport produkcji")}
      </DropdownMenuItem>
      {project.score_pdf && (
        <DropdownMenuItem
          icon={<BookOpen size={15} aria-hidden="true" />}
          description={t("projects.exports.score_book_desc", "Egzemplarze do podglądu i pobrania.")}
          onSelect={() => navigate(projectHubPath(project.id, "score"))}
        >
          {t("projects.exports.score_book", "Książka nutowa")}
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuLabel>{t("projects.exports.data_group", "Dane do wysyłki")}</DropdownMenuLabel>
      <DropdownMenuItem
        icon={<Download size={15} aria-hidden="true" />}
        description={t("projects.exports.zaiks_desc", "Wykaz utworów do raportu ZAiKS.")}
        onSelect={() => actions.exportData("zaiks")}
      >
        {t("projects.exports.zaiks", "ZAiKS (CSV)")}
      </DropdownMenuItem>
      <DropdownMenuItem
        icon={<AlignLeft size={15} aria-hidden="true" />}
        description={t("projects.exports.dtp_desc", "Skład zespołu do programu wydarzenia.")}
        onSelect={() => actions.exportData("dtp")}
      >
        {t("projects.exports.dtp", "Notka do DTP")}
      </DropdownMenuItem>
    </>
  );

  return (
    <div className="flex shrink-0 items-center gap-2">
      {isWide && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              casing="sentence"
              className="h-10 py-0"
              isLoading={actions.isDownloading}
              rightIcon={<ChevronDown size={14} aria-hidden="true" />}
            >
              {t("projects.exports.menu", "Dokumenty")}
            </Button>
          </DropdownMenuTrigger>
          {/* Grouped by what the entry is, each PDF once, its second line
              saying who the document is written for. */}
          <DropdownMenuContent align="end">{documentItems}</DropdownMenuContent>
        </DropdownMenu>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="icon"
            size="icon"
            isLoading={!isWide && actions.isDownloading}
            aria-label={t("projects.hub.more_actions", "Więcej akcji")}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!isWide && (
            <>
              {documentItems}
              <DropdownMenuSeparator />
            </>
          )}
          {offersFinish && (
            <DropdownMenuItem
              icon={<CheckCircle2 size={15} aria-hidden="true" />}
              onSelect={() => actions.changeStatus(PROJECT_STATUS.DONE)}
            >
              {t("projects.actions.mark_done", "Zakończ projekt")}
            </DropdownMenuItem>
          )}
          {offersReopen && (
            <DropdownMenuItem
              icon={<ArchiveRestore size={15} aria-hidden="true" />}
              onSelect={() => actions.changeStatus(PROJECT_STATUS.ACTIVE)}
            >
              {t("projects.row.reopen", "Przywróć do przygotowania")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem destructive icon={<Trash2 size={15} aria-hidden="true" />} onSelect={actions.remove}>
            {t("projects.actions.delete_project", "Usuń projekt")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};

export default function ProjectFirstPage(): React.JSX.Element {
  const { t } = useTranslation();
  const { project, actions } = useOutletContext<ProjectHubContext>();
  const status = project.status || PROJECT_STATUS.DRAFT;
  const isOverdue = isProjectOverdue(project, actions.todayStart);

  return (
    <div className="flex flex-col">
      <div className="mb-7.5 flex max-w-205 items-start justify-between gap-6">
        <ProjectStateLine project={project} />
        <ProjectFirstPageMenus project={project} actions={actions} />
      </div>

      {(status === PROJECT_STATUS.DRAFT || isOverdue) && (
        <div className="-mt-2 mb-8.5 flex">
          {status === PROJECT_STATUS.DRAFT ? (
            <Button variant="primary" casing="sentence" className="h-11 md:h-10 md:py-0" onClick={actions.publish}>
              {t("projects.actions.publish", "Opublikuj projekt")}
            </Button>
          ) : (
            <Button
              variant="primary"
              casing="sentence"
              className="h-11 md:h-10 md:py-0"
              onClick={() => actions.changeStatus(PROJECT_STATUS.DONE)}
            >
              {t("projects.actions.mark_done", "Zakończ projekt")}
            </Button>
          )}
        </div>
      )}

      <ProjectAttentionList project={project} declinedWithSeats={actions.declinedWithSeats} />
    </div>
  );
}
