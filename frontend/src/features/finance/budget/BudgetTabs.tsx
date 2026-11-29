/**
 * @file BudgetTabs.tsx
 * @description The routed sub-navigation of the project's Budżet tab, on the
 * shared `RouteTabs` row: Przegląd, Kosztorys, Honoraria, Wydatki,
 * Finansowanie.
 * @module features/finance/budget/BudgetTabs
 */

import React from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { projectHubPath } from "@/features/projects/lib/projectHubRoutes";
import { RouteTabs, type RouteTabItem } from "@/shared/ui/composites/RouteTabs";

interface BudgetTabsProps {
  readonly projectId: string;
}

export const BudgetTabs = ({ projectId }: BudgetTabsProps): React.JSX.Element => {
  const { t } = useTranslation();
  const location = useLocation();
  const financeReturn = (location.state as { financeReturn?: unknown } | null)?.financeReturn;
  const returnTo =
    typeof financeReturn === "string" && financeReturn.startsWith("/panel/finance")
      ? financeReturn
      : "/panel/finance/projects";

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
    {
      to: returnTo,
      label:
        typeof financeReturn === "string" && financeReturn.startsWith("/panel/finance")
          ? t("finance.workspace.return_to_finance", "Finanse")
          : t("finance.workspace.finance_foundation", "Finanse fundacji"),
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
