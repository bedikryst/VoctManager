/**
 * @file PieceRow.tsx
 * @description Slim, tap-first list row for one piece in the Songbook.
 * The two most frequent actions (open score, play my voice track) are always
 * visible — never hidden behind an accordion. "Nuty" opens the project's score
 * stand at this piece wherever the stand holds it, so a rehearsal turns from
 * piece to piece on one stand; otherwise (a built book that leaves the piece
 * out) the piece's own edition opens here, with the same rehearsal dock
 * (starting pitches + player remote) as on the piece page. The whole row
 * navigates to the piece page for everything else.
 */
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronRight, FileText, Lock, Play, Square } from "lucide-react";

import { useAuth } from "@/app/providers/AuthProvider";
import {
  previewPiecePath,
  useArtistPreview,
} from "@/app/providers/ArtistPreviewProvider";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { isManager } from "@/shared/auth/rbac";
import { GlassCard } from "@/shared/ui/composites/GlassCard";
import { ScoreStandModal, scoreStandAccessFor } from "@/features/annotations";
import { Eyebrow, Heading, Text } from "@/shared/ui/primitives/typography";
import { getPiecePdfLinks } from "@/features/archive/constants/piecePdfs";
import { cn } from "@/shared/lib/utils";
import {
  buildPracticeSources,
  practiceTracksOf,
  usePracticePlayer,
} from "../player/PracticePlayerProvider";
import { holdsTake } from "../player/practicePlayerEngine";
import { RehearsalSection } from "../player/RehearsalSection";
import { MaterialsService } from "../api/materials.service";
import { usePiecePagePath } from "../hooks/usePiecePagePath";
import { ReadinessDot } from "./ReadinessControl";
import type { MaterialsPiece } from "../types/materials.dto";

interface PieceRowProps {
  piece: MaterialsPiece;
  projectId: string;
  order: number;
  isEncored: boolean;
  isArchived: boolean;
  /** Conductor view: no personal readiness, so the status dot is suppressed. */
  hideReadiness?: boolean;
  /** The reader may tell this project's choir about new marks from the stand. */
  canNotifyChoir?: boolean;
  /**
   * Opens the project's score stand at this piece and resolves true, or
   * resolves false when the stand does not hold it — the edition opens then.
   */
  openInStand?: (pieceId: string, order: number) => Promise<boolean>;
}

