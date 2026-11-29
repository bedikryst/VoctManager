/**
 * @file ProjectHubHeader.tsx
 * @description The project hub's header, standing on the desk above the
 * hub's sheet as a list's title does. Top to bottom:
 *
 * - "← Projekty" in sentence case (back to the list as it was left,
 *   `projectListPath()`), and on the same row the project's actions.
 * - The title, editable in place, at the page title's size; it wraps and is
 *   never cut. The Szczegóły form leaves the title to it.
 * - One byline of facts joined by commas (the day, the hour, the venue, the
 *   conductor), then a chip only for a state off the resting one: Szkic, Po
 *   terminie, Zakończony, Odwołany. A project in preparation says nothing.
 * - A draft's one-line reminder that nothing has reached the cast, and the
 *   seats left open by someone who declined after being cast.
 *
 * Gold goes to the act the project's state asks for next, and only then:
 * "Opublikuj projekt" on a draft, "Zakończ projekt" once a published
 * project's day has passed. Otherwise finishing waits in the "⋯" menu, so a
 * glance at the header two weeks before the concert does not offer to close
 * it. "Do ogłoszenia" carries its count and keeps its label on a phone; it is
 * quiet, since an edit the cast has not heard about is a pending decision,
 * not a fault. Below `md` "Dokumenty" folds into the "⋯" menu.
 * @module features/projects/components/ProjectHubHeader
 */

import React from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  AlignLeft,
  ArchiveRestore,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Download,
  FileText,
  MoreHorizontal,
  Music2,
  Trash2,
  UserX,
} from "lucide-react";

import type { Project } from "@/shared/types";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { useMediaQuery } from "@/shared/lib/dom/useMediaQuery";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import { InlineEditable } from "@/shared/ui/primitives/InlineEditable";
import { Heading, PAGE_TITLE_SIZE, Text } from "@/shared/ui/primitives/typography";

import { useUpdateProject } from "../api/project.queries";
import { PROJECT_STATUS } from "../constants/projectDomain";
import type { ProjectStatusChange } from "../hooks/useProjectDashboard";
import { projectListPath, isProjectOverdue } from "../lib/projectListScope";
import { getArtistDisplayName, getLocationLabel } from "../lib/projectPresentation";

/** The server's column (`Project.title`); it stores no more. */
const TITLE_MAX_LENGTH = 200;

/** The header's buttons: 44 px on touch, the list toolbar's 40 px from `md`. */
const ACTION_CLASS = "h-11 md:h-10 md:py-0";

export type ProjectHubDocument = "day-card" | "conductor-sheet" | "report" | "score";

export type ProjectHubDataExport = "zaiks" | "dtp";

interface ProjectHubHeaderProps {
  readonly project: Project;
  /** Midnight today: a published project whose day ended before it is past its date. */
  readonly todayStart: Date;
  /** Changes the cast has not been told about; 0 hides the button. */
  readonly pendingChangeCount: number;
  /** Who declined after being cast, leaving seats open in the divisi. */
  readonly declinedWithSeats: readonly string[];
  /** Only the project's own conductor is offered their sheet. */
  readonly isViewerConductor: boolean;
  readonly isDownloading: boolean;
  readonly onAnnounce: () => void;
  readonly onPublish: () => void;
  readonly onChangeStatus: (next: ProjectStatusChange) => void;
  readonly onDelete: () => void;
  readonly onOpenDocument: (document: ProjectHubDocument) => void;
  readonly onExportData: (kind: ProjectHubDataExport) => void;
}

