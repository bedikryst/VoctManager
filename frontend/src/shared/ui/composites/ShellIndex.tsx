/**
 * @file ShellIndex.tsx
 * @description A sheet's index: the column a project or a room with more than
 * two parts (Biuro) lists itself in, laid beside its page by `ShellSheet`.
 * The parts are domain-free; a feature or a widget composes them into its own
 * index.
 *
 * - `ShellIndexEntry` is a place in the index: a link that is current while
 *   the address is inside it. The current entry takes a 2 px vertical stroke
 *   in the column's margin beside it. The stroke is one element that moves
 *   between entries (280 ms, ease-ink, transform only), as the accepted mock
 *   plays it; its first placement is instant. A project's index draws it in
 *   gold, the screen's one gold stroke. A room's index draws it in ink
 *   (`marker="ink"`), since the room's word on the cover already carries
 *   the gold.
 * - `ShellIndexHeading` is an italic heading; given an address it is itself an
 *   entry (the programme's heading opens the programme).
 * - `ShellIndexPiece` is a row of the programme: its number, the title in
 *   Cormorant, the composer under it while the window is tall enough. On a
 *   phone the index is the first page itself and scrolls, so nothing has to
 *   fit: the composer always stands, the piece's duration closes the row, and
 *   a hairline parts the rows, as concept B lays the phone's first page.
 *   The rows share one number column (`ShellIndexPieces` is the grid, each
 *   row a subgrid of it), as wide as its longest label: an encore's word
 *   ("encore" in English) widens it for every row, so the titles keep one
 *   line.
 * - `ShellIndexPlace` is a plain row with an optional count (Próby 9).
 * - `ShellIndexOpener` heads a group with a link to what lies over the sheet
 *   (the programme's `Nuty`, the score stand), in ink, with where it opens
 *   under it and its key on the desk. Never an entry.
 * - `ShellIndexCard` is the one alabaster surface in the column, the next
 *   rehearsal: a link, never an entry, so it never takes the stroke.
 * - `ShellIndexRule` parts one run of places from the next (Biuro's Finanse
 *   from Miejsca and Redakcja).
 *
 * The column is the page's own paper, divided from it by a hairline. Titles
 * wrap balanced and are never cut.
 * @module shared/ui/composites/ShellIndex
 */

import React, { useLayoutEffect, useRef } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

import { cn } from "@/shared/lib/utils";
import { Heading, Text } from "@/shared/ui/primitives/typography";

/** Marks the elements the stroke may stand beside. */
const ENTRY_ATTRIBUTE = "data-index-entry";

/** The stroke's resting height; a placement scales it to the entry. */
const STROKE_BASE_PX = 100;

/** How far into the column's margin the stroke stands from an entry's edge. */
const STROKE_OFFSET_PX = 14;

/** Trimmed from the entry's box at each end, so the stroke spans its text. */
const STROKE_INSET_PX = 3;

interface ShellIndexProps {
  readonly label: string;
  readonly children: React.ReactNode;
  /** `gold` in a project, `ink` in a room; see the file's description. */
  readonly marker?: "gold" | "ink";
  readonly className?: string;
}

/**
 * The index's landmark and its stroke. The stroke is placed after every
 * commit and whenever the index changes size (fonts arriving, a title edited
 * onto two lines), by writing its transform directly, so a placement never
 * renders the index again.
 */
export const ShellIndex = ({ label, children, marker = "gold", className }: ShellIndexProps): React.JSX.Element => {
  const navRef = useRef<HTMLElement>(null);
  const strokeRef = useRef<HTMLSpanElement>(null);
  const hasPlaced = useRef(false);
  // Read so the index commits on every move of the address; the entries'
  // `aria-current` is already written when its layout effect runs.
  useLocation();

  const place = (): void => {
    const nav = navRef.current;
    const stroke = strokeRef.current;
    if (!nav || !stroke) return;
    const entry = nav.querySelector<HTMLElement>(`[${ENTRY_ATTRIBUTE}][aria-current="page"]`);
    if (!entry) {
      stroke.style.opacity = "0";
      hasPlaced.current = false;
      return;
    }
    const box = nav.getBoundingClientRect();
    const rect = entry.getBoundingClientRect();
    const x = rect.left - box.left - STROKE_OFFSET_PX;
    const y = rect.top - box.top + STROKE_INSET_PX;
    const scale = Math.max(rect.height - STROKE_INSET_PX * 2, 1) / STROKE_BASE_PX;
    stroke.style.transition = hasPlaced.current
      ? "transform 280ms var(--ease-ink), opacity 200ms var(--ease-std)"
      : "none";
    stroke.style.transform = `translate(${x}px, ${y}px) scaleY(${scale})`;
    stroke.style.opacity = "1";
    hasPlaced.current = true;
  };
  const placeRef = useRef(place);

  useLayoutEffect(() => {
    placeRef.current = place;
    place();
  });

  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return undefined;
    const observer = new ResizeObserver(() => placeRef.current());
    observer.observe(nav);
    return () => observer.disconnect();
  }, []);

  return (
    <nav ref={navRef} aria-label={label} className={cn("relative flex flex-col", className)}>
      <span
        ref={strokeRef}
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute left-0 top-0 h-25 w-0.5 origin-top opacity-0",
          marker === "gold" ? "bg-ethereal-gold" : "bg-ethereal-ink",
        )}
      />
      {children}
    </nav>
  );
};

