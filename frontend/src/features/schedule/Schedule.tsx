/**
 * @file Schedule.tsx
 * @description Kalendarz (`/panel/schedule`): the reader's rehearsals and
 * performances as dates down the page, from the next one (`.ai/04` § Inside
 * the sheet). A singer's next rehearsal lies above the dates as a slip, with
 * the reply it asks for. The past folds into one line above the future and
 * opens with the singer's own attendance over it. Months head the dates in the
 * sheet's italic voice; each row heads with its kind (`RehearsalRow`,
 * `ConcertRow`).
 *
 * `?rehearsal=<id>`, written by a notice about one evening, unfolds the past if
 * the evening is there, scrolls to its row and is spent on arrival. The artist
 * preview mounts the same page for the singer it previews, with every row and
 * reply inert. A manager reads every project's evenings here too, until their
 * own Terminy replace this list.
 * @module features/schedule/Schedule
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarHeart, CalendarPlus, History } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { cn } from "@/shared/lib/utils";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { Button } from "@/shared/ui/primitives/Button";
import { FoldLine } from "@/shared/ui/composites/FoldLine";
import { PageHeader } from "@/shared/ui/composites/PageHeader";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import type { RehearsalReader } from "@/features/projects/lib/projectHubRoutes";
import { rehearsalPagePath } from "@/features/projects/lib/projectHubRoutes";
import type { Rehearsal } from "@/shared/types";
import { useScheduleData } from "./hooks/useScheduleData";
import { useScheduleSubject } from "./hooks/useScheduleSubject";
import { NextRehearsalSlip } from "./components/NextRehearsalSlip";
import { ConcertRow } from "./components/ConcertRow";
import { RehearsalRow, type RehearsalOrdinal } from "./components/RehearsalRow";
import { MyAttendancePanel } from "./components/MyAttendancePanel";
import type { TimelineEvent } from "./types/schedule.dto";

const rehearsalIdOf = (event: TimelineEvent): string => String((event.rawObj as Rehearsal).id);
const rowAnchor = (event: TimelineEvent): string => `schedule-event-${event.id}`;

interface MonthGroup {
  readonly key: string;
  readonly label: string;
  readonly events: TimelineEvent[];
}

/** Consecutive events under the month they fall in; the year joins a month outside this one. */
const groupByMonth = (events: TimelineEvent[], language: string): MonthGroup[] => {
  const thisYear = new Date().getFullYear();
  const groups: MonthGroup[] = [];
  for (const event of events) {
    const key = `${event.date_time.getFullYear()}-${event.date_time.getMonth()}`;
    const last = groups.at(-1);
    if (last && last.key === key) {
      last.events.push(event);
      continue;
    }
    const month = formatLocalizedDate(
      event.date_time,
      event.date_time.getFullYear() === thisYear ? { month: "long" } : { month: "long", year: "numeric" },
      language,
    );
    groups.push({ key, label: month.charAt(0).toLocaleUpperCase(language) + month.slice(1), events: [event] });
  }
  return groups;
};

