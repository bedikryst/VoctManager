/**
 * @file DayPlanTimeline.tsx
 * @description The concert day as it is read, not edited (DP5, DP6, DP13), in
 * the row grammar of the rehearsal's plan: a clock gutter, a hairline spine with a
 * dot per row, the name, the note under it. The call and the downbeat stand
 * among the points as the day's two anchors, a filled dot each; a point has a
 * hollow one. The gutter gives a point's hours with their end
 * (`17:00–17:45`); a start taken from the point above is drawn muted, as a
 * consequence rather than a promise.
 *
 * A point that is not everyone's says for whom (`tylko soprany i alty`). One
 * not due for this reader (`reader`, the seat's `PlanReader`) is muted as a
 * whole row, so a joiner or an alto skims past the others' stops; muted, not
 * hidden, since one plan with marks beats several plans. A reader who joins on
 * site gets one line above the plan saying why the travellers' points are
 * grey. A point somewhere other than the event's venue names its place, which
 * opens the map.
 *
 * A trip heads each day with its date. On the day itself the row the clock has
 * reached is ruled in ink. The caller holds the heading and the empty state.
 * @module features/projects/components/dayplan/DayPlanTimeline
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { LocationPreview } from "@/features/logistics/components/LocationPreview";
import { useLocationResolver } from "@/features/logistics/hooks/useLocationResolver";
import { useNow } from "@/shared/lib/dom/useNow";
import { cn } from "@/shared/lib/utils";
import type { DayPlanPoint } from "@/shared/types";
import { Caption, Text } from "@/shared/ui/primitives/typography";

import type { ProjectEventKind } from "../../constants/projectDomain";
import { usePlanDayLabel } from "../../hooks/usePlanDayLabel";
import { calledTag, pointTitle } from "../../lib/dayPlanKinds";
import {
  groupDayTimeline,
  hasTravellersPoint,
  isMultiDayTimeline,
  placedHours,
  pointAtClock,
  pointCalls,
  toWallClockInput,
  type DayTimelineEntry,
  type PlanReader,
} from "../../lib/dayTimeline";
import { getDayFixturePresentation } from "../../lib/projectPresentation";

type DayEntry = DayTimelineEntry<DayPlanPoint>;

/** Whether the day holds a plan rather than only its frame, the call and the downbeat. */
export const hasDayPlanPoints = (entries: readonly DayEntry[]): boolean =>
  entries.some((entry) => entry.kind === "point");

interface DayPlanTimelineProps {
  readonly entries: readonly DayEntry[];
  /** Names the downbeat's row: a Mass says `Msza`, not `Koncert`. */
  readonly eventKind: ProjectEventKind | undefined;
  /** The event's own venue; a point there names no place. */
  readonly eventLocationId: string | null;
  /** The concert's wall clock in the venue's zone (`yyyy-MM-ddTHH:mm`), which dates each day. */
  readonly concertTime: string;
  /** The venue's zone, for the row the clock has reached. */
  readonly timezone: string | null | undefined;
  /** The reader's seat; null reads the whole plan, nothing muted. */
  readonly reader: PlanReader | null;
  readonly className?: string;
}

export const DayPlanTimeline = ({
  entries,
  eventKind,
  eventLocationId,
  concertTime,
  timezone,
  reader,
  className,
}: DayPlanTimelineProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { resolveLocation } = useLocationResolver();
  const dayLabel = usePlanDayLabel(concertTime);
  const now = useNow(60_000);

  const isTrip = isMultiDayTimeline(entries);
  const groups = isTrip ? groupDayTimeline(entries) : [{ dayOffset: 0, entries }];
  const points = entries.flatMap((entry) => (entry.kind === "point" ? [entry.placed.point] : []));
  const current = pointAtClock(entries, concertTime, toWallClockInput(now.toISOString(), timezone));
  const joinsOnSite = reader !== null && !reader.travels && hasTravellersPoint(points);
  // On a trip the call is the one on site, before the concert: the departure is a point of its own.
  const callName =
    isTrip || hasTravellersPoint(points)
      ? t("projects.details_tab.fields.call_time_on_site", "Zbiórka na miejscu")
      : t("projects.details_tab.fields.call_time", "Zbiórka");

  const renderEntry = (entry: DayEntry, index: number, run: readonly DayEntry[]): React.JSX.Element => {
    const isLast = index === run.length - 1;
    const point = entry.kind === "point" ? entry.placed.point : null;
    const isOut = point !== null && !pointCalls(point, reader);
    const isCurrent = point !== null && point === current;
    const tag = point ? calledTag(t, point.called, point.called_sections) : "";
    // A venue archived after the day was planned resolves to nothing: the row
    // still stands on its name and hours.
    const place =
      point?.location_id && point.location_id !== eventLocationId ? resolveLocation(point.location_id) : null;

    let title: string;
    let hours: string;
    if (entry.kind === "point") {
      title = pointTitle(t, entry.placed.point) || t("materials.day.unnamed", "Punkt dnia");
      hours = placedHours(entry.placed);
    } else {
      const { labelKey, fallbackLabel } = getDayFixturePresentation(entry.kind, eventKind);
      title = entry.kind === "call" ? callName : t(labelKey, fallbackLabel);
      hours = entry.time;
    }

    return (
      <li
        key={point ? point.id : entry.kind}
        aria-current={isCurrent ? "step" : undefined}
        className={cn("flex items-stretch gap-3", isOut && "opacity-55")}
      >
        <Text
          as="span"
          size="sm"
          weight="semibold"
          color={entry.kind === "point" && entry.placed.derived ? "muted" : "default"}
          className="w-24 shrink-0 pt-0.5 text-right tabular-nums"
        >
          {hours}
        </Text>
        <div
          className={cn(
            "relative flex min-w-0 flex-1 flex-col gap-0.5 border-l pl-4",
            isCurrent ? "border-l-2 border-ethereal-ink" : "border-ethereal-graphite/25",
            isLast ? "pb-0" : "pb-4",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "absolute -left-1.75 top-1.5 size-3 rounded-full border-2",
              point ? "border-ethereal-graphite bg-ethereal-marble" : "border-ethereal-ink bg-ethereal-ink",
            )}
          />
          <Text as="span" size="base" weight={point ? "medium" : "semibold"} className="block leading-snug">
            {title}
          </Text>
          {point?.note && (
            <Text as="span" size="sm" color="graphite" className="block italic">
              {point.note}
            </Text>
          )}
          {place && (
            <span className="flex pt-0.5">
              <LocationPreview locationRef={place} variant="minimal" className="text-ethereal-graphite" />
            </span>
          )}
          {tag && <Caption color="muted">{tag}</Caption>}
        </div>
      </li>
    );
  };

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {joinsOnSite && (
        <Text as="p" size="sm" color="graphite">
          {t("materials.day.joins_on_site", "Dołączasz na miejscu: wyszarzone punkty dotyczą jadących.")}
        </Text>
      )}
      {groups.map((group) => (
        <section key={group.dayOffset} className="flex flex-col gap-2">
          {isTrip && (
            <Text as="h3" size="md" weight="semibold" className="first-letter:uppercase">
              {dayLabel(group.dayOffset, "long")}
            </Text>
          )}
          <ol className="flex flex-col">
            {group.entries.map((entry, index) => renderEntry(entry, index, group.entries))}
          </ol>
        </section>
      ))}
    </div>
  );
};
