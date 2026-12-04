/**
 * @file BudgetFigures.tsx
 * @description Budżet's face, standing once between its views and the page:
 * the plan beside what its lines carry (`.ai/04` § Inside the sheet, "Budżet
 * with the plan beside the actual"), and one sentence under them. The sentence
 * says how far the actual is from the plan, how many lines are past the
 * overrun their sources tolerate (in ink: that is work), and what is spent
 * outside the plan. Without a plan there is nothing to set the cost beside, so
 * the cost stands alone and the sentence says why. Every figure is the
 * server's; the page sums nothing.
 * @module features/finance/budget/BudgetFigures
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { MetricBlock } from "@/shared/ui/composites/MetricBlock";
import { Text } from "@/shared/ui/primitives/typography";
import { formatAmount, isNegativeAmount, isPositiveAmount } from "../lib/money";
import type { ProjectBudgetDTO } from "../types/finance.dto";

interface BudgetFiguresProps {
  readonly budget: ProjectBudgetDTO;
}

export function BudgetFigures({ budget }: BudgetFiguresProps): React.JSX.Element {
  const { t } = useTranslation();
  const currency = t("common.currency", "PLN");
  const { summary, lines } = budget;

  if (summary.planned === null) {
    return (
      <div className="flex flex-col gap-2">
        <MetricBlock
          label={t("finance.figures.cost", "Koszty")}
          value={formatAmount(summary.committed) ?? "0"}
          unit={currency}
        />
        <Text as="p" size="sm" color="graphite">
          {t("finance.figures.no_plan", "Projekt nie ma jeszcze kosztorysu.")}
        </Text>
      </div>
    );
  }

  const clauses: React.ReactNode[] = [];
  const variance = summary.variance;
  if (isPositiveAmount(summary.actual_total) && variance !== null) {
    if (isPositiveAmount(variance)) {
      clauses.push(
        t("finance.figures.over_plan", "{{amount}} {{currency}} ponad plan", {
          amount: formatAmount(variance),
          currency,
        }),
      );
    } else if (isNegativeAmount(variance)) {
      clauses.push(
        t("finance.figures.under_plan", "{{amount}} {{currency}} poniżej planu", {
          amount: formatAmount(variance.slice(1)),
          currency,
        }),
      );
    } else {
      clauses.push(t("finance.figures.on_plan", "zgodnie z planem"));
    }
  }
  const overTolerance = lines.filter((line) => line.over_tolerance).length;
  if (overTolerance > 0) {
    clauses.push(
      <span className="font-medium text-ethereal-ink">
        {t("finance.figures.over_tolerance", {
          count: overTolerance,
          defaultValue: "{{count}} pozycji ponad tolerancję źródeł",
        })}
      </span>,
    );
  }
  if (isPositiveAmount(summary.unplanned)) {
    clauses.push(
      t("finance.figures.outside_plan", "poza kosztorysem {{amount}} {{currency}}", {
        amount: formatAmount(summary.unplanned),
        currency,
      }),
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-x-16 gap-y-4">
        <MetricBlock
          reference
          label={t("finance.figures.plan", "Plan")}
          value={formatAmount(summary.planned) ?? "0"}
          unit={currency}
        />
        <MetricBlock
          label={t("finance.figures.actual", "Wykonanie")}
          value={formatAmount(summary.actual_total) ?? "0"}
          unit={currency}
        />
      </div>
      {clauses.length > 0 && (
        <Text as="p" size="sm" color="graphite" className="first-letter:uppercase">
          {clauses.map((clause, index) => (
            <React.Fragment key={index}>
              {index > 0 && ", "}
              {clause}
            </React.Fragment>
          ))}
          .
        </Text>
      )}
    </div>
  );
}
