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
 * The title takes the width. It is the title line alone; flags wrap under it
 * before they narrow it. Under it, the facts read as a catalogue byline,
 * joined by commas ("Arvo Pärt, 1990"). Figures about the record (`meta`) fill
 * the cells the list declares (`columns`): one width per column for every row,
 * so a voicing stands under a voicing and a length under a length, and an
 * empty cell keeps its width. Below `md` the name needs the width: the columns
 * a list marks `stack` stand one per line in a single right column, and the
 * rest are left to the record. A list with columns is a size container, so a
 * column can wait for the list itself to be wide (`wide`, 72 rem): on a
 * 1920 px screen the title is a fraction of the row, and the width a page
 * gives its list goes to facts that are otherwise one click away, not to an
 * empty middle. A breakpoint on the screen could not say that, because a list
 * beside a map or inside a panel is narrow on any screen. A ledger's figure (`figure`) keeps its right
 * column at every width: it is what a reader scans down the list. The title's
 * voice is a prop, not a class, so a row cannot break the settled rule: serif
 * for a titled work, sans for a person or a place.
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
 * column stands on that column, then the run's own list.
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

/** `work`: a titled work, in Cormorant. `name`: a person, a place, a payee, in sans. */
export type RecordVoice = "work" | "name";

export type RecordListEdge = "flush" | "inset";

/**
 * A meta cell's width, the same in every row of the list: 3, 4, 5, 6, 8 or
 * 10 rem, or `axis`, a pitch axis whose drawing reaches past the cell's height
 * to meet the next row's (the roster's tessituras). The axis is 300 px, and
 * 480 px on a wide list, where a half step becomes a distance the eye can read.
 */
export type RecordColumnWidth = "xs" | "sm" | "md" | "lg" | "xl" | "2xl" | "axis";

