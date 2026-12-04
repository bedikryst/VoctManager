/**
 * @file SeasonRegisterTable.tsx
 * @description The season's register (`.ai/04` § Inside the sheet, "Attendance
 * reads as a register"): one strip of marks per singer across the season's
 * evenings, grouped by the canon's sections, each project a run of columns
 * signed over its run and parted from the next by a gap. The marks spend no
 * hue: present a warm neutral bar, late the same bar cut short at the top (an
 * arrival after the start), excused hollow, absent ink, a seat nobody entered
 * a dot, an evening that did not call the singer a rule. A tap or a click on a
 * mark opens its slip, naming the singer, the evening and the state; a bulk
 * fill reads as presence and says `wpisane zbiorczo` there. Given `onSetMark`,
 * the slip also writes the seat's state. The figures at the right are the
 * register's table: lateness, absences, excuses and the rate on the canon's
 * scale.
 *
 * On a phone a singer is two lines: the name with the rate, the strip under it.
 * A season of many evenings narrows the columns before the register scrolls;
 * where the days no longer fit, the head keeps each run's and each month's
 * first day.
 *
 * A project's Frekwencja lays the same table over its own evenings: the runs
 * are its months rather than projects, each column's day opens that evening's
 * roll, and a footer gives each evening's figures (`9 z 10`, the seats nobody
 * entered) on the desk, its columns wide enough to hold them. Figures, not a
 * bar: a bar would repeat the figure under it and the marks over it.
 * @module features/schedule/manager/SeasonRegisterTable
 */

import React from "react";
import * as RadixPopover from "@radix-ui/react-popover";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { SectionDot } from "@/features/artists/components/SectionDot";
import { VOICE_SECTIONS } from "@/features/artists/constants/voiceSections";
import { RATE_TONE_TEXT } from "@/features/rehearsals/constants/attendanceMeta";
import { cn } from "@/shared/lib/utils";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { Caption, Text } from "@/shared/ui/primitives/typography";
import type { AttendanceStatus } from "@/shared/types";
import type { SeasonEvening, SeasonMark, SeasonSinger } from "../types/managerCalendar.dto";
import type { RegisterGrid, SeasonSection, SeasonTally } from "./seasonRegister";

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

/** A project's register with its footer: columns wide enough for "9 z 10". */
const FOOTED_DESK_DENSITY = { upTo: 16, cell: "md:w-14", bar: "md:w-2.75", days: "" } as const;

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
const densityOf = (evenings: number, footed: boolean): Density => {
  const phone = PHONE_DENSITY.find((step) => evenings <= step.upTo) ?? PHONE_DENSITY[2];
  const desk =
    footed && evenings <= FOOTED_DESK_DENSITY.upTo
      ? FOOTED_DESK_DENSITY
      : (DESK_DENSITY.find((step) => evenings <= step.upTo) ?? DESK_DENSITY[3]);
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

/** A run of columns, a project's or a month's; `index` is the evening's place in every strip. */
interface RunOfColumns {
  readonly key: string;
  readonly title: string;
  /** The title where a phone's narrow run cannot hold it ("gru" for "grudzień"). */
  readonly shortTitle: string;
  readonly evenings: { readonly evening: SeasonEvening; readonly index: number }[];
}

const runsOf = (
  register: RegisterGrid,
  runOf: (evening: SeasonEvening) => { readonly key: string; readonly title: string; readonly shortTitle: string },
): RunOfColumns[] => {
  const runs: RunOfColumns[] = [];
  register.evenings.forEach((evening, index) => {
    const run = runOf(evening);
    const last = runs.at(-1);
    if (last && last.key === run.key) {
      last.evenings.push({ evening, index });
      return;
    }
    runs.push({ key: run.key, title: run.title, shortTitle: run.shortTitle, evenings: [{ evening, index }] });
  });
  return runs;
};

/** One evening's figures under its column. */
export interface EveningFooting {
  readonly attended: number;
  readonly called: number;
  /** Called seats nobody entered. */
  readonly gaps: number;
  /** Whether anyone was entered; an evening with no entry states no attendance. */
  readonly entered: boolean;
}

interface MarkProps {
  readonly mark: SeasonMark | null;
  readonly density: Density;
}

/** One mark's shape, drawn from its cell's foot. */
const Mark = ({ mark, density }: MarkProps): React.JSX.Element => {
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
    <span className={cn("flex h-5 shrink-0 items-end justify-center", density.cell)}>
      <span className={cn("block", shape)} />
    </span>
  );
};

