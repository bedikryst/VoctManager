/**
 * @file AgendaDate.tsx
 * @description The date column of a list that runs down the calendar
 * (Kalendarz, a project's axis): the day of the month in Cormorant over the
 * weekday in the sans.
 *
 * A concert's date lies on the cover's material (`folder`, `folder-ink`,
 * `folder-quiet`): the black folder is the shell's sign for a project, and the
 * concert is the day the project leads to, so a month's concerts read from the
 * date column alone. The tile pulls into the row's margin by its own padding,
 * so its figures keep the column's line. Never a hue: every hue in the panel
 * already means a section, the primary action or an alarm (`.ai/04` § Inside
 * the sheet).
 * @module shared/ui/composites/AgendaDate
 */
import React from "react";

import { cn } from "@/shared/lib/utils";

interface AgendaDateProps {
  /** The day of the month, as it is printed ("2", "31"). */
  readonly day: string;
  /** The weekday, long on the desk and short on a phone ("środa", "śr."). */
  readonly weekday: string;
  /** The weekday's short form for a phone; omitted, `weekday` serves both. */
  readonly weekdayShort?: string;
  /** A concert's date: the tile on the cover's material. */
  readonly concert?: boolean;
  readonly className?: string;
}

export const AgendaDate = ({
  day,
  weekday,
  weekdayShort,
  concert = false,
  className,
}: AgendaDateProps): React.JSX.Element => (
  <span
    className={cn(
      "flex flex-col",
      concert &&
        "-ml-2 w-max min-w-12.5 rounded-control bg-folder px-2 pb-2 pt-1.75 md:-ml-3 md:min-w-15 md:px-3 md:pb-2.5 md:pt-2.25",
      className,
    )}
  >
    <span
      className={cn(
        "font-serif text-3xl font-medium leading-none lining-nums tabular-nums",
        concert ? "text-folder-ink" : "text-ethereal-ink",
      )}
    >
      {day}
    </span>
    <span
      className={cn(
        "mt-1 text-xs leading-tight",
        concert ? "text-folder-quiet" : "text-ethereal-graphite",
      )}
    >
      {weekdayShort ? (
        <>
          <span className="md:hidden">{weekdayShort}</span>
          <span className="hidden md:inline">{weekday}</span>
        </>
      ) : (
        weekday
      )}
    </span>
  </span>
);
