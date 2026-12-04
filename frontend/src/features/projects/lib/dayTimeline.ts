/**
 * @file dayTimeline.ts
 * @description The concert day's plan as one axis: the two anchors a producer
 * plans around, the call time and the downbeat, merged with the plan's points
 * between them.
 * Time is the rehearsal plan's recipe (DP6): a point with a clock is a promise,
 * a point without one starts where the point above it in its day ends, and has
 * no clock when that point has no minutes or when it opens its day. Minutes
 * give the end. A clock earlier than the end above it is an overlap, marked and
 * kept where it is.
 * Concert day is the frame. A point carries a bare clock on the day its `day`
 * offset names, and an anchor a real date placed by its distance from the
 * concert's, so a trip's departure the day before opens the list. Ordering is
 * the only warning this needs: a point that lands before the call or after the
 * downbeat renders outside the anchors.
 * The order is `order_points`, the clocks `place_points` and the merge
 * `build_day_timeline`, all in `backend/roster/domain/day_timeline.py`; both
 * suites replay `day_timeline_cases.json`, so the panel and the printed sheet
 * cannot read one plan two ways without a red test.
 * @module features/projects/lib/dayTimeline
 */

import { toZonedWallClock } from "@/shared/lib/time/timezone";
import type { DayPlanCalled, DayPlanKind, Project } from "@/shared/types";

/** Length of the `yyyy-MM-ddTHH:mm` wall-clock value a date field holds. */
const LOCAL_INPUT_LENGTH = 16;
const MINUTES_PER_DAY = 24 * 60;
const LAST_MINUTE_OF_DAY = MINUTES_PER_DAY - 1;
const MS_PER_DAY = 86_400_000;
/** The choir's own zone, for a project stored before the field was required. */
const DEFAULT_TIMEZONE = "Europe/Warsaw";
/** Between the two ends of a point's hours, as every surface prints them. */
export const HOURS_DASH = "–";

/** The days a plan may reach, counted from concert day (`MIN_DAY_OFFSET` / `MAX_DAY_OFFSET`). */
export const MIN_DAY_OFFSET = -3;
export const MAX_DAY_OFFSET = 3;

/** Every day a plan may reach, in order: the day select's options. */
export const PLAN_DAY_OFFSETS: readonly number[] = Array.from(
  { length: MAX_DAY_OFFSET - MIN_DAY_OFFSET + 1 },
  (_, index) => MIN_DAY_OFFSET + index,
);

export const clampDayOffset = (dayOffset: number): number =>
  Math.min(Math.max(dayOffset, MIN_DAY_OFFSET), MAX_DAY_OFFSET);

/** What the time rule reads of a point: its day, its own clock and its length. */
export interface PlanTimed {
  readonly day: number;
  /** `HH:MM` or `HH:MM:SS` on the point's day; null or `""` takes the start from the point above. */
  readonly starts_at: string | null;
  readonly minutes: number | null;
}

/**
 * A point with the clock it actually runs on. `start` and `end` are minutes
 * from the start of the point's own day; an end past midnight is simply larger
 * than a day. `derived` is a start taken from the point above, drawn muted as a
 * consequence rather than a promise; `overlaps` a clock earlier than the end of
 * the point above it.
 */
export interface PlacedPoint<T extends PlanTimed> {
  readonly point: T;
  readonly start: number | null;
  readonly end: number | null;
  readonly derived: boolean;
  readonly overlaps: boolean;
}

export type DayAnchorKind = "call" | "concert";

export interface DayTimelineAnchor {
  readonly kind: DayAnchorKind;
  /** Wall-clock time in the project's timezone. */
  readonly time: string;
  /** Days from the concert day: 0 same day, -1 the evening before, +1 after. */
  readonly dayOffset: number;
}

export interface DayTimelinePoint<T extends PlanTimed> {
  readonly kind: "point";
  readonly placed: PlacedPoint<T>;
  readonly dayOffset: number;
}

