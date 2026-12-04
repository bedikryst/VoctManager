/**
 * @file DayPlanEditor.tsx
 * @description The manager's `Plan dnia`, the editor drawn as the plan (DP10).
 * The section `Plan dnia` (`Plan wyjazdu` once the plan leaves concert day),
 * its acts `Wpisz listą` and `Dodaj punkt`, then `Zbiórka` with the line that
 * says how long before the start it is and which point for everyone begins
 * before it, then the rows: the plan as the singer reads it, with the call and
 * the event drawn from the project in their places. A click opens a row into
 * its fields (`DayPlanRow`); the plan is re-sorted when the row closes. On a
 * trip each day has its heading, with `+ dzień wcześniej` above the first and
 * `+ dzień później` below the last. On the day itself the row the clock has
 * reached is ruled in ink, as on a rehearsal.
 *
 * While the plan is empty the section head's gold is `Ułóż typowy dzień`, laid
 * from the event's kind and hour (DP11); after that the page has no gold.
 * `Wpisz listą` reads lines into points by kind, by the conductor's words and
 * by day lines (DP12).
 * @module features/projects/components/dayplan/DayPlanEditor
 */

import React, { useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Clock, ListOrdered, Plus } from "lucide-react";

import { useLocations } from "@/features/logistics/api/logistics.queries";
import { PlanTextEntry, type PlanTextEntryCopy, type PlanTextSource } from "@/features/rehearsals/components/plan/PlanTextEntry";
import type { PlanTextRow } from "@/features/rehearsals/lib/planText";
import { useNow } from "@/shared/lib/dom/useNow";
import { DateTimeField, type CalendarMarker } from "@/shared/ui/composites/DateTimeField";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { Button } from "@/shared/ui/primitives/Button";
import type { SelectOption } from "@/shared/ui/primitives/Select";
import { Caption, Text } from "@/shared/ui/primitives/typography";

import { useDayPlanWords } from "../../api/project.queries";
import type { UseDetailsFormResult } from "../../editors/hooks/useDetailsForm";
import type { DayPlanDraft } from "../../editors/types";
import { usePlanDayLabel } from "../../hooks/usePlanDayLabel";
import { defaultCalled, kindName, pointTitle, typicalDay } from "../../lib/dayPlanKinds";
import { dayLineReader, dayPlanMatcher, nameOfTextRow, type DayPlanName } from "../../lib/dayPlanText";
import {
  buildDayTimeline,
  getCallOffsetMinutes,
  groupDayTimeline,
  hasTravellersPoint,
  isMultiDayTimeline,
  MAX_DAY_OFFSET,
  MIN_DAY_OFFSET,
  parseClock,
  placedClock,
  placePoints,
  PLAN_DAY_OFFSETS,
  pointAtClock,
  readInputDate,
  readInputTime,
  shiftClockTime,
  toWallClockInput,
  type DayTimelineEntry,
} from "../../lib/dayTimeline";
import { getEventMomentPresentation } from "../../lib/projectPresentation";
import { SectionHeadActions } from "../SectionHeadActions";
import { DAY_PLAN_GUTTER, DayPlanRow } from "./DayPlanRow";

/** How long before the downbeat a call is usually called, when none is set. */
const DEFAULT_CALL_OFFSET_MINUTES = -60;

interface DayPlanEditorProps {
  readonly form: UseDetailsFormResult;
}

