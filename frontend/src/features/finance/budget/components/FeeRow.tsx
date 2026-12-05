/**
 * @file FeeRow.tsx
 * @description One person's fee in the Honoraria ledger, a `RecordRow`: the
 * name over a byline of its role and its exceptions, then the contract and the
 * payment as fact columns (`FEE_COLUMNS`), in the byline until the row earns
 * them, and the amount as the list's control column.
 * The amount is a real field while nothing has settled it — pricing a concert
 * is typing fifteen numbers in a row, and tabbing between them has to work —
 * in the ghost fill, so a column of fifteen reads as figures, not boxes. Once a
 * payment or a contract has settled it, the amount is stated instead.
 * The resting default says nothing: the form the row would get anyway shows no
 * chip; a contract prints its number once issued; "unpaid" and "unsigned" are
 * silent until the concert has passed, and only then turn into ink work.
 * The currency sits outside the field in every state, which is the only way
 * the amounts line up when some rows are fields and some are text. The row
 * opens nothing: its acts are its menu, and a pending price tints it.
 * @module features/finance/budget/components/FeeRow
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { Check, Lock } from "lucide-react";

import type { TFunction } from "i18next";

import { cn } from "@/shared/lib/utils";
import { RecordRow, type RecordColumn } from "@/shared/ui/composites/RecordList";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Input } from "@/shared/ui/primitives/Input";
import { Text } from "@/shared/ui/primitives/typography";
import type { RowPreview } from "../../lib/feeDraft";
import { isPriceEditable } from "../../lib/feeDraft";
import {
  exceptionalForm,
  formatFinanceDate,
  formShortLabel,
} from "../../lib/financePresentation";
import { formatLedgerAmount } from "../../lib/money";
import type { LedgerRowDTO } from "../../types/finance.dto";

/**
 * Umowa, Wypłata, then the amount (the field and its currency). Both facts
 * stand from 56 rem: a row holding the box, a 14 rem name, the amount and the
 * menu has a 10 rem column for each there. The role stays first in the byline,
 * which a column of its own could not keep: what steps out of a byline is its
 * tail, and a voice is what the reader looks for under a name.
 */
export const FEE_COLUMNS: readonly RecordColumn[] = [
  { width: "fact", from: "4xl" },
  { width: "fact", from: "4xl" },
  { width: "2xl", control: true, compact: "stack" },
];

export const feeColumnHeads = (t: TFunction): readonly React.ReactNode[] => [
  t("finance.fees.columns.contract", "Umowa"),
  t("finance.fees.columns.payment", "Wypłata"),
  null,
];

/** A byline fact the reader acts on: ink, at the byline's size. */
const Work = ({ children }: { readonly children: React.ReactNode }) => (
  <span className="font-medium text-ethereal-ink">{children}</span>
);

interface FeeRowProps {
  readonly row: LedgerRowDTO;
  readonly preview: RowPreview;
  readonly concertPassed: boolean;
  /** The budget has a plan and this counted cost is charged to none of it. */
  readonly outsidePlan: boolean;
  /** Reached from a warning on Przegląd: the row the reader came to see. */
  readonly isFocused: boolean;
  /** `null` when the row takes no bulk act: its box's place stays empty. */
  readonly selection: {
    readonly selected: boolean;
    readonly onToggle: () => void;
  } | null;
  readonly onAmountChange: (value: string) => void;
  /** The budget is closed: every amount reads, none edits. */
  readonly budgetClosed: boolean;
  readonly menu: React.ReactNode;
}

