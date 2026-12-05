/**
 * @file DataTable.tsx
 * @description The panel's dense table: a typed column config, a header that
 * stays pinned while the rows scroll, and a whole row that opens one place.
 * Built for work surfaces where a person reads figures down a column, so every
 * cell runs on tabular digits and a numeric column aligns to its right edge.
 *
 * It lies on the sheet as a list does (`.ai/04` § Inside the sheet): no card
 * around it, its cells starting on the column's edge, its header in sentence
 * case at the size of a field's label, hairlines between rows. The row the
 * reader came from takes the selected tone and `aria-current`.
 *
 * The row is a link in full. The first column carries the real `<Link>` — it is
 * what a keyboard focuses, what a screen reader announces and what a middle
 * click opens in a new tab — and a click anywhere else on the row is replayed
 * onto it, modifiers included, so Ctrl+click opens a tab from any cell. A click
 * on a control of its own inside a row (a secondary link, a button) is left to
 * that control. The row takes no keystrokes itself: keyboard activation belongs
 * to the link, so no key pressed inside a cell ever bubbles into navigation.
 *
 * Below `md` the table becomes a `RecordList`, the panel's one row recipe: the
 * row's name, exceptions beside it, a line of facts under it, the figure that
 * matters in a right column, and an optional action beside the link.
 *
 * Selection is optional and controlled: the caller owns which rows are
 * selected (they may be rows of other pages) and the table draws a checkbox
 * before each row and one in the header for the rows on screen. The checkbox
 * sits in a `<label>` that widens its target; both are controls of their own,
 * so a click on them never reaches the row's link, and the toggle listens to
 * the input's `change` alone — the click the label forwards to the input
 * changes it once.
 *
 * The table never sorts or filters by itself. Sort state is controlled — the
 * caller owns it, usually in the URL through `useSearchParamSort` — and
 * `sortRows` orders rows in memory for the lists that arrive whole; a paged
 * list marks its columns `sortable` and sends the same key to its server
 * instead. Deliberately absent: row virtualisation, column resizing, a column
 * picker.
 * @module shared/ui/composites/DataTable
 */

