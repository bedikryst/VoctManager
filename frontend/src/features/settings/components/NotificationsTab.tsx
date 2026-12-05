/**
 * @file NotificationsTab.tsx
 * @description Powiadomienia: this device's push first, as a section with its
 * state in one sentence and its act (`Włącz powiadomienia` is the page's gold
 * while push is on offer), then the ledger of what reaches the member by
 * e-mail and push. Each group ("what you committed to", "someone writing to
 * you", "materials and reminders") is one row with its two switches; the
 * per-event rows behind it open under `Szczegóły`. Rows lie on hairlines, the
 * switches are ink, and turning a recommended channel off says what it costs
 * instead of blocking it. `Co dostanę?` beside the title opens examples of what
 * these settings actually deliver, composed by the server.
 * @module settings/NotificationsTab
 */
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import * as Tooltip from "@radix-ui/react-tooltip";

import {
  useNotificationPreferences,
  useRestoreRecommendedPreferences,
  useUpdateGroupChannel,
  useUpdatePreference,
} from "@/features/notifications/api/preferences";
import {
  useMarkPushEmailOfferSeen,
  useSettingsData,
  useUpdateDigestSettings,
} from "@/features/settings/api/settings.queries";
import { usePushNotifications } from "@/features/notifications/hooks/usePushNotifications";
import { usePushDeviceSummary } from "@/features/notifications/api/devices";
import { PushPermissionPrimer } from "@/features/notifications/components/PushPermissionPrimer";
import type { NotificationPreferenceDTO } from "@/features/notifications/types/notifications.dto";
import {
  groupChannelState,
  isPreferenceCustomized,
  nextGroupChannelValue,
  type GroupChannelState,
  type PreferenceChannel,
} from "@/features/notifications/lib/preferences";
import {
  groupNotificationPreferences,
  type NotificationGroupId,
  type NotificationPreferenceGroup,
} from "@/features/settings/constants/notificationPreferenceGroups";
import { DeliveryPreviewModal } from "@/features/settings/components/DeliveryPreviewModal";
import { ConfirmModal } from "@/shared/ui/composites/ConfirmModal";
import { FormSection } from "@/shared/ui/composites/FormSection";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import { Select } from "@/shared/ui/primitives/Select";
import { LockedSwitch, Switch } from "@/shared/ui/primitives/Switch";
import { Text } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import { SettingsLoading, SettingsSection } from "./SettingsSection";

type TFunc = ReturnType<typeof useTranslation>["t"];

/** Whole hours of the day, as a clock reads them — language-neutral. */
const DIGEST_HOURS = Array.from({ length: 24 }, (_, hour) => ({
  value: String(hour),
  label: `${String(hour).padStart(2, "0")}:00`,
}));

/** The grid a group's control, its detail rows and the column headers all lay out
 *  on, so the two channel columns line up down the whole ledger. Written as whole
 *  literal class names — Tailwind scans source text, so a composed one never
 *  reaches the stylesheet. */
const channelGrid = (showPush: boolean) =>
  showPush ? "sm:grid-cols-[1fr_100px_100px]" : "sm:grid-cols-[1fr_100px]";

const channelHeaderGrid = (showPush: boolean) =>
  showPush ? "grid-cols-[1fr_100px_100px]" : "grid-cols-[1fr_100px]";

interface ChannelCellsProps {
  t: TFunc;
  showPushColumn: boolean;
  canManagePush: boolean;
  emailState: GroupChannelState;
  pushState: GroupChannelState;
  onToggle: (channel: PreferenceChannel, state: GroupChannelState) => void;
  emailLabel: string;
  pushLabel: string;
  /** Set while no device takes push: the switch then governs the e-mail that
   *  stands in for it, and the column has to say so. */
  pushCaption?: string;
}

/**
 * The two channel columns, shared by a group's control and its detail rows.
 * `sm:contents` dissolves the wrapper into the parent grid on desktop while
 * keeping the cells as one labelled block on mobile.
 */
