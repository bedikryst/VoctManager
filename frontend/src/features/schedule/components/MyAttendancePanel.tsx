/**
 * @file MyAttendancePanel.tsx
 * @description A singer's own attendance, at the head of the past in
 * Kalendarz, in the sheet's grammar (`.ai/04` § Inside the sheet): the rate set
 * as the figure the line exists to show, then one muted sentence with the
 * evenings it rests on and how they partition, and the run of evenings since
 * the last absence. The zeros stay: on one person's own record they partition
 * the stated total. The rate is the panel's one definition (an excuse stays in
 * the denominator) and reads as low in ink only from three entered evenings,
 * the season register's rule; nothing here is gold.
 * @module features/schedule/components/MyAttendancePanel
 */

import React from "react";
import { useTranslation } from "react-i18next";

import {
  LOW_ATTENDANCE_RATE,
  LOW_RATE_MIN_ENTERED,
  RATE_TONE_TEXT,
} from "@/features/rehearsals/constants/attendanceMeta";
import { cn } from "@/shared/lib/utils";
import { Metric, Text } from "@/shared/ui/primitives/typography";
import type { ScheduleAttendanceStats } from "../types/schedule.dto";

interface MyAttendancePanelProps {
  stats: ScheduleAttendanceStats;
}

export const MyAttendancePanel = ({ stats }: MyAttendancePanelProps): React.JSX.Element | null => {
  const { t } = useTranslation();
  if (stats.rate == null) return null;

  const low = stats.rate < LOW_ATTENDANCE_RATE && stats.accountable >= LOW_RATE_MIN_ENTERED;
  const facts = t(
    "schedule.attendance.facts",
    "na podstawie {{count}} prób: obecności {{present}}, spóźnienia {{late}}, nieobecności {{absent}}, usprawiedliwione {{excused}}",
    {
      count: stats.accountable,
      present: stats.present,
      late: stats.late,
      absent: stats.absent,
      excused: stats.excused,
    },
  );

  return (
    <div className="flex items-baseline gap-4 border-b border-hairline pb-5 pt-2">
      <Metric size="3xl" className={cn("shrink-0 leading-none", low && RATE_TONE_TEXT.low)}>
        {`${stats.rate} %`}
      </Metric>
      <div className="min-w-0">
        <Text as="p" size="md" weight="medium" className="text-ethereal-ink">
          {t("schedule.attendance.heading", "Twoja obecność na próbach")}
        </Text>
        <Text as="p" size="sm" color="muted" className="tabular-nums">
          {facts}
          {stats.streak > 1 &&
            `; ${t("schedule.attendance.streak_line", "{{count}} prób z rzędu bez nieobecności", { count: stats.streak })}`}
        </Text>
      </div>
    </div>
  );
};