import React, { useCallback, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { RecordList, RecordRow, SelectBox, type RecordVoice } from "@/shared/ui/composites/RecordList";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { Label } from "@/shared/ui/primitives/typography";
import type { EngravedSignSpec } from "@/shared/ui/engraving/EngravedSign";

export type SortDirection = "asc" | "desc";

export interface DataTableSort {
  readonly key: string;
  readonly direction: SortDirection;
}

export interface DataTableColumn<T> {
  /** Also the sort key written to the URL. */
  readonly id: string;
  readonly header: string;
  /** The header is read by assistive tech only — for a column of row actions. */
  readonly headerHidden?: boolean;
  readonly cell: (row: T) => React.ReactNode;
  /** Figures: right-aligned and never wrapped. */
  readonly numeric?: boolean;
  /** Makes the header a sort control. `null` sorts last in either direction. */
  readonly sortValue?: (row: T) => string | number | null;
  /** Makes the header a sort control for a list its server sorts, with no `sortValue`. */
  readonly sortable?: boolean;
  /** What the first click on the header sorts by; figures usually start high. */
  readonly firstDirection?: SortDirection;
  /** Width and other layout for the column's cells, header included. */
  readonly className?: string;
}

export interface DataTableRowLink {
  readonly to: string;
}

/** The row below `md`, in `RecordRow`'s slots. */
export interface DataTableMobileRow<T> {
  readonly title: (row: T) => string;
  /** Defaults to `name`: a ledger's rows are payees, sources and projects. */
  readonly voice?: RecordVoice;
  /** Exceptions only, such as a refusal or a broken rule. */
  readonly flags?: (row: T) => React.ReactNode;
  readonly facts?: (row: T) => readonly React.ReactNode[];
  /** The figure a reader scans down the list, its lines stacked. */
  readonly figure?: (row: T) => React.ReactNode;
  /** A control of its own, placed beside the row's link rather than in it. */
  readonly action?: (row: T) => React.ReactNode;
}

export interface DataTableEmpty {
  readonly icon?: React.ReactNode;
  /** The empty place's engraved sign; see `StatePanel`. */
  readonly sign?: EngravedSignSpec;
  readonly title: string;
  readonly description?: string;
}

export interface DataTableSelection<T> {
  readonly isSelected: (row: T) => boolean;
  readonly onToggle: (row: T) => void;
  /** The header's checkbox: select every row on screen, or clear them all. */
  readonly onToggleRows: (rows: readonly T[], select: boolean) => void;
  /** Each row checkbox's accessible name. */
  readonly rowLabel: (row: T) => string;
  /** The header checkbox's accessible name. */
  readonly allLabel: string;
}

export interface DataTableProps<T> {
  /** The table's accessible name. */
  readonly label: string;
  readonly rows: readonly T[];
  readonly columns: readonly DataTableColumn<T>[];
  readonly rowKey: (row: T) => string;
  readonly rowLink: (row: T) => DataTableRowLink;
  readonly mobile: DataTableMobileRow<T>;
  readonly empty: DataTableEmpty;
  readonly sort?: DataTableSort | null;
  readonly onSortChange?: (sort: DataTableSort) => void;
  readonly selection?: DataTableSelection<T>;
  /** The row the reader came from or is on: an ink edge and `aria-current`. */
  readonly isCurrent?: (row: T) => boolean;
  /** Below the rows: a count, a total, a pager. */
  readonly footer?: React.ReactNode;
  readonly className?: string;
}

/**
 * What inside a row answers a click for itself. The selection cell is in the
 * list whole: a click that misses its checkbox is a near miss, not a request
 * to leave the page.
 */
const OWN_CONTROL = "a, button, input, select, textarea, label, [role='button'], [data-row-select]";

const LINK_FOCUS =
  "focus-ring-inset";

/** `-amount` → amount, descending; the `ordering` spelling a DRF list also takes. */
export const parseSort = (value: string | null): DataTableSort | null => {
  if (!value) return null;
  return value.startsWith("-")
    ? { key: value.slice(1), direction: "desc" }
    : { key: value, direction: "asc" };
};

export const formatSort = (sort: DataTableSort): string =>
  sort.direction === "desc" ? `-${sort.key}` : sort.key;

/**
 * Sort state in one search param, so a sorted table survives a reload and
 * another screen can deep-link into it. Writing replaces the history entry: a
 * header click is not a place to come back to.
 */
export const useSearchParamSort = (
  param = "ordering",
): [DataTableSort | null, (sort: DataTableSort) => void] => {
  const [searchParams, setSearchParams] = useSearchParams();
  const sort = useMemo(() => parseSort(searchParams.get(param)), [searchParams, param]);
  const setSort = useCallback(
    (next: DataTableSort) =>
      setSearchParams(
        (current) => {
          const params = new URLSearchParams(current);
          params.set(param, formatSort(next));
          return params;
        },
        { replace: true },
      ),
    [setSearchParams, param],
  );
  return [sort, setSort];
};

const collator = new Intl.Collator("pl", { sensitivity: "base", numeric: true });

/**
 * Rows in the order a sort names, stable for ties. An unknown key, or a column
 * that does not sort, leaves the rows as they came.
 */
export const sortRows = <T,>(
  rows: readonly T[],
  columns: readonly DataTableColumn<T>[],
  sort: DataTableSort | null | undefined,
): readonly T[] => {
  const value = sort ? columns.find((column) => column.id === sort.key)?.sortValue : undefined;
  if (!sort || !value) return rows;
  const sign = sort.direction === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, key: value(row) }))
    .sort((a, b) => {
      if (a.key === null || b.key === null) {
        if (a.key === b.key) return a.index - b.index;
        return a.key === null ? 1 : -1;
      }
      const order =
        typeof a.key === "number" && typeof b.key === "number"
          ? a.key - b.key
          : collator.compare(String(a.key), String(b.key));
      return order === 0 ? a.index - b.index : order * sign;
    })
    .map(({ row }) => row);
};

const nextSort = <T,>(column: DataTableColumn<T>, current: DataTableSort | null | undefined): DataTableSort => {
  if (current?.key === column.id) {
    return { key: column.id, direction: current.direction === "asc" ? "desc" : "asc" };
  }
  return { key: column.id, direction: column.firstDirection ?? "asc" };
};

function HeaderCell<T>({
  column,
  sort,
  onSortChange,
}: {
  readonly column: DataTableColumn<T>;
  readonly sort: DataTableSort | null | undefined;
  readonly onSortChange?: (sort: DataTableSort) => void;
}): React.JSX.Element {
  const active = sort?.key === column.id ? sort.direction : null;
  const sortable = Boolean((column.sortValue || column.sortable) && onSortChange);
  const label = (
    <Label
      size="sm"
      weight={active ? "semibold" : "medium"}
      color={active ? "default" : "graphite"}
      className={column.headerHidden ? "sr-only" : undefined}
    >
      {column.header}
    </Label>
  );
  const Icon = active === "asc" ? ArrowUp : active === "desc" ? ArrowDown : ChevronsUpDown;

  return (
    <th
      scope="col"
      aria-sort={active === "asc" ? "ascending" : active === "desc" ? "descending" : undefined}
      className={cn(
        "sticky top-0 z-10 border-b border-hairline-strong bg-ethereal-marble px-3 pb-2.5 pt-1 font-normal first:pl-0 last:pr-0",
        column.numeric ? "whitespace-nowrap text-right" : "text-left",
        column.className,
      )}
    >
      {sortable ? (
        <button
          type="button"
          onClick={() => onSortChange?.(nextSort(column, sort))}
          className={cn(
            "inline-flex items-center gap-1 rounded-control transition-colors hover:text-ethereal-ink focus-ring",
            column.numeric && "flex-row-reverse",
          )}
        >
          {label}
          <Icon
            size={12}
            aria-hidden="true"
            className={active ? "text-ethereal-ink" : "text-ethereal-graphite/40"}
          />
        </button>
      ) : (
        label
      )}
    </th>
  );
}