const ChannelCells: React.FC<ChannelCellsProps> = ({
  t,
  showPushColumn,
  canManagePush,
  emailState,
  pushState,
  onToggle,
  emailLabel,
  pushLabel,
  pushCaption,
}) => (
  <div className="flex flex-col gap-3 sm:contents">
    <div className="flex items-center justify-between sm:justify-center">
      <Text size="sm" color="graphite" className="sm:hidden">
        {t("settings.notifications.table.email")}
      </Text>
      <Switch state={emailState} ariaLabel={emailLabel} onToggle={() => onToggle("email_enabled", emailState)} />
    </div>

    {showPushColumn && (
      <div className="flex items-center justify-between sm:justify-center">
        {/* A phone has no column head, so this label is the only place its
            reader learns what the switch governs. */}
        <Text size="sm" color="graphite" className="sm:hidden">
          {t("settings.notifications.table.push")}
          {pushCaption && <span className="text-ethereal-graphite/80">{`, ${pushCaption}`}</span>}
        </Text>
        {canManagePush ? (
          <Switch state={pushState} ariaLabel={pushLabel} onToggle={() => onToggle("push_enabled", pushState)} />
        ) : (
          // Push is available but not switched on here yet: a locked switch
          // whose tooltip points at the device section above.
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <span className="flex" tabIndex={0} aria-label={t("settings.notifications.tooltips.activate_first")}>
                <LockedSwitch />
              </span>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                side="left"
                sideOffset={6}
                className="z-popover max-w-55 bg-ethereal-ink px-3 py-1.5 text-center text-xs leading-snug text-ethereal-marble"
              >
                {t("settings.notifications.tooltips.activate_first")}
                <Tooltip.Arrow className="fill-ethereal-ink" />
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        )}
      </div>
    )}
  </div>
);

type HeroVariant = "subscribed" | "ready" | "denied" | "unsupported" | "misconfigured";

