/**
 * @file dayPlanKinds.ts
 * @description The vocabulary of the concert day's plan on the panel: the kinds
 * a point may be, how each is named in the reader's language, who a kind calls
 * until the producer says otherwise, the tag that says who a point is for, the
 * typical day an empty plan is laid from, and the labels of a point's change
 * row in a notification.
 *
 * A kind prints in each reader's language; a word of the point's own prints as
 * typed, for everybody (`docs/specs/panel-day-plan-2026-12.md`, DP3). The kinds,
 * the default calls, the tags and the change keys mirror
 * `backend/roster/domain/day_plan.py`, which prints the same names on the
 * `Karta dnia` and in the messages.
 * @module features/projects/lib/dayPlanKinds
 */

import type { TFunction } from "i18next";

import { foldDiacritics } from "@/shared/lib/text";
import type { DayPlanCalled, DayPlanKind } from "@/shared/types";
import { SECTION_LETTERS } from "./voiceFamilies";
import { PROJECT_EVENT_KIND, type ProjectEventKind } from "../constants/projectDomain";

/** The kinds in the order the editor offers them (`DayPlanKind`). */
export const DAY_PLAN_KINDS: readonly DayPlanKind[] = [
  "WARMUP",
  "SOUNDCHECK",
  "REHEARSAL",
  "SESSION",
  "TRAVEL",
  "LODGING",
  "MEAL",
  "DRESSING",
  "BREAK",
  "LOAD_IN",
  "RECEPTION",
];

const KIND_CODES: ReadonlySet<string> = new Set(DAY_PLAN_KINDS);

export const isDayPlanKind = (value: string): value is DayPlanKind => KIND_CODES.has(value);

/** Each kind's name, as the backend's `pgettext('day plan', …)` names it. */
const KIND_FALLBACK: Readonly<Record<DayPlanKind, string>> = {
  WARMUP: "Rozśpiewanie",
  SOUNDCHECK: "Próba akustyczna",
  REHEARSAL: "Próba",
  SESSION: "Sesja nagraniowa",
  TRAVEL: "Przejazd",
  LODGING: "Zakwaterowanie",
  MEAL: "Posiłek",
  DRESSING: "Przebranie",
  BREAK: "Przerwa",
  LOAD_IN: "Montaż",
  RECEPTION: "Spotkanie po koncercie",
};

/** A kind in the reader's language. */
export const kindName = (t: TFunction, kind: DayPlanKind): string =>
  t(`projects.day_plan.kind.${kind.toLowerCase()}`, KIND_FALLBACK[kind]);

/**
 * The kinds' names in all three languages, read as match keys rather than shown,
 * so a line typed in French finds its kind in a Polish session (DP12). The
 * locales are loaded one at a time, so the names a reader may type are listed
 * here as `planText` lists its break words.
 */
const KIND_NAMES: Readonly<Record<DayPlanKind, readonly string[]>> = {
  WARMUP: ["Rozśpiewanie", "Warm-up", "Mise en voix"],
  SOUNDCHECK: ["Próba akustyczna", "Sound check", "Raccord"],
  REHEARSAL: ["Próba", "Rehearsal", "Répétition"],
  SESSION: ["Sesja nagraniowa", "Recording session", "Séance d’enregistrement"],
  TRAVEL: ["Przejazd", "Travel", "Trajet"],
  LODGING: ["Zakwaterowanie", "Accommodation", "Hébergement"],
  MEAL: ["Posiłek", "Meal", "Repas"],
  DRESSING: ["Przebranie", "Changing", "Habillage"],
  BREAK: ["Przerwa", "Break", "Pause"],
  LOAD_IN: ["Montaż", "Set-up", "Installation"],
  RECEPTION: ["Spotkanie po koncercie", "Reception", "Réception"],
};

/** Words only: diacritics and case folded, punctuation as spaces. */
export const nameKey = (value: string): string =>
  foldDiacritics(value)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const KIND_BY_NAME: ReadonlyMap<string, DayPlanKind> = new Map(
  DAY_PLAN_KINDS.flatMap((kind) => KIND_NAMES[kind].map((name) => [nameKey(name), kind] as const)),
);

/** The kind a typed name is, in any of the three languages; null for any other word. */
export const kindOfName = (typed: string): DayPlanKind | null => KIND_BY_NAME.get(nameKey(typed)) ?? null;

/**
 * The kind a typed name opens with ("Rozśpiewanie sopranów"), the longest name
 * winning, so "Próba akustyczna w kościele" is a sound check and not a
 * rehearsal. Null when no kind's name opens it.
 */
