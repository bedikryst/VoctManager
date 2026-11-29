/**
 * @file ProjectHubSection.tsx
 * @description The route layout of a hub section that holds views of its own
 * (Program, Obsada, Próby): its second tab row (`ProjectSectionViews`) over
 * whichever view is open. The hub's context is handed through unchanged. A
 * view loads inside the section, so the row stays put while it does, and a
 * move between views fades the view alone.
 * @module features/projects/ProjectHubSection
 */

import React, { Suspense } from "react";
import { Outlet, useLocation, useOutletContext } from "react-router-dom";
import { motion } from "framer-motion";

import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";

import type { ProjectHubContext } from "./ProjectHubLayout";
import { ProjectSectionViews } from "./components/ProjectSectionViews";
import type { ProjectHubSectionWithViews } from "./lib/projectHubRoutes";

interface ProjectHubSectionProps {
  readonly section: ProjectHubSectionWithViews;
}

export default function ProjectHubSection({
  section,
}: ProjectHubSectionProps): React.JSX.Element {
  const context = useOutletContext<ProjectHubContext>();
  const { pathname } = useLocation();

  return (
    <div className="flex w-full flex-col gap-5">
      <ProjectSectionViews projectId={String(context.project.id)} section={section} />
      <Suspense
        fallback={
          <div className="flex min-h-105 items-center justify-center">
            <EtherealLoader fullHeight={false} />
          </div>
        }
      >
        <motion.div
          key={pathname}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="min-w-0"
        >
          <Outlet context={context} />
        </motion.div>
      </Suspense>
    </div>
  );
}
