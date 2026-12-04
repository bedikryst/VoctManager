/**
 * @file projectHubRoutes.ts
 * @description Every address inside a project's hub, built in one place. The
 * hub has seven sections; Program, Obsada, Próby and Szczegóły hold views of
 * their own on a second tab row, nested under the section's path
 * (`program/score`, `cast/divisi`, `rehearsals/pieces`,
 * `rehearsals/attendance`, `details/plan`). A link into
 * the hub names the view it opens and never spells the path, so the route tree
 * in `app/App.tsx` and its readers change together. Budżet keeps its own tab
 * row (`BudgetTabs`), but its pages are views here like any other.
 *
 * Each piece of the programme is a page of the project (`piece/<pieceId>`,
 * `projectPiecePath`), standing beside the index the way a section does, so
 * the column stays put while the pages turn. A singer reads the same page at
 * the songbook's address; `usePiecePagePath` picks the reader's.
 *
 * An evening is a page of its project too (`rehearsals/<rehearsalId>`, the
 * index's stroke at Próby), reached through `rehearsalPagePath` by every
 * reader and from every surface: a manager reads it in the hub, a leader and a
 * singer at the songbook's address, since the hub is a manager's.
 * `notifications/message_content.py` (`_evening_url`) writes the same two
 * addresses for the push and the e-mail; change both.
 *
 * The concert day is read the same way (`dayPagePath`): a manager edits it as
 * Szczegóły's `Plan dnia`, everyone else reads it at the songbook's address.
 * So is the score stand (`projectScorePath`, `nuty`), which lies over the
 * project's first page.
 *
 * The backend also writes the hub's own address (the announcement queue's
 * `?announce=1`, the absence list's `?absences=1`).
 * @module features/projects/lib/projectHubRoutes
 */

import {
  materialsDayPath,
  materialsRehearsalPath,
  materialsStandPath,
  STAND_PAGE_PARAM,
  STAND_PIECE_PARAM,
  STAND_SEGMENT,
} from "@/features/materials/lib/materialsViews";
import { PROJECTS_PATH } from "./projectListScope";

export type ProjectHubView =
  | "overview"
  | "details"
  | "day-plan"
  | "program"
  | "score"
  | "cast"
  | "divisi"
  | "rehearsals"
  | "rehearsal-pieces"
  | "attendance"
  | "crew"
  | "budget"
  | "budget-plan"
  | "budget-people"
  | "budget-costs"
  | "budget-funding";

const VIEW_PATH: Readonly<Record<ProjectHubView, string>> = {
  overview: "",
  details: "details",
  "day-plan": "details/plan",
  program: "program",
  score: "program/score",
  cast: "cast",
  divisi: "cast/divisi",
  rehearsals: "rehearsals",
  "rehearsal-pieces": "rehearsals/pieces",
  attendance: "rehearsals/attendance",
  crew: "crew",
  budget: "budget",
  "budget-plan": "budget/plan",
  "budget-people": "budget/people",
  "budget-costs": "budget/costs",
  "budget-funding": "budget/funding",
};

/** The hub's sections that hold views of their own, each view in order. */
export const PROJECT_HUB_SECTION_VIEWS = {
  program: ["program", "score"],
  cast: ["cast", "divisi"],
  rehearsals: ["rehearsals", "rehearsal-pieces", "attendance"],
  details: ["details", "day-plan"],
} as const satisfies Readonly<Record<string, readonly ProjectHubView[]>>;

export type ProjectHubSectionWithViews = keyof typeof PROJECT_HUB_SECTION_VIEWS;

export const projectHubPath = (
  projectId: string | number,
  view: ProjectHubView = "overview",
): string => {
  const base = `${PROJECTS_PATH}/${projectId}`;
  const path = VIEW_PATH[view];
  return path ? `${base}/${path}` : base;
};

/** Divisi's query naming the piece it opens on. */
export const DIVISI_PIECE_PARAM = "utwor";

/** Divisi, open at one piece of the programme. */
export const projectDivisiPath = (projectId: string | number, pieceId: string | number): string =>
  `${projectHubPath(projectId, "divisi")}?${DIVISI_PIECE_PARAM}=${encodeURIComponent(String(pieceId))}`;

const PIECE_SEGMENT = "piece";

/** A piece's page inside the project. */
export const projectPiecePath = (projectId: string | number, pieceId: string | number): string =>
  `${projectHubPath(projectId)}/${PIECE_SEGMENT}/${pieceId}`;

/**
 * Who opens an evening, which decides the face of its page: a manager plans it
 * and takes the roll, a leader holds a delegate's grant, a singer reads it.
 */
export type RehearsalReader = "manager" | "leader" | "singer";