export const kindOpeningName = (typed: string): DayPlanKind | null => {
  const key = nameKey(typed);
  let best: { readonly kind: DayPlanKind; readonly length: number } | null = null;
  for (const [name, kind] of KIND_BY_NAME) {
    if (key.startsWith(`${name} `) && (best === null || name.length > best.length)) {
      best = { kind, length: name.length };
    }
  }
  return best?.kind ?? null;
};

/** Who a kind calls until the producer says otherwise (`day_plan.default_called`). */
export const defaultCalled = (kind: DayPlanKind | ""): DayPlanCalled => {
  if (kind === "TRAVEL" || kind === "LODGING") return "TRAVELLERS";
  if (kind === "LOAD_IN") return "CREW";
  return "ALL";
};

/** The choices of `Kto`, in the order the editor offers them. */
export const DAY_PLAN_CALLED: readonly DayPlanCalled[] = [
  "ALL",
  "TRAVELLERS",
  "SECTIONS",
  "SOLOISTS",
  "PLAYERS",
  "CREW",
];

const CALLED_FALLBACK: Readonly<Record<DayPlanCalled, string>> = {
  ALL: "Wszyscy",
  TRAVELLERS: "Jadący",
  SECTIONS: "Wybrane sekcje",
  SOLOISTS: "Soliści",
  PLAYERS: "Instrumentaliści",
  CREW: "Ekipa",
};

/** A choice of `Kto`, named as the editor offers it. */
export const calledName = (t: TFunction, called: DayPlanCalled): string =>
  t(`projects.day_plan.called.${called.toLowerCase()}`, CALLED_FALLBACK[called]);

const SECTION_NAME_KEY: Readonly<Record<string, readonly [string, string]>> = {
  S: ["rehearsals.voices.sopranos", "Soprany"],
  A: ["rehearsals.voices.altos", "Alty"],
  T: ["rehearsals.voices.tenors", "Tenory"],
  B: ["rehearsals.voices.basses", "Basy"],
};

/**
 * The sections as a phrase with its conjunction, in SATB order: "soprany i
 * alty", "soprany, alty i tenory". A bare comma list after a name that is
 * itself followed by a comma ("Rozśpiewanie, tylko soprany, alty") would read
 * as three things.
 */
export const sectionsPhrase = (t: TFunction, letters: string): string => {
  const names = SECTION_LETTERS.filter((letter) => letters.includes(letter)).map((letter) => {
    const [key, fallback] = SECTION_NAME_KEY[letter] ?? [letter, letter];
    const name = t(key, fallback);
    return `${name.charAt(0).toLocaleLowerCase()}${name.slice(1)}`;
  });
  if (names.length < 2) return names.join("");
  return t("projects.day_plan.sections_join", "{{names}} i {{last}}", {
    names: names.slice(0, -1).join(", "),
    last: names[names.length - 1],
  });
};

/**
 * Who a point is for, as the short tag under its name; empty for a point that
 * is everybody's. The printed sheet's tags, word for word (`called_tag`).
 */
export const calledTag = (t: TFunction, called: DayPlanCalled, sections: string): string => {
  switch (called) {
    case "TRAVELLERS":
      return t("projects.day_plan.tag.travellers", "dla jadących");
    case "SECTIONS":
      return t("projects.day_plan.tag.sections", "tylko {{sections}}", {
        sections: sectionsPhrase(t, sections),
      });
    case "SOLOISTS":
      return t("projects.day_plan.tag.soloists", "dla solistów");
    case "PLAYERS":
      return t("projects.day_plan.tag.players", "dla instrumentalistów");
    case "CREW":
      return t("projects.day_plan.tag.crew", "ekipa");
    default:
      return "";
  }
};

/** What a point is named by: its own word, else its kind in the reader's language. */
export const pointTitle = (
  t: TFunction,
  point: { readonly kind: DayPlanKind | ""; readonly label: string },
): string => point.label.trim() || (point.kind ? kindName(t, point.kind) : "");

/* ── The change keys of a notification (DP9) ───────────────────────────── */

const WHO_SEPARATOR = "@";
const DAY_SEPARATOR = ":";
const ORDINAL_SEPARATOR = "#";

/**
 * A kind point's change row named in the reader's language ("Rozśpiewanie,
 * tylko soprany i alty"), or null when the key is not a day plan key. The key
 * is `kind[:day][#n][@who]` (`day_plan.change_key`); the day is not named,
 * because the row's values carry the date whenever the point is off concert
 * day.
 */
