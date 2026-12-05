/**
 * @file PieceRow.tsx
 * @description One piece in the songbook, a `RecordRow` on the sheet: its
 * number in the programme (`bis` for an encore), the title, the composer, the
 * reader's part and how far they are with it in the list's two columns, and
 * one act, `Odtwórz`, which plays the practice mix without leaving the list.
 * The row opens the piece's page, where the score, the console and the text
 * are; the project's score stand heads the project's rows
 * (`ProjectMaterialGroup`).
 *
 * Inside a member preview the row still opens, into the piece as the singer is
 * served it, because half of what they are given lives nowhere else; the
 * player stays, dimmed and inert, since a preview has no docked transport.
 * @module features/materials/components/PieceRow
 */
import React from "react";
import { useTranslation } from "react-i18next";
import { Pause, Play } from "lucide-react";

import {
  previewPiecePath,
  useArtistPreview,
} from "@/app/providers/ArtistPreviewProvider";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import {
  RecordRow,
  recordActionClass,
  type RecordColumn,
} from "@/shared/ui/composites/RecordList";
import { cn } from "@/shared/lib/utils";
import {
  buildPracticeSources,
  practiceTracksOf,
  usePracticePlayer,
} from "../player/PracticePlayerProvider";
import { holdsTake } from "../player/practicePlayerEngine";
import { usePiecePagePath } from "../hooks/usePiecePagePath";
import { ReadinessWord } from "./ReadinessControl";
import type { MaterialsPiece } from "../types/materials.dto";

/** The reader's part, then how far they are with it; on a phone one over the other. */
export const SONGBOOK_COLUMNS: readonly RecordColumn[] = [
  { width: "xl", align: "start", compact: "stack" },
  { width: "lg", align: "start", compact: "stack" },
];

/** The number's slot, shared with the stand's row so the titles keep one edge. */
export const SONGBOOK_LEADING = "flex w-6 justify-start tabular-nums";

interface PieceRowProps {
  piece: MaterialsPiece;
  projectId: string;
  /** The piece's number in the programme, or null for an encore. */
  number: number | null;
  /** The reader has no part to report on here (they lead or run the project). */
  hideReadiness?: boolean;
}

export const PieceRow = ({
  piece,
  projectId,
  number,
  hideReadiness = false,
}: PieceRowProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { isPreview, artist: previewArtist } = useArtistPreview();
  const { engine, snapshot } = usePracticePlayer();
  const piecePagePath = usePiecePagePath();

  const hasTracks = practiceTracksOf(piece).length > 0;
  const isLoaded = holdsTake(snapshot, piece.id, "practice");
  const isPlaying = isLoaded && snapshot.isPlaying;

  const piecePath =
    isPreview && previewArtist
      ? previewPiecePath(previewArtist.id, projectId, piece.id)
      : piecePagePath(projectId, piece.id);
  const isNavigable = !isPreview || previewArtist !== null;

  const solos = piece.my_solos?.length ?? 0;
  const flags = [
    piece.is_instrumental ? (
      <Badge key="instrumental" variant="neutral">
        {t("materials.piece.instrumental_badge", "Instrumentalny")}
      </Badge>
    ) : null,
    solos > 0 ? (
      <Badge key="solo" variant="neutral">
        {solos > 1
          ? t("materials.piece.solo_badge_count", "Solo ×{{count}}", { count: solos })
          : t("materials.piece.solo_badge", "Solo")}
      </Badge>
    ) : null,
  ].filter((flag) => flag !== null);

  // A withheld readiness (null) says nothing in the row: the section's head
  // says it once. Nor does music the reader is not given carry a state.
  const readiness =
    !hideReadiness && !piece.materials_withheld && piece.my_readiness !== null ? (
      <ReadinessWord value={piece.my_readiness} />
    ) : null;
  const part = piece.my_casting
    ? piece.my_casting.voice_line_display || piece.my_casting.voice_line
    : null;

  const togglePlay = (): void => {
    if (isLoaded) {
      engine.toggle();
      return;
    }
    const { source, tracks } = buildPracticeSources(piece, projectId);
    engine.load(source, tracks, { autoplay: true });
  };

  const playLabel = isPlaying
    ? t("materials.row.pause", "Pauza")
    : t("materials.row.listen_piece", "Odtwórz: {{title}}", { title: piece.title });

  return (
    <RecordRow
      open={isNavigable ? { to: piecePath } : undefined}
      title={piece.title}
      voice="work"
      leading={
        <Text as="span" size="base" color="graphite" className={SONGBOOK_LEADING}>
          {number === null ? t("projects.index.encore", "bis") : number}
        </Text>
      }
      flags={flags.length > 0 ? flags : undefined}
      facts={[piece.composer?.full_name || null]}
      meta={[part, readiness]}
      actions={
        // Every row keeps the act's width, so the columns stand one under another.
        hasTracks ? (
          <span inert={isPreview} className={cn(isPreview && INERT_SURFACE)}>
            <Button
              variant="ghost"
              size="icon"
              onClick={togglePlay}
              aria-label={playLabel}
              title={playLabel}
              className={cn(recordActionClass, isPlaying && "text-ethereal-ink")}
            >
              {isPlaying ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            </Button>
          </span>
        ) : (
          <span aria-hidden="true" className={cn(recordActionClass, "invisible")} />
        )
      }
    />
  );
};
