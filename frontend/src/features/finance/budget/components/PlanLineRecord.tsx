/**
 * @file PlanLineRecord.tsx
 * @description One kosztorys line as a row of the plan's list: its number,
 * its name over a byline of its category and its note, then how it is built
 * (quantity × unit cost) and the sources the plan splits it between as fact
 * columns (`PLAN_COLUMNS`), in the byline until the row earns them, and two
 * figure columns, the plan and what has been charged to it. Under the actual stands
 * the difference from the plan, the server's: muted, or in ink once the line
 * is past the overrun its sources tolerate, which is work. A line nothing has
 * been charged to reads a dash: no spending yet is not an underspend.
 * @module features/finance/budget/components/PlanLineRecord
 */

import React from "react";
import { useTranslation } from "react-i18next";

import type { TFunction } from "i18next";

import { RecordCellLines, RecordRow, type RecordColumn } from "@/shared/ui/composites/RecordList";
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

/**
 * Wyliczenie, Źródła, then Plan and Wykonanie (amounts up to 9 999 999,99).
 * Both facts stand from 56 rem: a row holding the line's number, a 14 rem
 * name, the two figures and the menu has a 9 rem column for each there, the
 * least a formula reads whole in. The category stays in the byline, where a
 * third column would cut both to 7 rem in the hub at 1440.
 */
export const PLAN_COLUMNS: readonly RecordColumn[] = [
  { width: "fact", from: "4xl" },
  { width: "fact", from: "4xl" },
  { width: "lg", compact: "drop" },
  { width: "lg", compact: "stack" },
];

export const planColumnHeads = (t: TFunction): readonly string[] => [
  t("finance.plan.columns.formula", "Wyliczenie"),
  t("finance.plan.columns.sources", "Źródła"),
  t("finance.figures.plan", "Plan"),
  t("finance.figures.actual", "Wykonanie"),
];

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
      facts={[categoryLabel(t, line.category), line.note || null]}
      meta={[
        t("finance.plan.formula", "{{quantity}} {{unit}} × {{cost}} {{currency}}", {
          quantity: formatQuantity(line.quantity),
          unit: unitShortLabel(t, line.unit),
          cost: formatLedgerAmount(line.unit_cost) ?? "0",
          currency,
        }),
        sources ? (
          // The byline names what the list is; the column's head already does.
          <>
            <span className="@4xl:hidden">{t("finance.plan.sources_fact", "źródła: {{sources}}", { sources })}</span>
            <span className="hidden @4xl:inline">{sources}</span>
          </>
        ) : null,
        <Text key="plan" as="span" size="sm" color="graphite" className="tabular-nums">
          {formatTableAmount(line.planned_amount) ?? "0,00"}
        </Text>,
        actual,
      ]}
      actions={menu}
    />
  );
}
