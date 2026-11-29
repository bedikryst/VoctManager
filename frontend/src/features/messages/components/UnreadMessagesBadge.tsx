/**
 * @file UnreadMessagesBadge.tsx
 * @description Unread-conversation count for navigation surfaces (the cover's
 * Wiadomości, the command palette). The server counts 1:1 threads AND project
 * channels into one figure, so this matches the inbox rather than a subset of
 * it. A count is a measurement, so it is a pill in ink, never gold or crimson,
 * and past nine it reads "9+", which keeps the phone's four words on one row.
 * Self-gating: renders nothing at zero.
 *
 * `pip` sits on an icon's corner and needs a `relative` slot: solid ink, with
 * the desk's ring, so it cuts cleanly out of the glyph under it. `cover` follows
 * a word on the cover: the cover's light ink, the figure in the cover's dark.
 * @module features/messages/components
 */

import React from "react";

import { Label } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import { useUnreadThreadCount } from "../api/messages.queries";

interface UnreadMessagesBadgeProps {
  readonly placement?: "pip" | "cover";
  readonly className?: string;
}

export const UnreadMessagesBadge: React.FC<UnreadMessagesBadgeProps> = ({
  placement = "pip",
  className,
}) => {
  const { data: unread = 0 } = useUnreadThreadCount();
  if (unread <= 0) return null;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex items-center justify-center",
        placement === "pip"
          ? "absolute -right-1.5 -top-1.5 h-4 min-w-4 rounded-full bg-ethereal-ink px-1 text-ethereal-alabaster ring-2 ring-score-desk"
          : "h-4.5 min-w-4.5 rounded-full bg-folder-ink px-1.25 text-folder",
        className,
      )}
    >
      <Label
        size="xs"
        color="inherit"
        weight="semibold"
        className="leading-none tabular-nums"
      >
        {unread > 9 ? "9+" : unread}
      </Label>
    </span>
  );
};
