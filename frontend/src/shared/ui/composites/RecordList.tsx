/**
 * @file RecordList.tsx
 * @description The panel's list of records, where a whole row opens one
 * record: a route (the row's body is a `<Link>`) or an overlay or map focus (a
 * `<button>`). Rows sit between hairlines with no tile, fill, radius or shadow,
 * the way the piece card sets its own lists; a tone shows only on hover, on a
 * selected row and on the record the rest of the screen is showing. The
 * hairlines stop on the column's edge, like the tabs, the search field and the
 * buttons above them; in a flush list only the tone reaches a little past it,
 * so a toned row does not crowd the titles that start on that edge.
 *
 * One row, three columns: an optional select box, the open element, and at
 * most one icon action plus one menu. Nothing interactive lives inside the
 * open element, so a row never replays clicks and never holds an inline
 * editor; editing happens in the record it opens. The one exception is a
 * column the list declares a `control`: a choice the list itself is for (the
 * edition a programme sings from) stands in its cell outside the open element,
 * after the record's other cells, so it lines up down the list like a figure.
 *
 * The title leads. It is the title line alone; flags wrap under it before
 * they narrow it. Under it, the facts read as a catalogue byline, joined by
 * commas ("Arvo Pärt, 1990"). What else the list says about every record
 * (`meta`) fills the cells it declares (`columns`), by position, in two kinds.
 *
 * A row earns its facts. A fact column (`width: "fact"`) stands from a width
 * of the row it declares (`from`, a rung of the container scale) and below it
 * reads in the byline, after the row's own facts; so as the list widens, facts
 * step out of the byline into columns of their own, the one standing from the
 * narrowest rung first. Standing fact columns share the slack with the title,
 * a fact column a share for each 1.6 the title takes, measured from the row's
 * width: the slack never pools at the row's end or in an empty middle, and a
 * head over the list stands on its column whatever precedes the title in a row
 * (a grip, a box, an avatar). Every width is declared, never read from the
 * rows, so a filter or a search never moves a column.
 *
 * A fixed cell (any other width: a figure, a control, the pitch axis) keeps
 * one width in every row, so a voicing stands under a voicing and an empty
 * cell keeps its place. Below `md` the name needs the width: the fixed cells a
 * list marks `stack` stand one per line in a single right column, and the rest
 * are left to the record. A fixed cell too wide for a narrow row steps out by
 * the same container rungs. A list with columns is a size container (each run
 * of a `RecordGroup`, and each column a `RecordRuns` flows into), because a
 * list beside a map or inside a panel is narrow on any screen. A ledger's
 * figure (`figure`) keeps its right column at every width: it is what a reader
 * scans down the list. The title's voice is a prop, not a class, so a row
 * cannot break the settled rule: serif for a titled work, sans for a person or
 * a place.
 *
 * Selection comes in two scopes. A standing selection (`box`, a ledger's) puts
 * a box beside a row that still opens its record. A selection mode a toolbar
 * switches on (`row`) makes the whole row one toggle: the body becomes a
 * pressed-state button and the actions step aside, so a tap while selecting
 * never leaves the page and drops the selection.
 *
 * A list whose order means something (a project's cast) carries a grip before
 * each row (`arrange`). On a fine pointer the grip stands at rest
 * (`scope: "grip"`) beside a row that still opens and keeps its actions, since
 * the drag is by the grip alone. Under a finger the list is ordered in a mode
 * its page switches on (`scope: "mode"`): the row opens nothing and its
 * actions step aside, so a drag never competes with a tap or the scroll.
 *
 * A list that stands in runs (the roster's sections) is a `RecordGroup` per
 * run: a head with the run's name, laid out as a row so what it says about a
 * column stands on that column, then the run's own list. Inside `RecordRuns`
 * the runs flow side by side once two columns of the list's minimum row fit
 * (`--container-run`), each run whole in its column; a lone run (a filter
 * left one) continues its rows into the same columns, so a row keeps its
 * geometry between the full list and the filtered one. A flat list never
 * flows.
 *
 * `SelectBox` lives here because both this list and `DataTable` draw it.
 * @module shared/ui/composites/RecordList
 */

