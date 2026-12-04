/**
 * @file BudgetOverviewPage.tsx
 * @description Przegląd: the project's money beyond the plan and the actual
 * that `BudgetFigures` already states above every view. One line of facts
 * with commas (fees and expenses, paid and owed, what sources carry,
 * volunteers' work, people without a rate), each only once it is not the
 * resting case; then the sections, none of them a card (`.ai/04` § Inside
 * the sheet): `Wymaga uwagi`, the server's warnings, each linking to its row,
 * and the history of every act; beside them where the budget stands and the
 * board's acts that move it, the reports for the board and a patron, what a
 * grantor's settlement is written from, and what the office takes away. Every
 * figure is the server's; the page sums nothing.
 * @module features/finance/budget/BudgetOverviewPage
 */

import React from "react";
import { useOutletContext } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Wallet } from "lucide-react";

import { useAuth } from "@/app/providers/AuthProvider";
import type { ProjectHubContext } from "@/features/projects/ProjectHubLayout";
import { projectHubPath } from "@/features/projects/lib/projectHubRoutes";
import { TabLoadingCard } from "@/features/projects/editors/tabs/components/TabLoadingCard";
import { canApproveFinance } from "@/shared/auth/rbac";
import { Text } from "@/shared/ui/primitives/typography";
import { useProjectBudget } from "../api/finance.queries";
import { BudgetLoadError } from "../components/BudgetLoadError";
import { formatAmount, isPositiveAmount } from "../lib/money";
import type { ProjectBudgetDTO } from "../types/finance.dto";
import { BudgetHeadMenu } from "./BudgetHeadMenu";
import { BudgetStandingSection } from "./components/BudgetStandingSection";
import { DocumentsSection } from "./components/DocumentsSection";
import { GrantorSection } from "./components/GrantorSection";
import { HistorySection } from "./components/HistorySection";
import { ReportsSection } from "./components/ReportsSection";
import { WarningsSection } from "./components/WarningsSection";

interface BudgetOverviewProps {
  readonly projectId: string;
}

/** The facts that qualify the cost, each only once it says something. */
const useSummaryFacts = (budget: ProjectBudgetDTO | undefined): string[] => {
  const { t } = useTranslation();
  if (!budget) return [];
  const { summary } = budget;
  const currency = t("common.currency", "PLN");
  // A no-break space: a line never ends between a sum and its currency.
  const amount = (value: string): string => `${formatAmount(value) ?? "0"}\u00a0${currency}`;
  const facts: string[] = [];
  // Fees against expenses is a split, so only once both exist.
  if (isPositiveAmount(summary.expenses.committed) && isPositiveAmount(summary.fees.committed)) {
    facts.push(
      t("finance.overview.fact_fees", "honoraria {{amount}}", { amount: amount(summary.fees.committed) }),
      t("finance.overview.fact_expenses", "wydatki {{amount}}", { amount: amount(summary.expenses.committed) }),
    );
  }
  // Paid and owed wait for money to move: before it, owing everything is the resting case.
  if (isPositiveAmount(summary.paid)) {
    facts.push(
      t("finance.overview.fact_paid", "zapłacono {{amount}}", { amount: amount(summary.paid) }),
      t("finance.overview.fact_outstanding", "do zapłaty {{amount}}", { amount: amount(summary.outstanding) }),
    );
  }
  if (isPositiveAmount(budget.funding.charged)) {
    facts.push(t("finance.overview.fact_funded", "ze źródeł {{amount}}", { amount: amount(budget.funding.charged) }));
  }
  if (isPositiveAmount(summary.in_kind)) {
    facts.push(t("finance.overview.fact_in_kind", "wkład wolontariuszy {{amount}}", { amount: amount(summary.in_kind) }));
  }
  if (summary.unpriced > 0) {
    facts.push(
      t("finance.overview.fact_unpriced", { count: summary.unpriced, defaultValue: "bez stawki: {{count}} os." }),
    );
  }
  return facts;
};

function BudgetOverview({ projectId }: BudgetOverviewProps): React.JSX.Element {
  const { t } = useTranslation();
  const { user } = useAuth();
  const query = useProjectBudget(projectId);
  const budget = query.data;
  const facts = useSummaryFacts(budget);

  if (query.isLoading) {
    return (
      <TabLoadingCard
        icon={<Wallet size={15} aria-hidden="true" />}
        title={t("finance.overview.title", "Budżet")}
      />
    );
  }

  if (!budget) return <BudgetLoadError onRetry={() => void query.refetch()} />;

  const contractCount = budget.ledger.filter((row) => row.contract !== null).length;
  const sentence = facts.join(", ");

  return (
    <>
      <BudgetHeadMenu projectId={projectId} />
      <div className="flex w-full flex-col gap-8 pb-24">
        {sentence && (
          <Text as="p" size="sm" color="graphite" className="max-w-4xl first-letter:uppercase">
            {sentence}.
          </Text>
        )}
        <div className="grid grid-cols-1 gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
          <div className="flex flex-col gap-12">
            <WarningsSection budget={budget} budgetHref={projectHubPath(projectId, "budget")} />
            <HistorySection projectId={projectId} />
          </div>
          <div className="flex flex-col gap-12">
            <BudgetStandingSection
              projectId={projectId}
              budget={budget}
              isBoard={canApproveFinance(user)}
            />
            <ReportsSection projectId={projectId} budget={budget} />
            <GrantorSection projectId={projectId} budget={budget} />
            <DocumentsSection projectId={projectId} contractCount={contractCount} />
          </div>
        </div>
      </div>
    </>
  );
}

export default function BudgetOverviewPage(): React.JSX.Element {
  const { project } = useOutletContext<ProjectHubContext>();
  return <BudgetOverview projectId={String(project.id)} />;
}
