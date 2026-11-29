/**
 * @file UnderlineTab.tsx
 * @description The look every tab row shares, routed (`RouteTabs`) or not
 * (`SheetTabs`): sentence-case labels at reading size on a hairline, the
 * current one in ink at weight 600 over a 2 px bar. A screen carries one gold
 * stroke, on the current place (a room's word on the cover, a project's
 * index), so a row of tabs inside the sheet marks its current view in ink;
 * only a row that IS the place's mark takes gold (`stroke="place"`). The bar
 * is never the only signal: the label is also ink and heavier. A tab may
 * carry a mark before its label (only the roster's section dot) and a shorter
 * label for a phone (S, A, T, B), so a row of five fits one line at 390 px.
 *
 * Each row mounts its own tabs, so there is no instance for a marker to slide
 * across: the current tab draws its own bar. The labels start on the column's
 * edge: the row is pulled out by the tabs' padding, which also keeps a focus
 * ring from being clipped by the scroller.
 * @module shared/ui/composites/UnderlineTab
 */

import React from "react";

import { cn } from "@/shared/lib/utils";
import { Text } from "@/shared/ui/primitives/typography";

/**
 * `light` is the desk and the sheet; `dark` is a surface that is dark in both
 * themes (the concert card), where the labels take the island's ink.
 */
export type UnderlineTabTone = "light" | "dark";

/**
 * `view` (the default): the current view of a sheet, in ink. `place`: the
 * row that marks where on the panel the reader is, in gold, the screen's one.
 */
export type UnderlineTabStroke = "view" | "place";

/** The row: a hairline under tabs that scroll in themselves when they overflow. */
export const underlineTabRowClass = (tone: UnderlineTabTone = "light"): string =>
  cn("min-w-0 border-b", tone === "dark" ? "border-line-on-inverse" : "border-hairline");

/** The scroller inside the row, pulled out so the first label sits on the edge. */
export const UNDERLINE_TAB_SCROLLER = "no-scrollbar -mx-2 flex gap-1 overflow-x-auto";

export const underlineTabClass = (
  isActive: boolean,
  tone: UnderlineTabTone = "light",
): string =>
  cn(
    "relative flex min-h-11 shrink-0 items-center gap-1.5 rounded-control px-2 transition-colors duration-200 focus-ring-inset",
    tone === "dark"
      ? isActive
        ? "text-ink-on-inverse"
        : "text-ink-on-inverse/70 hover:text-ink-on-inverse"
      : isActive
        ? "text-ethereal-ink"
        : "text-ethereal-graphite hover:text-ethereal-ink",
  );

interface UnderlineTabContentProps {
  readonly label: string;
  /**
   * The label below `md`, where a row of full words would not fit (the
   * roster's sections as S, A, T, B). The full label stays the accessible name.
   */
  readonly shortLabel?: string;
  /** A small mark before the label: only a section's dot on the roster. */
  readonly mark?: React.ReactNode;
  readonly count?: number;
  readonly isActive: boolean;
  readonly stroke?: UnderlineTabStroke;
}

/** The label stacked over an invisible copy at the current weight, so a tab
 *  keeps its width when it becomes current and the row never shifts. */
const TabLabel = ({
  text,
  isActive,
  className,
}: {
  readonly text: string;
  readonly isActive: boolean;
  readonly className?: string;
}): React.JSX.Element => (
  <Text as="span" size="base" color="inherit" className={cn("inline-grid whitespace-nowrap", className)}>
    <Text
      as="span"
      size="base"
      weight={isActive ? "semibold" : "medium"}
      color="inherit"
      className="col-start-1 row-start-1"
    >
      {text}
    </Text>
    <Text
      as="span"
      size="base"
      weight="semibold"
      color="inherit"
      aria-hidden="true"
      className="invisible col-start-1 row-start-1"
    >
      {text}
    </Text>
  </Text>
);

export const UnderlineTabContent = ({
  label,
  shortLabel,
  mark,
  count,
  isActive,
  stroke = "view",
}: UnderlineTabContentProps): React.JSX.Element => (
  <>
    {mark}
    {shortLabel === undefined ? (
      <TabLabel text={label} isActive={isActive} />
    ) : (
      <>
        <TabLabel text={label} isActive={isActive} className="max-md:hidden" />
        <span aria-hidden="true" className="md:hidden">
          <TabLabel text={shortLabel} isActive={isActive} />
        </span>
        <span className="sr-only md:hidden">{label}</span>
      </>
    )}
    {count !== undefined && (
      <Text as="span" size="sm" color="inherit" className="tabular-nums opacity-60">
        {count}
      </Text>
    )}
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-x-2 bottom-0 h-0.5 transition-opacity duration-200",
        stroke === "place" ? "bg-ethereal-gold" : "bg-ethereal-ink",
        isActive ? "opacity-100" : "opacity-0",
      )}
    />
  </>
);
