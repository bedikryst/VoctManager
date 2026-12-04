/**
 * @file RollRow.tsx
 * @description One singer on the evening's roll: a row on the sheet, as the
 * register reads them (`.ai/04` § Inside the sheet). The name over the voice,
 * then the four states as one segmented control, the register's legend in
 * word and mark with the chosen state lifted, then what the row knows (minutes
 * late, the note the singer or the roll gave, `wpisane zbiorczo` for a mark
 * the bulk fill wrote). The states stand right after the name column, so every
 * row's control lines up under the last and the eye never crosses an empty
 * middle from a name to its states; what the row knows takes the width left.
 * On a phone the states take a line of their own under the name, the marks
 * alone with the word on the chosen one.
 *
 * A state is written the moment it is chosen. The minutes and the note are
 * written when their field is left. Every write goes through the create
 * endpoint, which keeps one row per seat, unless the record already has its
 * server id; so a second tap while the first is in flight never addresses the
 * optimistic id the first one left in the cache. A mistaken entry is put right
 * by choosing the right state; clearing a seat back to no entry is the
 * register's slip's (`Usuń wpis`).
 *
 * A manager may excuse the singer across a span from here (`Dłużej…`), only
 * once this evening already reads as an absence.
 * @module features/rehearsals/components/evening/RollRow
 */

import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";

import { artistRoleLabel } from "@/shared/lib/voiceTypes";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { SegmentedTabs, type SegmentedTabItem } from "@/shared/ui/composites/SegmentedTabs";
import { Input } from "@/shared/ui/primitives/Input";
import { Text } from "@/shared/ui/primitives/typography";
import type { Artist, Attendance, AttendanceStatus, Participation } from "@/shared/types";

import { useUpsertAttendanceRecord } from "../../api/rehearsals.queries";
import { REGISTER_STATES, useRegisterStateWords } from "../../constants/attendanceMeta";
import type { AttendanceUpsertDTO } from "../../types/rehearsals.dto";
import { LEGEND_MARK_DENSITY, RegisterMark } from "../RegisterMark";

interface RollRowProps {
  readonly seat: Participation;
  readonly artist: Artist;
  readonly rehearsalId: string;
  readonly record: Attendance | undefined;
  /**
   * Opens the span sheet for this singer; mounted once by the roll, so forty
   * rows do not carry forty portals. Must be referentially stable.
   */
  readonly onOpenSpan?: (artistId: string) => void;
}

/** A record the server has answered for; an optimistic one still carries a client id. */
const serverId = (record: Attendance | undefined): string | undefined =>
  record && !String(record.id).startsWith("optimistic-") ? String(record.id) : undefined;

const minutesOf = (value: string): number | null => {
  const minutes = Number.parseInt(value, 10);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
};

