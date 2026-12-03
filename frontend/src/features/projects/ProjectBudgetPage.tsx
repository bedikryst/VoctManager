/**
 * @file ProjectBudgetPage.tsx
 * @description Route layout for the project's Budżet section: its views
 * (Przegląd, Kosztorys, Honoraria, Wydatki, Finansowanie), then Budżet's face,
 * the plan beside the actual (`BudgetFigures`), once for every view, then the
 * open view. The figures wait for the budget and draw nothing while it loads
 * or fails, since the view under them says both. The hub's own context, the
 * project and the unsaved-changes guard, is handed through unchanged.
 * @module features/projects/ProjectBudgetPage
 */

import React from "react";
import { Outlet, useOutletContext } from "react-router-dom";

import { useProjectBudget } from "@/features/finance/api/finance.queries";
import { BudgetFigures } from "@/features/finance/budget/BudgetFigures";
import { BudgetTabs } from "@/features/finance/budget/BudgetTabs";
import type { ProjectHubContext } from "./ProjectHubLayout";

export default function ProjectBudgetPage(): React.JSX.Element {
  const context = useOutletContext<ProjectHubContext>();
  const projectId = String(context.project.id);
  const budget = useProjectBudget(projectId).data;
  return (
    <div className="flex w-full flex-col gap-8">
      <BudgetTabs projectId={projectId} />
      {budget && <BudgetFigures budget={budget} />}
      <Outlet context={context} />
    </div>
  );
}
