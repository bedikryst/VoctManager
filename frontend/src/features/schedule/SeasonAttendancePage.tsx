/**
 * @file SeasonAttendancePage.tsx
 * @description A manager's Kalendarz → Frekwencja (`/panel/schedule/attendance`):
 * the season, 1 September to 31 August, read as a register (`.ai/04` § Inside
 * the sheet). One sentence says what it adds up to; the legend decodes the
 * marks; the register lays every singer's strip across the season's evenings;
 * under it the sections stand as the choir system, a bar each on the canon's
 * attendance scale.
 *
 * The season and the order within a section stand in the head (`?sezon=`,
 * `?kolejnosc=obecnosc` for the weakest first). A singer reads their own
 * figures in Kalendarz's past, never here.
 * @module features/schedule/SeasonAttendancePage
 */

import React, { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowDownUp, CalendarRange, ClipboardCheck } from "lucide-react";

import { VOICE_SECTIONS } from "@/features/artists/constants/voiceSections";
import { LOW_ATTENDANCE_RATE, RATE_TONE_BAR, RATE_TONE_TEXT } from "@/features/rehearsals/constants/attendanceMeta";
import { cn } from "@/shared/lib/utils";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { ToolbarButton } from "@/shared/ui/composites/ListToolbar";
import { PageHeader } from "@/shared/ui/composites/PageHeader";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { SheetLoadError } from "@/shared/ui/composites/SheetLoadError";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { Caption, Metric, Text } from "@/shared/ui/primitives/typography";
import { useSeasonRegister } from "./api/managerCalendar.queries";
import { SeasonLegend, SeasonRegisterTable, rateTone } from "./manager/SeasonRegisterTable";
import {
  seasonFigures,
  seasonSections,
  type SeasonFigures,
  type SeasonOrder,
  type SeasonSection,
} from "./manager/seasonRegister";

const SEASON_PARAM = "sezon";
const ORDER_PARAM = "kolejnosc";
const ORDER_BY_RATE = "obecnosc";

