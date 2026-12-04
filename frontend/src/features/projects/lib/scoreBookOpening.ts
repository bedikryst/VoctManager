/**
 * @file scoreBookOpening.ts
 * @description What a project's score stand reads from the book's map: whether
 * the book is one the app built (a map with pages, so the stand reads it with
 * the pencil in it), whether the stand holds a programme item, and on which
 * book page a place on the stand (a piece, a page inside it) opens.
 * @module features/projects/lib/scoreBookOpening
 */
import type { ScoreBookMap } from "../api/project.service";

/** The book was built by the app and carries its map; a hand-uploaded one does not. */
export const isMappedBook = (map: ScoreBookMap): boolean => map.available && map.pages.length > 0;

/** The book page a bound programme item opens on, or null when the book holds none of it. */
export const boundItemPage = (map: ScoreBookMap, order: number): number | null => {
  const item = map.items.find((entry) => entry.order === order);
  return isMappedBook(map) && item && map.pages.some((page) => page.page >= item.first_page && page.page <= item.last_page)
    ? item.first_page
    : null;
};

/**
 * Whether the project's stand shows this item: the built book shows what it
 * binds, and without one the stand walks the editions, so it shows them all.
 */
export const standHoldsItem = (map: ScoreBookMap, order: number): boolean =>
  !isMappedBook(map) || boundItemPage(map, order) !== null;

/**
 * The book page for a place on the stand: the page inside the piece counted
 * from its first, held inside the piece's span.
 */
export const bookPageOfPlace = (
  item: { readonly first_page: number; readonly last_page: number },
  page: number,
): number => Math.min(item.last_page, Math.max(item.first_page, item.first_page + page - 1));
