/**
 * @file DayPlanRow.tsx
 * @description One point of the concert day in the producer's editor (DP10).
 * At rest it reads as the singer will read it: the hours (`17:00–17:45`; a
 * start taken from the point above drawn muted, as a consequence rather than a
 * promise), the name, under it the note, the place when it is not the venue,
 * and who the point is for when it is not everyone. A word of the point's own
 * shows the kind the system knows behind it (`Akustyka · Próba akustyczna`,
 * DP3). A clock earlier than the end above it says so, and stays where it is.
 *
 * A click turns the row into its fields: the clock, the name (the kinds, then
 * the conductor's words from earlier plans, or a word typed here; DP4) and the
 * minutes, and in `⋯` the rest: Notatka, Miejsce, Kto, Dzień, Usuń. An empty
 * optional field shows only once it is asked for. The editor holds which row
 * is open and re-sorts the plan when it closes.
 * @module features/projects/components/dayplan/DayPlanRow
 */

import React, { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MoreHorizontal } from "lucide-react";

import { LocationPicker } from "@/features/logistics/components/LocationPicker";
import { cn } from "@/shared/lib/utils";
import type { DayPlanCalled, DayPlanWord } from "@/shared/types";
import { TimeField } from "@/shared/ui/composites/DateTimeField";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { SearchSelect, type SearchSelectOption } from "@/shared/ui/composites/SearchSelect";
import { Button } from "@/shared/ui/primitives/Button";
import { Checkbox } from "@/shared/ui/primitives/Checkbox";
import { FieldLabel } from "@/shared/ui/primitives/FieldLabel";
import { Input } from "@/shared/ui/primitives/Input";
import { Select, type SelectOption } from "@/shared/ui/primitives/Select";
import { Caption, Text } from "@/shared/ui/primitives/typography";

import type { DayPlanDraft, DayPlanPatch } from "../../editors/types";
import {
  calledName,
  calledTag,
  DAY_PLAN_CALLED,
  DAY_PLAN_KINDS,
  defaultCalled,
  isDayPlanKind,
  kindName,
  pointTitle,
} from "../../lib/dayPlanKinds";
import { resolveTypedName } from "../../lib/dayPlanText";
import { formatClock, placedHours, type PlacedPoint } from "../../lib/dayTimeline";
import { SECTION_LETTERS } from "../../lib/voiceFamilies";

/** The clock column, wide enough for `16:30–17:30` in the sans's figures. */
export const DAY_PLAN_GUTTER = "w-24 shrink-0";

/** The optional fields `⋯` opens. */
type OptionalField = "note" | "place" | "who" | "day";

const KIND_VALUE = "k:";
const WORD_VALUE = "w:";

const wordValue = (word: DayPlanWord): string => `${WORD_VALUE}${word.kind}:${word.label}`;

const SECTION_NAME: Readonly<Record<string, readonly [string, string]>> = {
  S: ["rehearsals.voices.sopranos", "Soprany"],
  A: ["rehearsals.voices.altos", "Alty"],
  T: ["rehearsals.voices.tenors", "Tenory"],
  B: ["rehearsals.voices.basses", "Basy"],
};

interface DayPlanRowProps {
  readonly placed: PlacedPoint<DayPlanDraft>;
  readonly isOpen: boolean;
  /** The row the clock has reached on the day itself: ruled in ink. */
  readonly isCurrent: boolean;
  /** Whether a point stands above this one on its day, so a cleared clock can flow from it. */
  readonly followsAnother: boolean;
  readonly words: readonly DayPlanWord[];
  /** A place's name by its id; null for one the venues list does not hold. */
  readonly placeName: (locationId: string) => string | null;
  readonly dayOptions: readonly SelectOption[];
  readonly onOpen: (key: string) => void;
  readonly onClose: () => void;
  readonly onUpdate: (key: string, patch: DayPlanPatch) => void;
  readonly onRemove: (key: string) => void;
}

