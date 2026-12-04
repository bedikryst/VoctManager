/**
 * @file SingerDayPage.tsx
 * @description The concert day as a page of its project (DP13), at
 * `/panel/materials/:projectId/day` (`dayPagePath`), beside the index the
 * layout holds, as an evening is one. Kalendarz's concert row opens it.
 *
 * Phone first. The head: what the day is (`Koncert`, `Msza`), the title in
 * Cormorant, the date and the hour, the venue as a link to the map; its acts
 * are `Karta dnia`, an outline that opens the printed card written for this
 * reader, and in `⋯` the calendar entry while the day is ahead. Then the plan
 * as the page's face (`DayPlanTimeline`, muted where a point is not this
 * reader's), `Na miejscu`, `Strój`, the producer's notes and the reference
 * playlist, each only when it holds something. The programme with its cast,
 * the scores and the readiness are the index's pieces and the songbook's, so
 * they are not repeated here. No gold: nothing on the page waits for the
 * singer.
 *
 * Read from the schedule's read model, which serves the plan as this reader
 * reads it (crew points dropped by the server) with their seat beside it. In
 * a manager's preview of a member (`projectId` given, outside the layout) the
 * card stays visible and inert: the server writes it for whoever asks, so it
 * would open the manager's own copy under the member's name. Default export
 * for the lazy route.
 * @module features/materials/SingerDayPage
 */

import React, { useCallback, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarOff, MoreHorizontal } from "lucide-react";

import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { LocationPreview } from "@/features/logistics/components/LocationPreview";
import { DayPlanTimeline, hasDayPlanPoints } from "@/features/projects/components/dayplan/DayPlanTimeline";
import { SpotifyWidget } from "@/features/projects/ProjectCard/widgets/SpotifyWidget";
import {
  buildProjectDayTimeline,
  isMultiDayTimeline,
  toWallClockInput,
} from "@/features/projects/lib/dayTimeline";
import { getEventMomentPresentation } from "@/features/projects/lib/projectPresentation";
import { ScheduleService } from "@/features/schedule/api/schedule.service";
import { AddToCalendar } from "@/features/schedule/components/AddToCalendar";
import { OnSiteFacts, hasOnSiteFacts } from "@/features/schedule/components/OnSiteFacts";
import { useScheduleData } from "@/features/schedule/hooks/useScheduleData";
import { useScheduleSubject } from "@/features/schedule/hooks/useScheduleSubject";
import type { TimelineEvent } from "@/features/schedule/types/schedule.dto";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { cn } from "@/shared/lib/utils";
import type { Project } from "@/shared/types";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/shared/ui/composites/DropdownMenu";
import { PdfViewerModal } from "@/shared/ui/composites/PdfViewerModal";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { Button } from "@/shared/ui/primitives/Button";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { Heading, Text } from "@/shared/ui/primitives/typography";

const TITLE_CLASS = "text-display-sm leading-[1.02] text-balance lining-nums lg:text-display-md cover-wide:text-display-lg";

interface SingerDayPageProps {
  /** Given by a manager's preview, which mounts the page outside the route. */
  readonly projectId?: string;
}

export default function SingerDayPage({ projectId: givenId }: SingerDayPageProps): React.JSX.Element {
  const { t } = useTranslation();
  const params = useParams<{ projectId: string }>();
  const projectId = givenId ?? params.projectId ?? "";
  const subject = useScheduleSubject();
  const { isLoading, allEvents } = useScheduleData(subject);

  const event = allEvents.find(
    (candidate) => candidate.type === "PROJECT" && String(candidate.project_id) === projectId,
  );

  if (isLoading) {
    return (
      <div className="flex min-h-105 items-center justify-center">
        <EtherealLoader fullHeight={false} />
      </div>
    );
  }

  if (!event) {
    return (
      <StatePanel
        variant="inline"
        icon={<CalendarOff size={22} aria-hidden="true" />}
        title={t("materials.day.missing_title", "Tego dnia nie ma w Twoim kalendarzu")}
        description={t(
          "materials.day.missing_description",
          "Projekt mógł zostać odwołany albo nie jesteś już w jego obsadzie.",
        )}
      />
    );
  }

  return <SingerDay event={event} />;
}