export const PieceRow = ({
  piece,
  projectId,
  order,
  isEncored,
  isArchived,
  hideReadiness = false,
  canNotifyChoir = false,
  openInStand,
}: PieceRowProps): React.JSX.Element => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  // Inside a preview this row belongs to somebody else's screen. It still
  // opens — into the piece as the SINGER is served it, inside the preview —
  // because half of what they are given (their part, the conductor's note to
  // them, the text, the divisi) lives nowhere else. The quick actions do not:
  // the score modal would layer the manager's conductor annotations over the
  // page the singer sees and burn a copy number in their name, and the player
  // has no docked transport in a preview. That the buttons are still there,
  // dimmed, is the answer to "does Kasia have the score for Sunday".
  const { isPreview, artist: previewArtist } = useArtistPreview();
  const { engine, snapshot } = usePracticePlayer();
  const [isScoreOpen, setIsScoreOpen] = useState<boolean>(false);
  const [isOpeningScore, setIsOpeningScore] = useState<boolean>(false);

  const pdfLinks = getPiecePdfLinks({ editions: piece.editions });
  const primaryPdf = pdfLinks[0] ?? null;
  // Quick-play is the practice mix; the tempo giusto take waits on the page.
  const hasTracks = practiceTracksOf(piece).length > 0;

  const isThisPieceLoaded = holdsTake(snapshot, piece.id, "practice");
  const isThisPiecePlaying = isThisPieceLoaded && snapshot.isPlaying;

  const composerName = piece.composer
    ? `${piece.composer.first_name || ""} ${piece.composer.last_name}`.trim()
    : t("materials.piece.traditional", "Tradycyjny / Nieznany");
  const mySoloCount = piece.my_solos?.length ?? 0;

  const piecePagePath = usePiecePagePath();
  const piecePath =
    isPreview && previewArtist
      ? previewPiecePath(previewArtist.id, projectId, piece.id)
      : piecePagePath(projectId, piece.id);
  const isNavigable = !isPreview || previewArtist !== null;

  const handlePlayToggle = (event: React.MouseEvent) => {
    event.stopPropagation();
    if (isThisPieceLoaded) {
      engine.toggle();
      return;
    }
    const { source, tracks } = buildPracticeSources(piece, projectId);
    engine.load(source, tracks, { autoplay: true });
  };

  const handleOpenScore = async (event: React.MouseEvent) => {
    event.stopPropagation();
    if (isOpeningScore) return;
    if (openInStand) {
      setIsOpeningScore(true);
      const openedStand = await openInStand(piece.id, order);
      setIsOpeningScore(false);
      if (openedStand) return;
    }
    setIsScoreOpen(true);
  };

  return (
    <>
    <GlassCard
      variant="ethereal"
      padding="none"
      isHoverable={false}
      onClick={isNavigable ? () => navigate(piecePath) : undefined}
      role={isNavigable ? "link" : undefined}
      aria-label={isNavigable ? piece.title : undefined}
      className={cn(
        "overflow-hidden transition-all duration-300",
        isNavigable && "cursor-pointer",
        // Retired, not elevated. An archived row used to borrow the premium
        // island's dark fill, which said "this is the important one" about the
        // one piece that is out of the programme — and on a dark ground would
        // have made it the brightest row in the list. It sinks a rung instead
        // and drops its cast, which is what "still here, no longer in play"
        // looks like on either theme.
        isArchived
          ? "border-hairline bg-ethereal-parchment/70 opacity-75 shadow-none"
          : isNavigable &&
              "hover:border-ethereal-gold/40 hover:shadow-glass-ethereal-hover active:scale-[0.995]",
        isThisPieceLoaded && !isArchived && "border-ethereal-sage/40",
      )}
    >
      <div className="flex items-center gap-3 p-3.5 sm:p-4">
        {/* order */}
        <div
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border shadow-glass-solid",
            isArchived
              ? "border-hairline bg-ethereal-marble/50"
              : "border-ethereal-marble bg-ethereal-alabaster text-ethereal-ink",
          )}
          aria-hidden="true"
        >
          <Heading size="lg" weight="medium" color={isArchived ? "graphite" : "default"}>
            {String(order)}
          </Heading>
        </div>

        {/* title + meta */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Heading
              size="lg"
              weight="medium"
              color={isArchived ? "graphite" : "default"}
              truncate
              className="leading-snug"
            >
              {piece.title}
            </Heading>
            {isEncored && (
              <Eyebrow
                as="span"
                color="incense"
                className="shrink-0 rounded border border-ethereal-incense/25 bg-ethereal-incense/10 px-1.5 py-0.5"
              >
                {t("materials.piece.encore_badge", "Bis")}
              </Eyebrow>
            )}
            {piece.is_instrumental && (
              <Eyebrow
                as="span"
                color="incense"
                className="shrink-0 rounded border border-ethereal-incense/25 bg-ethereal-incense/10 px-1.5 py-0.5"
              >
                {t("materials.piece.instrumental_badge", "Instrumentalny")}
              </Eyebrow>
            )}
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-2">
            <Eyebrow color="muted" className="block truncate">
              {composerName}
            </Eyebrow>
            {piece.my_casting && (
              <Eyebrow
                as="span"
                color="incense"
                className="shrink-0 rounded border border-ethereal-sage/20 bg-ethereal-sage/10 px-1.5 py-0.5"
              >
                {piece.my_casting.voice_line_display || piece.my_casting.voice_line}
              </Eyebrow>
            )}
            {/* Beside the choir part, never instead of it: a singer on T1 with
                three solos reads "Tenor 1" and "Solo ×3". */}
            {mySoloCount > 0 && (
              <Eyebrow
                as="span"
                color="amethyst"
                className="shrink-0 rounded border border-ethereal-amethyst/20 bg-ethereal-amethyst/10 px-1.5 py-0.5"
              >
                {mySoloCount > 1
                  ? t("materials.piece.solo_badge_count", "Solo ×{{count}}", {
                      count: mySoloCount,
                    })
                  : t("materials.piece.solo_badge", "Solo")}
              </Eyebrow>
            )}
          </div>
        </div>

        {/* readiness + chevron. A withheld readiness (null) says nothing here:
            the group header states it once, and a "hidden" glyph repeated down
            twelve rows would bury the rows that do carry a mark. Nor does music
            the reader is not given carry a dot — NOT_STARTED on the organ
            voluntary would be a claim about a singer who was never asked. */}
        {!isArchived &&
          !hideReadiness &&
          !piece.materials_withheld &&
          piece.my_readiness !== null && (
            <ReadinessDot value={piece.my_readiness} />
          )}
        {isArchived ? (
          <Lock
            size={15}
            className="shrink-0 text-ethereal-graphite/45"
            aria-hidden="true"
          />
        ) : (
          isNavigable && (
            <ChevronRight
              size={17}
              className="shrink-0 text-ethereal-graphite/35"
              aria-hidden="true"
            />
          )
        )}
      </div>

      {/* quick actions — always visible, never hover-gated (touch first) */}
      {!isArchived && (primaryPdf || hasTracks) && (
        <div
          inert={isPreview}
          className={cn(
            "flex gap-2 border-t border-ethereal-marble/60 bg-ethereal-parchment/25 px-3.5 py-2.5 sm:px-4",
            isPreview && INERT_SURFACE,
          )}
        >
          {primaryPdf && (
            <button
              type="button"
              onClick={(event) => void handleOpenScore(event)}
              aria-busy={isOpeningScore}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-ethereal-marble bg-ethereal-alabaster px-3 py-2 shadow-glass-solid transition-[transform,background-color] hover:bg-ethereal-marble/50 active:scale-95"
            >
              <FileText size={13} className="text-ethereal-sage" aria-hidden="true" />
              <Eyebrow color="default">
                {t("materials.row.score", "Nuty")}
              </Eyebrow>
            </button>
          )}
          {hasTracks && (
            <button
              type="button"
              onClick={handlePlayToggle}
              className={cn(
                "flex flex-1 items-center justify-center gap-2 rounded-lg border px-3 py-2 shadow-glass-solid transition-[transform,background-color] active:scale-95",
                isThisPiecePlaying
                  ? "border-ethereal-sage/80 bg-ethereal-sage text-ink-on-inverse"
                  : "border-ethereal-marble bg-ethereal-alabaster hover:bg-ethereal-marble/50",
              )}
            >
              {isThisPiecePlaying ? (
                <Square size={13} aria-hidden="true" />
              ) : (
                <Play size={13} className="text-ethereal-sage" aria-hidden="true" />
              )}
              <Eyebrow color={isThisPiecePlaying ? "ink-on-inverse" : "default"}>
                {isThisPiecePlaying
                  ? t("materials.row.pause", "Pauza")
                  : t("materials.row.listen", "Odtwórz")}
              </Eyebrow>
            </button>
          )}
          <Text as="span" className="sr-only">
            {t("materials.row.open_details", "Otwórz szczegóły utworu")}
          </Text>
        </div>
      )}
    </GlassCard>

      {primaryPdf && (
        // editionId is gated on open: this modal is rendered per row, so an
        // always-set id would make every songbook row fetch annotations on mount.
        <ScoreStandModal
          isOpen={isScoreOpen}
          editionId={isScoreOpen ? primaryPdf.id : null}
          {...scoreStandAccessFor({
            isManager: isManager(user),
            mayMarkForChoir: piece.may_mark_for_choir,
            mayMarkWithConductor: piece.may_mark_with_conductor === true,
          })}
          title={piece.title}
          subtitle={primaryPdf.label}
          fileName={primaryPdf.label.endsWith(".pdf") ? primaryPdf.label : `${primaryPdf.label}.pdf`}
          fetchBlob={() => MaterialsService.fetchScoreEditionBlob(primaryPdf.id)}
          canExport={primaryPdf.canExport}
          preferredFit={primaryPdf.wholePage ? "page" : undefined}
          notifyProjectId={canNotifyChoir ? projectId : null}
          sheetSection={
            <RehearsalSection
              piece={piece}
              projectId={projectId}
              canEditPitches={isManager(user)}
            />
          }
          onClose={() => setIsScoreOpen(false)}
        />
      )}
    </>
  );
};
