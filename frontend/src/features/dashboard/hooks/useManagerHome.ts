/**
 * @file useManagerHome.ts
 * @description Where a manager's home opens. The shelf is the projects in
 * preparation, drafts included; home is the one whose next event, a
 * rehearsal or the performance itself, comes soonest. The rule is time, not
 * memory: tonight's rehearsal beats the project looked at yesterday. A
 * project with nothing ahead (its day passed, not yet closed) yields to any
 * that has, and among those the latest wins. With an empty shelf, the last
 * finished project is what the empty page lays in its column.
 *
 * The rehearsals are read per project under the hub's own keys, so the sheet
 * home opens on is already warm. A failed rehearsal read only leaves that
 * project ranked by its own date; a failed projects read, with nothing cached,
 * is `isError`, and home offers `retry` instead of waiting.
 * @module features/dashboard/hooks/useManagerHome
 */

import { useCallback, useMemo } from "react";
import { useQueries, type UseQueryResult } from "@tanstack/react-query";

import type { Project, Rehearsal } from "@/shared/types";
import { useProjectsQuietly } from "@/features/projects/api/project.queries";
import { ProjectService } from "@/features/projects/api/project.service";
import { projectKeys } from "@/features/projects/api/project.query-keys";
import { PROJECT_RELATION_STALE_TIME } from "@/features/projects/api/project.query-utils";
import { PROJECT_STATUS } from "@/features/projects/constants/projectDomain";

/** How long an event without a stated end still counts as ahead: an evening. */
const EVENT_GRACE_MS = 4 * 60 * 60 * 1000;

export interface ManagerHome {
  readonly isLoaded: boolean;
  /** The shelf could not be read and nothing is cached. */
  readonly isError: boolean;
  readonly retry: () => void;
  /** The project home opens, or null when the shelf is empty. */
  readonly projectId: string | null;
  /** The last finished project, for the empty shelf's closed folder. */
  readonly lastClosed: Project | null;
}

const statusOf = (project: Project): string => project.status || PROJECT_STATUS.DRAFT;

const rehearsalEnd = (rehearsal: Rehearsal): number =>
  rehearsal.end_date_time
    ? new Date(rehearsal.end_date_time).getTime()
    : new Date(rehearsal.date_time).getTime() + EVENT_GRACE_MS;

interface ShelfRehearsals {
  readonly settled: boolean;
  /** Per shelf project, in the shelf's order; undefined until it answers. */
  readonly byProject: readonly (Rehearsal[] | undefined)[];
}

/** Outside the hook, so the queries' combined result is recomputed only when they change. */
const combineRehearsals = (results: UseQueryResult<Rehearsal[]>[]): ShelfRehearsals => ({
  settled: results.every((query) => !query.isPending),
  byProject: results.map((query) => query.data),
});

export const useManagerHome = (enabled: boolean): ManagerHome => {
  const projects = useProjectsQuietly(enabled);

  const shelf = useMemo(
    () =>
      (projects.data ?? []).filter((project) => {
        const status = statusOf(project);
        return status === PROJECT_STATUS.DRAFT || status === PROJECT_STATUS.ACTIVE;
      }),
    [projects.data],
  );

  const rehearsals = useQueries({
    queries: shelf.map((project) => ({
      queryKey: projectKeys.rehearsals.byProject(String(project.id)),
      queryFn: () => ProjectService.getRehearsalsByProject(String(project.id)),
      staleTime: PROJECT_RELATION_STALE_TIME,
      enabled,
    })),
    combine: combineRehearsals,
  });

  const { refetch } = projects;
  const retry = useCallback((): void => {
    void refetch();
  }, [refetch]);
  const isError = projects.isError && projects.data === undefined;

  return useMemo(() => {
    const now = Date.now();
    const rank = (project: Project, index: number): readonly [number, number] => {
      const ahead = (rehearsals.byProject[index] ?? [])
        .filter((rehearsal) => rehearsalEnd(rehearsal) >= now)
        .map((rehearsal) => new Date(rehearsal.date_time).getTime());
      const own = project.date_time ? new Date(project.date_time).getTime() : Number.NaN;
      if (!Number.isNaN(own) && own + EVENT_GRACE_MS >= now) ahead.push(own);
      if (ahead.length > 0) return [0, Math.min(...ahead)];
      return [1, Number.isNaN(own) ? 0 : -own];
    };
    const ranked = shelf
      .map((project, index) => ({ project, rank: rank(project, index) }))
      .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1]);

    const lastClosed =
      (projects.data ?? [])
        .filter((project) => statusOf(project) === PROJECT_STATUS.DONE && project.date_time)
        .sort((a, b) => b.date_time.localeCompare(a.date_time))[0] ?? null;

    return {
      isLoaded: projects.data !== undefined && rehearsals.settled,
      isError,
      retry,
      projectId: ranked[0] ? String(ranked[0].project.id) : null,
      lastClosed,
    };
  }, [projects.data, shelf, rehearsals, isError, retry]);
};