const SingerDay = ({ event }: { readonly event: TimelineEvent }): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const { isPreview } = useArtistPreview();
  const [isCardOpen, setCardOpen] = useState(false);
  const project = event.rawObj as Project;
  const zone = project.timezone;

  const entries = useMemo(() => buildProjectDayTimeline(project), [project]);
  const concertTime = toWallClockInput(project.date_time, zone);
  const moment = getEventMomentPresentation(project.event_kind);
  const isUpcoming = event.date_time.getTime() > Date.now();

  const date = formatLocalizedDate(project.date_time, { weekday: "long", day: "numeric", month: "long" }, i18n.language, zone);
  const hour = formatLocalizedDate(project.date_time, { hour: "2-digit", minute: "2-digit" }, i18n.language, zone);
  const dress = [
    { id: "women", label: t("materials.day.dress_women", "Panie"), value: project.dress_code_female?.trim() ?? "" },
    { id: "men", label: t("materials.day.dress_men", "Panowie"), value: project.dress_code_male?.trim() ?? "" },
  ].filter((line) => line.value);
  const notes = project.description?.trim() ?? "";
  const playlist = project.spotify_playlist_url?.trim() ?? "";
  const fetchCard = useCallback(() => ScheduleService.exportDaySheet(project.id), [project.id]);

  const acts = (
    <div className="flex shrink-0 items-center gap-2 print-hidden">
      {/* The server writes the card for whoever asks, so a manager previewing
          would open their own copy under the member's name: present, and inert. */}
      <Button
        variant="outline"
        casing="sentence"
        inert={isPreview}
        className={cn("h-11 flex-1 md:h-10 md:flex-none md:py-0", isPreview && INERT_SURFACE)}
        onClick={() => setCardOpen(true)}
      >
        {t("schedule.day_sheet.title", "Karta dnia")}
      </Button>
      {isUpcoming && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="icon" size="icon" aria-label={t("materials.day.more", "Więcej")}>
              <MoreHorizontal size={16} aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <AddToCalendar event={event} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );

  return (
    <div className="flex flex-col">
      <header className="mb-8 flex flex-col gap-5 md:flex-row md:items-start md:justify-between md:gap-8">
        <div className="min-w-0">
          <Text as="p" size={null} weight="medium" color="muted" className="mb-3.5 text-meta leading-none">
            {t(moment.labelKey, moment.fallbackLabel)}
          </Text>
          <Heading as="h1" size={null} weight="medium" className={TITLE_CLASS}>
            {project.title}
          </Heading>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <Text as="span" size="md" color="graphite" className="tabular-nums first-letter:uppercase">
              {date}, {hour}
            </Text>
            {project.location && (
              <LocationPreview locationRef={project.location} variant="minimal" className="text-ethereal-graphite" />
            )}
          </div>
        </div>
        {acts}
      </header>

      <div className="@container">
        <div className="grid grid-cols-1 gap-x-12 gap-y-10 @5xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] @5xl:items-start">
          <section>
            <SectionLabel>
              {isMultiDayTimeline(entries)
                ? t("projects.details_tab.sections.trip_plan", "Plan wyjazdu")
                : t("projects.details_tab.sections.day_plan", "Plan dnia")}
            </SectionLabel>
            {hasDayPlanPoints(entries) ? (
              <DayPlanTimeline
                entries={entries}
                eventKind={project.event_kind}
                eventLocationId={project.location?.id ?? null}
                concertTime={concertTime}
                timezone={zone}
                reader={event.planReader ?? null}
                className="pt-2"
              />
            ) : (
              <Text size="sm" color="muted" className="italic">
                {t("materials.day.plan_empty", "Plan dnia jeszcze się układa.")}
              </Text>
            )}
          </section>

          <div className="flex flex-col gap-10">
            {hasOnSiteFacts(project) && (
              <section>
                <SectionLabel>{t("projects.details_tab.sections.onsite", "Na miejscu")}</SectionLabel>
                <OnSiteFacts project={project} />
              </section>
            )}
            {dress.length > 0 && (
              <section>
                <SectionLabel>{t("materials.day.dress", "Strój")}</SectionLabel>
                <dl className="flex flex-col gap-2.5">
                  {dress.map((line) => (
                    <div key={line.id} className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
                      <Text as="dt" size="sm" color="graphite" className="shrink-0 sm:w-36">
                        {line.label}
                      </Text>
                      <Text as="dd" size="base" className="min-w-0 whitespace-pre-line">
                        {line.value}
                      </Text>
                    </div>
                  ))}
                </dl>
              </section>
            )}
            {notes && (
              <section>
                <SectionLabel>{t("materials.day.notes", "Uwagi")}</SectionLabel>
                <Text as="p" size="base" className="max-w-prose whitespace-pre-line">
                  {notes}
                </Text>
              </section>
            )}
            {playlist && (
              <section>
                <SectionLabel>{t("materials.day.playlist", "Do posłuchania")}</SectionLabel>
                <SpotifyWidget playlistUrl={playlist} />
              </section>
            )}
          </div>
        </div>
      </div>

      <PdfViewerModal
        isOpen={isCardOpen}
        title={t("schedule.day_sheet.title", "Karta dnia")}
        subtitle={project.title}
        fileName={`Karta_${project.title.replace(/\s+/g, "_")}.pdf`}
        fetchBlob={fetchCard}
        docKey={`day-sheet-${project.id}`}
        volatile
        onClose={() => setCardOpen(false)}
      />
    </div>
  );
};
