/**
 * @file ThreadList.tsx
 * @description Inbox list of threads, as rows on the sheet parted by hairlines.
 * One row per conversation: the counterpart's avatar, the subject in the sans
 * (a thread is a conversation, not a work), an ink unread dot and weight, a
 * relative stamp, the counterpart and the snippet, and only when the thread has
 * left OPEN a sentence-case status chip. OPEN is the resting state and says nothing.
 * @module features/messages/components
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { FolderOpen } from "lucide-react";

import { Avatar } from "@/shared/ui/composites/Avatar";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Text, Label } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import { relativeStamp } from "../lib/time";
import type { ThreadStatus, ThreadSummary } from "../types/messages.dto";
import { InboxUnreadDot, INBOX_ROW } from "./inboxRow";

/** OPEN is deliberately absent: the resting state of a conversation is silence. */
const STATUS_LABEL: Partial<Record<ThreadStatus, { key: string; fallback: string }>> = {
  RESOLVED: { key: "messages.status.resolved", fallback: "Zamknięty" },
  ARCHIVED: { key: "messages.status.archived", fallback: "Archiwum" },
};

interface ThreadListProps {
  /** Never empty — every caller gates on length and owns its own empty state. */
  threads: ThreadSummary[];
  activeId?: string;
  onSelect: (id: string) => void;
}

export const ThreadList: React.FC<ThreadListProps> = ({
  threads,
  activeId,
  onSelect,
}) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col">
      {threads.map((thread) => {
        // By side, not by role: a manager can be the artist of a thread.
        const counterpart = thread.viewer_is_party ? thread.assignee : thread.artist;
        const counterpartName =
          counterpart?.name ?? t("messages.list.management", "Zarząd");
        const isActive = thread.id === activeId;
        const status = STATUS_LABEL[thread.status];

        return (
          <button
            key={thread.id}
            type="button"
            onClick={() => onSelect(thread.id)}
            aria-current={isActive ? "true" : undefined}
            className={cn(
              INBOX_ROW,
              "grid grid-cols-[2rem_minmax(0,1fr)] items-start gap-x-3",
              isActive && "bg-ethereal-ink/5",
            )}
          >
            <Avatar size="sm" src={counterpart?.avatar_url} name={counterpartName} />

            <span className="flex min-w-0 flex-col">
              <span className="flex items-baseline gap-2">
                {thread.unread && (
                  <InboxUnreadDot label={t("messages.list.unread", "Nieprzeczytane")} />
                )}
                {thread.context_type === "PROJECT" && (
                  <FolderOpen
                    size={12}
                    className="shrink-0 self-center text-ethereal-graphite"
                    aria-label={t("messages.context.project", "Projekt")}
                  />
                )}
                <Text
                  as="span"
                  size="sm"
                  color="default"
                  weight={thread.unread ? "semibold" : "medium"}
                  className="min-w-0 flex-1 truncate"
                >
                  {thread.subject}
                </Text>
                <Label size="xs" color="muted" className="shrink-0 tabular-nums">
                  {relativeStamp(thread.last_message_at, t)}
                </Label>
              </span>

              <Text as="span" size="xs" color="muted" className="mt-1 block truncate">
                {thread.snippet ? `${counterpartName}: ${thread.snippet}` : counterpartName}
              </Text>
              {status && (
                <Badge variant="neutral" className="mt-1.5 self-start py-0.5">
                  {t(status.key, status.fallback)}
                </Badge>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
};
