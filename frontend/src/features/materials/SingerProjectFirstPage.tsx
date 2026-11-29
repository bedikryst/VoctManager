/**
 * @file SingerProjectFirstPage.tsx
 * @description A singer's first page of a project, on the desk the plan of
 * their next rehearsal of it (`SingerNextRehearsal`), beside the index the
 * layout holds. A project that has closed has taken its music with it, so its
 * first page sends the reader to the songbook; its piece pages still say why
 * the music is gone. Default export for the lazy route.
 * @module features/materials/SingerProjectFirstPage
 */

import React from "react";
import { Navigate, useParams } from "react-router-dom";

import { useSingerProject } from "./hooks/useSingerProject";
import { MATERIALS_PATH } from "./lib/materialsViews";
import { SingerNextRehearsal } from "./components/SingerNextRehearsal";

export default function SingerProjectFirstPage(): React.JSX.Element {
  const { projectId = "" } = useParams<{ projectId: string }>();
  const { entry } = useSingerProject(projectId);

  if (entry && entry.project.status !== "ACTIVE") {
    return <Navigate to={MATERIALS_PATH} replace />;
  }

  return <SingerNextRehearsal projectId={projectId} />;
}