export default function SeasonAttendancePage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = Number(searchParams.get(SEASON_PARAM));
  const season = Number.isInteger(requested) && requested > 0 ? requested : null;
  const order: SeasonOrder = searchParams.get(ORDER_PARAM) === ORDER_BY_RATE ? "rate" : "name";
  const { data: register, isLoading, isError, refetch } = useSeasonRegister(season);

  const sections = useMemo(
    () => (register ? seasonSections(register, order, i18n.language) : []),
    [register, order, i18n.language],
  );
  const figures = useMemo(() => (register ? seasonFigures(register, sections) : null), [register, sections]);

  const setParam = (key: string, value: string | null): void =>
    setSearchParams(
      (prev) => {
        if (value) prev.set(key, value);
        else prev.delete(key);
        return prev;
      },
      { replace: true },
    );

  const seasonLabel = (year: number): string =>
    t("schedule.season.label", "Sezon {{from}}/{{to}}", { from: year, to: String((year + 1) % 100).padStart(2, "0") });
  const orderLabels: Record<SeasonOrder, string> = {
    name: t("schedule.season.order.name", "Kolejność: nazwisko"),
    rate: t("schedule.season.order.rate", "Kolejność: obecność"),
  };

  const headActions = register ? (
    <div className="flex items-center gap-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <ToolbarButton icon={<CalendarRange size={16} aria-hidden="true" />} label={seasonLabel(register.season)} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup
            value={String(register.season)}
            onValueChange={(value) => setParam(SEASON_PARAM, value === String(register.seasons[0]) ? null : value)}
          >
            {register.seasons.map((year) => (
              <DropdownMenuRadioItem key={year} value={String(year)}>
                {seasonLabel(year)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <ToolbarButton icon={<ArrowDownUp size={16} aria-hidden="true" />} label={orderLabels[order]} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup
            value={order}
            onValueChange={(value) => setParam(ORDER_PARAM, value === "rate" ? ORDER_BY_RATE : null)}
          >
            <DropdownMenuRadioItem value="name">{orderLabels.name}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="rate">{orderLabels.rate}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  ) : null;

  return (
    <PageTransition>
      <div className="relative pb-6 pt-6">
        <PageHeader
          size="compact"
          room="calendar"
          title={t("dashboard.shell.places.season_attendance", "Frekwencja")}
          rightContent={headActions}
        />

        {isLoading ? (
          <EtherealLoader fullHeight={false} message={t("schedule.season.loading", "Liczenie sezonu...")} />
        ) : isError || !register || !figures ? (
          <SheetLoadError onRetry={() => void refetch()} />
        ) : register.evenings.length === 0 ? (
          <StatePanel
            icon={<ClipboardCheck size={22} aria-hidden="true" />}
            title={t("schedule.season.empty_title", "Sezon jeszcze się nie zaczął")}
            description={t("schedule.season.empty_body", "Gdy odbędzie się pierwsza próba, jej lista stanie tutaj.")}
            className="mt-8"
          />
        ) : (
          <>
            <Text as="p" size="base" color="graphite" className="mb-5 mt-2 max-w-3xl">
              <SeasonSentence figures={figures} />
            </Text>
            <SeasonLegend />
            <SeasonRegisterTable register={register} sections={sections} />
            <section className="mt-10">
              <SectionLabel count={t("schedule.season.sections_size", "obecność w sezonie")}>
                {t("schedule.season.sections", "Sekcje")}
              </SectionLabel>
              <SectionSystem sections={sections} />
            </section>
          </>
        )}
      </div>
    </PageTransition>
  );
}

/** The one sentence over the register: what the season adds up to, and why
 *  it may not be whole yet. */
const SeasonSentence = ({ figures }: { readonly figures: SeasonFigures }): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const since = figures.firstEvening
    ? formatLocalizedDate(figures.firstEvening, { day: "numeric", month: "long" }, i18n.language)
    : "";
  const evenings = t("schedule.season.sentence.evenings", "{{count}} prób", { count: figures.evenings });
  const parts = [
    figures.tally.rate === null
      ? t("schedule.season.sentence.no_entries", "Od {{since}}: {{evenings}}, bez wpisanej obecności", {
          since,
          evenings,
        })
      : t("schedule.season.sentence.base", "Od {{since}}: {{evenings}}, obecność {{rate}} %", {
          since,
          evenings,
          rate: figures.tally.rate,
        }),
    figures.low > 0
      ? t("schedule.season.sentence.low", "{{count}} osób poniżej {{limit}} %", {
          count: figures.low,
          limit: LOW_ATTENDANCE_RATE,
        })
      : null,
    figures.openRolls > 0
      ? t("schedule.season.sentence.open", "{{count}} list czeka na uzupełnienie, więc wynik jest niepełny", {
          count: figures.openRolls,
        })
      : null,
  ].filter((part): part is string => part !== null);
  return <>{`${parts.join("; ")}.`}</>;
};

/** The sections as the choir system: a bracket over a row each, the bar on the
 *  canon's attendance scale, the rate, and the facts behind it. */
const SectionSystem = ({ sections }: { readonly sections: readonly SeasonSection[] }): React.JSX.Element => {
  const { t } = useTranslation();
  const nameOf = (section: SeasonSection): string => {
    const presentation = VOICE_SECTIONS.find((candidate) => candidate.key === section.key);
    return presentation
      ? t(presentation.labelKey, presentation.defaultLabel)
      : t("schedule.season.no_section", "Poza sekcjami");
  };

  return (
    <div className="mt-4 flex gap-4">
      <span
        aria-hidden="true"
        className="relative w-1 shrink-0 bg-ethereal-ink before:absolute before:left-0 before:top-0 before:h-0.5 before:w-3 before:bg-ethereal-ink after:absolute after:bottom-0 after:left-0 after:h-0.5 after:w-3 after:bg-ethereal-ink"
      />
      <ul className="flex min-w-0 flex-1 flex-col gap-2 py-1.5">
        {sections.map((section) => {
          const { tally } = section;
          const tone = rateTone(tally);
          const facts = [
            t("schedule.season.facts.people", "{{count}} osób", { count: section.members.length }),
            tally.late > 0 ? t("schedule.season.facts.late", "spóźnienia {{n}}", { n: tally.late }) : null,
            tally.absent > 0 ? t("schedule.season.facts.absent", "nieobecności {{n}}", { n: tally.absent }) : null,
            tally.excused > 0 ? t("schedule.season.facts.excused", "usprawiedliwione {{n}}", { n: tally.excused }) : null,
            tally.gaps > 0 ? t("schedule.season.facts.gaps", "bez wpisu {{n}}", { n: tally.gaps }) : null,
          ].filter(Boolean);
          return (
            <li
              key={section.key ?? "none"}
              className="grid grid-cols-[5rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 md:flex md:min-h-9 md:gap-4.5"
            >
              <Text as="span" size="base" weight="medium" className="md:w-24 md:shrink-0">
                {nameOf(section)}
              </Text>
              <span className="block h-2 rounded-full bg-ethereal-ink/7 md:w-80 md:shrink-0">
                <span
                  className={cn("block h-2 rounded-full", RATE_TONE_BAR[tone])}
                  style={{ width: `${tally.rate ?? 0}%` }}
                />
              </span>
              <Metric size="2xl" className={cn("leading-none md:w-20 md:shrink-0 md:text-3xl", tone === "low" && RATE_TONE_TEXT.low)}>
                {tally.rate === null ? "—" : `${tally.rate} %`}
              </Metric>
              <Caption color="muted" className="col-span-3 min-w-0 md:col-span-1">
                {facts.join(", ")}
              </Caption>
            </li>
          );
        })}
      </ul>
    </div>
  );
};