/** The four states a slip writes, in the legend's order and words. */
const WRITABLE_STATES: readonly AttendanceStatus[] = ["PRESENT", "LATE", "EXCUSED", "ABSENT"];
const SLIP_MARK_DENSITY: Density = { cell: "w-4", bar: "w-2.75", days: "" };

interface MarkCellProps {
  readonly mark: SeasonMark | null;
  readonly density: Density;
  readonly name: string;
  /** The evening as the slip heads it: "sobota, 14 listopada, Pochwała Stworzenia II". */
  readonly evening: string;
  readonly state: string;
  /** Writes the seat's state; `null` clears it. Absent, the slip only reads. */
  readonly onSet?: (status: AttendanceStatus | null) => void;
  /** The evening's roll, named at the slip's foot. */
  readonly rollHref?: string;
}

/**
 * One mark as a target: a tap or a click opens a slip naming the singer, the
 * evening and the state, on a phone as on the desk. Where the register may
 * write, the slip carries the four states as the legend draws them, so a gap
 * or a wrong entry is put right from the register itself; an evening that did
 * not call the singer has nothing to write.
 */
const MarkCell = ({ mark, density, name, evening, state, onSet, rollHref }: MarkCellProps): React.JSX.Element => {
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const writable = onSet !== undefined && mark !== null;
  const legendWord: Record<AttendanceStatus, string> = {
    PRESENT: t("schedule.season.legend.present", "obecność"),
    LATE: t("schedule.season.legend.late", "spóźnienie"),
    EXCUSED: t("schedule.season.legend.excused", "usprawiedliwiona"),
    ABSENT: t("schedule.season.legend.absent", "nieobecność"),
  };
  const write = (status: AttendanceStatus | null): void => {
    setOpen(false);
    if (status !== (mark?.status ?? null)) onSet?.(status);
  };

  return (
    <RadixPopover.Root open={open} onOpenChange={setOpen}>
      <RadixPopover.Trigger asChild>
        <button
          type="button"
          aria-label={`${name}: ${evening}, ${state}`}
          className={cn(
            "relative flex h-5 shrink-0 items-end justify-center rounded-xs outline-none transition-colors focus-ring",
            "after:absolute after:inset-x-0 after:-inset-y-1.5 hover:bg-ethereal-ink/6 data-[state=open]:bg-ethereal-ink/8",
            density.cell,
          )}
        >
          <Mark mark={mark} density={density} />
        </button>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          side="bottom"
          align="center"
          sideOffset={8}
          collisionPadding={12}
          className="z-popover w-76 max-w-[calc(100vw-1.5rem)] origin-(--radix-popover-content-transform-origin) rounded-nested border border-hairline bg-ethereal-alabaster p-3.5 shadow-folio outline-none popover-motion"
        >
          <Text as="p" size="base" weight="medium" className="text-ethereal-ink">
            {name}
          </Text>
          <Text as="p" size="sm" color="graphite" className="mt-0.5">
            {evening}
          </Text>
          <Text as="p" size="sm" className="mt-2 text-ethereal-ink">
            {state}
          </Text>
          {writable && (
            <div
              role="group"
              aria-label={t("schedule.season.slip.write", "Wpis dla tej próby")}
              className="mt-3 grid grid-cols-2 gap-1"
            >
              {WRITABLE_STATES.map((status) => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={mark.status === status}
                  onClick={() => write(status)}
                  className="flex min-h-11 items-center gap-1.5 rounded-control px-1.5 text-left outline-none transition-colors hover:bg-ethereal-ink/4 focus-ring aria-pressed:bg-ethereal-ink/7"
                >
                  <Mark mark={{ status }} density={SLIP_MARK_DENSITY} />
                  <Text as="span" size="sm" className="text-ethereal-ink">
                    {legendWord[status]}
                  </Text>
                </button>
              ))}
            </div>
          )}
          {(rollHref || (writable && mark.status !== null)) && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-hairline pt-2.5">
              {rollHref && (
                <Link
                  to={rollHref}
                  className="rounded-chip text-sm text-ethereal-ink underline decoration-hairline-strong underline-offset-4 focus-ring"
                >
                  {t("schedule.season.slip.roll", "Lista obecności")}
                </Link>
              )}
              {writable && mark.status !== null && (
                <button
                  type="button"
                  onClick={() => write(null)}
                  className="rounded-chip text-sm text-ethereal-graphite outline-none hover:text-ethereal-ink focus-ring"
                >
                  {t("schedule.season.slip.clear", "Usuń wpis")}
                </button>
              )}
            </div>
          )}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
};

