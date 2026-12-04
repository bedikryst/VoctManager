/**
 * @file WarningsSection.tsx
 * @description `Wymaga uwagi`, the budget's work list: every warning the server
 * raised, in its order (problems first), each with the one thing to do about
 * it and what it names (a person, an expense, a kosztorys line, a funding
 * source), each a link to that row on its own view. No row is gold or
 * crimson: the order carries the weight (`.ai/04` § Documents, "Wymaga uwagi"). The server computes the warnings per request, so "the concert
 * has passed" is never stale here. A long list of names is cut, and the cut
 * says how many it hides.
 * @module features/finance/budget/components/WarningsSection
 */

import React from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Caption, Text } from "@/shared/ui/primitives/typography";
import { warningHint, warningTitle } from "../../lib/financePresentation";
import type { BudgetWarningDTO, ProjectBudgetDTO } from "../../types/finance.dto";

const NAMES_SHOWN = 6;

interface Subject {
  readonly name: string;
  readonly href: string;
}

interface WarningsSectionProps {
  readonly budget: ProjectBudgetDTO;
  /** The budget tab's route; each subject links to `?focus=<id>` on its sub-tab. */
  readonly budgetHref: string;
}

/** Every id a warning may name, with its words and its row's address. */
const subjectsOf = (budget: ProjectBudgetDTO, budgetHref: string): Map<string, Subject> => {
  const subjects = new Map<string, Subject>();
  for (const row of budget.ledger) {
    subjects.set(row.key, { name: row.payee_name, href: `${budgetHref}/people?focus=${row.key}` });
  }
  for (const expense of budget.expenses) {
    subjects.set(expense.id, {
      name: expense.vendor_name,
      href: `${budgetHref}/costs?focus=${expense.id}`,
    });
  }
  for (const line of budget.lines) {
    subjects.set(line.id, {
      name: `${line.number} ${line.name}`,
      href: `${budgetHref}/plan?focus=${line.id}`,
    });
  }
  for (const funding of budget.fundings) {
    subjects.set(funding.id, {
      name: funding.source.name,
      href: `${budgetHref}/funding?focus=${funding.id}`,
    });
  }
  return subjects;
};

export function WarningsSection({ budget, budgetHref }: WarningsSectionProps): React.JSX.Element {
  const { t } = useTranslation();
  const warnings: readonly BudgetWarningDTO[] = budget.warnings;
  const subjects = subjectsOf(budget, budgetHref);

  return (
    <section className="flex flex-col">
      <SectionLabel count={warnings.length > 0 ? warnings.length : undefined}>
        {t("finance.overview.attention", "Wymaga uwagi")}
      </SectionLabel>
      <div className="flex flex-col">
        {warnings.length === 0 ? (
          <Text as="p" size="md" color="graphite">
            {t("finance.overview.work_empty", "Nic nie czeka na rozliczenie.")}
          </Text>
        ) : (
          <ul className="[&>li]:border-t [&>li]:border-hairline [&>li:last-child]:border-b">
            {warnings.map((warning) => {
              const shown = warning.subject_ids.slice(0, NAMES_SHOWN);
              const hidden = warning.subject_ids.length - shown.length;
              return (
                <li key={warning.code} className="flex py-4">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <Text as="span" size="base" weight="medium">
                      {warningTitle(t, warning)}
                      <Text as="span" size="base" color="muted" className="ml-2 tabular-nums">
                        {warning.subject_ids.length}
                      </Text>
                    </Text>
                    <Text as="span" size="sm" color="graphite">
                      {warningHint(t, warning)}
                    </Text>
                    <span className="flex flex-wrap gap-x-3 gap-y-1 pt-1">
                      {shown.map((key) => {
                        const subject = subjects.get(key);
                        return (
                          <Link
                            key={key}
                            to={subject?.href ?? `${budgetHref}/people?focus=${key}`}
                            className="rounded-chip text-ethereal-graphite underline decoration-ethereal-ink/25 underline-offset-4 transition-colors hover:text-ethereal-ink hover:decoration-ethereal-ink focus-ring"
                          >
                            <Text as="span" size="sm" color="inherit">
                              {subject?.name || t("finance.row.unknown_payee", "Osoba bez nazwiska")}
                            </Text>
                          </Link>
                        );
                      })}
                      {hidden > 0 && (
                        <Caption color="muted">
                          {t("finance.overview.more_names", "i jeszcze {{count}}", {
                            count: hidden,
                          })}
                        </Caption>
                      )}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
