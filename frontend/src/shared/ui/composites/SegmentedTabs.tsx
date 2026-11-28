/**
 * @file SegmentedTabs.tsx
 * @description The one control for choosing a value among a few: a theme, a
 * density, a parity, a tri-state. The chosen segment is a slip of the sheet's
 * paper (`shadow-folio`) on a recessed parchment track, its label ink, the
 * same material that marks the current place in the rail. Tabs that switch
 * what a sheet shows are not a value; they are `SheetTabs` (or `RouteTabs`
 * when they change the address).
 *
 * Full-width on touch, hugging on desktop. Pass `wrap` when the control lives in
 * a narrow, fixed-width container so segments wrap onto a second row instead of
 * overflowing behind a hidden scrollbar.
 * @module shared/ui/composites/SegmentedTabs
 */

import React from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { Label } from "@/shared/ui/primitives/typography";

export interface SegmentedTabItem<TId extends string> {
  id: TId;
  label: string;
  Icon?: LucideIcon;
  /**
   * How many rows the choice would show. It belongs on the control rather than
   * in a sentence beside it, and nothing else on the surface may restate it.
   */
  count?: number;
}

interface SegmentedTabsProps<TId extends string> {
  items: readonly SegmentedTabItem<TId>[];
  value: TId;
  onChange: (id: TId) => void;
  ariaLabel?: string;
  className?: string;
  /** Wrap segments onto a second row in narrow containers instead of h-scrolling. */
  wrap?: boolean;
  /**
   * Square 36px segments carrying the icon alone; `label` becomes the accessible
   * name and the tooltip. Reserved for a two-or-three-state *density* toggle
   * (grid ↔ list) sitting inside a toolbar row, where a spelled-out label would
   * push the search field off a phone.
   */
  iconOnly?: boolean;
}

export function SegmentedTabs<TId extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
  wrap = false,
  iconOnly = false,
}: SegmentedTabsProps<TId>): React.JSX.Element {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        "flex w-full max-w-full gap-1 rounded-control bg-ethereal-parchment p-1 shadow-[inset_0_1px_2px_var(--glass-contact)]",
        iconOnly
          ? "inline-flex w-auto"
          : wrap
            ? "flex-wrap"
            : "overflow-x-auto no-scrollbar sm:inline-flex sm:w-max",
        className,
      )}
    >
      {items.map(({ id, label, Icon, count }) => {
        const isActive = value === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={isActive}
            onClick={() => onChange(id)}
            aria-label={iconOnly ? label : undefined}
            title={iconOnly ? label : undefined}
            className={cn(
              "inline-flex items-center justify-center gap-2 rounded-chip transition-[background-color,color,box-shadow] duration-200 focus-ring",
              iconOnly
                ? "h-9 w-9 shrink-0 p-0"
                : cn("px-3.5 py-2", wrap ? "grow basis-24" : "flex-1 shrink-0 sm:flex-none"),
              isActive
                ? "bg-ethereal-alabaster text-ethereal-ink shadow-folio"
                : "text-ethereal-graphite hover:text-ethereal-ink",
            )}
          >
            {Icon && <Icon size={iconOnly ? 16 : 14} aria-hidden="true" />}
            {!iconOnly && (
              <Label size="sm" weight={isActive ? "semibold" : "medium"} color="inherit">
                {label}
              </Label>
            )}
            {!iconOnly && count !== undefined && (
              <Label size="sm" color="inherit" className="tabular-nums opacity-60">
                {count}
              </Label>
            )}
          </button>
        );
      })}
    </div>
  );
}