export type DayTimelineEntry<T extends PlanTimed> = DayTimelineAnchor | DayTimelinePoint<T>;

interface WallClock {
  /** Whole days since the epoch: a calendar index, never an instant. */
  readonly dayIndex: number;
  readonly minutes: number;
}

/**
 * Reads the calendar fields, not an instant. The value is already wall-clock in
 * the project's timezone, so parsing it into a `Date` would re-apply the
 * browser's own offset and let a DST boundary distort every difference taken
 * from it.
 */
const parseLocalInput = (value?: string | null): WallClock | null => {
  if (!value || value.length < LOCAL_INPUT_LENGTH) {
    return null;
  }

  const parts = [
    Number(value.slice(0, 4)),
    Number(value.slice(5, 7)),
    Number(value.slice(8, 10)),
    Number(value.slice(11, 13)),
    Number(value.slice(14, 16)),
  ];

  if (parts.some((part) => Number.isNaN(part))) {
    return null;
  }

  const [year, month, day, hours, minutes] = parts;

  return {
    dayIndex: Date.UTC(year, month - 1, day) / MS_PER_DAY,
    minutes: hours * 60 + minutes,
  };
};

/** Minutes since midnight of an `HH:MM` or `HH:MM:SS` clock; null for anything else. */
export const parseClock = (value: string | null | undefined): number | null => {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/u.exec((value ?? "").trim());
  if (!match) return null;
  const total = Number(match[1]) * 60 + Number(match[2]);
  return Number(match[2]) < 60 && total < MINUTES_PER_DAY ? total : null;
};

/** `HH:MM` for minutes from the start of a day; a later day wraps. */
export const formatClock = (minutes: number): string => {
  const wrapped = ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
};

/** The point's opening clock, `""` without one. */
export const placedClock = <T extends PlanTimed>(placed: PlacedPoint<T>): string =>
  placed.start === null ? "" : formatClock(placed.start);

/** Both ends joined by an en dash, the start alone without minutes, `""` without a clock. */
export const placedHours = <T extends PlanTimed>(placed: PlacedPoint<T>): string => {
  if (placed.start === null) return "";
  if (placed.end === null) return formatClock(placed.start);
  return `${formatClock(placed.start)}${HOURS_DASH}${formatClock(placed.end)}`;
};

/**
 * The plan in the order every surface reads it: by day, then by the clock that
 * heads each run. A run is a point with a clock and the unclocked points under
 * it on the same day, which travel with it as a rehearsal's rows flow under
 * their anchor: a `17:30` typed below never tears a break away from the sound
 * check it follows. Unclocked points that open their day form a run of their
 * own, first in that day; runs with the same clock keep the order they came in.
 * The editor sorts on commit by this rule and the server on save.
 */
export const orderPoints = <T extends PlanTimed>(points: readonly T[]): T[] => {
  const runs: { readonly day: number; readonly head: number; readonly index: number; readonly points: T[] }[] = [];
  const currentByDay = new Map<number, T[]>();

  points.forEach((point, index) => {
    const clock = parseClock(point.starts_at);
    const current = currentByDay.get(point.day);
    if (clock !== null || current === undefined) {
      const run: T[] = [point];
      currentByDay.set(point.day, run);
      runs.push({ day: point.day, head: clock ?? -1, index, points: run });
    } else {
      current.push(point);
    }
  });

  return runs
    .sort((left, right) => left.day - right.day || left.head - right.head || left.index - right.index)
    .flatMap((run) => run.points);
};