export interface RecordColumn {
  readonly width: RecordColumnWidth;
  /** `end` (default) for a figure, so the digits line up; `start` for a label such as a voicing. */
  readonly align?: "start" | "end";
  /**
   * Below `md`: `stack` keeps the cell, one per line in the row's right
   * column, the way `figure` stands; `drop` (default) leaves it to the record.
   */
  readonly compact?: "stack" | "drop";
  /**
   * `lg`: the cell shows from `lg` only, for one too wide to leave a name room
   * on a tablet. `wide`: the cell shows only while the list itself is at least
   * 72 rem wide, for a fact the row can spare at every other width.
   */
  readonly from?: "md" | "lg" | "wide";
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
   * Figures about the record, one per column the list declares, by position:
   * a null keeps its cell empty. A list with columns gives every row the same
   * actions, or the cells of a row without them stand further right.
   */
  readonly meta?: readonly ReactNode[];
  /** A ledger's figure, its lines stacked: a right column at every width. */
  readonly figure?: ReactNode;
  /** At most one icon button and one `DropdownMenu`, visible at rest. Size icons with `recordActionClass`. */
  readonly actions?: ReactNode;
  readonly select?: RecordRowSelect;
  /** The record the rest of the screen is showing (a map's focus): an ink edge and `aria-current`. */
  readonly current?: boolean;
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
  readonly icon: ReactNode;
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

const COLUMN_WIDTH: Readonly<Record<RecordColumnWidth, string>> = {
  xs: "w-12",
  sm: "w-16",
  md: "w-20",
  lg: "w-24",
  xl: "w-32",
  "2xl": "w-40",
  axis: "w-75 @6xl:w-120",
};

/**
 * The size container a list with columns establishes, on its list and on a
 * group's head, for the `@6xl` (72 rem) queries of `wide` cells and the axis.
 * A list without columns stays an ordinary block.
 */
const columnsContainerClass = (columns: readonly RecordColumn[]): string | false =>
  columns.length > 0 && "@container";

/** One declared column's cell, in a row or in a group's head. */
const columnCellClass = (column: RecordColumn): string =>
  cn(
    "tabular-nums",
    COLUMN_WIDTH[column.width],
    // An axis draws past its cell's height, so it is never clipped.
    column.width === "axis" ? "relative self-stretch" : "truncate",
    column.align === "start" ? "text-left" : "text-right",
    column.from === "lg" && "max-lg:hidden",
    column.from === "wide" && "hidden @6xl:block",
  );

interface RecordListContextValue {
  readonly edge: RecordListEdge;
  readonly columns: readonly RecordColumn[];
}

const NO_COLUMNS: readonly RecordColumn[] = [];

const RecordListContext = createContext<RecordListContextValue>({ edge: "flush", columns: NO_COLUMNS });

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

/** The items joined by a comma, catalogue style, with keys, skipping the empty ones. */
const joinFacts = (items: readonly ReactNode[]): ReactNode[] =>
  items.filter(isPresent).flatMap((item, index) =>
    index === 0
      ? [<React.Fragment key={index}>{item}</React.Fragment>]
      : [", ", <React.Fragment key={index}>{item}</React.Fragment>],
  );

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
  id,
  arrange,
}: RecordRowProps): React.JSX.Element {
  const { edge: edgeName, columns } = useContext(RecordListContext);
  const isArranging = arrange !== undefined && arrange.scope !== "grip";
  const opens = isArranging ? undefined : open;
  const edge = ROW_EDGE[edgeName];
  const shownFacts = facts.filter(isPresent);
  const stacked = columns.flatMap((column, index) =>
    !column.control && column.compact === "stack" && isPresent(meta[index]) ? [{ index, cell: meta[index] }] : [],
  );
  const firstControl = columns.findIndex((column) => column.control === true);
  const innerCount = firstControl === -1 ? columns.length : firstControl;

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
        {shownFacts.length > 0 && (
          <Text as="span" size="sm" color={factsTone} className="block truncate">
            {joinFacts(shownFacts)}
          </Text>
        )}
      </span>
      {innerCount > 0 && (
        <span className="hidden shrink-0 items-center gap-4 self-stretch md:flex">
          {columns.slice(0, innerCount).map((column, index) => (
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
        <span className="flex shrink-0 flex-col items-end text-right tabular-nums">{figure}</span>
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
  // behind the row's content and above whatever the list stands on.
  return (
    <li
      id={id}
      ref={arrange?.nodeRef}
      style={arrange?.style}
      className={cn(
        "relative isolate before:pointer-events-none before:absolute before:inset-y-0 before:-z-10 before:transition-colors",
        edge.row,
        edge.band,
        select?.checked
          ? "before:bg-ethereal-ink/5"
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
            COLUMN_WIDTH[column.width],
            column.align === "start" ? "justify-start" : "justify-end",
            column.compact !== "stack" && "max-md:hidden",
            column.from === "lg" && "max-lg:hidden",
            column.from === "wide" && "hidden @6xl:flex",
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

  if (empty && Children.toArray(children).length === 0) {
    return (
      <StatePanel
        variant="inline"
        className="px-5 py-10"
        icon={empty.icon}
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
        className={cn(
          edge === "flush"
            ? "[&>li]:border-t [&>li]:border-hairline [&>li:last-child]:border-b"
            : "divide-y divide-hairline",
          columnsContainerClass(columns),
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

/** The heads of a list's declared columns, standing over the cells as a row lays them out. */
function ColumnHeadCells({
  columns,
  headMeta,
}: {
  readonly columns: readonly RecordColumn[];
  readonly headMeta: readonly ReactNode[];
}): React.JSX.Element {
  return (
    <span aria-hidden="true" className="hidden shrink-0 items-center gap-4 self-stretch md:flex">
      {columns.map((column, index) => (
        <span key={index} className={columnCellClass(column)}>
          {isPresent(headMeta[index]) ? headMeta[index] : null}
        </span>
      ))}
    </span>
  );
}

/**
 * A head row over a list's columns where a `SectionLabel` already names the
 * run (a kosztorys chapter's `Plan · Wykonanie`): only the cells' names, in
 * graphite at the byline's size, from `md`. Decorative: each row's cells
 * carry their own figures.
 */
export function RecordColumnHeads({
  columns,
  headMeta,
  reserveActions = false,
}: {
  readonly columns: readonly RecordColumn[];
  readonly headMeta: readonly ReactNode[];
  readonly reserveActions?: boolean;
}): React.JSX.Element {
  return (
    <Text
      as="div"
      size="sm"
      color="graphite"
      className={cn("hidden items-center gap-2 pb-1.5 md:flex", columnsContainerClass(columns))}
    >
      <span className="flex min-w-0 flex-1 items-center gap-3.5 md:gap-5.5">
        <span className="flex-1" />
        <ColumnHeadCells columns={columns} headMeta={headMeta} />
      </span>
      {reserveActions && (
        <span aria-hidden="true" className={cn(recordActionClass, "invisible h-0 fine-pointer:h-0")} />
      )}
    </Text>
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
   * so its cells stand over the rows'. Off while the rows are toggles, which
   * set their actions aside.
   */
  readonly reserveActions?: boolean;
  readonly columns?: readonly RecordColumn[];
  readonly children: ReactNode;
}

/**
 * A run of rows under a head of its own: a flush `RecordList` headed by the
 * group's name in graphite sans, with whatever the head says about the columns
 * standing in those columns. The head is laid out as a row is (the same gaps,
 * the same cells, the actions' width kept), so what it draws over a column
 * stands on that column by construction, at every width.
 */
export function RecordGroup({
  label,
  mark,
  size,
  headMeta = [],
  reserveActions = false,
  columns = NO_COLUMNS,
  children,
}: RecordGroupProps): React.JSX.Element {
  const headingId = useId();
  const firstControl = columns.findIndex((column) => column.control === true);
  const headInner = firstControl === -1 ? columns : columns.slice(0, firstControl);
  return (
    <section aria-labelledby={headingId} className={cn(columnsContainerClass(columns))}>
      <div className="flex items-center gap-2 pt-4 pb-2 md:pt-5.5">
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
          {headInner.length > 0 && <ColumnHeadCells columns={headInner} headMeta={headMeta} />}
        </div>
        {headInner.length < columns.length && (
          <ControlCells columns={columns} from={headInner.length}>
            {() => null}
          </ControlCells>
        )}
        {/* The actions' width, never their height: the head stays a line of type. */}
        {reserveActions && (
          <span aria-hidden="true" className={cn(recordActionClass, "invisible h-0 fine-pointer:h-0")} />
        )}
      </div>
      <RecordList label={label} columns={columns}>
        {children}
      </RecordList>
    </section>
  );
}