export const DayPlanRow = ({
  placed,
  isOpen,
  isCurrent,
  followsAnother,
  words,
  placeName,
  dayOptions,
  onOpen,
  onClose,
  onUpdate,
  onRemove,
}: DayPlanRowProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { point } = placed;
  const title = pointTitle(t, point);
  const kindBehindWord = point.label.trim() && point.kind ? kindName(t, point.kind) : null;
  const tag = calledTag(t, point.called, point.called_sections);
  const place = point.location_id ? placeName(point.location_id) : null;
  const hours = placedHours(placed);

  const rule = cn(
    "relative before:absolute before:inset-y-0 before:-left-3 before:w-0.5",
    isCurrent && "before:bg-ethereal-ink",
  );

  if (!isOpen) {
    return (
      <li className={rule} aria-current={isCurrent ? "step" : undefined}>
        <button
          type="button"
          onClick={() => onOpen(point.key)}
          className="flex w-full items-start gap-4 py-3 text-left transition-colors hover:bg-ethereal-ink/3 focus-ring-inset"
        >
          <Text
            as="span"
            size="sm"
            weight="medium"
            color={placed.derived ? "muted" : "default"}
            className={cn(DAY_PLAN_GUTTER, "pt-px tabular-nums")}
          >
            {hours}
          </Text>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex flex-wrap items-baseline gap-x-2">
              <Text as="span" size="md" weight="medium" color={title ? "default" : "muted"}>
                {title || t("projects.day_plan.row.unnamed", "Punkt bez nazwy")}
              </Text>
              {kindBehindWord && (
                <Caption color="muted">{kindBehindWord}</Caption>
              )}
            </span>
            {point.note && (
              <Text as="span" size="sm" color="graphite">
                {point.note}
              </Text>
            )}
            {place && (
              <Text as="span" size="sm" color="graphite">
                {place}
              </Text>
            )}
            {tag && <Caption color="muted">{tag}</Caption>}
            {placed.overlaps && (
              <Caption color="default">
                {t("projects.day_plan.row.overlaps", "Zaczyna się przed końcem poprzedniego punktu")}
              </Caption>
            )}
          </span>
        </button>
      </li>
    );
  }

  return (
    <OpenRow
      placed={placed}
      followsAnother={followsAnother}
      words={words}
      dayOptions={dayOptions}
      className={rule}
      onClose={onClose}
      onUpdate={onUpdate}
      onRemove={onRemove}
    />
  );
};

interface OpenRowProps {
  readonly placed: PlacedPoint<DayPlanDraft>;
  readonly followsAnother: boolean;
  readonly words: readonly DayPlanWord[];
  readonly dayOptions: readonly SelectOption[];
  readonly className: string;
  readonly onClose: () => void;
  readonly onUpdate: (key: string, patch: DayPlanPatch) => void;
  readonly onRemove: (key: string) => void;
}

