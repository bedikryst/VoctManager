/**
 * @file NewRehearsalDialog.tsx
 * @description `Nowa próba`, a short creation on `SheetDialog`, opened filled
 * from the project's rhythm (`rehearsalRhythm.ts`, E6): the first free day of
 * the last rehearsal's weekday from today, before the concert, at its hour,
 * for its length, in its room. The common case is one click on the gold.
 *
 * `Co tydzień do koncertu` lays the series out as one chip per date up to the
 * day before the concert, each with its tick; a day that already holds an
 * evening is shown as taken and skipped. The gold counts what it will create
 * (`Dodaj 6 prób`), and the series is one request that creates all or none.
 * Who is called is the rule the evening stores: tutti and a sectional are
 * rules the server resolves against the cast on every read, only a hand-picked
 * call names people. The topic and the leader are optional, so they wait
 * behind "Dodaj: temat, prowadzącego".
 * @module features/projects/components/NewRehearsalDialog
 */

import React, { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { fromZonedTime } from "date-fns-tz";
import { MapPin } from "lucide-react";

import { LocationPicker } from "@/features/logistics/components/LocationPicker";
import { resolveInvited } from "@/features/rehearsals/lib/attendanceStats";
import { toastApiError } from "@/shared/api/errors";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { cn } from "@/shared/lib/utils";
import { artistRoleLabel, isInstrumentalist } from "@/shared/lib/voiceTypes";
import { DateTimeField, TimeField, type CalendarMarker } from "@/shared/ui/composites/DateTimeField";
import { FormSection } from "@/shared/ui/composites/FormSection";
import { SegmentedTabs, type SegmentedTabItem } from "@/shared/ui/composites/SegmentedTabs";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";
import { Checkbox } from "@/shared/ui/primitives/Checkbox";
import { Input } from "@/shared/ui/primitives/Input";
import { Select } from "@/shared/ui/primitives/Select";
import { Text } from "@/shared/ui/primitives/typography";

import {
  useProjectArtistsDictionary,
  useProjectParticipations,
  useProjectRehearsals,
  useProjects,
  useScheduleRehearsals,
} from "../api/project.queries";
import { useProjectDelegates } from "../api/project.delegates";
import type { RehearsalTargetType } from "../editors/types";
import { getEventMomentPresentation } from "../lib/projectPresentation";
import { proposeRehearsal, weeklySeries, type RehearsalProposal } from "../lib/rehearsalRhythm";
import { canonicalSectionLetters } from "../lib/voiceFamilies";

const MINUTES_PER_DAY = 24 * 60;
/** The topic's column width on the server (`Rehearsal.focus`). */
const FOCUS_MAX_LENGTH = 200;
/** The leader select's value for the resting case (`led_by` null). */
const CONDUCTOR_LEADS = "__conductor__";
const SECTION_IDS = ["S", "A", "T", "B"] as const;

const clockMinutes = (clock: string): number | null => {
  const [hours, minutes] = clock.split(":");
  if (minutes === undefined) return null;
  const total = Number(hours) * 60 + Number(minutes);
  return Number.isFinite(total) ? total : null;
};

const clockAfter = (clock: string, minutes: number | null): string => {
  const start = clockMinutes(clock);
  if (start === null || !minutes) return "";
  const end = (start + minutes) % MINUTES_PER_DAY;
  return `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
};

/** A closing hour at or before the start is the next morning, not an error. */
const minutesBetween = (start: string, end: string): number | null => {
  const from = clockMinutes(start);
  const to = clockMinutes(end);
  if (from === null || to === null) return null;
  const span = to - from;
  return span > 0 ? span : span + MINUTES_PER_DAY;
};

interface Draft {
  readonly day: string;
  readonly clock: string;
  readonly endClock: string;
  readonly locationId: string;
  readonly timezone: string;
  readonly target: RehearsalTargetType;
  readonly sections: readonly string[];
  readonly invited: readonly string[];
  readonly callsInstrumentalists: boolean;
  readonly weekly: boolean;
  readonly unticked: readonly string[];
  readonly focus: string;
  readonly ledBy: string;
  readonly showFocus: boolean;
  readonly showLeader: boolean;
}

const draftOf = (proposal: RehearsalProposal): Draft => ({
  day: proposal.day ?? "",
  clock: proposal.clock,
  endClock: clockAfter(proposal.clock, proposal.durationMinutes),
  locationId: proposal.locationId,
  timezone: proposal.timezone,
  target: "TUTTI",
  sections: [],
  invited: [],
  callsInstrumentalists: false,
  weekly: false,
  unticked: [],
  focus: "",
  ledBy: "",
  showFocus: false,
  showLeader: false,
});

const toggled = (values: readonly string[], value: string): string[] =>
  values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value];

/** A chip with its own tick: a date of the series, or a section called. */
const TickChip = ({
  label,
  checked,
  onToggle,
  disabled,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly onToggle: () => void;
  readonly disabled?: boolean;
}): React.JSX.Element => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    onClick={onToggle}
    disabled={disabled}
    className={cn(
      "inline-flex h-8 items-center gap-2 rounded-control bg-ethereal-marble pl-2 pr-2.5 text-sm font-medium tabular-nums ring-1 ring-inset ring-hairline-strong transition-colors focus-ring",
      checked ? "text-ethereal-ink" : "text-ethereal-graphite hover:ring-ethereal-ink/40",
      disabled && "cursor-not-allowed opacity-50",
    )}
  >
    <span
      aria-hidden="true"
      className={cn(
        "flex size-3.5 items-center justify-center rounded-full ring-1 ring-inset transition-colors",
        checked ? "bg-ethereal-ink ring-ethereal-ink" : "ring-hairline-strong",
      )}
    >
      {checked && (
        <svg viewBox="0 0 10 8" className="size-2 text-ethereal-alabaster" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M1 4l2.5 2.5L9 1" />
        </svg>
      )}
    </span>
    {label}
  </button>
);

interface NewRehearsalDialogProps {
  readonly projectId: string;
  readonly isOpen: boolean;
  readonly onClose: () => void;
}

export const NewRehearsalDialog = ({ projectId, isOpen, onClose }: NewRehearsalDialogProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const formId = useId();
  const { data: projects = [] } = useProjects();
  const { data: rehearsals = [] } = useProjectRehearsals(projectId);
  const { data: participations = [] } = useProjectParticipations(projectId);
  const { data: artists = [] } = useProjectArtistsDictionary();
  const { data: delegates = [] } = useProjectDelegates(projectId, isOpen);
  const schedule = useScheduleRehearsals(projectId);

  const project = projects.find((candidate) => String(candidate.id) === projectId) ?? null;
  const concertTimezone = project?.timezone || "Europe/Warsaw";
  const eventMoment = getEventMomentPresentation(project?.event_kind);

  // Read when the dialog opens and until the first edit; the draft takes over
  // from there, and closing drops it, so the next opening reads the rhythm again.
  const [draft, setDraft] = useState<Draft | null>(null);
  const proposal = useMemo(
    () =>
      proposeRehearsal({
        rehearsals: rehearsals.filter((rehearsal) => String(rehearsal.project) === projectId),
        concertAt: project?.date_time,
        concertTimezone,
        now: new Date(),
      }),
    [concertTimezone, project?.date_time, projectId, rehearsals],
  );
  const values = draft ?? draftOf(proposal);
  const edit = (patch: Partial<Draft>): void => setDraft({ ...values, ...patch });

  const close = (): void => {
    onClose();
    setDraft(null);
  };

  const cast = useMemo(
    () => participations.filter((participation) => String(participation.project) === projectId),
    [participations, projectId],
  );
  const artistMap = useMemo(() => new Map(artists.map((artist) => [String(artist.id), artist])), [artists]);
  const leaders = delegates.filter((delegate) => delegate.can_take_roll_call);
  const hasPlayers = cast.some((seat) =>
    isInstrumentalist(artistMap.get(String(seat.artist))?.voice_type ?? seat.artist_voice_type),
  );

  const calledSections = values.target === "SECTIONAL" ? canonicalSectionLetters(values.sections) : "";
  const calledCount =
    values.target === "CUSTOM"
      ? values.invited.length
      : resolveInvited(
          {
            invited_participations: [],
            called_sections: calledSections,
            calls_instrumentalists: values.callsInstrumentalists,
          },
          cast,
        ).length;
  const isCallEmpty =
    (values.target === "CUSTOM" && values.invited.length === 0) ||
    (values.target === "SECTIONAL" && values.sections.length === 0);

  const series = values.weekly && values.day ? weeklySeries(values.day, proposal.concertDay, proposal.taken) : [];
  const days = values.weekly
    ? series.filter((entry) => !entry.isTaken && !values.unticked.includes(entry.day)).map((entry) => entry.day)
    : values.day
      ? [values.day]
      : [];

  const canSubmit = days.length > 0 && values.clock !== "" && values.locationId !== "" && !isCallEmpty;

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!canSubmit || schedule.isPending) return;
    try {
      const created = await schedule.mutateAsync({
        project_id: projectId,
        date_times: days.map((day) => fromZonedTime(`${day}T${values.clock}`, values.timezone).toISOString()),
        duration_minutes: values.endClock ? minutesBetween(values.clock, values.endClock) : null,
        timezone: values.timezone,
        location_id: values.locationId,
        focus: values.focus.trim(),
        is_mandatory: true,
        calls_instrumentalists: values.callsInstrumentalists,
        called_sections: calledSections,
        invited_participations: values.target === "CUSTOM" ? [...values.invited] : [],
        led_by_id: values.ledBy || null,
      });
      toast.success(t("projects.rehearsals.dialog.created", "Dodano prób: {{count}}.", { count: created.length }));
      close();
    } catch (error) {
      toastApiError(error, t, {
        fallbackDescription: t(
          "projects.rehearsals.toast.save_error_desc",
          "Wystąpił problem z zapisem do bazy. Sprawdź formularz i połączenie.",
        ),
      });
    }
  };

  const dayLabel = (day: string): string =>
    formatLocalizedDate(`${day}T12:00:00Z`, { day: "numeric", month: "short" }, i18n.language, "UTC");

  const basis = proposal.basis;
  const basisLine = basis
    ? t("projects.rehearsals.dialog.basis", "Jak próba {{date}}: {{facts}}.", {
        date: formatLocalizedDate(basis.date_time, { day: "numeric", month: "long" }, i18n.language, proposal.timezone),
        facts: [
          formatLocalizedDate(basis.date_time, { weekday: "long" }, i18n.language, proposal.timezone),
          proposal.clock,
          proposal.durationMinutes
            ? t("projects.rehearsals.dialog.minutes", "{{count}} minut", { count: proposal.durationMinutes })
            : null,
        ]
          .filter(Boolean)
          .join(", "),
      })
    : null;
  const isProposed = values.day === (proposal.day ?? "") && values.clock === proposal.clock;

  // What the project already occupies, in the zone each entry was booked in.
  const markers: CalendarMarker[] = [
    ...(proposal.concertDay
      ? [{ date: proposal.concertDay, tone: "ink" as const, label: t(eventMoment.labelKey, eventMoment.fallbackLabel) }]
      : []),
    ...[...proposal.taken].map((date) => ({
      date,
      tone: "sage" as const,
      label: t("projects.rehearsals.markers.rehearsal", "Próba"),
    })),
  ];

  const targets: readonly SegmentedTabItem<RehearsalTargetType>[] = [
    { id: "TUTTI", label: t("projects.rehearsals.form.type_tutti", "Tutti") },
    { id: "SECTIONAL", label: t("projects.rehearsals.form.type_sectional", "Sekcyjna") },
    { id: "CUSTOM", label: t("projects.rehearsals.form.type_custom", "Wybrani") },
  ];
  const sectionLabels: Record<(typeof SECTION_IDS)[number], string> = {
    S: t("projects.rehearsals.voices.sopranos", "Soprany"),
    A: t("projects.rehearsals.voices.altos", "Alty"),
    T: t("projects.rehearsals.voices.tenors", "Tenory"),
    B: t("projects.rehearsals.voices.basses", "Basy"),
  };

  const callNote =
    values.target === "TUTTI"
      ? t("projects.rehearsals.dialog.call_tutti", "Cała obsada, {{count}} osób.", { count: calledCount })
      : values.target === "SECTIONAL"
        ? values.sections.length === 0
          ? t("projects.rehearsals.dialog.call_sections_empty", "Zaznacz sekcje.")
          : t("projects.rehearsals.dialog.call_sections", "Wybrane sekcje, {{count}} osób.", { count: calledCount })
        : t("projects.rehearsals.dialog.call_custom", "Wybranych osób: {{count}}.", { count: calledCount });

  return (
    <SheetDialog
      isOpen={isOpen}
      onClose={close}
      isDirty={values.focus.trim() !== ""}
      isBusy={schedule.isPending}
      size="lg"
      title={t("projects.rehearsals.dialog.title", "Nowa próba")}
      description={project?.title}
      footer={
        <>
          <Button type="button" variant="ghost" casing="sentence" onClick={close} disabled={schedule.isPending}>
            {t("common.actions.cancel", "Anuluj")}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            casing="sentence"
            isLoading={schedule.isPending}
            disabled={!canSubmit}
          >
            {t("projects.rehearsals.dialog.submit", "Dodaj {{count}} prób", { count: Math.max(days.length, 1) })}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)} className="flex flex-col gap-6">
        <div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
            <DateTimeField
              label={t("projects.rehearsals.form.date_time_label", "Data i godzina")}
              value={values.day ? `${values.day}T${values.clock}` : ""}
              onChange={(next) => edit({ day: next.slice(0, 10), clock: next.slice(11, 16) || values.clock })}
              defaultTime={values.clock}
              markers={markers}
              required
            />
            <TimeField
              label={t("projects.rehearsals.form.end_time", "Koniec próby")}
              value={values.endClock}
              onChange={(endClock) => edit({ endClock })}
            />
          </div>
          {basisLine && isProposed && (
            <Text as="p" size="sm" color="muted" className="mt-2">
              {basisLine}
            </Text>
          )}
        </div>

        <LocationPicker
          label={t("projects.rehearsals.dialog.where", "Gdzie")}
          leftIcon={<MapPin aria-hidden="true" />}
          value={values.locationId}
          onChange={(locationId, location) =>
            edit({ locationId, timezone: location?.timezone ?? values.timezone })
          }
          placeholder={t("projects.rehearsals.form.location_placeholder", "Wybierz salę")}
          required
        />

        <FormSection heading={t("projects.rehearsals.form.who", "Kto jest wezwany?")}>
          <SegmentedTabs
            items={targets}
            value={values.target}
            onChange={(target) => edit({ target })}
            ariaLabel={t("projects.rehearsals.form.who", "Kto jest wezwany?")}
          />
          <Text as="p" size="sm" color={isCallEmpty ? "default" : "muted"} className="mt-2">
            {callNote}
          </Text>

          {values.target === "SECTIONAL" && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {SECTION_IDS.map((section) => (
                <TickChip
                  key={section}
                  label={sectionLabels[section]}
                  checked={values.sections.includes(section)}
                  onToggle={() => edit({ sections: toggled(values.sections, section) })}
                />
              ))}
            </div>
          )}

          {values.target === "CUSTOM" && (
            <div className="mt-3 grid max-h-56 grid-cols-1 gap-x-4 overflow-y-auto sm:grid-cols-2">
              {cast.map((seat) => {
                const artist = artistMap.get(String(seat.artist));
                if (!artist) return null;
                const id = String(seat.id);
                return (
                  <label key={id} className="flex cursor-pointer items-center gap-2.5 py-1.5">
                    <Checkbox
                      checked={values.invited.includes(id)}
                      onChange={() => edit({ invited: toggled(values.invited, id) })}
                    />
                    <Text as="span" size="sm" className="min-w-0 truncate">
                      {artist.first_name} {artist.last_name}
                    </Text>
                    <Text as="span" size="xs" color="muted" className="ml-auto shrink-0">
                      {artistRoleLabel(t, artist.voice_type, artist.instrument)}
                    </Text>
                  </label>
                );
              })}
            </div>
          )}

          {values.target !== "CUSTOM" && hasPlayers && (
            <label className="mt-3 flex cursor-pointer items-center gap-2.5">
              <Checkbox
                checked={values.callsInstrumentalists}
                onChange={(event) => edit({ callsInstrumentalists: event.target.checked })}
              />
              <Text as="span" size="sm" color="graphite">
                {t("projects.rehearsals.form.calls_instrumentalists", "Wezwij także instrumentalistów")}
              </Text>
            </label>
          )}
        </FormSection>

        <div>
          <label className="flex w-fit cursor-pointer items-center gap-2.5">
            <Checkbox
              checked={values.weekly}
              disabled={!values.day}
              onChange={(event) => edit({ weekly: event.target.checked })}
            />
            <Text as="span" size="sm" weight="medium">
              {t("projects.rehearsals.dialog.weekly", "Co tydzień do koncertu")}
            </Text>
          </label>
          {values.weekly && series.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {series.map((entry) =>
                entry.isTaken ? (
                  <Text
                    key={entry.day}
                    as="span"
                    size="sm"
                    color="muted"
                    className="inline-flex h-8 items-center px-1.5 tabular-nums"
                  >
                    {t("projects.rehearsals.dialog.taken", "{{date}} już jest", { date: dayLabel(entry.day) })}
                  </Text>
                ) : (
                  <TickChip
                    key={entry.day}
                    label={dayLabel(entry.day)}
                    checked={!values.unticked.includes(entry.day)}
                    onToggle={() => edit({ unticked: toggled(values.unticked, entry.day) })}
                  />
                ),
              )}
            </div>
          )}
        </div>

        {values.showFocus && (
          <Input
            label={t("projects.rehearsals.form.focus", "Temat próby")}
            value={values.focus}
            maxLength={FOCUS_MAX_LENGTH}
            placeholder={t("projects.rehearsals.form.focus_placeholder", "np. Antegenerale, Lark z Radu")}
            onChange={(event) => edit({ focus: event.target.value })}
            autoFocus
          />
        )}
        {values.showLeader && leaders.length > 0 && (
          <Select
            label={t("projects.rehearsals.form.led_by", "Prowadzi")}
            value={values.ledBy || CONDUCTOR_LEADS}
            onValueChange={(next) => edit({ ledBy: next === CONDUCTOR_LEADS ? "" : next })}
            options={[
              { value: CONDUCTOR_LEADS, label: t("projects.rehearsals.form.led_by_conductor", "Dyrygent") },
              ...leaders.map((leader) => ({ value: leader.artist, label: leader.artist_name })),
            ]}
          />
        )}
        {(!values.showFocus || (!values.showLeader && leaders.length > 0)) && (
          <Text as="p" size="sm" color="muted" className="flex flex-wrap items-baseline gap-x-3">
            {t("projects.rehearsals.dialog.add", "Dodaj:")}
            {!values.showFocus && (
              <button
                type="button"
                onClick={() => edit({ showFocus: true })}
                className="rounded-control text-ethereal-ink underline decoration-hairline-strong underline-offset-4 focus-ring"
              >
                {t("projects.rehearsals.dialog.add_focus", "temat")}
              </button>
            )}
            {!values.showLeader && leaders.length > 0 && (
              <button
                type="button"
                onClick={() => edit({ showLeader: true })}
                className="rounded-control text-ethereal-ink underline decoration-hairline-strong underline-offset-4 focus-ring"
              >
                {t("projects.rehearsals.dialog.add_leader", "prowadzącego")}
              </button>
            )}
          </Text>
        )}
      </form>
    </SheetDialog>
  );
};
