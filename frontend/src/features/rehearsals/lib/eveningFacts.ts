/**
 * @file eveningFacts.ts
 * @description What an evening is beyond its date, in the words both its
 * page's head and its row on a project's Terminy use: whom it calls
 * (`tylko tenory i basy`, `wybrane osoby: 6`, `tutti`), `nieobowiązkowa`,
 * and `prowadzi Anna Nowak` when someone other than the conductor leads it.
 * A row states the exceptions only, so it leaves tutti out; the head states
 * the call whatever it is.
 * @module features/rehearsals/lib/eveningFacts
 */

import type { TFunction } from "i18next";

import type { Rehearsal } from "@/shared/types";

import { SECTION_LETTERS_ORDER, sectionNameOf } from "./sectionLabels";

export type EveningFactsSource = Pick<Rehearsal, "is_mandatory" | "called_sections" | "led_by_name"> & {
  readonly invited_participations?: readonly string[];
};

/** "tenory i basy": the called sections in the canon's order, joined as speech. */
const sectionsSpoken = (letters: string, t: TFunction, language: string): string =>
  new Intl.ListFormat(language, { type: "conjunction" }).format(
    SECTION_LETTERS_ORDER.filter((letter) => letters.includes(letter)).map((letter) =>
      sectionNameOf(letter, t).toLocaleLowerCase(language),
    ),
  );

export const eveningFacts = (
  evening: EveningFactsSource,
  t: TFunction,
  language: string,
  { withTutti }: { readonly withTutti: boolean },
): string[] => {
  const invited = evening.invited_participations ?? [];
  const call =
    invited.length > 0
      ? t("rehearsals.evening.call.picked", "wybrane osoby: {{count}}", { count: invited.length })
      : evening.called_sections
        ? t("rehearsals.evening.call.sections", "tylko {{sections}}", {
            sections: sectionsSpoken(evening.called_sections, t, language),
          })
        : withTutti
          ? t("rehearsals.evening.call.tutti", "tutti")
          : null;
  return [
    call,
    !evening.is_mandatory ? t("rehearsals.evening.optional", "nieobowiązkowa") : null,
    evening.led_by_name ? t("rehearsals.evening.led_by", "prowadzi {{name}}", { name: evening.led_by_name }) : null,
  ].filter((fact): fact is string => fact !== null);
};
