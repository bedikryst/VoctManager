/**
 * @file dayPlanText.ts
 * @description How `Wpisz listą` reads the concert day (DP12), on the parser
 * the rehearsal's plan uses (`features/rehearsals/lib/planText`). A line's
 * title is a kind when it is a kind's name in any of the three languages, the
 * conductor's word when it is one he used before (with its kind), a word of
 * its own behind a kind when a kind's name opens it ("Rozśpiewanie
 * sopranów"), and otherwise a word. A line that is only a day ("Piątek",
 * "12.12", "dzień przed") moves the lines under it to that day.
 * The same reading names a point typed into the editor's name field, so a word
 * means the same thing typed there or in a list.
 * @module features/projects/lib/dayPlanText
 */

import type { TFunction } from "i18next";

import { asLabel, type PlanTextDayReader, type PlanTextMatcher, type PlanTextRow } from "@/features/rehearsals/lib/planText";
import type { DayPlanKind, DayPlanWord } from "@/shared/types";
import { clampDayOffset, MAX_DAY_OFFSET, MIN_DAY_OFFSET } from "./dayTimeline";
import { kindName, kindOfName, kindOpeningName, nameKey } from "./dayPlanKinds";

/** What a point is named by: a kind, a word, or both. */
export interface DayPlanName {
  readonly kind: DayPlanKind | "";
  readonly label: string;
}

/**
 * What a typed name is, or null for a word nothing knows. A name of a kind
 * prints in each reader's language and carries no word; the conductor's
 * earlier word brings its kind back with it.
 */
const knownName = (typed: string, words: readonly DayPlanWord[]): DayPlanName | null => {
  const kind = kindOfName(typed);
  if (kind) return { kind, label: "" };
  const key = nameKey(typed);
  const word = words.find((candidate) => nameKey(candidate.label) === key);
  if (word) return { kind: word.kind, label: word.label };
  const opening = kindOpeningName(typed);
  return opening ? { kind: opening, label: asLabel(typed.trim()) } : null;
};

/**
 * A name typed into the editor's field. A word nothing knows keeps the kind the
 * point already had: a sound check renamed by the producer is still a sound
 * check, and the editor shows the kind behind the word (DP3).
 */
export const resolveTypedName = (
  typed: string,
  current: DayPlanKind | "",
  words: readonly DayPlanWord[],
): DayPlanName => {
  const trimmed = typed.trim();
  if (!trimmed) return { kind: current, label: "" };
  return knownName(trimmed, words) ?? { kind: current, label: asLabel(trimmed) };
};

/** The day plan's matcher for `parsePlanText`. */
export const dayPlanMatcher =
  (t: TFunction, words: readonly DayPlanWord[]): PlanTextMatcher<DayPlanName> =>
  (title) => {
    const name = knownName(title, words);
    if (!name) return null;
    return { value: name, title: name.label || (name.kind ? kindName(t, name.kind) : title), rest: "" };
  };

/**
 * A parsed line as a point's name. A break word the parser set aside is a
 * break: the kind alone when the word is the kind's name, the kind behind the
 * word otherwise ("Pauza", "Przerwa na kawę").
 */
export const nameOfTextRow = (row: PlanTextRow<DayPlanName>): DayPlanName => {
  if (row.match) return row.match;
  if (row.isBreak) return { kind: "BREAK", label: kindOfName(row.label) === "BREAK" ? "" : row.label };
  return { kind: "", label: row.label };
};

/* ── Day lines ─────────────────────────────────────────────────────────── */

/** Days named relative to the concert, as match keys. */
const RELATIVE_DAYS: ReadonlyMap<string, number> = new Map([
  ["dzien przed", -1],
  ["dzien wczesniej", -1],
  ["w przeddzien", -1],
  ["przeddzien", -1],
  ["dzien koncertu", 0],
  ["dzien wydarzenia", 0],
  ["dzien po", 1],
  ["dzien pozniej", 1],
  ["nastepnego dnia", 1],
  ["nazajutrz", 1],
  ["the day before", -1],
  ["day before", -1],
  ["concert day", 0],
  ["the day after", 1],
  ["day after", 1],
  ["la veille", -1],
  ["veille", -1],
  ["jour du concert", 0],
  ["le lendemain", 1],
  ["lendemain", 1],
]);

/** Weekday names and their short forms in the three languages, Sunday first (`getUTCDay`). */
const WEEKDAY_NAMES: readonly (readonly string[])[] = [
  ["niedziela", "niedz", "nd", "sunday", "sun", "dimanche", "dim"],
  ["poniedzialek", "pon", "pn", "monday", "mon", "lundi", "lun"],
  ["wtorek", "wt", "tuesday", "tue", "mardi", "mar"],
  ["sroda", "sr", "wednesday", "wed", "mercredi", "mer"],
  ["czwartek", "czw", "thursday", "thu", "jeudi", "jeu"],
  ["piatek", "pt", "friday", "fri", "vendredi", "ven"],
  ["sobota", "sob", "saturday", "sat", "samedi", "sam"],
];

const WEEKDAY_BY_NAME: ReadonlyMap<string, number> = new Map(
  WEEKDAY_NAMES.flatMap((names, weekday) => names.map((name) => [name, weekday] as const)),
);

const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;

/** A weekday, a date (`12.12`, `12.12.2026`) or both, and nothing else on the line. */
const DAY_LINE = /^(?:([a-z]+) ?)?(?:(\d{1,2}) (\d{1,2})(?: (\d{4}|\d{2}))?)?$/u;

/**
 * Reads a line that is only a day as its offset from concert day, within the
 * days a plan may reach. A weekday is the one of that name nearest the concert;
 * a date counts from the concert's date. Without the concert's date only the
 * relative names are read.
 * @param concertTime the concert's `yyyy-MM-ddTHH:mm` wall clock.
 */
export const dayLineReader =
  (concertTime: string | null | undefined): PlanTextDayReader =>
  (line) => {
    const key = nameKey(line);
    if (!key) return null;
    const relative = RELATIVE_DAYS.get(key);
    if (relative !== undefined) return relative;

    const concert =
      concertTime && concertTime.length >= 10
        ? Date.UTC(Number(concertTime.slice(0, 4)), Number(concertTime.slice(5, 7)) - 1, Number(concertTime.slice(8, 10)))
        : Number.NaN;
    if (Number.isNaN(concert)) return null;

    const match = DAY_LINE.exec(key);
    if (!match || (!match[1] && !match[2])) return null;
    const [, weekdayName, day, month, year] = match;
    // "Koncert 12.12" is a point with a date in it, not a day line.
    if (weekdayName && !WEEKDAY_BY_NAME.has(weekdayName)) return null;

    if (day !== undefined && month !== undefined) {
      const concertYear = new Date(concert).getUTCFullYear();
      const years = year ? [year.length === 2 ? 2000 + Number(year) : Number(year)] : [concertYear, concertYear - 1, concertYear + 1];
      for (const candidate of years) {
        const at = Date.UTC(candidate, Number(month) - 1, Number(day));
        const offset = Math.round((at - concert) / MS_PER_DAY);
        if (offset >= MIN_DAY_OFFSET && offset <= MAX_DAY_OFFSET) return offset;
      }
      return null;
    }

    const weekday = weekdayName ? WEEKDAY_BY_NAME.get(weekdayName) : undefined;
    if (weekday === undefined) return null;
    const ahead = (weekday - new Date(concert).getUTCDay() + DAYS_PER_WEEK) % DAYS_PER_WEEK;
    return clampDayOffset(ahead > MAX_DAY_OFFSET ? ahead - DAYS_PER_WEEK : ahead);
  };
