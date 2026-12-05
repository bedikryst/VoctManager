/**
 * @file Switch.tsx
 * @description The panel's on/off control (Radix switch). On is an ink track
 * with an alabaster thumb, off a faint ink track: a switched-on setting is a
 * chosen value, and a chosen value is ink (`.ai/04` § Gold marks two things).
 * `mixed` is a real third state for a switch that governs several settings at
 * once (a notification group whose events were answered one by one): the thumb
 * stands in the middle of a half-ink track, and a click resolves it to on.
 * ARIA's switch has no mixed value, so the caller's label says "partly on".
 * `LockedSwitch` draws a switch that cannot be used yet, without a Radix root,
 * so it takes no focus; its reason belongs in a tooltip or a sentence beside it.
 * @module shared/ui/primitives/Switch
 */

import React from "react";
import * as RadixSwitch from "@radix-ui/react-switch";

import { cn } from "@/shared/lib/utils";

export type SwitchState = "on" | "off" | "mixed";

interface SwitchProps {
  readonly state: SwitchState;
  readonly onToggle: () => void;
  readonly ariaLabel: string;
  readonly disabled?: boolean;
  readonly className?: string;
}

const TRACK_CLASS = "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full";

export const Switch = ({ state, onToggle, ariaLabel, disabled, className }: SwitchProps): React.JSX.Element => (
  <RadixSwitch.Root
    checked={state === "on"}
    onCheckedChange={onToggle}
    aria-label={ariaLabel}
    disabled={disabled}
    data-mixed={state === "mixed" ? "" : undefined}
    className={cn(
      TRACK_CLASS,
      "group/switch cursor-pointer bg-ethereal-ink/15 outline-none transition-colors duration-150 focus-ring",
      "data-[state=checked]:bg-ethereal-ink data-mixed:bg-ethereal-ink/40",
      "disabled:cursor-not-allowed disabled:opacity-40",
      className,
    )}
  >
    <RadixSwitch.Thumb
      className={cn(
        "block h-5 w-5 translate-x-0.5 rounded-full bg-ethereal-alabaster shadow-folio transition-transform duration-150",
        "data-[state=checked]:translate-x-5.5 group-data-mixed/switch:translate-x-3",
      )}
    />
  </RadixSwitch.Root>
);

/** A switch shown but not yet usable: off, dimmed, outside the tab order. */
export const LockedSwitch = ({ className }: { readonly className?: string }): React.JSX.Element => (
  <span aria-hidden="true" className={cn(TRACK_CLASS, "cursor-not-allowed bg-ethereal-parchment opacity-40", className)}>
    <span className="block h-5 w-5 translate-x-0.5 rounded-full bg-ethereal-graphite/40" />
  </span>
);
