/**
 * @file LedgerSection.tsx
 * @description One of the three ledgers on Honoraria (the cast, the crew, the
 * payees from outside both) as a section of the sheet, not a card (`.ai/04`
 * § Inside the sheet): its label with its size, and as its one action the
 * standard rate or the way to add a payee; a head row with the checkbox that
 * selects every row it can, standing in the rows' checkbox column, and the
 * names of the fact columns its rows have earned (`FEE_COLUMNS`); its rows on
 * hairlines; and,
 * only when it has something to say, one line under them: rows still unpriced
 * (ink, since that is work) and which sources carry the section.
 * @module features/finance/budget/components/LedgerSection
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { RecordColumnHeads, RecordList } from "@/shared/ui/composites/RecordList";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Checkbox } from "@/shared/ui/primitives/Checkbox";
import { Caption, Text } from "@/shared/ui/primitives/typography";
import { FEE_COLUMNS, feeColumnHeads } from "./FeeRow";

export interface LedgerSelectAll {
  /** Selected rows of this section. */
  readonly selected: number;
  /** Rows of this section a bulk act can reach. */
  readonly total: number;
  readonly onToggle: () => void;
}

interface LedgerSectionProps {
  readonly title: string;
  readonly rowCount: number;
  readonly unpricedCount: number;
  /** What an empty ledger says, one sentence. */
  readonly emptyText: string;
  /** The section's one action: the standard rate, or adding a payee. */
  readonly action?: React.ReactNode;
  /** Absent, or with nothing to select, draws no select-all. */
  readonly selectAll?: LedgerSelectAll;
  /** Which sources carry the section, as one line. */
  readonly fundingNote?: string;
  readonly children: React.ReactNode;
}

export function LedgerSection({
  title,
  rowCount,
  unpricedCount,
  emptyText,
  action,
  selectAll,
  fundingNote,
  children,
}: LedgerSectionProps): React.JSX.Element {
  const { t } = useTranslation();
  const isEmpty = rowCount === 0;
  const hasSelectAll = !isEmpty && selectAll !== undefined && selectAll.total > 0;
  const allSelected = hasSelectAll && selectAll.selected === selectAll.total;

  return (
    <section className="flex flex-col">
      <SectionLabel count={isEmpty ? undefined : rowCount} action={action}>
        {title}
      </SectionLabel>

      {isEmpty ? (
        <Text as="p" size="md" color="graphite" className="max-w-3xl">
          {emptyText}
        </Text>
      ) : (
        <>
          <RecordColumnHeads
            columns={FEE_COLUMNS}
            headMeta={feeColumnHeads(t)}
            reserveActions
            lead={
              hasSelectAll ? (
                <label className="flex w-fit cursor-pointer items-center gap-2">
                  <span className="flex w-4 shrink-0 justify-center">
                    <Checkbox
                      checked={allSelected}
                      indeterminate={selectAll.selected > 0 && !allSelected}
                      onChange={selectAll.onToggle}
                    />
                  </span>
                  {/* One line: on a phone the head's cells stand empty to its right. */}
                  <Caption as="span" color="muted" className="whitespace-nowrap">
                    {allSelected
                      ? t("finance.ledger.deselect_all", "Odznacz wszystkich")
                      : t("finance.ledger.select_all", "Zaznacz wszystkich ({{count}})", {
                          count: selectAll.total,
                        })}
                  </Caption>
                </label>
              ) : undefined
            }
          />
          <RecordList label={title} columns={FEE_COLUMNS}>
            {children}
          </RecordList>
          {(unpricedCount > 0 || fundingNote) && (
            <Text as="p" size="sm" color="muted" className="pt-2.5">
              {unpricedCount > 0 && (
                <span className="font-medium text-ethereal-ink">
                  {t("finance.ledger.unpriced", "Bez stawki: {{count}}", { count: unpricedCount })}
                </span>
              )}
              {unpricedCount > 0 && fundingNote && ", "}
              {fundingNote}
            </Text>
          )}
        </>
      )}
    </section>
  );
}
