/**
 * @file ProjectDayPlanPage.tsx
 * @description Szczegóły → Plan dnia (`/details/plan`): the call time, the
 * run sheet and `Na miejscu`, on the form `ProjectDetailsPage` holds for both
 * of the section's views.
 * @module features/projects/ProjectDayPlanPage
 */

import React from "react";
import { useOutletContext } from "react-router-dom";

import type { ProjectDetailsContext } from "./ProjectDetailsPage";
import { DayPlanForm } from "./editors/tabs/DayPlanForm";

export default function ProjectDayPlanPage(): React.JSX.Element {
  const { detailsForm } = useOutletContext<ProjectDetailsContext>();
  return <DayPlanForm form={detailsForm} />;
}
