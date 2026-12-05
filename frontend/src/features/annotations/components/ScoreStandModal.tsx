/**
 * @file ScoreStandModal.tsx
 * @description The one "music stand": a full-screen score viewer with the
 * conductor/personal annotation layer already wired in. Every in-panel score
 * of one edition opens through this — the library, a piece's other editions,
 * and the project's stand when it walks the programme edition by edition — so
 * annotations are the default everywhere and the PdfViewerModal +
 * useScoreAnnotator wiring lives in exactly one place. Its sheet holds the
 * score's own tab ("Nuty": page, fit, the host's section such as the starting
 * pitches, the file) beside the marks.
 *
 * A host that walks a programme hands in the programme as contents, the bar's
 * words for the piece on the stand, and its own turn of the pieces (`[` `]`),
 * which is offered each key before the annotator.
 *
 * FSD: annotations is the feature every score surface already depends on, so it
 * owns this composite. The PDF byte source is INJECTED (`fetchBlob`) rather than
 * imported, so this stays free of any materials/archive dependency (no feature
 * cycle) and `shared/` stays domain-free.
 * @module features/annotations/components/ScoreStandModal
 */

import { MODERATE_BPM } from "@/shared/lib/music/tempoFromMarking";
import React, { useCallback } from "react";
import { useTranslation } from "react-i18next";

import type { FitMode, PdfContentsEntry, PdfPageApi } from "@/shared/ui/composites/PdfViewer";
import { PdfViewerModal } from "@/shared/ui/composites/PdfViewerModal";

import {
  useScoreAnnotator,
  type DelegateLayer,
  type ScoreAnnotatorMode,
} from "../useScoreAnnotator";

export interface ScoreStandModalProps {
  readonly isOpen: boolean;
  /** Edition whose annotations to load; null is a plain reader with no pencil. */
  readonly editionId: string | null;
  /** Streams the gated score PDF — injected so this stays domain-free. */
  readonly fetchBlob: (() => Promise<Blob>) | null;
  /** Cache identity of the bytes; the edition's id when absent. */
  readonly docKey?: string;
  readonly initialPage?: number;
  readonly title: string;
  readonly subtitle?: string;
  readonly fileName?: string;
  /** Beats per minute of the piece (`tempoFromMarking`), for the hand that opens the score. */
  readonly tempo?: number;
  /**
   * conductor → managers draw the shared/conductor layers; leader → a project
   * leader also writes the layers in `delegateLayers`; personal → choristers
   * get their own private pencil layer over the read-only shared marks.
   */
  readonly mode: ScoreAnnotatorMode;
  readonly delegateLayers?: readonly DelegateLayer[];
  /** The host's section in the stand's sheet — materials puts the piece's pitches here. */
  readonly sheetSection?: React.ReactNode;
  /**
   * Whether this score may be exported (open/share/download). Forwarded to the
   * viewer; defaults to `true`. Pass the edition's server-computed `can_export`
   * so a protected score stays in-app-only for choristers.
   */
  readonly canExport?: boolean;
  /**
   * Fit this edition requires in performance mode — `page` for one system per
   * page, where any partial view cuts the system. Undefined leaves the
   * reader's habit in charge.
   */
  readonly preferredFit?: FitMode;
  /** The project the score was opened from, when the reader may tell its choir. */
  readonly notifyProjectId?: string | null;
  /** Open with the tools out and the last one in hand — see `useScoreAnnotator`. */
  readonly openReady?: boolean;
  /** Keep the layer the next mark goes to under this key — see `useScoreAnnotator`. */
  readonly layerScope?: string | null;
  /** The programme the stand walks, in the sheet's first tab. */
  readonly contents?: readonly PdfContentsEntry[];
  readonly contentsTitle?: string;
  /** The sheet's first tab; "Nuty" when absent. */
  readonly mainTabLabel?: string;
  /** The bar's words for where a page sits ("2 · Locus iste"). */
  readonly describePage?: (page: number) => string | null;
  /** The host's first claim on a key, before the annotator's (a piece turn). */
  readonly claimKey?: (event: KeyboardEvent) => boolean;
  /** Every page the reader comes to, once the document is open. */
  readonly onPageChange?: (page: number) => void;
  /** The host's control at the head of the top band (an offline download). */
  readonly headSlot?: React.ReactNode;
  readonly onClose: () => void;
}

export const ScoreStandModal = ({
  isOpen,
  editionId,
  fetchBlob,
  docKey,
  initialPage,
  title,
  subtitle,
  fileName,
  tempo = MODERATE_BPM,
  mode,
  delegateLayers,
  sheetSection,
  canExport = true,
  preferredFit,
  notifyProjectId = null,
  openReady = false,
  layerScope = null,
  contents,
  contentsTitle,
  mainTabLabel,
  describePage,
  claimKey: hostClaimKey,
  onPageChange,
  headSlot,
  onClose,
}: ScoreStandModalProps): React.JSX.Element => {
  const { t } = useTranslation();
  // A closed stand stays mounted under the page that owns it; it must not poll
  // or take Ctrl+Z from that page while nothing of it is on screen.
  const annotator = useScoreAnnotator({
    editionId,
    mode,
    delegateLayers,
    active: isOpen,
    notifyProjectId,
    openReady,
    layerScope,
  });
  const { claimKey: annotatorClaimKey, onPageApiChange: updateAnnotatorPage } = annotator;
  const claimKey = useCallback(
    (event: KeyboardEvent) => (hostClaimKey?.(event) ?? false) || annotatorClaimKey(event),
    [annotatorClaimKey, hostClaimKey],
  );
  const handlePageApiChange = useCallback(
    (api: PdfPageApi) => {
      updateAnnotatorPage(api);
      if (api.numPages !== null) onPageChange?.(api.currentPage);
    },
    [onPageChange, updateAnnotatorPage],
  );

  return (
    <PdfViewerModal
      isOpen={isOpen}
      title={title}
      subtitle={subtitle}
      fileName={fileName}
      tempo={tempo}
      fetchBlob={fetchBlob}
      initialPage={initialPage}
      docKey={docKey ?? editionId ?? undefined}
      toolbarSlot={annotator.toolbarSlot}
      renderPageOverlay={annotator.renderPageOverlay}
      overlaySlot={annotator.overlaySlot}
      modalSlot={annotator.modalSlot}
      sheetTabs={annotator.sheetTabs}
      sheetSection={sheetSection}
      mainTabLabel={mainTabLabel ?? t("annotations.score_tab", "Nuty")}
      contents={contents}
      contentsTitle={contentsTitle}
      describePage={describePage}
      onPageApiChange={handlePageApiChange}
      claimKey={claimKey}
      headSlot={headSlot}
      // The stand has the whole screen, so a landscape tablet's margin can
      // carry the tools as a rail.
      toolLayout="rail"
      canExport={canExport}
      // Music is read off a stand at arm's length; a call sheet is read in the
      // hand. The remembered fit belongs to the posture, not to the app.
      fitScope="score"
      preferredFit={preferredFit}
      onClose={onClose}
    />
  );
};
