/**
 * @file CollectionHistory.tsx
 * @description The last changes to the offline tallies: which source, the
 * figure it was set to, who set it and when. A public money figure typed by
 * hand goes live unreviewed, and this trail is the control that allows it. The
 * full trail stays in the admin; the desk shows the recent end, as lines on
 * hairlines under the form's sans heading.
 * @module features/copydesk/components/CollectionHistory
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { formatLocalizedDateTime } from "@/shared/lib/time/intl";
import { FormSection } from "@/shared/ui/composites/FormSection";
import { Text } from "@/shared/ui/primitives/typography";
import { formatPln } from "../lib/collection";
import type { CollectionRevision } from "../types/collection.dto";

interface CollectionHistoryProps {
  readonly revisions: readonly CollectionRevision[];
}

export const CollectionHistory = ({
  revisions,
}: CollectionHistoryProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const language = i18n.language || "pl";

  return (
    <FormSection heading={t("copy_desk.collection.history_title", "Ostatnie zmiany")}>
      {revisions.length === 0 ? (
        <Text color="muted">
          {t("copy_desk.collection.history_empty", "Nikt jeszcze niczego nie zmienił.")}
        </Text>
      ) : (
        <ul className="flex flex-col divide-y divide-hairline border-y border-hairline">
          {revisions.map((revision) => (
            <li
              key={revision.id}
              className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
            >
              <Text className="tabular-nums">
                {`${t(`copy_desk.collection.source.${revision.source}.label`)} · ${formatPln(
                  revision.amount,
                  language,
                )} · ${t("copy_desk.collection.donor_count", {
                  count: revision.donors,
                  defaultValue: "{{count}} darczyńców",
                })}`}
              </Text>
              <Text size="sm" color="muted">
                {`${formatLocalizedDateTime(
                  revision.created_at,
                  {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  },
                  language,
                )} · ${
                  revision.user_name ??
                  t("copy_desk.collection.history_initial", "stan początkowy")
                }`}
              </Text>
            </li>
          ))}
        </ul>
      )}
    </FormSection>
  );
};

CollectionHistory.displayName = "CollectionHistory";
