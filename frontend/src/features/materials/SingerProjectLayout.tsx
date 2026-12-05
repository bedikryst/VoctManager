/**
 * @file SingerProjectLayout.tsx
 * @description A project's sheet as a singer reads it, under
 * `/panel/materials/:projectId` (`materialsProjectPath`): the project's index
 * beside the open page, the page being the first page (the plan of their next
 * rehearsal of it) or one of the pieces. The index stands still while the
 * page changes beside it and the stroke travels to its entry; the page turns
 * as the accepted mock turns it (`PAGE_TURN_VARIANTS`), 18 px to the side
 * when it is turned (`[` `]`, the foot's links, the running head) and 6 px up
 * from below when an entry is chosen; once the old page has left, the sheet
 * is back at its top. On a phone the index stands at the head of the first
 * page, a piece page leads back to it, and a swipe turns the piece pages
 * (`PieceSwipe`, through `PieceTurnChrome`).
 *
 * An evening of the project is a page of it too (`rehearsals/<rehearsalId>`),
 * and so is the concert day (`day`, `SingerDayPage`). The score stand (`nuty`,
 * `ProjectScoreStand`) lies over the first page, which stays beneath it.
 *
 * A project the reader is not cast in sends them to the songbook, except on an
 * evening's page: a leader handed only the roll call holds neither a seat nor
 * the music, so the evening stands on its own reads, without the index. A
 * failed read says so and offers to ask again. Default export for the lazy
 * route.
 * @module features/materials/SingerProjectLayout
 */

import React, { useCallback, useRef } from "react";
import { Navigate, useLocation, useOutlet, useParams } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";

import { scrollPageToTop } from "@/shared/lib/dom/pageScroller";
import { pageTurnOf } from "@/shared/lib/navigation/pageTurn";
import { cn } from "@/shared/lib/utils";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { PanelRouteWait } from "@/shared/ui/kinematics/PanelRouteWait";
import { PAGE_TURN_VARIANTS } from "@/shared/ui/kinematics/pageTurnMotion";
import { SheetLoadError } from "@/shared/ui/composites/SheetLoadError";
import { ShellBackLink, ShellSheet } from "@/shared/ui/composites/ShellSheet";

import { useSingerProject } from "./hooks/useSingerProject";
import {
  MATERIALS_PATH,
  materialsPiecePath,
  materialsProjectPageOf,
  materialsProjectPath,
  materialsStandPath,
} from "./lib/materialsViews";
import { SingerProjectIndex } from "./components/SingerProjectIndex";
import { PieceTurnChrome } from "./components/PieceTurnNav";
import { ProjectScoreStand } from "./stand/ProjectScoreStand";

export default function SingerProjectLayout(): React.JSX.Element {
  const { projectId = "" } = useParams<{ projectId: string }>();
  const location = useLocation();
  const { isLoaded, isError, retry, entry } = useSingerProject(projectId);
  const page = materialsProjectPageOf(projectId, location.pathname);
  const pieceId = page.kind === "piece" ? page.pieceId : null;
  // The stand lies over the first page, so the first page stays beneath it.
  const pageKey =
    page.kind === "piece"
      ? page.pieceId
      : page.kind === "rehearsal"
        ? `rehearsals/${page.rehearsalId}`
        : page.kind === "day"
          ? "day"
          : "";
  const isStand = page.kind === "stand";
  const turnMotion = pageTurnOf(location.state);
  const pageRef = useRef<HTMLDivElement>(null);
  const pathOf = useCallback((piece: string) => materialsPiecePath(projectId, piece), [projectId]);
  // Taken here, not as `<Outlet>` inside the page's motion: a page that is
  // leaving keeps the element it was rendered with, so it leaves as itself.
  const outlet = useOutlet();

  if (isError) return <SheetLoadError onRetry={retry} />;

  if (!isLoaded) {
    return (
      <div className="flex min-h-105 items-center justify-center">
        <PanelRouteWait fullHeight={false} />
      </div>
    );
  }

  if (!entry && page.kind !== "rehearsal") {
    return <Navigate to={MATERIALS_PATH} replace />;
  }

  const index = entry ? <SingerProjectIndex entry={entry} /> : null;
  const phoneTop =
    page.kind === "first" || isStand ? (
      <div className="mb-8">{index}</div>
    ) : entry ? (
      <ShellBackLink to={materialsProjectPath(projectId)} label={entry.project.title} />
    ) : null;

  return (
    <PageTransition className="flex min-h-full flex-col">
      <ShellSheet index={index} phoneTop={phoneTop}>
        {/* `mode="wait"`: the page leaves before the next one arrives. */}
        <AnimatePresence mode="wait" initial={false} custom={turnMotion} onExitComplete={scrollPageToTop}>
          <motion.div
            key={pageKey}
            custom={turnMotion}
            variants={PAGE_TURN_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            className="min-w-0"
          >
            <div ref={pageRef} className={cn(pieceId && "max-lg:touch-pan-y max-lg:touch-pinch-zoom")}>
              {outlet}
            </div>
          </motion.div>
        </AnimatePresence>
      </ShellSheet>
      <PieceTurnChrome
        projectId={projectId}
        pieceId={pieceId}
        firstPagePath={materialsProjectPath(projectId)}
        pathOf={pathOf}
        pageRef={pageRef}
        standPath={entry && !isStand ? materialsStandPath(projectId) : null}
      />
      {entry && (
        <ProjectScoreStand projectId={projectId} isOpen={isStand} firstPagePath={materialsProjectPath(projectId)} />
      )}
    </PageTransition>
  );
}
