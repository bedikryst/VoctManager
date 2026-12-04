/**
 * @file ProjectHubLayout.tsx
 * @description A project's sheet: its index (`ProjectIndex`) beside the open
 * page (`ShellSheet`), the page being the first page, a section, a piece or an evening,
 * each a route of its own (`projectHubPath`). A section's page opens under its
 * own title; the first page's title is the index's. The layout loads the
 * hydrated project, owns the documents' viewers, the publication and
 * announcement sheets and the status and delete acts the first page offers,
 * and guards unsaved edits and an unannounced queue on the way out.
 *
 * Only the page moves when the index is used, as the accepted mock turns it
 * (`PAGE_TURN_VARIANTS`): the old page leaves in 140 ms (ease-in), the new one
 * rises 6 px into place in 340 ms (ease-ink), while the index's stroke travels
 * to its entry; a piece page turned to its neighbour travels 18 px to the side
 * instead, and on a phone a swipe turns it under the finger (`PieceSwipe`).
 * Once the old page has left, the sheet is back at its top. A section's own views change inside it (`ProjectHubSection`), so
 * its second row never blinks. The piece pages' keys and the phone's running
 * head (`PieceTurnChrome`) and the practice player belong to the sheet, so
 * they stay, and the audio plays on, while the pages turn. So does the score
 * stand (`nuty`, `ProjectScoreStand`), which lies over the first page.
 * @module features/projects/ProjectHubLayout
 */

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  Navigate,
  useBlocker,
  useLocation,
  useNavigate,
  useOutlet,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AnimatePresence, motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/app/providers/AuthProvider";
import { toastApiError } from "@/shared/api/errors";
import { ScheduleService } from "@/features/schedule/api/schedule.service";
import { PieceTurnChrome } from "@/features/materials/components/PieceTurnNav";
import { MiniPlayerBar } from "@/features/materials/player/MiniPlayerBar";
import { ProjectScoreStand } from "@/features/materials/stand/ProjectScoreStand";
import { PracticePlayerProvider } from "@/features/materials/player/PracticePlayerProvider";
import type { Project } from "@/shared/types";
import { pageTurnOf } from "@/shared/lib/navigation/pageTurn";
import { scrollPageToTop } from "@/shared/lib/dom/pageScroller";
import { useIsShellDesk } from "@/shared/lib/dom/useMediaQuery";
import { cn } from "@/shared/lib/utils";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PAGE_TURN_VARIANTS } from "@/shared/ui/kinematics/pageTurnMotion";
import { ConfirmModal } from "@/shared/ui/composites/ConfirmModal";
import { PdfViewerModal } from "@/shared/ui/composites/PdfViewerModal";
import { SheetHead } from "@/shared/ui/composites/SheetHead";
import { ShellBackLink, ShellSheet } from "@/shared/ui/composites/ShellSheet";
import { useUnsavedChangesWarning } from "@/shared/lib/dom/useUnsavedChangesWarning";

import { useEnrichedProject } from "./hooks/useEnrichedProjects";
import { useProjectCard } from "./ProjectCard/hooks/useProjectCard";
import { ProjectService } from "./api/project.service";
import { useBookCopy } from "./api/project.score-marks";
import {
  useAnnouncementReview,
  useDeleteProject,
  useUpdateProjectStatus,
} from "./api/project.queries";
import { useDeclinedWithSeats } from "./hooks/useDeclinedWithSeats";
import { projectKeys } from "./api/project.query-keys";
import {
  FAST_CHANGING_STALE_TIME,
  PROJECT_RELATION_STALE_TIME,
} from "./api/project.query-utils";
import { PROJECT_STATUS } from "./constants/projectDomain";
import type { ProjectStatusChange } from "./hooks/useProjectDashboard";
import { useTodayStart } from "./hooks/useTodayStart";
import { getConductorArtistId } from "./lib/projectPresentation";
import { projectListPath } from "./lib/projectListScope";
import {
  isProjectStandPath,
  projectHubPath,
  projectHubSectionOf,
  projectPieceOf,
  projectPiecePath,
  projectRehearsalOf,
  projectScorePath,
} from "./lib/projectHubRoutes";
import { ProjectIndex } from "./components/ProjectIndex";
import { PublishProjectModal } from "./components/PublishProjectModal";
import { AnnouncementReviewSheet } from "./components/AnnouncementReviewSheet";

