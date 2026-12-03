/**
 * @file MySectionModule.tsx
 * @description "Z kim śpiewam": the programme of each of the member's coming
 * concerts, read for the people beside them. Each concert is a section label
 * with its date; under it every piece the member sings, its title in Cormorant,
 * then the member's own line in ink with who sings it with them ("Alt 2: tylko
 * ty"), and the other lines of the member's section in quiet. The section is
 * the family a line belongs to, so a mezzo line counts with the altos. Other
 * sections are not listed: the page answers who stands beside me, and the line
 * can differ piece to piece. Never the whole base, never anyone's default voice.
 * @module features/chorister-hub/components/MySectionModule
 */
import React from "react";
import { useTranslation } from "react-i18next";

import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import { getVoiceSection } from "@/features/artists/constants/voiceSections";
import { useMyEnsemble } from "../api/chorister-hub.queries";
import type { ConcertPieceDTO, PieceVoiceSectionDTO } from "../types/chorister-hub.dto";

const formatDate = (iso: string | null, locale: string): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(locale, { day: "numeric", month: "long" });
};

const lineName = (section: PieceVoiceSectionDTO): string =>
  section.voice_line_display || section.voice_line;

const PieceRow = ({ piece }: { piece: ConcertPieceDTO }): React.JSX.Element => {
  const { t } = useTranslation();
  const mine = piece.sections.find((section) => section.is_mine);
  const family = mine ? getVoiceSection(mine.voice_line) : null;
  const neighbours = piece.sections.filter(
    (section) => !section.is_mine && family !== null && getVoiceSection(section.voice_line) === family,
  );
  const others = mine ? mine.members.filter((member) => !member.is_me) : [];
  const you = t("chorister_hub.section.you_inline", "ty");

  return (
    <li className="border-b border-hairline py-3">
      <Heading as="h3" size="lg" className="leading-snug">
        {piece.title}
      </Heading>
      {mine && (
        <Text size="sm" className="mt-1 block text-ethereal-ink">
          <span className="font-semibold">{lineName(mine)}:</span>{" "}
          {others.length === 0
            ? t("chorister_hub.section.only_you", "tylko ty")
            : [you, ...others.map((member) => `${member.first_name} ${member.last_name}`)].join(", ")}
        </Text>
      )}
      {neighbours.map((section) => (
        <Text key={section.voice_line} size="sm" color="muted" className="mt-0.5 block">
          {lineName(section)}:{" "}
          {section.members.map((member) => `${member.first_name} ${member.last_name}`).join(", ")}
        </Text>
      ))}
    </li>
  );
};

export const MySectionModule = (): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const { data: ensemble } = useMyEnsemble();
  const concerts = ensemble.concerts ?? [];

  if (concerts.length === 0) {
    return (
      <Text size="sm" color="muted" className="block pt-2">
        {t(
          "chorister_hub.section.empty",
          "Nie masz nadchodzących koncertów. Skład pojawi się, gdy zostaniesz obsadzony.",
        )}
      </Text>
    );
  }

  return (
    <div className="space-y-8">
      {concerts.map((concert) => (
        <section key={concert.project_id} aria-labelledby={`concert-${concert.project_id}`}>
          <SectionLabel
            id={`concert-${concert.project_id}`}
            count={formatDate(concert.date, i18n.language)}
          >
            {concert.title}
          </SectionLabel>
          <ul className="border-t border-hairline">
            {concert.pieces.map((piece) => (
              <PieceRow key={piece.piece_id} piece={piece} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};
