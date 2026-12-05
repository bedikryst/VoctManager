/**
 * @file NotificationDialogParts.tsx
 * @description What the dialogs raised by a notification (the invitation, the
 * delegation briefing) share inside `SheetDialog`: a section with a sans
 * sub-heading, as `FormSection` heads a form's section, and its size beside it;
 * and the queue's position beside the close button while more than one waits.
 * @module features/notifications/components/NotificationDialogParts
 */

import React, { useId } from "react";
import { useTranslation } from "react-i18next";

import { Text } from "@/shared/ui/primitives/typography";

interface DialogSectionProps {
  readonly title: string;
  /** The number of lines, beside the title; omitted where it says nothing. */
  readonly size?: number;
  /** The section's `<li>` lines, each drawing its own hairline above it. */
  readonly children: React.ReactNode;
}

export const DialogSection = ({ title, size, children }: DialogSectionProps): React.JSX.Element => {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <Text as="h3" id={headingId} size="base" weight="semibold" className="mb-1.5">
        {title}
        {size !== undefined && (
          <Text as="span" size="sm" weight="normal" color="graphite" className="ml-2 tabular-nums">
            {size}
          </Text>
        )}
      </Text>
      <ul className="border-b border-hairline">{children}</ul>
    </section>
  );
};

/** "1 z 3" while more than one waits; nothing for a single item. */
export const QueuePosition = ({ count }: { readonly count: number }): React.JSX.Element | null => {
  const { t } = useTranslation();
  if (count < 2) return null;
  return (
    <Text as="span" size="sm" color="graphite" className="tabular-nums">
      {t("notifications.queue_position", { count, defaultValue: "1 z {{count}}" })}
    </Text>
  );
};
