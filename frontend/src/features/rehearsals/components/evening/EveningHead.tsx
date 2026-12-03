/**
 * @file EveningHead.tsx
 * @description The head an evening's page opens under: the evening's place
 * in its project and how far away it is above ("Próba 1 z 3, za 2 dni"), the
 * date as the title, the topic line under it, and the byline — the hours, the
 * room, whom it calls, and who stands in front when that is not the
 * conductor. The page's acts stand at the head's right on the desk and in one
 * row under it on a phone.
 *
 * A fact the state lets change is its own control (`.ai/04` § Inside the
 * sheet): for a manager, a coming evening's date and hours open
 * `DateTimeField` (with "Chór dostanie powiadomienie" in it) and its room the
 * `LocationPicker`, so the page has no `Edytuj`. A picked moment is sent once,
 * when the field closes. A past evening's facts, and every fact for anyone
 * else, are text.
 * @module features/rehearsals/components/evening/EveningHead
 */

import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

import { LocationPicker } from "@/features/logistics/components/LocationPicker";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { DateTimeField } from "@/shared/ui/composites/DateTimeField/DateTimeField";
import { InlineEditable } from "@/shared/ui/primitives/InlineEditable";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import type { Rehearsal } from "@/shared/types";

import { sectionNamesLabel } from "../../lib/sectionLabels";

const WALL_CLOCK = "yyyy-MM-dd'T'HH:mm";
const FALLBACK_ZONE = "Europe/Warsaw";

const TITLE_CLASS = "text-display-sm leading-[1.02] lining-nums lg:text-display-md cover-wide:text-display-lg";

interface EveningHeadProps {
  readonly rehearsal: Rehearsal;
  /** "Próba 1 z 3, za 2 dni": the evening's place and distance. */
  readonly over: string;
  /** A manager on a coming evening: the date, the hours and the room are controls. */
  readonly canMove: boolean;
  readonly onMove: (patch: { readonly date_time?: string; readonly location_id?: string | null }) => void;
  /** Saves the topic line; absent → it is read, and only when one was written. */
  readonly onSaveFocus?: (focus: string) => Promise<unknown>;
  /** The page's acts: its gold, the fork and `⋯`. */
  readonly acts: React.ReactNode;
}

/** The dashed rule under a fact that is its own control, and its chevron. */
const ControlFace = ({
  children,
  large = false,
}: {
  readonly children: React.ReactNode;
  readonly large?: boolean;
}): React.JSX.Element => (
  <span className="inline-flex items-center gap-1.5">
    <span className="border-b border-dashed border-ethereal-ink/30">{children}</span>
    <ChevronDown size={large ? 22 : 14} className="shrink-0 text-ethereal-graphite" aria-hidden="true" />
  </span>
);

