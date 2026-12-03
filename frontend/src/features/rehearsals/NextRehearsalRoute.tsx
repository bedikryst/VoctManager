/**
 * @file NextRehearsalRoute.tsx
 * @description A stable address for "the evening I am walking into" — the one
 * the home-screen shortcut can point at, since the rehearsal's own URL carries
 * an id that changes every week.
 *
 * It resolves and steps aside: the next evening on this reader's calendar
 * becomes a replacing navigation to that evening's page, as the calendar's row
 * would open it (the runner's page for an evening they lead or manage, the
 * singer's for one they sing), so the back gesture returns to whatever came
 * before the shortcut rather than to this route. With no evening ahead the
 * calendar is the honest landing, and it says so itself.
 * @module features/rehearsals
 */

import React from "react";
import { Navigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { useScheduleData } from "@/features/schedule/hooks/useScheduleData";
import { useScheduleSubject } from "@/features/schedule/hooks/useScheduleSubject";
import { rehearsalPagePath } from "@/features/projects/lib/projectHubRoutes";

/** An evening counts as ahead by the same four-hour grace the schedule's two
 *  tabs divide on — a rehearsal that started an hour ago is still the one the
 *  shortcut is being tapped for. */
const PAST_GRACE_MS = 4 * 60 * 60 * 1000;

export default function NextRehearsalRoute(): React.JSX.Element {
  const { t } = useTranslation();
  const { isPreview } = useArtistPreview();
  const subject = useScheduleSubject();
  const { allEvents, isLoading } = useScheduleData(subject);

  if (isLoading) {
    return (
      <EtherealLoader
        message={t("schedule.rehearsal.next.resolving", "Szukam najbliższej próby...")}
      />
    );
  }

  const threshold = Date.now() - PAST_GRACE_MS;
  const next = allEvents
    .filter(
      (event) =>
        event.type === "REHEARSAL" &&
        !isNaN(event.date_time.getTime()) &&
        event.date_time.getTime() >= threshold,
    )
    .sort((left, right) => left.date_time.getTime() - right.date_time.getTime())[0];

  if (!next) return <Navigate to="/panel/schedule" replace />;

  return (
    <Navigate
      to={rehearsalPagePath({
        projectId: next.project_id,
        rehearsalId: (next.rawObj as { id: string }).id,
        as: !isPreview && next.iLead ? "leader" : isPreview || next.participationId ? "singer" : "manager",
      })}
      replace
    />
  );
}
