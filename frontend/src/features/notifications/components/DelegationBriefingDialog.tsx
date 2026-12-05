/**
 * @file DelegationBriefingDialog.tsx
 * @description The moment somebody learns they are running a rehearsal in the
 * conductor's place, and what that actually opens for them. A `SheetDialog`:
 * the project's name as its title, who entrusted the role under it, the
 * conductor's note as a quotation, what the role opens as lines, the next
 * rehearsal and how long the role lasts as facts.
 *
 * It parts company with the invitation at the foot. An invitation waits for a
 * decision and has two answers; a delegation has already happened, so there is
 * one way forward in gold and a quiet `Rozumiem`.
 *
 * The body lists what was granted and nothing else. A withheld scope renders no
 * line: the line IS the permission, and there is no greyed-out version of a
 * door that is locked. One sentence at the end states the boundary, once,
 * because "you are running the rehearsal" is easily heard as "you now manage
 * this project", and that is exactly what it is not.
 *
 * It waits while an invitation is on the sheet (a question goes before an
 * instruction) and while a first-run moment owns the screen.
 * @module features/notifications/components/DelegationBriefingDialog
 */

import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { useFirstRunTakeover } from "@/features/dashboard/hooks/useFirstRunTakeover";
import { rehearsalPagePath } from "@/features/projects/lib/projectHubRoutes";
import { FactList, type Fact } from "@/shared/ui/composites/FactList";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";

import {
  useDelegationBriefingQueue,
  type DelegationBriefingItem,
} from "../hooks/useDelegationBriefingQueue";
import { useProjectInvitationQueue } from "../hooks/useProjectInvitationQueue";
import { eventKindContext, formatEventMoment } from "../lib/notificationFormat";
import { DialogSection, QueuePosition } from "./NotificationDialogParts";

/** One granted scope, as the briefing states it. */
interface ScopeLine {
  readonly key: string;
  readonly title: string;
  readonly body: string;
}

const BriefingBody = ({ item }: { readonly item: DelegationBriefingItem }): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const { metadata } = item;
  const nextRehearsal = metadata.next_rehearsal ?? null;

  // Only what was actually granted. Order runs from the thing that changes how
  // they prepare, through what they will do in the room, to what they can open.
  const scopes: ScopeLine[] = [];
  if (metadata.can_see_leader_marks) {
    scopes.push({
      key: "marks",
      title: t("notifications.delegation.scope_marks", "Oznaczenia dyrygenta"),
      body: t(
        "notifications.delegation.scope_marks_body",
        "Na nutach tego projektu zobaczysz wskazówki, które dyrygent zapisał dla prowadzącego próbę. Nikt inny w chórze ich nie widzi.",
      ),
    });
  }
  if (metadata.can_take_roll_call) {
    scopes.push({
      key: "roll_call",
      title: t("notifications.delegation.scope_roll_call", "Obecność"),
      body: t(
        "notifications.delegation.scope_roll_call_body",
        "Odhaczysz obecność na próbach tego projektu, także za innych śpiewaków.",
      ),
    });
  }
  // Said with what it shows: planning opens the programme even when the
  // materials were withheld, and the grant is where the reader learns that.
  if (metadata.can_manage_led_rehearsals) {
    scopes.push({
      key: "planning",
      title: t("notifications.delegation.scope_planning", "Plan prób"),
      body: t(
        "notifications.delegation.scope_planning_body",
        "Ułożysz plan prób, które prowadzisz, i wyślesz go chórzystom. Zobaczysz przy tym program projektu.",
      ),
    });
  }
  if (metadata.can_open_materials) {
    scopes.push({
      key: "materials",
      title: t("notifications.delegation.scope_materials", "Materiały"),
      body: t(
        "notifications.delegation.scope_materials_body",
        "Otworzysz nuty i program projektu, nawet jeśli sam w nim nie śpiewasz.",
      ),
    });
  }
  if (metadata.can_mark_for_choir) {
    scopes.push({
      key: "choir_marks",
      title: t("notifications.delegation.scope_choir_marks", "Uwagi dla chóru"),
      body: t(
        "notifications.delegation.scope_choir_marks_body",
        "To, co napiszesz na warstwie „Widoczne dla chóru”, zobaczy każdy śpiewak tego projektu, tak jak uwagi dyrygenta.",
      ),
    });
  }

  const facts: Fact[] = [];
  if (nextRehearsal) {
    facts.push({
      id: "next",
      label: t("notifications.delegation.fact_next", "Najbliższa próba"),
      value: formatEventMoment(nextRehearsal, i18n.language, t),
    });
  }
  facts.push({
    id: "until",
    label: t("notifications.delegation.fact_until", "Rola trwa"),
    value: metadata.expires_at_display
      ? t("notifications.delegation.until", {
          when: metadata.expires_at_display,
          defaultValue: "do {{when}}",
        })
      : t("notifications.delegation.until_close", "do zakończenia projektu"),
  });

  return (
    <div className="flex flex-col gap-6 pb-3">
      {/* The conductor's own words, where they left any. */}
      {metadata.note && (
        <blockquote className="border-l-2 border-hairline pl-3">
          <Text as="p" size="base" className="whitespace-pre-line">
            {metadata.note}
          </Text>
        </blockquote>
      )}

      {scopes.length > 0 && (
        <DialogSection title={t("notifications.delegation.opens", "Co to otwiera")}>
          {scopes.map(({ key, title, body }) => (
            <li key={key} className="border-t border-hairline py-2.5">
              <Text as="p" size="sm" weight="semibold">
                {title}
              </Text>
              <Text as="p" size="sm" color="graphite" className="mt-0.5">
                {body}
              </Text>
            </li>
          ))}
        </DialogSection>
      )}

      <FactList facts={facts} gutter="dialog" />

      {/* The boundary, said once. */}
      <Text as="p" size="sm" color="graphite">
        {t(
          "notifications.delegation.boundary",
          "Nie rozpatrujesz usprawiedliwień i nie edytujesz obsady. To zostaje u menedżerów.",
        )}
      </Text>
    </div>
  );
};

