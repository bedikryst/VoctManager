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
import { Text } from "@/shared/ui/primitives/typography";
import { useSeasonRegister } from "./api/managerCalendar.queries";
import { SeasonLegend, SeasonRegisterTable } from "./manager/SeasonRegisterTable";
import { SeasonSentence, SectionSystem } from "./manager/SeasonSummary";
import { seasonFigures, seasonSections, type SeasonOrder } from "./manager/seasonRegister";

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
