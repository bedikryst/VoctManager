/**
 * @file ExpenseRecord.tsx
 * @description One expense as a row of Wydatki's list: who was paid, a
 * byline of what for, its category, its document and where it sits in the
 * plan, and the amount as the row's figure. The resting state says little (a
 * document number, a line number); the exceptions speak in ink: a cost
 * outside the plan once there is a plan, a due date that has passed. A
 * payment is a plain fact, since paying is the resting end of an expense.
 * @module features/finance/budget/components/ExpenseRecord
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { Paperclip } from "lucide-react";

import { RecordRow } from "@/shared/ui/composites/RecordList";
import { Text } from "@/shared/ui/primitives/typography";
import {
  categoryLabel,
  expenseDocumentLabel,
  formatFinanceDate,
  todayIsoDate,
} from "../../lib/financePresentation";
import { formatTableAmount } from "../../lib/money";
import type { ExpenseRowDTO, PlanLineDTO } from "../../types/finance.dto";

interface ExpenseRecordProps {
  readonly expense: ExpenseRowDTO;
  /** The line it is charged to, or null. */
  readonly line: PlanLineDTO | null;
  /** The budget has a plan, so "outside the plan" is worth saying. */
  readonly hasPlan: boolean;
  readonly current: boolean;
  /** Opens the expense's form; absent while the budget cannot be written. */
  readonly onOpen?: () => void;
  readonly menu: React.ReactNode;
}

const Ink = ({ children }: { readonly children: React.ReactNode }) => (
  <span className="font-medium text-ethereal-ink">{children}</span>
);

export function ExpenseRecord({
  expense,
  line,
  hasPlan,
  current,
  onOpen,
  menu,
}: ExpenseRecordProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const document = expense.document_type
    ? [expenseDocumentLabel(t, expense.document_type, expense.receipt_has_buyer_nip), expense.document_number]
        .filter(Boolean)
        .join(" ")
    : null;
  const overdue = !expense.paid_on && expense.due_on !== null && expense.due_on < todayIsoDate();

  return (
    <RecordRow
      id={`expense-row-${expense.id}`}
      open={onOpen ? { onOpen } : undefined}
      current={current}
      title={expense.vendor_name}
      voice="name"
      flags={
        expense.attachments.length > 0 ? (
          <Paperclip
            size={13}
            className="text-ethereal-graphite"
            aria-label={t("finance.expenses.has_files", "Pliki: {{count}}", {
              count: expense.attachments.length,
            })}
          />
        ) : undefined
      }
      facts={[
        expense.description || null,
        categoryLabel(t, expense.category),
        document,
        line ? line.number : hasPlan ? <Ink>{t("finance.row.outside_plan", "poza kosztorysem")}</Ink> : null,
        expense.paid_on
          ? t("finance.expenses.paid_on", "zapłacone {{date}}", {
              date: formatFinanceDate(expense.paid_on, language),
            })
          : expense.due_on
            ? overdue
              ? <Ink>{t("finance.expenses.due_on", "termin {{date}}", { date: formatFinanceDate(expense.due_on, language) })}</Ink>
              : t("finance.expenses.due_on", "termin {{date}}", { date: formatFinanceDate(expense.due_on, language) })
            : null,
      ]}
      figure={
        <Text as="span" size="sm" weight="medium" className="tabular-nums">
          {formatTableAmount(expense.cost_amount) ?? "–"}
        </Text>
      }
      actions={menu}
    />
  );
}