export const DelegationBriefingDialog = (): React.JSX.Element => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { current, pendingCount, acknowledge, defer } = useDelegationBriefingQueue();
  const { current: invitationOnStage } = useProjectInvitationQueue();
  const takeover = useFirstRunTakeover();

  // The last briefing shown stays in the dialog while it leaves.
  const [shown, setShown] = useState<DelegationBriefingItem | null>(current);
  if (current !== null && current !== shown) setShown(current);

  const isOpen = current !== null && invitationOnStage === null && takeover === null;
  const metadata = shown?.metadata;
  const nextRehearsal = metadata?.next_rehearsal ?? null;

  const openNext = (): void => {
    acknowledge();
    navigate(
      nextRehearsal && metadata
        ? rehearsalPagePath({
            projectId: metadata.project_id,
            rehearsalId: nextRehearsal.rehearsal_id,
            as: "leader",
          })
        : "/panel/schedule",
    );
  };

  return (
    <SheetDialog
      isOpen={isOpen}
      onClose={defer}
      anchor="record"
      focusOnOpen="dialog"
      title={metadata?.project_name ?? ""}
      description={
        metadata
          ? metadata.granted_by_name
            ? t("notifications.delegation.asked_by_lede", {
                name: metadata.granted_by_name,
                context: eventKindContext(metadata.event_kind),
              })
            : t("notifications.delegation.asked_lede", {
                context: eventKindContext(metadata.event_kind),
              })
          : undefined
      }
      actions={<QueuePosition count={pendingCount} />}
      footer={
        <>
          <Button variant="ghost" onClick={acknowledge}>
            {t("notifications.delegation.acknowledge", "Rozumiem")}
          </Button>
          <Button variant="primary" onClick={openNext}>
            {nextRehearsal
              ? t("notifications.delegation.open_lead_sheet", "Otwórz kartę wieczoru")
              : t("notifications.delegation.open_schedule", "Zobacz harmonogram")}
          </Button>
        </>
      }
    >
      {shown && <BriefingBody key={shown.notificationId} item={shown} />}
    </SheetDialog>
  );
};
