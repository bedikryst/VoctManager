/**
 * @file RegisterMark.tsx
 * @description One mark of the attendance register (`.ai/04` § Inside the
 * sheet, "Attendance reads as a register"), drawn from its cell's foot. The
 * marks spend no hue: present a warm neutral bar, late the same bar cut short
 * at the top (an arrival after the start), excused hollow, absent ink, a seat
 * nobody entered a dot, an evening that did not call the singer a rule. The
 * season's register, a project's Frekwencja, its slip and the evening's roll
 * all draw their states with it, so a state looks the same wherever it is
 * written or read.
 * @module features/rehearsals/components/RegisterMark
 */

import React from "react";

import { cn } from "@/shared/lib/utils";
import type { AttendanceStatus } from "@/shared/types";

/** A seat's state; `status: null` is a seat nobody entered. */
export interface RegisterMarkState {
  readonly status: AttendanceStatus | null;
}

/** The cell's width and the bar's, set by whoever lays the marks out. */
export interface RegisterMarkDensity {
  readonly cell: string;
  readonly bar: string;
}

/** The legend's size: what a slip, a legend and the roll's states draw. */
export const LEGEND_MARK_DENSITY: RegisterMarkDensity = { cell: "w-4", bar: "w-2.75" };

interface RegisterMarkProps {
  /** Null: the evening did not call the singer. */
  readonly mark: RegisterMarkState | null;
  readonly density: RegisterMarkDensity;
}

export const RegisterMark = ({ mark, density }: RegisterMarkProps): React.JSX.Element => {
  const shape =
    mark === null
      ? cn("h-px bg-ethereal-ink/25", density.bar)
      : mark.status === null
        ? "mb-2 size-1 rounded-full bg-ethereal-graphite/70"
        : mark.status === "ABSENT"
          ? cn("h-5 rounded-xs bg-ethereal-ink", density.bar)
          : mark.status === "EXCUSED"
            ? cn("h-5 rounded-xs border-2 border-ethereal-incense/70", density.bar)
            : mark.status === "LATE"
              ? cn("h-2.75 rounded-xs bg-ethereal-incense/50", density.bar)
              : cn("h-5 rounded-xs bg-ethereal-incense/50", density.bar);
  return (
    <span aria-hidden="true" className={cn("flex h-5 shrink-0 items-end justify-center", density.cell)}>
      <span className={cn("block", shape)} />
    </span>
  );
};
