/**
 * @file ChannelList.tsx
 * @description Inbox section listing the project channels the user belongs to,
 * as rows on the sheet parted by hairlines. A channel has no monogram: its title
 * in Cormorant says it is a project, since a project is a work. Unread is an ink
 * dot and weight, never gold. The row carries the last message's snippet and a
 * relative stamp; the member count belongs to the open channel, not the list.
 * A finished or cancelled project's channel that stands above the inbox's
 * `Archiwum` fold (it has unread messages) says why with a chip; inside the
 * fold the fold says it.
 * @module features/messages/components
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/shared/ui/primitives/Badge";
import { Heading, Text, Label } from "@/shared/ui/primitives/typography";
import { PROJECT_STATUS } from "@/features/projects/constants/projectDomain";
import { cn } from "@/shared/lib/utils";
import { relativeStamp } from "../lib/time";
import type { ChannelSummary } from "../types/messages.dto";
import { InboxUnreadDot, INBOX_ROW } from "./inboxRow";

interface ChannelListProps {
  channels: ChannelSummary[];
  activeId?: string;
  onSelect: (id: string) => void;
  /** Chip a closed project's channel; off inside the `Archiwum` fold. */
  marksClosed?: boolean;
}

export const ChannelList: React.FC<ChannelListProps> = ({
  channels,
  activeId,
  onSelect,
  marksClosed = true,
}) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col">
      {channels.map((channel) => {
        const isActive = channel.id === activeId;
        return (
          <button
            key={channel.id}
            type="button"
            onClick={() => onSelect(channel.id)}
            aria-current={isActive ? "true" : undefined}
            className={cn(INBOX_ROW, isActive && "bg-ethereal-ink/5")}
          >
            <span className="flex items-baseline gap-2">
              {channel.unread && <InboxUnreadDot label={t("messages.list.unread", "Nieprzeczytane")} />}
              <Heading
                as="span"
                size="xl"
                weight={channel.unread ? "semibold" : "medium"}
                className="min-w-0 flex-1 truncate leading-tight"
              >
                {channel.project_name}
              </Heading>
              {channel.last_message_at && (
                <Label size="xs" color="muted" className="shrink-0 tabular-nums">
                  {relativeStamp(channel.last_message_at, t)}
                </Label>
              )}
            </span>
            {channel.snippet && (
              <Text size="xs" color="muted" className="mt-1 block truncate">
                {channel.snippet}
              </Text>
            )}
            {marksClosed && channel.project_status === PROJECT_STATUS.DONE && (
              <Badge variant="neutral" className="mt-1.5 py-0.5">
                {t("messages.channel.chip_done", "Zakończony")}
              </Badge>
            )}
            {marksClosed && channel.project_status === PROJECT_STATUS.CANCELLED && (
              <Badge variant="neutral" className="mt-1.5 py-0.5">
                {t("messages.channel.chip_cancelled", "Odwołany")}
              </Badge>
            )}
          </button>
        );
      })}
    </div>
  );
};