export type ProjectHubDocument = "day-card" | "conductor-sheet" | "report" | "score";

export type ProjectHubDataExport = "zaiks" | "dtp";

/** What the first page offers; owned here, where the viewers and sheets are. */
export interface ProjectHubActions {
  /** Midnight today: a published project whose day ended before it is past its date. */
  readonly todayStart: Date;
  /** Who declined after being cast, leaving seats open in the divisi. */
  readonly declinedWithSeats: readonly string[];
  /** Only the project's own conductor is offered their sheet. */
  readonly isViewerConductor: boolean;
  readonly isDownloading: boolean;
  readonly publish: () => void;
  readonly changeStatus: (next: ProjectStatusChange) => void;
  readonly remove: () => void;
  readonly openDocument: (document: ProjectHubDocument) => void;
  readonly exportData: (kind: ProjectHubDataExport) => void;
}

export interface ProjectHubContext {
  project: Project;
  /**
   * Lets a work-area route report unsaved edits up to the hub so it can guard
   * soft navigation (an index entry, back) and arm the hard-navigation prompt.
   */
  setDirty: (dirty: boolean) => void;
  actions: ProjectHubActions;
  /**
   * The section head's node for the page's acts (`SectionHeadActions` portals
   * into it); null on a page with no section head.
   */
  headActions: HTMLElement | null;
}

/** Szczegóły, whose views share one form (`ProjectDetailsPage`). */
const DETAILS_SECTION = "details";

interface SectionHead {
  readonly titleKey: string;
  readonly titleFallback: string;
  /** The section stands under the index's "Przygotowanie". */
  readonly underPreparation: boolean;
}

const SECTION_HEADS: Readonly<Record<string, SectionHead>> = {
  program: { titleKey: "projects.editor.tabs.program", titleFallback: "Program", underPreparation: false },
  rehearsals: { titleKey: "projects.editor.tabs.rehearsals", titleFallback: "Próby", underPreparation: true },
  cast: { titleKey: "projects.editor.tabs.cast", titleFallback: "Obsada", underPreparation: true },
  crew: { titleKey: "projects.editor.tabs.crew", titleFallback: "Ekipa", underPreparation: true },
  budget: { titleKey: "projects.editor.tabs.budget", titleFallback: "Budżet", underPreparation: true },
  details: { titleKey: "projects.editor.tabs.details", titleFallback: "Szczegóły", underPreparation: true },
};

/** The practice player spans the sheet, so a turned page leaves its audio playing. */
export default function ProjectHubLayout(): React.JSX.Element {
  return (
    <PracticePlayerProvider>
      <ProjectHub />
    </PracticePlayerProvider>
  );
}

