/**
 * @file notificationPreferenceGroups.ts
 * @description The client half of the preference-group map: the assembly of the
 * server's matrix into ordered, non-empty sections. Membership, order and the
 * recommended baseline are the backend's (notifications/delivery.py) — nothing here re-decides them, so the ledger a
 * reader operates and the policy the router applies cannot drift apart. Labels
 * and descriptions live in i18n (settings.notifications.groups.* / .type_desc.*).
 * @module settings/constants/notificationPreferenceGroups
 */
import type {
  NotificationGroupId,
  NotificationPreferenceDTO,
  NotificationPreferenceGroupDTO,
  NotificationPreferenceMatrixDTO,
} from "@/features/notifications/types/notifications.dto";

export type { NotificationGroupId };

export interface NotificationPreferenceGroup extends NotificationPreferenceGroupDTO {
  preferences: NotificationPreferenceDTO[];
}

/**
 * Assembles the server's matrix into render-ready sections, in the order the
 * server declared and keeping each group's row order. A group the response
 * declares but leaves empty is dropped rather than rendered as a control over
 * nothing; a row naming a group the response never declared is dropped for the
 * same reason — it would be a switch nobody could reach.
 */
export const groupNotificationPreferences = (
  matrix: NotificationPreferenceMatrixDTO | undefined,
): NotificationPreferenceGroup[] => {
  if (!matrix) return [];

  const buckets = new Map<NotificationGroupId, NotificationPreferenceDTO[]>();
  for (const pref of matrix.preferences) {
    const bucket = buckets.get(pref.group) ?? [];
    bucket.push(pref);
    buckets.set(pref.group, bucket);
  }

  return matrix.groups
    .filter((group) => (buckets.get(group.id)?.length ?? 0) > 0)
    .map((group) => ({
      ...group,
      preferences: buckets.get(group.id) ?? [],
    }));
};
