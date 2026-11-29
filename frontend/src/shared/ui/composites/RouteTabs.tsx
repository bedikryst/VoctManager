/**
 * @file RouteTabs.tsx
 * @description The routed switchers. A routed switcher changes the address, so
 * it stays `NavLink`s; `SheetTabs` is the same row for local view state.
 *
 * `underline` (the default): the panel's tab row, drawn by `UnderlineTab`, the
 * current tab in ink over an ink bar, or a gold one where the row is the
 * place's mark (`stroke="place"`). It may also partition one route by a
 * query parameter (the roster's `?sekcja=`). A `NavLink` matches the path
 * alone, so every such tab would read as current; the caller states which one
 * is (`active`). A row wider than its column scrolls in itself: the current
 * tab is brought to the row's middle on every change of address, so its
 * neighbours show on both sides, and an edge that hides tabs fades and
 * carries a chevron (`ScrollRowEdges`). The first placement is instant, since
 * arriving on the last tab should not play a slide across the others.
 *
 * `places`: a vertical set of places in a workspace's side column. The current
 * one is a slip of the sheet's paper (alabaster, `shadow-folio`), so the
 * place and the sheet it opened read as one material.
 *
 * An item may carry a `count`: the section's own size, said once, on the tab.
 * @module shared/ui/composites/RouteTabs
 */

import React, { useLayoutEffect, useRef } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";

import { cn } from "@/shared/lib/utils";
import { Text } from "@/shared/ui/primitives/typography";
import { EdgeChevron, edgeMaskClass, useScrollRowEdges } from "./ScrollRowEdges";
import {
  UNDERLINE_TAB_SCROLLER,
  UnderlineTabContent,
  type UnderlineTabStroke,
  underlineTabClass,
  underlineTabRowClass,
} from "./UnderlineTab";

export interface RouteTabItem {
  readonly to: string;
  readonly label: string;
  /** Drawn by `places`; a tab in the underline row is words alone. */
  readonly icon?: React.ReactNode;
  /** Active only on the exact path — for an index route. */
  readonly end?: boolean;
  readonly count?: number;
  /**
   * `underline` only: whether this tab is current, for tabs whose addresses
   * differ only in their query. Omitted, the path decides.
   */
  readonly active?: boolean;
  /** `underline` only: the label below `md`, the full one kept as the name. */
  readonly shortLabel?: string;
  /** `underline` only: a section's dot before the label (the roster). */
  readonly mark?: React.ReactNode;
}

export interface RouteTabsProps {
  readonly items: readonly RouteTabItem[];
  readonly ariaLabel: string;
  readonly variant?: "underline" | "places";
  /** `underline` only: which bar marks the current tab (`UnderlineTab`). */
  readonly stroke?: UnderlineTabStroke;
  readonly className?: string;
}

const UnderlineTabs = ({
  items,
  ariaLabel,
  stroke,
  className,
}: Omit<RouteTabsProps, "variant">): React.JSX.Element => {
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
      <div className="relative">
        {hidden.start && <EdgeChevron side="start" onPress={() => scrollPage(-1)} />}
        {hidden.end && <EdgeChevron side="end" onPress={() => scrollPage(1)} />}
        <div ref={rowRef} className={cn(UNDERLINE_TAB_SCROLLER, "relative", edgeMaskClass(hidden))}>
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
                    stroke={stroke}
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
                  stroke={stroke}
                />
              </Link>
            ),
          )}
        </div>
      </div>
    </nav>
  );
};

const PlacesTabs = ({
  items,
  ariaLabel,
  className,
}: Omit<RouteTabsProps, "variant">): React.JSX.Element => (
  <nav aria-label={ariaLabel} aria-orientation="vertical" className={cn("flex flex-col", className)}>
    {items.map((item) => (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        className={({ isActive }) =>
          cn(
            "flex min-h-11 w-full items-center gap-2.5 px-3 transition-colors duration-200 focus-ring-inset",
            isActive
              ? "bg-ethereal-alabaster text-ethereal-ink shadow-folio"
              : "text-ethereal-graphite hover:text-ethereal-ink",
          )
        }
      >
        {({ isActive }) => (
          <>
            {item.icon && (
              <span className="shrink-0" aria-hidden="true">
                {item.icon}
              </span>
            )}
            <Text
              as="span"
              size="base"
              weight={isActive ? "medium" : "normal"}
              color="inherit"
              className="min-w-0 flex-1 truncate"
            >
              {item.label}
            </Text>
            {item.count !== undefined && (
              <Text
                as="span"
                size="sm"
                weight="semibold"
                color="inherit"
                className="shrink-0 rounded-chip bg-ethereal-ink/6 px-1.5 tabular-nums"
              >
                {item.count}
              </Text>
            )}
          </>
        )}
      </NavLink>
    ))}
  </nav>
);

export const RouteTabs = ({
  variant = "underline",
  ...props
}: RouteTabsProps): React.JSX.Element =>
  variant === "places" ? <PlacesTabs {...props} /> : <UnderlineTabs {...props} />;

RouteTabs.displayName = "RouteTabs";
