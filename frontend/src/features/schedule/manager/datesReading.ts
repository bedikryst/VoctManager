/**
 * @file datesReading.ts
 * @description Terminy's reading of the calendar read: every rehearsal and
 * performance of the projects in preparation as one list of entries, split
 * into the coming and the past, and the open rolls that fold above them.
 *
 * An evening is past once it is over (`eveningMomentOf`, the evening page's
 * own clock), so the one under way still leads the coming dates; a
 * performance, which has no stated end, once four hours have passed, as in a
 * singer's Kalendarz. An open roll is an evening that is over and still has
 * seats nobody entered: what `Wszyscy obecni` would write.
 * @module features/schedule/manager/datesReading
 */

import { eveningMomentOf } from "@/features/rehearsals/lib/eveningMoment";
import type {
  CalendarEvening,
  CalendarProject,
  ManagerCalendar,
} from "../types/managerCalendar.dto";
import type { RehearsalOrdinal } from "../components/RehearsalRow";

const PERFORMANCE_GRACE_MS = 4 * 60 * 60 * 1000;

export type DatesEntry =
  | {
      readonly kind: "rehearsal";
      readonly id: string;
      readonly at: Date;
      readonly evening: CalendarEvening;
      readonly project: CalendarProject;
      readonly ordinal: RehearsalOrdinal;
    }
  | {
      readonly kind: "concert";
      readonly id: string;
      readonly at: Date;
      readonly project: CalendarProject;
    };

export type RehearsalEntry = Extract<DatesEntry, { kind: "rehearsal" }>;

export interface ManagerDatesView {
  readonly upcoming: readonly DatesEntry[];
  /** Most recent first. */
  readonly past: readonly DatesEntry[];
  /** Oldest first, the order a forgotten week is cleared in. */
  readonly openRolls: readonly RehearsalEntry[];
}

const isOver = (entry: DatesEntry, nowMs: number): boolean =>
  entry.kind === "rehearsal"
    ? eveningMomentOf(entry.evening, nowMs) === "after"
    : nowMs > entry.at.getTime() + PERFORMANCE_GRACE_MS;

/** Every evening's place among its project's rehearsals, counted over all of them. */
const ordinalsOf = (evenings: readonly CalendarEvening[]): Map<string, RehearsalOrdinal> => {
  const byProject = new Map<string, CalendarEvening[]>();
  for (const evening of evenings) {
    byProject.set(evening.project, [...(byProject.get(evening.project) ?? []), evening]);
  }
  const ordinals = new Map<string, RehearsalOrdinal>();
  for (const list of byProject.values()) {
    list
      .sort((left, right) => left.date_time.localeCompare(right.date_time))
      .forEach((evening, index) => ordinals.set(evening.id, { n: index + 1, of: list.length }));
  }
  return ordinals;
};

export const readManagerDates = (
  calendar: ManagerCalendar,
  projectId: string | null,
  nowMs: number,
): ManagerDatesView => {
  const projects = new Map(calendar.projects.map((project) => [project.id, project]));
  const ordinals = ordinalsOf(calendar.evenings);
  const entries: DatesEntry[] = [];

  for (const evening of calendar.evenings) {
    const project = projects.get(evening.project);
    const ordinal = ordinals.get(evening.id);
    if (!project || !ordinal || (projectId && evening.project !== projectId)) continue;
    entries.push({
      kind: "rehearsal",
      id: `REH-${evening.id}`,
      at: new Date(evening.date_time),
      evening,
      project,
      ordinal,
    });
  }
  for (const project of calendar.projects) {
    if (!project.date_time || (projectId && project.id !== projectId)) continue;
    entries.push({ kind: "concert", id: `PROJ-${project.id}`, at: new Date(project.date_time), project });
  }

  const byTime = (left: DatesEntry, right: DatesEntry): number => left.at.getTime() - right.at.getTime();
  const upcoming = entries.filter((entry) => !isOver(entry, nowMs)).sort(byTime);
  const pastAscending = entries.filter((entry) => isOver(entry, nowMs)).sort(byTime);
  const openRolls = pastAscending.filter(
    (entry): entry is RehearsalEntry => entry.kind === "rehearsal" && (entry.evening.roll?.gaps ?? 0) > 0,
  );

  return { upcoming, past: [...pastAscending].reverse(), openRolls };
};

/**
 * The day a week after the evening, at its hour on its own clock, and why it
 * cannot be had: on or after the concert, or a day the project already
 * rehearses. Wall-clock arithmetic, so a week across a change of time keeps
 * the hour. `siblings` are the project's evenings as instants; Kalendarz and
 * a project's Terminy each pass their own.
 */
export const nextWeekOf = (
  evening: { readonly date_time: string; readonly timezone: string },
  concertAt: string | null | undefined,
  siblings: readonly string[],
  wallClock: (iso: string, zone: string) => string,
): { readonly wall: string; readonly refusal: "after_concert" | "taken" | null } => {
  const zone = evening.timezone;
  const [day, clock] = wallClock(evening.date_time, zone).split("T");
  const shifted = new Date(`${day}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + 7);
  const nextDay = shifted.toISOString().slice(0, 10);
  const wall = `${nextDay}T${clock}`;

  const concert = concertAt ? wallClock(concertAt, zone).slice(0, 10) : null;
  if (concert && nextDay >= concert) return { wall, refusal: "after_concert" };
  const taken = siblings.some((dateTime) => wallClock(dateTime, zone).startsWith(nextDay));
  return { wall, refusal: taken ? "taken" : null };
};
