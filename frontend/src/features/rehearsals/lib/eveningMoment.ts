/**
 * @file eveningMoment.ts
 * @description Where an evening stands, which its page reads for its gold and
 * its tuning fork (`.ai/04` § Inside the sheet): before it, during it (from an
 * hour before the start to the end) and after it. An evening with no stated
 * end lasts the four hours the calendar grants it. Also the plan's point the
 * clock has reached while the evening runs, and the words over the page's
 * title: the evening's place in its project and how far away it is.
 * @module features/rehearsals/lib/eveningMoment
 */

import { formatInTimeZone } from "date-fns-tz";

import type { Rehearsal, RehearsalPlanItem } from "@/shared/types";

export type EveningMoment = "before" | "during" | "after";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** The room fills and the fork comes out an hour before the downbeat. */
const UNDER_WAY_LEAD_MS = HOUR_MS;
const UNTIMED_LENGTH_MS = 4 * HOUR_MS;
const FALLBACK_ZONE = "Europe/Warsaw";

type EveningTimes = Pick<Rehearsal, "date_time" | "end_date_time">;

const startMs = (rehearsal: EveningTimes): number => new Date(rehearsal.date_time).getTime();

/** When the evening ends: its stated end, or four hours after the start without one. */
export const eveningEndMs = (rehearsal: EveningTimes): number =>
  rehearsal.end_date_time
    ? new Date(rehearsal.end_date_time).getTime()
    : startMs(rehearsal) + UNTIMED_LENGTH_MS;

/** The one clock every reader asks whether an evening runs: the slip, Kalendarz, its page. */
export const eveningMomentOf = (rehearsal: EveningTimes, nowMs: number): EveningMoment => {
  if (nowMs < startMs(rehearsal) - UNDER_WAY_LEAD_MS) return "before";
  return nowMs <= eveningEndMs(rehearsal) ? "during" : "after";
};

const minutesOfClock = (clock: string): number | null => {
  const match = /^(\d{1,2}):(\d{2})/u.exec(clock);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/**
 * The last main row whose clock has passed on the evening's own day, in its
 * own zone; null before the first clock and off the day. A row without a clock
 * flows under the one above it and is never picked on its own.
 */
export const currentPlanRowId = (
  rows: readonly RehearsalPlanItem[],
  rehearsal: Pick<Rehearsal, "date_time" | "timezone">,
  nowMs: number,
): string | null => {
  const zone = rehearsal.timezone || FALLBACK_ZONE;
  if (formatInTimeZone(nowMs, zone, "yyyy-MM-dd") !== formatInTimeZone(rehearsal.date_time, zone, "yyyy-MM-dd")) {
    return null;
  }
  const now = minutesOfClock(formatInTimeZone(nowMs, zone, "HH:mm"));
  if (now === null) return null;
  let current: string | null = null;
  for (const row of rows) {
    if (row.is_reserve) break;
    const at = row.clock ? minutesOfClock(row.clock) : null;
    if (at === null) continue;
    if (at > now) break;
    current = row.id;
  }
  return current;
};

/**
 * The evening's place among all its project's, as the server counts it for
 * every reader: a singer's calendar holds only the evenings that call them,
 * so counting it there would name the same evening differently per reader.
 */
export const eveningOrdinalOf = (
  rehearsal: Pick<Rehearsal, "project_ordinal" | "project_evenings">,
): { readonly n: number; readonly of: number } | null =>
  rehearsal.project_ordinal && rehearsal.project_evenings
    ? { n: rehearsal.project_ordinal, of: rehearsal.project_evenings }
    : null;

/**
 * How far away the evening is, in the reader's language: "za 2 dni", "jutro",
 * "dzisiaj", "wczoraj" — counted in calendar days of the evening's zone. Null
 * while it runs, which the page says in words of its own.
 */
export const eveningDistanceLabel = (
  rehearsal: Pick<Rehearsal, "date_time" | "end_date_time" | "timezone">,
  nowMs: number,
  language: string,
): string | null => {
  if (eveningMomentOf(rehearsal, nowMs) === "during") return null;
  const zone = rehearsal.timezone || FALLBACK_ZONE;
  const dayOf = (value: number | string): number =>
    Date.parse(`${formatInTimeZone(value, zone, "yyyy-MM-dd")}T00:00:00Z`);
  const days = Math.round((dayOf(rehearsal.date_time) - dayOf(nowMs)) / DAY_MS);
  return new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(days, "day");
};
