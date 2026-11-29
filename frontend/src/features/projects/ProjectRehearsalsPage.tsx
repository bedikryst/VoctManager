/**
 * @file ProjectRehearsalsPage.tsx
 * @description Route wrapper for the rehearsal scheduling work area: Próby's
 * Oś (`rehearsals`) and Utwory (`rehearsals/pieces`), one `RehearsalsTab`
 * told by its route which view to show.
 * @module features/projects/ProjectRehearsalsPage
 */

import React from "react";
import { useOutletContext } from "react-router-dom";

import type { ProjectHubContext } from "./ProjectHubLayout";
import { RehearsalsTab, type RehearsalsView } from "./editors/tabs/RehearsalsTab";

interface ProjectRehearsalsPageProps {
  readonly view: RehearsalsView;
}

export default function ProjectRehearsalsPage({
  view,
}: ProjectRehearsalsPageProps): React.JSX.Element {
  const { project } = useOutletContext<ProjectHubContext>();
  return <RehearsalsTab projectId={project.id} view={view} />;
}