/** The clock each point runs on, in the order given (`orderPoints`). */
export const placePoints = <T extends PlanTimed>(points: readonly T[]): PlacedPoint<T>[] => {
  let previousDay: number | null = null;
  let previousEnd: number | null = null;

  return points.map((point) => {
    if (point.day !== previousDay) {
      previousDay = point.day;
      previousEnd = null;
    }
    const clock = parseClock(point.starts_at);
    const start = clock ?? previousEnd;
    const derived = clock === null && previousEnd !== null;
    const overlaps = clock !== null && previousEnd !== null && clock < previousEnd;
    const end = start !== null && point.minutes ? start + point.minutes : null;
    previousEnd = end;
    return { point, start, end, derived, overlaps };
  });
};

/**
 * Where an anchor goes when it shares a minute with a point: the call opens the
 * day, so it precedes one; the downbeat closes it, so it follows one.
 */
const ANCHOR_NUDGE: Record<DayAnchorKind, number> = { call: -0.5, concert: 0.5 };

/** Minutes from the start of concert day, so every day of a plan shares one axis. */
const anchorSortKey = (anchor: DayTimelineAnchor): number =>
  anchor.dayOffset * MINUTES_PER_DAY + (parseClock(anchor.time) ?? 0) + ANCHOR_NUDGE[anchor.kind];

const buildAnchor = (
  kind: DayAnchorKind,
  value: string | null | undefined,
  concertDayIndex: number | null,
): DayTimelineAnchor | null => {
  const parsed = parseLocalInput(value);
  if (!parsed) return null;
  return {
    kind,
    time: formatClock(parsed.minutes),
    dayOffset: concertDayIndex === null ? 0 : parsed.dayIndex - concertDayIndex,
  };
};

export interface DayTimelineInput<T extends PlanTimed> {
  /** The points placed, in their order (`placePoints(orderPoints(…))`). */
  readonly points: readonly PlacedPoint<T>[];
  readonly callTime?: string | null;
  readonly concertTime?: string | null;
}

/**
 * Merges the anchors INTO the points without reordering the points: the editor
 * sorts on commit rather than on keystroke, so a half-typed time cannot yank
 * the row being edited out from under the cursor.
 *
 * A point without a clock keeps its predecessor's position, so it stays
 * between the same neighbours instead of collapsing to the start of the day.
 * The position is clamped to the point's own day: every surface groups the plan
 * under a heading per day, and an entry placed on a neighbouring day would split
 * its day's group in two. The seed is the start of the earliest day, so a first
 * point without a clock opens its day.
 */
export const buildDayTimeline = <T extends PlanTimed>({
  points,
  callTime,
  concertTime,
}: DayTimelineInput<T>): DayTimelineEntry<T>[] => {
  const concertDayIndex = parseLocalInput(concertTime)?.dayIndex ?? null;
  const anchors = [
    buildAnchor("call", callTime, concertDayIndex),
    buildAnchor("concert", concertTime, concertDayIndex),
  ]
    .filter((anchor): anchor is DayTimelineAnchor => anchor !== null)
    .sort((left, right) => anchorSortKey(left) - anchorSortKey(right));

  let carried = MIN_DAY_OFFSET * MINUTES_PER_DAY;
  const keyed = points.map((placed) => {
    const dayStart = placed.point.day * MINUTES_PER_DAY;
    carried =
      placed.start === null
        ? Math.min(Math.max(carried, dayStart), dayStart + LAST_MINUTE_OF_DAY)
        : dayStart + placed.start;
    return { placed, key: carried };
  });

  const entries: DayTimelineEntry<T>[] = [];
  let nextAnchor = 0;

  keyed.forEach(({ placed, key }) => {
    while (nextAnchor < anchors.length && anchorSortKey(anchors[nextAnchor]) < key) {
      entries.push(anchors[nextAnchor]);
      nextAnchor += 1;
    }
    entries.push({ kind: "point", placed, dayOffset: placed.point.day });
  });

  return [...entries, ...anchors.slice(nextAnchor)];
};

/** One day of a plan, in order, under the heading a multi-day plan gives it. */
export interface DayTimelineGroup<T extends PlanTimed> {
  readonly dayOffset: number;
  readonly entries: readonly DayTimelineEntry<T>[];
}

