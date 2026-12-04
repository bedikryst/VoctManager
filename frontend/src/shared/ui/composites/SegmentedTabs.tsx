/**
 * @file SegmentedTabs.tsx
 * @description The one control for choosing a value among a few: a theme, a
 * density, a parity, a practice mode, a tempo. The chosen segment is a slip of
 * the sheet's paper (`shadow-folio`) on a recessed parchment track, its label
 * ink; on a dark surface (`tone="inverse"`, the stand's sheet) the chosen key
 * takes the other material, ivory on ebony. Tabs that switch what a sheet
 * shows are not a value; they are `SheetTabs` (or `RouteTabs` when they
 * change the address).
 *
 * It is a radio group: one tab stop, the arrow keys (and Home, End) move the
 * choice, and a disabled segment is skipped. The value may be empty (a player
 * before its first mode), and the tab stop is then the first segment that can
 * be chosen. A segment may carry a `description`, what a short label stands
 * for ("Tylko ja": only my voice), read after the label and shown on hover;
 * the visible label stays the accessible name, so a spoken command that says
 * what it sees still finds it. A segment the state forbids stays in place,
 * disabled, with its reason (`disabledReason`) on hover and to a screen reader.
 *
 * Full-width on touch, hugging on desktop. Pass `wrap` when the control lives in
 * a narrow, fixed-width container so segments wrap onto a second row instead of
 * overflowing behind a hidden scrollbar.
 *
 * A control repeated down a list and pressed many times over (the roll call's
 * four states) takes `size="target"`: 44 px segments on a coarse pointer, 36 px
 * under a mouse. A segment may carry a drawn `mark` instead of an icon (the
 * register's shapes, a section's dot), and `phoneLabels="chosen"` keeps a
 * phone's row to the marks alone with the word on the chosen segment only; a
 * `shortLabel` stands for the word on a phone (the roster's `S 3`). Hidden
 * words stay the segments' accessible names.
 * @module shared/ui/composites/SegmentedTabs
 */

import React, { useId, useRef } from "react";
import type { LucideIcon } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { Label } from "@/shared/ui/primitives/typography";

export interface SegmentedTabItem<TId extends string> {
  id: TId;
  label: string;
  Icon?: LucideIcon;
  /** A drawn glyph in the icon's place, for a vocabulary Lucide has no icons for. */
  mark?: React.ReactNode;
  /** The word below `sm` (the roster's `S` for Soprany); `label` stays the accessible name. */
  shortLabel?: string;
  /**
   * How many rows the choice would show. It belongs on the control rather than
   * in a sentence beside it, and nothing else on the surface may restate it.
   */
  count?: number;
  /** What a short label stands for, read after it and shown on hover. */
  description?: string;
  /** Why the segment cannot be chosen now; set, the segment is disabled. */
  disabledReason?: string;
}

interface SegmentedTabsProps<TId extends string> {
  items: readonly SegmentedTabItem<TId>[];
  /** The chosen segment; null while nothing is chosen yet. */
  value: TId | null;
  onChange: (id: TId) => void;
  ariaLabel?: string;
  /** The visible label that names the group, in place of `ariaLabel`. */
  ariaLabelledBy?: string;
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
  /** `inverse` on a dark surface: an ivory key on an ebony track. */
  tone?: "sheet" | "inverse";
  /** Equal segments across the whole width at every width: an instrument's keys. */
  fill?: boolean;
  /** `target`: 44 px segments on touch and 36 px under a mouse, for a control pressed down a list. */
  size?: "default" | "target";
  /** `chosen`: below `sm` a segment shows its word only while chosen. */
  phoneLabels?: "all" | "chosen";
}