const RollRowInner = ({ seat, artist, rehearsalId, record, onOpenSpan }: RollRowProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const words = useRegisterStateWords();
  const upsert = useUpsertAttendanceRecord();
  const status = record?.status ?? null;

  const [minutes, setMinutes] = useState(record?.minutes_late ? String(record.minutes_late) : "");
  const [note, setNote] = useState(record?.excuse_note ?? "");
  // The fields follow the record whenever the server's answer changes it.
  useEffect(() => {
    setMinutes(record?.minutes_late ? String(record.minutes_late) : "");
    setNote(record?.excuse_note ?? "");
  }, [record?.minutes_late, record?.excuse_note]);

  const fullName = `${artist.first_name} ${artist.last_name}`;
  const voice = artist.voice_type
    ? artistRoleLabel(t, artist.voice_type, artist.instrument)
    : (artist.voice_type_display ?? "");

  const write = async (next: AttendanceStatus, fields: { minutes?: string; note?: string } = {}): Promise<void> => {
    const payload: AttendanceUpsertDTO = {
      rehearsal: rehearsalId,
      participation: seat.id,
      status: next,
      minutes_late: next === "LATE" ? minutesOf(fields.minutes ?? minutes) : null,
      excuse_note: next === "PRESENT" ? "" : (fields.note ?? note).trim(),
    };
    try {
      await upsert.mutateAsync({ id: serverId(record), data: payload });
    } catch {
      toast.error(t("rehearsals.toast.save_error_title", "Błąd zapisu"), {
        description: `${t("rehearsals.toast.save_error_desc", "Nie udało się zapisać dla:")} ${artist.last_name}`,
      });
    }
  };

  const saveMinutes = (): void => {
    if (status !== "LATE" || minutesOf(minutes) === (record?.minutes_late ?? null)) return;
    void write("LATE");
  };
  const saveNote = (): void => {
    if (status === null || status === "PRESENT" || note.trim() === (record?.excuse_note ?? "")) return;
    void write(status);
  };

  // The chosen state's mark at full strength, the others faded, so a column of
  // rows reads as a column of states.
  const items: SegmentedTabItem<AttendanceStatus>[] = REGISTER_STATES.map((state) => ({
    id: state,
    label: words[state],
    mark: (
      <span className={state === status ? undefined : "opacity-45"}>
        <RegisterMark mark={{ status: state }} density={LEGEND_MARK_DENSITY} />
      </span>
    ),
  }));

  const bulk =
    record?.filled_in_bulk && record.recorded_at
      ? t("schedule.season.mark.bulk", "wpisane zbiorczo {{date}}", {
          date: formatLocalizedDate(record.recorded_at, { day: "2-digit", month: "2-digit" }, i18n.language),
        })
      : null;
  const canSpan = onOpenSpan !== undefined && (status === "ABSENT" || status === "EXCUSED");
  const hasMiddle = bulk !== null || (status !== null && status !== "PRESENT");

  return (
    <li className="grid grid-cols-1 gap-x-8 gap-y-2 border-b border-hairline py-3 @2xl:grid-cols-[minmax(9rem,14rem)_auto] @2xl:items-center @5xl:grid-cols-[minmax(9rem,14rem)_auto_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col">
        <Text as="span" size="base" weight="medium" className="wrap-break-word leading-snug">
          {fullName}
        </Text>
        {voice && (
          <Text as="span" size="sm" color="muted" className="leading-snug">
            {voice}
          </Text>
        )}
      </div>

      <SegmentedTabs
        items={items}
        value={status}
        onChange={(next) => void write(next)}
        ariaLabel={t("rehearsals.roll.states_label", "Obecność: {{name}}", { name: fullName })}
        size="target"
        phoneLabels="chosen"
      />

      <div
        className={
          hasMiddle
            ? "flex min-w-0 items-center gap-x-3 @2xl:col-start-2 @5xl:col-start-3"
            : "hidden"
        }
      >
        {status === "LATE" && (
          <span className="flex shrink-0 items-center gap-1">
            <span className="w-14 shrink-0">
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                variant="ghost"
                value={minutes}
                onChange={(event) => setMinutes(event.target.value)}
                onBlur={saveMinutes}
                placeholder="–"
                aria-label={t("rehearsals.roll.minutes_label", "Minuty spóźnienia: {{name}}", { name: fullName })}
                className="px-2 py-2 text-right tabular-nums"
              />
            </span>
            <Text as="span" size="sm" color="graphite">
              {t("rehearsals.roll.minutes_unit", "min")}
            </Text>
          </span>
        )}
        {status !== null && status !== "PRESENT" && (
          <span className="min-w-0 flex-1">
            <Input
              type="text"
              variant="ghost"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              onBlur={saveNote}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              maxLength={255}
              placeholder={t("rehearsals.roll.note_placeholder", "Notatka")}
              aria-label={t("rehearsals.roll.note_label", "Notatka: {{name}}", { name: fullName })}
              className="px-2 py-2"
            />
          </span>
        )}
        {bulk && (
          <Text as="span" size="sm" color="muted" className="shrink-0">
            {bulk}
          </Text>
        )}
        {canSpan && (
          <button
            type="button"
            onClick={() => onOpenSpan?.(String(seat.artist))}
            className="shrink-0 rounded-chip text-sm text-ethereal-graphite underline decoration-hairline-strong underline-offset-4 outline-none transition-colors hover:text-ethereal-ink focus-ring"
          >
            {t("rehearsals.roll.span", "Dłużej…")}
          </button>
        )}
      </div>
    </li>
  );
};

/**
 * Memoized on what the row draws: forty rows re-render on every write to the
 * roll's cache, and only the one written has changed.
 */
export const RollRow = React.memo(
  RollRowInner,
  (prev, next) =>
    prev.record?.id === next.record?.id &&
    prev.record?.status === next.record?.status &&
    prev.record?.excuse_note === next.record?.excuse_note &&
    prev.record?.minutes_late === next.record?.minutes_late &&
    prev.record?.filled_in_bulk === next.record?.filled_in_bulk &&
    prev.rehearsalId === next.rehearsalId &&
    prev.artist === next.artist &&
    !!prev.onOpenSpan === !!next.onOpenSpan,
);

RollRow.displayName = "RollRow";
