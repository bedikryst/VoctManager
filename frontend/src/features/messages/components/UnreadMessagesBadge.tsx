/**
 * @file UnreadMessagesBadge.tsx
 * @description Unread-conversation count for navigation surfaces (the rail, the
 * phone dock, the "Więcej" sheet, the command palette). The server counts 1:1
 * threads AND project channels into one figure, so this matches the inbox rather
 * than a subset of it. A count is a measurement, so it is an ink pill, never gold
 * or crimson. Self-gating: renders nothing at zero.
 *
 * `pip` sits on an icon's corner and needs a `relative` slot; its ring is the
 * desk's, so it cuts cleanly out of the glyph under it. `inline` ends a labelled
 * row (the rail from 1280 px).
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
        "flex items-center justify-center rounded-full bg-ethereal-ink text-ethereal-alabaster",
        placement === "pip"
          ? "absolute -right-1.5 -top-1.5 h-4 min-w-4 px-1 ring-2 ring-score-desk"
          : "h-4.5 min-w-5 px-1.5",
        className,
      )}
    >
      <Label
        size={placement === "pip" ? "xs" : "caption"}
        color="inherit"
        weight="semibold"
        className="leading-none tabular-nums"
      >
        {unread > 9 ? "9+" : unread}
      </Label>
    </span>
  );
};
