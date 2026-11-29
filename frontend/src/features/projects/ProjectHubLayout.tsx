/**
 * @file ProjectHubLayout.tsx
 * @description Persistent shell for a single project, laid out as the desk
 * lays a page out: the header on the desk (`ProjectHubHeader`: the way back,
 * the editable title, the byline and the project's actions), then a sheet of
 * paper whose head is the hub's tab row (`ProjectTabs`) and whose body is the
 * open section, through `<Outlet>`. Every section is a route of its own
 * (`projectHubPath`). The shell loads the hydrated project, owns the
 * documents' viewers, the publication and announcement sheets, and guards
 * unsaved edits and an unannounced queue on the way out.
 * @module features/projects/ProjectHubLayout
 */

import React, { Suspense, useCallback, useEffect, useState } from "react";
import {
  Navigate,
  Outlet,
  useBlocker,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";

import { useAuth } from "@/app/providers/AuthProvider";
import { toastApiError } from "@/shared/api/errors";
import { ScheduleService } from "@/features/schedule/api/schedule.service";
import type { Project } from "@/shared/types";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { ConfirmModal } from "@/shared/ui/composites/ConfirmModal";
import { LIST_PAGE_COLUMN, ListSheet } from "@/shared/ui/composites/ListPage";
import { PdfViewerModal } from "@/shared/ui/composites/PdfViewerModal";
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
import { projectHubPath, projectHubSectionOf } from "./lib/projectHubRoutes";
import { ProjectTabs } from "./components/ProjectTabs";
import {
  ProjectHubHeader,
  type ProjectHubDataExport,
  type ProjectHubDocument,
} from "./components/ProjectHubHeader";
import { PublishProjectModal } from "./components/PublishProjectModal";
import { AnnouncementReviewSheet } from "./components/AnnouncementReviewSheet";

export interface ProjectHubContext {
  project: Project;
  /**
   * Lets a work-area route report unsaved edits up to the hub so it can guard
   * soft navigation (tab switch, back) and arm the hard-navigation prompt.
   */
  setDirty: (dirty: boolean) => void;
  /**
   * Opens the shared score-PDF viewer that lives in the hub shell, so the
   * Overview's Materials card can surface the partytura without duplicating
   * the modal. No-op when the project has no score uploaded.
   */
  openScore: () => void;
  /**
   * Opens the stage manager's concert-day card in the same shared viewer. The
   * document leads with the run sheet, so the Overview's run-sheet card offers
   * it in place — the export menu is the catalogue, this is the shortcut from
   * where the question is actually asked.
   */
  openDayCard: () => void;
}

export default function ProjectHubLayout(): React.JSX.Element {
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
  // A section's own views fade inside it (`ProjectHubSection`), so the hub's
  // entrance is keyed by the section and its second row never blinks.
  const section = projectHubSectionOf(id, location.pathname);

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
  // opens that tab — so the hub says it out loud.
  const declinedWithSeats = useDeclinedWithSeats(id);

  // Unsaved-changes guard. A deferred-save work area (program, budget,
  // micro-casting, details) reports its dirty state through `setDirty`. The hub
  // then arms the native prompt for hard navigation (reload / tab close) and,
  // via the data router's `useBlocker`, intercepts ALL soft navigation away from
  // the current work area — tab switches, the back button AND the global sidebar
  // — behind one confirm dialog. Resetting on every pathname change keeps the
  // flag honest per route, independent of whether a tab clears it on unmount.
  const [isDirty, setDirty] = useState<boolean>(false);

  useUnsavedChangesWarning(isDirty);

  useEffect(() => {
    setDirty(false);
  }, [location.pathname]);

  // Warm every per-project query on entry (background prefetch, non-blocking) so
  // switching tabs is instant — no per-tab suspense flash. The Overview already
  // pulls most of these; this guarantees the rest (e.g. attendances, only used by
  // the matrix) are ready before that tab is ever opened.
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
    if (isDirty) return true;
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

  if (!project) {
    return <Navigate to={projectListPath()} replace />;
  }

  // Mirrors the endpoint's own `<stub>_<title>.pdf`, so a file saved from the
  // viewer and one saved from a direct link land in the folder under one name.
  const fileStub = project.title.replace(/\s+/g, "_");
  const dayCardFileName = `Karta_${fileStub}.pdf`;
  const reportFileName = `Raport_${fileStub}.pdf`;
  const conductorSheetFileName = `KartaDyrygenta_${fileStub}.pdf`;

  // A conductor is frequently a manager too, and the hub always asks for the
  // production shape of the day card — so without this the maestro's own sheet,
  // a document the backend renders for exactly one person, was reachable only
  // from their personal schedule. Offered strictly to that one person: anyone
  // else selecting it would be refused by the endpoint.
  const isViewerConductor =
    user?.artist_profile_id != null &&
    getConductorArtistId(project) === String(user.artist_profile_id);

  const exportData = (kind: ProjectHubDataExport): void => {
    if (kind === "zaiks") {
      downloadReport("export_zaiks", `ZAiKS_${project.title}.csv`, "ZAIKS");
    } else {
      downloadReport("export_dtp", `DTP_${project.title}.txt`, "DTP");
    }
  };

  return (
    <PageTransition className="flex flex-col">
      <div className={LIST_PAGE_COLUMN}>
        <ProjectHubHeader
          project={project}
          todayStart={todayStart}
          pendingChangeCount={pendingChangeCount}
          declinedWithSeats={declinedWithSeats}
          isViewerConductor={isViewerConductor}
          isDownloading={isDownloading !== null}
          onAnnounce={() => setAnnounceOpen(true)}
          onPublish={() => setPublishOpen(true)}
          onChangeStatus={handleStatusChange}
          onDelete={() => setConfirmDelete(true)}
          onOpenDocument={openDocument}
          onExportData={exportData}
        />

        <ListSheet className="flex-1">
          <ProjectTabs projectId={id} />

          <Suspense
            fallback={
              <div className="flex min-h-105 items-center justify-center">
                <EtherealLoader fullHeight={false} />
              </div>
            }
          >
            <motion.div
              key={section}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="min-w-0"
            >
              <Outlet
                context={
                  {
                    project,
                    setDirty,
                    openScore: () => setScoreOpen(true),
                    openDayCard: () => setDayCardOpen(true),
                  } satisfies ProjectHubContext
                }
              />
            </motion.div>
          </Suspense>
        </ListSheet>
      </div>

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
