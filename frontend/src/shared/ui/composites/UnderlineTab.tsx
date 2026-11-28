/**
 * @file UnderlineTab.tsx
 * @description The look every tab row shares, routed (`RouteTabs`) or not
 * (`SheetTabs`): sentence-case labels at reading size on a hairline, the
 * current one in ink at weight 600 over a 2 px gold bar. Gold marks two things
 * in the panel, the primary action and the current tab, so the eye finds at
 * once where it is on the sheet. The bar is never the only signal: the label
 * is also ink and heavier, since gold on the desk is about 1.7:1.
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
  readonly count?: number;
  readonly isActive: boolean;
}

export const UnderlineTabContent = ({
  label,
  count,
  isActive,
}: UnderlineTabContentProps): React.JSX.Element => (
  <>
    {/* The label is stacked over an invisible copy at the current weight, so
        a tab keeps its width when it becomes current and the row never shifts. */}
    <Text as="span" size="base" color="inherit" className="inline-grid whitespace-nowrap">
      <Text
        as="span"
        size="base"
        weight={isActive ? "semibold" : "medium"}
        color="inherit"
        className="col-start-1 row-start-1"
      >
        {label}
      </Text>
      <Text
        as="span"
        size="base"
        weight="semibold"
        color="inherit"
        aria-hidden="true"
        className="invisible col-start-1 row-start-1"
      >
        {label}
      </Text>
    </Text>
    {count !== undefined && (
      <Text as="span" size="sm" color="inherit" className="tabular-nums opacity-60">
        {count}
      </Text>
    )}
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-x-2 bottom-0 h-0.5 bg-ethereal-gold transition-opacity duration-200",
        isActive ? "opacity-100" : "opacity-0",
      )}
    />
  </>
);
