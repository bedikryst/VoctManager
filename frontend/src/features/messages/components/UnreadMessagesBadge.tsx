/**
 * @file UnreadMessagesBadge.tsx
 * @description Unread-conversation count for navigation surfaces (the rail, the
 * phone dock, the "Więcej" sheet, the command palette). The server counts 1:1
 * threads AND project channels into one figure, so this matches the inbox rather
 * than a subset of it. A count is a measurement, so it is an ink pill, never gold
 * or crimson. Self-gating: renders nothing at zero.
 *
 * `pip` sits on an icon's corner and needs a `relative` slot: solid ink, with
 * the desk's ring, so it cuts cleanly out of the glyph under it. `inline` ends
 * a row of words (the rail from 1280 px), where nothing lies under it, so it is
 * the bare figure in ink: beside the places' graphite that is mark enough, and
 * a pill would be the loudest thing in the rail.
 * @module features/messages/components
 */

import React from "react";

import { Label } from "@/shared/ui/primitives/typography";
import { cn } from "@/shared/lib/utils";
import { useUnreadThreadCount } from "../api/messages.queries";

interface UnreadMessagesBadgeProps {
  readonly placement?: "pip" | "inline";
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
          : "text-ethereal-ink",
        className,
      )}
    >
      <Label
        size={placement === "pip" ? "xs" : "sm"}
        color="inherit"
        weight={placement === "pip" ? "semibold" : "medium"}
        className="leading-none tabular-nums"
      >
        {unread > 9 ? "9+" : unread}
      </Label>
    </span>
  );
};