export default function Schedule(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { isPreview } = useArtistPreview();
  const subject = useScheduleSubject();
  const {
    isLoading,
    expandedEventId,
    setExpandedEventId,
    allEvents,
    upcomingEvents,
    pastEvents,
    visiblePastEvents,
    hasMorePast,
    loadMorePast,
    attendanceStats,
    handleAbsenceSubmit,
    absenceRange,
    artistId,
  } = useScheduleData(subject);

  const [pastOpen, setPastOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedRehearsalId = searchParams.get("rehearsal");
  const pendingScrollId = useRef<string | null>(null);

  // "Próba 3 z 3": each rehearsal's place among its project's evenings on this calendar.
  const ordinals = useMemo(() => {
    const byProject = new Map<string, TimelineEvent[]>();
    for (const event of allEvents) {
      if (event.type !== "REHEARSAL") continue;
      const key = String(event.project_id);
      byProject.set(key, [...(byProject.get(key) ?? []), event]);
    }
    const result = new Map<string, RehearsalOrdinal>();
    for (const evenings of byProject.values()) {
      evenings
        .sort((left, right) => left.date_time.getTime() - right.date_time.getTime())
        .forEach((event, index) => result.set(event.id, { n: index + 1, of: evenings.length }));
    }
    return result;
  }, [allEvents]);

  const readerOf = (event: TimelineEvent): RehearsalReader | null => {
    if (isPreview) return null;
    if (event.iLead) return "leader";
    return event.participationId ? "singer" : "manager";
  };

  // A notice about ONE evening lands here as `?rehearsal=<id>`: the dates stay
  // on screen, since a moved date means something only against the others,
  // and the page scrolls to that evening's row. The parameter is spent on
  // arrival, so a reload does not drag the reader back.
  useEffect(() => {
    if (isLoading || !requestedRehearsalId) return;
    const target = allEvents.find(
      (candidate) => candidate.type === "REHEARSAL" && rehearsalIdOf(candidate) === requestedRehearsalId,
    );
    setSearchParams(
      (prev) => {
        prev.delete("rehearsal");
        return prev;
      },
      { replace: true },
    );
    if (!target) return;
    if (pastEvents.some((event) => event.id === target.id)) setPastOpen(true);
    pendingScrollId.current = rowAnchor(target);
  }, [isLoading, requestedRehearsalId, allEvents, pastEvents, setSearchParams]);

  // After every render, because the row exists only once the fold has painted.
  useEffect(() => {
    const pending = pendingScrollId.current;
    if (!pending) return;
    const element = document.getElementById(pending);
    if (!element) return;
    pendingScrollId.current = null;
    element.scrollIntoView({ behavior: "smooth", block: "start" });
  });

  const nextRehearsal = upcomingEvents.find((event) => event.type === "REHEARSAL") ?? null;
  const showSlip = nextRehearsal !== null && (Boolean(nextRehearsal.participationId) || isPreview);
  const nextOrdinal = nextRehearsal ? ordinals.get(nextRehearsal.id) : undefined;

  const upcomingMonths = useMemo(() => groupByMonth(upcomingEvents, i18n.language), [upcomingEvents, i18n.language]);
  const pastMonths = useMemo(
    () => groupByMonth([...visiblePastEvents].reverse(), i18n.language),
    [visiblePastEvents, i18n.language],
  );

  const pastRehearsals = pastEvents.filter((event) => event.type === "REHEARSAL").length;
  const pastPerformances = pastEvents.length - pastRehearsals;
  const pastParts = [
    pastRehearsals > 0 ? t("schedule.agenda.rehearsals_count", { count: pastRehearsals }) : null,
    pastPerformances > 0 ? t("schedule.agenda.performances_count", { count: pastPerformances }) : null,
  ].filter((part): part is string => part !== null);
  const pastSummary =
    pastParts.length === 2
      ? t("schedule.agenda.past_both", "Minione: {{first}} i {{second}}", { first: pastParts[0], second: pastParts[1] })
      : t("schedule.agenda.past_one", "Minione: {{what}}", { what: pastParts[0] });

  const renderRows = (events: TimelineEvent[]): React.ReactNode =>
    events.map((event) =>
      event.type === "PROJECT" ? (
        <ConcertRow
          key={event.id}
          id={rowAnchor(event)}
          event={event}
          isExpanded={expandedEventId === event.id}
          onToggle={() => setExpandedEventId(expandedEventId === event.id ? null : event.id)}
          artistId={artistId}
        />
      ) : (
        <RehearsalRow
          key={event.id}
          id={rowAnchor(event)}
          event={event}
          ordinal={ordinals.get(event.id) ?? null}
          reader={readerOf(event)}
        />
      ),
    );

  const renderMonths = (months: MonthGroup[]): React.ReactNode =>
    months.map((month) => (
      <section key={month.key} className="mt-8 first:mt-6">
        <SectionLabel>{month.label}</SectionLabel>
        <ul className="border-t border-hairline">{renderRows(month.events)}</ul>
      </section>
    ));

  // The subscription lives in the reader's own settings. A preview reader is
  // not the person this calendar belongs to, so there it stays inert.
  const subscribeLabel = t("schedule.dashboard.subscribe_ics", "Subskrybuj kalendarz");
  const subscribe = isPreview ? (
    <span
      inert
      title={subscribeLabel}
      className={cn("inline-flex h-11 w-11 items-center justify-center text-ethereal-graphite", INERT_SURFACE)}
    >
      <CalendarPlus size={18} aria-hidden="true" />
    </span>
  ) : (
    <Button variant="ghost" size="icon" asChild className="h-11 w-11">
      <Link to="/panel/settings/calendar" aria-label={subscribeLabel} title={subscribeLabel}>
        <CalendarPlus size={18} aria-hidden="true" />
      </Link>
    </Button>
  );

  return (
    <PageTransition>
      <div className="relative pb-6 pt-6">
        <PageHeader
          size="compact"
          room="calendar"
          title={t("schedule.dashboard.title_room", "Kalendarz")}
          rightContent={subscribe}
        />

        {isLoading ? (
          <EtherealLoader fullHeight={false} message={t("schedule.loading", "Pobieranie grafiku...")} />
        ) : (
          <div>
            {showSlip && nextRehearsal && (
              <div className="mb-6 max-w-xl">
                <NextRehearsalSlip
                  event={nextRehearsal}
                  ordinalLabel={
                    nextOrdinal
                      ? t("schedule.agenda.rehearsal_of_lower", "próba {{n}} z {{of}}", {
                          n: nextOrdinal.n,
                          of: nextOrdinal.of,
                        })
                      : null
                  }
                  href={
                    isPreview
                      ? null
                      : rehearsalPagePath({
                          projectId: nextRehearsal.project_id,
                          rehearsalId: rehearsalIdOf(nextRehearsal),
                          as: nextRehearsal.iLead ? "leader" : "singer",
                        })
                  }
                  onSubmitReport={handleAbsenceSubmit}
                  absenceRange={absenceRange}
                />
              </div>
            )}

            {pastEvents.length > 0 && (
              <div className="border-y border-hairline">
                <FoldLine
                  label={t("schedule.agenda.past_label", "Minione")}
                  summary={pastSummary}
                  icon={<History size={16} className="text-ethereal-graphite" />}
                  open={pastOpen}
                  onToggle={() => setPastOpen((open) => !open)}
                >
                  <div className="pb-4">
                    {attendanceStats.rate !== null && <MyAttendancePanel stats={attendanceStats} />}
                    {hasMorePast && (
                      <Button variant="ghost" size="sm" casing="sentence" onClick={loadMorePast} className="mt-3">
                        {t("schedule.past.load_more", "Pokaż starsze")}
                      </Button>
                    )}
                    {renderMonths(pastMonths)}
                  </div>
                </FoldLine>
              </div>
            )}

            {renderMonths(upcomingMonths)}

            {upcomingEvents.length === 0 && (
              <StatePanel
                icon={<CalendarHeart size={22} aria-hidden="true" />}
                title={t("schedule.empty.heading_upcoming", "Czysty horyzont")}
                description={t(
                  "schedule.empty.description",
                  "W tym widoku nie masz przypisanych żadnych spotkań ani koncertów.",
                )}
                className="mt-8"
              />
            )}
          </div>
        )}
      </div>
    </PageTransition>
  );
}
