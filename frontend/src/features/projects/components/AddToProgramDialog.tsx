/**
 * @file AddToProgramDialog.tsx
 * @description `Dodaj utwór`: the library as a dialog over Program → Utwory,
 * as Obsada's `AddToCastDialog` (`.ai/04` § Inside the sheet: nothing stands
 * open beside a list). A search over titles and composers, then a row per
 * piece with what decides a programme at a glance: the title in the work's
 * serif, the composer, the voicing and the duration. A piece already in the
 * programme says `w programie` in place of `Dodaj`. Each addition leaves the
 * dialog open for the next.
 *
 * In a Mass or a wedding the head names the moment the pieces go to as a
 * select, `Bez miejsca w liturgii` included; the page keeps it in the address
 * (`?miejsce=communion`), so a moment's way in from the page opens the dialog
 * there. A search that finds nothing offers `Nowy utwór „…”`, the title filled.
 * @module features/projects/components/AddToProgramDialog
 */

import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Library, Search } from "lucide-react";

import { VoicingLetters } from "@/features/archive/components/VoicingLetters";
import { foldDiacritics } from "@/shared/lib/text";
import type { Piece } from "@/shared/types";
import { RecordList, RecordRow, type RecordColumn } from "@/shared/ui/composites/RecordList";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";
import { Select } from "@/shared/ui/primitives/Select";
import { Text } from "@/shared/ui/primitives/typography";

import type { LiturgicalSlotOption } from "../api/project.service";
import { getComposerName } from "../lib/pieceLabels";
import { formatClockDuration } from "../lib/programDuration";

const LIBRARY_COLUMNS: readonly RecordColumn[] = [
  { width: "xl", align: "start" },
  { width: "xs", compact: "stack" },
];

interface AddToProgramDialogProps {
  readonly pieces: readonly Piece[];
  /** The pieces already in the programme, by id. */
  readonly inProgramme: ReadonlySet<string>;
  /** The kind's moments in the rite's order; empty for a concert. */
  readonly moments: readonly LiturgicalSlotOption[];
  /** The moment the pieces go to; `""` for none. */
  readonly moment: string;
  readonly onMomentChange: (moment: string) => void;
  readonly addingPieceId: string | null;
  readonly onAdd: (pieceId: string) => void;
  /** A piece the library does not hold yet, by the title searched for. */
  readonly onNewPiece: (title: string) => void;
  readonly onClose: () => void;
}

export const AddToProgramDialog = ({
  pieces,
  inProgramme,
  moments,
  moment,
  onMomentChange,
  addingPieceId,
  onAdd,
  onNewPiece,
  onClose,
}: AddToProgramDialogProps): React.JSX.Element => {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const typed = query.trim();

  const found = useMemo(() => {
    const needle = foldDiacritics(typed);
    const sorted = [...pieces].sort((a, b) => a.title.localeCompare(b.title));
    if (!needle) return sorted;
    // The composer is half of how a piece is named out loud ("that Mozart").
    return sorted.filter((piece) =>
      foldDiacritics(`${piece.title} ${getComposerName(piece) ?? ""}`).includes(needle),
    );
  }, [pieces, typed]);

  const unplaced = t("projects.program.groups.unplaced", "Bez miejsca w liturgii");

  return (
    <SheetDialog
      isOpen
      onClose={onClose}
      size="xl"
      title={t("projects.program.add.title", "Dodaj utwór")}
      footer={
        <Button type="button" variant="outline" casing="sentence" onClick={onClose}>
          {t("projects.program.add.done", "Gotowe")}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {moments.length > 0 && (
          <Select
            options={moments.map((option) => ({ value: option.value, label: option.label }))}
            value={moment}
            onValueChange={onMomentChange}
            placeholder={unplaced}
            clearLabel={unplaced}
            ariaLabel={t("projects.program.add.moment_aria", "Miejsce w liturgii")}
          />
        )}
        <Input
          type="search"
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          leftIcon={<Search size={16} aria-hidden="true" />}
          placeholder={t("projects.program.add.search", "Szukaj utworu lub kompozytora…")}
          aria-label={t("projects.program.add.search", "Szukaj utworu lub kompozytora…")}
        />
        {found.length === 0 ? (
          <StatePanel
            variant="inline"
            className="py-10"
            icon={typed ? <Search size={24} aria-hidden="true" /> : <Library size={24} aria-hidden="true" />}
            title={
              typed
                ? t("projects.program.add.no_matches", "Biblioteka nie ma takiego utworu")
                : t("projects.program.add.library_empty", "Biblioteka nie ma jeszcze utworów")
            }
            actions={
              typed ? (
                <Button variant="outline" casing="sentence" onClick={() => onNewPiece(typed)}>
                  {t("projects.program.add.new_piece", "Nowy utwór „{{title}}”", { title: typed })}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <RecordList label={t("projects.program.add.library_aria", "Biblioteka")} columns={LIBRARY_COLUMNS}>
            {found.map((piece) => {
              const pieceId = String(piece.id);
              return (
                <RecordRow
                  key={pieceId}
                  title={piece.title}
                  voice="work"
                  facts={[getComposerName(piece)]}
                  meta={[
                    piece.voicing?.trim() ? <VoicingLetters voicing={piece.voicing.trim()} /> : null,
                    formatClockDuration(piece.estimated_duration),
                  ]}
                  // One width for both answers, so the columns stand under each other.
                  actions={
                    <span className="flex w-24 justify-end">
                    {inProgramme.has(pieceId) ? (
                      <Text as="span" size="sm" color="muted">
                        {t("projects.program.add.in_programme", "w programie")}
                      </Text>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        casing="sentence"
                        isLoading={addingPieceId === pieceId}
                        onClick={() => onAdd(pieceId)}
                        aria-label={t("projects.program.add.one_aria", "Dodaj {{title}} do programu", {
                          title: piece.title,
                        })}
                      >
                        {t("projects.program.add.one", "Dodaj")}
                      </Button>
                    )}
                    </span>
                  }
                />
              );
            })}
          </RecordList>
        )}
      </div>
    </SheetDialog>
  );
};
