/**
 * @file BudgetTabs.tsx
 * @description The routed views of the project's Budżet section, on the
 * shared `RouteTabs` row: Przegląd, Kosztorys, Honoraria, Wydatki,
 * Finansowanie. The way into Biuro's Finanse is `Projekt w Finansach` in the
 * head's `⋯` (`BudgetHeadMenu`), not a view: it leaves the project.
 * @module features/finance/budget/BudgetTabs
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { projectHubPath } from "@/features/projects/lib/projectHubRoutes";
import { RouteTabs, type RouteTabItem } from "@/shared/ui/composites/RouteTabs";

interface BudgetTabsProps {
  readonly projectId: string;
}

export const BudgetTabs = ({ projectId }: BudgetTabsProps): React.JSX.Element => {
  const { t } = useTranslation();

  const tabs: RouteTabItem[] = [
    {
      to: projectHubPath(projectId, "budget"),
      label: t("finance.nav.overview", "Przegląd"),
      end: true,
    },
    {
      to: projectHubPath(projectId, "budget-plan"),
      label: t("finance.nav.plan", "Kosztorys"),
    },
    {
      to: projectHubPath(projectId, "budget-people"),
      label: t("finance.nav.people", "Honoraria"),
    },
    {
      to: projectHubPath(projectId, "budget-costs"),
      label: t("finance.nav.costs", "Wydatki"),
    },
    {
      to: projectHubPath(projectId, "budget-funding"),
      label: t("finance.nav.funding", "Finansowanie"),
    },
  ];

  return (
    <RouteTabs
      items={tabs}
      ariaLabel={t("finance.nav.aria", "Sekcje budżetu")}
      className="max-w-full"
    />
  );
};
