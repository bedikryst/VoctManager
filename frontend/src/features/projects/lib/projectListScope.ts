/**
 * @file projectListScope.ts
 * @description The project list's state as a query string, the predicates
 * that build its rows, and the way back to it from a project.
 *
 * The list stands on two shelves that partition every project: in preparation
 * (drafts and published projects) and the archive (finished and cancelled).
 * The shelf is a tab, so it is read from the address whenever it changes
 * (`?widok=archiwum`). The search and the quick filter are typed and picked
 * on the page, which reads them once on arrival and mirrors them back
 * (`useProjectDashboard`), the way the library and the roster do.
 *
 * The quick filters (`only`) are the exceptions a manager hunts for on the
 * shelf in preparation, one at a time: the drafts, and the published projects
 * whose day has passed without anyone closing them. The tabs and the chips
 * count through the same predicates as the rows, so a figure never disagrees
 * with the list it names.
 *
 * A project's hub has a route per tab, so the list's address cannot ride
 * along in its URL the way the library's filters ride on a piece card's. The
 * list remembers its last address for the browser tab instead
 * (`sessionStorage`), and the hub's way back returns there: the shelf, the
 * search and the chip the manager left.
 * @module features/projects/lib/projectListScope
 */

import { foldDiacritics } from "@/shared/lib/text";
import type { Project } from "@/shared/types";

import { PROJECT_STATUS, isClosedProjectStatus } from "../constants/projectDomain";
import { getArtistDisplayName, getLocationLabel, isPastProjectDate } from "./projectPresentation";

export const PROJECTS_PATH = "/panel/projects";

/** The form for a new project: a route beside the hubs, matched before `projects/:id`. */
export const NEW_PROJECT_PATH = `${PROJECTS_PATH}/new`;

/** The two partitions of every project, one tab each. */
export type ProjectShelf = "open" | "archive";

export type ProjectQuickFilter = "draft" | "overdue";

/** The chips' order on the census line. */
export const PROJECT_QUICK_FILTERS: readonly ProjectQuickFilter[] = ["draft", "overdue"];

/** The filters picked on the page, everything but the shelf. */
export interface ProjectListFilters {
  readonly search: string;
  readonly only: ProjectQuickFilter | "";
}

const SHELF_PARAM = "widok";
/** The archive's word in the address, Polish like the tab it names. */
const ARCHIVE_SLUG = "archiwum";

const PARAM: Readonly<Record<keyof ProjectListFilters, string>> = {
  search: "q",
  only: "only",
};

const isQuickFilter = (value: string | null): value is ProjectQuickFilter =>
  (PROJECT_QUICK_FILTERS as readonly (string | null)[]).includes(value);

export const shelfFromParams = (params: URLSearchParams): ProjectShelf =>
  params.get(SHELF_PARAM) === ARCHIVE_SLUG ? "archive" : "open";

export const projectListFiltersFromParams = (params: URLSearchParams): ProjectListFilters => {
  const only = params.get(PARAM.only);
  return {
    search: params.get(PARAM.search) ?? "",
    only: isQuickFilter(only) ? only : "",
  };
};

/**
 * The list's query string, without its "?": the shelf first, then only the
 * filters in use, so the shelf in preparation with nothing narrowed keeps a
 * bare address. The tabs and the mirror build it the same way.
 */
export const projectListQuery = (shelf: ProjectShelf, filters: ProjectListFilters): string => {
  const params = new URLSearchParams();
  if (shelf === "archive") params.set(SHELF_PARAM, ARCHIVE_SLUG);
  const search = filters.search.trim();
  if (search) params.set(PARAM.search, search);
  if (filters.only) params.set(PARAM.only, filters.only);
  return params.toString();
};

export const projectListHref = (query: string): string =>
  query ? `${PROJECTS_PATH}?${query}` : PROJECTS_PATH;

const LIST_MEMORY_KEY = "voct.projects.list";

/** Called by the list as it mirrors its address. */
export const rememberProjectList = (query: string): void => {
  try {
    window.sessionStorage.setItem(LIST_MEMORY_KEY, query);
  } catch {
    // Storage refused (a private window's quota): the way back lands on the bare list.
  }
};

/** The list as the manager last left it in this browser tab, or the bare list. */
export const projectListPath = (): string => {
  try {
    return projectListHref(window.sessionStorage.getItem(LIST_MEMORY_KEY) ?? "");
  } catch {
    return PROJECTS_PATH;
  }
};

const statusOf = (project: Pick<Project, "status">): Project["status"] =>
  project.status || PROJECT_STATUS.DRAFT;

export const projectShelf = (project: Pick<Project, "status">): ProjectShelf =>
  isClosedProjectStatus(project.status) ? "archive" : "open";

/**
 * A published project whose day ended before today and that nobody has
 * closed. A draft whose date passed is still a draft: it never reached the
 * cast, so there is nothing to close.
 */
export const isProjectOverdue = (
  project: Pick<Project, "status" | "date_time">,
  todayStart: Date,
): boolean =>
  statusOf(project) === PROJECT_STATUS.ACTIVE && isPastProjectDate(project.date_time, todayStart);

export const matchesQuickFilter = (
  project: Pick<Project, "status" | "date_time">,
  filter: ProjectQuickFilter,
  todayStart: Date,
): boolean =>
  filter === "draft"
    ? statusOf(project) === PROJECT_STATUS.DRAFT
    : isProjectOverdue(project, todayStart);

/**
 * The search finds a project by its title, its venue or its conductor, folded
 * so "filharmonia" finds "Filharmonia" and "lodz" finds "Łódź".
 */
export const matchesProjectSearch = (
  project: Pick<Project, "title" | "location" | "conductor" | "conductor_name">,
  search: string,
): boolean => {
  const term = foldDiacritics(search.trim());
  if (!term) return true;
  const haystack = [
    project.title,
    getLocationLabel(project.location),
    getArtistDisplayName(project.conductor, project.conductor_name),
  ]
    .filter((value): value is string => Boolean(value))
    .map(foldDiacritics);
  return haystack.some((value) => value.includes(term));
};
