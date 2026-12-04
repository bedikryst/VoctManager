/**
 * @file ScoreBookPiecePanel.tsx
 * @description One piece of the score book, opened from its row in
 * `Utwory w książce`: a `SidePanel` in the order the work is done. `Nuty i
 * strony` is what binds (the edition, chosen in Utwory and named here, the
 * range taken from it, the publisher's page numbers); `Karta przed utworem`
 * says in one line what the card prints and which decision made it so, then
 * offers this concert's own correction beside the card's preview; `Tekst i
 * etykiety` holds the per-concert overrides, the exception. Every change
 * persists at once, optimistically, through the cockpit's item PATCH.
 * @module features/projects/components/ScoreBookPiecePanel
 */

import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { BookOpen, Eye, RotateCcw, Sparkles } from "lucide-react";

import { FormSection } from "@/shared/ui/composites/FormSection";
import { SegmentedTabs, type SegmentedTabItem } from "@/shared/ui/composites/SegmentedTabs";
import { SidePanel } from "@/shared/ui/composites/SidePanel";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";
import { Select } from "@/shared/ui/primitives/Select";
import { Textarea } from "@/shared/ui/primitives/Textarea";
import { Text } from "@/shared/ui/primitives/typography";

import { useScorePackageThumbnails } from "../api/project.score-package";
import type { CardElement, ScorePackageItem, ScorePackageItemPatch } from "../api/project.service";
import { projectHubPath } from "../lib/projectHubRoutes";
import { formatPages, type SourceNumberingOff } from "../lib/sourceFolios";
import { CardElementLegend, CardElementPills } from "./CardElementPills";
import { EditionThumbnailSkeleton, EditionThumbnailStrip } from "./EditionThumbnailStrip";

interface ScoreBookPiecePanelProps {
  readonly projectId: string;
  /** The piece shown, or null while the panel is closed. */
  readonly item: ScorePackageItem | null;
  readonly cardElements: readonly CardElement[];
  readonly onPatch: (item: ScorePackageItem, patch: Partial<ScorePackageItemPatch>) => void;
  readonly onPreviewCard: (item: ScorePackageItem) => void;
  /** `review` opens the edition preview with its folio tools out. */
  readonly onPreviewEdition: (item: ScorePackageItem, review?: boolean) => void;
  /** Why the book ignores this piece's folio review, or null when it applies. */
  readonly numberingOff: SourceNumberingOff | null;
  /** The book prints a frontispiece per piece (concert layout); a Mass book
   *  prints consolidated texts, where a card's note layout changes nothing. */
  readonly concertCards: boolean;
  readonly onClose: () => void;
}

/** A per-item override of a book-wide switch: `inherit` is null on the wire. */
type InheritTriState = "inherit" | "on" | "off";

/** `fit` lets the builder fit the card to one page; `own_page` starts the note on its own. */
type NoteLayout = "fit" | "own_page";

/** The link sitting at the end of a line of text, as in the programme's sentences. */
const INLINE_ACT =
  "rounded-chip text-ethereal-ink underline decoration-hairline-strong underline-offset-4 focus-ring";

const triState = (value: boolean | null): InheritTriState =>
  value === null ? "inherit" : value ? "on" : "off";

const fromTriState = (value: InheritTriState): boolean | null =>
  value === "inherit" ? null : value === "on";

export function ScoreBookPiecePanel({
  projectId,
  item,
  cardElements,
  onPatch,
  onPreviewCard,
  onPreviewEdition,
  numberingOff,
  concertCards,
  onClose,
}: ScoreBookPiecePanelProps): React.JSX.Element {
  return (
    <SidePanel
      isOpen={item !== null}
      onClose={onClose}
      size="lg"
      title={item?.title ?? ""}
      byline={item?.composer || undefined}
    >
      {item && (
        <PieceBody
          key={item.id}
          projectId={projectId}
          item={item}
          cardElements={cardElements}
          onPatch={(patch) => onPatch(item, patch)}
          onPreviewCard={() => onPreviewCard(item)}
          onPreviewEdition={(review) => onPreviewEdition(item, review)}
          numberingOff={numberingOff}
          concertCards={concertCards}
        />
      )}
    </SidePanel>
  );
}

