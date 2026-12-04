/**
 * @file ConcertRow.tsx
 * @description A concert in Kalendarz: its row in the list (`AgendaRow`, the
 * date on the cover's material), which leads to the concert day's page
 * (`dayPagePath`, or the preview's own address in a manager's preview). The
 * row states what the day is and when, the call, the venue, and where the
 * reader's plan starts when that is before the call (`PlanStartChip`); the
 * plan itself, the venue's facts and the card are the page's.
 * @module features/schedule/components/ConcertRow
 */
import React from "react";
import { useTranslation } from "react-i18next";

import { getEventMomentPresentation } from "../../projects/lib/projectPresentation";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import type { Project } from "@/shared/types";
import { AgendaRow } from "@/shared/ui/composites/AgendaRow";
import { PlanStartChip } from "./PlanStartChip";
import type { TimelineEvent } from "../types/schedule.dto";

interface ConcertRowProps {
  readonly event: TimelineEvent;
  /** The concert day's page for this reader. */
  readonly href: string;
  /** The row's anchor, for a notice that scrolls to it. */
  readonly id?: string;
}

export const ConcertRow = ({ event, href, id }: ConcertRowProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const proj = event.rawObj as Project;

  // The project's own kind, so a Mass reads as one.
  const eventMomentLabel = getEventMomentPresentation(proj.event_kind);
  const eventMoment = t(eventMomentLabel.labelKey, eventMomentLabel.fallbackLabel);

  const timeOf = (value: string | Date): string =>
    formatLocalizedDate(value, { hour: "2-digit", minute: "2-digit" }, i18n.language, proj.timezone);
  const downbeat = timeOf(event.date_time);
  const callText = proj.call_time
    ? t("schedule.agenda.call", "zbiórka {{time}}", { time: timeOf(proj.call_time) })
    : null;
  const place = event.location?.name ?? null;

  return (
    <AgendaRow
      id={id}
      date={event.date_time}
      timeZone={proj.timezone}
      kind="concert"
      title={event.title}
      time={downbeat}
      byline={[eventMoment, callText].filter(Boolean).join(", ")}
      bylinePhone={[
        t("schedule.agenda.moment_at", "{{moment}} o {{time}}", { moment: eventMoment, time: downbeat }),
        callText,
        place,
      ]
        .filter(Boolean)
        .join(", ")}
      place={place}
      chips={<PlanStartChip event={event} project={proj} />}
      href={href}
    />
  );
};
