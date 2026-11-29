/**
 * @file useProjectDashboard.ts
 * @description The project list's state and the acts its rows ask of the page.
 *
 * The shelf is the tab, read from the address. The search and the quick filter
 * are read once on arrival; while the list is open the inputs own them and the
 * address only mirrors them (`projectListScope`), so a keystroke never waits
 * on a navigation. A quick filter belongs to one shelf, so changing the shelf
 * drops it, and one whose count reaches zero (the last draft published) stops
 * narrowing the list.
 *
 * A row's menu finishes, reopens or deletes its project. The status change
 * runs at once and says so in a toast, since the archive's menu reverses it;
 * a delete waits behind a confirmation the page renders.
 * @module features/projects/hooks/useProjectDashboard
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";

import { toastApiError } from "@/shared/api/errors";
import { useNow } from "@/shared/lib/dom/useNow";
import type { Project } from "@/shared/types";

import { useDeleteProject, useUpdateProjectStatus } from "../api/project.queries";
import { PROJECT_STATUS } from "../constants/projectDomain";
import {
  PROJECT_QUICK_FILTERS,
  matchesProjectSearch,
  matchesQuickFilter,
  projectListFiltersFromParams,
  projectListHref,
  projectListQuery,
  projectShelf,
  rememberProjectList,
  shelfFromParams,
  type ProjectListFilters,
  type ProjectQuickFilter,
  type ProjectShelf,
} from "../lib/projectListScope";
import { compareProjectDateDesc, compareProjectHorizon } from "../lib/projectPresentation";
import { useEnrichedProjects } from "./useEnrichedProjects";

/** What a row's menu can set: finished, or back in preparation. */
export type ProjectStatusChange = typeof PROJECT_STATUS.DONE | typeof PROJECT_STATUS.ACTIVE;

interface UseProjectDashboardReturn {
  readonly shelf: ProjectShelf;
  /** A tab's address: its shelf with the search kept and the quick filter dropped. */
  readonly shelfHref: (shelf: ProjectShelf) => string;
  readonly shelfCounts: Readonly<Record<ProjectShelf, number>>;
  readonly searchTerm: string;
  readonly setSearchTerm: (value: string) => void;
  readonly quickFilter: ProjectQuickFilter | "";
  readonly toggleQuickFilter: (filter: ProjectQuickFilter) => void;
  readonly quickFilterCounts: Readonly<Record<ProjectQuickFilter, number>>;
  readonly resetFilters: () => void;
  /** A search or a quick filter narrows the shelf. */
  readonly isNarrowed: boolean;
  readonly displayProjects: readonly Project[];
  /** Midnight today, the one clock every "past its day" on the page reads. */
  readonly todayStart: Date;
  readonly changeStatus: (project: Project, next: ProjectStatusChange) => Promise<void>;
  readonly projectToDelete: Project | null;
  readonly requestDelete: (project: Project) => void;
  readonly cancelDelete: () => void;
  readonly isDeleting: boolean;
  readonly executeDelete: () => Promise<void>;
}

const NO_QUICK_FILTER_COUNTS: Readonly<Record<ProjectQuickFilter, number>> = {
  draft: 0,
  overdue: 0,
};

