/**
 * @file useScheduleData.ts
 * @description Builds the artist timeline from the server-joined schedule
 * dashboard (projects + invited rehearsals, each pre-joined with the artist's
 * participation and attendance). The former four-collection client-side join is
 * gone — this is now a thin map into view-ready `TimelineEvent`s, split into the
 * coming and the past, plus paging of the past,
 * attendance stats and the RSVP submit.
 *
 * Whose timeline it is arrives as a `ScheduleSubject`, which separates the
 * reader from the seat: a manager has the first and not the second, and gets
 * the same evenings with every seat-bound affordance — RSVP, absence range,
 * the "that line is mine" highlight — absent rather than broken.
 */

import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { toastApiError } from "@/shared/api/errors";
import { useTranslation } from "react-i18next";
import type { AttendanceStatus, Project } from "@/shared/types";
import { toZonedWallClock } from "@/shared/lib/time/timezone";
import { requestPushNudge } from "@/features/notifications/lib/pushNudge";
import { eveningMomentOf } from "@/features/rehearsals/lib/eveningMoment";
import { isOpenToSelfReport } from "../lib/absenceWindow";
import type { ScheduleSubject } from "./useScheduleSubject";
import {
  useReportAbsenceRange,
  useScheduleDashboard,
  useUpsertScheduleAttendance,
} from "../api/schedule.queries";
import type {
  AbsenceRangeControls,
  AbsenceRangePreview,
  AbsenceRangeStatus,
  ScheduleAttendanceStats,
  TimelineEvent,
} from "../types/schedule.dto";

// History can span years; render it in pages so a long-serving chorister never
// pays for hundreds of animated cards on a single scroll.
const PAST_PAGE_SIZE = 30;

