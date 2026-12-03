/**
 * @file SheetTabs.tsx
 * @description Tabs that switch what a sheet shows without changing the
 * address: a hub's sections, a page's views, an inspector's panes, a list's
 * partitions. The same row as `RouteTabs` (`UnderlineTab`), on buttons with
 * the tablist roles. A choice of value is `SegmentedTabs`; a switch that
 * changes the address is `RouteTabs`.
 * @module shared/ui/composites/SheetTabs
 */

import React from "react";

import { cn } from "@/shared/lib/utils";
import {
  UNDERLINE_TAB_SCROLLER,
  UnderlineTabContent,
  underlineTabClass,
  underlineTabRowClass,
  type UnderlineTabTone,
} from "./UnderlineTab";

export interface SheetTabItem<TId extends string> {
  readonly id: TId;
  readonly label: string;
  /** The section's own size, said once, on the tab. */
  readonly count?: number;
}

interface SheetTabsProps<TId extends string> {
  readonly items: readonly SheetTabItem<TId>[];
  readonly value: TId;
  readonly onChange: (id: TId) => void;
  readonly ariaLabel: string;
  readonly className?: string;
  readonly tone?: UnderlineTabTone;
  /**
   * Tabs set 6 px in instead of 8 px, for a row in a column narrower than
   * its words (Wiadomości's four filters with their figures in 304 px).
   */
  readonly dense?: boolean;
}

export function SheetTabs<TId extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
  tone = "light",
  dense = false,
}: SheetTabsProps<TId>): React.JSX.Element {
  return (
    <div className={cn(underlineTabRowClass(tone), className)}>
      <div role="tablist" aria-label={ariaLabel} className={cn(UNDERLINE_TAB_SCROLLER, dense && "-mx-1.5 gap-0.5")}>
        {items.map((item) => {
          const isActive = item.id === value;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(item.id)}
              className={cn(underlineTabClass(isActive, tone), dense && "px-1.5")}
            >
              <UnderlineTabContent label={item.label} count={item.count} isActive={isActive} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