import React, { Children, createContext, useContext, useId, useMemo, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { cn } from "@/shared/lib/utils";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { Checkbox } from "@/shared/ui/primitives/Checkbox";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import type { EngravedSignSpec } from "@/shared/ui/engraving/EngravedSign";

/** `work`: a titled work, in Cormorant. `name`: a person, a place, a payee, in sans. */
export type RecordVoice = "work" | "name";

export type RecordListEdge = "flush" | "inset";

/**
 * A fixed cell's width, the same in every row of the list: 3, 4, 5, 6, 8 or
 * 10 rem, or `axis`, a pitch axis whose drawing reaches past the cell's height
 * to meet the next row's (the roster's tessituras). The axis is 300 px, and
 * 480 px in a row of at least 72 rem, where a half step becomes a distance the
 * eye can read. `fact`: a fact column, sharing the slack with the title.
 */
export type RecordColumnWidth = "xs" | "sm" | "md" | "lg" | "xl" | "2xl" | "axis" | "fact";

/** A row's width on the container scale (36, 42, 48, 56, 64, 72, 80 rem), from which a column stands. */
export type RecordRung = "xl" | "2xl" | "3xl" | "4xl" | "5xl" | "6xl" | "7xl";

export interface RecordColumn {
  readonly width: RecordColumnWidth;
  /** `end` (default) for a figure, so the digits line up; `start` for a label such as a voicing. A fact reads from the start. */
  readonly align?: "start" | "end";
  /**
   * Below `md`, for a fixed cell: `stack` keeps it, one per line in the row's
   * right column, the way `figure` stands; `drop` (default) leaves it to the
   * record. Below its rung, a fact column reads in the byline, unless it is
   * `drop`: a fact the row only spares room for (a phone number, an address)
   * is left to the record.
   */
  readonly compact?: "stack" | "drop";
  /**
   * Where the column stands from. `md`, `lg`: the screen, for a fixed cell too
   * wide to leave a name room on a tablet. A rung: the row's own width, which
   * a fact column requires (below it, the fact reads in the byline) and a fixed
   * cell uses to step out of a row too narrow for it.
   */
  readonly from?: "md" | "lg" | RecordRung;
  /**
   * The cell holds a control, so it stands outside the row's open element.
   * Control columns are declared after every other column. Below `md` a
   * control column with `compact: "stack"` keeps its cell beside the record;
   * any other is left to the record.
   */
  readonly control?: boolean;
}

export type RecordRowOpen =
  | { readonly to: string; readonly state?: unknown }
  | { readonly onOpen: () => void };

export interface RecordRowSelect {
  readonly checked: boolean;
  /** The checkbox's accessible name, and the row's while the row is the toggle. */
  readonly label: string;
  readonly onChange: () => void;
  /**
   * `box` (default): a standing selection, the box beside a row that opens its
   * record. `row`: the list is in a selection mode, and the whole row toggles.
   */
  readonly scope?: "box" | "row";
}

/**
 * A list's ordering: the grip before the row, and the row's node and motion
 * handed to the sortable that moves it.
 */
export interface RecordRowArrange {
  /**
   * `mode` (default): the list is in its ordering mode, and the row opens
   * nothing while its actions step aside. `grip`: a standing grip beside a row
   * that still opens its record and keeps its actions (a fine pointer at rest).
   */
  readonly scope?: "mode" | "grip";
  /** The grip, the row's one drag surface, named for the row it moves. */
  readonly handle: ReactNode;
  readonly nodeRef: (node: HTMLElement | null) => void;
  readonly style?: CSSProperties;
  /** The row is being dragged: it lifts as a slip of paper over the rows. */
  readonly dragging: boolean;
}

export interface RecordRowProps {
  /**
   * What the row opens. Omitted for an entry that is not a record yet (an
   * upload the AI has not attached to a piece): the body is static and the
   * actions are the row's only controls.
   */
  readonly open?: RecordRowOpen;
  readonly title: string;
  readonly voice: RecordVoice;
  /** Page one, an avatar or a category icon. Omitted rather than filled with a placeholder glyph. */
  readonly leading?: ReactNode;
  /**
   * Below `md`: `drop` leaves the leading out, so the title gets the width
   * (page one is texture at phone size); `keep` (default) keeps it.
   */
  readonly leadingCompact?: "keep" | "drop";
  /** Exceptions only, in sentence case: `Badge` or a crimson `Caption`. */
  readonly flags?: ReactNode;
  /** One muted line under the title, a byline joined by commas, cut at its end. */
  readonly facts?: readonly ReactNode[];
  /**
   * `muted` (default) for a byline that only describes. `graphite` where the
   * byline carries a fact the reader acts on (a cast row's `prowadzi sekcję`):
   * at least 4.5:1 on the sheet in both themes.
   */
  readonly factsTone?: "muted" | "graphite";
  /**
   * What the row says in the list's columns, one per column it declares, by
   * position: a null keeps its cell empty. A fact column's entry reads in the
   * byline while its column does not stand. A list with columns gives every
   * row the same actions, or the cells of a row without them stand further right.
   */
  readonly meta?: readonly ReactNode[];
  /**
   * A ledger's figure, its lines stacked: a right column at every width. In a
   * list with fact columns it is at least `FIGURE_WIDTH` wide from `md`, so the
   * columns before it hold one place down the list.
   */
  readonly figure?: ReactNode;
  /** At most one icon button and one `DropdownMenu`, visible at rest. Size icons with `recordActionClass`. */
  readonly actions?: ReactNode;
  /**
   * The row's box. `null`: the list selects, but not this row; the box's
   * place stays empty, so the titles keep one edge down the list.
   */
  readonly select?: RecordRowSelect | null;
  /** The record the rest of the screen is showing (a map's focus): an ink edge and `aria-current`. */
  readonly current?: boolean;
  /** A value typed into the row (a control's) that is not saved yet: an ink tint until it is. */
  readonly pending?: boolean;
  /** The row's anchor, for the scroll back from the record it opened. */
  readonly id?: string;
  /**
   * The list's order is the user's: the grip stands first. In the ordering
   * mode the row opens nothing and its actions step aside, so a drag never
   * leaves the page; a standing grip leaves both to the row.
   */
  readonly arrange?: RecordRowArrange;
}

export interface RecordListEmpty {
  readonly icon?: ReactNode;
  /** The empty place's engraved sign; see `StatePanel`. */
  readonly sign?: EngravedSignSpec;
  readonly title: string;
  readonly description?: string;
}

export interface RecordListProps {
  /** The list's accessible name. */
  readonly label: string;
  readonly children: ReactNode;
  /**
   * `flush`: the rows' text starts on the column's edge and the list is ruled
   * above and below, for a list on the page itself. `inset`: rows padded for a
   * list inside a card, ruled between rows only, so the card's own edges and
   * footer close it.
   */
  readonly edge?: RecordListEdge;
  /** The cells the rows' `meta` fill, left to right; a row's figures render only here. */
  readonly columns?: readonly RecordColumn[];
  /** Shown in place of the list when it has no rows. */
  readonly empty?: RecordListEmpty;
  readonly className?: string;
}

/**
 * A row action's size: 36 px on touch, 28 px under a mouse, the dense-list
 * rule. Graphite at rest, never hidden until hover.
 */
export const recordActionClass =
  "h-9 w-9 shrink-0 text-ethereal-graphite fine-pointer:h-7 fine-pointer:w-7";

const OPEN_FOCUS =
  "focus-ring-inset";

interface RowEdge {
  /** The row's padding: none in a flush list, whose text starts on the column's edge. */
  readonly row: string;
  /** The tone's horizontal extent (the row's `::before`). */
  readonly band: string;
  /** The current record's ink edge (the row's `::after`). */
  readonly current: string;
  /**
   * The open element reaches out to the band on a side where no select box or
   * action stands, and pads its content back, so its focus ring and its click
   * target are the whole band.
   */
  readonly open: string;
}

/**
 * Where a row's band ends, per list edge. The hairline is the row's own
 * border, so it keeps the row's width: the column in a flush list, the card in
 * an inset one. The tone is a pseudo-element behind the content, free to reach
 * past that width while the hairline stays put.
 */
const ROW_EDGE: Readonly<Record<RecordListEdge, RowEdge>> = {
  flush: {
    row: "",
    band: "before:-inset-x-2",
    current: "after:-left-2",
    open: "first:-ml-2 first:pl-2 last:-mr-2 last:pr-2",
  },
  inset: {
    row: "px-5",
    band: "before:inset-x-0",
    current: "after:left-0",
    open: "first:-ml-5 first:pl-5 last:-mr-5 last:pr-5",
  },
};

const COLUMN_WIDTH: Readonly<Record<Exclude<RecordColumnWidth, "fact">, string>> = {
  xs: "w-12",
  sm: "w-16",
  md: "w-20",
  lg: "w-24",
  xl: "w-32",
  "2xl": "w-40",
  axis: "w-75 @6xl:w-120",
};

/** A fixed cell's rem, for the slack a list's fact columns share. The axis at its narrower width. */
const COLUMN_REM: Readonly<Record<Exclude<RecordColumnWidth, "fact">, number>> = {
  xs: 3,
  sm: 4,
  md: 5,
  lg: 6,
  xl: 8,
  "2xl": 10,
  axis: 18.75,
};

/** The figure's least width beside fact columns, in a row and reserved in a head. */
const FIGURE_WIDTH = "md:min-w-28";

/**
 * Static class names per rung, since Tailwind reads classes from the source.
 * `show`: the cell stands from the rung (`flex` for a control's box).
 * `hide`: a byline entry gives way to its column at the rung.
 */
const RUNG_SHOW: Readonly<Record<RecordRung, string>> = {
  xl: "hidden @xl:block",
  "2xl": "hidden @2xl:block",
  "3xl": "hidden @3xl:block",
  "4xl": "hidden @4xl:block",
  "5xl": "hidden @5xl:block",
  "6xl": "hidden @6xl:block",
  "7xl": "hidden @7xl:block",
};
const RUNG_SHOW_FLEX: Readonly<Record<RecordRung, string>> = {
  xl: "hidden @xl:flex",
  "2xl": "hidden @2xl:flex",
  "3xl": "hidden @3xl:flex",
  "4xl": "hidden @4xl:flex",
  "5xl": "hidden @5xl:flex",
  "6xl": "hidden @6xl:flex",
  "7xl": "hidden @7xl:flex",
};
const RUNG_HIDE: Readonly<Record<RecordRung, string>> = {
  xl: "@xl:hidden",
  "2xl": "@2xl:hidden",
  "3xl": "@3xl:hidden",
  "4xl": "@4xl:hidden",
  "5xl": "@5xl:hidden",
  "6xl": "@6xl:hidden",
  "7xl": "@7xl:hidden",
};
const RUNG_ORDER: readonly RecordRung[] = ["xl", "2xl", "3xl", "4xl", "5xl", "6xl", "7xl"];

const isRung = (from: RecordColumn["from"]): from is RecordRung =>
  from !== undefined && from !== "md" && from !== "lg";

const isFact = (column: RecordColumn): boolean => column.width === "fact";

/** A fact column's rung: one declared without a rung stands from the narrowest. */
const factRung = (column: RecordColumn): RecordRung => (isRung(column.from) ? column.from : "xl");

/**
 * The frame a list with columns sets on its size container (a list, a run's
 * head, a heads row): the container itself, and for fact columns the width
 * each one takes, a share of the row's width less its fixed cells, the title
 * taking 1.6 shares. Measured from the container, never from what precedes
 * the title in a row, so a head's fact columns stand over the rows' whatever
 * the rows lead with. Below a fact column's rung the title keeps its share.
 */
interface ColumnFrame {
  readonly className: string | false;
  readonly style: CSSProperties | undefined;
}

const columnFrame = (columns: readonly RecordColumn[]): ColumnFrame => {
  if (columns.length === 0) return { className: false, style: undefined };
  const facts = columns.filter(isFact).length;
  if (facts === 0) return { className: "@container", style: undefined };
  // Every column's gap, the fixed cells, and about the width of a leading
  // avatar and an action: what the slack is measured after. Only the columns
  // enter it, so a head and its list always compute the same width.
  const fixed =
    columns.reduce(
      (sum, column) => sum + 1.375 + (column.width === "fact" ? 0 : COLUMN_REM[column.width]),
      0,
    ) + 6;
  const shares = 1.6 + facts;
  return {
    className: "@container",
    style: { "--record-fact-w": `calc((100cqi - ${fixed}rem) / ${shares})` } as CSSProperties,
  };
};

/** One fixed column's cell, in a row or in a head. */
const columnCellClass = (column: RecordColumn): string =>
  cn(
    "tabular-nums",
    column.width !== "fact" && COLUMN_WIDTH[column.width],
    // An axis draws past its cell's height, so it is never clipped.
    column.width === "axis" ? "relative self-stretch" : "truncate",
    column.align === "start" ? "text-left" : "text-right",
    column.from === "lg" && "max-lg:hidden",
    isRung(column.from) && RUNG_SHOW[column.from],
  );

/** One fact column's cell, in a row or in a head: its share of the slack, from its rung. */
const factCellClass = (column: RecordColumn): string =>
  cn("w-(--record-fact-w) min-w-0 shrink-0 truncate text-left", RUNG_SHOW[factRung(column)]);

interface RecordListContextValue {
  readonly edge: RecordListEdge;
  readonly columns: readonly RecordColumn[];
}

const NO_COLUMNS: readonly RecordColumn[] = [];

const RecordListContext = createContext<RecordListContextValue>({ edge: "flush", columns: NO_COLUMNS });

/** Set by `RecordRuns` for its groups: `lone` when one run stands and may break across columns. */
const RecordRunsContext = createContext<{ readonly lone: boolean } | null>(null);

/**
 * A checkbox inside a label that widens its target past the 16 px box.
 * `mirror`: a second pointer target for a control that already carries the
 * state (a row in selection mode), kept out of the tab order and the
 * accessibility tree so a keyboard or a screen reader meets the row once.
 */
export function SelectBox({
  checked,
  indeterminate = false,
  label,
  onChange,
  mirror = false,
}: {
  readonly checked: boolean;
  readonly indeterminate?: boolean;
  readonly label: string;
  readonly onChange: () => void;
  readonly mirror?: boolean;
}): React.JSX.Element {
  return (
    <label className="-m-2 inline-flex cursor-pointer p-2">
      <Checkbox
        checked={checked}
        indeterminate={indeterminate}
        onChange={onChange}
        aria-label={mirror ? undefined : label}
        aria-hidden={mirror || undefined}
        tabIndex={mirror ? -1 : undefined}
      />
    </label>
  );
}

const isPresent = (node: ReactNode): boolean =>
  node !== null && node !== undefined && node !== false && node !== "";

/**
 * A row's byline, catalogue style, joined by commas and skipping the empty:
 * its own facts, then its fact columns' entries, the widest rung first, each
 * hidden from the rung its column stands at. Columns step out from the
 * narrowest rung up, so the entries that give way are always the byline's
 * tail and no comma is left without a fact after it.
 */
const bylineEntries = (
  facts: readonly ReactNode[],
  factColumns: readonly { readonly column: RecordColumn; readonly index: number }[],
  meta: readonly ReactNode[],
): ReactNode[] => {
  const entries: { readonly node: ReactNode; readonly hide?: string }[] = [
    ...facts.filter(isPresent).map((node) => ({ node })),
    ...[...factColumns]
      .sort((a, b) => RUNG_ORDER.indexOf(factRung(b.column)) - RUNG_ORDER.indexOf(factRung(a.column)))
      .filter(({ column, index }) => column.compact !== "drop" && isPresent(meta[index]))
      .map(({ column, index }) => ({ node: meta[index], hide: RUNG_HIDE[factRung(column)] })),
  ];
  return entries.map(({ node, hide }, position) =>
    hide === undefined ? (
      <React.Fragment key={position}>
        {position > 0 && ", "}
        {node}
      </React.Fragment>
    ) : (
      <span key={position} className={hide}>
        {position > 0 && ", "}
        {node}
      </span>
    ),
  );
};

function RecordTitle({ title, voice }: { readonly title: string; readonly voice: RecordVoice }): React.JSX.Element {
  return voice === "work" ? (
    <Heading as="span" size="work" className="min-w-0 max-w-full wrap-break-word leading-snug">
      {title}
    </Heading>
  ) : (
    <Text as="span" size="base" weight="medium" className="min-w-0 max-w-full wrap-break-word leading-snug">
      {title}
    </Text>
  );
}

export function RecordRow({
  open,
  title,
  voice,
  leading,
  leadingCompact = "keep",
  flags,
  facts = [],
  factsTone = "muted",
  meta = [],
  figure,
  actions,
  select,
  current = false,
  pending = false,
  id,
  arrange,
}: RecordRowProps): React.JSX.Element {
  const { edge: edgeName, columns } = useContext(RecordListContext);
  const isArranging = arrange !== undefined && arrange.scope !== "grip";
  const opens = isArranging ? undefined : open;
  const edge = ROW_EDGE[edgeName];
  const stacked = columns.flatMap((column, index) =>
    !column.control && !isFact(column) && column.compact === "stack" && isPresent(meta[index])
      ? [{ index, cell: meta[index] }]
      : [],
  );
  const firstControl = columns.findIndex((column) => column.control === true);
  const innerCount = firstControl === -1 ? columns.length : firstControl;
  const indexed = columns.slice(0, innerCount).map((column, index) => ({ column, index }));
  const factColumns = indexed.filter(({ column }) => isFact(column));
  const fixedColumns = indexed.filter(({ column }) => !isFact(column));
  const byline = bylineEntries(facts, factColumns, meta);

  const body = (
    <>
      {leading && (
        <span className={cn("shrink-0 items-center", leadingCompact === "drop" ? "hidden md:flex" : "flex")}>
          {leading}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <RecordTitle title={title} voice={voice} />
          {isPresent(flags) && (
            <span className="flex max-w-full flex-wrap items-center gap-1">{flags}</span>
          )}
        </span>
        {byline.length > 0 && (
          <Text as="span" size="sm" color={factsTone} className="block truncate">
            {byline}
          </Text>
        )}
      </span>
      {factColumns.map(({ column, index }) => (
        <Text key={index} as="span" size="sm" color="graphite" className={factCellClass(column)}>
          {isPresent(meta[index]) ? meta[index] : null}
        </Text>
      ))}
      {fixedColumns.length > 0 && (
        <span className="hidden shrink-0 items-center gap-4 self-stretch md:flex">
          {fixedColumns.map(({ column, index }) => (
            <Text key={index} as="span" size="sm" color="graphite" className={columnCellClass(column)}>
              {isPresent(meta[index]) ? meta[index] : null}
            </Text>
          ))}
        </span>
      )}
      {stacked.length > 0 && (
        <span className="flex shrink-0 flex-col items-end gap-0.5 text-right md:hidden">
          {stacked.map(({ index, cell }) => (
            <Text key={index} as="span" size="sm" color="graphite" className="whitespace-nowrap tabular-nums">
              {cell}
            </Text>
          ))}
        </span>
      )}
      {isPresent(figure) && (
        <span
          className={cn(
            "flex shrink-0 flex-col items-end text-right tabular-nums",
            factColumns.length > 0 && FIGURE_WIDTH,
          )}
        >
          {figure}
        </span>
      )}
    </>
  );

  const openClass = cn("flex min-w-0 flex-1 items-center gap-3.5 py-3 md:gap-5.5", edge.open, OPEN_FOCUS);
  const rowToggles = select?.scope === "row";
  const ariaCurrent = current ? "true" : undefined;

  const openElement = rowToggles ? (
    <button
      type="button"
      onClick={select.onChange}
      aria-pressed={select.checked}
      aria-label={select.label}
      className={cn(openClass, "text-left")}
    >
      {body}
    </button>
  ) : opens === undefined ? (
    <div className={cn(openClass, "cursor-default")}>{body}</div>
  ) : "to" in opens ? (
    <Link to={opens.to} state={opens.state} aria-current={ariaCurrent} className={openClass}>
      {body}
    </Link>
  ) : (
    <button
      type="button"
      onClick={opens.onOpen}
      aria-current={ariaCurrent}
      className={cn(openClass, "text-left")}
    >
      {body}
    </button>
  );

  // `isolate` keeps the tone's negative z-index inside the row: it paints
  // behind the row's content and above whatever the list stands on. A row
  // never breaks across the columns a `RecordRuns` flows into.
  return (
    <li
      id={id}
      ref={arrange?.nodeRef}
      style={arrange?.style}
      className={cn(
        "relative isolate break-inside-avoid before:pointer-events-none before:absolute before:inset-y-0 before:-z-10 before:transition-colors",
        edge.row,
        edge.band,
        select?.checked
          ? "before:bg-ethereal-ink/5"
          : pending
            ? "before:bg-ethereal-ink/4"
            : (opens !== undefined || rowToggles) && "hover:before:bg-ethereal-ink/3",
        arrange?.dragging && "z-10 before:bg-ethereal-alabaster before:shadow-folio",
        current &&
          cn(
            "after:pointer-events-none after:absolute after:inset-y-2 after:w-0.5 after:rounded-full after:bg-ethereal-ink",
            edge.current,
          ),
      )}
    >
      <div className="flex items-center gap-2">
        {arrange && <span className="flex shrink-0 items-center">{arrange.handle}</span>}
        {select === null && <span aria-hidden="true" className="w-4 shrink-0" />}
        {select && (
          <span className="flex shrink-0 items-center">
            <SelectBox
              checked={select.checked}
              label={select.label}
              onChange={select.onChange}
              mirror={rowToggles}
            />
          </span>
        )}
        {openElement}
        {innerCount < columns.length && !rowToggles && !isArranging && (
          <ControlCells columns={columns} from={innerCount}>
            {(index) => (isPresent(meta[index]) ? meta[index] : null)}
          </ControlCells>
        )}
        {!rowToggles && !isArranging && isPresent(actions) && (
          <span className="flex shrink-0 items-center gap-1">{actions}</span>
        )}
      </div>
    </li>
  );
}

/** A row's control columns (`RecordColumn.control`), outside its open element; a head's, empty. */
function ControlCells({
  columns,
  from,
  children,
}: {
  readonly columns: readonly RecordColumn[];
  readonly from: number;
  readonly children: (index: number) => ReactNode;
}): React.JSX.Element {
  return (
    // The row's own gap is half a column's, so the cells pad the rest: a control
    // column stands as far from the last inner column as the columns from each other.
    <span className="flex shrink-0 items-center gap-4 pl-2">
      {columns.slice(from).map((column, offset) => (
        <span
          key={from + offset}
          className={cn(
            "flex items-center",
            column.width !== "fact" && COLUMN_WIDTH[column.width],
            column.align === "start" ? "justify-start" : "justify-end",
            column.compact !== "stack" && "max-md:hidden",
            column.from === "lg" && "max-lg:hidden",
            isRung(column.from) && RUNG_SHOW_FLEX[column.from],
          )}
        >
          {children(from + offset)}
        </span>
      ))}
    </span>
  );
}

export function RecordList({
  label,
  children,
  edge = "flush",
  columns = NO_COLUMNS,
  empty,
  className,
}: RecordListProps): React.JSX.Element {
  const context = useMemo<RecordListContextValue>(() => ({ edge, columns }), [edge, columns]);
  const frame = columnFrame(columns);

  if (empty && Children.toArray(children).length === 0) {
    return (
      <StatePanel
        variant="inline"
        className="px-5 py-10"
        icon={empty.icon}
        sign={empty.sign}
        title={empty.title}
        description={empty.description}
      />
    );
  }

  // A flush list rules its rows, not itself, at the column's width.
  return (
    <RecordListContext.Provider value={context}>
      <ul
        aria-label={label}
        style={frame.style}
        className={cn(
          edge === "flush"
            ? "[&>li]:border-t [&>li]:border-hairline [&>li:last-child]:border-b"
            : "divide-y divide-hairline",
          frame.className,
          className,
        )}
      >
        {children}
      </ul>
    </RecordListContext.Provider>
  );
}

/**
 * A cell's figure with a second line under it: the difference a ledger reads
 * beside its amount ("4 100,00" over "+200,00"). `noteTone` `ink` sets the
 * second line at full ink and weight, for a difference that is work.
 */
export function RecordCellLines({
  children,
  note,
  noteTone = "muted",
}: {
  readonly children: ReactNode;
  readonly note?: ReactNode;
  readonly noteTone?: "muted" | "ink";
}): React.JSX.Element {
  return (
    <span className="flex flex-col items-end">
      <span>{children}</span>
      {isPresent(note) && (
        <Text
          as="span"
          size="xs"
          color={noteTone === "ink" ? "default" : "muted"}
          weight={noteTone === "ink" ? "medium" : undefined}
          className="tabular-nums"
        >
          {note}
        </Text>
      )}
    </span>
  );
}

/**
 * The heads of a list's declared columns, standing over the cells as a row
 * lays them out: the fact columns' names at their shares, then the fixed
 * cells, then the figure's width where the rows carry one.
 */
function ColumnHeadCells({
  columns,
  headMeta,
  reserveFigure = false,
}: {
  readonly columns: readonly RecordColumn[];
  readonly headMeta: readonly ReactNode[];
  readonly reserveFigure?: boolean;
}): React.JSX.Element {
  const indexed = columns.map((column, index) => ({ column, index }));
  const fixed = indexed.filter(({ column }) => !isFact(column));
  const head = (index: number): ReactNode => (isPresent(headMeta[index]) ? headMeta[index] : null);
  return (
    <>
      {indexed
        .filter(({ column }) => isFact(column))
        .map(({ column, index }) => (
          <Text key={index} as="span" size="sm" color="graphite" aria-hidden="true" className={factCellClass(column)}>
            {head(index)}
          </Text>
        ))}
      {fixed.length > 0 && (
        <span aria-hidden="true" className="hidden shrink-0 items-center gap-4 self-stretch md:flex">
          {fixed.map(({ column, index }) => (
            <span key={index} className={columnCellClass(column)}>
              {head(index)}
            </span>
          ))}
        </span>
      )}
      {reserveFigure && <span aria-hidden="true" className={cn("hidden shrink-0 md:block", FIGURE_WIDTH)} />}
    </>
  );
}

/**
 * A head row over a list's columns where a `SectionLabel` already names the
 * run (a kosztorys chapter's `Plan · Wykonanie`): only the cells' names, in
 * graphite at the byline's size; the row shows from `md` where it names a
 * fixed cell, else from the rung the first fact column it names stands at.
 * Decorative: each row's cells carry their own figures.
 * `reserveFigure` and `reserveActions` keep the widths the rows end with.
 * `lead` stands at the row's left, over the titles (a ledger's select-all):
 * with it the row always shows, and each head shows with its own column.
 */
export function RecordColumnHeads({
  columns,
  headMeta,
  lead,
  reserveActions = false,
  reserveFigure = false,
}: {
  readonly columns: readonly RecordColumn[];
  readonly headMeta: readonly ReactNode[];
  readonly lead?: ReactNode;
  readonly reserveActions?: boolean | ReactNode;
  readonly reserveFigure?: boolean;
}): React.JSX.Element {
  const frame = columnFrame(columns);
  const firstControl = columns.findIndex((column) => column.control === true);
  const inner = firstControl === -1 ? columns : columns.slice(0, firstControl);
  const named = columns.filter((_, index) => isPresent(headMeta[index]));
  const namedRungs = named.filter(isFact).map(factRung);
  const firstRung = RUNG_ORDER.find((rung) => namedRungs.includes(rung));
  // The row shows once something it names stands: from `md` for a fixed
  // cell, from its rung for a fact. A container cannot query itself, so the
  // frame wraps the row it measures.
  const shows = isPresent(lead)
    ? "flex"
    : named.some((column) => !isFact(column))
      ? "hidden md:flex"
      : firstRung !== undefined
        ? RUNG_SHOW_FLEX[firstRung]
        : "hidden";
  return (
    <div className={cn(frame.className)} style={frame.style}>
      <Text as="div" size="sm" color="graphite" className={cn("items-center gap-2 pb-1.5", shows)}>
        <span className="flex min-w-0 flex-1 items-center gap-3.5 md:gap-5.5">
          <span className="flex min-w-0 flex-1 items-center">{lead}</span>
          <ColumnHeadCells columns={inner} headMeta={headMeta} reserveFigure={reserveFigure} />
        </span>
        {inner.length < columns.length && (
          <ControlCells columns={columns} from={inner.length}>
            {(index) => (isPresent(headMeta[index]) ? <span aria-hidden="true">{headMeta[index]}</span> : null)}
          </ControlCells>
        )}
        <ActionsReserve actions={reserveActions} />
      </Text>
    </div>
  );
}

/**
 * The width a head keeps for its rows' actions, never their height, so the head
 * stays a line of type: `true` for a row's icon action, or the rows' action
 * itself (`Dodaj`), drawn invisible and inert, for one sized by its words.
 */
function ActionsReserve({ actions }: { readonly actions: boolean | ReactNode }): React.JSX.Element | null {
  if (actions === false || !isPresent(actions)) return null;
  return actions === true ? (
    <span aria-hidden="true" className={cn(recordActionClass, "invisible h-0 fine-pointer:h-0")} />
  ) : (
    <span aria-hidden="true" inert className="invisible flex h-0 shrink-0 items-start overflow-hidden">
      {actions}
    </span>
  );
}

export interface RecordGroupProps {
  /** The group's name, its heading ("Soprany"), and its list's label. */
  readonly label: string;
  /** A mark before the name: a section's dot. */
  readonly mark?: ReactNode;
  /** The group's size, muted beside its name, where no tab already states it. */
  readonly size?: ReactNode;
  /** What the head shows in the list's declared columns, by position (a pitch axis's names). */
  readonly headMeta?: readonly ReactNode[];
  /**
   * The rows carry their action button: the head keeps that width at its end,
   * so its cells stand over the rows'. `true` for an icon action, or the
   * action itself for one with words. Off while the rows are toggles, which
   * set their actions aside.
   */
  readonly reserveActions?: boolean | ReactNode;
  /** The rows carry a ledger's `figure`: the head keeps its width before the actions'. */
  readonly reserveFigure?: boolean;
  readonly columns?: readonly RecordColumn[];
  readonly children: ReactNode;
}

/**
 * A run of rows under a head of its own: a flush `RecordList` headed by the
 * group's name in graphite sans, with whatever the head says about the columns
 * standing in those columns. The head is laid out as a row is (the same gaps,
 * the same cells, the actions' width kept), so what it draws over a column
 * stands on that column by construction, at every width. Inside `RecordRuns`
 * a run stays whole in its column unless it is the only one.
 */
export function RecordGroup({
  label,
  mark,
  size,
  headMeta = [],
  reserveActions = false,
  reserveFigure = false,
  columns = NO_COLUMNS,
  children,
}: RecordGroupProps): React.JSX.Element {
  const headingId = useId();
  const runs = useContext(RecordRunsContext);
  const firstControl = columns.findIndex((column) => column.control === true);
  const headInner = firstControl === -1 ? columns : columns.slice(0, firstControl);
  const frame = columnFrame(columns);
  const lone = runs?.lone === true;
  const head = (
      <div className="flex break-after-avoid items-center gap-2 pt-4 pb-2 md:pt-5.5">
        <div className="flex min-w-0 flex-1 items-center gap-3.5 md:gap-5.5">
          <span className="flex min-w-0 flex-1 items-center gap-2.5">
            {mark}
            <Text as="h2" id={headingId} size="base" weight="semibold" color="graphite" className="truncate">
              {label}
            </Text>
            {isPresent(size) && (
              <Text as="span" size="sm" color="muted" className="tabular-nums">
                {size}
              </Text>
            )}
          </span>
          {(headInner.length > 0 || reserveFigure) && (
            <ColumnHeadCells columns={headInner} headMeta={headMeta} reserveFigure={reserveFigure} />
          )}
        </div>
        {headInner.length < columns.length && (
          <ControlCells columns={columns} from={headInner.length}>
            {() => null}
          </ControlCells>
        )}
        <ActionsReserve actions={reserveActions} />
      </div>
  );
  const list = (
    <RecordList label={label} columns={columns}>
      {children}
    </RecordList>
  );

  // A lone run's rows flow into the columns under its head, so every column
  // starts with a row. The head stands in the first cell of a grid that
  // divides the width as the columns do (as many tracks of at least the run's
  // width as fit, the same gap), so what it says over a column stands on the
  // first column's cells.
  if (lone) {
    return (
      <section aria-labelledby={headingId}>
        <div className="lg:grid lg:grid-cols-[repeat(auto-fill,minmax(var(--container-run),1fr))] lg:gap-x-16">
          <div className={cn(frame.className)} style={frame.style}>
            {head}
          </div>
        </div>
        <div className="lg:columns-run lg:gap-x-16">{list}</div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby={headingId}
      style={frame.style}
      className={cn(frame.className, runs !== null && "break-inside-avoid")}
    >
      {head}
      {list}
    </section>
  );
}

/**
 * A list in runs, its `RecordGroup`s flowing side by side from `lg` once two
 * columns of the list's minimum row (`--container-run`) fit, read down each
 * column in order. Each run's list is its own size container, so in a column
 * its rows lay out at the column's width, never the whole list's. A lone run
 * continues its rows into the same columns, under its head (`RecordGroup`).
 */
export function RecordRuns({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const runs = Children.toArray(children).length;
  const context = useMemo(() => ({ lone: runs < 2 }), [runs]);
  return (
    <RecordRunsContext.Provider value={context}>
      <div className={cn(runs > 1 && "lg:columns-run lg:gap-x-16")}>{children}</div>
    </RecordRunsContext.Provider>
  );
}
