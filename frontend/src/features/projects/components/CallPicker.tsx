/**
 * @file CallPicker.tsx
 * @description Who an evening calls, asked one way wherever it is asked: when
 * the evening is created (`NewRehearsalDialog`) and when it changes
 * (`CallDialog`, `Kto jest wezwany…`). Tutti and a sectional are rules the
 * server resolves against the cast on every read, so a singer who joins later
 * is called without a re-save; only a hand-picked call names people. Players
 * are reached by a rule only when asked (`calls_instrumentalists`). The note
 * under the choice counts whom the rule reaches today, the declined left out.
 * @module features/projects/components/CallPicker
 */

import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { resolveInvited } from "@/features/rehearsals/lib/attendanceStats";
import { cn } from "@/shared/lib/utils";
import { artistRoleLabel, isInstrumentalist } from "@/shared/lib/voiceTypes";
import { SegmentedTabs, type SegmentedTabItem } from "@/shared/ui/composites/SegmentedTabs";
import { Checkbox } from "@/shared/ui/primitives/Checkbox";
import { Text } from "@/shared/ui/primitives/typography";
import type { Rehearsal } from "@/shared/types";

import { useProjectArtistsDictionary, useProjectParticipations } from "../api/project.queries";
import type { RehearsalTargetType } from "../editors/types";
import { canonicalSectionLetters } from "../lib/voiceFamilies";

const SECTION_IDS = ["S", "A", "T", "B"] as const;

export interface CallValue {
  readonly target: RehearsalTargetType;
  readonly sections: readonly string[];
  /** Participation ids, for a hand-picked call. */
  readonly invited: readonly string[];
  readonly callsInstrumentalists: boolean;
}

export const TUTTI_CALL: CallValue = { target: "TUTTI", sections: [], invited: [], callsInstrumentalists: false };

/** The stored rule read back as the picker's choice. */
export const callValueOf = (
  evening: Pick<Rehearsal, "called_sections" | "calls_instrumentalists"> & {
    readonly invited_participations?: readonly string[];
  },
): CallValue => {
  const invited = (evening.invited_participations ?? []).map(String);
  const sections = (evening.called_sections ?? "").split("").filter(Boolean);
  return {
    target: invited.length > 0 ? "CUSTOM" : sections.length > 0 ? "SECTIONAL" : "TUTTI",
    sections,
    invited,
    callsInstrumentalists: Boolean(evening.calls_instrumentalists),
  };
};

/** The choice as the evening stores it. */
export const callFieldsOf = (
  value: CallValue,
): {
  readonly called_sections: string;
  readonly invited_participations: string[];
  readonly calls_instrumentalists: boolean;
} => ({
  called_sections: value.target === "SECTIONAL" ? canonicalSectionLetters(value.sections) : "",
  invited_participations: value.target === "CUSTOM" ? [...value.invited] : [],
  calls_instrumentalists: value.callsInstrumentalists,
});

/** A sectional with no section, or a hand-picked call with nobody, calls no one. */
export const isCallEmpty = (value: CallValue): boolean =>
  (value.target === "CUSTOM" && value.invited.length === 0) ||
  (value.target === "SECTIONAL" && value.sections.length === 0);

const toggled = (values: readonly string[], value: string): string[] =>
  values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value];

/** A chip with its own tick: a date of a series, or a section called. */
export const TickChip = ({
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

interface CallPickerProps {
  readonly projectId: string;
  readonly value: CallValue;
  readonly onChange: (patch: Partial<CallValue>) => void;
}

export const CallPicker = ({ projectId, value, onChange }: CallPickerProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { data: participations = [] } = useProjectParticipations(projectId);
  const { data: artists = [] } = useProjectArtistsDictionary();

  const cast = useMemo(
    () =>
      participations.filter(
        (participation) => String(participation.project) === projectId && participation.status !== "DEC",
      ),
    [participations, projectId],
  );
  const artistMap = useMemo(() => new Map(artists.map((artist) => [String(artist.id), artist])), [artists]);
  const hasPlayers = cast.some((seat) =>
    isInstrumentalist(artistMap.get(String(seat.artist))?.voice_type ?? seat.artist_voice_type),
  );

  const fields = callFieldsOf(value);
  const calledCount =
    value.target === "CUSTOM"
      ? value.invited.length
      : resolveInvited({ ...fields, invited_participations: [] }, cast).length;
  const empty = isCallEmpty(value);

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

  const note =
    value.target === "TUTTI"
      ? t("projects.rehearsals.dialog.call_tutti", "Cała obsada, {{count}} osób.", { count: calledCount })
      : value.target === "SECTIONAL"
        ? value.sections.length === 0
          ? t("projects.rehearsals.dialog.call_sections_empty", "Zaznacz sekcje.")
          : t("projects.rehearsals.dialog.call_sections", "Wybrane sekcje, {{count}} osób.", { count: calledCount })
        : t("projects.rehearsals.dialog.call_custom", "Wybranych osób: {{count}}.", { count: calledCount });

  return (
    <div>
      <SegmentedTabs
        items={targets}
        value={value.target}
        onChange={(target) => onChange({ target })}
        ariaLabel={t("projects.rehearsals.form.who", "Kto jest wezwany?")}
      />
      <Text as="p" size="sm" color={empty ? "default" : "muted"} className="mt-2">
        {note}
      </Text>

      {value.target === "SECTIONAL" && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {SECTION_IDS.map((section) => (
            <TickChip
              key={section}
              label={sectionLabels[section]}
              checked={value.sections.includes(section)}
              onToggle={() => onChange({ sections: toggled(value.sections, section) })}
            />
          ))}
        </div>
      )}

      {value.target === "CUSTOM" && (
        <div className="mt-3 grid max-h-56 grid-cols-1 gap-x-4 overflow-y-auto sm:grid-cols-2">
          {cast.map((seat) => {
            const artist = artistMap.get(String(seat.artist));
            if (!artist) return null;
            const id = String(seat.id);
            return (
              <label key={id} className="flex cursor-pointer items-center gap-2.5 py-1.5">
                <Checkbox
                  checked={value.invited.includes(id)}
                  onChange={() => onChange({ invited: toggled(value.invited, id) })}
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

      {value.target !== "CUSTOM" && hasPlayers && (
        <label className="mt-3 flex cursor-pointer items-center gap-2.5">
          <Checkbox
            checked={value.callsInstrumentalists}
            onChange={(event) => onChange({ callsInstrumentalists: event.target.checked })}
          />
          <Text as="span" size="sm" color="graphite">
            {t("projects.rehearsals.form.calls_instrumentalists", "Wezwij także instrumentalistów")}
          </Text>
        </label>
      )}
    </div>
  );
};
