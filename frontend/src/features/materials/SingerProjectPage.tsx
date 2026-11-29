/**
 * @file SingerProjectPage.tsx
 * @description A singer's first page of a project, `/panel/materials/:projectId`
 * (`materialsProjectPath`): the project's index beside the plan of their next
 * rehearsal of it (`ShellSheet`). On a phone the index stands first, so the
 * page reads as the index itself with the plan below it. A project the reader
 * is not cast in, or one that has closed and taken its music with it, sends
 * them to the songbook. Default export for the lazy route.
 * @module features/materials/SingerProjectPage
 */

import React from "react";
import { Navigate, useParams } from "react-router-dom";

import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { ShellSheet } from "@/shared/ui/composites/ShellSheet";

import { useSingerProject } from "./hooks/useSingerProject";
import { MATERIALS_PATH } from "./lib/materialsViews";
import { SingerProjectIndex } from "./components/SingerProjectIndex";
import { SingerNextRehearsal } from "./components/SingerNextRehearsal";

export default function SingerProjectPage(): React.JSX.Element {
  const { projectId = "" } = useParams<{ projectId: string }>();
  const { isLoaded, entry, next } = useSingerProject(projectId);

  if (!isLoaded) {
    return (
      <div className="flex min-h-105 items-center justify-center">
        <EtherealLoader fullHeight={false} />
      </div>
    );
  }

  if (!entry || entry.project.status !== "ACTIVE") {
    return <Navigate to={MATERIALS_PATH} replace />;
  }

  const index = <SingerProjectIndex entry={entry} next={next} />;

  return (
    <PageTransition className="flex min-h-full flex-col">
      <ShellSheet index={index} phoneTop={<div className="mb-8">{index}</div>}>
        <SingerNextRehearsal projectId={projectId} />
      </ShellSheet>
    </PageTransition>
  );
}
