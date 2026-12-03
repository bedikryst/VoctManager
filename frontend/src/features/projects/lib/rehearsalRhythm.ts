/**
 * @file rehearsalRhythm.ts
 * @description What `Nowa próba` proposes, read off the project's rhythm
 * (E6 of the shell spec): the weekday, hour, length and room of the project's
 * last rehearsal, on the first free day of that weekday from today, before
 * the concert. "The same weekday after the last rehearsal" would propose a day
 * after the concert when the only rehearsal is the dress rehearsal before it.
 *
 * Days are wall-clock calendar days (`yyyy-MM-dd`) in the evening's zone, and
 * the arithmetic runs on UTC midnights, so a DST change never moves a day.
 * @module features/projects/lib/rehearsalRhythm
 */

import { formatInTimeZone } from "date-fns-tz";

import type { Rehearsal } from "@/shared/types";

/** The proposed hour of a project with no rehearsal to read a rhythm off. */
export const DEFAULT_REHEARSAL_CLOCK = "18:00";

/** How far ahead the first free day is looked for: a season. */
const SEARCH_DAYS = 400;

export const calendarDayOf = (instant: string | Date, timezone: string): string =>
  formatInTimeZone(new Date(instant), timezone, "yyyy-MM-dd");

export const shiftDay = (day: string, days: number): string => {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
};

const weekdayOf = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();

export interface RehearsalProposal {
  /** The rehearsal the rhythm was read off; null on a project with none. */
  readonly basis: Rehearsal | null;
  /** The first free day of the basis' weekday from today, before the
   *  concert; null when there is none, or no basis to read a weekday off. */
  readonly day: string | null;
  readonly clock: string;
  readonly durationMinutes: number | null;
  readonly locationId: string;
  readonly timezone: string;
  /** The days that already hold an evening of the project. */
  readonly taken: ReadonlySet<string>;
  /** The concert's day: a proposal and a series stop before it. */
  readonly concertDay: string | null;
}

interface ProposalInput {
  readonly rehearsals: readonly Rehearsal[];
  readonly concertAt: string | null | undefined;
  readonly concertTimezone: string;
  readonly now: Date;
}

const locationIdOf = (location: Rehearsal["location"]): string => {
  if (!location) return "";
  return typeof location === "string" ? location : String(location.id);
};

export const proposeRehearsal = ({
  rehearsals,
  concertAt,
  concertTimezone,
  now,
}: ProposalInput): RehearsalProposal => {
  const basis =
    [...rehearsals].sort((left, right) => Date.parse(right.date_time) - Date.parse(left.date_time))[0] ??
    null;
  const timezone = basis?.timezone || concertTimezone;
  const clock = basis ? formatInTimeZone(new Date(basis.date_time), timezone, "HH:mm") : DEFAULT_REHEARSAL_CLOCK;
  const taken = new Set(
    rehearsals.map((rehearsal) => calendarDayOf(rehearsal.date_time, rehearsal.timezone || timezone)),
  );
  const concertDay = concertAt ? calendarDayOf(concertAt, concertTimezone) : null;

  let day: string | null = null;
  if (basis) {
    const weekday = weekdayOf(calendarDayOf(basis.date_time, timezone));
    const today = calendarDayOf(now, timezone);
    const nowClock = formatInTimeZone(now, timezone, "HH:mm");
    for (let offset = 0; offset < SEARCH_DAYS; offset += 1) {
      const candidate = shiftDay(today, offset);
      if (concertDay !== null && candidate >= concertDay) break;
      if (weekdayOf(candidate) !== weekday || taken.has(candidate)) continue;
      // Today only while its hour is still ahead.
      if (candidate === today && clock <= nowClock) continue;
      day = candidate;
      break;
    }
  }

  return {
    basis,
    day,
    clock,
    durationMinutes: basis?.duration_minutes ?? null,
    locationId: basis ? locationIdOf(basis.location) : "",
    timezone,
    taken,
    concertDay,
  };
};

export interface SeriesDay {
  readonly day: string;
  /** The project already has an evening that day; it is not offered. */
  readonly isTaken: boolean;
}

/** `Co tydzień do koncertu`: ``first`` and every seventh day after it, up to
 *  the day before the concert. */
export const weeklySeries = (
  first: string,
  concertDay: string | null,
  taken: ReadonlySet<string>,
): SeriesDay[] => {
  if (concertDay === null) return [{ day: first, isTaken: taken.has(first) }];
  const days: SeriesDay[] = [];
  for (let day = first; day < concertDay; day = shiftDay(day, 7)) {
    days.push({ day, isTaken: taken.has(day) });
  }
  return days;
};