function SelectAllCell<T>({
  rows,
  selection,
}: {
  readonly rows: readonly T[];
  readonly selection: DataTableSelection<T>;
}): React.JSX.Element {
  const count = rows.filter(selection.isSelected).length;
  const all = count > 0 && count === rows.length;
  return (
    <th
      scope="col"
      className="sticky top-0 z-10 w-9 border-b border-hairline-strong bg-ethereal-marble pb-2.5 pl-0 pr-1 pt-1 text-left font-normal"
    >
      <SelectBox
        checked={all}
        indeterminate={count > 0 && !all}
        label={selection.allLabel}
        onChange={() => selection.onToggleRows(rows, !all)}
      />
    </th>
  );
}

function TableRow<T>({
  row,
  columns,
  link,
  selection,
  current,
}: {
  readonly row: T;
  readonly columns: readonly DataTableColumn<T>[];
  readonly link: DataTableRowLink;
  readonly selection?: DataTableSelection<T>;
  readonly current: boolean;
}): React.JSX.Element {
  const selected = selection?.isSelected(row) ?? false;
  const replayOnLink = (event: React.MouseEvent<HTMLTableRowElement>): void => {
    const target = event.target as HTMLElement;
    if (target.closest(OWN_CONTROL)) return;
    // A drag that selected text is someone copying a figure, not opening the row.
    if (window.getSelection()?.toString()) return;
    const anchor = event.currentTarget.querySelector<HTMLAnchorElement>("[data-row-link]");
    anchor?.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
      }),
    );
  };

  return (
    <tr
      onClick={replayOnLink}
      className={cn(
        "cursor-pointer transition-colors",
        selected || current ? "bg-ethereal-ink/5" : "hover:bg-ethereal-ink/3",
      )}
    >
      {selection && (
        <td data-row-select="" className="w-9 cursor-default border-b border-hairline py-3 pl-0 pr-1 align-top">
          <SelectBox
            checked={selected}
            label={selection.rowLabel(row)}
            onChange={() => selection.onToggle(row)}
          />
        </td>
      )}
      {columns.map((column, index) => (
        <td
          key={column.id}
          className={cn(
            "border-b border-hairline px-3 py-3 align-top first:pl-0 last:pr-0",
            column.numeric && "whitespace-nowrap text-right",
            column.className,
          )}
        >
          {index === 0 ? (
            <Link
              to={link.to}
              aria-current={current ? "true" : undefined}
              data-row-link=""
              className={cn("-m-1 block rounded-control p-1", LINK_FOCUS)}
            >
              {column.cell(row)}
            </Link>
          ) : (
            column.cell(row)
          )}
        </td>
      ))}
    </tr>
  );
}

export function DataTable<T>({
  label,
  rows,
  columns,
  rowKey,
  rowLink,
  mobile,
  empty,
  sort,
  onSortChange,
  selection,
  isCurrent,
  footer,
  className,
}: DataTableProps<T>): React.JSX.Element {
  return (
    <div className={cn("flex min-w-0 flex-col", className)}>
      {rows.length === 0 ? (
        <StatePanel
          variant="inline"
          className="py-10"
          icon={empty.icon}
          sign={empty.sign}
          title={empty.title}
          description={empty.description}
        />
      ) : (
        <>
          {/* The scroll region is what the header pins against, so the rows
              scroll under it inside the sheet's height. */}
          <div className="hidden max-h-[calc(var(--sheet-h)-10rem)] overflow-auto md:block">
            <table aria-label={label} className="w-full border-separate border-spacing-0 tabular-nums">
              <thead>
                <tr>
                  {selection && <SelectAllCell rows={rows} selection={selection} />}
                  {columns.map((column) => (
                    <HeaderCell
                      key={column.id}
                      column={column}
                      sort={sort}
                      onSortChange={onSortChange}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <TableRow
                    key={rowKey(row)}
                    row={row}
                    columns={columns}
                    link={rowLink(row)}
                    selection={selection}
                    current={isCurrent?.(row) ?? false}
                  />
                ))}
              </tbody>
            </table>
          </div>

          <RecordList label={label} className="md:hidden">
            {rows.map((row) => (
              <RecordRow
                key={rowKey(row)}
                open={rowLink(row)}
                title={mobile.title(row)}
                voice={mobile.voice ?? "name"}
                flags={mobile.flags?.(row)}
                facts={mobile.facts?.(row)}
                figure={mobile.figure?.(row)}
                actions={mobile.action?.(row)}
                current={isCurrent?.(row) ?? false}
                select={
                  selection && {
                    checked: selection.isSelected(row),
                    label: selection.rowLabel(row),
                    onChange: () => selection.onToggle(row),
                  }
                }
              />
            ))}
          </RecordList>
        </>
      )}

      {footer && <div className="py-3">{footer}</div>}
    </div>
  );
}
