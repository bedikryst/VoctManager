/**
 * @file projectHubRoutes.ts
 * @description Every address inside a project's hub, built in one place. The
 * hub has seven sections; Program, Obsada and Próby hold views of their own on
 * a second tab row, nested under the section's path (`program/score`,
 * `cast/divisi`, `rehearsals/pieces`, `rehearsals/attendance`). A link into
 * the hub names the view it opens and never spells the path, so the route tree
 * in `app/App.tsx` and its readers change together.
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
  | "budget";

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

/**
 * The section a hub address is in (`program` for `…/program/score`), or `""`
 * on the overview. The hub keys its content's entrance by it, so moving
 * between a section's own views does not fade the row that switches them.
 */
export const projectHubSectionOf = (projectId: string, pathname: string): string => {
  const rest = pathname.slice(projectHubPath(projectId).length);
  return rest.split("/")[1] ?? "";
};
