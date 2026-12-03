/**
 * @file SeasonSummary.tsx
 * @description What a register adds up to, for the season's Frekwencja in
 * Kalendarz and a project's alike: the one sentence over the register, and
 * the sections as the choir system, a bar each on the canon's attendance
 * scale with the rate and the facts behind it.
 * @module features/schedule/manager/SeasonSummary
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { VOICE_SECTIONS } from "@/features/artists/constants/voiceSections";
import { LOW_ATTENDANCE_RATE, RATE_TONE_BAR, RATE_TONE_TEXT } from "@/features/rehearsals/constants/attendanceMeta";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { ChoirSystem, ChoirSystemBar, type ChoirSystemRow } from "@/shared/ui/composites/ChoirSystem";

import { rateTone } from "./SeasonRegisterTable";
import type { SeasonFigures, SeasonSection } from "./seasonRegister";

/** The one sentence over the register: what the season adds up to, and why
 *  it may not be whole yet. */
export const SeasonSentence = ({ figures }: { readonly figures: SeasonFigures }): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const since = figures.firstEvening
    ? formatLocalizedDate(figures.firstEvening, { day: "numeric", month: "long" }, i18n.language)
    : "";
  const evenings = t("schedule.season.sentence.evenings", "{{count}} prób", { count: figures.evenings });
  const parts = [
    figures.tally.rate === null
      ? t("schedule.season.sentence.no_entries", "Od {{since}}: {{evenings}}, bez wpisanej obecności", {
          since,
          evenings,
        })
      : t("schedule.season.sentence.base", "Od {{since}}: {{evenings}}, obecność {{rate}} %", {
          since,
          evenings,
          rate: figures.tally.rate,
        }),
    figures.low > 0
      ? t("schedule.season.sentence.low", "{{count}} osób poniżej {{limit}} %", {
          count: figures.low,
          limit: LOW_ATTENDANCE_RATE,
        })
      : null,
    figures.openRolls > 0
      ? t("schedule.season.sentence.open", "{{count}} list czeka na uzupełnienie, więc wynik jest niepełny", {
          count: figures.openRolls,
        })
      : null,
  ].filter((part): part is string => part !== null);
  return <>{`${parts.join("; ")}.`}</>;
};

/** The sections as the choir system: a row each, the bar on the canon's
 *  attendance scale, the rate, and the facts behind it. */
export const SectionSystem = ({ sections }: { readonly sections: readonly SeasonSection[] }): React.JSX.Element => {
  const { t } = useTranslation();
  const nameOf = (section: SeasonSection): string => {
    const presentation = VOICE_SECTIONS.find((candidate) => candidate.key === section.key);
    return presentation
      ? t(presentation.labelKey, presentation.defaultLabel)
      : t("schedule.season.no_section", "Poza sekcjami");
  };

  const rows: ChoirSystemRow[] = sections.map((section) => {
    const { tally } = section;
    const tone = rateTone(tally);
    return {
      key: section.key ?? "none",
      name: nameOf(section),
      measure: <ChoirSystemBar value={tally.rate} toneClassName={RATE_TONE_BAR[tone]} />,
      figure: tally.rate === null ? "—" : `${tally.rate} %`,
      figureClassName: tone === "low" ? RATE_TONE_TEXT.low : undefined,
      note: [
        t("schedule.season.facts.people", "{{count}} osób", { count: section.members.length }),
        tally.late > 0 ? t("schedule.season.facts.late", "spóźnienia {{n}}", { n: tally.late }) : null,
        tally.absent > 0 ? t("schedule.season.facts.absent", "nieobecności {{n}}", { n: tally.absent }) : null,
        tally.excused > 0 ? t("schedule.season.facts.excused", "usprawiedliwione {{n}}", { n: tally.excused }) : null,
        tally.gaps > 0 ? t("schedule.season.facts.gaps", "bez wpisu {{n}}", { n: tally.gaps }) : null,
      ]
        .filter(Boolean)
        .join(", "),
      noteOnPhone: true,
    };
  });

  return <ChoirSystem rows={rows} className="mt-4" />;
};
