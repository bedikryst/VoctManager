/**
 * @file RouteTabs.tsx
 * @description The routed switcher. A routed switcher changes the address, so
 * it stays `NavLink`s; `SheetTabs` is the same row for local view state.
 *
 * The panel's tab row, drawn by `UnderlineTab`, the current tab in ink over an
 * ink bar. A room's views (`PageHeader room`) and a section's views in a
 * project's sheet are this row. It may also partition one route by a
 * query parameter (the roster's `?sekcja=`). A `NavLink` matches the path
 * alone, so every such tab would read as current; the caller states which one
 * is (`active`). A row wider than its column scrolls in itself: the current
 * tab is brought to the row's middle on every change of address, so its
 * neighbours show on both sides, and an edge that hides tabs fades and
 * carries a chevron (`ScrollRowEdges`). The first placement is instant, since
 * arriving on the last tab should not play a slide across the others.
 *
 * An item may carry a `count`: the section's own size, said once, on the tab.
 * @module shared/ui/composites/RouteTabs
 */

import React, { useLayoutEffect, useRef } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

import { cn } from "@/shared/lib/utils";
import { EdgeChevron, edgeMaskClass, useScrollRowEdges } from "./ScrollRowEdges";
import {
  UNDERLINE_TAB_SCROLLER,
  UnderlineTabContent,
  underlineTabClass,
  underlineTabRowClass,
} from "./UnderlineTab";

export interface RouteTabItem {
  readonly to: string;
  readonly label: string;
  /** Active only on the exact path — for an index route. */
  readonly end?: boolean;
  readonly count?: number;
  /**
   * Whether this tab is current, for tabs whose addresses differ only in
   * their query. Omitted, the path decides.
   */
  readonly active?: boolean;
  /** The label below `md`, the full one kept as the name. */
  readonly shortLabel?: string;
  /** A section's dot before the label (the roster). */
  readonly mark?: React.ReactNode;
}

export interface RouteTabsProps {
  readonly items: readonly RouteTabItem[];
  readonly ariaLabel: string;
  readonly className?: string;
}

export const RouteTabs = ({ items, ariaLabel, className }: RouteTabsProps): React.JSX.Element => {
  const { pathname, search } = useLocation();
  const rowRef = useRef<HTMLDivElement>(null);
  const hasPlaced = useRef(false);
  const itemsKey = items.map((item) => `${item.to}\u0000${item.label}\u0000${item.count ?? ""}`).join("\u0001");

  // Sideways only: scrollIntoView would also move the page under the row.
  useLayoutEffect(() => {
    const row = rowRef.current;
    const current = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !current) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollTo({
      left: current.offsetLeft - (row.clientWidth - current.offsetWidth) / 2,
      behavior: hasPlaced.current && !reduce ? "smooth" : "auto",
    });
    hasPlaced.current = true;
  }, [pathname, search, itemsKey]);

  const { hidden, scrollPage } = useScrollRowEdges(rowRef, `${pathname}${search}\u0002${itemsKey}`);

  return (
    <nav aria-label={ariaLabel} className={cn(underlineTabRowClass(), className)}>
      {/* The scroller's bleed moves to the box the chevrons are placed in, so a
          chevron stands at the row's visible edge, over the faded label, and no
          label shows past it. */}
      <div className="relative -mx-2">
        {hidden.start && <EdgeChevron side="start" onPress={() => scrollPage(-1)} />}
        {hidden.end && <EdgeChevron side="end" onPress={() => scrollPage(1)} />}
        <div ref={rowRef} className={cn(UNDERLINE_TAB_SCROLLER, "relative mx-0", edgeMaskClass(hidden))}>
          {items.map((item) =>
            item.active === undefined ? (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => underlineTabClass(isActive)}
              >
                {({ isActive }) => (
                  <UnderlineTabContent
                    label={item.label}
                    shortLabel={item.shortLabel}
                    mark={item.mark}
                    count={item.count}
                    isActive={isActive}
                  />
                )}
              </NavLink>
            ) : (
              <Link
                key={item.to}
                to={item.to}
                aria-current={item.active ? "page" : undefined}
                className={underlineTabClass(item.active)}
              >
                <UnderlineTabContent
                  label={item.label}
                  shortLabel={item.shortLabel}
                  mark={item.mark}
                  count={item.count}
                  isActive={item.active}
                />
              </Link>
            ),
          )}
        </div>
      </div>
    </nav>
  );
};

RouteTabs.displayName = "RouteTabs";
