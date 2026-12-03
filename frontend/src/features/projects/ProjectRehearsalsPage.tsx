/**
 * @file ProjectRehearsalsPage.tsx
 * @description Próby's two views that read the plans: Terminy (`rehearsals`),
 * the evenings on their way to the concert (`RehearsalAxis`), and Utwory
 * (`rehearsals/pieces`), the pieces across the evenings (`ProjectPlanGrid`).
 * Each evening's own page edits it. The section's act, `Nowa próba`, stands
 * in the head on every view.
 * @module features/projects/ProjectRehearsalsPage
 */

import React, { useMemo } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";

import { ProjectPlanGrid } from "@/features/rehearsals/components/plan/ProjectPlanGrid";

import type { ProjectHubContext } from "./ProjectHubLayout";
import { useProjectRehearsals } from "./api/project.queries";
import { NewRehearsalAction } from "./components/NewRehearsalAction";
import { RehearsalAxis } from "./components/RehearsalAxis";
import { rehearsalPagePath } from "./lib/projectHubRoutes";

export type RehearsalsView = "timeline" | "pieces";

interface ProjectRehearsalsPageProps {
  readonly view: RehearsalsView;
}

const PiecesView = ({ projectId }: { readonly projectId: string }): React.JSX.Element => {
  const navigate = useNavigate();
  const { data: rehearsals } = useProjectRehearsals(projectId);
  const evenings = useMemo(
    () =>
      rehearsals
        .filter((rehearsal) => String(rehearsal.project) === projectId)
        .sort((left, right) => left.date_time.localeCompare(right.date_time)),
    [rehearsals, projectId],
  );
  return (
    <ProjectPlanGrid
      projectId={projectId}
      rehearsals={evenings}
      onOpenPlan={(rehearsal) => navigate(rehearsalPagePath({ projectId, rehearsalId: rehearsal.id, as: "manager" }))}
    />
  );
};

export default function ProjectRehearsalsPage({ view }: ProjectRehearsalsPageProps): React.JSX.Element {
  const { project } = useOutletContext<ProjectHubContext>();
  return (
    <>
      <NewRehearsalAction project={project} />
      {view === "timeline" ? <RehearsalAxis project={project} /> : <PiecesView projectId={String(project.id)} />}
    </>
  );
}
