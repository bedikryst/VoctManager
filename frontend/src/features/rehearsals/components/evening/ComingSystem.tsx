/**
 * @file ComingSystem.tsx
 * @description "Kto przyjdzie", the form a conductor reads an evening ahead
 * by (`.ai/04` § Inside the sheet: the page's face): the choir as a system,
 * one bracket over the sections and one mark for every summoned seat. A full
 * mark comes, a pale one comes but has not confirmed the project yet, a
 * hollow one reported an absence or was excused. Each section states its
 * figure, expected over called, and on the desk names the people behind the
 * pale and hollow marks; on a phone the marks and figures alone stand.
 *
 * Drawn on the shared `ChoirSystem` frame, as the attendance pages draw their
 * bars. Read off the flat attendance register the roll call writes, so an
 * absence reported while the page is open moves the mark on the next refetch.
 * @module features/rehearsals/components/evening/ComingSystem
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { VOICE_SECTIONS, sectionPresentationOf } from "@/features/artists/constants/voiceSections";
import { ChoirSystem, ChoirSystemMarks, type ChoirSystemRow } from "@/shared/ui/composites/ChoirSystem";
import { ACCENT_FILL, ACCENT_OUTLINE, ACCENT_PALE, type EtherealAccent } from "@/shared/ui/primitives/accents";

import type { EveningSectionKey, SeatMarkState, SectionCensus } from "../../lib/eveningCensus";

/** A section's accent (`getSectionPresentation`); the players and the unvoiced take the graphite. */
export const eveningSectionAccent = (key: EveningSectionKey): EtherealAccent =>
  key === "players" || key === "other" ? "graphite" : sectionPresentationOf(key).accent;

const markTone = (key: EveningSectionKey, state: SeatMarkState): string => {
  const accent = eveningSectionAccent(key);
  if (state === "coming") return ACCENT_FILL[accent];
  if (state === "unconfirmed") return ACCENT_PALE[accent];
  return ACCENT_OUTLINE[accent];
};

export const useEveningSectionName = (): ((key: EveningSectionKey) => string) => {
  const { t } = useTranslation();
  return (key) => {
    if (key === "players") return t("rehearsals.plan.exclude.instrumentalists", "Instrumentaliści");
    if (key === "other") return t("rehearsals.voices.other", "Pozostali");
    const section = VOICE_SECTIONS.find((candidate) => candidate.key === key);
    return section ? t(section.labelKey, section.defaultLabel) : key;
  };
};

const namesOf = (census: SectionCensus, state: SeatMarkState): string[] =>
  census.marks.filter((mark) => mark.state === state).map((mark) => mark.name);

interface ComingSystemProps {
  readonly census: readonly SectionCensus[];
}

export const ComingSystem = ({ census }: ComingSystemProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const sectionName = useEveningSectionName();
  const list = new Intl.ListFormat(i18n.language, { type: "conjunction" });

  const whyOf = (section: SectionCensus): string => {
    if (section.called === 0) {
      return t("rehearsals.evening.coming.none_cast", "nikogo z tej sekcji w obsadzie");
    }
    const unconfirmed = namesOf(section, "unconfirmed");
    const away = namesOf(section, "away");
    return [
      unconfirmed.length > 0
        ? t("rehearsals.evening.coming.unconfirmed", "bez potwierdzenia udziału: {{names}}", {
            names: list.format(unconfirmed),
          })
        : "",
      away.length > 0
        ? t("rehearsals.evening.coming.away", "nieobecność: {{names}}", { names: list.format(away) })
        : "",
    ]
      .filter(Boolean)
      .join("; ");
  };

  const rows: ChoirSystemRow[] = census.map((section) => {
    const name = sectionName(section.key);
    const why = whyOf(section);
    return section.called > 0
      ? {
          key: section.key,
          name,
          measure: (
            <ChoirSystemMarks
              label={t("rehearsals.evening.coming.figure", "{{name}}: przyjdzie {{expected}} z {{called}}", {
                name,
                expected: section.expected,
                called: section.called,
              })}
              marks={section.marks.map((mark) => ({
                id: mark.id,
                title: mark.name,
                className: markTone(section.key, mark.state),
              }))}
            />
          ),
          figure: String(section.expected),
          of: t("rehearsals.evening.coming.of", "z {{called}}", { called: section.called }),
          note: why || undefined,
        }
      : { key: section.key, name, note: why, noteOnPhone: true };
  });

  return <ChoirSystem rows={rows} className="mb-8" />;
};
