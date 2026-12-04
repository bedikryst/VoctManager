/**
 * @file ProjectScoreBook.tsx
 * @description A concert's built score book on the project's stand
 * (`ProjectScoreStand`): fetches the binder's page map, streams the gated PDF
 * and hands both to the stand. It opens at a place the stand names (a piece
 * and the page inside it) and tells the stand each place the reader comes to,
 * so the stand's address and its memory follow the book.
 *
 * The reader's marks are LIVE here — drawn, moved and erased on the page — so
 * the book on screen is the clean one, never a copy with marks composed in:
 * two ways to see one set of marks, one of them uneditable, is a worse answer
 * than one. The stand links to no full view either: that page composes the
 * file on the server, is slow to open, and read to singers as a second stand.
 * A file of the book comes from the sheet's "Pobierz PDF" (`ScoreBookDownload`),
 * which composes the copy only when asked.
 * @module features/projects/components
 */

import React, { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import {
  buildScoreBook,
  EMPTY_SCORE_BOOK,
  itemAtPage,
  ScoreBookModal,
  type DelegateLayer,
  type ScoreAnnotatorMode,
  type ScoreBook,
} from "@/features/annotations";
import { RECONCILING_REFETCH } from "@/shared/api/queryPolicy";

import { projectKeys } from "../api/project.query-keys";
import { ProjectService } from "../api/project.service";
import { ScoreBookDownload } from "./ScoreBookDownload";
import { bookPageOfPlace } from "../lib/scoreBookOpening";

/** A place in the book as the stand counts it: the item's number, the page inside it. */
export interface BookPlace {
  readonly order: number;
  readonly page: number;
}

interface ProjectScoreBookProps {
  readonly projectId: string;
  readonly projectTitle: string;
  readonly isOpen: boolean;
  /**
   * conductor → managers draw the shared/conductor layers; leader → a project
   * leader whose grant opens `delegateLayers` on this programme; personal →
   * choristers write their own private pencil over the read-only shared marks.
   */
  readonly mode?: ScoreAnnotatorMode;
  readonly delegateLayers?: readonly DelegateLayer[];
  /**
   * Whether the reader may tell this project's choir about new marks — a
   * manager or the podium conductor. The book's toolbar then carries
   * "Powiadom chór".
   */
  readonly canNotifyChoir?: boolean;
  /**
   * The sheet section for the piece the reader stands in, by its programme
   * number — the stand passes the piece's starting pitches here.
   */
  readonly pieceSection?: (order: number) => React.ReactNode;
  /** Where the book opens; null opens it at its first piece. */
  readonly opening: BookPlace | null;
  /** Every place inside a piece the reader comes to. */
  readonly onPlace?: (place: BookPlace) => void;
  /** Open with the tools out — see `useScoreAnnotator`'s `openReady`. */
  readonly openReady?: boolean;
  /** Keep the next mark's layer per project — see `useScoreAnnotator`'s `layerScope`. */
  readonly layerScope?: string | null;
  /** The stand's control at the head of the top band (the offline download). */
  readonly headSlot?: React.ReactNode;
  readonly onClose: () => void;
}

export const ProjectScoreBook = ({
  projectId,
  projectTitle,
  isOpen,
  mode = "personal",
  delegateLayers,
  canNotifyChoir = false,
  pieceSection,
  opening,
  onPlace,
  openReady = false,
  layerScope = null,
  headSlot,
  onClose,
}: ProjectScoreBookProps): React.JSX.Element => {
  const { t } = useTranslation();

  const { data, isPending, fetchStatus } = useQuery({
    queryKey: projectKeys.scorePackage.map(projectId),
    queryFn: () => ProjectService.getScoreMap(projectId),
    enabled: isOpen && !!projectId,
    // It describes a built file, but the titles beside it come from the live
    // programme — a piece renamed between two rehearsals has to read correctly
    // in the binder's own navigation.
    ...RECONCILING_REFETCH,
  });

  const book: ScoreBook = useMemo(
    () =>
      data?.available
        ? buildScoreBook(data.pages, data.items, data.labels ?? [], data.unbound ?? [])
        : EMPTY_SCORE_BOOK,
    [data],
  );

  const title = t("score_book.title", "Książka nutowa");
  const fileStem = `Score_${projectTitle.replace(/\s+/g, "_")}`;
  const fileName = `${fileStem}.pdf`;
  const stamp = data?.stamp ?? "";

  const openingItem = opening ? book.items.find((item) => item.order === opening.order) : undefined;
  const initialPage = openingItem && opening
    ? bookPageOfPlace(openingItem, opening.page)
    : (book.items[0]?.first_page ?? 1);
  const handlePageChange = useCallback(
    (page: number) => {
      const item = itemAtPage(book, page);
      if (item) onPlace?.({ order: item.order, page: page - item.first_page + 1 });
    },
    [book, onPlace],
  );

  // The map answers first, and only then are the bytes asked for. Not an
  // ordering whim: the map carries the stamp that names the build, and a phone
  // with no signal can only find its stored copy of the book by that name. The
  // wait ends whether the map arrives or fails — an error just means an
  // unstamped request. A map whose retries are parked for the network has
  // failed for this purpose too: without it the viewer would never be handed
  // anything to ask for.
  const isAwaitingMap = isPending && fetchStatus !== "paused";
  const fetchBlob = useCallback(
    // The clean binder, never the server-composed one: the marks are drawn live
    // on top of it here, and asking for a copy with them baked in would print
    // every one of them twice.
    () => ProjectService.fetchScorePdfBlob(projectId, [], stamp),
    [projectId, stamp],
  );

  return (
    <ScoreBookModal
      isOpen={isOpen}
      book={book}
      fetchBlob={isAwaitingMap ? null : fetchBlob}
      docKey={`score-book-${projectId}-${stamp}`}
      initialPage={initialPage}
      onPageChange={handlePageChange}
      title={title}
      subtitle={projectTitle}
      fileName={fileName}
      mode={mode}
      delegateLayers={delegateLayers}
      notifyProjectId={canNotifyChoir ? projectId : null}
      pieceSection={pieceSection}
      downloadSection={<ScoreBookDownload projectId={projectId} fileStem={fileStem} />}
      openReady={openReady}
      layerScope={layerScope}
      headSlot={headSlot}
      onClose={onClose}
    />
  );
};
