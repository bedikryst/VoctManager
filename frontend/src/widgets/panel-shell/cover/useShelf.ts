/**
 * @file useShelf.ts
 * @description What stands on the cover's shelf for this account, and which
 * tab is open. A manager's shelf holds the projects in preparation, drafts
 * included; a singer's holds the published projects they are cast in, read
 * from their own songbook (the server already hides drafts from the cast).
 * Both are ordered by date. A crew account reads neither collection, so its
 * shelf is empty.
 * @module widgets/panel-shell/cover/useShelf
 */

import { useMemo } from "react";
import { useLocation } from "react-router-dom";

import type { AuthUser } from "@/shared/auth/auth.types";
import { isArtist, isManager } from "@/shared/auth/rbac";
import { useProjectsQuietly } from "@/features/projects/api/project.queries";
import { PROJECT_STATUS } from "@/features/projects/constants/projectDomain";
import { projectHubPath } from "@/features/projects/lib/projectHubRoutes";
import { useArtistMaterialsDashboard } from "@/features/materials/api/materials.queries";

export interface ShelfProject {
  readonly id: string;
  readonly title: string;
  readonly dateTime: string;
  readonly isDraft: boolean;
  /**
   * The project's first page: a manager's hub, a singer's first piece in
   * programme order (or the songbook while the programme is empty).
   */
  readonly entry: string;
}

export interface Shelf {
  readonly projects: readonly ShelfProject[];
  /** The tab whose project the address is inside, when it is on the shelf. */
  readonly openId: string | null;
  /** False until the shelf's source has answered once. */
  readonly isLoaded: boolean;
}

const MATERIALS_PATH = "/panel/materials";

/**
 * The project an address is inside: the hub (`/panel/projects/:id/…`, but not
 * `new`) or a piece page (`/panel/materials/:projectId/:pieceId`).
 */
export const projectIdOfPath = (pathname: string): string | null => {
  const hub = /^\/panel\/projects\/([^/]+)/.exec(pathname);
  if (hub?.[1] && hub[1] !== "new") return hub[1];
  const piece = /^\/panel\/materials\/([^/]+)\/[^/]+/.exec(pathname);
  return piece?.[1] ?? null;
};

const byDate = (a: ShelfProject, b: ShelfProject): number => a.dateTime.localeCompare(b.dateTime);

export const useShelf = (user: AuthUser | null): Shelf => {
  const { pathname } = useLocation();
  const manager = isManager(user);
  const singer = !manager && isArtist(user);

  const managerSource = useProjectsQuietly(manager);
  const singerSource = useArtistMaterialsDashboard(singer);

  const projects = useMemo((): readonly ShelfProject[] => {
    if (manager) {
      return (managerSource.data ?? [])
        .filter((project) => {
          const status = project.status || PROJECT_STATUS.DRAFT;
          return status === PROJECT_STATUS.DRAFT || status === PROJECT_STATUS.ACTIVE;
        })
        .map((project) => ({
          id: String(project.id),
          title: project.title,
          dateTime: project.date_time,
          isDraft: (project.status || PROJECT_STATUS.DRAFT) === PROJECT_STATUS.DRAFT,
          entry: projectHubPath(project.id),
        }))
        .sort(byDate);
    }
    if (singer) {
      return (singerSource.data ?? [])
        .filter((item) => item.project.status === PROJECT_STATUS.ACTIVE)
        .map((item) => {
          const first = [...item.program].sort((a, b) => a.order - b.order)[0];
          return {
            id: item.project.id,
            title: item.project.title,
            dateTime: item.project.date_time,
            isDraft: false,
            entry: first ? `${MATERIALS_PATH}/${item.project.id}/${first.piece.id}` : MATERIALS_PATH,
          };
        })
        .sort(byDate);
    }
    return [];
  }, [manager, singer, managerSource.data, singerSource.data]);

  const pathProject = projectIdOfPath(pathname);
  const openId = pathProject && projects.some((project) => project.id === pathProject) ? pathProject : null;
  const isLoaded = manager
    ? managerSource.data !== undefined
    : singer
      ? singerSource.data !== undefined
      : true;

  return { projects, openId, isLoaded };
};
