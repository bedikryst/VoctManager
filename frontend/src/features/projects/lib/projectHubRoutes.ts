/**
 * @file projectHubRoutes.ts
 * @description Every address inside a project's hub, built in one place. The
 * hub has seven sections; Program, Obsada and Próby hold views of their own on
 * a second tab row, nested under the section's path (`program/score`,
 * `cast/divisi`, `rehearsals/pieces`, `rehearsals/attendance`). A link into
 * the hub names the view it opens and never spells the path, so the route tree
 * in `app/App.tsx` and its readers change together. Budżet keeps its own tab
 * row (`BudgetTabs`), but its pages are views here like any other.
 *
 * Each piece of the programme is a page of the project (`piece/<pieceId>`,
 * `projectPiecePath`), standing beside the index the way a section does, so
 * the column stays put while the pages turn. A singer reads the same page at
 * the songbook's address; `usePiecePagePath` picks the reader's.
 *
 * An evening is reached through `rehearsalPagePath`, by every reader and from
 * every surface, so its address changes in one place.
 *
 * The backend writes only the hub's own address (the announcement queue's
 * `?announce=1`, the absence list's `?absences=1`).
 * @module features/projects/lib/projectHubRoutes
 */

import { PROJECTS_PATH } from "./projectListScope";

export type ProjectHubView =
  | "overview"
  | "details"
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
}

/**
 * An evening's page, for every reader. Each reader passes the evening's project,
 * because an evening belongs to its project, so where its page lives is decided
 * here and nowhere else.
 */
export const rehearsalPagePath = ({ rehearsalId, as }: RehearsalPageTarget): string => {
  switch (as) {
    case "manager":
      return `/panel/rehearsals?rehearsal=${rehearsalId}`;
    case "leader":
      return `/panel/schedule/lead/${rehearsalId}`;
    case "singer":
      return `/panel/schedule/rehearsal/${rehearsalId}`;
  }
};

/** The piece whose page a hub address is, or null off the piece pages. */
export const projectPieceOf = (projectId: string, pathname: string): string | null => {
  const [section, pieceId] = pathname.slice(projectHubPath(projectId).length).split("/").slice(1);
  return section === PIECE_SEGMENT && pieceId ? pieceId : null;
};

/**
 * The section a hub address is in (`program` for `…/program/score`), or `""`
 * on the overview. The hub keys its content's entrance by it, so moving
 * between a section's own views does not fade the row that switches them.
 * Every piece page is a section of its own.
 */
export const projectHubSectionOf = (projectId: string, pathname: string): string => {
  const piece = projectPieceOf(projectId, pathname);
  if (piece) return `${PIECE_SEGMENT}/${piece}`;
  const rest = pathname.slice(projectHubPath(projectId).length);
  return rest.split("/")[1] ?? "";
};
