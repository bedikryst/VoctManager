/**
 * @file ScoreBookSettingsPanel.tsx
 * @description What the score book will be, as fields: the layout, the
 * translations' language, the card before each piece and the book's frame.
 * Opened from the sentence that states the same settings on the page
 * (`Ustawienia`) or from the head's `⋯`. Every switch persists at once
 * (optimistically), so the page's state sentence and the book's staleness
 * answer before the panel closes.
 * @module features/projects/components/ScoreBookSettingsPanel
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { AUDIENCE_LANGUAGES, type AudienceLanguage } from "@/shared/types";
import { FormSection } from "@/shared/ui/composites/FormSection";
import { GlossaryTerm } from "@/shared/ui/composites/glossary/GlossaryTerm";
import { SegmentedTabs, type SegmentedTabItem } from "@/shared/ui/composites/SegmentedTabs";
import { SidePanel } from "@/shared/ui/composites/SidePanel";
import { Text } from "@/shared/ui/primitives/typography";

import type { CardElement, ScorePackageConfig } from "../api/project.service";
import { CardElementPills } from "./CardElementPills";
import { TogglePill } from "./TogglePill";

type DensityId = ScorePackageConfig["density_mode"];

interface ScoreBookSettingsPanelProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  readonly config: ScorePackageConfig;
  readonly cardElements: readonly CardElement[];
  readonly setField: <K extends keyof ScorePackageConfig>(key: K, value: ScorePackageConfig[K]) => void;
}

export function ScoreBookSettingsPanel({
  isOpen,
  onClose,
  config,
  cardElements,
  setField,
}: ScoreBookSettingsPanelProps): React.JSX.Element {
  const { t } = useTranslation();

  const densityItems: ReadonlyArray<SegmentedTabItem<DensityId>> = [
    { id: "CONCERT", label: t("projects.score_package.density.concert", "Koncert") },
    { id: "MASS", label: t("projects.score_package.density.mass", "Msza") },
  ];
  const languageItems: ReadonlyArray<SegmentedTabItem<AudienceLanguage>> = AUDIENCE_LANGUAGES.map((lang) => ({
    id: lang,
    label: lang.toUpperCase(),
  }));

  // The book-wide card elements, toggled with the control the piece panel uses
  // for one piece's exception; the list is rebuilt in print order.
  const selected = new Set(config.card_default_elements);
  const toggleElement = (element: CardElement): void => {
    const next = new Set(selected);
    if (next.has(element)) next.delete(element);
    else next.add(element);
    setField("card_default_elements", cardElements.filter((e) => next.has(e)));
  };

  return (
    <SidePanel
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={t("projects.score_book.settings.title", "Ustawienia książki")}
      byline={t("projects.score_book.settings.byline", "Zmiana działa od następnego złożenia.")}
    >
      <div className="flex flex-col gap-8">
        <FormSection heading={t("projects.score_package.density.label", "Układ")}>
          <div className="flex flex-col gap-2">
            <SegmentedTabs<DensityId>
              items={densityItems}
              value={config.density_mode}
              onChange={(id) => setField("density_mode", id)}
              ariaLabel={t("projects.score_package.density.label", "Układ")}
            />
            <Text size="sm" color="muted">
              <GlossaryTerm term="density">
                {config.density_mode === "MASS"
                  ? t("projects.score_book.settings.density_mass", "Mszalny: wszystkie teksty zebrane na początku książki.")
                  : t("projects.score_book.settings.density_concert", "Koncertowy: teksty na karcie przed każdym utworem.")}
              </GlossaryTerm>
            </Text>
          </div>
        </FormSection>

        <FormSection heading={t("projects.score_package.language.label", "Język tłumaczeń")}>
          <SegmentedTabs<AudienceLanguage>
            items={languageItems}
            value={config.translation_language as AudienceLanguage}
            onChange={(id) => setField("translation_language", id)}
            ariaLabel={t("projects.score_package.language.label", "Język tłumaczeń")}
          />
        </FormSection>

        <FormSection heading={t("projects.score_package.cards.master", "Karty utworów")}>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <TogglePill
                label={t("projects.score_book.settings.cards_on", "Karta przed każdym utworem")}
                active={config.include_cards}
                onChange={(v) => setField("include_cards", v)}
              />
              <Text as="span" size="sm" color="muted">
                {t("projects.score_package.cards.default_hint", "Zaznacz, co pojawia się na każdej karcie; w utworze dostosujesz wyjątki.")}
              </Text>
            </div>
            <CardElementPills
              elements={[...cardElements]}
              selected={selected}
              disabled={!config.include_cards}
              onToggle={toggleElement}
            />
          </div>
        </FormSection>

        <FormSection heading={t("projects.score_package.structure.label", "Struktura książki")}>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-1.5">
              <TogglePill
                subtle
                label={t("projects.score_package.structure.title", "Strona tytułowa")}
                active={config.include_title_page}
                onChange={(v) => setField("include_title_page", v)}
              />
              <TogglePill
                subtle
                label={t("projects.score_package.structure.toc", "Spis treści")}
                active={config.include_toc}
                onChange={(v) => setField("include_toc", v)}
              />
              <TogglePill
                subtle
                label={t("projects.score_package.structure.numbers", "Numeracja stron")}
                active={config.include_page_numbers}
                onChange={(v) => setField("include_page_numbers", v)}
              />
              <TogglePill
                subtle
                label={t("projects.score_package.structure.bookmarks", "Zakładki PDF")}
                active={config.include_bookmarks}
                onChange={(v) => setField("include_bookmarks", v)}
              />
              <TogglePill
                subtle
                label={t("projects.score_package.structure.a4", "Normalizuj do A4")}
                active={config.normalize_to_a4}
                onChange={(v) => setField("normalize_to_a4", v)}
              />
              <TogglePill
                subtle
                label={t("projects.score_package.structure.duplex", "Druk dwustronny")}
                active={config.duplex_mode}
                onChange={(v) => setField("duplex_mode", v)}
              />
              {/* Covering the publisher's numbers only makes sense while the book
                  prints its own; the server enforces that, so the pill states the
                  effective value rather than a setting the book would ignore. */}
              <TogglePill
                subtle
                label={t("projects.score_package.structure.hide_source_numbers", "Ukryj numery stron wydawcy")}
                active={config.hide_source_page_numbers && config.include_page_numbers}
                disabled={!config.include_page_numbers}
                title={
                  config.include_page_numbers
                    ? undefined
                    : t("projects.score_package.structure.hide_source_numbers_locked", "Wymaga własnej numeracji książki.")
                }
                onChange={(v) => setField("hide_source_page_numbers", v)}
              />
            </div>
            <Text size="sm" color="muted">
              {config.include_page_numbers
                ? t(
                    "projects.score_package.structure.hide_source_numbers_hint",
                    "Zakrywa numerację, którą wydania drukują same, żeby w książce została tylko jej własna. Automat czyta warstwę tekstową; numer na skanie zakryjesz ręcznie w podglądzie wydania.",
                  )
                : t(
                    "projects.score_package.structure.hide_source_numbers_locked_hint",
                    "Bez własnej numeracji książka zostawia numery wydawcy, inaczej wydruk nie miałby żadnych.",
                  )}
            </Text>
          </div>
        </FormSection>
      </div>
    </SidePanel>
  );
}