export const DayPlanEditor = ({ form }: DayPlanEditorProps): React.JSX.Element => {
  const { t } = useTranslation();
  const {
    formData,
    setFormData,
    dayPlan,
    addDayPlanPoint,
    insertDayPlanPoints,
    updateDayPlanPoint,
    commitDayPlanOrder,
    removeDayPlanPoint,
    layTypicalDay,
  } = form;
  const { data: words = [] } = useDayPlanWords();
  const { data: locations } = useLocations();
  const now = useNow(60_000);

  const [openKey, setOpenKey] = useState<string | null>(null);
  const [isTyping, setIsTyping] = useState(false);

  const entries = useMemo(
    () =>
      buildDayTimeline({
        points: placePoints(dayPlan),
        callTime: formData.call_time,
        concertTime: formData.date_time,
      }),
    [dayPlan, formData.call_time, formData.date_time],
  );
  const groups = useMemo(() => groupDayTimeline(entries), [entries]);
  const isTrip = isMultiDayTimeline(entries);
  const dayLabel = usePlanDayLabel(formData.date_time);
  const moment = getEventMomentPresentation(formData.event_kind);
  const eventName = t(moment.labelKey, moment.fallbackLabel);

  const nowWallClock = toWallClockInput(now.toISOString(), formData.timezone);
  const current = pointAtClock(entries, formData.date_time, nowWallClock);

  const placeName = useCallback(
    (locationId: string): string | null => locations.find((location) => location.id === locationId)?.name ?? null,
    [locations],
  );

  // Dates rather than offsets: a producer planning a trip thinks "Saturday",
  // not "minus one". Concert day's option says what happens that day.
  const dayOptions = useMemo<SelectOption[]>(
    () =>
      PLAN_DAY_OFFSETS.map((offset) => ({
        value: String(offset),
        label:
          offset === 0 && readInputDate(formData.date_time)
            ? t("projects.plan_day.event_day_option", "{{date}} · {{event}}", { date: dayLabel(0), event: eventName })
            : dayLabel(offset),
      })),
    [dayLabel, eventName, formData.date_time, t],
  );

  /** Opens a row, settling the plan's order behind the one that closes. */
  const openRow = useCallback(
    (key: string | null): void => {
      commitDayPlanOrder();
      setOpenKey(key);
    },
    [commitDayPlanOrder],
  );

  const addPoint = (day?: number): void => {
    commitDayPlanOrder();
    setIsTyping(false);
    setOpenKey(addDayPlanPoint(day));
  };

  /* ── Zbiórka ─────────────────────────────────────────────────────────── */

  const showsCallScope = isTrip || hasTravellersPoint(dayPlan);
  const callName = showsCallScope
    ? t("projects.details_tab.fields.call_time_on_site", "Zbiórka na miejscu")
    : t("projects.details_tab.fields.call_time", "Zbiórka");
  const callOffsetMinutes = getCallOffsetMinutes(formData.call_time, formData.date_time);

  const concertDayMarker = useMemo<CalendarMarker[] | undefined>(() => {
    const concertDay = readInputDate(formData.date_time);
    return concertDay ? [{ date: concertDay, tone: "ink", label: eventName }] : undefined;
  }, [eventName, formData.date_time]);

  const callDefaultTime = useMemo(() => {
    const concertClock = readInputTime(formData.date_time);
    return concertClock ? shiftClockTime(concertClock, DEFAULT_CALL_OFFSET_MINUTES) : undefined;
  }, [formData.date_time]);

  /**
   * A call that is not before the start, stated under the field rather than
   * blocking the save: the producer may well be mid-edit.
   */
  const callOffsetLine = ((): { readonly text: string; readonly isWarning: boolean } | null => {
    if (callOffsetMinutes === null) return null;
    if (callOffsetMinutes <= 0) {
      return {
        isWarning: true,
        text: t("projects.details_tab.call_time.offset_after", "Zbiórka nie wypada przed rozpoczęciem"),
      };
    }
    const hours = Math.floor(callOffsetMinutes / 60);
    const minutes = callOffsetMinutes % 60;
    if (hours === 0) {
      return {
        isWarning: false,
        text: t("projects.details_tab.call_time.offset_m", "{{minutes}} min przed rozpoczęciem", { minutes }),
      };
    }
    return {
      isWarning: false,
      text:
        minutes === 0
          ? t("projects.details_tab.call_time.offset_h", "{{hours}} godz. przed rozpoczęciem", { hours })
          : t("projects.details_tab.call_time.offset_hm", "{{hours}} godz. {{minutes}} min przed rozpoczęciem", {
              hours,
              minutes,
            }),
    };
  })();

  // A point for everyone on concert day that starts before the call asks the
  // choir to be there before they were called (DP11): the call's line says so.
  const beforeCall = useMemo(() => {
    const eventClock = parseClock(readInputTime(formData.date_time));
    if (eventClock === null || callOffsetMinutes === null || callOffsetMinutes <= 0) return [];
    const callMinute = eventClock - callOffsetMinutes;
    return entries.flatMap((entry) =>
      entry.kind === "point" &&
      entry.dayOffset === 0 &&
      entry.placed.start !== null &&
      entry.placed.start < callMinute &&
      entry.placed.point.called === "ALL"
        ? [`${pointTitle(t, entry.placed.point) || t("projects.day_plan.row.unnamed", "Punkt bez nazwy")} ${placedClock(entry.placed)}`]
        : [],
    );
  }, [callOffsetMinutes, entries, formData.date_time, t]);

  /* ── Wpisz listą ─────────────────────────────────────────────────────── */

  const matcher = useMemo(() => dayPlanMatcher(t, words), [t, words]);
  const readDay = useMemo(() => dayLineReader(formData.date_time), [formData.date_time]);
  const textCopy = useMemo<PlanTextEntryCopy>(
    () => ({
      title: t("projects.day_plan.text.title", "Wpisz plan dnia listą"),
      hint: t(
        "projects.day_plan.text.hint",
        "Jeden punkt w wierszu: godzina (16:30), nazwa, minuty (60'). Wiersz z samym dniem („Piątek”, „12.12”) przenosi punkty pod nim na ten dzień.",
      ),
      placeholder: t(
        "projects.day_plan.text.placeholder",
        "Piątek\n19:00 Próba akustyczna 60'\nSobota\n16:30 Rozśpiewanie 20'\nPrzebranie 15'",
      ),
    }),
    [t],
  );
  const textSourceOf = (row: PlanTextRow<DayPlanName>): PlanTextSource => {
    const name = nameOfTextRow(row);
    if (name.kind && name.label) return { text: kindName(t, name.kind), matched: true };
    if (name.kind) return { text: t("projects.day_plan.text.kind", "z listy"), matched: true };
    return { text: t("projects.day_plan.text.word", "własna nazwa"), matched: false };
  };
  const insertTextRows = (rows: readonly PlanTextRow<DayPlanName>[]): void => {
    insertDayPlanPoints(
      rows.map((row) => {
        const name = nameOfTextRow(row);
        return {
          kind: name.kind,
          label: name.label,
          note: row.note,
          day: row.day ?? 0,
          starts_at: row.startsAt,
          minutes: row.minutes,
          location_id: null,
          called: defaultCalled(name.kind),
          called_sections: "",
        };
      }),
    );
    setIsTyping(false);
  };

  /* ── Rows ────────────────────────────────────────────────────────────── */

  const firstDay = groups[0]?.dayOffset ?? 0;
  const lastDay = groups[groups.length - 1]?.dayOffset ?? 0;
  const canLayTypicalDay = dayPlan.length === 0 && typicalDay(formData.event_kind, formData.date_time) !== null;

  const renderEntry = (entry: DayTimelineEntry<DayPlanDraft>, index: number, group: readonly DayTimelineEntry<DayPlanDraft>[]): React.JSX.Element => {
    if (entry.kind !== "point") {
      return (
        <li key={entry.kind} className="flex items-start gap-4 py-3">
          <Text as="span" size="sm" weight="semibold" className={`${DAY_PLAN_GUTTER} pt-px tabular-nums`}>
            {entry.time}
          </Text>
          <Text as="span" size="md" weight="semibold">
            {entry.kind === "call" ? callName : eventName}
          </Text>
        </li>
      );
    }
    const { point } = entry.placed;
    const followsAnother = group.slice(0, index).some((earlier) => earlier.kind === "point");
    return (
      <DayPlanRow
        key={point.key}
        placed={entry.placed}
        isOpen={openKey === point.key}
        isCurrent={current?.key === point.key}
        followsAnother={followsAnother}
        words={words}
        placeName={placeName}
        dayOptions={dayOptions}
        onOpen={openRow}
        onClose={() => openRow(null)}
        onUpdate={updateDayPlanPoint}
        onRemove={(key) => {
          removeDayPlanPoint(key);
          setOpenKey(null);
        }}
      />
    );
  };

  const dayControl = (day: number, label: string): React.JSX.Element | null =>
    day < MIN_DAY_OFFSET || day > MAX_DAY_OFFSET ? null : (
      <div className="py-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          casing="sentence"
          leftIcon={<Plus size={14} aria-hidden="true" />}
          onClick={() => addPoint(day)}
        >
          {label}
        </Button>
      </div>
    );

  return (
    <section className="flex min-w-0 flex-col">
      {canLayTypicalDay && (
        <SectionHeadActions>
          <Button
            variant="primary"
            casing="sentence"
            className="h-11 flex-1 md:h-10 md:flex-none md:py-0"
            onClick={() => {
              setOpenKey(null);
              layTypicalDay();
            }}
          >
            {t("projects.day_plan.typical_day", "Ułóż typowy dzień")}
          </Button>
        </SectionHeadActions>
      )}

      <SectionLabel
        count={dayPlan.length > 0 ? dayPlan.length : undefined}
        action={
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              casing="sentence"
              leftIcon={<ListOrdered size={14} aria-hidden="true" />}
              onClick={() => {
                openRow(null);
                setIsTyping(true);
              }}
            >
              {t("projects.day_plan.text.open", "Wpisz listą")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              casing="sentence"
              leftIcon={<Plus size={14} aria-hidden="true" />}
              onClick={() => addPoint()}
            >
              {t("projects.day_plan.add", "Dodaj punkt")}
            </Button>
          </>
        }
      >
        {isTrip
          ? t("projects.details_tab.sections.trip_plan", "Plan wyjazdu")
          : t("projects.details_tab.sections.day_plan", "Plan dnia")}
      </SectionLabel>

      <div className="flex max-w-sm flex-col gap-1.5 pb-5 pt-1">
        <DateTimeField
          // On a trip the call is still the on-site call before the concert,
          // due for everyone: the departure is a point with a place, and a call
          // set to it would send the singers who join on site to a car park.
          label={callName}
          value={formData.call_time || ""}
          onChange={(call_time) => setFormData((previous) => ({ ...previous, call_time }))}
          clearable
          markers={concertDayMarker}
          defaultTime={callDefaultTime}
          anchorValue={formData.date_time}
        />
        {callOffsetLine && (
          <Caption color={callOffsetLine.isWarning ? "default" : "muted"}>{callOffsetLine.text}</Caption>
        )}
        {beforeCall.length > 0 && (
          <Caption color="default">
            {t("projects.day_plan.before_call", "Przed zbiórką: {{points}}", { points: beforeCall.join(", ") })}
          </Caption>
        )}
      </div>

      {isTyping && (
        <PlanTextEntry
          matcher={matcher}
          readDay={readDay}
          dayLabel={(day) => dayLabel(day, "long")}
          sourceOf={textSourceOf}
          copy={textCopy}
          onInsert={insertTextRows}
          onCancel={() => setIsTyping(false)}
          className="mb-4 px-0"
        />
      )}

      {dayPlan.length === 0 ? (
        !isTyping && (
          <StatePanel
            variant="inline"
            className="border-t border-hairline py-8"
            icon={<Clock size={22} aria-hidden="true" />}
            title={t("projects.day_plan.empty.title", "Bez planu dnia")}
            description={
              canLayTypicalDay
                ? t(
                    "projects.day_plan.empty.typical",
                    "Typowy dzień liczy się wstecz od godziny rozpoczęcia. Każdy punkt można potem zmienić albo usunąć.",
                  )
                : t("projects.day_plan.empty.first", "Dodaj pierwszy punkt albo wpisz plan listą.")
            }
          />
        )
      ) : (
        <div className="flex flex-col">
          {isTrip && dayControl(firstDay - 1, t("projects.day_plan.day_before", "Dzień wcześniej"))}
          {groups.map((group) => (
            <div key={group.dayOffset} className="flex flex-col">
              {isTrip && (
                <Text as="h3" size="md" weight="semibold" className="pb-1 pt-4 first-letter:uppercase">
                  {dayLabel(group.dayOffset, "long")}
                </Text>
              )}
              <ol className="divide-y divide-hairline border-y border-hairline">
                {group.entries.map((entry, index) => renderEntry(entry, index, group.entries))}
              </ol>
            </div>
          ))}
          {isTrip && dayControl(lastDay + 1, t("projects.day_plan.day_after", "Dzień później"))}
        </div>
      )}
    </section>
  );
};
