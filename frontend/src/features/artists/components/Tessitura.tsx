/**
 * @file Tessitura.tsx
 * @description A singer's tessitura as the roster draws it: a bar on one pitch
 * axis, C to c³, shared by every row, so a section's ranges read against each
 * other at a glance. The axis has gridlines at c (dashed), c¹ (solid, a step
 * stronger) and c² (dashed); they run past the cell's height to meet the next
 * row's, so down a section they read as three lines through the list. The
 * section's head names the three lines (`PitchAxisNames`) in the same column
 * (`RecordGroup`), so each name stands on its line.
 *
 * The bar (6 px) is the conductor's assessment in the section's colour. A
 * proposal the conductor has not assessed yet is drawn in the same colour at
 * half strength, as the singer's word and not the verdict. Beside the axis the
 * range stands in pitch names (`TessituraNames`), the user's notation, set in
 * the serif; under it, muted, a proposal that differs from the assessment.
 * @module features/artists/components/Tessitura
 */

import React from "react";
import { useTranslation } from "react-i18next";

import type { PitchNotation, VocalRangeMidi } from "@/shared/lib/music/pitchNotation";
import { cn } from "@/shared/lib/utils";
import { PitchName, VocalRangeText } from "@/shared/ui/instruments/PitchName";
import { ACCENT_BAR, ACCENT_FILL, type EtherealAccent } from "@/shared/ui/primitives/accents";
import { Text } from "@/shared/ui/primitives/typography";

/** C, two octaves below middle C. */
const AXIS_LOW = 36;
/** c³, two octaves above it. */
const AXIS_HIGH = 84;

const GRIDLINES: readonly { readonly midi: number; readonly strong: boolean }[] = [
  { midi: 48, strong: false },
  { midi: 60, strong: true },
  { midi: 72, strong: false },
];

const position = (midi: number): number =>
  ((Math.min(Math.max(midi, AXIS_LOW), AXIS_HIGH) - AXIS_LOW) / (AXIS_HIGH - AXIS_LOW)) * 100;

/** Only the comfortable pair: the row states the tessitura, the dossier the extremes. */
const tessituraOnly = (range: VocalRangeMidi): VocalRangeMidi => ({
  ...range,
  extremeLow: null,
  extremeHigh: null,
});

const sameTessitura = (a: VocalRangeMidi, b: VocalRangeMidi): boolean =>
  a.tessituraLow === b.tessituraLow && a.tessituraHigh === b.tessituraHigh;

interface TessituraBarProps {
  readonly assessed: VocalRangeMidi | null;
  readonly proposed: VocalRangeMidi | null;
  readonly accent: EtherealAccent;
}

/** The row's axis cell: the gridlines, and the bar when there is a range to draw. */
export const TessituraBar = ({ assessed, proposed, accent }: TessituraBarProps): React.JSX.Element => {
  const shown = assessed ?? proposed;
  const low = shown?.tessituraLow ?? null;
  const high = shown?.tessituraHigh ?? null;
  return (
    <span aria-hidden="true" className="absolute inset-0 block">
      {/* The row's padding is 12 px, so the lines reach the next row's. */}
      <span className="absolute inset-x-0 -inset-y-3 block">
        {GRIDLINES.map((line) => (
          <span
            key={line.midi}
            className={cn(
              "absolute inset-y-0 block border-l",
              line.strong ? "border-solid border-hairline-strong" : "border-dashed border-hairline",
            )}
            style={{ left: `${position(line.midi)}%` }}
          />
        ))}
      </span>
      {low !== null && high !== null && (
        <span
          className={cn(
            "absolute top-1/2 block h-1.5 -translate-y-1/2 rounded-full",
            assessed ? ACCENT_FILL[accent] : ACCENT_BAR[accent],
          )}
          style={{ left: `${position(low)}%`, width: `${position(high) - position(low)}%` }}
        />
      )}
    </span>
  );
};

interface PitchAxisNamesProps {
  readonly notation: PitchNotation;
}

/** The section head's names for the axis's three lines, each centred on its line. */
export const PitchAxisNames = ({ notation }: PitchAxisNamesProps): React.JSX.Element => (
  <span className="absolute inset-0 block">
    {GRIDLINES.map((line) => (
      <Text
        key={line.midi}
        as="span"
        color="muted"
        className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 font-serif text-[15px] font-medium leading-none lining-nums"
        style={{ left: `${position(line.midi)}%` }}
      >
        <PitchName midi={line.midi} notation={notation} />
      </Text>
    ))}
  </span>
);

interface TessituraNamesProps {
  readonly assessed: VocalRangeMidi | null;
  readonly proposed: VocalRangeMidi | null;
  readonly notation: PitchNotation;
}

/**
 * The range in pitch names ("c¹ – a²"): the assessment, then a proposal that
 * differs from it, muted and named as the singer's; "skala do oceny" while a
 * singer has neither.
 */
export const TessituraNames = ({ assessed, proposed, notation }: TessituraNamesProps): React.JSX.Element => {
  const { t } = useTranslation();
  const assessmentTitle = t("artists.card.range_assessment_title", "Ocena dyrygenta");
  const proposalTitle = t("artists.card.range_proposal_title", "Propozycja chórzysty");
  const shownProposal =
    proposed && (assessed === null || !sameTessitura(assessed, proposed)) ? proposed : null;

  if (!assessed && !shownProposal) {
    return (
      <Text as="span" size="sm" color="muted">
        {t("artists.row.range_unassessed", "skala do oceny")}
      </Text>
    );
  }
  return (
    <span className="flex flex-col gap-0.5">
      {assessed && (
        <Text
          as="span"
          color="default"
          title={assessmentTitle}
          className="font-serif text-[19px] leading-none lining-nums"
        >
          <VocalRangeText range={tessituraOnly(assessed)} notation={notation} />
          {shownProposal && <span className="sr-only"> ({assessmentTitle})</span>}
        </Text>
      )}
      {shownProposal && (
        <Text as="span" size="sm" color="muted" title={proposalTitle}>
          <VocalRangeText range={tessituraOnly(shownProposal)} notation={notation} />
          <span className="sr-only"> ({proposalTitle})</span>
        </Text>
      )}
    </span>
  );
};