export function FeeRow({
  row,
  preview,
  concertPassed,
  outsidePlan,
  isFocused,
  selection,
  onAmountChange,
  budgetClosed,
  menu,
}: FeeRowProps): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const currency = t("common.currency", "PLN");
  const editable = !budgetClosed && isPriceEditable(row);
  const chipForm = exceptionalForm(row, preview.next.form);
  const contract = row.contract;
  const name = row.payee_name || t("finance.row.unknown_payee", "Osoba bez nazwiska");

  const facts: React.ReactNode[] = [
    row.payee_role || null,
    row.is_paid && row.origin === "cast" && row.seat_status === "DEC" ? (
      <span key="declined" className="text-ethereal-crimson">
        {t("finance.row.paid_for_declined", "odmowa udziału — wypłacone")}
      </span>
    ) : null,
    row.orphaned ? (
      <Work key="orphaned">{t("finance.row.orphaned", "poza obsadą — nie wlicza się do kosztu")}</Work>
    ) : null,
    outsidePlan ? <Work key="outside_plan">{t("finance.row.outside_plan", "poza kosztorysem")}</Work> : null,
  ];

  const contractFact = contract ? (
    <>
      {contract.number}
      {contract.status === "SIGNED" ? (
        `, ${t("finance.row.signed", "podpisana")}`
      ) : concertPassed ? (
        <>
          {", "}
          <Work>{t("finance.row.unsigned", "niepodpisana")}</Work>
        </>
      ) : null}
    </>
  ) : null;

  const paymentFact = row.paid_on ? (
    t("finance.row.paid_on", "wypłacone {{date}}", {
      date: formatFinanceDate(row.paid_on, i18n.language),
    })
  ) : concertPassed && row.counted && row.form !== "VOLUNTEER" && !row.orphaned ? (
    <Work>{t("finance.row.unpaid", "niewypłacone")}</Work>
  ) : null;

  const stated = formatLedgerAmount(row.contract_amount);
  const lockedTitle = contract
    ? t("finance.row.locked_by_contract", "Kwota zamrożona umową {{number}}", {
        number: contract.number,
      })
    : undefined;

  const amount = (
    <span className="flex items-center gap-3">
      {editable ? (
        <span className="w-28 shrink-0">
          <Input
            // Not `type="number"`: a Polish keyboard types `400,50`, which a
            // native number field reports back as an empty value.
            type="text"
            inputMode="decimal"
            variant="ghost"
            value={preview.amountInput}
            onChange={(event) => onAmountChange(event.target.value)}
            placeholder="–"
            hasError={preview.isInvalid}
            aria-label={t("finance.row.amount_aria", "Kwota — {{name}}", { name: row.payee_name })}
            // The ghost fill has no border, so at rest the field would be
            // invisible — and a ledger has to invite typing. One hairline under
            // each amount is the affordance a column of figures wants.
            className={cn(
              "border-b border-hairline-strong text-right tabular-nums",
              preview.isPending && "bg-ethereal-ink/5",
            )}
          />
        </span>
      ) : (
        <span
          // The height an editable row's field gives it, so a ledger holding
          // both kinds still scans as one column.
          className="flex min-h-11 w-28 shrink-0 items-center justify-end gap-1.5"
          title={lockedTitle}
        >
          {row.is_paid ? (
            <Check size={12} strokeWidth={3} className="shrink-0 text-ethereal-graphite" aria-hidden="true" />
          ) : contract ? (
            <Lock size={11} className="shrink-0 text-ethereal-graphite/50" aria-hidden="true" />
          ) : null}
          <Text as="span" size="sm" color={row.orphaned ? "muted" : "default"} className="tabular-nums">
            {stated ?? "–"}
          </Text>
        </span>
      )}
      <Text as="span" size="xs" color="muted" className="w-7 shrink-0">
        {currency}
      </Text>
    </span>
  );

  return (
    <RecordRow
      id={`fee-row-${row.key}`}
      title={name}
      voice="name"
      select={
        selection
          ? {
              checked: selection.selected,
              label: t("finance.row.select_aria", "Zaznacz — {{name}}", { name: row.payee_name }),
              onChange: selection.onToggle,
            }
          : null
      }
      flags={chipForm ? <Badge variant="neutral">{formShortLabel(t, chipForm)}</Badge> : undefined}
      facts={facts}
      meta={[contractFact, paymentFact, amount]}
      current={isFocused}
      pending={preview.isPending}
      actions={menu}
    />
  );
}
