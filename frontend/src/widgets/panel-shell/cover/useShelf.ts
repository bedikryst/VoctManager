/**
 * @file useShelf.ts
 * @description What stands on the cover's shelf for this account, and which
 * tab is open. A manager's shelf holds the projects in preparation, drafts
 * included; a singer's holds the published projects they are cast in, read
 * from their own songbook (the server already hides drafts from the cast).
 * Both take the project list's order (`compareProjectHorizon`): the coming
 * ones soonest first, then the past ones nobody has closed, so the tab that
 * collapses first into `+N` is an overdue one, never the next concert. A
 * manager's overdue tab says so beside its date, as the list does. A crew
 * account reads neither collection, so its shelf is empty.
 * @module widgets/panel-shell/cover/useShelf
 */

import { useMemo } from "react";
import { useLocation } from "react-router-dom";

import type { AuthUser } from "@/shared/auth/auth.types";
import { isArtist, isManager } from "@/shared/auth/rbac";
import { projectMemoryKey } from "@/shared/lib/navigation/shellMemory";
import { useProjectsQuietly } from "@/features/projects/api/project.queries";
import { PROJECT_STATUS } from "@/features/projects/constants/projectDomain";
import { useTodayStart } from "@/features/projects/hooks/useTodayStart";
import { projectHubPath } from "@/features/projects/lib/projectHubRoutes";
import { isProjectOverdue } from "@/features/projects/lib/projectListScope";
import { compareProjectHorizon } from "@/features/projects/lib/projectPresentation";
import { useArtistMaterialsDashboard } from "@/features/materials/api/materials.queries";
import { materialsProjectPath } from "@/features/materials/lib/materialsViews";

/** What a tab's second line says before its date. */
export type ShelfFlag = "draft" | "overdue";

export interface ShelfProject {
  readonly id: string;
  readonly title: string;
  readonly dateTime: string;
  readonly flag: ShelfFlag | null;
  /** The project's first page: a manager's hub, a singer's project page. */
  readonly entry: string;
  /** Where the tab's last page inside the project is remembered. */
  readonly memoryKey: string;
}

export interface Shelf {
  readonly projects: readonly ShelfProject[];
  /** The tab whose project the address is inside, when it is on the shelf. */
  readonly openId: string | null;
  /** False until the shelf's source has answered once. */
  readonly isLoaded: boolean;
}

/**
 * The project an address is inside, and under which memory: the hub
 * (`/panel/projects/:id/…`, but not `new`), or a singer's project page and its
 * piece pages (`/panel/materials/:projectId/…`), which a manager also reaches
 * from a push. The two are remembered apart, so a manager's tab never returns
 * to the songbook's address.
 */
export const projectPlaceOfPath = (pathname: string): { readonly id: string; readonly key: string } | null => {
  const hub = /^\/panel\/projects\/([^/]+)/.exec(pathname);
  if (hub?.[1] && hub[1] !== "new") return { id: hub[1], key: projectMemoryKey("hub", hub[1]) };
  const songbook = /^\/panel\/materials\/([^/]+)/.exec(pathname);
  return songbook?.[1] ? { id: songbook[1], key: projectMemoryKey("songbook", songbook[1]) } : null;
};

export const useShelf = (user: AuthUser | null): Shelf => {
  const { pathname } = useLocation();
  const manager = isManager(user);
  const singer = !manager && isArtist(user);
  const todayStart = useTodayStart();

  const managerSource = useProjectsQuietly(manager);
  const singerSource = useArtistMaterialsDashboard(singer);

  const projects = useMemo((): readonly ShelfProject[] => {
    const horizon = compareProjectHorizon(todayStart);
    const byHorizon = (a: ShelfProject, b: ShelfProject): number => horizon(a.dateTime, b.dateTime);
    if (manager) {
      return (managerSource.data ?? [])
        .filter((project) => {
          const status = project.status || PROJECT_STATUS.DRAFT;
          return status === PROJECT_STATUS.DRAFT || status === PROJECT_STATUS.ACTIVE;
        })
        .map((project): ShelfProject => {
          const id = String(project.id);
          const isDraft = (project.status || PROJECT_STATUS.DRAFT) === PROJECT_STATUS.DRAFT;
          return {
            id,
            title: project.title,
            dateTime: project.date_time,
            flag: isDraft ? "draft" : isProjectOverdue(project, todayStart) ? "overdue" : null,
            entry: projectHubPath(project.id),
            memoryKey: projectMemoryKey("hub", id),
          };
        })
        .sort(byHorizon);
    }
    if (singer) {
      return (singerSource.data ?? [])
        .filter((item) => item.project.status === PROJECT_STATUS.ACTIVE)
        .map((item): ShelfProject => ({
          id: item.project.id,
          title: item.project.title,
          dateTime: item.project.date_time,
          // Closing a project is the office's act, so a singer's shelf has no overdue tab.
          flag: null,
          entry: materialsProjectPath(item.project.id),
          memoryKey: projectMemoryKey("songbook", item.project.id),
        }))
        .sort(byHorizon);
    }
    return [];
  }, [manager, singer, managerSource.data, singerSource.data, todayStart]);

  const pathProject = projectPlaceOfPath(pathname)?.id ?? null;
  const openId = pathProject && projects.some((project) => project.id === pathProject) ? pathProject : null;
  const isLoaded = manager
    ? managerSource.data !== undefined
    : singer
      ? singerSource.data !== undefined
      : true;

  return { projects, openId, isLoaded };
};
