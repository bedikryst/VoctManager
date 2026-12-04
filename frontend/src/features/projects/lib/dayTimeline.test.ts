/**
 * @file dayTimeline.test.ts
 * @description The panel's half of a two-implementation contract. The concert
 * day is ordered, clocked and merged here for the live editor and again in
 * `backend/roster/domain/day_timeline.py` for the printed sheet, so both suites
 * replay the same fixture (`order`, `clocks`, `cases`) and this file fails the
 * moment the panel reads a day differently from the PDF.
 * @module features/projects/lib/dayTimeline.test
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  buildDayTimeline,
  groupDayTimeline,
  isMultiDayTimeline,
  orderPoints,
  placedHours,
  placePoints,
  planDayDate,
  pointAtClock,
  pointCalls,
  type DayTimelineEntry,
  type PlanReader,
} from "./dayTimeline";

interface FixturePoint {
  readonly time: string;
  readonly title: string;
  readonly minutes?: number;
  readonly day?: number;
}

interface OrderCase {
  readonly name: string;
  readonly points: readonly FixturePoint[];
  readonly expected: readonly string[];
}

interface ClocksCase {
  readonly name: string;
  readonly points: readonly FixturePoint[];
  readonly hours: readonly string[];
  readonly derived: readonly boolean[];
  readonly overlaps: readonly boolean[];
}

interface TimelineCase {
  readonly name: string;
  readonly concertTime: string | null;
  readonly callTime: string | null;
  readonly points: readonly FixturePoint[];
  readonly expected: readonly string[];
}

interface Point {
  readonly title: string;
  readonly day: number;
  readonly starts_at: string | null;
  readonly minutes: number | null;
}

const fixtureUrl = new URL("../../../../../backend/roster/domain/day_timeline_cases.json", import.meta.url);
const fixture = JSON.parse(readFileSync(fileURLToPath(fixtureUrl), "utf-8")) as {
  readonly order: readonly OrderCase[];
  readonly clocks: readonly ClocksCase[];
  readonly cases: readonly TimelineCase[];
};

const toPoint = ({ time, title, minutes, day }: FixturePoint): Point => ({
  title,
  day: day ?? 0,
  starts_at: time || null,
  minutes: minutes ?? null,
});

const placement = (entries: readonly DayTimelineEntry<Point>[]): string[] =>
  entries.map((entry) => (entry.kind === "point" ? entry.placed.point.title : entry.kind));

describe("the shared fixture with the backend", () => {
  it.each(fixture.order.map((testCase) => [testCase.name, testCase] as const))("order: %s", (_name, testCase) => {
    expect(orderPoints(testCase.points.map(toPoint)).map((point) => point.title)).toEqual([...testCase.expected]);
  });

  it.each(fixture.clocks.map((testCase) => [testCase.name, testCase] as const))("clocks: %s", (_name, testCase) => {
    const placed = placePoints(testCase.points.map(toPoint));
    expect(placed.map(placedHours)).toEqual([...testCase.hours]);
    expect(placed.map((point) => point.derived)).toEqual([...testCase.derived]);
    expect(placed.map((point) => point.overlaps)).toEqual([...testCase.overlaps]);
  });

  it.each(fixture.cases.map((testCase) => [testCase.name, testCase] as const))("merge: %s", (_name, testCase) => {
    const entries = buildDayTimeline({
      points: placePoints(testCase.points.map(toPoint)),
      callTime: testCase.callTime,
      concertTime: testCase.concertTime,
    });
    expect(placement(entries)).toEqual([...testCase.expected]);
  });

  it("carries every block", () => {
    expect(fixture.order.length).toBeGreaterThan(0);
    expect(fixture.clocks.length).toBeGreaterThan(0);
    expect(fixture.cases.length).toBeGreaterThan(0);
  });
});

const point = (time: string, title: string, day = 0, minutes: number | null = null): Point => ({
  title,
  day,
  starts_at: time || null,
  minutes,
});

const timeline = (points: readonly Point[], callTime: string | null, concertTime: string | null) =>
  buildDayTimeline({ points: placePoints(orderPoints(points)), callTime, concertTime });

describe("the plan's days", () => {
  it("places a point the evening before against a call that evening", () => {
    const entries = timeline([point("18:00", "wyjazd", -1), point("20:00", "kolacja", -1)], "2026-10-10T19:00", "2026-10-11T13:30");

    expect(placement(entries)).toEqual(["wyjazd", "call", "kolacja", "concert"]);
    expect(entries.map((entry) => entry.dayOffset)).toEqual([-1, -1, -1, 0]);
  });

  it("groups a trip by day without splitting one", () => {
    const entries = timeline(
      [point("14:00", "wyjazd", -1), point("19:00", "próba akustyczna", -1), point("09:00", "śniadanie")],
      "2026-10-10T21:00",
      "2026-10-11T13:30",
    );

    expect(groupDayTimeline(entries).map((group) => [group.dayOffset, placement(group.entries)])).toEqual([
      [-1, ["wyjazd", "próba akustyczna", "call"]],
      [0, ["śniadanie", "concert"]],
    ]);
  });

  it("calls a plan multi-day when any entry leaves concert day", () => {
    expect(isMultiDayTimeline(timeline([point("18:00", "rozśpiewanie")], "2026-10-11T17:00", "2026-10-11T19:00"))).toBe(false);
    // The call alone is enough: there is no switch for a trip.
    expect(isMultiDayTimeline(timeline([], "2026-10-10T19:00", "2026-10-11T11:00"))).toBe(true);
    expect(isMultiDayTimeline(timeline([point("19:00", "próba akustyczna", -1)], null, "2026-10-11T11:00"))).toBe(true);
  });

  it("dates a day from the concert's calendar date, across a DST change", () => {
    // Summer time ends in Warsaw on 2026-10-25; the day before is still the
    // 24th, whatever the offset of either instant.
    expect(planDayDate("2026-10-25T19:00", -1)?.toISOString()).toBe("2026-10-24T00:00:00.000Z");
    expect(planDayDate("2026-10-25T19:00", 1)?.toISOString()).toBe("2026-10-26T00:00:00.000Z");
    expect(planDayDate("", -1)).toBeNull();
  });
});

describe("pointAtClock", () => {
  const entries = timeline(
    [point("16:30", "próba akustyczna", 0, 60), point("", "przerwa", 0, 30), point("19:00", "przebranie")],
    "2026-12-12T16:15",
    "2026-12-12T20:00",
  );

  it("rules the point that has started and not ended", () => {
    expect(pointAtClock(entries, "2026-12-12T20:00", "2026-12-12T16:45")?.title).toBe("próba akustyczna");
    expect(pointAtClock(entries, "2026-12-12T20:00", "2026-12-12T17:40")?.title).toBe("przerwa");
  });

  it("rules nothing between points or on another day", () => {
    expect(pointAtClock(entries, "2026-12-12T20:00", "2026-12-12T18:30")).toBeNull();
    expect(pointAtClock(entries, "2026-12-12T20:00", "2026-12-11T16:45")).toBeNull();
  });

  it("holds a point without minutes until the next entry with a clock", () => {
    expect(pointAtClock(entries, "2026-12-12T20:00", "2026-12-12T19:30")?.title).toBe("przebranie");
    expect(pointAtClock(entries, "2026-12-12T20:00", "2026-12-12T20:10")).toBeNull();
  });
});

describe("pointCalls", () => {
  const mezzo: PlanReader = { travels: false, sectionLetters: "SA", soloist: true, plays: false };
  const organist: PlanReader = { travels: true, sectionLetters: "", soloist: false, plays: true };

  it("reads who a point is for as the backend does", () => {
    expect(pointCalls({ kind: "WARMUP", called: "SECTIONS", called_sections: "A" }, mezzo)).toBe(true);
    expect(pointCalls({ kind: "TRAVEL", called: "TRAVELLERS", called_sections: "" }, mezzo)).toBe(false);
    expect(pointCalls({ kind: "REHEARSAL", called: "SOLOISTS", called_sections: "" }, mezzo)).toBe(true);
    expect(pointCalls({ kind: "LOAD_IN", called: "CREW", called_sections: "" }, organist)).toBe(false);
    // A warm-up calls the voices only, whatever its `called`.
    expect(pointCalls({ kind: "WARMUP", called: "ALL", called_sections: "" }, organist)).toBe(false);
    expect(pointCalls({ kind: "REHEARSAL", called: "PLAYERS", called_sections: "" }, organist)).toBe(true);
    expect(pointCalls({ kind: "LOAD_IN", called: "CREW", called_sections: "" }, null)).toBe(true);
  });
});
