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
 * `DateTimeField` (with "Chór dostanie powiadomienie" in it, and the end's
 * clock under the start's) and its room the `LocationPicker`, whose zone the
 * evening takes, so the page has no `Edytuj`. While the project has
 * assistants, who leads is a control in the byline too. A picked moment is
 * sent once, when the field closes. A past evening's facts, and every fact for
 * anyone else, are text.
 * @module features/rehearsals/components/evening/EveningHead
 */

import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

import { LocationPicker } from "@/features/logistics/components/LocationPicker";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { DateTimeField, minutesBetweenClocks } from "@/shared/ui/composites/DateTimeField";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { InlineEditable } from "@/shared/ui/primitives/InlineEditable";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import type { Rehearsal } from "@/shared/types";

import { eveningFacts } from "../../lib/eveningFacts";

const WALL_CLOCK = "yyyy-MM-dd'T'HH:mm";
const FALLBACK_ZONE = "Europe/Warsaw";
/** The leader menu's value for the resting case (`led_by` null). */
const CONDUCTOR_LEADS = "__conductor__";

/** What a manager's controls in the head may change. */
export interface EveningHeadPatch {
  readonly date_time?: string;
  readonly duration_minutes?: number | null;
  readonly location_id?: string | null;
  readonly timezone?: string;
  readonly led_by_id?: string | null;
}

export interface EveningLeader {
  readonly artistId: string;
  readonly name: string;
}

const TITLE_CLASS = "text-display-sm leading-[1.02] lining-nums lg:text-display-md cover-wide:text-display-lg";

interface EveningHeadProps {
  readonly rehearsal: Rehearsal;
  /** "Próba 1 z 3, za 2 dni": the evening's place and distance. */
  readonly over: string;
  /** A manager on a coming evening: the date, the hours and the room are controls. */
  readonly canMove: boolean;
  readonly onMove: (patch: EveningHeadPatch) => void;
  /** The project's assistants who may lead; with any, a manager picks the leader in the byline. */
  readonly leaders?: readonly EveningLeader[];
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
  leaders = [],
}: EveningHeadProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const zone = rehearsal.timezone || FALLBACK_ZONE;
  const wall = formatInTimeZone(rehearsal.date_time, zone, WALL_CLOCK);
  // The pick is held while the panel is open and sent once it closes, so a
  // walk through the calendar notifies the choir about one move, not five.
  const [pick, setPick] = useState<string | null>(null);
  const [pickEnd, setPickEnd] = useState<string | null>(null);
  const endWall = rehearsal.end_date_time ? formatInTimeZone(rehearsal.end_date_time, zone, "HH:mm") : "";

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

  const picksLeader = canMove && leaders.length > 0;
  // The leader's control states who leads, so the facts leave the leader out.
  const facts = eveningFacts(picksLeader ? { ...rehearsal, led_by_name: null } : rehearsal, t, i18n.language, {
    withTutti: true,
  });

  const commitPick = (): void => {
    const start = pick ?? wall;
    const patch: { -readonly [Key in keyof EveningHeadPatch]: EveningHeadPatch[Key] } = {};
    if (pick && pick !== wall) patch.date_time = fromZonedTime(pick, zone).toISOString();
    if (pickEnd !== null && pickEnd !== endWall) {
      patch.duration_minutes = pickEnd ? minutesBetweenClocks(start.slice(11, 16), pickEnd) : null;
    }
    if (Object.keys(patch).length > 0) onMove(patch);
    setPick(null);
    setPickEnd(null);
  };

  const moveField = (face: React.ReactNode, ariaLabel: string, withEnd = false): React.JSX.Element => (
    <DateTimeField
      value={pick ?? wall}
      onChange={setPick}
      onClose={commitPick}
      face={face}
      ariaLabel={ariaLabel}
      note={t("rehearsals.evening.move_note", "Chór dostanie powiadomienie")}
      endValue={withEnd ? (pickEnd ?? endWall) : undefined}
      onEndChange={withEnd ? setPickEnd : undefined}
    />
  );

  // A room in another zone keeps the evening's wall clock: 18:30 stays 18:30 there.
  const moveRoom = (locationId: string, roomZone: string | undefined): void => {
    const nextZone = roomZone || zone;
    onMove({
      location_id: locationId || null,
      ...(nextZone !== zone
        ? { timezone: nextZone, date_time: fromZonedTime(wall, nextZone).toISOString() }
        : {}),
    });
  };

  const leaderName = rehearsal.led_by_name ?? t("projects.rehearsals.form.led_by_conductor", "Dyrygent").toLocaleLowerCase(i18n.language);
  const leaderControl = picksLeader ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="rounded-chip text-left focus-ring"
          aria-label={t("rehearsals.evening.leader_aria", "Kto prowadzi próbę")}
        >
          <Text as="span" size="md" color="graphite">
            <ControlFace>{t("rehearsals.evening.led_by", "prowadzi {{name}}", { name: leaderName })}</ControlFace>
          </Text>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuRadioGroup
          value={rehearsal.led_by_artist_id ?? CONDUCTOR_LEADS}
          onValueChange={(next) => onMove({ led_by_id: next === CONDUCTOR_LEADS ? null : next })}
        >
          <DropdownMenuRadioItem value={CONDUCTOR_LEADS}>
            {t("projects.rehearsals.form.led_by_conductor", "Dyrygent")}
          </DropdownMenuRadioItem>
          {leaders.map((leader) => (
            <DropdownMenuRadioItem key={leader.artistId} value={leader.artistId}>
              {leader.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;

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
              {moveField(
                <ControlFace>{hours}</ControlFace>,
                t("rehearsals.evening.move_hours_aria", "Zmień godzinę próby"),
                true,
              )}
            </Text>
            <span className="-ml-4 inline-flex w-64 max-w-full">
              <LocationPicker
                variant="property"
                size="sm"
                value={rehearsal.location?.id ?? ""}
                onChange={(locationId, location) => moveRoom(locationId, location?.timezone)}
                ariaLabel={t("rehearsals.evening.room_aria", "Sala próby")}
                placeholder={t("rehearsals.evening.no_room", "bez sali")}
              />
            </span>
            <Text as="span" size="md" color="graphite">
              {facts.join(", ")}
            </Text>
            {leaderControl}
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
