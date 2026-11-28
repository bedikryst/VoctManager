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
}

export function SheetTabs<TId extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
  tone = "light",
}: SheetTabsProps<TId>): React.JSX.Element {
  return (
    <div className={cn(underlineTabRowClass(tone), className)}>
      <div role="tablist" aria-label={ariaLabel} className={UNDERLINE_TAB_SCROLLER}>
        {items.map((item) => {
          const isActive = item.id === value;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(item.id)}
              className={underlineTabClass(isActive, tone)}
            >
              <UnderlineTabContent label={item.label} count={item.count} isActive={isActive} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