/**
 * The merged plan cut at every change of day, for the surfaces that head each
 * day of a trip with its date. Consecutive runs, not a bucket per offset: the
 * merge clamps every entry to its own day, so a day's run is never split.
 */
export const groupDayTimeline = <T extends PlanTimed>(
  entries: readonly DayTimelineEntry<T>[],
): DayTimelineGroup<T>[] => {
  const groups: { dayOffset: number; entries: DayTimelineEntry<T>[] }[] = [];

  entries.forEach((entry) => {
    const current = groups[groups.length - 1];
    if (current && current.dayOffset === entry.dayOffset) {
      current.entries.push(entry);
    } else {
      groups.push({ dayOffset: entry.dayOffset, entries: [entry] });
    }
  });

  return groups;
};

/**
 * Whether the plan reaches past concert day, any entry and the call included.
 * There is no switch for a trip: a plan with a point the evening before is one,
 * and every surface then titles it a trip and heads each day with its date.
 */
export const isMultiDayTimeline = <T extends PlanTimed>(entries: readonly DayTimelineEntry<T>[]): boolean =>
  entries.some((entry) => entry.dayOffset !== 0);

/** The entry's opening minute on the plan's one axis, null for a point without a clock. */
const axisMinute = <T extends PlanTimed>(entry: DayTimelineEntry<T>): number | null => {
  if (entry.kind === "point") {
    return entry.placed.start === null ? null : entry.dayOffset * MINUTES_PER_DAY + entry.placed.start;
  }
  const clock = parseClock(entry.time);
  return clock === null ? null : entry.dayOffset * MINUTES_PER_DAY + clock;
};

/**
 * The point the clock has reached, ruled in ink as on a rehearsal: the last
 * point that has started and has not ended. A point without minutes lasts
 * until the next entry with a clock, or to the end of its day.
 * @param now the present as `yyyy-MM-ddTHH:mm` in the project's zone.
 */
export const pointAtClock = <T extends PlanTimed>(
  entries: readonly DayTimelineEntry<T>[],
  concertTime: string | null | undefined,
  now: string,
): T | null => {
  const concert = parseLocalInput(concertTime);
  const at = parseLocalInput(now);
  if (!concert || !at) return null;
  const nowMinute = (at.dayIndex - concert.dayIndex) * MINUTES_PER_DAY + at.minutes;

  let current: T | null = null;
  entries.forEach((entry, index) => {
    if (entry.kind !== "point") return;
    const start = axisMinute(entry);
    if (start === null || start > nowMinute) return;
    const nextStart = entries
      .slice(index + 1)
      .map(axisMinute)
      .find((minute): minute is number => minute !== null && minute > start);
    const end =
      entry.placed.end !== null
        ? entry.dayOffset * MINUTES_PER_DAY + entry.placed.end
        : (nextStart ?? (entry.dayOffset + 1) * MINUTES_PER_DAY);
    if (nowMinute < end) current = entry.placed.point;
  });
  return current;
};

/* ── Who a point is for (DP5) ──────────────────────────────────────────── */

/**
 * What the plan needs to know about one seat to say which points are its own
 * (`day_plan.PlanReader`): whether it travels with the group, the SATB letters
 * it answers a sectional by, whether it holds a solo, whether it plays.
 */
export interface PlanReader {
  readonly travels: boolean;
  readonly sectionLetters: string;
  readonly soloist: boolean;
  readonly plays: boolean;
}

/**
 * Whether a point is due for `reader`; every point is, for the whole plan
 * (`null`). A warm-up calls the voices whatever its `called` says, and a crew
 * point is never a singer's (`day_plan.point_calls`).
 */
