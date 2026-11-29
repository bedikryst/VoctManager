/**
 * @file materialsViews.ts
 * @description The songbook's two views in its address: the music in
 * preparation at the bare path, the finished projects at `?widok=archiwum`,
 * the same word the project list uses. The cover's `Archiwum` opens a singer's
 * archive by this address.
 * @module features/materials/lib/materialsViews
 */

export type MaterialsView = "upcoming" | "archive";

export const MATERIALS_PATH = "/panel/materials";

const VIEW_PARAM = "widok";
const ARCHIVE_SLUG = "archiwum";

export const MATERIALS_ARCHIVE_PATH = `${MATERIALS_PATH}?${VIEW_PARAM}=${ARCHIVE_SLUG}`;

export const materialsViewFromParams = (params: URLSearchParams): MaterialsView =>
  params.get(VIEW_PARAM) === ARCHIVE_SLUG ? "archive" : "upcoming";

/** The address's parameters with `view` written in; the bare path for the music in preparation. */
export const withMaterialsView = (params: URLSearchParams, view: MaterialsView): URLSearchParams => {
  const next = new URLSearchParams(params);
  if (view === "archive") next.set(VIEW_PARAM, ARCHIVE_SLUG);
  else next.delete(VIEW_PARAM);
  return next;
};
