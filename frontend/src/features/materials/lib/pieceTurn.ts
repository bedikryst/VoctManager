/**
 * @file pieceTurn.ts
 * @description Where a piece page turns to: the pieces before and after it in
 * the order they will be sung, and the project's first page past either end,
 * so the programme reads as a closed book that opens on its first page again.
 * Numbered as the index numbers them: the encores carry a word, and the
 * count of the pieces sung before them goes on past them.
 * @module features/materials/lib/pieceTurn
 */

import type { MaterialsProgramItem } from "../types/materials.dto";

export interface PieceTurnTarget {
  readonly to: string;
  readonly title: string;
  /** "4", or the encore's word; null for the project's first page. */
  readonly number: string | null;
  /** What the turn opens: a numbered piece, an encore, or the project's first page. */
  readonly kind: "piece" | "encore" | "first-page";
}

export interface PieceTurn {
  readonly title: string;
  /** This piece's number, or null for an encore. */
  readonly number: number | null;
  /** The numbered pieces in the programme. */
  readonly total: number;
  readonly previous: PieceTurnTarget;
  readonly next: PieceTurnTarget;
}

interface PieceTurnInput {
  readonly programme: readonly MaterialsProgramItem[];
  readonly pieceId: string;
  /** The project's first page and its title. */
  readonly firstPage: { readonly to: string; readonly title: string };
  readonly pathOf: (pieceId: string) => string;
  /** "bis", in the reader's language. */
  readonly encoreWord: string;
}

export const pieceTurnOf = ({
  programme,
  pieceId,
  firstPage,
  pathOf,
  encoreWord,
}: PieceTurnInput): PieceTurn | null => {
  let sung = 0;
  const pages = [...programme]
    .sort((a, b) => a.order - b.order)
    .map((item) => {
      if (!item.is_encore) sung += 1;
      return { item, number: item.is_encore ? null : sung };
    });
  const at = pages.findIndex(({ item }) => item.piece.id === pieceId);
  if (at < 0) return null;

  const home: PieceTurnTarget = { to: firstPage.to, title: firstPage.title, number: null, kind: "first-page" };
  const targetAt = (index: number): PieceTurnTarget => {
    const page = pages[index];
    if (!page) return home;
    return {
      to: pathOf(page.item.piece.id),
      title: page.item.piece.title,
      number: page.number === null ? encoreWord : String(page.number),
      kind: page.number === null ? "encore" : "piece",
    };
  };

  return {
    title: pages[at]?.item.piece.title ?? "",
    number: pages[at]?.number ?? null,
    total: sung,
    previous: targetAt(at - 1),
    next: targetAt(at + 1),
  };
};
