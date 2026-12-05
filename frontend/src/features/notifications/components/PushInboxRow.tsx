/**
 * @file PushInboxRow.tsx
 * @description One quiet line at the top of the notification centre, saying
 * whether this device can receive push and offering the one step that changes
 * it. It is the permanent counterpart of the contextual offer: it never
 * interrupts, it is only there when the member is already looking at their
 * notifications, so it carries no pacing and no dismissal.
 *
 * Each "off" state names its own remedy, because they are fixed in different
 * places: not yet enabled is one tap here, blocked is the browser's own site
 * settings, and an Apple device in a browser tab needs the Home Screen app first.
 * The not-yet-enabled line names what the member is missing rather than the
 * technology: "push" means nothing to most of the choir. On the bell's sheet it
 * is a sentence with its act after it, an underlined ink word, over a hairline:
 * no box, glyph or gold, since it asks for nothing the member came to do.
 * @module features/notifications/components/PushInboxRow
 */
import React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { cn } from "@/shared/lib/utils";
import { Text } from "@/shared/ui/primitives/typography";
import { usePushDeviceSummary } from "../api/devices";
import { usePushNotifications } from "../hooks/usePushNotifications";

type RowState =
  | { kind: "enable"; elsewhere: boolean }
  | { kind: "blocked" }
  | { kind: "install" }
  | null;

interface PushInboxRowProps {
  /** Closes the notification surface before a route change takes the member away. */
  readonly onNavigate: () => void;
}

export const PushInboxRow = ({ onNavigate }: PushInboxRowProps): React.JSX.Element | null => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { availability, permission, isSubscribed, isResolved, isLoading, subscribe, sendTest } =
    usePushNotifications();

  const offersEnable =
    isResolved && availability.kind === "ready" && permission !== "denied" && !isSubscribed;
  const { data: summary } = usePushDeviceSummary(offersEnable);

  const state: RowState = (() => {
    if (!isResolved) return null;
    if (availability.kind === "unsupported" && availability.reason === "ios-not-standalone") {
      return { kind: "install" };
    }
    if (availability.kind !== "ready" || isSubscribed) return null;
    if (permission === "denied") return { kind: "blocked" };
    return { kind: "enable", elsewhere: (summary?.active_devices ?? 0) > 0 };
  })();

  if (state === null) return null;

  const goTo = (path: string): void => {
    onNavigate();
    navigate(path);
  };

  const message =
    state.kind === "enable"
      ? state.elsewhere
        ? t("notifications.push.inbox.elsewhere")
        : t("notifications.push.inbox.off")
      : state.kind === "blocked"
        ? t("notifications.push.inbox.blocked")
        : t("notifications.push.inbox.install");

  const act =
    state.kind === "enable"
      ? {
          label: t("notifications.push.nudge.enable"),
          run: () => {
            void subscribe().then((enabled) => {
              if (enabled) void sendTest();
            });
          },
        }
      : state.kind === "install"
        ? { label: t("notifications.push.nudge.show_how"), run: () => goTo("/panel/settings/app") }
        : {
            label: t("notifications.push.inbox.how_to_unblock"),
            run: () => goTo("/panel/settings/notifications"),
          };
  const busy = state.kind === "enable" && isLoading;

  return (
    <div className="flex flex-wrap items-center gap-x-3 border-b border-hairline py-2.5">
      <Text color="graphite" className="leading-snug">
        {message}
      </Text>
      <button
        type="button"
        onClick={act.run}
        disabled={busy}
        aria-busy={busy || undefined}
        className={cn(
          "inline-flex min-h-11 items-center rounded-chip text-sm font-medium text-ethereal-ink underline decoration-hairline-strong underline-offset-4 outline-none transition-colors hover:decoration-ethereal-ink focus-ring lg:min-h-9",
          busy && "opacity-60",
        )}
      >
        {act.label}
      </button>
    </div>
  );
};
