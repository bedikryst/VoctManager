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
 * Read off the flat attendance register the roll call writes, so an absence
 * reported while the page is open moves the mark on the next refetch.
 * @module features/rehearsals/components/evening/ComingSystem
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { VOICE_SECTIONS } from "@/features/artists/constants/voiceSections";
import { cn } from "@/shared/lib/utils";
import { Caption, Metric, Text } from "@/shared/ui/primitives/typography";

import type { EveningSectionKey, SeatMarkState, SectionCensus } from "../../lib/eveningCensus";

interface SectionTone {
  readonly coming: string;
  readonly unconfirmed: string;
  readonly away: string;
}

/** The canon's section hues; the players and the unvoiced take the graphite. */
const SECTION_TONE: Readonly<Record<EveningSectionKey, SectionTone>> = {
  S: { coming: "bg-ethereal-incense", unconfirmed: "bg-ethereal-incense/40", away: "border border-ethereal-incense" },
  A: { coming: "bg-ethereal-amethyst", unconfirmed: "bg-ethereal-amethyst/40", away: "border border-ethereal-amethyst" },
  T: { coming: "bg-ethereal-lapis", unconfirmed: "bg-ethereal-lapis/40", away: "border border-ethereal-lapis" },
  B: { coming: "bg-ethereal-sage", unconfirmed: "bg-ethereal-sage/40", away: "border border-ethereal-sage" },
  players: {
    coming: "bg-ethereal-graphite",
    unconfirmed: "bg-ethereal-graphite/40",
    away: "border border-ethereal-graphite",
  },
  other: {
    coming: "bg-ethereal-graphite",
    unconfirmed: "bg-ethereal-graphite/40",
    away: "border border-ethereal-graphite",
  },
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

  return (
    <div className="mb-8 flex gap-4">
      {/* The system's bracket: one stroke over every section, as on a score. */}
      <span
        aria-hidden="true"
        className="relative w-1 shrink-0 bg-ethereal-ink before:absolute before:left-0 before:top-0 before:h-0.5 before:w-3 before:bg-ethereal-ink after:absolute after:bottom-0 after:left-0 after:h-0.5 after:w-3 after:bg-ethereal-ink"
      />
      <ul className="flex min-w-0 flex-col gap-2 py-1.5">
        {census.map((section) => {
          const tone = SECTION_TONE[section.key];
          const why = whyOf(section);
          return (
            <li key={section.key} className="flex min-h-7 items-center gap-3.5 md:min-h-8.5">
              <Text as="span" size="base" weight="medium" className="w-16 shrink-0 md:w-21 md:text-base">
                {sectionName(section.key)}
              </Text>
              {section.called > 0 && (
                <>
                  <span
                    className="flex shrink-0 gap-0.5"
                    role="img"
                    aria-label={t("rehearsals.evening.coming.figure", "{{name}}: przyjdzie {{expected}} z {{called}}", {
                      name: sectionName(section.key),
                      expected: section.expected,
                      called: section.called,
                    })}
                  >
                    {section.marks.map((mark) => (
                      <span
                        key={mark.id}
                        title={mark.name}
                        className={cn("block h-2 w-4.5 first:rounded-l-full last:rounded-r-full md:w-6", tone[mark.state])}
                      />
                    ))}
                  </span>
                  <span className="flex shrink-0 items-baseline gap-1.5" aria-hidden="true">
                    <Metric size="2xl" className="leading-none md:text-3xl">
                      {section.expected}
                    </Metric>
                    <Caption color="muted" className="tabular-nums">
                      {t("rehearsals.evening.coming.of", "z {{called}}", { called: section.called })}
                    </Caption>
                  </span>
                </>
              )}
              {why && (
                <Caption
                  color="muted"
                  className={cn("min-w-0", section.called > 0 && "hidden md:block")}
                >
                  {why}
                </Caption>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};