interface PieceBodyProps {
  readonly projectId: string;
  readonly item: ScorePackageItem;
  readonly cardElements: readonly CardElement[];
  readonly onPatch: (patch: Partial<ScorePackageItemPatch>) => void;
  readonly onPreviewCard: () => void;
  readonly onPreviewEdition: (review?: boolean) => void;
  readonly numberingOff: SourceNumberingOff | null;
  readonly concertCards: boolean;
}

function PieceBody({
  projectId,
  item,
  cardElements,
  onPatch,
  onPreviewCard,
  onPreviewEdition,
  numberingOff,
  concertCards,
}: PieceBodyProps): React.JSX.Element {
  const { t } = useTranslation();
  // Pages can be shown only while an edition binds; the strip carries the
  // AI's start page, and without it the start is offered as a line.
  const { data: thumbnails, isLoading: thumbnailsLoading } = useScorePackageThumbnails(
    projectId,
    item.id,
    item.selected_edition_id,
    item.has_pdf && Boolean(item.selected_edition_id),
  );
  const stripPages = thumbnails?.available ? thumbnails.thumbnails : [];
  const hasStrip = stripPages.length > 0;

  // Drafts for typed fields, committed on blur so a keystroke is never a PATCH,
  // and re-read whenever the server's value moves.
  const [draft, setDraft] = useState({
    start: item.pdf_page_start?.toString() ?? "",
    end: item.pdf_page_end?.toString() ?? "",
    performers: item.performers,
    section: item.section_label,
    role: item.role_prefix,
    text: item.text_override,
    note: item.note_override,
  });
  useEffect(() => {
    setDraft({
      start: item.pdf_page_start?.toString() ?? "",
      end: item.pdf_page_end?.toString() ?? "",
      performers: item.performers,
      section: item.section_label,
      role: item.role_prefix,
      text: item.text_override,
      note: item.note_override,
    });
  }, [
    item.pdf_page_start,
    item.pdf_page_end,
    item.performers,
    item.section_label,
    item.role_prefix,
    item.text_override,
    item.note_override,
  ]);

  const commitNumber = (field: "pdf_page_start" | "pdf_page_end", raw: string): void => {
    const trimmed = raw.trim();
    const value = trimmed === "" ? null : Math.max(1, Number.parseInt(trimmed, 10) || 1);
    const current = field === "pdf_page_start" ? item.pdf_page_start : item.pdf_page_end;
    if (value !== current) onPatch({ [field]: value });
  };

  const commitText = (
    field: "performers" | "section_label" | "role_prefix" | "text_override" | "note_override",
    value: string,
  ): void => {
    if (value !== item[field]) onPatch({ [field]: value });
  };

  const elementLabel = (element: CardElement): string =>
    t(`projects.score_package.elements.${element}`, element).toLocaleLowerCase();
  const listOf = (elements: readonly CardElement[]): string => elements.map(elementLabel).join(", ");

  const cardsActive = item.card_enabled_effective;
  const elementsSet = new Set(item.card_elements_effective);
  const toggleElement = (element: CardElement): void => {
    const next = new Set(item.card_elements ?? item.card_elements_effective);
    if (next.has(element)) next.delete(element);
    else next.add(element);
    onPatch({ card_elements: cardElements.filter((e) => next.has(e)) });
  };

  const triStateItems: ReadonlyArray<SegmentedTabItem<InheritTriState>> = [
    { id: "inherit", label: t("projects.score_package.item.inherit", "Dziedzicz") },
    { id: "on", label: t("common.yes", "Tak") },
    { id: "off", label: t("common.no", "Nie") },
  ];
  const noteLayoutItems: ReadonlyArray<SegmentedTabItem<NoteLayout>> = [
    { id: "fit", label: t("projects.score_package.item.note_layout_fit", "Dopasuj") },
    { id: "own_page", label: t("projects.score_package.item.note_layout_own_page", "Od nowej strony") },
  ];

  const edition = item.editions.find((option) => option.id === item.selected_edition_id) ?? null;

  // What the book does to the publisher's page numbers on this piece's pages.
  const folios = item.source_folios;
  const folioLine = folios
    ? [
        folios.automatic_pages === null
          ? t("projects.score_package.item.source_folios_auto_unknown", "Automat jeszcze nie sprawdził tego wydania")
          : folios.automatic_pages.length > 0
            ? t("projects.score_package.item.source_folios_auto", "Automat zakrywa s. {{pages}}", {
                pages: formatPages(folios.automatic_pages),
              })
            : t("projects.score_package.item.source_folios_auto_none", "Automat nic nie zakrywa"),
        ...(folios.manual_pages.length > 0
          ? [t("projects.score_package.item.source_folios_manual", "ręcznie s. {{pages}}", {
              pages: formatPages(folios.manual_pages),
            })]
          : []),
        ...(folios.kept_pages.length > 0
          ? [t("projects.score_package.item.source_folios_kept", "wyjątki s. {{pages}}", {
              pages: formatPages(folios.kept_pages),
            })]
          : []),
      ].join(" · ")
    : "";

  // Marks speak up only when some would silently not print. The count rides in
  // parentheses, never in a declined slot.
  const markingsLine =
    item.markings.status === "wrong_edition"
      ? t(
          "projects.score_package.item.markings_wrong_edition",
          "Twoje oznaczenia ({{n}}) są na innym wydaniu tego utworu. Oprawione wydanie nie ma żadnych, więc książka wyjdzie bez nich.",
          { n: item.markings.other_edition },
        )
      : item.markings.status === "pending"
        ? t(
            "projects.score_package.item.markings_pending",
            "Oznaczenia dla chóru ({{n}}) są na stronach, których zapisana książka jeszcze nie ma. Trafią do egzemplarzy po ponownym złożeniu.",
            { n: item.markings.pending_rebuild },
          )
        : item.markings.status === "partial"
          ? t(
              "projects.score_package.item.markings_outside_range",
              "Część Twoich oznaczeń ({{n}}) wypada poza oprawionymi stronami i nie trafi do druku.",
              { n: item.markings.outside_range },
            )
          : null;

  // What the card prints, then the decision that made it so.
  const cardLine = ((): string => {
    if (!cardsActive) {
      return item.card_enabled === false
        ? t("projects.score_book.piece.card_off_item", "Bez karty przed tym utworem, tylko w tym koncercie.")
        : t("projects.score_book.piece.card_off_book", "Bez karty przed utworem, jak w całej książce.");
    }
    const prints =
      item.card_elements_effective.length > 0
        ? t("projects.score_book.piece.card_prints", "Karta drukuje: {{elements}}.", {
            elements: listOf(item.card_elements_effective),
          })
        : t("projects.score_book.piece.card_prints_nothing", "Karta jest pusta.");
    const withheld = listOf(item.withheld_elements);
    const recommendation = item.piece_print_text.recommendation;
    switch (item.card_origin) {
      case "item":
        return `${prints} ${t("projects.score_book.piece.origin_item", "Ten zestaw ustawiono dla tego koncertu.")}`;
      case "piece":
        return withheld
          ? `${prints} ${t("projects.score_book.piece.origin_piece_omit", "Decyzja przy utworze w bibliotece pomija: {{elements}}.", { elements: withheld })}`
          : `${prints} ${t("projects.score_book.piece.origin_piece_keep", "Tekst drukuje decyzja przy utworze w bibliotece.")}`;
      case "suggestion":
        return withheld
          ? `${prints} ${t("projects.score_book.piece.origin_suggestion", "Ocena tekstu pomija: {{elements}}. {{reason}}", {
              elements: withheld,
              reason: recommendation?.reason ?? "",
            })}`.trim()
          : prints;
      case "book":
        return `${prints} ${t("projects.score_book.piece.origin_book", "Tak, jak w całej książce.")}`;
    }
  })();
  const decidedInLibrary = item.card_origin === "piece" || item.card_origin === "suggestion";

  return (
    <div className="flex flex-col gap-8">
      <FormSection heading={t("projects.score_book.piece.music", "Nuty i strony")}>
        <div className="flex flex-col gap-4">
          <Text size="sm" color="graphite">
            {edition
              ? t("projects.score_book.piece.edition", "Z wydania {{edition}}.", { edition: edition.label })
              : t(
                  "projects.score_book.piece.no_edition",
                  "Ten utwór nie ma jeszcze nut: w książce stanie za niego strona zastępcza.",
                )}{" "}
            {item.editions.length > 1 && (
              <Link to={projectHubPath(projectId, "program")} className={INLINE_ACT}>
                {t("projects.score_book.piece.edition_in_program", "Wydanie wybierasz w Utworach")}
              </Link>
            )}
          </Text>

          {markingsLine && (
            <Text size="sm" color="default">
              {markingsLine}
            </Text>
          )}

          {item.copies_shortfall && (
            <Text size="sm" color="default">
              {t(
                "projects.score_package.item.over_copies",
                "Obsada ({{cast}}) przewyższa liczbę posiadanych egzemplarzy licencji ({{copies}}). Upewnij się, że masz dość kopii lub dodatkową licencję.",
                { cast: item.copies_shortfall.cast_size, copies: item.copies_shortfall.copies_owned },
              )}
            </Text>
          )}

          {item.has_pdf && (
            <div className="flex flex-col gap-1.5">
              <Text as="span" size="sm" weight="medium" color="graphite">
                {t("projects.score_package.item.page_range", "Zakres stron")}
              </Text>
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-20 shrink-0">
                  <Input
                    type="number"
                    min={1}
                    placeholder="1"
                    value={draft.start}
                    onChange={(e) => setDraft((d) => ({ ...d, start: e.target.value }))}
                    onBlur={(e) => commitNumber("pdf_page_start", e.target.value)}
                    aria-label={t("projects.score_package.item.page_start", "Strona początkowa")}
                  />
                </div>
                <Text as="span" color="muted" aria-hidden="true">
                  –
                </Text>
                <div className="w-20 shrink-0">
                  <Input
                    type="number"
                    min={1}
                    placeholder={
                      item.edition_page_count
                        ? String(item.edition_page_count)
                        : t("projects.score_package.item.last", "ost.")
                    }
                    value={draft.end}
                    onChange={(e) => setDraft((d) => ({ ...d, end: e.target.value }))}
                    onBlur={(e) => commitNumber("pdf_page_end", e.target.value)}
                    aria-label={t("projects.score_package.item.page_end", "Strona końcowa")}
                  />
                </div>
                {item.selected_edition_id && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    casing="sentence"
                    leftIcon={<BookOpen size={14} aria-hidden="true" />}
                    onClick={() => onPreviewEdition()}
                  >
                    {t("projects.score_package.item.show_edition", "Pokaż wydanie")}
                  </Button>
                )}
              </div>
              {/* Where the strip cannot show the AI's start page, it is offered
                  as one press. */}
              {!hasStrip && item.suggested_start != null && item.pdf_page_start !== item.suggested_start && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  casing="sentence"
                  className="self-start"
                  leftIcon={<Sparkles size={14} aria-hidden="true" />}
                  onClick={() => onPatch({ pdf_page_start: item.suggested_start })}
                >
                  {t("projects.score_package.item.suggested_start", "Nuty od s. {{n}}: przytnij opis wydawcy", {
                    n: item.suggested_start,
                  })}
                </Button>
              )}
            </div>
          )}

          {item.has_pdf && item.selected_edition_id && thumbnailsLoading && <EditionThumbnailSkeleton />}
          {hasStrip && <EditionThumbnailStrip item={item} thumbnails={stripPages} onPatch={onPatch} />}

          {item.has_pdf && (
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                <Text as="span" size="sm" weight="medium" color="graphite">
                  {t("projects.score_package.item.hide_source_numbers", "Ukryj numery stron wydawcy")}
                </Text>
                <SegmentedTabs<InheritTriState>
                  items={triStateItems}
                  value={triState(item.hide_source_page_numbers)}
                  onChange={(id) => onPatch({ hide_source_page_numbers: fromTriState(id) })}
                  ariaLabel={t("projects.score_package.item.hide_source_numbers", "Ukryj numery stron wydawcy")}
                />
              </div>
              {folios && item.selected_edition_id && (
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div className="flex min-w-0 flex-col">
                    <Text size="sm" color="muted" className="tabular-nums">
                      {folioLine}
                    </Text>
                    {numberingOff && (
                      <Text size="sm" color="crimson">
                        {t(`folioReview.off.${numberingOff}`)}
                      </Text>
                    )}
                  </div>
                  <Button type="button" variant="ghost" size="sm" casing="sentence" onClick={() => onPreviewEdition(true)}>
                    {t("projects.score_package.item.source_folios_check", "Sprawdź numery stron")}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </FormSection>

      <FormSection heading={t("projects.score_package.item.card", "Karta przed utworem")}>
        <div className="flex flex-col gap-4">
          <Text size="sm" color="graphite">
            {cardLine}{" "}
            {decidedInLibrary && (
              <Link to={`/panel/archive-management/${item.piece_id}`} className={INLINE_ACT}>
                {t("projects.score_book.piece.change_in_library", "Zmień w bibliotece")}
              </Link>
            )}
          </Text>

          {item.readiness.overall === "low" && (
            <Text size="sm" color="default">
              {t("projects.score_book.piece.low_confidence", "Część danych karty ma niską pewność.")}{" "}
              <Link to={`/panel/archive-management/${item.piece_id}`} className={INLINE_ACT}>
                {t("projects.score_book.piece.fix_in_library", "Popraw w bibliotece")}
              </Link>
            </Text>
          )}

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <Text as="span" size="sm" weight="medium" color="graphite">
              {t("projects.score_book.piece.card_in_concert", "Karta w tym koncercie")}
            </Text>
            <SegmentedTabs<InheritTriState>
              items={triStateItems}
              value={triState(item.card_enabled)}
              onChange={(id) => onPatch({ card_enabled: fromTriState(id) })}
              ariaLabel={t("projects.score_book.piece.card_in_concert", "Karta w tym koncercie")}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
            <Text as="span" size="sm" weight="medium" color="graphite">
              {t("projects.score_package.item.card_elements_label", "Elementy karty")}
            </Text>
            <div className="flex items-center gap-1">
              {item.card_elements !== null && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  casing="sentence"
                  leftIcon={<RotateCcw size={14} aria-hidden="true" />}
                  onClick={() => onPatch({ card_elements: null })}
                >
                  {t("projects.score_package.item.reset_elements", "Domyślne")}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                casing="sentence"
                disabled={!cardsActive}
                leftIcon={<Eye size={14} aria-hidden="true" />}
                onClick={onPreviewCard}
              >
                {t("projects.score_package.item.preview_card", "Podgląd karty")}
              </Button>
            </div>
          </div>
          <CardElementPills
            elements={[...cardElements]}
            selected={elementsSet}
            disabled={!cardsActive}
            onToggle={toggleElement}
            statusFor={(element) => item.readiness.elements[element]}
          />
          <CardElementLegend />

          {/* Only where a frontispiece prints a note it could move, and while the
              break is set, so it can be undone. */}
          {(item.note_on_new_page ||
            (concertCards &&
              cardsActive &&
              elementsSet.has("note") &&
              (item.readiness.elements.note === "ready" || item.readiness.elements.note === "low"))) && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
              <Text as="span" size="sm" weight="medium" color="graphite">
                {t("projects.score_package.item.note_layout", "Nota na karcie")}
              </Text>
              <SegmentedTabs<NoteLayout>
                items={noteLayoutItems}
                value={item.note_on_new_page ? "own_page" : "fit"}
                onChange={(id) => onPatch({ note_on_new_page: id === "own_page" })}
                ariaLabel={t("projects.score_package.item.note_layout", "Nota na karcie")}
              />
            </div>
          )}
        </div>
      </FormSection>

      <FormSection heading={t("projects.score_package.item.card_content_label", "Tekst i etykiety")}>
        <div className="flex flex-col gap-4">
          {item.translations.length > 0 && (
            <Select
              label={t("projects.score_package.item.translation_pick", "Tłumaczenie na karcie")}
              value={item.explicit_translation_id ?? ""}
              onValueChange={(translationId) => onPatch({ translation_id: translationId || null })}
              placeholder={t("projects.score_package.item.translation_auto", "Automatycznie (język książki)")}
              clearLabel={t("projects.score_package.item.translation_auto", "Automatycznie (język książki)")}
              options={item.translations.map((tr) => ({
                value: String(tr.id),
                label: `${tr.language.toUpperCase()} · ${
                  tr.is_singable
                    ? t("projects.score_package.item.translation_singable", "śpiewne")
                    : t("projects.score_package.item.translation_literal", "dosłowne")
                }${tr.translator ? `, ${tr.translator}` : ""}`,
              }))}
            />
          )}
          <Input
            label={t("projects.score_package.item.performers", "Wykonawcy / obsada")}
            placeholder={t("projects.score_package.item.performers_ph", "np. Sopran solo: J. Kowalska · organy: A. Nowak")}
            value={draft.performers}
            onChange={(e) => setDraft((d) => ({ ...d, performers: e.target.value }))}
            onBlur={(e) => commitText("performers", e.target.value)}
          />
          {/* Both override what the slot decides, so each shows the value it
              would replace: an empty field means "as the liturgy has it". */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label={t("projects.score_package.item.section_label", "Sekcja (nadpisanie)")}
              placeholder={item.section_effective || t("projects.score_package.item.section_ph", "np. Liturgia eucharystyczna")}
              value={draft.section}
              onChange={(e) => setDraft((d) => ({ ...d, section: e.target.value }))}
              onBlur={(e) => commitText("section_label", e.target.value)}
            />
            <Input
              label={t("projects.score_package.item.role_prefix", "Rola / funkcja (nadpisanie)")}
              placeholder={item.role_prefix_effective || t("projects.score_package.item.role_ph", "np. Ofiarowanie:")}
              value={draft.role}
              onChange={(e) => setDraft((d) => ({ ...d, role: e.target.value }))}
              onBlur={(e) => commitText("role_prefix", e.target.value)}
            />
          </div>
          {item.slot_label && (
            <Text size="sm" color="muted">
              {t("projects.score_package.item.slot_derived", "Miejsce w liturgii: {{slot}}. Puste pole = to, co z niego wynika.", {
                slot: item.slot_label,
              })}
            </Text>
          )}
          <Textarea
            label={t("projects.score_package.item.text_override", "Tekst (nadpisanie)")}
            rows={3}
            placeholder={t("projects.score_package.item.text_override_ph", "Zostaw puste, aby użyć tekstu z bazy.")}
            value={draft.text}
            onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
            onBlur={(e) => commitText("text_override", e.target.value)}
          />
          <Textarea
            label={t("projects.score_package.item.note_override", "Nota (nadpisanie)")}
            rows={3}
            placeholder={t("projects.score_package.item.note_override_ph", "Zostaw puste, aby użyć noty z bazy.")}
            value={draft.note}
            onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))}
            onBlur={(e) => commitText("note_override", e.target.value)}
          />
        </div>
      </FormSection>
    </div>
  );
}