interface ShellIndexEntryProps {
  readonly to: string;
  /** Current only at this exact address, not inside it. */
  readonly end?: boolean;
  readonly className?: string;
  readonly children: React.ReactNode | ((state: { readonly isActive: boolean }) => React.ReactNode);
}

export const ShellIndexEntry = ({ to, end, className, children }: ShellIndexEntryProps): React.JSX.Element => (
  <NavLink
    to={to}
    end={end}
    {...{ [ENTRY_ATTRIBUTE]: "" }}
    className={cn("relative block rounded-sm outline-none focus-ring", className)}
  >
    {children}
  </NavLink>
);

const HEADING_CLASS = "text-[19px] italic leading-none text-ethereal-graphite";

/** An italic heading over a group; given `to`, the heading is itself an entry. */
export const ShellIndexHeading = ({
  children,
  to,
  className,
}: {
  readonly children: React.ReactNode;
  readonly to?: string;
  readonly className?: string;
}): React.JSX.Element =>
  to ? (
    <ShellIndexEntry to={to} className={cn("mb-1.5 self-start py-1", className)}>
      {({ isActive }) => (
        <Heading
          as="span"
          size={null}
          weight="medium"
          color="inherit"
          className={cn(HEADING_CLASS, isActive && "text-ethereal-ink")}
        >
          {children}
        </Heading>
      )}
    </ShellIndexEntry>
  ) : (
    <Heading as="h3" size={null} weight="medium" color="inherit" className={cn("mb-1.5 py-1", HEADING_CLASS, className)}>
      {children}
    </Heading>
  );

interface ShellIndexPieceProps {
  /** "1", "2", … or the encore's word. */
  readonly number: string;
  readonly title: string;
  readonly composer?: string;
  /** "3:35", shown on a phone. */
  readonly duration?: string;
  /** The piece's page; a row without one is read, not followed. */
  readonly to?: string;
}

const PieceBody = ({
  number,
  title,
  composer,
  duration,
  isActive,
}: Omit<ShellIndexPieceProps, "to"> & { readonly isActive: boolean }): React.JSX.Element => (
  <span className="col-span-full grid grid-cols-subgrid items-baseline py-1 tall-sheet:py-1.25 max-lg:py-2.5">
    <Text
      as="span"
      size={null}
      weight="medium"
      color="muted"
      className="whitespace-nowrap pr-2.5 text-[12.5px] leading-none tabular-nums"
    >
      {number}
    </Text>
    <Heading
      as="span"
      size={null}
      weight={isActive ? "semibold" : "medium"}
      color="default"
      className="text-[19.5px] leading-[1.2] tracking-normal text-balance lining-nums"
    >
      {title}
    </Heading>
    {duration && (
      <Text
        as="span"
        size={null}
        weight="medium"
        color="muted"
        className="col-start-3 row-start-1 hidden pl-3 text-meta leading-none tabular-nums max-lg:block"
      >
        {duration}
      </Text>
    )}
    {composer && (
      <Text
        as="span"
        size={null}
        color="muted"
        className="col-start-2 hidden text-[12.5px] leading-[1.3] tall-sheet:block max-lg:block max-lg:text-[13.5px]"
      >
        {composer}
      </Text>
    )}
  </span>
);

export const ShellIndexPiece = ({ to, ...body }: ShellIndexPieceProps): React.JSX.Element => (
  <li className="col-span-full grid grid-cols-subgrid max-lg:border-b max-lg:border-hairline">
    {to ? (
      <ShellIndexEntry to={to} className="col-span-full grid grid-cols-subgrid">
        {({ isActive }) => <PieceBody {...body} isActive={isActive} />}
      </ShellIndexEntry>
    ) : (
      <PieceBody {...body} isActive={false} />
    )}
  </li>
);

