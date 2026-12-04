/**
 * @file NewPieceDialog.tsx
 * @description A new piece, by its title alone, over the library, on
 * `SheetDialog` (anchored near the top, so the similar titles growing under
 * the field never move it under the cursor). The piece
 * card is the one editor a piece has: "Utwórz" creates the piece and opens its
 * card, which asks for a score and saves every other field itself.
 *
 * While the title is typed, the pieces the library already holds under a
 * similar title are listed under the field, each opening its own card, so a
 * duplicate is seen before it is made. Similar means one title holds the other
 * from the start of a word, with case, diacritics and punctuation folded away:
 * "ave verum" finds "Ave verum corpus", "verum" finds it too, and so does
 * "Ave verum corpus KV 618"; "ria" does not find "Gloria".
 *
 * Opened from a project's programme (`onCreated`), "Utwórz" hands the new
 * piece back instead of opening its card: the programme adds it where it was
 * being planned, and its row there says the piece has no score yet.
 * @module features/archive/components/NewPieceDialog
 */

import React, { useDeferredValue, useId, useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { toastApiError } from "@/shared/api/errors";
import { foldDiacritics } from "@/shared/lib/text";
import type { Piece } from "@/shared/types";
import { RecordList, RecordRow } from "@/shared/ui/composites/RecordList";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";
import { Text } from "@/shared/ui/primitives/typography";

import { useCreatePiece, usePieces } from "../api/archive.queries";
import { pieceCardPath } from "../constants/libraryScope";
import { pieceComposerName } from "./PieceRow";

/** `Piece.title`'s column width on the server. */
const TITLE_MAX_LENGTH = 200;

/** A folded title shorter than this matches too much of a library to help. */
const MIN_MATCH_LENGTH = 3;

/** The closest matches listed; the line above them counts all of them. */
const MAX_LISTED = 5;

/** Words only, folded and single-spaced, padded so a match can anchor on a word start. */
const matchKey = (title: string): string =>
  ` ${foldDiacritics(title).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/**
 * Pieces whose title is the typed one, starts with it, holds it from a word
 * start, or is itself held whole inside it, in that order of closeness. The
 * typed title's last word may be half-written, so it matches a word's start
 * rather than the whole word.
 */
const findSimilar = (pieces: readonly Piece[], typed: string): Piece[] => {
  const key = matchKey(typed);
  const partial = key.trimEnd();
  if (partial.trim().length < MIN_MATCH_LENGTH) return [];

  const ranked: { piece: Piece; rank: number }[] = [];
  for (const piece of pieces) {
    const held = matchKey(piece.title);
    const rank =
      held === key
        ? 0
        : held.startsWith(partial)
          ? 1
          : held.includes(partial)
            ? 2
            : held.trim().length >= MIN_MATCH_LENGTH && key.includes(held)
              ? 3
              : null;
    if (rank !== null) ranked.push({ piece, rank });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank || a.piece.title.localeCompare(b.piece.title))
    .map(({ piece }) => piece);
};

interface NewPieceDialogProps {
  /** Already in the field on open: the library's search, when it found nothing. */
  readonly initialTitle?: string;
  /** Takes the new piece instead of opening its card. */
  readonly onCreated?: (piece: Piece) => void;
  readonly onClose: () => void;
}

export const NewPieceDialog = ({
  initialTitle = "",
  onCreated,
  onClose,
}: NewPieceDialogProps): React.JSX.Element => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: pieces = [] } = usePieces();
  const { mutateAsync: createPiece, isPending } = useCreatePiece();
  const [title, setTitle] = useState(initialTitle);
  const formId = useId();

  const typed = useDeferredValue(title);
  const similar = useMemo(() => findSimilar(pieces, typed), [pieces, typed]);
  const listed = similar.slice(0, MAX_LISTED);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed || isPending) return;
    try {
      const piece = await createPiece({ title: trimmed });
      if (onCreated) {
        onCreated(piece);
        onClose();
        return;
      }
      navigate(pieceCardPath(piece.id, null));
    } catch (error) {
      toastApiError(error, t, {
        fallbackDescription: t("archive.new_piece.error", "Nie udało się utworzyć utworu."),
      });
    }
  };

  return (
    <SheetDialog
      isOpen
      onClose={onClose}
      isBusy={isPending}
      isDirty={title.trim() !== "" && title.trim() !== initialTitle.trim()}
      title={t("archive.new_piece.title", "Nowy utwór")}
      description={t("archive.new_piece.hint", "Resztę danych uzupełnisz na karcie utworu.")}
      footer={
        <>
          <Button type="button" variant="ghost" casing="sentence" disabled={isPending} onClick={onClose}>
            {t("common.actions.cancel", "Anuluj")}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            casing="sentence"
            isLoading={isPending}
            disabled={!title.trim()}
          >
            {t("archive.new_piece.submit", "Utwórz")}
          </Button>
        </>
      }
    >
      <form id={formId} className="flex flex-col gap-2" onSubmit={(event) => void submit(event)}>
        <Input
          name="title"
          label={t("archive.new_piece.title_label", "Tytuł")}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={TITLE_MAX_LENGTH}
          autoComplete="off"
          required
          disabled={isPending}
        />
        {/* Always in the tree, so the count is announced as it changes. */}
        <Text as="p" size="sm" color="graphite" role="status">
          {similar.length > 0
            ? t("archive.new_piece.similar", "W bibliotece jest już {{count}} podobnych tytułów", {
                count: similar.length,
              })
            : null}
        </Text>
        {listed.length > 0 && (
          <RecordList label={t("archive.new_piece.similar_aria", "Podobne tytuły w bibliotece")}>
            {listed.map((piece) => (
              <RecordRow
                key={piece.id}
                open={{ to: pieceCardPath(piece.id, null) }}
                title={piece.title}
                voice="work"
                facts={[pieceComposerName(piece), piece.composition_year ? String(piece.composition_year) : null]}
              />
            ))}
          </RecordList>
        )}
        {similar.length > listed.length && (
          <Text as="p" size="sm" color="muted">
            {t("archive.new_piece.more", "i jeszcze {{count}}", {
              count: similar.length - listed.length,
            })}
          </Text>
        )}
      </form>
    </SheetDialog>
  );
};
