/**
 * @file CustomAdminMessageToast.tsx
 * @description A message the ensemble's managers wrote, raised as a toast once
 * per unread message. It is a slip like every toast (`PanelToaster` lays the
 * surface) and lays out only its content: its level in a word first ("Pilne"
 * in crimson, "Ważne" in ink, "Informacja" in graphite), the title, who wrote
 * it, the message whole, then its link and `Oznacz jako przeczytane`. An urgent
 * message stays until it is answered; the others leave after fourteen seconds
 * and wait in the bell. Its own close lays it aside unread.
 * @module features/notifications/components
 */
import React, { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { ExternalLink, X } from "lucide-react";

import {
  useNotifications,
  useMarkNotificationRead,
} from "../api/notifications.queries";
import type {
  CustomAdminMessageMetadata,
  NotificationDTO,
} from "../types/notifications.dto";
import { Text } from "@/shared/ui/primitives/typography";
import { Button } from "@/shared/ui/primitives/Button";
import { useAuth } from "@/app/providers/AuthProvider";

type Level = NotificationDTO["level"];

const LEVEL_COLOR: Record<Level, "graphite" | "default" | "crimson"> = {
  INFO: "graphite",
  WARNING: "default",
  URGENT: "crimson",
};

export const CustomAdminMessageToast: React.FC = () => {
  const { user } = useAuth();
  const { t } = useTranslation();
  const { data: notifications = [] } = useNotifications(!!user);
  const { mutate: markAsRead } = useMarkNotificationRead();
  const shownToastsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const pending = notifications.filter(
      (n) => n.notification_type === "CUSTOM_ADMIN_MESSAGE" && !n.is_read,
    );

    pending.forEach((notification) => {
      if (shownToastsRef.current.has(notification.id)) return;
      shownToastsRef.current.add(notification.id);

      const meta = notification.metadata as CustomAdminMessageMetadata;
      const level: Level = notification.level in LEVEL_COLOR ? notification.level : "INFO";

      toast.custom(
        (toastId) => (
          <div className="flex w-full min-w-0 flex-col">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <Text
                  as="span"
                  size="sm"
                  weight="semibold"
                  color={LEVEL_COLOR[level]}
                >
                  {t(`notifications.levels.${level}`)}
                </Text>
                <Text size="md" weight="semibold" className="mt-1 leading-snug">
                  {meta.title}
                </Text>
                <Text size="sm" color="muted" className="mt-0.5">
                  {t("notifications.custom_message.from", { name: meta.sender_name })}
                </Text>
              </div>
              <button
                type="button"
                onClick={() => toast.dismiss(toastId)}
                aria-label={t("common.close", "Zamknij")}
                className="-mr-2 -mt-1.5 grid size-9 shrink-0 place-items-center rounded-control text-ethereal-graphite outline-none transition-colors hover:bg-ethereal-ink/5 hover:text-ethereal-ink focus-ring"
              >
                <X size={16} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>

            <Text color="graphite" className="mt-2 whitespace-pre-line leading-relaxed">
              {meta.message}
            </Text>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              {meta.cta_url ? (
                <a
                  href={meta.cta_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-chip text-sm font-medium text-ethereal-ink underline decoration-hairline-strong underline-offset-4 transition-colors hover:decoration-ethereal-ink focus-ring"
                >
                  {meta.cta_label ?? t("notifications.custom_message.open_link")}
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              ) : (
                <span />
              )}
              <Button
                variant="outline"
                size="sm"
                className="ml-auto"
                onClick={() => {
                  toast.dismiss(toastId);
                  markAsRead(notification.id);
                }}
              >
                {t("notifications.custom_message.mark_read")}
              </Button>
            </div>
          </div>
        ),
        {
          // URGENT must be acknowledged: it stays on screen until the user acts.
          // Lower levels also wait in the bell, so the toast leaves by itself
          // instead of stacking into a pile on every load.
          duration: level === "URGENT" ? Infinity : 14000,
          id: notification.id,
        },
      );
    });
  }, [notifications, markAsRead, t]);

  return null;
};
