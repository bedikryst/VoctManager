/**
 * @file financeSections.ts
 * @description Finanse's five sections, in the order Biuro's index lists them,
 * each with the size it states there: the payables open, the funding sources,
 * the projects that carry costs. One list for the index, the phone's row of
 * views and the workspace's page title, so the three never disagree.
 * @module features/finance/workspace/financeSections
 */

import { useTranslation } from "react-i18next";

import { useFinanceOverview } from "../api/finance.queries";
import { hasCosts } from "../lib/portfolio";

export const FINANCE_BASE = "/panel/finance";

export interface FinanceSection {
  readonly to: string;
  readonly label: string;
  /** Current only at this exact address: the overview, whose siblings live under it. */
  readonly end?: boolean;
  readonly count?: number;
}

/** `enabled: false` where the account's Biuro holds no Finanse. */
export const useFinanceSections = (enabled = true): readonly FinanceSection[] => {
  const { t } = useTranslation();
  const { data } = useFinanceOverview({ enabled });
  if (!enabled) return [];
  return [
    { to: FINANCE_BASE, label: t("finance.workspace.nav.overview", "Przegląd"), end: true },
    {
      to: `${FINANCE_BASE}/payables`,
      label: t("finance.workspace.nav.payables", "Do zapłaty"),
      count: data?.payables.count,
    },
    {
      to: `${FINANCE_BASE}/sources`,
      label: t("finance.workspace.nav.sources", "Źródła"),
      count: data?.sources.length,
    },
    {
      to: `${FINANCE_BASE}/projects`,
      label: t("finance.workspace.nav.projects", "Projekty"),
      count: data?.projects.filter(hasCosts).length,
    },
    { to: `${FINANCE_BASE}/exports`, label: t("finance.workspace.nav.exports", "Eksporty") },
  ];
};