export const pointCalls = (
  point: { readonly kind: DayPlanKind | ""; readonly called: DayPlanCalled; readonly called_sections: string },
  reader: PlanReader | null,
): boolean => {
  if (reader === null) return true;
  if (point.called === "CREW") return false;
  if (point.kind === "WARMUP" && reader.plays) return false;
  switch (point.called) {
    case "TRAVELLERS":
      return reader.travels;
    case "SECTIONS":
      return [...reader.sectionLetters].some((letter) => point.called_sections.includes(letter));
    case "SOLOISTS":
      return reader.soloist;
    case "PLAYERS":
      return reader.plays;
    default:
      return true;
  }
};

/** Whether any point of the plan concerns only the travelling party: the plan is a trip's. */
export const hasTravellersPoint = (
  points: readonly { readonly called: DayPlanCalled }[] | null | undefined,
): boolean => (points ?? []).some((point) => point.called === "TRAVELLERS");

/* ── The anchors' fields ───────────────────────────────────────────────── */

/** The `HH:mm` half of a `datetime-local` value, or null when it is incomplete. */
export const readInputTime = (value?: string | null): string | null =>
  value && value.length >= LOCAL_INPUT_LENGTH ? value.slice(11, 16) : null;

/** The `yyyy-MM-dd` half, for deciding whether an anchor needs its date shown. */
export const readInputDate = (value?: string | null): string | null =>
  value && value.length >= LOCAL_INPUT_LENGTH ? value.slice(0, 10) : null;

export const shiftClockTime = (time: string, deltaMinutes: number): string => {
  const minutes = parseClock(time);
  return minutes === null
    ? time
    : formatClock(Math.max(0, Math.min(minutes + deltaMinutes, LAST_MINUTE_OF_DAY)));
};

/**
 * Minutes the call time sits before the downbeat. Negative or zero means the
 * producer has them the wrong way round, and the caller states that instead of
 * the offset. Null when either end is not set yet.
 */
export const getCallOffsetMinutes = (
  callTime?: string | null,
  concertTime?: string | null,
): number | null => {
  const call = parseLocalInput(callTime);
  const concert = parseLocalInput(concertTime);
  if (!call || !concert) return null;
  return (concert.dayIndex - call.dayIndex) * MINUTES_PER_DAY + (concert.minutes - call.minutes);
};

/**
 * The calendar date a day of the plan falls on, as a `Date` at UTC midnight: a
 * calendar index to format with `timeZone: "UTC"`, never an instant. Counted
 * from the concert's own wall-clock date rather than through an instant, which
 * a DST change or the reader's zone would shift by a day. Null while the
 * concert has no date.
 */
export const planDayDate = (concertTime: string | null | undefined, dayOffset: number): Date | null => {
  const concert = parseLocalInput(concertTime);
  return concert ? new Date((concert.dayIndex + dayOffset) * MS_PER_DAY) : null;
};

/**
 * The instant a project stores, read as the wall clock its venue keeps: the
 * `yyyy-MM-ddTHH:mm` shape every function here parses. A stored instant sent
 * through the browser's own offset would move the whole day plan by however far
 * the reader is from the choir. The choir's zone stands in for a row saved
 * before the field was required, and an unusable zone answers empty.
 */
export const toWallClockInput = (value?: string | null, timezone?: string | null): string => {
  if (!value) return "";
  try {
    return toZonedWallClock(new Date(value), timezone || DEFAULT_TIMEZONE);
  } catch {
    return "";
  }
};

/**
 * The stored plan, for every surface that displays rather than edits it. The
 * server stores it ordered; it is ordered again here so a surface never depends
 * on that, then placed and merged with the anchors.
 */
export const buildProjectDayTimeline = (
  project: Pick<Project, "day_plan" | "call_time" | "date_time" | "timezone">,
): DayTimelineEntry<NonNullable<Project["day_plan"]>[number]>[] =>
  buildDayTimeline({
    points: placePoints(orderPoints(project.day_plan ?? [])),
    callTime: toWallClockInput(project.call_time, project.timezone),
    concertTime: toWallClockInput(project.date_time, project.timezone),
  });