export const ProjectHubHeader = ({
  project,
  todayStart,
  pendingChangeCount,
  declinedWithSeats,
  isViewerConductor,
  isDownloading,
  onAnnounce,
  onPublish,
  onChangeStatus,
  onDelete,
  onOpenDocument,
  onExportData,
}: ProjectHubHeaderProps): React.JSX.Element => {
  const { t } = useTranslation();
  const updateProject = useUpdateProject();
  const isWide = useMediaQuery("(min-width: 768px)");

  const status = project.status || PROJECT_STATUS.DRAFT;
  const isDraft = status === PROJECT_STATUS.DRAFT;
  const isOverdue = isProjectOverdue(project, todayStart);
  const titleLabel = t("projects.hub.title_label", "Tytuł projektu");

  const day = project.date_time
    ? [
        formatLocalizedDate(
          project.date_time,
          { weekday: "long", day: "numeric", month: "long", year: "numeric" },
          undefined,
          project.timezone,
        ),
        formatLocalizedDate(
          project.date_time,
          { hour: "2-digit", minute: "2-digit" },
          undefined,
          project.timezone,
        ),
      ].join(", ")
    : t("projects.hub.no_date", "Termin nieustalony");

  const byline = [
    day,
    getLocationLabel(project.location),
    getArtistDisplayName(project.conductor, project.conductor_name),
  ]
    .filter(Boolean)
    .join(", ");

  const flags: React.ReactNode[] = [];
  if (isDraft) {
    flags.push(
      <Badge key="draft" variant="outline" casing="natural">
        {t("projects.badge_draft", "Szkic")}
      </Badge>,
    );
  }
  if (isOverdue) {
    flags.push(
      <Badge key="overdue" variant="ink" casing="natural">
        {t("projects.row.flag_overdue", "Po terminie")}
      </Badge>,
    );
  }
  if (status === PROJECT_STATUS.DONE) {
    flags.push(
      <Badge key="done" variant="success" casing="natural">
        {t("projects.hub.flag_done", "Zakończony")}
      </Badge>,
    );
  }
  if (status === PROJECT_STATUS.CANCELLED) {
    flags.push(
      <Badge key="cancelled" variant="neutral" casing="natural">
        {t("projects.row.flag_cancelled", "Odwołany")}
      </Badge>,
    );
  }

  const documentItems = (
    <>
      <DropdownMenuLabel>{t("projects.exports.documents_group", "Dokumenty (PDF)")}</DropdownMenuLabel>
      <DropdownMenuItem
        icon={<ClipboardList size={15} aria-hidden="true" />}
        description={t(
          "projects.exports.day_card_desc",
          "Przebieg dnia dla realizacji — na miejscu, przy scenie.",
        )}
        onSelect={() => onOpenDocument("day-card")}
      >
        {t("projects.exports.day_card", "Karta dnia")}
      </DropdownMenuItem>
      {isViewerConductor && (
        <DropdownMenuItem
          icon={<Music2 size={15} aria-hidden="true" />}
          description={t(
            "projects.exports.conductor_sheet_desc",
            "Twój egzemplarz z pulpitu: repertuar, obsada, kto daje ton.",
          )}
          onSelect={() => onOpenDocument("conductor-sheet")}
        >
          {t("projects.exports.conductor_sheet", "Karta dyrygenta")}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        icon={<FileText size={15} aria-hidden="true" />}
        description={t(
          "projects.exports.call_sheet_desc",
          "Pełny stan przygotowań: braki, obsada, kontakty.",
        )}
        onSelect={() => onOpenDocument("report")}
      >
        {t("projects.exports.call_sheet", "Raport produkcji")}
      </DropdownMenuItem>
      {project.score_pdf && (
        <DropdownMenuItem
          icon={<BookOpen size={15} aria-hidden="true" />}
          description={t("projects.exports.score_pdf_desc", "Książka nutowa dla śpiewaków.")}
          onSelect={() => onOpenDocument("score")}
        >
          {t("projects.exports.score_pdf", "Partytura (PDF)")}
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuLabel>{t("projects.exports.data_group", "Dane do wysyłki")}</DropdownMenuLabel>
      <DropdownMenuItem
        icon={<Download size={15} aria-hidden="true" />}
        description={t("projects.exports.zaiks_desc", "Wykaz utworów do raportu ZAiKS.")}
        onSelect={() => onExportData("zaiks")}
      >
        {t("projects.exports.zaiks", "ZAiKS (CSV)")}
      </DropdownMenuItem>
      <DropdownMenuItem
        icon={<AlignLeft size={15} aria-hidden="true" />}
        description={t("projects.exports.dtp_desc", "Skład zespołu do programu wydarzenia.")}
        onSelect={() => onExportData("dtp")}
      >
        {t("projects.exports.dtp", "Notka do DTP")}
      </DropdownMenuItem>
    </>
  );

  // The menu's acts are the ones the gold button is not offering: finishing
  // before the day, reopening a finished project, and deleting. A draft cannot
  // be finished (publishing needs its preview) and a cancelled project stays
  // cancelled, as on the list's row.
  const offersFinish = status === PROJECT_STATUS.ACTIVE && !isOverdue;
  const offersReopen = status === PROJECT_STATUS.DONE;

  return (
    <header className="mb-3 flex flex-col px-0.5 pt-1 md:mb-5.5 md:pt-2.5">
      <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2">
        <Link
          to={projectListPath()}
          className="inline-flex items-center gap-2 rounded-chip text-ethereal-graphite transition-colors hover:text-ethereal-ink focus-ring"
        >
          <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          <Text as="span" size="base" color="inherit">
            {t("projects.hub.back", "Projekty")}
          </Text>
        </Link>

        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {pendingChangeCount > 0 && (
            <Button
              variant="ghost"
              casing="sentence"
              className={ACTION_CLASS}
              onClick={onAnnounce}
              aria-label={t("projects.announce.pill_aria", {
                count: pendingChangeCount,
                defaultValue: "Do ogłoszenia: {{count}} zmian",
              })}
            >
              <span className="inline-flex items-center gap-2">
                {t("projects.announce.pill", "Do ogłoszenia")}
                <Text
                  as="span"
                  size="sm"
                  weight="semibold"
                  color="inherit"
                  className="rounded-chip bg-ethereal-ink/8 px-1.5 tabular-nums"
                >
                  {pendingChangeCount}
                </Text>
              </span>
            </Button>
          )}

          {isDraft && (
            <Button variant="primary" casing="sentence" className={ACTION_CLASS} onClick={onPublish}>
              {t("projects.actions.publish", "Opublikuj projekt")}
            </Button>
          )}
          {isOverdue && (
            <Button
              variant="primary"
              casing="sentence"
              className={ACTION_CLASS}
              onClick={() => onChangeStatus(PROJECT_STATUS.DONE)}
            >
              {t("projects.actions.mark_done", "Zakończ projekt")}
            </Button>
          )}

          {isWide && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  casing="sentence"
                  className={ACTION_CLASS}
                  isLoading={isDownloading}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {t("projects.exports.menu", "Dokumenty")}
                    <ChevronDown size={14} aria-hidden="true" />
                  </span>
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
                isLoading={!isWide && isDownloading}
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
                  onSelect={() => onChangeStatus(PROJECT_STATUS.DONE)}
                >
                  {t("projects.actions.mark_done", "Zakończ projekt")}
                </DropdownMenuItem>
              )}
              {offersReopen && (
                <DropdownMenuItem
                  icon={<ArchiveRestore size={15} aria-hidden="true" />}
                  onSelect={() => onChangeStatus(PROJECT_STATUS.ACTIVE)}
                >
                  {t("projects.row.reopen", "Przywróć do przygotowania")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                destructive
                icon={<Trash2 size={15} aria-hidden="true" />}
                onSelect={onDelete}
              >
                {t("projects.actions.delete_project", "Usuń projekt")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* The h1 names the project; the control inside it says it can be edited. */}
      <Heading as="h1" size={null} aria-label={project.title} className="mt-1.5 md:mt-3">
        <InlineEditable
          key={project.id}
          value={project.title}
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
          className={PAGE_TITLE_SIZE}
        />
      </Heading>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Text as="p" size="md" color="graphite">
          {byline}
        </Text>
        {flags}
      </div>

      {isDraft && (
        <Text as="p" size="base" color="muted" className="mt-2">
          {t(
            "projects.hub.draft_hint",
            "Obsada nic o tym projekcie nie wie — nic nie wychodzi na zewnątrz aż do publikacji.",
          )}
        </Text>
      )}

      {/* A seat left by someone who declined stays open in the divisi on
          purpose; the board shows it only to whoever opens that view, so the
          header says it. Worded so the sentence never has to agree with the
          number or the gender of whoever declined. */}
      {declinedWithSeats.length > 0 && (
        <Text as="p" size="base" color="graphite" className="mt-2 flex items-start gap-2">
          <UserX size={15} className="mt-0.5 shrink-0 text-ethereal-ink" aria-hidden="true" />
          {t("projects.hub.declined_with_seats", {
            names: declinedWithSeats.join(", "),
            defaultValue:
              "Odmowa po obsadzeniu: {{names}}. Zwolnione miejsca w divisi czekają puste.",
          })}
        </Text>
      )}
    </header>
  );
};
