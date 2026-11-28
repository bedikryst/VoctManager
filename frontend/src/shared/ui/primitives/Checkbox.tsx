/**
 * @file Checkbox.tsx
 * @description Themed checkbox primitive. Wraps a visually-hidden native
 * `<input type="checkbox">` (for keyboard + a11y) with a custom visual box
 * that follows Ethereal tokens — an ink fill when checked, a hairline box
 * when not. Pointer cursor by default; supports indeterminate state.
 *
 * Use this anywhere bulk-select or boolean form fields are needed in the
 * panel UI. Native checkboxes render OS-default white squares that break
 * the design system.
 * @module shared/ui/primitives/Checkbox
 */

import React, { forwardRef, useEffect, useRef } from "react";
import { Check, Minus } from "lucide-react";

import { cn } from "@/shared/lib/utils";

type Size = "sm" | "md";

export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "size" | "type"> {
  /** Use `indeterminate` to render a `−` marker (e.g. partial parent selection). */
  readonly indeterminate?: boolean;
  readonly size?: Size;
}

const sizeClasses: Record<Size, string> = {
  // One control, one corner. `sm` was on stock `rounded` (4px) and `md` on
  // the chip token, so the same checkbox had two shapes depending on size.
  sm: "h-4 w-4 rounded-chip",
  md: "h-5 w-5 rounded-chip",
};

const iconSize: Record<Size, number> = {
  sm: 11,
  md: 13,
};

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  function Checkbox(
    {
      checked,
      indeterminate = false,
      disabled = false,
      size = "sm",
      className,
      onChange,
      ...inputProps
    },
    forwardedRef,
  ) {
    const innerRef = useRef<HTMLInputElement | null>(null);

    // Native indeterminate state can only be set via JS, not HTML attribute.
    useEffect(() => {
      if (innerRef.current) {
        innerRef.current.indeterminate = indeterminate;
      }
    }, [indeterminate]);

    const setRef = (node: HTMLInputElement | null) => {
      innerRef.current = node;
      if (typeof forwardedRef === "function") forwardedRef(node);
      else if (forwardedRef)
        (
          forwardedRef as React.MutableRefObject<HTMLInputElement | null>
        ).current = node;
    };

    const isChecked = Boolean(checked) || indeterminate;

    return (
      <span
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center transition-colors",
          sizeClasses[size],
          disabled
            ? "cursor-not-allowed opacity-40"
            : "cursor-pointer",
          // A chosen value is ink: gold marks only the primary action and the
          // current tab. The tick takes the light rung, which flips with the
          // fill, so it holds its contrast in both themes.
          isChecked
            ? "border-2 border-ethereal-ink bg-ethereal-ink text-ethereal-alabaster"
            : "border border-ethereal-graphite/60 bg-ethereal-alabaster hover:border-ethereal-ink",
          className,
        )}
      >
        <input
          ref={setRef}
          type="checkbox"
          checked={Boolean(checked)}
          disabled={disabled}
          onChange={onChange}
          // `peer` is load-bearing: the focus ring below is a later sibling and
          // reads this element's focus state through it.
          // The cursor over it is the panel's rule for checkboxes (panel.css):
          // this input covers the box, so a class on the wrapper never shows.
          className="peer absolute inset-0 appearance-none opacity-0 focus-visible:outline-none"
          {...inputProps}
        />
        {indeterminate ? (
          <Minus
            size={iconSize[size]}
            strokeWidth={3}
            aria-hidden="true"
            className="pointer-events-none"
          />
        ) : isChecked ? (
          <Check
            size={iconSize[size]}
            strokeWidth={3}
            aria-hidden="true"
            className="pointer-events-none"
          />
        ) : null}
        {/* Focus ring rendered via sibling so it tracks input focus, not the wrapper hover */}
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute -inset-1 rounded-control ring-2 ring-ethereal-ink opacity-0 transition-opacity",
            "peer-focus-visible:opacity-100",
          )}
        />
      </span>
    );
  },
);