export const useScheduleData = (subject?: ScheduleSubject) => {
  const { t } = useTranslation();
  const artistId = subject?.artistId ?? undefined;
  // Depended on as a boolean, never as the object: a caller passing a fresh
  // literal each render would otherwise rebuild the whole timeline every time.
  const hasSubject = subject !== undefined;
  const [pastLimit, setPastLimit] = useState(PAST_PAGE_SIZE);

  const { data = [], isLoading } = useScheduleDashboard(subject?.key);
  const attendanceMutation = useUpsertScheduleAttendance();
  const rangeMutation = useReportAbsenceRange();

  const timelineEvents = useMemo<TimelineEvent[]>(() => {
    if (!hasSubject || isLoading) return [];

    const events: TimelineEvent[] = [];

    for (const item of data) {
      if (item.type === "PROJECT") {
        const proj: Project = item.project;
        // The server already drops cancelled projects; guard anyway.
        if (proj.status === "CANC") continue;
        events.push({
          id: `PROJ-${proj.id}`,
          type: "PROJECT",
          rawObj: proj,
          date_time: new Date(proj.date_time),
          title: proj.title,
          location: proj.location,
          call_time: proj.call_time,
          description: proj.description,
          status: null,
          project_id: proj.id,
          participationId: item.participation_id ?? undefined,
          joinsOnSite: item.plan_reader !== null && !item.plan_reader.travels,
          planReader: item.plan_reader
            ? {
                travels: item.plan_reader.travels,
                sectionLetters: item.plan_reader.section_letters,
                soloist: item.plan_reader.soloist,
                plays: item.plan_reader.plays,
              }
            : null,
          planStart: item.plan_start
            ? {
                at: new Date(item.plan_start.at),
                dayOffset: item.plan_start.day_offset,
                title: item.plan_start.title,
                kind: item.plan_start.kind,
                place: item.plan_start.place,
              }
            : null,
          calendarEntry: item.calendar_entry
            ? {
                start: new Date(item.calendar_entry.starts_at),
                end: new Date(item.calendar_entry.ends_at),
              }
            : undefined,
        });
      } else {
        const reh = item.rehearsal;
        events.push({
          id: `REH-${reh.id}`,
          type: "REHEARSAL",
          rawObj: reh,
          date_time: new Date(reh.date_time),
          ends_at: reh.end_date_time ? new Date(reh.end_date_time) : null,
          // No "Próba:" prefix here — the PRÓBA badge already says it. The
          // rehearsal label is re-added only for the calendar export.
          title: item.project_title || t("schedule.event.generic_event", "Wydarzenie"),
          location: reh.location,
          focus: reh.focus,
          is_mandatory: reh.is_mandatory,
          calledSections: reh.called_sections ?? "",
          plan: reh.plan ?? [],
          planWindow: reh.my_plan_window ?? null,
          status: item.my_attendance?.status ?? null,
          excuse_note: item.my_attendance?.excuse_note ?? null,
          absences: reh.absent_count || 0,
          project_id: reh.project,
          participationId: item.participation_id ?? undefined,
          attendanceId: item.my_attendance?.id,
          iLead: item.i_lead,
          ledBy: item.led_by,
          iStandInFront: item.i_stand_in_front,
          iPlan: item.i_plan,
        });
      }
    }

    return events;
  }, [hasSubject, isLoading, data, t]);

  // An evening counts as coming until it ends (`eveningMomentOf`, the one
  // clock every reader shares), so the one under way tonight still leads the
  // list. The future runs forward from the next date; the past runs back from
  // the most recent one.
  const { upcomingEvents, pastEvents } = useMemo(() => {
    const nowMs = Date.now();
    const isOver = (event: TimelineEvent): boolean =>
      eveningMomentOf(
        {
          date_time: event.date_time.toISOString(),
          end_date_time:
            event.type === "REHEARSAL"
              ? (event.ends_at?.toISOString() ?? null)
              : (event.calendarEntry?.end.toISOString() ?? null),
        },
        nowMs,
      ) === "after";
    const dated = timelineEvents.filter((event) => !isNaN(event.date_time.getTime()));
    return {
      upcomingEvents: dated
        .filter((event) => !isOver(event))
        .sort((left, right) => left.date_time.getTime() - right.date_time.getTime()),
      pastEvents: dated
        .filter(isOver)
        .sort((left, right) => right.date_time.getTime() - left.date_time.getTime()),
    };
  }, [timelineEvents]);

  // The chorister's own attendance mirror — computed over every past rehearsal
  // they were invited to (not just the windowed/visible page).
  const attendanceStats = useMemo<ScheduleAttendanceStats>(() => {
    const nowMs = Date.now();
    const pastRehearsals = timelineEvents
      .filter(
        (event) =>
          event.type === "REHEARSAL" && event.date_time.getTime() < nowMs,
      )
      .sort((left, right) => right.date_time.getTime() - left.date_time.getTime());

    let present = 0;
    let late = 0;
    let absent = 0;
    let excused = 0;
    for (const event of pastRehearsals) {
      if (event.status === "PRESENT") present += 1;
      else if (event.status === "LATE") late += 1;
      else if (event.status === "ABSENT") absent += 1;
      else if (event.status === "EXCUSED") excused += 1;
    }

    // An excused absence stays in the denominator: the rate says how many
    // called evenings someone sang, and the excuse shows as its own mark.
    const accountable = present + late + absent + excused;
    const rate =
      accountable > 0
        ? Math.round(((present + late) / accountable) * 100)
        : null;

    // Streak walks from the most recent rehearsal; an absence breaks it, while
    // an excused or not-yet-marked rehearsal is treated as neutral (skipped).
    let streak = 0;
    for (const event of pastRehearsals) {
      if (event.status === "PRESENT" || event.status === "LATE") streak += 1;
      else if (event.status === "EXCUSED" || event.status == null) continue;
      else break;
    }

    return {
      present,
      late,
      absent,
      excused,
      total: pastRehearsals.length,
      accountable,
      rate,
      streak,
    };
  }, [timelineEvents]);

  // The past is windowed from its most recent end; the season ahead is finite.
  const visiblePastEvents = useMemo(() => pastEvents.slice(0, pastLimit), [pastEvents, pastLimit]);
  const hasMorePast = pastEvents.length > visiblePastEvents.length;
  const loadMorePast = () => setPastLimit((prev) => prev + PAST_PAGE_SIZE);

  const handleAbsenceSubmit = async (
    eventId: string,
    _projectId: string | number,
    status: AttendanceStatus,
    notes: string,
  ) => {
    const toastId = toast.loading(
      t("schedule.toast.submitting", "Wysyłanie zgłoszenia..."),
    );

    try {
      // The dashboard already carries this artist's participation + existing
      // attendance for the rehearsal — no client-side join needed.
      const item = data.find(
        (entry) =>
          entry.type === "REHEARSAL" &&
          String(entry.rehearsal.id) === String(eventId),
      );
      const participationId =
        item?.type === "REHEARSAL" ? item.participation_id : null;
      const existingAttendanceId =
        item?.type === "REHEARSAL" ? item.my_attendance?.id : undefined;

      if (!participationId) {
        throw new Error("Artist participation is missing.");
      }

      await attendanceMutation.mutateAsync({
        existingAttendanceId,
        payload: {
          rehearsal: eventId,
          participation: participationId,
          status,
          excuse_note: notes,
        },
      });

      toast.success(
        t("schedule.toast.submit_success", "Zgłoszenie zostało zapisane."),
        { id: toastId },
      );
      // An absence waits for a manager's answer; a confirmed evening can still
      // be moved or cancelled. Either way the next word travels by push.
      requestPushNudge(status === "ABSENT" || status === "EXCUSED" ? "absence" : "presence");
      return true;
    } catch (error) {
      toastApiError(error, t, {
        id: toastId,
        fallbackDescription: t(
          "schedule.toast.submit_error_desc",
          "Nie udało się zapisać zgłoszenia.",
        ),
      });
      return false;
    }
  };

  /**
   * What a span of days would actually touch, answered from the dashboard the
   * chorister already has — the same set of rehearsals the server resolves the
   * write against, so the number stated before submitting is the number written.
   *
   * Two kinds of rehearsal in the window are not part of that number, and they
   * are counted apart rather than quietly dropped: one reached without a seat —
   * a conductor's, a manager's — which carries no participation and so nothing
   * to be absent from, and one already held, which belongs to the roll call and
   * which the server will refuse a singer.
   */
  const resolveAbsenceRange = useCallback(
    (from: string, to: string): AbsenceRangePreview => {
      if (!from || !to || from > to) {
        return { count: 0, inWindow: 0, past: 0, rehearsalIds: [] };
      }

      const rehearsalIds: string[] = [];
      let inWindow = 0;
      let past = 0;

      for (const item of data) {
        if (item.type !== "REHEARSAL") continue;
        const startsAt = new Date(item.rehearsal.date_time);
        if (Number.isNaN(startsAt.getTime())) continue;

        const local = toZonedWallClock(startsAt, item.rehearsal.timezone);
        if (local < from || local > to) continue;

        inWindow += 1;
        if (!item.participation_id) continue;

        if (isOpenToSelfReport(startsAt, item.rehearsal.timezone)) {
          rehearsalIds.push(String(item.rehearsal.id));
        } else {
          past += 1;
        }
      }

      return { count: rehearsalIds.length, inWindow, past, rehearsalIds };
    },
    [data],
  );

  const handleAbsenceRangeSubmit = async (
    status: AbsenceRangeStatus,
    notes: string,
    from: string,
    to: string,
  ): Promise<boolean> => {
    if (!artistId) return false;

    const preview = resolveAbsenceRange(from, to);
    if (preview.count === 0) {
      // Three ways to reach nought, and only one of them is "you have no
      // rehearsals then": the dates can be crossed, or the whole span can be
      // behind, in which case nothing is written because those evenings belong
      // to the roll call. The refusal has to name which one it is.
      toast.error(
        from > to
          ? t(
              "schedule.rehearsal.range.range_inverted",
              "Dzień powrotu jest wcześniejszy niż początek nieobecności.",
            )
          : preview.past > 0
            ? t(
                "schedule.rehearsal.range.preview_all_past",
                "Wszystkie Twoje próby z tego zakresu już się odbyły — ich wpisy zostają bez zmian.",
              )
            : t(
                "schedule.rehearsal.range.preview_empty",
                "W tym zakresie nie ma żadnej Twojej próby.",
              ),
      );
      return false;
    }

    const toastId = toast.loading(
      t("schedule.toast.submitting", "Wysyłanie zgłoszenia..."),
    );

    try {
      const result = await rangeMutation.mutateAsync({
        artist: artistId,
        starts_at: from,
        ends_at: to,
        status,
        excuse_note: notes,
      });

      toast.success(
        t(
          "schedule.rehearsal.range.success_toast",
          "Zgłoszono nieobecność na {{count}} próbach.",
          { count: result.updated },
        ),
        { id: toastId },
      );
      requestPushNudge("absence");
      return true;
    } catch (error) {
      toastApiError(error, t, {
        id: toastId,
        fallbackDescription: t(
          "schedule.toast.submit_error_desc",
          "Nie udało się zapisać zgłoszenia.",
        ),
      });
      return false;
    }
  };

  const absenceRange: AbsenceRangeControls = {
    resolve: resolveAbsenceRange,
    submit: handleAbsenceRangeSubmit,
  };

  return {
    isLoading,
    /**
     * Every event, past and future, unsorted by view mode — the rehearsal page
     * looks one evening up by id. Kalendarz reads the two lists below.
     */
    allEvents: timelineEvents,
    upcomingEvents,
    /** Every past event, most recent first. */
    pastEvents,
    /** The past's window, most recent first; `loadMorePast` widens it. */
    visiblePastEvents,
    hasMorePast,
    loadMorePast,
    attendanceStats,
    handleAbsenceSubmit,
    absenceRange,
    artistId,
  };
};
