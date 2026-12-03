/**
 * @file monthGroups.ts
 * @description Kalendarz's months: consecutive dates under the month they fall
 * in, the year joining a month outside the current one. Both roles' lists
 * head their dates with these (`SectionLabel`).
 * @module features/schedule/lib/monthGroups
 */

import { formatLocalizedDate } from "@/shared/lib/time/intl";

export interface MonthGroup<T> {
  readonly key: string;
  readonly label: string;
  readonly items: T[];
}

export const groupByMonth = <T>(
  items: readonly T[],
  dateOf: (item: T) => Date,
  language: string,
): MonthGroup<T>[] => {
  const thisYear = new Date().getFullYear();
  const groups: MonthGroup<T>[] = [];
  for (const item of items) {
    const date = dateOf(item);
    const key = `${date.getFullYear()}-${date.getMonth()}`;
    const last = groups.at(-1);
    if (last && last.key === key) {
      last.items.push(item);
      continue;
    }
    const month = formatLocalizedDate(
      date,
      date.getFullYear() === thisYear ? { month: "long" } : { month: "long", year: "numeric" },
      language,
    );
    groups.push({ key, label: month.charAt(0).toLocaleUpperCase(language) + month.slice(1), items: [item] });
  }
  return groups;
};
