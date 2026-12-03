/**
 * @file RehearsalPage.tsx
 * @description An evening as a page of its project in the songbook
 * (`/panel/materials/:projectId/rehearsals/:rehearsalId`), for every member:
 * the singer who sings it, and the leader the project lent it to. The address
 * is the songbook's for both, since the hub's tree is a manager's, and a
 * leader runs the evening from the project they sing in. Whose page it is
 * comes from the schedule, which says per evening whether this reader runs
 * it (`iLead`): the leader gets the runner's page (`RunnerEvening`), everyone
 * else the singer's (`SingerEvening`). A preview of another member is always
 * the singer's page.
 *
 * A leader's plan draft never leaves with the page: a link to another page,
 * the back link and closing the tab all ask first.
 * @module features/rehearsals/RehearsalPage
 */

import React, { useMemo, useState } from "react";
import { useBlocker, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { materialsProjectPath } from "@/features/materials/lib/materialsViews";
import { useScheduleData } from "@/features/schedule/hooks/useScheduleData";
import { useScheduleSubject } from "@/features/schedule/hooks/useScheduleSubject";
import { useUnsavedChangesWarning } from "@/shared/lib/dom/useUnsavedChangesWarning";
import { ConfirmModal } from "@/shared/ui/composites/ConfirmModal";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import type { Rehearsal } from "@/shared/types";

import { useRehearsal } from "./api/rehearsals.queries";
import { RunnerEvening } from "./components/evening/RunnerEvening";
import { SingerEvening } from "./components/evening/SingerEvening";

export default function RehearsalPage(): React.JSX.Element {
  const { t } = useTranslation();
  const { projectId = "", rehearsalId = "" } = useParams<{ projectId: string; rehearsalId: string }>();
  const { isPreview } = useArtistPreview();
  const subject = useScheduleSubject();
  const { isLoading, allEvents, handleAbsenceSubmit, absenceRange } = useScheduleData(subject);

  const rehearsalEvents = useMemo(
    () =>
      allEvents.filter(
        (candidate) => candidate.type === "REHEARSAL" && String(candidate.project_id) === projectId,
      ),
    [allEvents, projectId],
  );
  const event = rehearsalEvents.find(
    (candidate) => String((candidate.rawObj as Rehearsal).id) === rehearsalId,
  );
  const evenings = useMemo(
    () =>
      rehearsalEvents.map((candidate) => ({
        id: String((candidate.rawObj as Rehearsal).id),
        date_time: candidate.date_time.toISOString(),
      })),
    [rehearsalEvents],
  );
  const runsIt = !isPreview && Boolean(event?.iLead);
  const rehearsalQuery = useRehearsal(isLoading || runsIt ? undefined : rehearsalId);

  const [isPlanDirty, setIsPlanDirty] = useState(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => isPlanDirty && currentLocation.pathname !== nextLocation.pathname,
  );
  useUnsavedChangesWarning(isPlanDirty);

  const backTo = {
    to: materialsProjectPath(projectId),
    label: t("rehearsals.evening.back", "Wróć do projektu"),
  };

  if (isLoading || (!runsIt && rehearsalQuery.isLoading)) {
    return (
      <div className="flex min-h-105 items-center justify-center">
        <EtherealLoader fullHeight={false} />
      </div>
    );
  }

  return (
    <>
      {runsIt ? (
        <RunnerEvening
          projectId={projectId}
          rehearsalId={rehearsalId}
          evenings={evenings}
          onDirtyChange={setIsPlanDirty}
          backTo={backTo}
        />
      ) : (
        <SingerEvening
          rehearsal={rehearsalQuery.data}
          isError={rehearsalQuery.isError}
          event={event}
          evenings={evenings}
          onSubmitReport={handleAbsenceSubmit}
          absenceRange={absenceRange}
          backTo={backTo}
        />
      )}

      <ConfirmModal
        isOpen={blocker.state === "blocked"}
        title={t("rehearsals.plan.discard.title", "Zamknąć bez zapisywania?")}
        description={t("rehearsals.plan.discard.desc", "Zmiany w planie tej próby nie zostały zapisane i przepadną.")}
        confirmText={t("rehearsals.plan.discard.confirm", "Odrzuć zmiany")}
        cancelText={t("rehearsals.plan.discard.keep", "Wróć do planu")}
        isDestructive={true}
        onConfirm={() => {
          setIsPlanDirty(false);
          if (blocker.state === "blocked") blocker.proceed();
        }}
        onCancel={() => {
          if (blocker.state === "blocked") blocker.reset();
        }}
      />
    </>
  );
}
