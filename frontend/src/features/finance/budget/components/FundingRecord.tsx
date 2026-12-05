/**
 * @file FundingRecord.tsx
 * @description One source on the project as a row of Finansowanie's list: its
 * name, then what kind of money it is, where its decision stands (only once it
 * is not the resting `PLANNED`) and who grants it as fact columns
 * (`FUNDING_COLUMNS`), each in the byline until the row earns its column; the
 * warnings
 * the server raised about it as ink chips beside its name, where a byline
 * would cut them. The figure column holds what the project
 * expects of it, and under it, once they exist, what has arrived, what is
 * charged to it and what the plan gives it; a limit passed is set in ink.
 * The row opens the source's form.
 * @module features/finance/budget/components/FundingRecord
 */

import React from "react";
import { useTranslation } from "react-i18next";

import type { TFunction } from "i18next";

import { RecordRow, type RecordColumn } from "@/shared/ui/composites/RecordList";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Text } from "@/shared/ui/primitives/typography";
import { fundingKindLabel, fundingStatusLabel, warningTitle } from "../../lib/financePresentation";
import { formatTableAmount, isPositiveAmount } from "../../lib/money";
import type { BudgetWarningDTO, ProjectFundingDTO } from "../../types/finance.dto";

interface FundingRecordProps {
  readonly funding: ProjectFundingDTO;
  readonly warnings: readonly BudgetWarningDTO[];
  readonly current: boolean;
  /** Opens the source's form; absent while the budget cannot be written. */
  readonly onOpen?: () => void;
  readonly menu: React.ReactNode;
}

/**
 * Rodzaj, Status, Grantodawca. Rungs from a row holding a 14 rem name, the
 * figure and the menu: the grantor stands at 36 rem, the status at 48, the
 * kind at 56, so the byline keeps kind, status, grantor.
 */
export const FUNDING_COLUMNS: readonly RecordColumn[] = [
  { width: "fact", from: "4xl" },
  { width: "fact", from: "3xl" },
  { width: "fact", from: "xl" },
];

export const fundingColumnHeads = (t: TFunction): readonly string[] => [
  t("finance.funding.columns.kind", "Rodzaj"),
  t("finance.funding.columns.status", "Status"),
  t("finance.funding.columns.grantor", "Grantodawca"),
];

const Line = ({ children, ink = false }: { readonly children: React.ReactNode; readonly ink?: boolean }) => (
  <Text
    as="span"
    size="xs"
    color={ink ? "default" : "muted"}
    weight={ink ? "medium" : undefined}
    className="whitespace-nowrap tabular-nums"
  >
    {children}
  </Text>
);

export function FundingRecord({
  funding,
  warnings,
  current,
  onOpen,
  menu,
}: FundingRecordProps): React.JSX.Element {
  const { t } = useTranslation();
  const { source } = funding;
  const amount = (value: string): string => formatTableAmount(value) ?? "0,00";

  return (
    <RecordRow
      id={`funding-${funding.id}`}
      open={onOpen ? { onOpen } : undefined}
      current={current}
      title={source.name}
      voice="name"
      meta={[
        fundingKindLabel(t, source.kind),
        source.status === "PLANNED" ? null : fundingStatusLabel(t, source.status),
        source.grantor || null,
      ]}
      flags={
        warnings.length > 0
          ? warnings.map((warning) => (
              <Badge key={warning.code} variant="ink">
                {warningTitle(t, warning)}
              </Badge>
            ))
          : undefined
      }
      figure={
        <>
          <Text as="span" size="sm" weight="medium" className="tabular-nums">
            {amount(funding.planned_amount)}
          </Text>
          {isPositiveAmount(funding.received_amount) && (
            <Line>{t("finance.funding.received_caption", "wpłynęło {{amount}}", { amount: amount(funding.received_amount) })}</Line>
          )}
          {(funding.charged_count > 0 || isPositiveAmount(funding.charged)) && (
            <Line ink={funding.over_charge_limit}>
              {t("finance.funding.charged_caption", "obciążono {{amount}}", { amount: amount(funding.charged) })}
            </Line>
          )}
          {isPositiveAmount(funding.line_allocated) && (
            <Line ink={funding.over_plan_allocation}>
              {t("finance.funding.plan_caption", "w kosztorysie {{amount}}", { amount: amount(funding.line_allocated) })}
            </Line>
          )}
        </>
      }
      actions={menu}
    />
  );
}
