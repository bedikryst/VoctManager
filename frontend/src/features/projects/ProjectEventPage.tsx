/**
 * @file ProjectEventPage.tsx
 * @description Szczegóły → Wydarzenie (`/details`): the event and what the
 * ensemble is told, on the form `ProjectDetailsPage` holds for both views,
 * then the assistant conductor. The appointment stands outside the form: it
 * saves on its own, and a text field inside the form would submit the
 * event's fields on Enter.
 * @module features/projects/ProjectEventPage
 */

import React from "react";
import { useOutletContext } from "react-router-dom";

import type { ProjectDetailsContext } from "./ProjectDetailsPage";
import { EventDetailsForm } from "./editors/tabs/EventDetailsForm";
import { AssistantConductorSection } from "./editors/tabs/components/AssistantConductorSection";

export default function ProjectEventPage(): React.JSX.Element {
  const { project, detailsForm } = useOutletContext<ProjectDetailsContext>();

  return (
    <div className="flex flex-col gap-12">
      <EventDetailsForm form={detailsForm} isNew={false} />
      <AssistantConductorSection projectId={String(project.id)} />
    </div>
  );
}
