/**
 * @file materialsViews.ts
 * @description The songbook's addresses. Its two views: the music in
 * preparation at the bare path, the finished projects at `?widok=archiwum`,
 * the same word the project list uses (the cover's `Archiwum` opens a singer's
 * archive by this address). Below it, a project's own page, its score stand
 * (`nuty`), its pieces, its evenings (`rehearsals/<rehearsalId>`) and its
 * concert day (`day`).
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

const REHEARSALS_SEGMENT = "rehearsals";

/**
 * An evening's page inside a project, for a singer and for a leader who is not
 * a manager. Reached through `rehearsalPagePath`, which picks the reader's.
 */
export const materialsRehearsalPath = (projectId: string | number, rehearsalId: string | number): string =>
  `${MATERIALS_PATH}/${projectId}/${REHEARSALS_SEGMENT}/${rehearsalId}`;

/**
 * The concert day's page inside a project, for a singer. Reached through
 * `dayPagePath`, which sends a manager to the hub's `Plan dnia` instead.
 * A piece id is a UUID, so the word never meets one.
 */
export const DAY_SEGMENT = "day";

export const materialsDayPath = (projectId: string | number): string =>
  `${MATERIALS_PATH}/${projectId}/${DAY_SEGMENT}`;

/**
 * The project's score stand (`nuty`), laid over the project's first page, and
 * the query that names where on it the reader stands: the piece, and the page
 * counted inside that piece. A manager's stand has the same segment inside the
 * hub; `projectScorePath` builds both.
 */
export const STAND_SEGMENT = "nuty";
export const STAND_PIECE_PARAM = "utwor";
export const STAND_PAGE_PARAM = "strona";

export const materialsStandPath = (projectId: string | number): string =>
  `${MATERIALS_PATH}/${projectId}/${STAND_SEGMENT}`;

/** What a page under the project is: its first page, the stand, a piece, an evening, or the day. */
export type MaterialsProjectPage =
  | { readonly kind: "first" }
  | { readonly kind: "stand" }
  | { readonly kind: "day" }
  | { readonly kind: "piece"; readonly pieceId: string }
  | { readonly kind: "rehearsal"; readonly rehearsalId: string };

export const materialsProjectPageOf = (projectId: string | number, pathname: string): MaterialsProjectPage => {
  const [first, second] = pathname.slice(materialsProjectPath(projectId).length).split("/").slice(1);
  if (!first) return { kind: "first" };
  if (first === STAND_SEGMENT && !second) return { kind: "stand" };
  if (first === DAY_SEGMENT && !second) return { kind: "day" };
  if (first === REHEARSALS_SEGMENT && second) return { kind: "rehearsal", rehearsalId: second };
  return { kind: "piece", pieceId: first };
};

export const materialsViewFromParams = (params: URLSearchParams): MaterialsView =>
  params.get(VIEW_PARAM) === ARCHIVE_SLUG ? "archive" : "upcoming";

/** The address's parameters with `view` written in; the bare path for the music in preparation. */
export const withMaterialsView = (params: URLSearchParams, view: MaterialsView): URLSearchParams => {
  const next = new URLSearchParams(params);
  if (view === "archive") next.set(VIEW_PARAM, ARCHIVE_SLUG);
  else next.delete(VIEW_PARAM);
  return next;
};
