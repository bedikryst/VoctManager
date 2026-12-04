/**
 * @file DayPlanForm.tsx
 * @description The day's half of a project's details, Szczegóły → Plan dnia:
 * what the DAY looks like (the call time and the run sheet it opens; one
 * concert day, or a trip whose points and windows sit on the days around it)
 * and where it HAPPENS once everyone has arrived at the address (door,
 * parking, dressing room, the two typed windows and the number to call; every
 * field is published to the singers). It edits the hub's shared form, so its
 * changes and Wydarzenie's leave in one save. Its cards wait for the day plan's
 * own design session (`docs/specs/panel-day-plan-2026-12.md`).
 * @module features/projects/editors/tabs/DayPlanForm
 */

import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Clock, DoorOpen, ListOrdered, Plus, TriangleAlert } from "lucide-react";

import { DateTimeField, TimeField, type CalendarMarker } from "@/shared/ui/composites/DateTimeField";
import { SectionCard } from "@/shared/ui/composites/SectionCard";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { Button } from "@/shared/ui/primitives/Button";
import { Input } from "@/shared/ui/primitives/Input";
import { Select, type SelectOption } from "@/shared/ui/primitives/Select";
import { Caption, Eyebrow } from "@/shared/ui/primitives/typography";

import { usePlanDayLabel } from "../../hooks/usePlanDayLabel";
import {
  PLAN_DAY_OFFSETS,
  buildDayTimeline,
  getCallOffsetMinutes,
  hasTravellersOnlyPoint,
  isDayWindow,
  isMultiDayTimeline,
  readDayOffset,
  readInputDate,
  readInputTime,
  shiftClockTime,
} from "../../lib/dayTimeline";
import { getEventMomentPresentation } from "../../lib/projectPresentation";
import { DETAILS_FORM_ID, type UseDetailsFormResult } from "../hooks/useDetailsForm";
import { DayTimeline } from "./components/DayTimeline";

/** How long before the downbeat a call is usually called, when none is set. */
const DEFAULT_CALL_OFFSET_MINUTES = -60;

/** The form keys of one typed window — its two hours and its day. */
interface WindowKeys {
  readonly start: "warmup_start" | "soundcheck_start";
  readonly end: "warmup_end" | "soundcheck_end";
  readonly day: "warmup_day" | "soundcheck_day";
}

const WARMUP_KEYS: WindowKeys = {
  start: "warmup_start",
  end: "warmup_end",
  day: "warmup_day",
};

const SOUNDCHECK_KEYS: WindowKeys = {
  start: "soundcheck_start",
  end: "soundcheck_end",
  day: "soundcheck_day",
};

interface DayPlanFormProps {
  readonly form: UseDetailsFormResult;
}

