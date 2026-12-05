/**
 * @file AgendaRow.tsx
 * @description One evening in a list of dates: Kalendarz's, which runs down
 * the calendar from the next date, and a project's Terminy, which runs to its
 * concert. The kind leads the row (`.ai/04` § Inside the sheet): a
 * concert heads with its title in Cormorant and its date on the cover's
 * material (`AgendaDate concert`); a rehearsal heads with what the evening is,
 * in the sans, its project in the byline. Rows are parted by hairlines, with
 * no card around any of them.
 *
 * On the desk the row is four columns: the date, the hours, the title over its
 * byline, the place. The place is a fact column under the panel's width rule:
 * it shares the slack with the title, a share for each 1.6 the title takes,
 * so at any width it follows the title instead of waiting at the row's far
 * end. Exceptions stand as chips under the byline, so the
 * columns keep one line down the page. On a phone the hours and the place
 * join the byline. A manager's row adds a fifth column, `aside`, for its
 * exceptions and a past evening's figure (under the byline on a phone), and a
 * menu (`⋯`) after the row's target, since nothing interactive may stand
 * inside it.
 *
 * The whole row is one target: a link to the evening's page, or a button that
 * opens the concert's sheet. Inside an artist preview it opens nothing.
 * Hover tones the whole row, menu included, as a band reaching past the
 * column (`RecordRow`'s flush band): wide enough that a concert's tile, which
 * pulls 12 px into the margin, still sits inside it with room on both sides.
 * @module shared/ui/composites/AgendaRow
 */
import React from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { cn } from "@/shared/lib/utils";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { AgendaDate } from "@/shared/ui/composites/AgendaDate";
import { Heading, Text } from "@/shared/ui/primitives/typography";

interface AgendaRowProps {
  readonly date: Date;
  readonly timeZone?: string;
  readonly kind: "concert" | "rehearsal";
  /** The row's head: a concert's title, or what a rehearsal's evening is. */
  readonly title: string;
  /** The hours on the desk's own column ("18:30–21:00", "19:00"). */
  readonly time: string;
  /** The byline under the title on the desk. */
  readonly byline: string;
  /** The byline on a phone, which also carries the hours and the place. */
  readonly bylinePhone: string;
  readonly place: string | null;
  readonly chips?: React.ReactNode;
  /**
   * A fifth column on the desk (a manager's chips, a past evening's figure);
   * under the byline on a phone. Rows of one list pass it all or none.
   */
  readonly aside?: React.ReactNode;
  /**
   * The row's menu, beside its target. `null` keeps the column empty, so a
   * row without a menu stands in line with those that have one.
   */
  readonly menu?: React.ReactNode | null;
  /** The evening's page. */
  readonly href?: string;
  /** Opens what the row stands for in place (a concert's sheet). */
  readonly onOpen?: () => void;
  readonly openLabel?: string;
  readonly id?: string;
}

const ROW_GRID =
  "grid grid-cols-[2.875rem_minmax(0,1fr)] items-start gap-x-3 py-3.5 md:items-baseline md:gap-x-5";
const DESK_COLUMNS = "md:grid-cols-[4rem_7rem_minmax(0,1.6fr)_minmax(0,1fr)]";
const DESK_COLUMNS_ASIDE = "md:grid-cols-[4rem_7rem_minmax(0,1.6fr)_minmax(0,1fr)_9.5rem]";

export const AgendaRow = ({
  date,
  timeZone,
  kind,
  title,
  time,
  byline,
  bylinePhone,
  place,
  chips,
  aside,
  menu,
  href,
  onOpen,
  openLabel,
  id,
}: AgendaRowProps): React.JSX.Element => {
  const { i18n } = useTranslation();
  const day = formatLocalizedDate(date, { day: "numeric" }, i18n.language, timeZone);
  const weekday = formatLocalizedDate(date, { weekday: "long" }, i18n.language, timeZone);
  const weekdayShort = formatLocalizedDate(date, { weekday: "short" }, i18n.language, timeZone);
  const isConcert = kind === "concert";

  const body = (
    <>
      <AgendaDate day={day} weekday={weekday} weekdayShort={weekdayShort} concert={isConcert} />
      <Text as="span" size="md" weight="medium" color="graphite" className="hidden tabular-nums md:block">
        {time}
      </Text>
      <span className="min-w-0">
        {isConcert ? (
          <Heading as="span" size="work" className="block leading-tight">
            {title}
          </Heading>
        ) : (
          <Text as="span" size="md" weight="medium" className="block text-ethereal-ink">
            {title}
          </Text>
        )}
        {/* Graphite at full strength (≥ 4.5:1 on the sheet in both themes): the
            byline carries what a singer travels by, the call and the place. */}
        <Text as="span" size="sm" color="graphite" className="mt-0.5 hidden md:block">
          {byline}
        </Text>
        <Text as="span" size="sm" color="graphite" className="mt-0.5 block md:hidden">
          {bylinePhone}
        </Text>
        {chips && <span className="mt-2 flex flex-wrap gap-1.5">{chips}</span>}
        {aside && <span className="mt-2 flex flex-wrap items-center gap-1.5 md:hidden">{aside}</span>}
      </span>
      <Text as="span" size="sm" color="graphite" className="hidden md:block">
        {place}
      </Text>
      {aside !== undefined && (
        <span className="hidden flex-wrap items-center justify-end gap-1.5 md:flex">{aside}</span>
      )}
    </>
  );

  const grid = cn(ROW_GRID, aside !== undefined ? DESK_COLUMNS_ASIDE : DESK_COLUMNS);
  const targetClass = cn(grid, "w-full min-w-0 text-left outline-none focus-ring-inset");
  const opens = href !== undefined || onOpen !== undefined;

  const target = href ? (
    <Link to={href} className={targetClass}>
      {body}
    </Link>
  ) : onOpen ? (
    <button type="button" onClick={onOpen} aria-haspopup="dialog" aria-label={openLabel} className={targetClass}>
      {body}
    </button>
  ) : (
    <div className={grid}>{body}</div>
  );

  return (
    <li
      id={id}
      className={cn(
        "relative isolate scroll-mt-20 border-b border-hairline",
        opens &&
          "before:pointer-events-none before:absolute before:inset-y-0 before:-inset-x-3 before:-z-10 before:transition-colors hover:before:bg-ethereal-ink/3 md:before:-inset-x-5",
      )}
    >
      {menu !== undefined ? (
        <div className="flex items-start">
          <div className="min-w-0 flex-1">{target}</div>
          <div className="flex w-11 shrink-0 justify-end pt-2 md:pt-2.5">{menu}</div>
        </div>
      ) : (
        target
      )}
    </li>
  );
};
