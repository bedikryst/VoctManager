/**
 * @file RehearsalRow.tsx
 * @description A rehearsal in Kalendarz's list. It heads with what the evening
 * is (its topic, else its place in the project: "Próba 3 z 3"), in the sans,
 * and its project stands in the byline, so it reads apart from a concert by
 * voice, not colour. The row opens the evening's page in the reader's face:
 * a singer's, a leader's, a manager's. Exceptions stand as chips: an absence
 * the reader reported, an evening they lead.
 * @module features/schedule/components/RehearsalRow
 */
import React from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { Badge } from "@/shared/ui/primitives/Badge";
import type { Rehearsal } from "@/shared/types";
import { rehearsalPagePath, type RehearsalReader } from "@/features/projects/lib/projectHubRoutes";
import type { TimelineEvent } from "../types/schedule.dto";
import { AgendaRow } from "@/shared/ui/composites/AgendaRow";

/** An en dash held to the hours on both sides, so a range never breaks after it. */
const RANGE_DASH = "\u2060–\u2060";

/** An evening's place among its project's rehearsals. */
export interface RehearsalOrdinal {
  readonly n: number;
  readonly of: number;
}

/** "18:30–21:00", or the start alone when nobody timed the evening. */
export const eveningHours = (start: Date, end: Date | null, language: string, timeZone?: string): string => {
  const timeOf = (value: Date): string =>
    formatLocalizedDate(value, { hour: "2-digit", minute: "2-digit" }, language, timeZone);
  return end ? `${timeOf(start)}${RANGE_DASH}${timeOf(end)}` : timeOf(start);
};

/**
 * A rehearsal row's head and byline, for both roles: what the evening is (its
 * topic, else "Próba 3 z 3"), and its project, joined by the ordinal when the
 * topic took the head.
 */
export const rehearsalHeading = (
  t: TFunction,
  language: string,
  focus: string | undefined,
  projectTitle: string,
  ordinal: RehearsalOrdinal | null,
): { readonly title: string; readonly byline: string } => {
  const ordinalLabel = ordinal
    ? t("schedule.agenda.rehearsal_of", "Próba {{n}} z {{of}}", { n: ordinal.n, of: ordinal.of })
    : t("schedule.agenda.rehearsal", "Próba");
  const topic = focus?.trim();
  return {
    title: topic || ordinalLabel,
    byline: topic && ordinal ? `${projectTitle}, ${ordinalLabel.toLocaleLowerCase(language)}` : projectTitle,
  };
};

interface RehearsalRowProps {
  readonly event: TimelineEvent;
  readonly ordinal: RehearsalOrdinal | null;
  /** Whose page the row opens; null opens nothing (an artist preview). */
  readonly reader: RehearsalReader | null;
  readonly id?: string;
}

export const RehearsalRow = ({ event, ordinal, reader, id }: RehearsalRowProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const rehearsal = event.rawObj as Rehearsal;
  const timeZone = rehearsal.timezone ?? undefined;
  const hours = eveningHours(event.date_time, event.ends_at ?? null, i18n.language, timeZone);
  const place = event.location?.name ?? null;
  const { title, byline: project } = rehearsalHeading(t, i18n.language, event.focus ?? undefined, event.title, ordinal);

  const reported = event.status === "ABSENT" || event.status === "EXCUSED";
  const chips =
    reported || event.iLead ? (
      <>
        {reported && <Badge variant="neutral">{t("schedule.agenda.absence_reported", "Zgłoszona nieobecność")}</Badge>}
        {event.iLead && <Badge variant="ink">{t("schedule.agenda.you_lead", "Prowadzisz")}</Badge>}
      </>
    ) : undefined;

  return (
    <AgendaRow
      id={id}
      date={event.date_time}
      timeZone={timeZone}
      kind="rehearsal"
      title={title}
      time={hours}
      byline={project}
      bylinePhone={[project, hours, place].filter(Boolean).join(", ")}
      place={place}
      chips={chips}
      href={
        reader
          ? rehearsalPagePath({ projectId: event.project_id, rehearsalId: rehearsal.id, as: reader })
          : undefined
      }
    />
  );
};
