/**
 * @file PlanLineRecord.tsx
 * @description One kosztorys line as a row of the plan's list: its number,
 * its name, a byline of its category and how it is built (quantity × unit
 * cost, the sources the plan splits it between, its note), then two figure
 * columns, the plan and what has been charged to it. Under the actual stands
 * the difference from the plan, the server's: muted, or in ink once the line
 * is past the overrun its sources tolerate, which is work. A line nothing has
 * been charged to reads a dash: no spending yet is not an underspend.
 * @module features/finance/budget/components/PlanLineRecord
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { RecordCellLines, RecordRow } from "@/shared/ui/composites/RecordList";
import { Text } from "@/shared/ui/primitives/typography";
import {
  categoryLabel,
  formatPercent,
  formatQuantity,
  unitShortLabel,
} from "../../lib/financePresentation";
import {
  formatLedgerAmount,
  formatTableAmount,
  formatTableDifference,
  isPositiveAmount,
} from "../../lib/money";
import type { PlanLineDTO } from "../../types/finance.dto";

interface PlanLineRecordProps {
  readonly line: PlanLineDTO;
  /** The plan's split between sources as one line; empty when there is none. */
  readonly sources: string;
  readonly current: boolean;
  /** Opens the line's form; absent while the plan reads. */
  readonly onOpen?: () => void;
  readonly menu: React.ReactNode;
}

export function PlanLineRecord({
  line,
  sources,
  current,
  onOpen,
  menu,
}: PlanLineRecordProps): React.JSX.Element {
  const { t } = useTranslation();
  const currency = t("common.currency", "PLN");
  const charged = line.cost_count > 0 || isPositiveAmount(line.actual);
  const difference = formatTableDifference(line.variance);
  const showsDifference = charged && difference !== null && line.variance !== "0.00";

  const actual = charged ? (
    <RecordCellLines
      note={
        showsDifference
          ? line.over_tolerance && isPositiveAmount(line.tolerance_pct)
            ? t("finance.plan.over_tolerance_note", "{{difference}}, ponad {{pct}}", {
                difference: isPositiveAmount(line.variance) ? `+${difference}` : difference,
                pct: formatPercent(line.tolerance_pct),
              })
            : isPositiveAmount(line.variance)
              ? `+${difference}`
              : difference
          : undefined
      }
      noteTone={line.over_tolerance ? "ink" : "muted"}
    >
      <Text as="span" size="sm" weight="medium" color="default" className="tabular-nums">
        {formatTableAmount(line.actual) ?? "0,00"}
      </Text>
    </RecordCellLines>
  ) : (
    <Text as="span" size="sm" color="muted">
      –
    </Text>
  );

  return (
    <RecordRow
      id={`plan-line-${line.id}`}
      open={onOpen ? { onOpen } : undefined}
      current={current}
      leading={
        <Text as="span" size="sm" color="muted" className="w-8 tabular-nums">
          {line.number}
        </Text>
      }
      title={line.name}
      voice="name"
      facts={[
        categoryLabel(t, line.category),
        t("finance.plan.formula", "{{quantity}} {{unit}} × {{cost}} {{currency}}", {
          quantity: formatQuantity(line.quantity),
          unit: unitShortLabel(t, line.unit),
          cost: formatLedgerAmount(line.unit_cost) ?? "0",
          currency,
        }),
        sources ? t("finance.plan.sources_fact", "źródła: {{sources}}", { sources }) : null,
        line.note || null,
      ]}
      meta={[
        <Text key="plan" as="span" size="sm" color="graphite" className="tabular-nums">
          {formatTableAmount(line.planned_amount) ?? "0,00"}
        </Text>,
        actual,
      ]}
      actions={menu}
    />
  );
}
