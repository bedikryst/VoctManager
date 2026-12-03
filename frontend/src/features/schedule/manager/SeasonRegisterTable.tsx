/**
 * @file SeasonRegisterTable.tsx
 * @description The season's register (`.ai/04` § Inside the sheet, "Attendance
 * reads as a register"): one strip of marks per singer across the season's
 * evenings, grouped by the canon's sections, each project a run of columns
 * signed over its run and parted from the next by a gap. The marks spend no
 * hue: present a warm neutral bar, late the same bar cut short at the top (an
 * arrival after the start), excused hollow, absent ink, a seat nobody entered
 * a dot, an evening that did not call the singer a rule. Hovering a mark names
 * the singer, the evening and the state; a bulk fill reads as presence and
 * says `wpisane zbiorczo` there. The figures at the right are the register's
 * table: lateness, absences, excuses and the rate on the canon's scale.
 *
 * On a phone a singer is two lines: the name with the rate, the strip under it.
 * A season of many evenings narrows the columns before the register scrolls.
 * @module features/schedule/manager/SeasonRegisterTable
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { VOICE_SECTIONS } from "@/features/artists/constants/voiceSections";
import { RATE_TONE_TEXT } from "@/features/rehearsals/constants/attendanceMeta";
import { cn } from "@/shared/lib/utils";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { Caption, Text } from "@/shared/ui/primitives/typography";
import type { SeasonEvening, SeasonMark, SeasonRegister } from "../types/managerCalendar.dto";
import type { SeasonSection, SeasonTally } from "./seasonRegister";

/** The dot before a section's name, the one place the register spends its hue. */
const SECTION_DOT: Readonly<Record<string, string>> = {
  incense: "bg-ethereal-incense",
  amethyst: "bg-ethereal-amethyst",
  lapis: "bg-ethereal-lapis",
  sage: "bg-ethereal-sage",
};

interface Density {
  /** The column's width, the phone's and the desk's. */
  readonly cell: string;
  readonly bar: string;
  /** The day over each column; dropped where two digits no longer fit. */
  readonly days: string;
}

const PHONE_DENSITY = [
  { upTo: 14, cell: "w-5", bar: "w-2.5", days: "" },
  { upTo: 22, cell: "w-3.5", bar: "w-2", days: "max-md:invisible" },
  { upTo: Infinity, cell: "w-3", bar: "w-1.5", days: "max-md:invisible" },
] as const;

const DESK_DENSITY = [
  { upTo: 18, cell: "md:w-6", bar: "md:w-2.75", days: "" },
  { upTo: 28, cell: "md:w-5", bar: "md:w-2.5", days: "" },
  { upTo: 40, cell: "md:w-4", bar: "md:w-2", days: "" },
  { upTo: Infinity, cell: "md:w-3.5", bar: "md:w-1.75", days: "md:invisible" },
] as const;

/**
 * Columns narrow as the season fills, on the phone sooner than on the desk, so
 * a singer's line keeps its rate on screen; past the narrowest the register
 * scrolls.
 */
const densityOf = (evenings: number): Density => {
  const phone = PHONE_DENSITY.find((step) => evenings <= step.upTo) ?? PHONE_DENSITY[2];
  const desk = DESK_DENSITY.find((step) => evenings <= step.upTo) ?? DESK_DENSITY[3];
  return {
    cell: cn(phone.cell, desk.cell),
    bar: cn(phone.bar, desk.bar),
    days: cn(phone.days, desk.days),
  };
};

// The name gives way first, down to a surname's width, before the register scrolls.
const ROW_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 md:grid-cols-[minmax(9rem,14.5rem)_max-content_5rem_5.5rem_7rem_4.5rem] md:gap-x-5";

export const rateTone = (tally: SeasonTally): "unknown" | "low" | "normal" =>
  tally.rate === null ? "unknown" : tally.low ? "low" : "normal";

/** A project's run of columns; `index` is the evening's place in every strip. */
interface RunOfColumns {
  readonly projectId: string;
  readonly title: string;
  readonly evenings: { readonly evening: SeasonEvening; readonly index: number }[];
}

const runsOf = (register: SeasonRegister): RunOfColumns[] => {
  const titles = new Map(register.projects.map((project) => [project.id, project.title]));
  const runs: RunOfColumns[] = [];
  register.evenings.forEach((evening, index) => {
    const last = runs.at(-1);
    if (last && last.projectId === evening.project) {
      last.evenings.push({ evening, index });
      return;
    }
    runs.push({ projectId: evening.project, title: titles.get(evening.project) ?? "", evenings: [{ evening, index }] });
  });
  return runs;
};

interface MarkProps {
  readonly mark: SeasonMark | null;
  readonly tip: string | undefined;
  readonly density: Density;
}