export const dayPlanChangeLabel = (t: TFunction, key: string): string | null => {
  const [identity = "", who = ""] = key.split(WHO_SEPARATOR, 2);
  const code = (identity.split(DAY_SEPARATOR, 1)[0] ?? "").split(ORDINAL_SEPARATOR, 1)[0] ?? "";
  const kind = code.toUpperCase();
  if (!isDayPlanKind(kind)) return null;
  const name = kindName(t, kind);
  if (!who) return name;
  const upper = who.toUpperCase();
  const tag = (DAY_PLAN_CALLED as readonly string[]).includes(upper)
    ? calledTag(t, upper as DayPlanCalled, "")
    : calledTag(t, "SECTIONS", who);
  return tag ? `${name}, ${tag}` : name;
};

/* ── The typical day (DP11) ────────────────────────────────────────────── */

/** One point of the typical day: a kind, minutes before the event, a length. */
interface TypicalStep {
  readonly kind: DayPlanKind;
  readonly before: number;
  readonly minutes: number;
}

const TYPICAL_CONCERT: readonly TypicalStep[] = [
  { kind: "SOUNDCHECK", before: 150, minutes: 60 },
  { kind: "BREAK", before: 90, minutes: 30 },
  { kind: "DRESSING", before: 60, minutes: 15 },
  { kind: "WARMUP", before: 40, minutes: 20 },
];

const TYPICAL_SERVICE: readonly TypicalStep[] = [
  { kind: "REHEARSAL", before: 90, minutes: 45 },
  { kind: "DRESSING", before: 40, minutes: 10 },
  { kind: "WARMUP", before: 30, minutes: 15 },
];

const TYPICAL_OTHER: readonly TypicalStep[] = [{ kind: "WARMUP", before: 40, minutes: 20 }];

const TYPICAL_DAY: Readonly<Record<ProjectEventKind, readonly TypicalStep[]>> = {
  [PROJECT_EVENT_KIND.CONCERT]: TYPICAL_CONCERT,
  [PROJECT_EVENT_KIND.MASS]: TYPICAL_SERVICE,
  [PROJECT_EVENT_KIND.WEDDING]: TYPICAL_SERVICE,
  [PROJECT_EVENT_KIND.OTHER]: TYPICAL_OTHER,
};

/** How long before the first point of the typical day its call is set. */
const TYPICAL_CALL_LEAD_MINUTES = 15;

const MINUTES_PER_DAY = 24 * 60;

/** One point the typical day lays: its kind, day, clock (`HH:MM` or null) and length. */
export interface TypicalPoint {
  readonly kind: DayPlanKind;
  readonly day: number;
  readonly startsAt: string | null;
  readonly minutes: number;
}

export interface TypicalDay {
  readonly points: readonly TypicalPoint[];
  /** The call as `yyyy-MM-ddTHH:mm`, 15 minutes before the first point. */
  readonly callTime: string;
}

const pad = (value: number): string => String(value).padStart(2, "0");

const toClock = (minutes: number): string => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

/**
 * The day an event of this kind usually has, counted back from its hour. A
 * point that starts where the one above it ends carries no clock of its own,
 * so moving the sound check moves the break and the changing after it (DP6).
 * Null without an hour to count from.
 */
export const typicalDay = (
  eventKind: ProjectEventKind | null | undefined,
  concertTime: string | null | undefined,
): TypicalDay | null => {
  if (!concertTime || concertTime.length < 16) return null;
  const year = Number(concertTime.slice(0, 4));
  const month = Number(concertTime.slice(5, 7));
  const date = Number(concertTime.slice(8, 10));
  const event = Number(concertTime.slice(11, 13)) * 60 + Number(concertTime.slice(14, 16));
  if ([year, month, date, event].some((part) => Number.isNaN(part))) return null;

  const steps = TYPICAL_DAY[eventKind ?? PROJECT_EVENT_KIND.CONCERT] ?? TYPICAL_CONCERT;
  let previousEnd: number | null = null;
  const points = steps.map((step): TypicalPoint => {
    const start = event - step.before;
    const day = Math.floor(start / MINUTES_PER_DAY);
    const clock = start - day * MINUTES_PER_DAY;
    const flows = previousEnd === start;
    previousEnd = start + step.minutes;
    return { kind: step.kind, day, startsAt: flows ? null : toClock(clock), minutes: step.minutes };
  });

  const callAt = event - (steps[0]?.before ?? 0) - TYPICAL_CALL_LEAD_MINUTES;
  const callDay = Math.floor(callAt / MINUTES_PER_DAY);
  const callDate = new Date(Date.UTC(year, month - 1, date + callDay));
  const callTime = `${callDate.getUTCFullYear()}-${pad(callDate.getUTCMonth() + 1)}-${pad(
    callDate.getUTCDate(),
  )}T${toClock(callAt - callDay * MINUTES_PER_DAY)}`;

  return { points, callTime };
};
