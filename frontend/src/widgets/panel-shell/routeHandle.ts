/**
 * @file routeHandle.ts
 * @description What a panel route can ask of the dashboard shell through its
 * data-router `handle`. Read by `DashboardLayout` from the matched routes, so a
 * route states its needs where it is declared and the shell has no list of
 * paths to keep in step.
 * @module widgets/panel-shell/routeHandle
 */

import type { UIMatch } from "react-router-dom";

/**
 * Every route stands on the desk the shell paints (`score-desk`, on the body).
 *
 * `page`: the default. The route's title and sheet sit inside the shell's page
 * padding and width cap.
 *
 * `bleed`: the route is a work surface that composes the desk itself, edge to
 * edge. The shell drops the page padding and the width cap, and the route owns
 * its whole geometry: the clearance for the rail on the left and for the nav
 * dock below. The rail, a pinned notes rail and the shell's floating column
 * still sit over it.
 */
export type PanelLayout = "page" | "bleed";

export interface PanelRouteHandle {
  readonly panelLayout?: Exclude<PanelLayout, "page">;
}

export const BLEED_ROUTE_HANDLE: PanelRouteHandle = { panelLayout: "bleed" };

const isPanelRouteHandle = (handle: unknown): handle is PanelRouteHandle =>
  typeof handle === "object" && handle !== null && "panelLayout" in handle;

/** The layout the deepest matched route asks for. */
export const panelLayoutOf = (matches: readonly UIMatch[]): PanelLayout => {
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const { handle } = matches[index];
    if (isPanelRouteHandle(handle) && handle.panelLayout) return handle.panelLayout;
  }
  return "page";
};