interface RehearsalPageTarget {
  readonly projectId: string | number;
  readonly rehearsalId: string | number;
  readonly as: RehearsalReader;
  /** `roll` opens the page on its Obecność view, for whoever runs the evening. */
  readonly view?: "roll";
}

/** The evening page's query for its Obecność view. */
export const EVENING_VIEW_PARAM = "widok";
export const EVENING_ROLL_VIEW = "obecnosc";

const REHEARSALS_SEGMENT = "rehearsals";

/**
 * An evening's page, for every reader. A leader and a singer share the
 * songbook's address, and the page tells them apart by the schedule's
 * `i_lead`; the reader is still named here, so a caller says whose page it
 * opens.
 */
export const rehearsalPagePath = ({ projectId, rehearsalId, as, view }: RehearsalPageTarget): string => {
  const path =
    as === "manager"
      ? `${projectHubPath(projectId)}/${REHEARSALS_SEGMENT}/${rehearsalId}`
      : materialsRehearsalPath(projectId, rehearsalId);
  return view === "roll" ? `${path}?${EVENING_VIEW_PARAM}=${EVENING_ROLL_VIEW}` : path;
};

/**
 * Where on the project's score stand to open: a piece, and the page counted
 * inside that piece (1 is its first page). Neither: the stand fills them from
 * where the reader last stopped on this device.
 */
export interface ScoreStandTarget {
  readonly projectId: string | number;
  readonly as: "manager" | "singer";
  readonly pieceId?: string | null;
  readonly page?: number | null;
}

/**
 * The project's score stand (`nuty`), for every reader and from every surface:
 * a manager's lies over the hub, everyone else's over the songbook's project.
 * It is a route, so back closes it and a reload reopens it where it was.
 */
export const projectScorePath = ({ projectId, as, pieceId, page }: ScoreStandTarget): string => {
  const base = as === "manager" ? `${projectHubPath(projectId)}/${STAND_SEGMENT}` : materialsStandPath(projectId);
  const query = new URLSearchParams();
  if (pieceId) {
    query.set(STAND_PIECE_PARAM, String(pieceId));
    if (page && page > 1) query.set(STAND_PAGE_PARAM, String(page));
  }
  const search = query.toString();
  return search ? `${base}?${search}` : base;
};

/** The concert day's page for a reader: the plan a manager edits, or the page a singer reads (DP13). */
export const dayPagePath = ({ projectId, as }: { readonly projectId: string | number; readonly as: "manager" | "singer" }): string =>
  as === "manager" ? projectHubPath(projectId, "day-plan") : materialsDayPath(projectId);

/** The piece whose page a hub address is, or null off the piece pages. */
export const projectPieceOf = (projectId: string, pathname: string): string | null => {
  const [section, pieceId] = pathname.slice(projectHubPath(projectId).length).split("/").slice(1);
  return section === PIECE_SEGMENT && pieceId ? pieceId : null;
};

/** Próby's own views, which share its path and are not evenings. */
const REHEARSAL_VIEW_SEGMENTS: ReadonlySet<string> = new Set(
  PROJECT_HUB_SECTION_VIEWS.rehearsals.map((view) => VIEW_PATH[view].split("/")[1]).filter(Boolean),
);

/** The evening whose page a hub address is, or null off the evenings' pages. */
export const projectRehearsalOf = (projectId: string, pathname: string): string | null => {
  const [section, rehearsalId] = pathname.slice(projectHubPath(projectId).length).split("/").slice(1);
  return section === REHEARSALS_SEGMENT && rehearsalId && !REHEARSAL_VIEW_SEGMENTS.has(rehearsalId)
    ? rehearsalId
    : null;
};

/** Whether a hub address is the project's score stand. */
export const isProjectStandPath = (projectId: string, pathname: string): boolean =>
  pathname === `${projectHubPath(projectId)}/${STAND_SEGMENT}`;

/**
 * The section a hub address is in (`program` for `…/program/score`), or `""`
 * on the overview. The hub keys its content's entrance by it, so moving
 * between a section's own views does not fade the row that switches them.
 * Every piece page and every evening's page is a section of its own. The
 * stand lies over the first page, so it is the first page's section.
 */
export const projectHubSectionOf = (projectId: string, pathname: string): string => {
  const piece = projectPieceOf(projectId, pathname);
  if (piece) return `${PIECE_SEGMENT}/${piece}`;
  const evening = projectRehearsalOf(projectId, pathname);
  if (evening) return `${REHEARSALS_SEGMENT}/${evening}`;
  if (isProjectStandPath(projectId, pathname)) return "";
  const rest = pathname.slice(projectHubPath(projectId).length);
  return rest.split("/")[1] ?? "";
};