const STEP: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function SegmentedTabs<TId extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  ariaLabelledBy,
  className,
  wrap = false,
  iconOnly = false,
  tone = "sheet",
  fill = false,
  size = "default",
  phoneLabels = "all",
}: SegmentedTabsProps<TId>): React.JSX.Element {
  const noteId = useId();
  const segments = useRef(new Map<TId, HTMLButtonElement>());
  const choosable = items.filter((item) => item.disabledReason === undefined);
  const tabStop = choosable.some((item) => item.id === value) ? value : (choosable[0]?.id ?? null);
  const inverse = tone === "inverse";
  // Short labels exist to fit a phone's row, so there the segments close up too.
  const tightOnPhone = items.some((item) => item.shortLabel !== undefined);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, id: TId): void => {
    const index = choosable.findIndex((item) => item.id === id);
    if (index < 0 || choosable.length === 0) return;
    let target: SegmentedTabItem<TId> | undefined;
    if (event.key === "Home") target = choosable[0];
    else if (event.key === "End") target = choosable[choosable.length - 1];
    else if (event.key in STEP) {
      target = choosable[(index + (STEP[event.key] ?? 0) + choosable.length) % choosable.length];
    }
    if (!target) return;
    event.preventDefault();
    segments.current.get(target.id)?.focus();
    if (target.id !== value) onChange(target.id);
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabelledBy ? undefined : ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className={cn(
        "flex w-full max-w-full gap-1 rounded-control p-1",
        inverse ? "bg-ink-on-inverse/8" : "bg-ethereal-parchment shadow-[inset_0_1px_2px_var(--glass-contact)]",
        iconOnly
          ? "inline-flex w-auto"
          : fill
            ? ""
            : wrap
              ? "flex-wrap"
              : "overflow-x-auto no-scrollbar sm:inline-flex sm:w-max",
        className,
      )}
    >
      {items.map(({ id, label, Icon, mark, shortLabel, count, description, disabledReason }, index) => {
        const isActive = value === id;
        const isDisabled = disabledReason !== undefined;
        const note = disabledReason ?? description;
        const noteElementId = note ? `${noteId}-${index}` : undefined;
        const wordOnPhone = phoneLabels === "all" || isActive;
        return (
          <button
            key={id}
            ref={(element) => {
              if (element) segments.current.set(id, element);
              else segments.current.delete(id);
            }}
            type="button"
            role="radio"
            aria-checked={isActive}
            aria-describedby={noteElementId}
            disabled={isDisabled}
            tabIndex={id === tabStop ? 0 : -1}
            onClick={() => {
              if (!isActive) onChange(id);
            }}
            onKeyDown={(event) => handleKeyDown(event, id)}
            aria-label={
              iconOnly ? label : shortLabel ? (count !== undefined ? `${label} ${count}` : label) : undefined
            }
            title={iconOnly ? (note ? `${label}: ${note}` : label) : note}
            className={cn(
              "inline-flex items-center justify-center gap-2 rounded-chip transition-[background-color,color,box-shadow] duration-200 disabled:cursor-not-allowed disabled:opacity-40",
              inverse ? "focus-ring-inverse" : "focus-ring",
              iconOnly
                ? "h-9 w-9 shrink-0 p-0"
                : cn(
                    "px-3.5 py-2",
                    size === "target" && "min-h-11 min-w-11 py-0 fine-pointer:min-h-9 fine-pointer:min-w-9",
                    !wordOnPhone && "max-sm:px-0",
                    tightOnPhone && "max-sm:gap-1.5 max-sm:px-1.5",
                    fill
                      ? "min-w-0 flex-1 basis-0 px-2 text-center"
                      : wrap
                        ? "grow basis-24"
                        : "flex-1 shrink-0 sm:flex-none",
                  ),
              isActive
                ? inverse
                  ? "bg-ink-on-inverse text-surface-inverse"
                  : "bg-ethereal-alabaster text-ethereal-ink shadow-folio"
                : inverse
                  ? "text-ink-on-inverse/75 enabled:hover:text-ink-on-inverse"
                  : "text-ethereal-graphite enabled:hover:text-ethereal-ink",
            )}
          >
            {Icon && <Icon size={iconOnly ? 16 : 14} aria-hidden="true" />}
            {mark}
            {!iconOnly && (
              <Label
                size="sm"
                weight={isActive ? "semibold" : "medium"}
                color="inherit"
                className={wordOnPhone ? undefined : "max-sm:sr-only"}
              >
                {shortLabel ? (
                  <>
                    <span className="max-sm:hidden">{label}</span>
                    <span className="sm:hidden">{shortLabel}</span>
                  </>
                ) : (
                  label
                )}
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
      {/* The notes stand outside the segments, so they describe a segment
          without joining its name; `hidden` text is still read by reference. */}
      {items.some((item) => (item.disabledReason ?? item.description) !== undefined) && (
        <div hidden>
          {items.map((item, index) => {
            const note = item.disabledReason ?? item.description;
            return note ? (
              <span key={item.id} id={`${noteId}-${index}`}>
                {note}
              </span>
            ) : null;
          })}
        </div>
      )}
    </div>
  );
}