export const EveningHead = ({
  rehearsal,
  over,
  canMove,
  onMove,
  onSaveFocus,
  acts,
}: EveningHeadProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const zone = rehearsal.timezone || FALLBACK_ZONE;
  const wall = formatInTimeZone(rehearsal.date_time, zone, WALL_CLOCK);
  // The pick is held while the panel is open and sent once it closes, so a
  // walk through the calendar notifies the choir about one move, not five.
  const [pick, setPick] = useState<string | null>(null);

  const dateLabel = formatLocalizedDate(
    rehearsal.date_time,
    { weekday: "long", day: "numeric", month: "long" },
    i18n.language,
    zone,
  );
  const title = dateLabel.charAt(0).toLocaleUpperCase(i18n.language) + dateLabel.slice(1);
  const hours = [
    formatInTimeZone(rehearsal.date_time, zone, "HH:mm"),
    rehearsal.end_date_time ? formatInTimeZone(rehearsal.end_date_time, zone, "HH:mm") : null,
  ]
    .filter(Boolean)
    .join("–");

  const invited = rehearsal.invited_participations ?? [];
  const call =
    invited.length > 0
      ? t("rehearsals.evening.call.picked", "wybrane osoby: {{count}}", { count: invited.length })
      : rehearsal.called_sections
        ? t("rehearsals.evening.call.sections", "tylko {{sections}}", {
            sections: sectionNamesLabel(rehearsal.called_sections, t).toLocaleLowerCase(i18n.language),
          })
        : t("rehearsals.evening.call.tutti", "tutti");

  const facts = [
    call,
    !rehearsal.is_mandatory ? t("rehearsals.evening.optional", "nieobowiązkowa") : null,
    rehearsal.led_by_name ? t("rehearsals.evening.led_by", "prowadzi {{name}}", { name: rehearsal.led_by_name }) : null,
  ].filter((fact): fact is string => Boolean(fact));

  const commitPick = (): void => {
    if (pick && pick !== wall) onMove({ date_time: fromZonedTime(pick, zone).toISOString() });
    setPick(null);
  };

  const moveField = (face: React.ReactNode, ariaLabel: string): React.JSX.Element => (
    <DateTimeField
      value={pick ?? wall}
      onChange={setPick}
      onClose={commitPick}
      face={face}
      ariaLabel={ariaLabel}
      note={t("rehearsals.evening.move_note", "Chór dostanie powiadomienie")}
    />
  );

  const focus = rehearsal.focus?.trim() ?? "";
  // A topic written before it became one line can hold several; a single-line
  // field would drop the breaks on its first keystroke, so such a topic is read.
  const focusHasLines = /\r?\n/u.test(focus);

  return (
    <header className="mb-6 flex flex-col gap-5 md:flex-row md:items-start md:justify-between md:gap-8">
      <div className="min-w-0">
        <Text as="p" size={null} weight="medium" color="muted" className="mb-3.5 text-meta leading-none">
          {over}
        </Text>
        {canMove ? (
          <>
            <Heading as="h1" className="sr-only">
              {title}
            </Heading>
            <Heading as="div" size={null} weight="medium" className={TITLE_CLASS}>
              {moveField(
                <ControlFace large>{title}</ControlFace>,
                t("rehearsals.evening.move_aria", "Przenieś próbę: {{when}}", { when: `${title}, ${hours}` }),
              )}
            </Heading>
          </>
        ) : (
          <Heading as="h1" size={null} weight="medium" className={TITLE_CLASS}>
            {title}
          </Heading>
        )}

        {onSaveFocus && !focusHasLines ? (
          <div className="mt-2">
            <InlineEditable
              variant="subtitle"
              value={focus}
              onSave={onSaveFocus}
              ariaLabel={t("rehearsals.lead.focus_label", "Temat próby")}
              placeholder={t("rehearsals.lead.focus_placeholder", "np. Antegenerale, Lark z Radu")}
              emptyDisplay={t("rehearsals.lead.focus_empty", "Dodaj temat próby")}
            />
          </div>
        ) : (
          focus && (
            <Text size="lg" color="graphite" className="mt-2 block whitespace-pre-line font-serif italic">
              {focus}
            </Text>
          )
        )}

        {canMove ? (
          // Two controls and the facts, parted by space rather than commas: a
          // comma after a control's chevron stands alone, away from its word.
          // The room's field pads its text by 16 px; pulled back by as much, its
          // name keeps the column's edge when the row wraps on a phone.
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
            <Text as="span" size="md" color="graphite" className="tabular-nums">
              {moveField(<ControlFace>{hours}</ControlFace>, t("rehearsals.evening.move_hours_aria", "Zmień godzinę próby"))}
            </Text>
            <span className="-ml-4 inline-flex w-64 max-w-full">
              <LocationPicker
                variant="property"
                size="sm"
                value={rehearsal.location?.id ?? ""}
                onChange={(locationId) => onMove({ location_id: locationId || null })}
                ariaLabel={t("rehearsals.evening.room_aria", "Sala próby")}
                placeholder={t("rehearsals.evening.no_room", "bez sali")}
              />
            </span>
            <Text as="span" size="md" color="graphite">
              {facts.join(", ")}
            </Text>
          </div>
        ) : (
          <Text as="p" size="md" color="graphite" className="mt-3 tabular-nums">
            {[hours, rehearsal.location?.name ?? t("rehearsals.evening.no_room", "bez sali"), ...facts].join(", ")}
          </Text>
        )}
      </div>
      {acts}
    </header>
  );
};
