/**
 * @file PieceLyricsViewer.tsx
 * @description The sung text and what was written about it, as a singer
 * reads them on a piece's page, laid on the sheet without a card. Under
 * `Tekst i tłumaczenie`: the original in the serif at lyric size, beside it
 * the pronunciation (IPA) from `md`, since the two align line by line; then
 * each translation under its language's name in words (`Polski`, `Angielski,
 * do śpiewania`). Under `Notka programowa`, the programme notes; a note names
 * its language only when there is more than one, and its register only when
 * two share a language, since the register is how it was written, not
 * anything a singer chooses.
 *
 * Each part appears only when it has text, and the whole block renders
 * nothing when none has, which is why it owns its section labels.
 * @module features/materials/components/PieceLyricsViewer
 */
import React from "react";
import { useTranslation } from "react-i18next";

import { getLanguageLabel } from "@/features/archive/constants/archiveLanguages";
import { getProgramNoteToneLabel } from "@/features/archive/constants/audienceMaterial";
import { getLatinPronunciationLabel } from "@/features/archive/constants/latinPronunciation";
import { cn } from "@/shared/lib/utils";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Text } from "@/shared/ui/primitives/typography";
import type { MaterialsProgramNote, MaterialsTranslation } from "../types/materials.dto";

interface PieceLyricsViewerProps {
  originalLyrics?: string | null;
  /** AI-extracted IPA transcription. */
  lyricsIpa?: string | null;
  /** Latin pronunciation the guide follows, named beside its heading. */
  lyricsIpaSystem?: string | null;
  /** Multilingual translations from the AI pipeline (en, pl, fr, …). */
  translations?: MaterialsTranslation[];
  /** Audience-facing program notes. */
  programNotes?: MaterialsProgramNote[];
}

/** A language's name as a heading: the catalogue's word, its first letter raised. */
const languageHeading = (code: string, label: string): string =>
  label ? label.charAt(0).toLocaleUpperCase() + label.slice(1) : code.toUpperCase();

/** One part of the text under a sans sub-heading. */
const TextPart = ({
  heading,
  children,
}: {
  readonly heading: string | null;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <div>
    {heading && (
      <Text as="h3" size="md" weight="medium" color="graphite" className="mb-2">
        {heading}
      </Text>
    )}
    {children}
  </div>
);

/** Lines of sung text in the serif at the size the canon gives lyric lines. */
const LYRIC = "whitespace-pre-wrap font-serif leading-normal";

export const PieceLyricsViewer = ({
  originalLyrics,
  lyricsIpa,
  lyricsIpaSystem,
  translations,
  programNotes,
}: PieceLyricsViewerProps): React.JSX.Element | null => {
  const { t } = useTranslation();
  const ipaSystemLabel = getLatinPronunciationLabel(lyricsIpaSystem, t);

  const shownTranslations = (translations ?? []).filter((tr) => Boolean(tr.text?.trim()));
  const shownNotes = (programNotes ?? []).filter((note) => Boolean(note.content?.trim()));
  const hasText = Boolean(originalLyrics) || Boolean(lyricsIpa) || shownTranslations.length > 0;

  if (!hasText && shownNotes.length === 0) return null;

  const noteLanguages = new Set(shownNotes.map((note) => note.language));
  const noteHeading = (note: MaterialsProgramNote): string | null => {
    if (shownNotes.length < 2) return null;
    const language = languageHeading(note.language, getLanguageLabel(note.language, t));
    const sharesLanguage = shownNotes.some(
      (other) => other.id !== note.id && other.language === note.language,
    );
    const tone = sharesLanguage ? getProgramNoteToneLabel(note.target_tone, t) : null;
    if (noteLanguages.size < 2) return tone ? languageHeading("", tone) : null;
    return tone ? `${language}, ${tone}` : language;
  };

  return (
    <div className="space-y-10">
      {hasText && (
        <section>
          <SectionLabel>{t("materials.piece.lyrics_translation", "Tekst i tłumaczenie")}</SectionLabel>
          <div className="flex flex-col gap-8 border-t border-hairline pt-4">
            {/* Original and IPA side by side from `md`: the IPA follows the
                original line by line. */}
            {(originalLyrics || lyricsIpa) && (
              <div className="grid grid-cols-1 gap-x-10 gap-y-8 md:grid-cols-2">
                {originalLyrics && (
                  <TextPart heading={t("materials.piece.original_lyrics", "Oryginał")}>
                    <Text as="p" size="xl" className={LYRIC}>
                      {originalLyrics}
                    </Text>
                  </TextPart>
                )}
                {lyricsIpa && (
                  <TextPart
                    heading={
                      ipaSystemLabel
                        ? t("materials.piece.lyrics_ipa_system", "Wymowa, {{system}}", { system: ipaSystemLabel })
                        : t("materials.piece.lyrics_ipa", "Wymowa")
                    }
                  >
                    <Text as="p" size="lg" className={LYRIC}>
                      {lyricsIpa}
                    </Text>
                  </TextPart>
                )}
              </div>
            )}

            {shownTranslations.map((tr) => {
              const language = languageHeading(tr.target_language, getLanguageLabel(tr.target_language, t));
              return (
                <TextPart
                  key={tr.id}
                  heading={
                    tr.is_singable
                      ? t("materials.piece.translation_singable_heading", "{{language}}, do śpiewania", { language })
                      : language
                  }
                >
                  <Text as="p" size="xl" className={cn(LYRIC, "italic")}>
                    {tr.text}
                  </Text>
                </TextPart>
              );
            })}
          </div>
        </section>
      )}

      {shownNotes.length > 0 && (
        <section>
          <SectionLabel>{t("materials.piece.program_note_section", "Notka programowa")}</SectionLabel>
          <div className="flex flex-col gap-6 border-t border-hairline pt-4">
            {shownNotes.map((note) => (
              <TextPart key={note.id} heading={noteHeading(note)}>
                <Text as="p" size="md" className="whitespace-pre-wrap">
                  {note.content}
                </Text>
              </TextPart>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
