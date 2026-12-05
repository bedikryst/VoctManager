/**
 * @file ProjectInvitationDialog.tsx
 * @description A project invitation waits for a decision, so it is a dialog
 * on the sheet rather than a line in the bell: `SheetDialog`, the project's
 * name as its title and the kind of event under it, the facts as lines, the
 * rehearsals and the programme as sections, `Odrzuć` and the gold `Akceptuj`.
 *
 * Every way out without an answer (the close button, Escape, the veil, a click
 * on the cover) defers the decision for this session: the invitation stays
 * unread, returns on the next load and stays reachable from the bell. Several
 * pending invitations are shown one at a time, the count beside the close
 * button. The queue is shared with the first-run `WelcomeMoment`
 * (`useProjectInvitationQueue`); while a first-run moment owns the screen
 * (`useFirstRunTakeover`: the welcome, which presents the invitation itself,
 * or the vocal-range prompt) this dialog waits.
 * @module features/notifications/components/ProjectInvitationDialog
 */

import React, { useState } from "react";
import { useTranslation } from "react-i18next";

import { useFirstRunTakeover } from "@/features/dashboard/hooks/useFirstRunTakeover";
import { FactList, type Fact } from "@/shared/ui/composites/FactList";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";

import {
  useProjectInvitationQueue,
  type ProjectInvitationQueueItem,
} from "../hooks/useProjectInvitationQueue";
import {
  eventKindContext,
  formatEventMoment,
  voiceLineLabel,
  voiceScopeOf,
} from "../lib/notificationFormat";
import { DialogSection, QueuePosition } from "./NotificationDialogParts";

const InvitationBody = ({ item }: { readonly item: ProjectInvitationQueueItem }): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const { metadata } = item;
  const rehearsals = metadata.rehearsals ?? [];
  const program = metadata.program ?? [];

  // Named inside the programme's own scope: a part that is the only tenor line
  // anywhere in this concert reads "Tenor", not "Tenor 1". Deduplicated after
  // collapsing, since two numbered lines can resolve to one name.
  const voiceScope = voiceScopeOf(metadata);
  const voiceParts = Array.from(
    new Set(
      (metadata.voice_lines ?? [])
        .map((code) => voiceLineLabel(t, code, voiceScope))
        .filter(Boolean),
    ),
  ).join(", ");
  const callTime = formatEventMoment(
    {
      starts_at: metadata.call_time_at,
      starts_at_display: metadata.call_time_display,
      timezone: metadata.timezone,
    },
    i18n.language,
    t,
  );

  const facts: Fact[] = [
    {
      id: "inviter",
      label: t("notifications.invitation_toast.fact_inviter", "Zaprasza"),
      value: metadata.inviter_name || t("common.management", "Zarząd"),
    },
    {
      id: "dates",
      label: t("notifications.invitation_toast.fact_dates", "Termin"),
      // The canonical moment in the reader's language, as the bell's row and
      // the call time below say it; `date_range` only for rows that lack one.
      value: formatEventMoment(metadata, i18n.language, t, metadata.date_range),
    },
    {
      id: "location",
      label: t("notifications.invitation_toast.fact_location", "Miejsce"),
      value: metadata.location,
    },
    {
      id: "call",
      label: t("notifications.invitation_toast.fact_call", "Zbiórka"),
      value: callTime,
    },
    {
      id: "part",
      label: t("notifications.invitation_toast.fact_part", "Twoja partia"),
      value: voiceParts,
    },
  ].filter((fact) => Boolean(fact.value));

  return (
    <div className="flex flex-col gap-6 pb-3">
      <FactList facts={facts} gutter="dialog" />

      {metadata.description && (
        <Text as="p" size="sm" color="graphite" className="whitespace-pre-line">
          {metadata.description}
        </Text>
      )}

      {/* The rehearsals are the real price of saying yes. Under the
          publication model this is the only message that states them before
          the answer, so they are shown in full, not summarised. */}
      {rehearsals.length > 0 && (
        <DialogSection
          title={t("notifications.invitation_toast.rehearsals", "Próby")}
          size={rehearsals.length}
        >
          {rehearsals.map((rehearsal) => {
            const detail = [
              rehearsal.location,
              rehearsal.focus,
              rehearsal.is_mandatory === false
                ? t("notifications.invitation_toast.optional", "nieobowiązkowa")
                : "",
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <li key={rehearsal.rehearsal_id} className="border-t border-hairline py-2">
                <Text as="p" size="sm">
                  {formatEventMoment(rehearsal, i18n.language, t)}
                </Text>
                {detail && (
                  <Text as="p" size="sm" color="graphite">
                    {detail}
                  </Text>
                )}
              </li>
            );
          })}
        </DialogSection>
      )}

      {program.length > 0 && (
        <DialogSection
          title={t("notifications.invitation_toast.program", "Program")}
          size={program.length}
        >
          {program.map((title, index) => (
            <li key={`${index}-${title}`} className="border-t border-hairline py-2">
              <Text as="p" size="sm">
                {title}
              </Text>
            </li>
          ))}
        </DialogSection>
      )}
    </div>
  );
};

export const ProjectInvitationDialog = (): React.JSX.Element => {
  const { t } = useTranslation();
  const takeover = useFirstRunTakeover();
  const { current, pendingCount, accept, decline, defer } = useProjectInvitationQueue({
    offerPushOnAccept: true,
  });

  // The last invitation shown stays in the dialog while it leaves, so the
  // exit does not play over an empty sheet once the queue runs out.
  const [shown, setShown] = useState<ProjectInvitationQueueItem | null>(current);
  if (current !== null && current !== shown) setShown(current);

  const isOpen = current !== null && takeover === null;

  return (
    <SheetDialog
      isOpen={isOpen}
      onClose={defer}
      anchor="record"
      focusOnOpen="dialog"
      title={shown?.metadata.project_name ?? ""}
      description={
        shown
          ? t("notifications.invitation_toast.title", {
              context: eventKindContext(shown.metadata.event_kind),
            })
          : undefined
      }
      actions={<QueuePosition count={pendingCount} />}
      footer={
        <>
          <Button variant="ghost" onClick={decline}>
            {t("notifications.invitation_toast.decline")}
          </Button>
          <Button variant="primary" onClick={accept}>
            {t("notifications.invitation_toast.accept")}
          </Button>
        </>
      }
    >
      {shown && <InvitationBody key={shown.notificationId} item={shown} />}
    </SheetDialog>
  );
};
