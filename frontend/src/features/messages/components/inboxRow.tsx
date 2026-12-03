/**
 * @file inboxRow.tsx
 * @description What the inbox's two lists (project channels and threads) share:
 * the row's frame on the sheet and the unread mark. A conversation is a row
 * parted from the next by a hairline, never a tile, and unread is an ink dot,
 * because gold on this page belongs to the one primary action.
 * @module features/messages/components/inboxRow
 */

import React from "react";

/** A conversation's row: full width, a hairline under it, the current one tinted in ink. */
export const INBOX_ROW =
  "block w-full border-b border-hairline px-2 py-2.5 text-left outline-none transition-colors hover:bg-ethereal-ink/3 focus-ring-inset";

export const InboxUnreadDot: React.FC<{ label: string }> = ({ label }) => (
  <span
    role="img"
    aria-label={label}
    className="inline-block h-1.75 w-1.75 shrink-0 self-center rounded-full bg-ethereal-ink"
  />
);
