/**
 * @file LogisticsTimezoneBand.tsx
 * @description Live world clocks for every timezone the ensemble touches, as
 * a section of the shell's sheet: its label, then one clock per zone in a row
 * parted by hairlines. A clock gives the city, the local time in the serif's
 * figures, a day or night cue, and a line of how many venues sit in that zone
 * and when the soonest event there falls: the quick "what time is it on tour
 * right now" glance a conductor needs before calling a venue. It renders only
 * while the venues span more than one zone, since a single clock says nothing
 * the reader's own does not.
 * @module features/logistics/components/LogisticsTimezoneBand
 */

import React from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Moon, Sun } from "lucide-react";

import { useLocalTime } from "@/shared/lib/time/hooks/useLocalTime";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Heading, Text } from "@/shared/ui/primitives/typography";

import { daysUntil } from "../constants/eventImminence";
import type { TimezoneClock } from "../hooks/useLogisticsEvents";

interface LogisticsTimezoneBandProps {
  clocks: TimezoneClock[];
}

/** When the zone's soonest event falls, or null when none is coming. */
const relativeDayLabel = (date: Date, t: TFunction): string | null => {
  const diff = daysUntil(date);
  if (diff < 0) return null;
  if (diff === 0) return t("logistics.imminence.today", "Dziś");
  if (diff === 1) return t("logistics.timezone.tomorrow", "Jutro");
  return t("logistics.timezone.in_days", "za {{count}} dni", { count: diff });
};

const TimezoneClockEntry = ({ clock }: { clock: TimezoneClock }): React.JSX.Element => {
  const { t } = useTranslation();
  const time = useLocalTime(clock.timezone);
  const hour = time ? Number.parseInt(time.split(":")[0] ?? "", 10) : NaN;
  const isDay = !Number.isNaN(hour) && hour >= 6 && hour < 20;
  const DayIcon = isDay ? Sun : Moon;
  const nextEvent = clock.nextEvent ? relativeDayLabel(clock.nextEvent.date, t) : null;
  const facts = [t("logistics.timezone.venues", "{{count}} miejsc", { count: clock.venueCount }), nextEvent]
    .filter((fact): fact is string => fact !== null)
    .join(", ");

  return (
    <li className="flex min-w-36 shrink-0 flex-col gap-1 border-l border-hairline pl-5 first:border-l-0 first:pl-0">
      <span className="flex items-center gap-2">
        <Text as="span" size="sm" weight="medium" truncate>
          {clock.city}
        </Text>
        <DayIcon size={13} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-ethereal-graphite" />
      </span>
      <Heading as="p" size="2xl" weight="medium" className="leading-none tabular-nums lining-nums">
        {time || "—"}
      </Heading>
      <Text as="span" size="xs" color="muted">
        {facts}
      </Text>
    </li>
  );
};

export const LogisticsTimezoneBand = ({ clocks }: LogisticsTimezoneBandProps): React.JSX.Element | null => {
  const { t } = useTranslation();
  if (clocks.length < 2) return null;

  return (
    <section>
      {/* No zone count: the clocks under it are the list of them. */}
      <SectionLabel>{t("logistics.timezone.title", "Strefy czasowe zespołu")}</SectionLabel>
      <ul className="flex gap-5 overflow-x-auto border-t border-hairline pt-4 no-scrollbar">
        {clocks.map((clock) => (
          <TimezoneClockEntry key={clock.timezone} clock={clock} />
        ))}
      </ul>
    </section>
  );
};