/** One mark, its cell the hover target; drawn from the cell's foot. */
const Mark = ({ mark, tip, density }: MarkProps): React.JSX.Element => {
  const shape =
    mark === null
      ? cn("h-px bg-ethereal-ink/25", density.bar)
      : mark.status === null
        ? "mb-2 size-1 rounded-full bg-ethereal-graphite/70"
        : mark.status === "ABSENT"
          ? cn("h-5 rounded-xs bg-ethereal-ink", density.bar)
          : mark.status === "EXCUSED"
            ? cn("h-5 rounded-xs border-2 border-ethereal-incense/70", density.bar)
            : mark.status === "LATE"
              ? cn("h-2.75 rounded-xs bg-ethereal-incense/50", density.bar)
              : cn("h-5 rounded-xs bg-ethereal-incense/50", density.bar);
  return (
    <span title={tip} className={cn("flex h-5 shrink-0 items-end justify-center", density.cell)}>
      <span className={cn("block", shape)} />
    </span>
  );
};

interface SeasonRegisterTableProps {
  readonly register: SeasonRegister;
  readonly sections: readonly SeasonSection[];
}

export const SeasonRegisterTable = ({ register, sections }: SeasonRegisterTableProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const density = densityOf(register.evenings.length);
  const runs = runsOf(register);
  const titles = new Map(register.projects.map((project) => [project.id, project.title]));

  const dateOf = (evening: SeasonEvening, options: Intl.DateTimeFormatOptions): string =>
    formatLocalizedDate(evening.date_time, options, i18n.language, evening.timezone);

  const stateWord = (mark: SeasonMark): string => {
    switch (mark.status) {
      case "PRESENT":
        return t("schedule.season.mark.present", "obecność");
      case "LATE":
        return mark.minutes_late
          ? t("schedule.season.mark.late_minutes", "spóźnienie {{minutes}} min", { minutes: mark.minutes_late })
          : t("schedule.season.mark.late", "spóźnienie");
      case "EXCUSED":
        return t("schedule.season.mark.excused", "usprawiedliwiona nieobecność");
      case "ABSENT":
        return t("schedule.season.mark.absent", "nieobecność");
      default:
        return t("schedule.season.mark.gap", "bez wpisu");
    }
  };

  const tipOf = (name: string, mark: SeasonMark | null, evening: SeasonEvening): string | undefined => {
    if (mark === null) return undefined;
    const parts = [
      dateOf(evening, { day: "numeric", month: "long" }),
      titles.get(evening.project) ?? "",
      stateWord(mark),
      mark.filled_in_bulk && mark.recorded_at
        ? t("schedule.season.mark.bulk", "wpisane zbiorczo {{date}}", {
            date: formatLocalizedDate(mark.recorded_at, { day: "2-digit", month: "2-digit" }, i18n.language),
          })
        : null,
    ].filter(Boolean);
    return `${name}: ${parts.join(", ")}`;
  };

  const strip = (marks: readonly (SeasonMark | null)[], name: string): React.ReactNode => (
    <span aria-hidden="true" className="flex gap-3 md:gap-5">
      {runs.map((run) => (
        <span key={run.projectId} className="flex">
          {run.evenings.map(({ evening, index }) => (
            <Mark key={evening.id} mark={marks[index] ?? null} tip={tipOf(name, marks[index] ?? null, evening)} density={density} />
          ))}
        </span>
      ))}
    </span>
  );

  const figure = (count: number): string => (count > 0 ? String(count) : "");
  const sectionName = (section: SeasonSection): string => {
    const presentation = VOICE_SECTIONS.find((candidate) => candidate.key === section.key);
    return presentation
      ? t(presentation.labelKey, presentation.defaultLabel)
      : t("schedule.season.no_section", "Poza sekcjami");
  };

  return (
    <div className="overflow-x-auto">
      <div className="min-w-max md:min-w-0">
        {/* The projects over their runs of columns, then the evenings' days. */}
        <div className={cn(ROW_GRID, "pb-1")} aria-hidden="true">
          <span className="hidden md:block" />
          <span className="col-span-2 flex gap-3 md:col-span-1 md:gap-5">
            {runs.map((run) => (
              // The run's width is its columns'; the title takes that width
              // and truncates inside it, its whole name in the hover.
              <span key={run.projectId} className="relative flex flex-col pt-2" title={run.title}>
                <span className="absolute inset-x-1.5 top-0 h-1 border-x border-t border-ethereal-ink/25" />
                <Text
                  as="span"
                  size="sm"
                  className="block w-0 min-w-full truncate px-0.5 text-center font-serif italic text-ethereal-graphite"
                >
                  {run.title}
                </Text>
                <span className="flex">
                  {run.evenings.map(({ evening }) => (
                    <span key={evening.id} className={density.cell} />
                  ))}
                </span>
              </span>
            ))}
          </span>
          <span className="hidden md:block" />
          <span className="hidden md:block" />
          <span className="hidden md:block" />
          <span className="hidden md:block" />
        </div>
        <div className={cn(ROW_GRID, "border-b border-hairline pb-1.5 pt-1")}>
          <span className="hidden md:block" />
          <span aria-hidden="true" className="col-span-2 flex gap-3 md:col-span-1 md:gap-5">
            {runs.map((run) => (
              <span key={run.projectId} className="flex">
                {run.evenings.map(({ evening }) => (
                  <Caption
                    key={evening.id}
                    color="muted"
                    title={dateOf(evening, { day: "numeric", month: "long", weekday: "long" })}
                    className={cn("text-center tabular-nums", density.cell, density.days)}
                  >
                    {dateOf(evening, { day: "numeric" })}
                  </Caption>
                ))}
              </span>
            ))}
          </span>
          {[
            t("schedule.season.col.late", "Spóźnienia"),
            t("schedule.season.col.absent", "Nieobecności"),
            t("schedule.season.col.excused", "Usprawiedliwione"),
          ].map((label) => (
            <Caption key={label} color="muted" className="hidden text-right md:block">
              {label}
            </Caption>
          ))}
          <Caption color="muted" className="hidden text-right md:block">
            {t("schedule.season.col.rate", "Obecność")}
          </Caption>
        </div>

        {sections.map((section) => {
          const presentation = VOICE_SECTIONS.find((candidate) => candidate.key === section.key) ?? null;
          return (
            <section key={section.key ?? "none"} aria-label={sectionName(section)}>
              <div className="flex items-center gap-2.5 border-b border-hairline pb-2 pt-4.5">
                {presentation && (
                  <span aria-hidden="true" className={cn("size-2 rounded-full", SECTION_DOT[presentation.accent])} />
                )}
                <Text as="span" size="sm" weight="medium" className="text-ethereal-ink">
                  {sectionName(section)}
                </Text>
                <Text as="span" size="sm" color="muted" className="tabular-nums">
                  {section.members.length}
                </Text>
              </div>
              <ul>
                {section.members.map(({ singer, tally }) => {
                  const name = `${singer.first_name} ${singer.last_name}`;
                  const tone = rateTone(tally);
                  const rate = tally.rate === null ? "—" : `${tally.rate} %`;
                  return (
                    <li key={singer.artist} className={cn(ROW_GRID, "min-h-8 gap-y-1.5 border-b border-hairline py-1.5 md:py-1")}>
                      <Text as="span" size="sm" color="muted" className="truncate">
                        <Text as="span" size="sm" weight="medium" className="text-ethereal-ink">
                          {singer.last_name}
                        </Text>{" "}
                        {singer.first_name}
                      </Text>
                      <span className="order-last col-span-2 md:order-none md:col-span-1">{strip(singer.marks, name)}</span>
                      <Text as="span" size="sm" color="graphite" className="hidden text-right tabular-nums md:block">
                        {figure(tally.late)}
                      </Text>
                      <Text as="span" size="sm" color="graphite" className="hidden text-right tabular-nums md:block">
                        {figure(tally.absent)}
                      </Text>
                      <Text as="span" size="sm" color="graphite" className="hidden text-right tabular-nums md:block">
                        {figure(tally.excused)}
                      </Text>
                      <Text as="span" size="sm" className={cn("text-right tabular-nums", RATE_TONE_TEXT[tone])}>
                        {rate}
                      </Text>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
};

/** The marks' key, above the register; it decodes shapes and carries no counts. */
export const SeasonLegend = (): React.JSX.Element => {
  const { t } = useTranslation();
  const density: Density = { cell: "w-4", bar: "w-2.75", days: "" };
  const key = (mark: SeasonMark | null, label: string): React.ReactNode => (
    <span key={label} className="inline-flex items-center gap-1.5">
      <Mark mark={mark} tip={undefined} density={density} />
      <Caption color="muted">{label}</Caption>
    </span>
  );
  return (
    <p className="mb-4 flex flex-wrap gap-x-5 gap-y-2">
      {key({ status: "PRESENT" }, t("schedule.season.legend.present", "obecność"))}
      {key({ status: "LATE" }, t("schedule.season.legend.late", "spóźnienie"))}
      {key({ status: "EXCUSED" }, t("schedule.season.legend.excused", "usprawiedliwiona"))}
      {key({ status: "ABSENT" }, t("schedule.season.legend.absent", "nieobecność"))}
      {key({ status: null }, t("schedule.season.legend.gap", "bez wpisu"))}
      {key(null, t("schedule.season.legend.not_called", "bez wezwania"))}
    </p>
  );
};
