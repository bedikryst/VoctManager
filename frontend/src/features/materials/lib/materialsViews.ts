/**
 * @file materialsViews.ts
 * @description The songbook's addresses. Its two views: the music in
 * preparation at the bare path, the finished projects at `?widok=archiwum`,
 * the same word the project list uses (the cover's `Archiwum` opens a singer's
 * archive by this address). Below it, a project's own page and its pieces.
 * @module features/materials/lib/materialsViews
 */

export type MaterialsView = "upcoming" | "archive";

export const MATERIALS_PATH = "/panel/materials";

const VIEW_PARAM = "widok";
const ARCHIVE_SLUG = "archiwum";

export const MATERIALS_ARCHIVE_PATH = `${MATERIALS_PATH}?${VIEW_PARAM}=${ARCHIVE_SLUG}`;

/** A singer's first page of a project: its index and the plan of its next rehearsal. */
export const materialsProjectPath = (projectId: string | number): string =>
  `${MATERIALS_PATH}/${projectId}`;

/** A piece's page inside a project. */
export const materialsPiecePath = (projectId: string | number, pieceId: string | number): string =>
  `${MATERIALS_PATH}/${projectId}/${pieceId}`;

export const materialsViewFromParams = (params: URLSearchParams): MaterialsView =>
  params.get(VIEW_PARAM) === ARCHIVE_SLUG ? "archive" : "upcoming";

/** The address's parameters with `view` written in; the bare path for the music in preparation. */
export const withMaterialsView = (params: URLSearchParams, view: MaterialsView): URLSearchParams => {
  const next = new URLSearchParams(params);
  if (view === "archive") next.set(VIEW_PARAM, ARCHIVE_SLUG);
  else next.delete(VIEW_PARAM);
  return next;
};
