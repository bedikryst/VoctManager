/**
 * @file ProjectScorePage.tsx
 * @description Program → Książka nutowa, the single home of `project.score_pdf`:
 * the assembled book or one uploaded by hand, its copies and its contents
 * (`ScoreBookView`).
 * @module features/projects/ProjectScorePage
 */

import React from "react";
import { useOutletContext } from "react-router-dom";

import type { ProjectHubContext } from "./ProjectHubLayout";
import { ScoreBookView } from "./components/ScoreBookView";
import { isClosedProjectStatus } from "./constants/projectDomain";

export default function ProjectScorePage(): React.JSX.Element {
  const { project } = useOutletContext<ProjectHubContext>();
  return (
    <ScoreBookView
      projectId={String(project.id)}
      projectTitle={project.title}
      canNotifyChoir={!isClosedProjectStatus(project.status)}
    />
  );
}
