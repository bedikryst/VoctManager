/**
 * @file useSingerProject.ts
 * @description What a singer's shelf and home rest on, read from their two
 * personal read-models: the songbook (`useArtistMaterialsDashboard`), which
 * holds the projects they are cast in, and the schedule
 * (`useScheduleDashboard`), which holds the evenings they are called to. Both
 * answer for the previewed member inside a preview.
 *
 * - `useSingerProject` is one project's songbook entry and its rehearsals for
 *   this reader, the next of them first-class.
 * - `useSingerHome` resolves home: the project in preparation whose next event
 *   (a rehearsal or the performance) comes soonest, the last finished project,
 *   and the next date anywhere in the calendar for an empty shelf.
 *
 * Either read failing with nothing cached is `isError`: the answer would be
 * wrong without it (no project, or no date in the calendar), so the page
 * offers `retry`, which asks again only for what failed.
 * @module features/materials/hooks/useSingerProject
 */

import { useCallback, useMemo } from "react";
import type { UseQueryResult } from "@tanstack/react-query";

import { useScheduleDashboard } from "@/features/schedule/api/schedule.queries";
import { useScheduleSubject } from "@/features/schedule/hooks/useScheduleSubject";
import type {
  ScheduleDashboardItem,
  ScheduleDashboardRehearsalItem,
} from "@/features/schedule/types/schedule.dto";

import { useArtistMaterialsDashboard } from "../api/materials.queries";
import type { MaterialsDashboardItem } from "../types/materials.dto";

const ACTIVE = "ACTIVE";
const DONE = "DONE";

/** How long an event without a stated end still counts as ahead: an evening. */
const EVENT_GRACE_MS = 4 * 60 * 60 * 1000;

const startOf = (item: ScheduleDashboardItem): number =>
  new Date(item.type === "REHEARSAL" ? item.rehearsal.date_time : item.project.date_time).getTime();

const endOf = (item: ScheduleDashboardItem): number => {
  if (item.type === "REHEARSAL" && item.rehearsal.end_date_time) {
    return new Date(item.rehearsal.end_date_time).getTime();
  }
  return startOf(item) + EVENT_GRACE_MS;
};

const projectOf = (item: ScheduleDashboardItem): string =>
  String(item.type === "REHEARSAL" ? item.rehearsal.project : item.project.id);

/** Events still ahead (or under way), soonest first. */
const ahead = (items: readonly ScheduleDashboardItem[], now: number): ScheduleDashboardItem[] =>
  items.filter((item) => endOf(item) >= now).sort((a, b) => startOf(a) - startOf(b));

type Read = Pick<UseQueryResult<unknown>, "isError" | "data" | "refetch">;

/** A read that failed and left nothing to show. */
const failed = (query: Read): boolean => query.isError && query.data === undefined;

/** Whether the two reads failed, and a retry that asks again for what failed. */
const useReadsRecovery = (
  materials: Read,
  schedule: Read,
): { readonly isError: boolean; readonly retry: () => void } => {
  const materialsFailed = failed(materials);
  const scheduleFailed = failed(schedule);
  const { refetch: refetchMaterials } = materials;
  const { refetch: refetchSchedule } = schedule;
  const retry = useCallback((): void => {
    if (materialsFailed) void refetchMaterials();
    if (scheduleFailed) void refetchSchedule();
  }, [materialsFailed, scheduleFailed, refetchMaterials, refetchSchedule]);
  return { isError: materialsFailed || scheduleFailed, retry };
};

export interface SingerProject {
  readonly isLoaded: boolean;
  /** A read failed and nothing is cached. */
  readonly isError: boolean;
  readonly retry: () => void;
  /** The songbook's entry, or null when this reader is not cast in it. */
  readonly entry: MaterialsDashboardItem | null;
  /** The reader's rehearsals of this project, in date order. */
  readonly rehearsals: readonly ScheduleDashboardRehearsalItem[];
  /** The first of them that has not ended. */
  readonly next: ScheduleDashboardRehearsalItem | null;
}

export const useSingerProject = (projectId: string): SingerProject => {
  const subject = useScheduleSubject();
  const materials = useArtistMaterialsDashboard();
  const schedule = useScheduleDashboard(subject?.key);
  const { isError, retry } = useReadsRecovery(materials, schedule);

  return useMemo(() => {
    const entry = (materials.data ?? []).find((item) => String(item.project.id) === projectId) ?? null;
    const rehearsals = (schedule.data ?? [])
      .filter((item): item is ScheduleDashboardRehearsalItem => item.type === "REHEARSAL")
      .filter((item) => String(item.rehearsal.project) === projectId)
      .sort((a, b) => startOf(a) - startOf(b));
    const now = Date.now();
    const next = rehearsals.find((item) => endOf(item) >= now) ?? null;
    return {
      isLoaded: materials.data !== undefined && (schedule.data !== undefined || subject === undefined),
      isError,
      retry,
      entry,
      rehearsals,
      next,
    };
  }, [materials.data, schedule.data, subject, projectId, isError, retry]);
};

export interface SingerHome {
  readonly isLoaded: boolean;
  /** A read failed and nothing is cached. */
  readonly isError: boolean;
  readonly retry: () => void;
  /** The project home opens, or null when the shelf is empty. */
  readonly projectId: string | null;
  /** The last finished project, for the empty shelf's closed folder. */
  readonly lastClosed: MaterialsDashboardItem | null;
  /** The next date anywhere in the reader's calendar. */
  readonly nextInCalendar: ScheduleDashboardItem | null;
}

/**
 * `withSongbook` is false for a reader with no seat to sing from (a crew
 * account): their shelf is empty, and only the calendar is read.
 */
export const useSingerHome = (withSongbook = true): SingerHome => {
  const subject = useScheduleSubject();
  const materials = useArtistMaterialsDashboard(withSongbook);
  const schedule = useScheduleDashboard(subject?.key);
  const { isError, retry } = useReadsRecovery(materials, schedule);

  return useMemo(() => {
    const items = materials.data ?? [];
    const now = Date.now();
    const events = ahead(schedule.data ?? [], now);
    const shelf = items.filter((item) => item.project.status === ACTIVE);

    // The rule is time, not memory: tonight's rehearsal beats the project
    // looked at yesterday. A project with nothing ahead (its day passed, not
    // yet closed) yields to any that has, and among those the latest wins.
    const rank = (item: MaterialsDashboardItem): readonly [number, number] => {
      const event = events.find((candidate) => projectOf(candidate) === String(item.project.id));
      if (event) return [0, startOf(event)];
      const own = new Date(item.project.date_time).getTime();
      if (!Number.isNaN(own) && own + EVENT_GRACE_MS >= now) return [0, own];
      return [1, Number.isNaN(own) ? 0 : -own];
    };
    const ranked = [...shelf].sort((a, b) => {
      const [groupA, keyA] = rank(a);
      const [groupB, keyB] = rank(b);
      return groupA - groupB || keyA - keyB;
    });

    const lastClosed =
      items
        .filter((item) => item.project.status === DONE)
        .sort((a, b) => b.project.date_time.localeCompare(a.project.date_time))[0] ?? null;

    return {
      isLoaded:
        (!withSongbook || materials.data !== undefined) && (schedule.data !== undefined || subject === undefined),
      isError,
      retry,
      projectId: ranked[0] ? String(ranked[0].project.id) : null,
      lastClosed,
      nextInCalendar: events[0] ?? null,
    };
  }, [materials.data, schedule.data, subject, withSongbook, isError, retry]);
};