const OpenRow = ({
  placed,
  followsAnother,
  words,
  dayOptions,
  className,
  onClose,
  onUpdate,
  onRemove,
}: OpenRowProps): React.JSX.Element => {
  const { t } = useTranslation();
  const sectionsId = useId();
  const { point } = placed;
  const update = (patch: DayPlanPatch): void => onUpdate(point.key, patch);

  // An optional field stands while it holds a value, or once `⋯` asked for it.
  const [asked, setAsked] = useState<ReadonlySet<OptionalField>>(new Set());
  const shows = (field: OptionalField, holdsValue: boolean): boolean => holdsValue || asked.has(field);
  const ask = (field: OptionalField): void => setAsked((current) => new Set(current).add(field));

  const nameOptions = useMemo<SearchSelectOption[]>(() => {
    const kinds = DAY_PLAN_KINDS.map((kind) => ({ value: `${KIND_VALUE}${kind}`, label: kindName(t, kind) }));
    const known = words.map((word) => ({
      value: wordValue(word),
      label: word.label,
      description: word.kind ? kindName(t, word.kind) : undefined,
    }));
    // A word typed here and not yet saved is an option too, so the field shows it.
    const own = point.label && !words.some((word) => word.label === point.label && word.kind === point.kind)
      ? [{ value: wordValue(point), label: point.label, description: point.kind ? kindName(t, point.kind) : undefined }]
      : [];
    return [...own, ...kinds, ...known];
  }, [point, t, words]);

  const nameValue = point.label ? wordValue(point) : point.kind ? `${KIND_VALUE}${point.kind}` : "";

  /** A kind picked from the list sets who it calls, as its default does; a word keeps who was chosen. */
  const chooseName = (value: string): void => {
    if (value.startsWith(KIND_VALUE)) {
      const kind = value.slice(KIND_VALUE.length);
      if (isDayPlanKind(kind)) update({ kind, label: "", called: defaultCalled(kind), called_sections: "" });
      return;
    }
    const body = value.slice(WORD_VALUE.length);
    const separator = body.indexOf(":");
    const kind = body.slice(0, separator);
    update({ kind: isDayPlanKind(kind) ? kind : "", label: body.slice(separator + 1) });
  };

  const calledOptions = useMemo<SelectOption[]>(
    () => DAY_PLAN_CALLED.map((called) => ({ value: called, label: calledName(t, called) })),
    [t],
  );

  const toggleSection = (letter: string, on: boolean): void => {
    const letters = SECTION_LETTERS.filter((candidate) =>
      candidate === letter ? on : point.called_sections.includes(candidate),
    ).join("");
    update({ called_sections: letters });
  };

  const derivedClock = placed.derived && placed.start !== null ? formatClock(placed.start) : null;

  return (
    <li className={cn(className, "flex flex-col gap-4 py-4")}>
      <div className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-end gap-3 sm:grid-cols-[7rem_minmax(0,1fr)_6.5rem_auto]">
        <TimeField
          label={t("projects.day_plan.fields.time", "Godzina")}
          value={point.starts_at ?? ""}
          onChange={(starts_at) => update({ starts_at })}
          fallback={derivedClock ?? undefined}
        />

        <SearchSelect
          label={t("projects.day_plan.fields.name", "Nazwa")}
          options={nameOptions}
          value={nameValue}
          onValueChange={chooseName}
          placeholder={t("projects.day_plan.fields.name_placeholder", "Wybierz albo wpisz")}
          searchPlaceholder={t("projects.day_plan.fields.name_search", "Rozśpiewanie, obiad, próba z organistą…")}
          action={{
            label: (query) => t("projects.day_plan.fields.name_own", "Własna nazwa: „{{name}}”", { name: query }),
            requiresQuery: true,
            onSelect: (query) => {
              const name = resolveTypedName(query, point.kind, words);
              update(
                name.kind !== point.kind
                  ? { ...name, called: defaultCalled(name.kind), called_sections: "" }
                  : name,
              );
            },
          }}
        />

        <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">
          <Input
            label={t("projects.day_plan.fields.minutes", "Minuty")}
            type="number"
            inputMode="numeric"
            min={1}
            max={1440}
            value={point.minutes ?? ""}
            onChange={(event) => {
              const minutes = Number.parseInt(event.target.value, 10);
              update({ minutes: Number.isFinite(minutes) && minutes > 0 ? Math.min(minutes, 1440) : null });
            }}
            rightElement={<Caption color="muted">{t("projects.day_plan.fields.minutes_unit", "min")}</Caption>}
          />
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="col-start-3 row-start-1 mb-1 sm:col-start-auto sm:row-start-auto"
              aria-label={t("projects.day_plan.row.more", "Więcej o punkcie")}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => ask("note")} disabled={shows("note", Boolean(point.note))}>
              {t("projects.day_plan.fields.note", "Notatka")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => ask("place")} disabled={shows("place", Boolean(point.location_id))}>
              {t("projects.day_plan.fields.place", "Miejsce")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => ask("who")} disabled={shows("who", point.called !== "ALL")}>
              {t("projects.day_plan.fields.who", "Kto")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => ask("day")} disabled={shows("day", point.day !== 0)}>
              {t("projects.day_plan.fields.day", "Dzień")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onSelect={() => onRemove(point.key)}>
              {t("projects.day_plan.row.remove", "Usuń punkt")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* A clock of its own is a promise; without one the point flows from
          the one above it, and the way back to that is said in words. */}
      {derivedClock ? (
        <Caption color="muted">
          {t("projects.day_plan.row.derived", "Zaczyna się o {{clock}}, po poprzednim punkcie.", { clock: derivedClock })}
        </Caption>
      ) : (
        point.starts_at &&
        followsAnother && (
          <div>
            <Button type="button" variant="ghost" size="sm" casing="sentence" onClick={() => update({ starts_at: null })}>
              {t("projects.day_plan.row.flow", "Zacznij po poprzednim punkcie")}
            </Button>
          </div>
        )
      )}

      {shows("note", Boolean(point.note)) && (
        <Input
          label={t("projects.day_plan.fields.note", "Notatka")}
          value={point.note}
          maxLength={200}
          autoFocus={asked.has("note") && !point.note}
          onChange={(event) => update({ note: event.target.value })}
          placeholder={t("projects.day_plan.fields.note_placeholder", "np. wejście od zakrystii, nuty w teczkach")}
        />
      )}

      {shows("place", Boolean(point.location_id)) && (
        <LocationPicker
          label={t("projects.day_plan.fields.place", "Miejsce")}
          value={point.location_id ?? ""}
          onChange={(locationId) => update({ location_id: locationId || null })}
          placeholder={t("projects.day_plan.fields.place_venue", "Miejsce wydarzenia")}
          clearLabel={t("projects.day_plan.fields.place_venue", "Miejsce wydarzenia")}
        />
      )}

      {shows("who", point.called !== "ALL") && (
        <div className="flex flex-col gap-3">
          <Select
            label={t("projects.day_plan.fields.who", "Kto")}
            options={calledOptions}
            value={point.called}
            onValueChange={(called) =>
              update({
                called: called as DayPlanCalled,
                called_sections: called === "SECTIONS" ? point.called_sections : "",
              })
            }
          />
          {point.called === "SECTIONS" && (
            <div className="flex flex-col gap-1.5">
              <FieldLabel id={sectionsId}>{t("projects.day_plan.fields.sections", "Sekcje")}</FieldLabel>
              <div role="group" aria-labelledby={sectionsId} className="flex flex-wrap gap-x-5 gap-y-2">
                {SECTION_LETTERS.map((letter) => {
                  const [key, fallback] = SECTION_NAME[letter] ?? [letter, letter];
                  return (
                    <label key={letter} className="flex cursor-pointer items-center gap-2 pointer-coarse:min-h-11">
                      <Checkbox
                        checked={point.called_sections.includes(letter)}
                        onChange={(event) => toggleSection(letter, event.target.checked)}
                      />
                      <Text as="span" size="sm">
                        {t(key, fallback)}
                      </Text>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {shows("day", point.day !== 0) && (
        <Select
          label={t("projects.day_plan.fields.day", "Dzień")}
          options={dayOptions}
          value={String(point.day)}
          onValueChange={(day) => update({ day: Number(day) })}
        />
      )}

      <div className="flex justify-end">
        <Button type="button" variant="ghost" size="sm" casing="sentence" onClick={onClose}>
          {t("projects.day_plan.row.done", "Gotowe")}
        </Button>
      </div>
    </li>
  );
};
