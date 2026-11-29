/**
 * @file usePieceTurn.ts
 * @description Where this piece page turns to, read from the reader's own
 * songbook (`useMaterialsData`), which holds the whole programme for both a
 * singer and a manager. `pathOf` decides whose addresses the turn leads to,
 * and has to be stable (`usePiecePagePath`, or a memoised builder).
 * @module features/materials/hooks/usePieceTurn
 */

import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { useMaterialsData } from "./useMaterialsData";
import { pieceTurnOf, type PieceTurn } from "../lib/pieceTurn";

export const usePieceTurn = (
  projectId: string,
  pieceId: string | null,
  firstPagePath: string,
  pathOf: (pieceId: string) => string,
): PieceTurn | null => {
  const { t } = useTranslation();
  const { filteredGroups } = useMaterialsData();
  const firstPageTitle = t("materials.piece_page.first_page", "Pierwsza strona");
  const encoreWord = t("projects.index.encore", "bis");

  return useMemo(() => {
    const group = filteredGroups.find((candidate) => candidate.project.id === projectId);
    if (!group || !pieceId) return null;
    return pieceTurnOf({
      programme: group.program,
      pieceId,
      firstPage: { to: firstPagePath, title: firstPageTitle },
      pathOf,
      encoreWord,
    });
  }, [filteredGroups, projectId, pieceId, firstPagePath, firstPageTitle, pathOf, encoreWord]);
};
