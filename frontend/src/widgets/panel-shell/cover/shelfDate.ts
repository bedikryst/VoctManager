/**
 * @file shelfDate.ts
 * @description A shelf tab's second line: the weekday and the date with no
 * year ("sobota, 5 grudnia"), set by `Intl` in the reader's language, so it
 * reads as every other date on the screen does and the Polish month keeps its
 * genitive.
 * @module widgets/panel-shell/cover/shelfDate
 */

export const formatShelfDate = (iso: string, language: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(language || "pl", { weekday: "long", day: "numeric", month: "long" }).format(date);
};