function ProjectHub(): React.JSX.Element {
  const { id = "" } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const project = useEnrichedProject(id);

  const { downloadReport, isDownloading } = useProjectCard(id);
  const updateStatus = useUpdateProjectStatus();
  const deleteProject = useDeleteProject();

  const { user } = useAuth();
  const todayStart = useTodayStart();
  // The page turns by section; a section's own views change inside it, and
  // every piece is a page of its own.
  const section = projectHubSectionOf(id, location.pathname);
  const head = SECTION_HEADS[section];
  const pieceId = projectPieceOf(id, location.pathname);
  const isStand = isProjectStandPath(id, location.pathname);
  const isDesk = useIsShellDesk();
  const turnMotion = pageTurnOf(location.state);
  const pageRef = useRef<HTMLDivElement>(null);
  const piecePathOf = useCallback((piece: string) => projectPiecePath(id, piece), [id]);

  const [isDayCardOpen, setDayCardOpen] = useState<boolean>(false);
  const [isConductorSheetOpen, setConductorSheetOpen] = useState<boolean>(false);
  const [isReportOpen, setReportOpen] = useState<boolean>(false);
  const [isScoreOpen, setScoreOpen] = useState<boolean>(false);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [isPublishOpen, setPublishOpen] = useState<boolean>(false);
  const [isAnnounceOpen, setAnnounceOpen] = useState<boolean>(false);
  // Set once the conductor answers "later" to the leaving prompt, so the queue asks
  // once per visit and never becomes the thing that nags them out of the project.
  const [queuePromptAnswered, setQueuePromptAnswered] = useState<boolean>(false);

  // `?announce=1` opens the review sheet on arrival — the contract the queue's
  // overdue nudge deep-links to, so answering it is one tap from a lock screen
  // rather than a landing on the hub with something still to find. The param is
  // consumed immediately: it describes how the reader got here, not where they
  // are, and leaving it would re-open the sheet on every back navigation.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get("announce") !== "1") return;
    setAnnounceOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete("announce");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // The queue is read only when the project claims to hold something, and the count
  // comes from the queue itself rather than the flag: the flag counts rows, and rows
  // that cancelled each other out are not news. A pill reading "2" beside a sheet
  // listing nothing would be a small lie told on every visit.
  const hasQueuedRows = Boolean(project?.has_unannounced_changes);
  const announcements = useAnnouncementReview(id, { enabled: hasQueuedRows });
  // Gated on the flag as well as the data: the flag is what a publication clears
  // first, and the pill must go out with it rather than linger on a cached count.
  const pendingChangeCount = hasQueuedRows
    ? (announcements.data?.change_count ?? 0)
    : 0;

  // Someone who declined after being cast leaves their seats behind as a deliberate
  // hole in the divisi (Stage 0b). The board shows it, but only if the conductor
  // opens that view — so the first page says it out loud.
  const declinedWithSeats = useDeclinedWithSeats(id);

  // Unsaved-changes guard. A deferred-save work area (program, budget,
  // micro-casting, details) reports its dirty state through `setDirty`. The hub
  // then arms the native prompt for hard navigation (reload / tab close) and,
  // via the data router's `useBlocker`, intercepts ALL soft navigation away from
  // the current work area — the index, the back button AND the cover — behind
  // one confirm dialog. Resetting whenever the work area changes keeps the flag
  // honest per route, independent of whether a page clears it on unmount. A
  // work area is a route, except Szczegóły: its two views edit one form held by
  // their layout route, so moving between them keeps the edit and asks nothing.
  const [isDirty, setDirty] = useState<boolean>(false);
  const workAreaOf = useCallback(
    (pathname: string): string =>
      projectHubSectionOf(id, pathname) === DETAILS_SECTION ? DETAILS_SECTION : pathname,
    [id],
  );
  const workArea = workAreaOf(location.pathname);
  // The section head is the layout's and its act the page's: the head holds
  // the node, the page portals into it.
  const [headActions, setHeadActions] = useState<HTMLElement | null>(null);

  useUnsavedChangesWarning(isDirty);

  useEffect(() => {
    setDirty(false);
  }, [workArea]);

  // Warm every per-project query on entry (background prefetch, non-blocking) so
  // moving through the index is instant, with no suspense flash per page. The
  // index itself reads most of these; this guarantees the rest (attendances,
  // read by the matrix alone) are ready before that page is ever opened.
  useEffect(() => {
    if (!id) return;
    void Promise.allSettled([
      queryClient.prefetchQuery({
        queryKey: projectKeys.participations.byProject(id),
        queryFn: () => ProjectService.getParticipationsByProject(id),
        staleTime: PROJECT_RELATION_STALE_TIME,
      }),
      queryClient.prefetchQuery({
        queryKey: projectKeys.rehearsals.byProject(id),
        queryFn: () => ProjectService.getRehearsalsByProject(id),
        staleTime: PROJECT_RELATION_STALE_TIME,
      }),
      queryClient.prefetchQuery({
        queryKey: projectKeys.crewAssignments.byProject(id),
        queryFn: () => ProjectService.getCrewAssignmentsByProject(id),
        staleTime: PROJECT_RELATION_STALE_TIME,
      }),
      queryClient.prefetchQuery({
        queryKey: projectKeys.program.byProject(id),
        queryFn: () => ProjectService.getProgramByProject(id),
        staleTime: FAST_CHANGING_STALE_TIME,
      }),
      queryClient.prefetchQuery({
        queryKey: projectKeys.pieceCastings.byProject(id),
        queryFn: () => ProjectService.getPieceCastingsByProject(id),
        staleTime: FAST_CHANGING_STALE_TIME,
      }),
      queryClient.prefetchQuery({
        queryKey: projectKeys.attendances.byProject(id),
        queryFn: () => ProjectService.getAttendancesByProject(id),
        staleTime: FAST_CHANGING_STALE_TIME,
      }),
    ]);
  }, [id, queryClient]);

  // One blocker, two reasons to stop. Unsaved edits guard every move away from the
  // work area; a waiting announcement queue only guards *leaving the project*, and
  // asks once — the queue exists to spare the cast noise, so it must not become the
  // thing that nags the conductor. Which modal is shown follows from `isDirty`.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    if (currentLocation.pathname === nextLocation.pathname) return false;
    if (isDirty) return workAreaOf(currentLocation.pathname) !== workAreaOf(nextLocation.pathname);
    const leavingHub = !nextLocation.pathname.startsWith(projectHubPath(id));
    return leavingHub && pendingChangeCount > 0 && !queuePromptAnswered;
  });
  const isQueuePrompt = blocker.state === "blocked" && !isDirty;

  // Both concert documents open in the viewer rather than downloading: the
  // viewer already carries download, share and open-in-browser, and it does so
  // on bytes it has — a second download button would re-run the whole PDF
  // build server-side to produce a file the reader is already looking at.
  const fetchDayCardBlob = useCallback(
    () => ProjectService.fetchDayCardBlob(id),
    [id],
  );

  // No audience parameter, deliberately: the maestro sheet is the caller's own
  // entitlement, and the endpoint reads it off the account. A manager who is
  // also this project's conductor is the only person this resolves for, which
  // is exactly who the menu row is shown to.
  const fetchConductorSheetBlob = useCallback(
    () => ScheduleService.exportDaySheet(id),
    [id],
  );

  const fetchReportBlob = useCallback(async () => {
    const response = await ProjectService.downloadReport(
      id,
      "export_call_sheet",
    );
    return new Blob([response.data], { type: "application/pdf" });
  }, [id]);

  // A plain viewer with no pencil in it, so the copy it shows and hands out is
  // the choir's: the conductor's marks composed in exactly when singers get
  // them. A manager may compose that layer past the switch, so the hub asks
  // by the switch's value rather than naming the layer outright.
  const scoreCopy = useBookCopy(id, isScoreOpen);

  const handleStatusChange = useCallback(
    async (nextStatus: ProjectStatusChange) => {
      const toastId = toast.loading(
        t("projects.card.updating_status", "Aktualizowanie statusu..."),
      );
      try {
        await updateStatus.mutateAsync({ id, status: nextStatus });
        toast.success(
          nextStatus === PROJECT_STATUS.ACTIVE
            ? t(
                "projects.card.status_active",
                "Projekt oznaczony jako w przygotowaniu",
              )
            : t(
                "projects.card.status_done",
                "Projekt oznaczony jako zrealizowany",
              ),
          { id: toastId },
        );
      } catch (error) {
        toastApiError(error, t, {
          id: toastId,
          fallbackDescription: t(
            "projects.card.status_update_failed",
            "Nie udało się zmienić statusu.",
          ),
        });
      }
    },
    [id, t, updateStatus],
  );

  const openDocument = useCallback((document: ProjectHubDocument): void => {
    if (document === "day-card") setDayCardOpen(true);
    else if (document === "conductor-sheet") setConductorSheetOpen(true);
    else if (document === "report") setReportOpen(true);
    else setScoreOpen(true);
  }, []);

  const handleDelete = useCallback(async () => {
    const toastId = toast.loading(
      t("projects.toast.delete_loading", "Usuwanie projektu..."),
    );
    try {
      await deleteProject.mutateAsync(id);
      toast.success(
        t("projects.toast.delete_success", "Projekt usunięty pomyślnie"),
        { id: toastId },
      );
      navigate(projectListPath());
    } catch (error) {
      toastApiError(error, t, {
        id: toastId,
        fallbackDescription: t(
          "projects.toast.delete_error_desc",
          "Sprawdź powiązania projektu w bazie. Projekt może mieć przypisane umowy lub obecności.",
        ),
      });
    } finally {
      setConfirmDelete(false);
    }
  }, [deleteProject, id, navigate, t]);

  // A conductor is frequently a manager too, and the hub always asks for the
  // production shape of the day card, so without this the maestro's own sheet,
  // a document the backend renders for exactly one person, was reachable only
  // from their personal schedule. Offered strictly to that one person: anyone
  // else selecting it would be refused by the endpoint.
  const isViewerConductor =
    user?.artist_profile_id != null &&
    project !== undefined &&
    project !== null &&
    getConductorArtistId(project) === String(user.artist_profile_id);

  const actions: ProjectHubActions = {
    todayStart,
    declinedWithSeats,
    isViewerConductor,
    isDownloading: isDownloading !== null,
    publish: () => setPublishOpen(true),
    changeStatus: (next) => void handleStatusChange(next),
    remove: () => setConfirmDelete(true),
    openDocument,
    exportData: (kind) => {
      if (!project) return;
      if (kind === "zaiks") {
        downloadReport("export_zaiks", `ZAiKS_${project.title}.csv`, "ZAIKS");
      } else {
        downloadReport("export_dtp", `DTP_${project.title}.txt`, "DTP");
      }
    },
  };

  // Taken here, not as `<Outlet>` inside the page's motion: a page that is
  // leaving keeps the element it was rendered with, so it leaves as itself.
  const outlet = useOutlet(
    project ? ({ project, setDirty, actions, headActions } satisfies ProjectHubContext) : undefined,
  );

  if (!project) {
    return <Navigate to={projectListPath()} replace />;
  }

  // Mirrors the endpoint's own `<stub>_<title>.pdf`, so a file saved from the
  // viewer and one saved from a direct link land in the folder under one name.
  const fileStub = project.title.replace(/\s+/g, "_");
  const dayCardFileName = `Karta_${fileStub}.pdf`;
  const reportFileName = `Raport_${fileStub}.pdf`;
  const conductorSheetFileName = `KartaDyrygenta_${fileStub}.pdf`;

  const index = (
    <ProjectIndex
      project={project}
      todayStart={todayStart}
      pendingChangeCount={pendingChangeCount}
      onAnnounce={() => setAnnounceOpen(true)}
    />
  );

  // On a phone the first page IS the index; any other page leads back to it.
  const phoneTop =
    section !== "" ? (
      <ShellBackLink to={projectHubPath(id)} label={project.title} />
    ) : (
      <div className="mb-8">{index}</div>
    );

  // On the desk a page one level below a section names that section over its
  // head, the way the phone names the project: an evening leads up to Próby, a
  // piece to Program. A history back is not offered: the browser has one, and
  // after a reload or a push link it would leave the app.
  const deskUp = !isDesk
    ? null
    : pieceId
      ? { to: projectHubPath(id, "program"), label: t("projects.editor.tabs.program", "Program") }
      : projectRehearsalOf(id, location.pathname)
        ? { to: projectHubPath(id, "rehearsals"), label: t("projects.editor.tabs.rehearsals", "Próby") }
        : null;

  return (
    <PageTransition className="flex min-h-full flex-col">
      <ShellSheet index={index} phoneTop={phoneTop}>
        {/* `mode="wait"`: the page leaves before the next one arrives. */}
        <AnimatePresence mode="wait" initial={false} custom={turnMotion} onExitComplete={scrollPageToTop}>
          <motion.div
            key={section}
            custom={turnMotion}
            variants={PAGE_TURN_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            className="min-w-0"
          >
            <div ref={pageRef} className={cn(pieceId && "max-lg:touch-pan-y max-lg:touch-pinch-zoom")}>
              {deskUp && <ShellBackLink to={deskUp.to} label={deskUp.label} />}
              {head && (
                <SheetHead
                  title={t(head.titleKey, head.titleFallback)}
                  over={head.underPreparation ? t("projects.index.preparation", "Przygotowanie") : undefined}
                  actionsRef={setHeadActions}
                />
              )}
              <Suspense
                fallback={
                  <div className="flex min-h-105 items-center justify-center">
                    <EtherealLoader fullHeight={false} />
                  </div>
                }
              >
                {outlet}
              </Suspense>
            </div>
          </motion.div>
        </AnimatePresence>
      </ShellSheet>

      <PieceTurnChrome
        projectId={id}
        pieceId={pieceId}
        firstPagePath={projectHubPath(id)}
        pathOf={piecePathOf}
        pageRef={pageRef}
        standPath={isStand || project.status === PROJECT_STATUS.DONE ? null : projectScorePath({ projectId: id, as: "manager" })}
      />
      <MiniPlayerBar />
      <ProjectScoreStand projectId={id} isOpen={isStand} firstPagePath={projectHubPath(id)} />

      <PdfViewerModal
        isOpen={isDayCardOpen}
        title={t("projects.exports.day_card", "Karta dnia")}
        subtitle={project.title}
        fileName={dayCardFileName}
        fetchBlob={fetchDayCardBlob}
        docKey={`day-card-${project.id}`}
        volatile
        fullView={{
          type: "project-day-card",
          id: project.id,
          hint: {
            title: t("projects.exports.day_card", "Karta dnia"),
            subtitle: project.title,
            fileName: dayCardFileName,
          },
        }}
        onClose={() => setDayCardOpen(false)}
      />

      {isViewerConductor && (
        <PdfViewerModal
          isOpen={isConductorSheetOpen}
          title={t("projects.exports.conductor_sheet", "Karta dyrygenta")}
          subtitle={project.title}
          fileName={conductorSheetFileName}
          fetchBlob={fetchConductorSheetBlob}
          docKey={`conductor-sheet-${project.id}`}
          volatile
          fullView={{
            type: "project-day-sheet",
            id: project.id,
            hint: {
              title: t("projects.exports.conductor_sheet", "Karta dyrygenta"),
              subtitle: project.title,
              fileName: conductorSheetFileName,
            },
          }}
          onClose={() => setConductorSheetOpen(false)}
        />
      )}

      <PdfViewerModal
        isOpen={isReportOpen}
        title={t("projects.exports.call_sheet", "Raport produkcji")}
        subtitle={project.title}
        fileName={reportFileName}
        fetchBlob={fetchReportBlob}
        docKey={`report-${project.id}`}
        volatile
        fullView={{
          type: "project-call-sheet",
          id: project.id,
          hint: {
            title: t("projects.exports.call_sheet", "Raport produkcji"),
            subtitle: project.title,
            fileName: reportFileName,
          },
        }}
        onClose={() => setReportOpen(false)}
      />

      {project.score_pdf && (
        <PdfViewerModal
          isOpen={isScoreOpen}
          title={t("projects.card.score_pdf_modal_title", "Partytura")}
          subtitle={project.title}
          fileName={`Score_${project.title.replace(/\s+/g, "_")}.pdf`}
          fetchBlob={scoreCopy.ready ? scoreCopy.fetchBlob : null}
          // The generator overwrites the file under the same name, so the id
          // alone would serve the previous book for the rest of the session.
          // A completed build saves the project, which moves `updated_at`. The
          // marks composed in move with nothing the client holds, so the copy
          // is fetched again on every open.
          docKey={`score-pdf-${project.id}-${project.updated_at ?? ""}${scoreCopy.docKeySuffix}`}
          volatile
          fullView={{
            type: "project-score",
            id: project.id,
            hint: {
              title: t(
                "projects.card.score_pdf_modal_title",
                "Partytura",
              ),
              subtitle: project.title,
              fileName: `Score_${project.title.replace(/\s+/g, "_")}.pdf`,
            },
          }}
          onClose={() => setScoreOpen(false)}
        />
      )}

      <ConfirmModal
        isOpen={blocker.state === "blocked" && isDirty}
        isDestructive
        title={t(
          "projects.hub.unsaved_modal_title",
          "Masz niezapisane zmiany",
        )}
        description={t(
          "projects.hub.unsaved_modal_desc",
          "Opuszczenie tej sekcji odrzuci niezapisane zmiany. Czy chcesz kontynuować?",
        )}
        confirmText={t("common.actions.discard", "Odrzuć i wyjdź")}
        cancelText={t("common.actions.cancel", "Zostań")}
        onConfirm={() => {
          setDirty(false);
          blocker.proceed?.();
        }}
        onCancel={() => blocker.reset?.()}
      />

      {/* The queue asks on the way out, not on the way in: interrupting an edit to
          talk about announcements would put the mechanism in front of the work.
          "Later" is a real answer — the queue is durable and Stage 5's sweep is what
          catches a conductor who forgets. Discarding is deliberately absent here: it
          needs the sheet's contents in front of you, above all the name of anyone
          about to be dropped from the cast in silence. */}
      <ConfirmModal
        isOpen={isQueuePrompt}
        isDestructive={false}
        title={t("projects.announce.leave_title", "Obsada nie dostała jeszcze powiadomienia")}
        description={t("projects.announce.leave_desc", {
          count: pendingChangeCount,
          defaultValue:
            "{{count}} zmian czeka w kolejce ogłoszeń. Zapisane są w komplecie — brakuje tylko wiadomości do obsady.",
        })}
        confirmText={t("projects.announce.leave_review", "Przejrzyj i wyślij")}
        cancelText={t("projects.announce.leave_later", "Później")}
        onConfirm={() => {
          blocker.reset?.();
          setAnnounceOpen(true);
        }}
        onCancel={() => {
          setQueuePromptAnswered(true);
          blocker.proceed?.();
        }}
      />

      <AnnouncementReviewSheet
        isOpen={isAnnounceOpen}
        projectId={id}
        projectTitle={project.title}
        eventKind={project.event_kind}
        onClose={() => setAnnounceOpen(false)}
      />

      <PublishProjectModal
        isOpen={isPublishOpen}
        projectId={String(project.id)}
        projectTitle={project.title}
        onClose={() => setPublishOpen(false)}
      />

      <ConfirmModal
        isOpen={confirmDelete}
        isDestructive
        title={t("projects.dashboard.delete_modal_title", "Usunąć projekt?")}
        description={t(
          "projects.dashboard.delete_modal_desc",
          "Ta akcja jest nieodwracalna i usunie również powiązane próby, obsadę oraz przypisania ekipy.",
        )}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
        isLoading={deleteProject.isPending}
      />
    </PageTransition>
  );
}