/** The programme's rows, in the order they are sung. */
export const ShellIndexPieces = ({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <ol aria-label={label} className="mb-5.5 grid grid-cols-[minmax(1.75rem,max-content)_minmax(0,1fr)_auto]">
    {children}
  </ol>
);

interface ShellIndexPlaceProps {
  readonly to: string;
  readonly label: string;
  readonly count?: number;
  /** A word in the count's place, for open work the place holds ("do uzupełnienia"). */
  readonly note?: string;
  /** Current only at this exact address: a section whose siblings live under it. */
  readonly end?: boolean;
}

export const ShellIndexPlace = ({ to, label, count, note, end }: ShellIndexPlaceProps): React.JSX.Element => (
  <ShellIndexEntry to={to} end={end}>
    {({ isActive }) => (
      <span
        className={cn(
          "flex items-baseline justify-between gap-4 py-1.5 transition-colors duration-200",
          isActive ? "text-ethereal-ink" : "text-ethereal-graphite hover:text-ethereal-ink",
        )}
      >
        <Text as="span" size={null} weight={isActive ? "semibold" : "medium"} color="inherit" className="text-sm leading-[1.4]">
          {label}
        </Text>
        {count !== undefined && (
          <Text as="span" size={null} color="muted" className="text-sm leading-[1.4] tabular-nums">
            {count}
          </Text>
        )}
        {note !== undefined && count === undefined && (
          <Text as="span" size={null} color="muted" className="text-sm leading-[1.4]">
            {note}
          </Text>
        )}
      </span>
    )}
  </ShellIndexEntry>
);

interface ShellIndexOpenerProps {
  readonly to: string;
  readonly label: string;
  /** A second line under the label ("Ave verum · s. 3"). */
  readonly line?: string;
  /** The key that opens it from anywhere in the sheet, shown on the desk. */
  readonly keyHint?: string;
}

/**
 * A link at the head of a group that opens something laid over the sheet (the
 * score stand): ink, never an entry, so it never takes the stroke. Its second
 * line says where it will open.
 */
export const ShellIndexOpener = ({ to, label, line, keyHint }: ShellIndexOpenerProps): React.JSX.Element => (
  <Link
    to={to}
    aria-keyshortcuts={keyHint}
    className="group mb-2 flex items-baseline justify-between gap-4 rounded-sm py-1.5 outline-none focus-ring max-lg:border-b max-lg:border-hairline max-lg:py-2.5"
  >
    <span className="min-w-0">
      <Text
        as="span"
        size={null}
        weight="semibold"
        color="default"
        className="block text-sm leading-[1.4] underline-offset-2 group-hover:underline"
      >
        {label}
      </Text>
      {line && (
        <Text as="span" size={null} color="muted" className="block truncate text-[12.5px] leading-[1.3]">
          {line}
        </Text>
      )}
    </span>
    {keyHint && (
      <Text
        as="span"
        size={null}
        weight="medium"
        color="muted"
        aria-hidden="true"
        className="hidden rounded-sm border border-hairline px-1.5 text-[11px] leading-[1.5] lg:block"
      >
        {keyHint}
      </Text>
    )}
  </Link>
);

export const ShellIndexRule = (): React.JSX.Element => (
  <hr className="mb-2.5 mt-4 border-0 border-t border-hairline" />
);

interface ShellIndexCardProps {
  readonly to: string;
  /** What the card is, in sans: "Dziś, próba 3 z 9". */
  readonly label: string;
  /** The fact, in Cormorant: "18:15–21:00". */
  readonly line: string;
  readonly detail?: string;
}

export const ShellIndexCard = ({ to, label, line, detail }: ShellIndexCardProps): React.JSX.Element => (
  <Link
    to={to}
    className="mb-6 block rounded-xl bg-ethereal-alabaster px-4 py-3.25 outline-none transition-colors duration-200 hover:bg-ethereal-parchment focus-ring"
  >
    <Text as="span" size={null} weight="medium" color="muted" className="mb-1.5 block text-xs leading-none">
      {label}
    </Text>
    <Heading as="span" size={null} weight="medium" color="default" className="block text-xl leading-[1.2] tracking-normal lining-nums">
      {line}
    </Heading>
    {detail && (
      <Text as="span" size={null} color="graphite" className="mt-1 block text-meta leading-[1.35]">
        {detail}
      </Text>
    )}
  </Link>
);
