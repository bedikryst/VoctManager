/**
 * @file ChoirSystem.tsx
 * @description The choir as a system (`.ai/04` § Inside the sheet): one
 * bracket over the sections, as over the staves of a score, and a row per
 * section with its name, its measure, its figure and what stands behind the
 * figure. The frame only: the caller passes each row's measure and tone, so an
 * evening's "Kto przyjdzie" draws a mark per summoned seat in the section's
 * hue, an attendance page a bar on the attendance scale, and Obsada a bar of
 * the confirmed and the unanswered, an empty section's act in its row.
 *
 * On the desk a row is one line; on a phone the name, the measure and the
 * figure stand on one line and the note, where it shows there, under them.
 * @module shared/ui/composites/ChoirSystem
 */

import React from "react";

import { cn } from "@/shared/lib/utils";
import { Caption, Metric, Text } from "@/shared/ui/primitives/typography";

export interface ChoirSystemRow {
  readonly key: string;
  readonly name: string;
  /** A bar (`ChoirSystemBar`) or a run of marks (`ChoirSystemMarks`); none for an empty section. */
  readonly measure?: React.ReactNode;
  /** The figure, large ("9", "88 %"). */
  readonly figure?: string;
  /** Beside the figure, small ("z 10"). */
  readonly of?: string;
  /** The figure's ink, for a rate read as low. */
  readonly figureClassName?: string;
  /** What stands behind the figure. */
  readonly note?: string;
  /** The note shows on a phone too; by default it waits for the desk. */
  readonly noteOnPhone?: boolean;
  /**
   * An empty section's act, after its figure ("Dodaj sopran", dashed). A row
   * with an act and no measure leaves the measure's cell out, so on a phone
   * the figure and the act share the name's line.
   */
  readonly action?: React.ReactNode;
}

/** The bracket's stroke with its two hooks. */
const BRACKET =
  "relative w-1 shrink-0 bg-ethereal-ink before:absolute before:left-0 before:top-0 before:h-0.5 before:w-3 before:bg-ethereal-ink after:absolute after:bottom-0 after:left-0 after:h-0.5 after:w-3 after:bg-ethereal-ink";

export const ChoirSystem = ({
  rows,
  className,
}: {
  readonly rows: readonly ChoirSystemRow[];
  readonly className?: string;
}): React.JSX.Element => (
  <div className={cn("flex gap-4", className)}>
    <span aria-hidden="true" className={BRACKET} />
    <ul className="flex min-w-0 flex-1 flex-col gap-2 py-1.5">
      {rows.map((row) => (
        <li
          key={row.key}
          className="grid min-h-7 grid-cols-[5rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 md:flex md:min-h-8.5 md:gap-4.5"
        >
          {/* The name column holds the longest section name on the desk
              (`Instrumentaliści`). A phone cannot spare that width from the
              measure, so a long name breaks there, hyphenated in the page's
              language, instead of running under its bar. */}
          <Text as="span" size="base" weight="medium" className="min-w-0 hyphens-auto wrap-break-word md:w-36 md:shrink-0">
            {row.name}
          </Text>
          {(row.measure !== undefined || row.action === undefined) && (
            <span className="min-w-0 md:shrink-0">{row.measure}</span>
          )}
          <span className="flex items-baseline gap-1.5 md:shrink-0">
            {row.figure && (
              <Metric size="2xl" className={cn("leading-none md:text-3xl", row.figureClassName)}>
                {row.figure}
              </Metric>
            )}
            {row.of && (
              <Caption color="muted" className="tabular-nums">
                {row.of}
              </Caption>
            )}
          </span>
          {row.action !== undefined && <span className="justify-self-end md:shrink-0">{row.action}</span>}
          {row.note && (
            <Caption
              color="muted"
              className={cn("col-span-3 min-w-0 md:col-span-1", !row.noteOnPhone && "hidden md:block")}
            >
              {row.note}
            </Caption>
          )}
        </li>
      ))}
    </ul>
  </div>
);

/** A rate on a 0–100 scale, its fill in the caller's tone. */
export const ChoirSystemBar = ({
  value,
  toneClassName,
}: {
  readonly value: number | null;
  readonly toneClassName: string;
}): React.JSX.Element => (
  <span className="block h-2 rounded-full bg-ethereal-ink/7 md:w-80">
    <span className={cn("block h-2 rounded-full", toneClassName)} style={{ width: `${value ?? 0}%` }} />
  </span>
);

export interface ChoirSystemMark {
  readonly id: string;
  /** Named on hover: whose mark it is. */
  readonly title: string;
  /** The mark's fill or outline, in the section's tone. */
  readonly className: string;
}

/** One mark per seat, the run's ends rounded; the whole run is one image to assistive tech. */
export const ChoirSystemMarks = ({
  marks,
  label,
}: {
  readonly marks: readonly ChoirSystemMark[];
  readonly label: string;
}): React.JSX.Element => (
  <span className="flex shrink-0 gap-0.5" role="img" aria-label={label}>
    {marks.map((mark) => (
      <span
        key={mark.id}
        title={mark.title}
        className={cn("block h-2 w-4.5 first:rounded-l-full last:rounded-r-full md:w-6", mark.className)}
      />
    ))}
  </span>
);
