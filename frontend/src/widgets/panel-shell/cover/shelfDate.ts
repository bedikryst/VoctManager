/**
 * @file shelfDate.ts
 * @description A shelf tab's second line: the weekday and the date with no
 * year ("niedziela 11 października"). The parts come from `Intl` in the
 * reader's language and order, joined by spaces, so the Polish month keeps its
 * genitive and no comma stands after the weekday.
 * @module widgets/panel-shell/cover/shelfDate
 */

export const formatShelfDate = (iso: string, language: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(language || "pl", { weekday: "long", day: "numeric", month: "long" })
    .formatToParts(date)
    .filter((part) => part.type !== "literal")
    .map((part) => part.value)
    .join(" ");
};
