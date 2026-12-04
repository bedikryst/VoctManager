/**
 * @file ProjectRehearsalPage.tsx
 * @description An evening as a page of its project in the hub
 * (`/panel/projects/:id/rehearsals/:rehearsalId`), the manager's: the
 * runner's page (`RunnerEvening`), whose "Próba 1 z 3" the server counts. The
 * plan editor's draft is reported to the hub, which guards every way off the
 * page with its one blocker.
 * @module features/projects/ProjectRehearsalPage
 */

import React from "react";
import { useOutletContext, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { RunnerEvening } from "@/features/rehearsals/components/evening/RunnerEvening";

import type { ProjectHubContext } from "./ProjectHubLayout";
import { projectHubPath } from "./lib/projectHubRoutes";

export default function ProjectRehearsalPage(): React.JSX.Element {
  const { t } = useTranslation();
  const { project, setDirty } = useOutletContext<ProjectHubContext>();
  const { rehearsalId = "" } = useParams<{ rehearsalId: string }>();
  const projectId = String(project.id);

  return (
    <RunnerEvening
      projectId={projectId}
      rehearsalId={rehearsalId}
      onDirtyChange={setDirty}
      backTo={{ to: projectHubPath(projectId, "rehearsals"), label: t("projects.editor.tabs.rehearsals", "Próby") }}
    />
  );
}
