/**
 * @file planPublication.ts
 * @description When an evening's plan counts as changed since the choir was
 * sent it, the one rule the plan's caption and the page head's gold
 * (`usePlanPublication`) both read.
 * @module features/rehearsals/lib/planPublication
 */

/**
 * Any row created, edited, moved or deleted after the last send. A deletion
 * leaves no surviving row to carry a newer stamp, so the rehearsal's own
 * `plan_changed_at` is what is compared.
 */
export const isChangedSinceSend = (
  announcedAt: string | null,
  changedAt: string | null,
): boolean =>
  announcedAt !== null &&
  changedAt !== null &&
  new Date(changedAt).getTime() > new Date(announcedAt).getTime();