export const useProjectDashboard = (): UseProjectDashboardReturn => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const projects = useEnrichedProjects();
  const updateStatus = useUpdateProjectStatus();
  const deleteProject = useDeleteProject();

  // Quantised to the day: "past its day" changes at midnight, not every tick.
  const now = useNow(60_000);
  const todayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const todayStart = useMemo(() => new Date(todayStartMs), [todayStartMs]);

  const shelf = shelfFromParams(new URLSearchParams(location.search));
  const [arrivalFilters] = useState<ProjectListFilters>(() =>
    projectListFiltersFromParams(new URLSearchParams(location.search)),
  );
  const [searchTerm, setSearchTerm] = useState<string>(arrivalFilters.search);
  const [pickedQuickFilter, setPickedQuickFilter] = useState<ProjectQuickFilter | "">(
    arrivalFilters.only,
  );
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);

  // A chip belongs to its shelf: a tab leaves it behind.
  const [shelfSeen, setShelfSeen] = useState<ProjectShelf>(shelf);
  if (shelfSeen !== shelf) {
    setShelfSeen(shelf);
    setPickedQuickFilter("");
  }

  const shelfCounts = useMemo(() => {
    const counts: Record<ProjectShelf, number> = { open: 0, archive: 0 };
    for (const project of projects) counts[projectShelf(project)] += 1;
    return counts;
  }, [projects]);

  const shelfProjects = useMemo(
    () => projects.filter((project) => projectShelf(project) === shelf),
    [projects, shelf],
  );

  // A chip's size belongs to the shelf, not to the search, like the tab's.
  const quickFilterCounts = useMemo(() => {
    if (shelf !== "open") return NO_QUICK_FILTER_COUNTS;
    const counts: Record<ProjectQuickFilter, number> = { draft: 0, overdue: 0 };
    for (const project of shelfProjects) {
      for (const filter of PROJECT_QUICK_FILTERS) {
        if (matchesQuickFilter(project, filter, todayStart)) counts[filter] += 1;
      }
    }
    return counts;
  }, [shelf, shelfProjects, todayStart]);

  const quickFilter =
    pickedQuickFilter && quickFilterCounts[pickedQuickFilter] > 0 ? pickedQuickFilter : "";

  // The shelf in preparation opens on the next concert, the order the hub's
  // pipeline reads, with the past ones nobody closed last. The archive is a
  // record of what happened, so it reads newest first.
  const displayProjects = useMemo(() => {
    const compareDates =
      shelf === "archive" ? compareProjectDateDesc : compareProjectHorizon(todayStart);
    return shelfProjects
      .filter(
        (project) =>
          matchesProjectSearch(project, searchTerm) &&
          (!quickFilter || matchesQuickFilter(project, quickFilter, todayStart)),
      )
      .sort((left, right) => compareDates(left.date_time, right.date_time));
  }, [quickFilter, searchTerm, shelf, shelfProjects, todayStart]);

  // Replaced, not pushed: the back button leaves the list rather than undoing
  // a filter one keystroke at a time. A tab is a link and pushes its own entry.
  const query = projectListQuery(shelf, { search: searchTerm, only: quickFilter });
  useEffect(() => {
    rememberProjectList(query);
    const search = query ? `?${query}` : "";
    if (search === location.search) return;
    navigate({ search }, { replace: true });
  }, [query, location.search, navigate]);

  const shelfHref = useCallback(
    (target: ProjectShelf): string =>
      projectListHref(projectListQuery(target, { search: searchTerm, only: "" })),
    [searchTerm],
  );

  const toggleQuickFilter = useCallback((filter: ProjectQuickFilter): void => {
    setPickedQuickFilter((current) => (current === filter ? "" : filter));
  }, []);

  const resetFilters = useCallback((): void => {
    setSearchTerm("");
    setPickedQuickFilter("");
  }, []);

  const changeStatus = useCallback(
    async (project: Project, next: ProjectStatusChange): Promise<void> => {
      const toastId = toast.loading(
        t("projects.card.updating_status", "Aktualizowanie statusu..."),
      );
      try {
        await updateStatus.mutateAsync({ id: project.id, status: next });
        toast.success(
          next === PROJECT_STATUS.DONE
            ? t("projects.row.finished_toast", "„{{title}}” w archiwum", { title: project.title })
            : t("projects.row.reopened_toast", "„{{title}}” znów w przygotowaniu", {
                title: project.title,
              }),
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
    [t, updateStatus],
  );

  const requestDelete = useCallback((project: Project): void => {
    setProjectToDelete(project);
  }, []);

  const cancelDelete = useCallback((): void => {
    setProjectToDelete(null);
  }, []);

  const executeDelete = useCallback(async (): Promise<void> => {
    if (!projectToDelete) return;
    const toastId = toast.loading(t("projects.toast.delete_loading", "Usuwanie projektu..."));
    try {
      await deleteProject.mutateAsync(String(projectToDelete.id));
      toast.success(t("projects.toast.delete_success", "Projekt usunięty pomyślnie"), {
        id: toastId,
      });
    } catch (error) {
      toastApiError(error, t, {
        id: toastId,
        fallbackDescription: t(
          "projects.toast.delete_error_desc",
          "Sprawdź powiązania projektu w bazie. Projekt może mieć przypisane umowy lub obecności.",
        ),
      });
    } finally {
      setProjectToDelete(null);
    }
  }, [deleteProject, projectToDelete, t]);

  return {
    shelf,
    shelfHref,
    shelfCounts,
    searchTerm,
    setSearchTerm,
    quickFilter,
    toggleQuickFilter,
    quickFilterCounts,
    resetFilters,
    isNarrowed: Boolean(searchTerm.trim()) || quickFilter !== "",
    displayProjects,
    todayStart,
    changeStatus,
    projectToDelete,
    requestDelete,
    cancelDelete,
    isDeleting: deleteProject.isPending,
    executeDelete,
  };
};