export const DayPlanForm = ({ form }: DayPlanFormProps): React.JSX.Element => {
  const { t } = useTranslation();
  const {
    formData,
    setFormData,
    runSheet,
    handleAddRunSheetItem,
    handleUpdateRunSheetItem,
    handleCommitRunSheetOrder,
    handleRemoveRunSheetItem,
    handleSubmit,
  } = form;

  // The two typed windows are edited in the card beside this one, and they are
  // merged here on purpose: a sound check moved on top of a run-sheet point is
  // a collision only one axis can show.
  const timelineEntries = useMemo(
    () =>
      buildDayTimeline({
        runSheet,
        callTime: formData.call_time,
        concertTime: formData.date_time,
        warmupStart: formData.warmup_start,
        warmupEnd: formData.warmup_end,
        warmupDay: formData.warmup_day,
        soundcheckStart: formData.soundcheck_start,
        soundcheckEnd: formData.soundcheck_end,
        soundcheckDay: formData.soundcheck_day,
      }),
    [
      runSheet,
      formData.call_time,
      formData.date_time,
      formData.warmup_start,
      formData.warmup_end,
      formData.warmup_day,
      formData.soundcheck_start,
      formData.soundcheck_end,
      formData.soundcheck_day,
    ],
  );

  // The anchors are the frame, not the plan: a day carrying nothing but a call
  // and a downbeat still has nothing planned between them, and the empty state
  // says so in words the two anchors cannot.
  const hasDayPlan = timelineEntries.some((entry) => entry.kind === "point" || isDayWindow(entry));

  // No switch for a trip: a plan reaching past concert day is one, the call
  // included, and the section is titled for what it now holds.
  const isTripPlan = isMultiDayTimeline(timelineEntries);
  const showsCallScope = isTripPlan || hasTravellersOnlyPoint(runSheet);

  const dayLabel = usePlanDayLabel(formData.date_time);
  const eventDayLabel = t("projects.plan_day.event_day", "Dzień wydarzenia");

  // Dates rather than offsets: a producer planning a trip thinks "Saturday",
  // not "minus one". Concert day is the empty value — every row and window
  // stored before trips existed already means it — and its option is marked
  // with what happens that day.
  const dayOptions = useMemo<SelectOption[]>(() => {
    const hasConcertDate = readInputDate(formData.date_time) !== null;
    const moment = getEventMomentPresentation(formData.event_kind);

    return PLAN_DAY_OFFSETS.map((offset) => ({
      value: String(offset),
      label:
        offset === 0 && hasConcertDate
          ? t("projects.plan_day.event_day_option", "{{date}} · {{event}}", {
              date: dayLabel(0),
              event: t(moment.labelKey, moment.fallbackLabel),
            })
          : dayLabel(offset),
    }));
  }, [dayLabel, formData.date_time, formData.event_kind, t]);

  /**
   * One typed window: its two hours and the day they fall on. A window with
   * no beginning is not a window, so clearing the start takes the end and the
   * day with it rather than leaving values the API would refuse or keep for
   * nothing.
   */
  const renderWindowFields = (
    keys: WindowKeys,
    labels: { readonly start: string; readonly end: string; readonly day: string },
  ): React.JSX.Element => {
    const day = formData[keys.day];

    return (
      <div className="grid grid-cols-2 gap-5 sm:grid-cols-3">
        <TimeField
          label={labels.start}
          value={formData[keys.start]}
          onChange={(start) =>
            setFormData({
              ...formData,
              [keys.start]: start,
              [keys.end]: start ? formData[keys.end] : "",
              [keys.day]: start ? day : 0,
            })
          }
        />
        <TimeField
          label={labels.end}
          value={formData[keys.end]}
          disabled={!formData[keys.start]}
          onChange={(end) => setFormData({ ...formData, [keys.end]: end })}
        />
        <div className="col-span-2 sm:col-span-1">
          <Select
            label={t("projects.details_tab.fields.window_day", "Dzień")}
            ariaLabel={labels.day}
            value={day === 0 ? "" : String(day)}
            onValueChange={(value) => setFormData({ ...formData, [keys.day]: readDayOffset(Number(value)) })}
            options={dayOptions}
            placeholder={eventDayLabel}
            disabled={!formData[keys.start]}
          />
        </div>
      </div>
    );
  };

  const callOffsetMinutes = getCallOffsetMinutes(formData.call_time, formData.date_time);

  const concertDayMarker = useMemo<CalendarMarker[] | undefined>(() => {
    const concertDay = readInputDate(formData.date_time);
    const moment = getEventMomentPresentation(formData.event_kind);

    return concertDay
      ? [{ date: concertDay, tone: "ink", label: t(moment.labelKey, moment.fallbackLabel) }]
      : undefined;
  }, [formData.date_time, formData.event_kind, t]);

  const callDefaultTime = useMemo(() => {
    const concertClockTime = readInputTime(formData.date_time);

    return concertClockTime ? shiftClockTime(concertClockTime, DEFAULT_CALL_OFFSET_MINUTES) : undefined;
  }, [formData.date_time]);

  /**
   * A call time that is not before the concert, stated as a fact under the
   * field rather than blocking the save: the producer may well be mid-edit,
   * and the whole form refuses to save when a browser validation bubble fires
   * on a field they are not looking at.
   */
  const callOffsetLabel = useMemo<{ readonly text: string; readonly isWarning: boolean } | null>(() => {
    if (callOffsetMinutes === null) {
      return null;
    }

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
  }, [callOffsetMinutes, t]);

  const untitledCount = runSheet.filter((item) => !item.title.trim()).length;
  const callClock = readInputTime(formData.call_time);
  const concertClock = readInputTime(formData.date_time);

  return (
    <div className="@container">
      <form
        id={DETAILS_FORM_ID}
        onSubmit={handleSubmit}
        className="grid grid-cols-1 gap-6 @5xl:grid-cols-2 @5xl:items-start"
      >
        <SectionCard
          as="h2"
          icon={<ListOrdered size={15} aria-hidden="true" />}
          title={
            isTripPlan
              ? t("projects.details_tab.sections.trip_plan", "Plan wyjazdu")
              : t("projects.details_tab.sections.day_plan", "Plan dnia")
          }
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAddRunSheetItem}
              leftIcon={<Plus size={14} aria-hidden="true" />}
            >
              {t("projects.details_tab.buttons.add_run_sheet", "Dodaj punkt")}
            </Button>
          }
          footer={
            untitledCount > 0 ? (
              <div className="flex items-center gap-2">
                <TriangleAlert size={13} className="shrink-0 text-ethereal-gold" aria-hidden="true" />
                {/* Stated once for the whole day instead of a marker on each
                    row: a freshly added point is nameless by definition, and
                    a badge per row would light up the moment you add one. */}
                <Eyebrow color="default">
                  {t("projects.details_tab.day_plan.untitled_count", "Bez nazwy: {{count}}", {
                    count: untitledCount,
                  })}
                </Eyebrow>
              </div>
            ) : undefined
          }
        >
          <div className="flex flex-1 flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <DateTimeField
                // On a trip the call is still the on-site call before the
                // concert, due for everyone: the departure is a point with a
                // place, and a call set to it would send the singers who
                // join on site to a car park. The label says so where the
                // time is typed.
                label={
                  showsCallScope
                    ? t("projects.details_tab.fields.call_time_on_site", "Zbiórka na miejscu")
                    : t("projects.details_tab.fields.call_time", "Zbiórka")
                }
                value={formData.call_time || ""}
                onChange={(call_time) => setFormData({ ...formData, call_time })}
                clearable
                // The concert is what a call time is set against, so the day
                // it falls on is marked and pre-selected rather than left for
                // the producer to find twice.
                markers={concertDayMarker}
                defaultTime={callDefaultTime}
                anchorValue={formData.date_time}
              />
              {callOffsetLabel && (
                <Caption color={callOffsetLabel.isWarning ? "default" : "muted"} className="ml-1">
                  {callOffsetLabel.text}
                </Caption>
              )}
            </div>

            {hasDayPlan ? (
              <DayTimeline
                entries={timelineEntries}
                dayOptions={dayOptions}
                dayPlaceholder={eventDayLabel}
                dayLabel={dayLabel}
                onUpdate={handleUpdateRunSheetItem}
                onCommitOrder={handleCommitRunSheetOrder}
                onRemove={handleRemoveRunSheetItem}
                eventKind={formData.event_kind}
              />
            ) : (
              /* The empty state states the frame it is empty inside — the two
                 anchors the timeline would otherwise draw. */
              <StatePanel
                variant="inline"
                icon={<Clock size={24} aria-hidden="true" />}
                title={t("projects.details_tab.empty.run_sheet", "Brak planu dnia")}
                description={
                  callClock && concertClock
                    ? t(
                        "projects.details_tab.empty.run_sheet_frame",
                        "Zbiórka {{call}}, początek {{start}} — ułóż przebieg pomiędzy.",
                        { call: callClock, start: concertClock },
                      )
                    : t("projects.details_tab.empty.run_sheet_hint", "Dodaj pierwszy punkt, aby ułożyć przebieg dnia.")
                }
              />
            )}
          </div>
        </SectionCard>

        {/* Where the day happens once everyone has found the address. The two
            windows are typed rather than written into the run sheet because a
            typed moment prints in the reader's own language, where a
            hand-written title prints in the writer's. */}
        <SectionCard
          as="h2"
          icon={<DoorOpen size={15} aria-hidden="true" />}
          title={t("projects.details_tab.sections.onsite", "Na miejscu")}
        >
          <div className="flex flex-col gap-5">
            {renderWindowFields(WARMUP_KEYS, {
              start: t("projects.details_tab.fields.warmup_start", "Rozśpiewanie od"),
              end: t("projects.details_tab.fields.warmup_end", "Rozśpiewanie do"),
              day: t("projects.details_tab.fields.warmup_day", "Dzień rozśpiewania"),
            })}
            {renderWindowFields(SOUNDCHECK_KEYS, {
              start: t("projects.details_tab.fields.soundcheck_start", "Próba akustyczna od"),
              end: t("projects.details_tab.fields.soundcheck_end", "Próba akustyczna do"),
              day: t("projects.details_tab.fields.soundcheck_day", "Dzień próby akustycznej"),
            })}

            <div className="flex flex-col gap-5 border-t border-hairline pt-5">
              <Input
                label={t("projects.details_tab.fields.entrance", "Wejście / brama")}
                type="text"
                value={formData.entrance_note}
                onChange={(event) => setFormData({ ...formData, entrance_note: event.target.value })}
                placeholder={t(
                  "projects.details_tab.placeholders.entrance",
                  "np. wejście boczne od Rakowieckiej, brama nr 2",
                )}
              />
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <Input
                  label={t("projects.details_tab.fields.parking", "Parking")}
                  type="text"
                  value={formData.parking_note}
                  onChange={(event) => setFormData({ ...formData, parking_note: event.target.value })}
                  placeholder={t("projects.details_tab.placeholders.parking", "np. dziedziniec, wjazd do 18:00")}
                />
                <Input
                  label={t("projects.details_tab.fields.dressing_room", "Garderoba")}
                  type="text"
                  value={formData.dressing_room_note}
                  onChange={(event) => setFormData({ ...formData, dressing_room_note: event.target.value })}
                  placeholder={t(
                    "projects.details_tab.placeholders.dressing_room",
                    "np. sala pod wieżą, klucz u zakrystiana",
                  )}
                />
              </div>
            </div>

            {/* The one number that prints on all forty sheets. It is typed for
                this concert, not read off anybody's profile — which is what
                makes publishing it to the whole choir the producer's decision
                rather than a leak. */}
            <div className="grid grid-cols-1 gap-5 border-t border-hairline pt-5 sm:grid-cols-2">
              <Input
                label={t("projects.details_tab.fields.onsite_contact_name", "Kontakt na miejscu")}
                type="text"
                value={formData.onsite_contact_name}
                onChange={(event) => setFormData({ ...formData, onsite_contact_name: event.target.value })}
                placeholder={t("projects.details_tab.placeholders.onsite_contact_name", "np. Anna Nowak (produkcja)")}
              />
              <Input
                label={t("projects.details_tab.fields.onsite_contact_phone", "Telefon na miejscu")}
                type="tel"
                value={formData.onsite_contact_phone}
                onChange={(event) => setFormData({ ...formData, onsite_contact_phone: event.target.value })}
                placeholder={t("projects.details_tab.placeholders.onsite_contact_phone", "+48 600 000 000")}
              />
            </div>
          </div>
        </SectionCard>
      </form>
    </div>
  );
};