export const NotificationsTab: React.FC = () => {
  const { t } = useTranslation();
  const { data: matrix, isLoading } = useNotificationPreferences();
  const updateMutation = useUpdatePreference();
  const groupChannelMutation = useUpdateGroupChannel();
  const restoreMutation = useRestoreRecommendedPreferences();
  const { data: settings } = useSettingsData();
  const digestMutation = useUpdateDigestSettings();
  const markOfferSeen = useMarkPushEmailOfferSeen();
  const {
    availability,
    permission,
    isSubscribed,
    isLoading: pushLoading,
    isSendingTest,
    subscribe,
    unsubscribe,
    sendTest,
  } = usePushNotifications();
  const { data: pushSummary } = usePushDeviceSummary();

  const [primerOpen, setPrimerOpen] = useState(false);
  const [unsubConfirmOpen, setUnsubConfirmOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  // Every group's control is visible from the start — it is the decision the page
  // exists for. The per-event rows behind it open on request, so the ledger reads
  // as three choices (five for a manager) rather than a wall of near-synonyms.
  const [expanded, setExpanded] = useState<ReadonlySet<NotificationGroupId>>(
    () => new Set<NotificationGroupId>(),
  );
  const [restoringGroup, setRestoringGroup] = useState<NotificationGroupId | null>(null);
  // Set only by a test push the server reports as *delivered*. Session state on
  // purpose: it is evidence gathered a moment ago about this device, not a fact
  // about the account, and the account-level answer is the stamp below.
  const [pushProven, setPushProven] = useState(false);

  const pushGranted = availability.kind === "ready" && permission === "granted" && isSubscribed;
  const emailMasterEnabled = settings?.profile?.email_notifications_enabled ?? true;
  // Per-type push is account-level, and while no device takes it the server
  // mails push-first events instead — so the push switch is also that e-mail's:
  // OFF on a type means neither. A member in that state keeps the lever in any
  // browser, including one that cannot push at all, like an iPhone in Safari.
  // With e-mail muted there is no stand-in and the switch governs nothing yet.
  const emailStandsIn = emailMasterEnabled && pushSummary?.active_devices === 0;
  const canManagePushColumn = pushGranted || emailStandsIn;
  const pushCaption = emailStandsIn
    ? t("settings.notifications.table.push_by_email")
    : undefined;

  if (isLoading) return <SettingsLoading />;

  const heroVariant: HeroVariant = (() => {
    if (availability.kind === "misconfigured") return "misconfigured";
    if (availability.kind === "unsupported") return "unsupported";
    if (permission === "denied") return "denied";
    if (pushGranted) return "subscribed";
    return "ready";
  })();

  // Push has two very different "off" states. When it is merely not-yet-activated
  // ("ready") we keep the column as a locked teaser. When it is fundamentally
  // unavailable here (denied / unsupported / misconfigured) push will never fire
  // from this browser, so the column collapses and the hero carries the single
  // explanation — unless e-mail is standing in for push, when the column is the
  // member's control over that e-mail.
  const showPushColumn =
    heroVariant === "subscribed" || heroVariant === "ready" || emailStandsIn;

  const groups = groupNotificationPreferences(matrix);

  // The digest is the shape of the team group's e-mail, so it has something to
  // shape only while at least one of those types is e-mailed. The team group is
  // itself manager-only, which keeps the panel off every other reader's ledger.
  const teamEmailOn =
    groups.find((group) => group.id === "team")?.preferences.some((pref) => pref.email_enabled) ??
    false;

  const offerAnswered = Boolean(settings?.profile?.push_email_offer_seen_at);

  // Asked once, and only on evidence. Every condition is load-bearing: a proven
  // delivery (not a subscription, which browsers rotate and silently expire),
  // e-mail still doing work, and no answer on record for this account.
  const showPushEmailOffer = pushProven && emailMasterEnabled && !offerAnswered;

  const runTestPush = async () => {
    const delivered = await sendTest();
    if (delivered > 0) setPushProven(true);
  };

  const handlePrimerAccept = async () => {
    const ok = await subscribe();
    setPrimerOpen(false);
    if (ok) {
      // Auto-fire a test push so the user gets immediate, tangible confirmation.
      void runTestPush();
    }
  };

  const handleMuteEmail = async () => {
    // The master switch, never the ledger rows. Muting by rewriting preferences
    // would erase decisions the member actually made — and there is no way to
    // tell those from rows the router minted at a default — so the granular
    // ledger survives underneath, ready for the day they switch e-mail back on.
    await digestMutation.mutateAsync({ email_notifications_enabled: false });
    await markOfferSeen.mutateAsync();
  };

  const handleKeepEmail = async () => {
    await markOfferSeen.mutateAsync();
  };

  const handleUnmuteEmail = async () => {
    await digestMutation.mutateAsync({ email_notifications_enabled: true });
  };

  const handleUnsubscribeConfirm = async () => {
    await unsubscribe();
    setUnsubConfirmOpen(false);
  };

  const toggleExpanded = (id: NotificationGroupId) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleRowToggle = (
    pref: NotificationPreferenceDTO,
    patch: { email_enabled?: boolean; push_enabled?: boolean },
  ) => updateMutation.mutate({ notification_type: pref.notification_type, ...patch });

  const handleGroupToggle = (
    group: NotificationPreferenceGroup,
    channel: PreferenceChannel,
    state: GroupChannelState,
  ) =>
    groupChannelMutation.mutate({
      rows: group.preferences,
      channel,
      value: nextGroupChannelValue(state),
    });

  const handleRestore = (group: NotificationPreferenceGroup) => {
    setRestoringGroup(group.id);
    restoreMutation.mutate(
      { rows: group.preferences, includePush: showPushColumn },
      { onSettled: () => setRestoringGroup(null) },
    );
  };

  return (
    <Tooltip.Provider delayDuration={200}>
      <SettingsSection
        id="notifications"
        lede={t("settings.notifications.description")}
        actions={
          <Button variant="ghost" onClick={() => setPreviewOpen(true)}>
            {t("settings.notifications.preview.open")}
          </Button>
        }
      >
        <PushDevice
          variant={heroVariant}
          availability={availability}
          isLoading={pushLoading}
          isSendingTest={isSendingTest}
          onActivate={() => setPrimerOpen(true)}
          onDeactivate={() => setUnsubConfirmOpen(true)}
          onSendTest={runTestPush}
        >
          {showPushEmailOffer && (
            <PushEmailOffer
              t={t}
              isBusy={digestMutation.isPending || markOfferSeen.isPending}
              onMute={handleMuteEmail}
              onKeep={handleKeepEmail}
            />
          )}
        </PushDevice>

        <section aria-labelledby="notification-ledger">
          <Text as="h3" id="notification-ledger" size="base" weight="semibold" className="mb-2">
            {t("settings.notifications.ledger_title")}
          </Text>

          {!emailMasterEnabled && (
            <EmailMutedNotice t={t} isBusy={digestMutation.isPending} onUnmute={handleUnmuteEmail} />
          )}

          <Text size="sm" color="muted" className="max-w-2xl">
            {t("settings.notifications.in_app_note")}
          </Text>
          {/* Account-wide, not this device: the server mails push-first events
              only while none of the member's devices takes a push. */}
          {emailStandsIn && (
            <Text size="sm" color="muted" className="mt-1.5 max-w-2xl">
              {t("settings.notifications.email_stands_in")}
            </Text>
          )}

          <div
            className={cn(
              "mt-6 hidden gap-4 border-b border-hairline-strong pb-2 sm:grid",
              channelHeaderGrid(showPushColumn),
            )}
          >
            <span />
            <Text size="sm" color="graphite" className="text-center">
              {t("settings.notifications.table.email")}
            </Text>
            {showPushColumn && (
              <div className="text-center">
                <Text size="sm" color="graphite">
                  {t("settings.notifications.table.push")}
                </Text>
                {pushCaption && (
                  <Text size="xs" color="muted" className="mt-0.5 leading-tight">
                    {pushCaption}
                  </Text>
                )}
              </div>
            )}
          </div>

          <div className="max-sm:mt-4">
            {groups.map((group) => (
              <PreferenceGroupPanel
                key={group.id}
                group={group}
                t={t}
                expanded={expanded.has(group.id)}
                onToggleExpanded={() => toggleExpanded(group.id)}
                showPushColumn={showPushColumn}
                canManagePush={canManagePushColumn}
                pushCaption={pushCaption}
                onGroupToggle={(channel, state) => handleGroupToggle(group, channel, state)}
                onRowToggle={handleRowToggle}
                onRestore={() => handleRestore(group)}
                isRestoring={restoreMutation.isPending && restoringGroup === group.id}
              />
            ))}
            {/* Team operations is the last group, so the digest lands directly
                beneath the alerts whose e-mail it shapes. */}
            {teamEmailOn && <DigestPanel />}
          </div>
        </section>
      </SettingsSection>

      <DeliveryPreviewModal isOpen={previewOpen} onClose={() => setPreviewOpen(false)} />

      <PushPermissionPrimer
        isOpen={primerOpen}
        isLoading={pushLoading}
        onAccept={handlePrimerAccept}
        onDismiss={() => setPrimerOpen(false)}
      />

      <ConfirmModal
        isOpen={unsubConfirmOpen}
        title={t("settings.notifications.unsubscribe_modal.title")}
        description={t("settings.notifications.unsubscribe_modal.description")}
        onConfirm={handleUnsubscribeConfirm}
        onCancel={() => setUnsubConfirmOpen(false)}
        isLoading={pushLoading}
        confirmText={t("settings.notifications.actions.disable")}
        cancelText={t("settings.notifications.actions.cancel")}
        isDestructive
      />
    </Tooltip.Provider>
  );
};

interface PreferenceGroupPanelProps {
  group: NotificationPreferenceGroup;
  t: TFunc;
  expanded: boolean;
  onToggleExpanded: () => void;
  showPushColumn: boolean;
  canManagePush: boolean;
  pushCaption?: string;
  onGroupToggle: (channel: PreferenceChannel, state: GroupChannelState) => void;
  onRowToggle: (
    pref: NotificationPreferenceDTO,
    patch: { email_enabled?: boolean; push_enabled?: boolean },
  ) => void;
  onRestore: () => void;
  isRestoring: boolean;
}

const PreferenceGroupPanel: React.FC<PreferenceGroupPanelProps> = ({
  group,
  t,
  expanded,
  onToggleExpanded,
  showPushColumn,
  canManagePush,
  pushCaption,
  onGroupToggle,
  onRowToggle,
  onRestore,
  isRestoring,
}) => {
  const name = t(`settings.notifications.groups.${group.id}`);
  const hasCustomized = group.preferences.some((pref) =>
    isPreferenceCustomized(pref, showPushColumn),
  );

  const emailState = groupChannelState(group.preferences, "email_enabled");
  const pushState = groupChannelState(group.preferences, "push_enabled");
  const isPartial = emailState === "mixed" || (showPushColumn && pushState === "mixed");

  // Below its own recommendation, and said out loud. A reader may switch a
  // commitment out of their inbox — it is their inbox — but they should not
  // discover what that cost them from a missed call time.
  //
  // Only when the whole group is off: the sentence speaks for every member, and
  // under a mixed state it would claim silence about events that still e-mail.
  // A partial group is described by its chip and its rows' own markers instead.
  const showEmailConsequence = group.recommended_email && emailState === "off";

  const channelLabel = (channel: PreferenceChannel, state: GroupChannelState) =>
    t(
      state === "mixed"
        ? `settings.notifications.a11y.${channel === "email_enabled" ? "email" : "push"}_group_partial`
        : `settings.notifications.a11y.${channel === "email_enabled" ? "email" : "push"}_group`,
      { group: name },
    );

  return (
    <section className="border-b border-hairline py-5">
      <div className={cn("flex flex-col gap-y-4 sm:grid sm:items-start sm:gap-4", channelGrid(showPushColumn))}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Text weight="medium">{name}</Text>
            {isPartial && (
              <Badge variant="ink" className="shrink-0" title={t("settings.notifications.partial_hint")}>
                {t("settings.notifications.partial_badge")}
              </Badge>
            )}
          </div>
          <Text size="sm" color="muted" className="mt-1 max-w-2xl">
            {t(`settings.notifications.groups_desc.${group.id}`)}
          </Text>
        </div>

        <ChannelCells
          t={t}
          showPushColumn={showPushColumn}
          canManagePush={canManagePush}
          emailState={emailState}
          pushState={pushState}
          onToggle={onGroupToggle}
          emailLabel={channelLabel("email_enabled", emailState)}
          pushLabel={channelLabel("push_enabled", pushState)}
          pushCaption={pushCaption}
        />
      </div>

      {showEmailConsequence && (
        <Text size="sm" className="mt-3 max-w-2xl border-l-2 border-ethereal-ink pl-3">
          {t(`settings.notifications.groups_email_off.${group.id}`)}
        </Text>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onToggleExpanded}
          aria-expanded={expanded}
          className="-mx-1 flex items-center gap-1.5 rounded-chip px-1 py-1 text-ethereal-graphite outline-none transition-colors hover:text-ethereal-ink focus-ring"
        >
          <ChevronDown
            className={cn("h-4 w-4 transition-transform duration-200", !expanded && "-rotate-90")}
            aria-hidden="true"
          />
          <Text as="span" size="sm" color="inherit">
            {expanded
              ? t("settings.notifications.details_hide")
              : // `n`, not `count`: the number is parenthesised, so no locale
                // needs to agree with it and i18next's plural machinery would
                // only add suffixed keys nobody writes.
                t("settings.notifications.details_show", { n: group.preferences.length })}
          </Text>
        </button>

        {hasCustomized && (
          <Button variant="ghost" size="sm" onClick={onRestore} isLoading={isRestoring}>
            {t("settings.notifications.restore_recommended")}
          </Button>
        )}
      </div>

      {expanded && (
        <div className="mt-2 flex flex-col divide-y divide-hairline border-t border-hairline">
          {group.preferences.map((pref) => (
            <PreferenceRow
              key={pref.notification_type}
              pref={pref}
              t={t}
              showPushColumn={showPushColumn}
              canManagePush={canManagePush}
              pushCaption={pushCaption}
              onToggle={onRowToggle}
            />
          ))}
        </div>
      )}
    </section>
  );
};

interface PreferenceRowProps {
  pref: NotificationPreferenceDTO;
  t: TFunc;
  showPushColumn: boolean;
  canManagePush: boolean;
  pushCaption?: string;
  onToggle: (
    pref: NotificationPreferenceDTO,
    patch: { email_enabled?: boolean; push_enabled?: boolean },
  ) => void;
}

const PreferenceRow: React.FC<PreferenceRowProps> = ({
  pref,
  t,
  showPushColumn,
  canManagePush,
  pushCaption,
  onToggle,
}) => {
  const label = t(
    `settings.notifications.types.${pref.notification_type}`,
    pref.label || pref.notification_type.replace(/_/g, " "),
  );
  const description = t(`settings.notifications.type_desc.${pref.notification_type}`, "");
  const customized = isPreferenceCustomized(pref, showPushColumn);

  return (
    <div className={cn("flex flex-col gap-y-3 py-4 sm:grid sm:items-start sm:gap-4", channelGrid(showPushColumn))}>
      <div className="min-w-0 sm:pl-5">
        <div className="flex flex-wrap items-center gap-2">
          <Text size="sm">{label}</Text>
          {customized && (
            <Badge variant="ink" className="shrink-0" title={t("settings.notifications.customized_hint")}>
              {t("settings.notifications.customized_badge")}
            </Badge>
          )}
        </div>
        {description && (
          <Text size="sm" color="muted" className="mt-0.5 max-w-2xl">
            {description}
          </Text>
        )}
      </div>

      <ChannelCells
        t={t}
        showPushColumn={showPushColumn}
        canManagePush={canManagePush}
        emailState={pref.email_enabled ? "on" : "off"}
        pushState={pref.push_enabled ? "on" : "off"}
        onToggle={(channel, state) => onToggle(pref, { [channel]: state !== "on" })}
        emailLabel={t("settings.notifications.a11y.email", { event: label })}
        pushLabel={t("settings.notifications.a11y.push", { event: label })}
        pushCaption={pushCaption}
      />
    </div>
  );
};

interface PushEmailOfferProps {
  t: TFunc;
  isBusy: boolean;
  onMute: () => Promise<void>;
  onKeep: () => Promise<void>;
}

/**
 * The one-time offer to stop e-mailing a member push demonstrably reaches.
 *
 * It appears only after a test push the server confirms was *delivered*, which
 * is the whole design: e-mail is the fallback for readers nothing else can
 * reach, so it may only be withdrawn from someone shown to be reachable. Both
 * answers settle it for good — "Zostaw" is a real answer, not a postponement,
 * and a question that returns until it gets the answer we prefer is a nag.
 *
 * It stands under the device's sentence, which says push works here, and its
 * accepting act is gold: the device section shows no gold while push is on, and
 * nothing is lost here, since the notice its acceptance puts in place undoes it.
 */
const PushEmailOffer: React.FC<PushEmailOfferProps> = ({ t, isBusy, onMute, onKeep }) => (
  <div className="mt-6 max-w-2xl border-t border-hairline pt-5">
    <Text weight="medium">{t("settings.notifications.push_email_offer.title")}</Text>
    <Text color="muted" className="mt-1">
      {t("settings.notifications.push_email_offer.description")}
    </Text>
    <div className="mt-4 flex flex-wrap gap-2">
      <Button variant="primary" onClick={() => void onMute()} isLoading={isBusy}>
        {t("settings.notifications.push_email_offer.mute")}
      </Button>
      <Button variant="ghost" onClick={() => void onKeep()} disabled={isBusy}>
        {t("settings.notifications.push_email_offer.keep")}
      </Button>
    </div>
  </div>
);

interface EmailMutedNoticeProps {
  t: TFunc;
  isBusy: boolean;
  onUnmute: () => Promise<void>;
}

/**
 * The way back. Rendered whenever the master e-mail switch is off, from any
 * cause — the offer above, or an unsubscribe click the ESP reported, which used
 * to opt a member out with no route back inside the app at all.
 *
 * The ledger below stays visible and operable while this is up: its rows still
 * hold what the member chose per event, and turning e-mail back on restores
 * exactly that rather than a recommended baseline. The notice says so, because
 * a switched-off master over a ledger full of "on" toggles is otherwise a lie.
 */
const EmailMutedNotice: React.FC<EmailMutedNoticeProps> = ({ t, isBusy, onUnmute }) => (
  <div className="mb-5 flex flex-col gap-3 border-l-2 border-ethereal-ink pl-4 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
    <div className="min-w-0 max-w-2xl">
      <Text weight="medium">{t("settings.notifications.email_muted.title")}</Text>
      <Text size="sm" color="muted" className="mt-0.5">
        {t("settings.notifications.email_muted.description")}
      </Text>
    </div>
    <Button variant="outline" onClick={() => void onUnmute()} isLoading={isBusy} className="shrink-0 self-start">
      {t("settings.notifications.email_muted.restore")}
    </Button>
  </div>
);

interface PushDeviceProps {
  variant: HeroVariant;
  availability: ReturnType<typeof usePushNotifications>["availability"];
  isLoading: boolean;
  isSendingTest: boolean;
  onActivate: () => void;
  onDeactivate: () => void;
  onSendTest: () => void | Promise<void>;
  /** What follows from the state, under its sentence (the e-mail offer). */
  children?: React.ReactNode;
}

/**
 * This device's push, the page's first section: the state as a sentence and
 * its act. `Włącz powiadomienia` is gold, being what the state asks for; a
 * working push offers a test and the way out, neither gold. A browser that
 * blocks or cannot push says so and names the way round, with no act.
 */
const PushDevice: React.FC<PushDeviceProps> = ({
  variant,
  availability,
  isLoading,
  isSendingTest,
  onActivate,
  onDeactivate,
  onSendTest,
  children,
}) => {
  const { t } = useTranslation();
  const { title, description } = describe(variant, availability, t);

  return (
    <FormSection heading={t("settings.notifications.device_title")}>
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between md:gap-10">
        <div className="min-w-0 max-w-2xl">
          <Text weight="medium">{title}</Text>
          <Text color="muted" className="mt-1">
            {description}
          </Text>
          {variant === "denied" && (
            <Text size="sm" className="mt-2">
              {t("settings.notifications.actions.manual_change_required")}
            </Text>
          )}
        </div>

        {variant === "subscribed" && (
          <div className="flex shrink-0 flex-wrap gap-2 self-start">
            <Button variant="outline" onClick={onSendTest} isLoading={isSendingTest} disabled={isLoading}>
              {t("settings.notifications.actions.send_test")}
            </Button>
            <Button variant="ghost" onClick={onDeactivate} disabled={isLoading}>
              {t("settings.notifications.actions.disable")}
            </Button>
          </div>
        )}

        {variant === "ready" && (
          <Button variant="primary" onClick={onActivate} isLoading={isLoading} className="shrink-0 self-start">
            {t("settings.notifications.actions.enable")}
          </Button>
        )}
      </div>
      {children}
    </FormSection>
  );
};

/**
 * The shape of the team group's e-mail, bound directly beneath that group and
 * rendered only while one of its types is e-mailed. On, the routine reports
 * arrive as one e-mail a day at the chosen hour; off, each one arrives on its
 * own, at once. A withdrawal and an absence request for a rehearsal within 48
 * hours never wait for it. Push is not governed here at all — it is always
 * immediate — and the panel says so: a batching switch beside a push column
 * reads as batching both.
 */
const DigestPanel: React.FC = () => {
  const { t } = useTranslation();
  const { data: user } = useSettingsData();
  const updateDigest = useUpdateDigestSettings();

  if (!user?.profile) return null;

  const enabled = user.profile.digest_enabled ?? true;
  const hour = user.profile.digest_hour ?? 8;
  const timezone = user.profile.timezone;

  return (
    <section className="border-b border-hairline py-5">
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0 max-w-2xl">
          <Text weight="medium">{t("settings.notifications.digest.title")}</Text>
          <Text size="sm" color="muted" className="mt-1">
            {enabled
              ? t("settings.notifications.digest.description")
              : t("settings.notifications.digest.description_off")}
          </Text>
          <Text size="sm" color="muted" className="mt-1">
            {t("settings.notifications.digest.push_note")}
          </Text>
        </div>
        <Switch
          state={enabled ? "on" : "off"}
          ariaLabel={t("settings.notifications.digest.title")}
          onToggle={() => updateDigest.mutate({ digest_enabled: !enabled })}
        />
      </div>

      {enabled && (
        <div className="mt-4 flex flex-wrap items-end gap-x-5 gap-y-2">
          <div className="w-40">
            <Select
              label={t("settings.notifications.digest.hour_label")}
              value={String(hour)}
              onValueChange={(value) => updateDigest.mutate({ digest_hour: Number(value) })}
              options={DIGEST_HOURS}
            />
          </div>
          {timezone && (
            <Text size="sm" color="muted" className="pb-2.5">
              {t("settings.notifications.digest.timezone_note", { timezone })}
            </Text>
          )}
        </div>
      )}
    </section>
  );
};

function describe(variant: HeroVariant, availability: ReturnType<typeof usePushNotifications>["availability"], t: TFunc): { title: string; description: string } {
  switch (variant) {
    case "subscribed":
      return {
        title: t("settings.notifications.describe.subscribed_title"),
        description: t("settings.notifications.describe.subscribed_desc"),
      };
    case "ready":
      return {
        title: t("settings.notifications.describe.ready_title"),
        description: t("settings.notifications.describe.ready_desc"),
      };
    case "denied":
      return {
        title: t("settings.notifications.describe.denied_title"),
        description: t("settings.notifications.describe.denied_desc"),
      };
    case "unsupported":
      if (availability.kind === "unsupported" && availability.reason === "ios-not-standalone") {
        return {
          title: t("settings.notifications.describe.ios_title"),
          description: t("settings.notifications.describe.ios_desc"),
        };
      }
      if (availability.kind === "unsupported" && availability.reason === "insecure-context") {
        return {
          title: t("settings.notifications.describe.https_title"),
          description: t("settings.notifications.describe.https_desc"),
        };
      }
      return {
        title: t("settings.notifications.describe.unsupported_title"),
        description: t("settings.notifications.describe.unsupported_desc"),
      };
    case "misconfigured":
      return {
        title: t("settings.notifications.describe.misconfigured_title"),
        description: t("settings.notifications.describe.misconfigured_desc"),
      };
  }
}
