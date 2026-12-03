/**
 * @file sectionLabels.ts
 * @description How a sectional's rule (`Rehearsal.called_sections`, SATB
 * letters) is spelled out wherever a rehearsal's scope is shown — the
 * inspector badge, the timeline row, the dashboard widget, the chorister's
 * schedule card. One reading so "SA" is "Soprany, Alty" on every surface.
 * @module features/rehearsals/lib/sectionLabels
 */

import type { TFunction } from "i18next";

import {
  SECTION_LETTERS,
  type SectionLetter,
} from "@/features/projects/lib/voiceFamilies";

const SECTION_LABEL_KEY: Readonly<Record<SectionLetter, string>> = {
  S: "rehearsals.voices.sopranos",
  A: "rehearsals.voices.altos",
  T: "rehearsals.voices.tenors",
  B: "rehearsals.voices.basses",
};

const SECTION_FALLBACK: Readonly<Record<SectionLetter, string>> = {
  S: "Soprany",
  A: "Alty",
  T: "Tenory",
  B: "Basy",
};

/** The four letters in SATB order. */
export const SECTION_LETTERS_ORDER: readonly SectionLetter[] = SECTION_LETTERS;

/** One section's name: "T" → "Tenory". */
export const sectionNameOf = (letter: SectionLetter, t: TFunction): string =>
  t(SECTION_LABEL_KEY[letter], SECTION_FALLBACK[letter]);

/** "SA" → "Soprany, Alty", in SATB order whatever order the letters arrive in. */
export const sectionNamesLabel = (letters: string, t: TFunction): string =>
  SECTION_LETTERS.filter((letter) => letters.includes(letter))
    .map((letter) => sectionNameOf(letter, t))
    .join(", ");