interface SeasonRegisterTableProps {
  readonly register: RegisterGrid;
  readonly sections: readonly SeasonSection[];
  /** `month` for one project's register, whose runs are its months. */
  readonly runsBy?: "project" | "month";
  /** Where a column's day leads: the evening's roll. */
  readonly eveningHref?: (evening: SeasonEvening) => string;
  /** Each evening's figures, drawn under its column on the desk. */
  readonly footing?: (evening: SeasonEvening) => EveningFooting | null;
  /** Writes one seat's state from its mark's slip; absent, the register only reads. */
  readonly onSetMark?: (singer: SeasonSinger, evening: SeasonEvening, status: AttendanceStatus | null) => void;
}

export const SeasonRegisterTable = ({
  register,
  sections,
  runsBy = "project",
  eveningHref,
  footing,
  onSetMark,
}: SeasonRegisterTableProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const density = densityOf(register.evenings.length, Boolean(footing));
  const titles = new Map(register.projects.map((project) => [project.id, project.title]));

  const dateOf = (evening: SeasonEvening, options: Intl.DateTimeFormatOptions): string =>
    formatLocalizedDate(evening.date_time, options, i18n.language, evening.timezone);

  const runs = runsOf(register, (evening) =>
    runsBy === "month"
      ? {
          key: dateOf(evening, { year: "numeric", month: "2-digit" }),
          title: dateOf(evening, { month: "long" }),
          shortTitle: dateOf(evening, { month: "short" }),
        }
      : { key: evening.project, title: titles.get(evening.project) ?? "", shortTitle: titles.get(evening.project) ?? "" },
  );

  const stateWord = (mark: SeasonMark | null): string => {
    if (mark === null) return t("schedule.season.mark.not_called", "bez wezwania");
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

  const eveningLine = (evening: SeasonEvening): string =>
    [dateOf(evening, { weekday: "long", day: "numeric", month: "long" }), titles.get(evening.project) ?? ""]
      .filter(Boolean)
      .join(", ");

  const stateLine = (mark: SeasonMark | null): string =>
    [
      stateWord(mark),
      mark?.filled_in_bulk && mark.recorded_at
        ? t("schedule.season.mark.bulk", "wpisane zbiorczo {{date}}", {
            date: formatLocalizedDate(mark.recorded_at, { day: "2-digit", month: "2-digit" }, i18n.language),
          })
        : null,
    ]
      .filter(Boolean)
      .join(", ");

  const strip = (singer: SeasonSinger): React.ReactNode => (
    <span className="flex gap-3 md:gap-5">
      {runs.map((run) => (
        <span key={run.key} className="flex">
          {run.evenings.map(({ evening, index }) => {
            const mark = singer.marks[index] ?? null;
            return (
              <MarkCell
                key={evening.id}
                mark={mark}
                density={density}
                name={`${singer.first_name} ${singer.last_name}`}
                evening={eveningLine(evening)}
                state={stateLine(mark)}
                onSet={onSetMark ? (status) => onSetMark(singer, evening, status) : undefined}
                rollHref={eveningHref?.(evening)}
              />
            );
          })}
        </span>
      ))}
    </span>
  );

  // Where the columns are too narrow for every day, the head keeps the day of
  // each run's first evening and of each month's first; the slip names the rest.
  const anchoredDays = new Set(
    register.evenings
      .filter((evening, index) => {
        const previous = register.evenings[index - 1];
        if (!previous) return true;
        return (
          runs.some((run) => run.evenings[0]?.evening.id === evening.id) ||
          dateOf(previous, { year: "numeric", month: "2-digit" }) !== dateOf(evening, { year: "numeric", month: "2-digit" })
        );
      })
      .map((evening) => evening.id),
  );
  const dayClass = (evening: SeasonEvening): string =>
    anchoredDays.has(evening.id) ? "overflow-visible whitespace-nowrap" : density.days;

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
              <span key={run.key} className="relative flex flex-col pt-2" title={run.title}>
                <span className="absolute inset-x-1.5 top-0 h-1 border-x border-t border-ethereal-ink/25" />
                <Text
                  as="span"
                  size="sm"
                  className="block w-0 min-w-full truncate px-0.5 text-center font-serif italic text-ethereal-graphite"
                >
                  <span className="md:hidden">{run.shortTitle}</span>
                  <span className="hidden md:inline">{run.title}</span>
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
          <span aria-hidden={eveningHref ? undefined : true} className="col-span-2 flex gap-3 md:col-span-1 md:gap-5">
            {runs.map((run) => (
              <span key={run.key} className="flex">
                {run.evenings.map(({ evening }) => {
                  const day = dateOf(evening, { day: "numeric" });
                  const spoken = dateOf(evening, { day: "numeric", month: "long", weekday: "long" });
                  return eveningHref ? (
                    <Link
                      key={evening.id}
                      to={eveningHref(evening)}
                      title={spoken}
                      aria-label={t("schedule.season.open_roll", "Lista obecności: {{date}}", { date: spoken })}
                      className={cn(
                        "rounded-chip text-center text-xs tabular-nums text-ethereal-graphite underline decoration-hairline-strong underline-offset-4 hover:text-ethereal-ink focus-ring",
                        density.cell,
                        dayClass(evening),
                      )}
                    >
                      {day}
                    </Link>
                  ) : (
                    <Caption
                      key={evening.id}
                      color="muted"
                      title={spoken}
                      className={cn("text-center tabular-nums", density.cell, dayClass(evening))}
                    >
                      {day}
                    </Caption>
                  );
                })}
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
                {presentation && <SectionDot accent={presentation.accent} />}
                <Text as="span" size="sm" weight="medium" className="text-ethereal-ink">
                  {sectionName(section)}
                </Text>
                <Text as="span" size="sm" color="muted" className="tabular-nums">
                  {section.members.length}
                </Text>
              </div>
              <ul>
                {section.members.map(({ singer, tally }) => {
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
                      <span className="order-last col-span-2 md:order-none md:col-span-1">{strip(singer)}</span>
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

        {footing && <FootingRows runs={runs} density={density} footing={footing} />}
      </div>
    </div>
  );
};

interface FootingRowsProps {
  readonly runs: readonly RunOfColumns[];
  readonly density: Density;
  readonly footing: (evening: SeasonEvening) => EveningFooting | null;
}

/** Under the register on the desk: each evening's attendance, then its seats nobody entered. */
const FootingRows = ({ runs, density, footing }: FootingRowsProps): React.JSX.Element => {
  const { t } = useTranslation();
  const anyGaps = runs.some((run) => run.evenings.some(({ evening }) => (footing(evening)?.gaps ?? 0) > 0));
  const line = (label: string, cell: (figure: EveningFooting) => string): React.ReactNode => (
    <div className={cn(ROW_GRID, "hidden py-1 md:grid")}>
      <Caption color="muted">{label}</Caption>
      <span className="flex gap-3 md:gap-5">
        {runs.map((run) => (
          <span key={run.key} className="flex">
            {run.evenings.map(({ evening }) => {
              const figure = footing(evening);
              return (
                <Caption key={evening.id} color="graphite" className={cn("text-center tabular-nums", density.cell)}>
                  {figure ? cell(figure) : ""}
                </Caption>
              );
            })}
          </span>
        ))}
      </span>
    </div>
  );
  return (
    <div className="border-t border-hairline-strong pt-1.5">
      {line(t("schedule.season.footing.attended", "Obecnych"), (figure) =>
        figure.entered
          ? t("schedule.season.footing.attended_of", "{{attended}} z {{called}}", {
              attended: figure.attended,
              called: figure.called,
            })
          : "—",
      )}
      {anyGaps &&
        line(t("schedule.season.footing.gaps", "Bez wpisu"), (figure) => (figure.gaps > 0 ? String(figure.gaps) : ""))}
    </div>
  );
};

/** The marks' key, above the register; it decodes shapes and carries no counts. */
export const SeasonLegend = (): React.JSX.Element => {
  const { t } = useTranslation();
  const density: Density = { cell: "w-4", bar: "w-2.75", days: "" };
  const key = (mark: SeasonMark | null, label: string): React.ReactNode => (
    <span key={label} className="inline-flex items-center gap-1.5">
      <Mark mark={mark} density={density} />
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
