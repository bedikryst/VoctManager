/**
 * @file dayPlanKinds.test.ts
 * @description Pins the day plan's vocabulary on the panel: a typed name finds
 * its kind in any of the three languages, the tags and change rows read as the
 * printed sheet's do, and the typical day counts back from the event's hour
 * with the flowing points left unclocked.
 * @module features/projects/lib/dayPlanKinds.test
 */

import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";

import { parsePlanText } from "@/features/rehearsals/lib/planText";
import type { DayPlanWord } from "@/shared/types";
import {
  calledTag,
  dayPlanChangeLabel,
  kindOfName,
  kindOpeningName,
  typicalDay,
} from "./dayPlanKinds";
import { dayLineReader, dayPlanMatcher, nameOfTextRow, resolveTypedName } from "./dayPlanText";

/** The Polish fallbacks, interpolated: what a session without a catalogue reads. */
const t = ((_key: string, fallback: string, values?: Record<string, string>) =>
  fallback.replace(/\{\{(\w+)\}\}/gu, (_match, name: string) => values?.[name] ?? "")) as unknown as TFunction;

describe("kinds by name", () => {
  it("finds a kind by its name in any of the three languages", () => {
    expect(kindOfName("rozspiewanie")).toBe("WARMUP");
    expect(kindOfName("Mise en voix")).toBe("WARMUP");
    expect(kindOfName("SOUND CHECK")).toBe("SOUNDCHECK");
    expect(kindOfName("Séance d'enregistrement")).toBe("SESSION");
    expect(kindOfName("Obiad")).toBeNull();
  });

  it("reads the longest kind's name opening a word of its own", () => {
    expect(kindOpeningName("Próba akustyczna w kościele")).toBe("SOUNDCHECK");
    expect(kindOpeningName("Próba z organistą")).toBe("REHEARSAL");
    expect(kindOpeningName("Rozśpiewanie")).toBeNull();
  });
});

describe("tags and change rows", () => {
  it("joins the sections with the conjunction", () => {
    expect(calledTag(t, "SECTIONS", "SA")).toBe("tylko soprany i alty");
    expect(calledTag(t, "SECTIONS", "TSA")).toBe("tylko soprany, alty i tenory");
    expect(calledTag(t, "ALL", "")).toBe("");
  });

  it("names a kind point's change row by its key", () => {
    expect(dayPlanChangeLabel(t, "warmup")).toBe("Rozśpiewanie");
    expect(dayPlanChangeLabel(t, "soundcheck:-1#2")).toBe("Próba akustyczna");
    expect(dayPlanChangeLabel(t, "warmup@SA")).toBe("Rozśpiewanie, tylko soprany i alty");
    expect(dayPlanChangeLabel(t, "travel:-1@travellers")).toBe("Przejazd, dla jadących");
    expect(dayPlanChangeLabel(t, "day_plan")).toBeNull();
    expect(dayPlanChangeLabel(t, "call_time")).toBeNull();
  });
});

describe("Wpisz listą for the day", () => {
  // 2026-12-12 is a Saturday.
  const readDay = dayLineReader("2026-12-12T19:00");
  const words: readonly DayPlanWord[] = [{ kind: "MEAL", label: "Obiad w klasztorze" }];

  it("reads a line that is only a day", () => {
    expect(readDay("Piątek")).toBe(-1);
    expect(readDay("vendredi")).toBe(-1);
    expect(readDay("Niedziela:")).toBe(1);
    expect(readDay("12.12")).toBe(0);
    expect(readDay("Pt, 11.12.2026")).toBe(-1);
    expect(readDay("dzień przed")).toBe(-1);
    expect(readDay("la veille")).toBe(-1);
    expect(readDay("20.12")).toBeNull();
    expect(readDay("Koncert 12.12")).toBeNull();
    expect(readDay("Próba")).toBeNull();
  });

  it("reads a list into points and days", () => {
    const lines = parsePlanText(
      "Piątek\n19:00 Mise en voix 20'\nSobota\n16:30 Próba akustyczna w kościele 60'\nprzerwa 30'\nobiad w klasztorze\nKolacja",
      dayPlanMatcher(t, words),
      readDay,
    );
    expect(
      lines.map((line) => (line.kind === "row" ? [nameOfTextRow(line.row), line.row.day, line.row.startsAt] : line.kind)),
    ).toEqual([
      "day",
      [{ kind: "WARMUP", label: "" }, -1, "19:00"],
      "day",
      [{ kind: "SOUNDCHECK", label: "Próba akustyczna w kościele" }, 0, "16:30"],
      [{ kind: "BREAK", label: "" }, 0, null],
      [{ kind: "MEAL", label: "Obiad w klasztorze" }, 0, null],
      [{ kind: "", label: "Kolacja" }, 0, null],
    ]);
  });

  it("keeps the kind behind a word typed over it", () => {
    expect(resolveTypedName("Akustyka", "SOUNDCHECK", words)).toEqual({ kind: "SOUNDCHECK", label: "Akustyka" });
    expect(resolveTypedName("posiłek", "SOUNDCHECK", words)).toEqual({ kind: "MEAL", label: "" });
    expect(resolveTypedName("Kolacja", "", words)).toEqual({ kind: "", label: "Kolacja" });
  });
});

describe("typicalDay", () => {
  it("lays a concert from its hour, the flowing points without a clock", () => {
    expect(typicalDay("CONCERT", "2026-12-12T19:00")).toEqual({
      points: [
        { kind: "SOUNDCHECK", day: 0, startsAt: "16:30", minutes: 60 },
        { kind: "BREAK", day: 0, startsAt: null, minutes: 30 },
        { kind: "DRESSING", day: 0, startsAt: null, minutes: 15 },
        { kind: "WARMUP", day: 0, startsAt: "18:20", minutes: 20 },
      ],
      callTime: "2026-12-12T16:15",
    });
  });

  it("lays a Mass with the church's rehearsal", () => {
    expect(typicalDay("MASS", "2026-12-13T11:00")?.points.map((point) => [point.kind, point.startsAt])).toEqual([
      ["REHEARSAL", "09:30"],
      ["DRESSING", "10:20"],
      ["WARMUP", null],
    ]);
  });

  it("crosses midnight back to the day before", () => {
    expect(typicalDay("OTHER", "2026-12-13T00:20")).toEqual({
      points: [{ kind: "WARMUP", day: -1, startsAt: "23:40", minutes: 20 }],
      callTime: "2026-12-12T23:25",
    });
  });

  it("has nothing to count from without an hour", () => {
    expect(typicalDay("CONCERT", "")).toBeNull();
  });
});
