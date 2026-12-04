/**
 * @file PlanTextEntry.tsx
 * @description "Wpisz listą": a plan typed as the text conductors already
 * write, one point per line, and read into rows by `lib/planText`. One entry
 * serves both plans: a rehearsal's, whose lines match the programme, and the
 * concert day's, whose lines match a kind or the conductor's words and may be
 * divided by day lines. The caller hands in the matcher, the day reader and
 * what a matched line is called beside its title.
 *
 * The preview under the field is live and marks what every line became (what
 * it matched or a new point, a break, the clock, the minutes and the note), so
 * nothing lands in the plan that the conductor has not seen. A day line heads
 * the lines under it; a line left with nothing to name it by is shown struck
 * through and skipped. The draft stays unsaved until the editor's own save.
 *
 * Ctrl/⌘+Enter adds, Escape closes.
 * @module features/rehearsals/components/plan/PlanTextEntry
 */

import React, { useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Coffee } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/primitives/Button";
import { Textarea } from "@/shared/ui/primitives/Textarea";
import { FieldLabel } from "@/shared/ui/primitives/FieldLabel";
import { Caption, Text } from "@/shared/ui/primitives/typography";
import {
  parsePlanText,
  type PlanTextDayReader,
  type PlanTextMatcher,
  type PlanTextRow,
} from "../../lib/planText";

/** What a row came from, as the preview states it beside its title. */
export interface PlanTextSource {
  readonly text: string;
  /** A match the plan knows (a piece, a kind) in ink with a tick; a new point muted. */
  readonly matched: boolean;
}

export interface PlanTextEntryCopy {
  readonly title: string;
  readonly hint: string;
  readonly placeholder: string;
}

interface PlanTextEntryProps<T> {
  readonly initialText?: string;
  readonly matcher: PlanTextMatcher<T>;
  /** Reads a line that is only a day; without it every line is a row. */
  readonly readDay?: PlanTextDayReader;
  /** A day line's heading in the preview. */
  readonly dayLabel?: (day: number) => string;
  /** What a row came from, or null to say nothing (a break). */
  readonly sourceOf: (row: PlanTextRow<T>) => PlanTextSource | null;
  /** A matched title is a titled work, set in the serif (a rehearsal's pieces). */
  readonly serifMatches?: boolean;
  readonly copy: PlanTextEntryCopy;
  readonly onInsert: (rows: readonly PlanTextRow<T>[]) => void;
  readonly onCancel: () => void;
  readonly className?: string;
}

export const PlanTextEntry = <T,>({
  initialText = "",
  matcher,
  readDay,
  dayLabel,
  sourceOf,
  serifMatches = false,
  copy,
  onInsert,
  onCancel,
  className,
}: PlanTextEntryProps<T>): React.JSX.Element => {
  const { t } = useTranslation();
  const fieldId = useId();
  const hintId = useId();
  const [text, setText] = useState(initialText);
  const lines = useMemo(() => parsePlanText(text, matcher, readDay), [text, matcher, readDay]);
  const rows = useMemo(() => lines.flatMap((line) => (line.kind === "row" ? [line.row] : [])), [lines]);

  const insert = (): void => {
    if (rows.length > 0) onInsert(rows);
  };

  return (
    <div className={cn("flex flex-col gap-3 px-5 py-4", className)}>
      <div className="flex flex-col gap-1">
        <FieldLabel htmlFor={fieldId}>{copy.title}</FieldLabel>
        <Caption id={hintId} color="muted">
          {copy.hint}
        </Caption>
      </div>

      <Textarea
        id={fieldId}
        autoFocus
        rows={6}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            insert();
          } else if (event.key === "Escape") {
            // Marked handled, so the sheet around the editor stays open:
            // Escape closes the entry, never the sheet with the lines.
            event.preventDefault();
            onCancel();
          }
        }}
        placeholder={copy.placeholder}
        aria-describedby={hintId}
      />

      {lines.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <Caption color="muted">{t("rehearsals.plan.text.preview", "Tak to trafi do planu")}</Caption>
          <ol className="divide-y divide-hairline rounded-nested border border-hairline">
            {lines.map((line, index) => (
              <li
                // The lines have no identity of their own; the order is the key.
                key={index}
                className="flex items-baseline gap-3 px-3 py-1.5"
              >
                {line.kind === "row" ? (
                  <PreviewRow row={line.row} source={sourceOf(line.row)} serif={serifMatches && line.row.match !== null} />
                ) : line.kind === "day" ? (
                  <Text as="span" size="sm" weight="semibold" className="first-letter:uppercase">
                    {dayLabel ? dayLabel(line.day) : line.source}
                  </Text>
                ) : (
                  <>
                    <Text as="span" size="sm" color="muted" className="min-w-0 flex-1 truncate line-through">
                      {line.source}
                    </Text>
                    <Caption color="muted" className="shrink-0">
                      {t("rehearsals.plan.text.skipped", "pominięty: brak nazwy")}
                    </Caption>
                  </>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" size="sm" casing="sentence" onClick={onCancel}>
          {t("common.actions.cancel", "Anuluj")}
        </Button>
        <Button variant="primary" size="sm" casing="sentence" onClick={insert} disabled={rows.length === 0}>
          {t("rehearsals.plan.text.insert", "Dodaj {{count}} punktów", { count: rows.length })}
        </Button>
      </div>
    </div>
  );
};

interface PreviewRowProps<T> {
  readonly row: PlanTextRow<T>;
  readonly source: PlanTextSource | null;
  readonly serif: boolean;
}

/** One line as the plan will hold it: clock, title and its source, note, minutes. */
const PreviewRow = <T,>({ row, source, serif }: PreviewRowProps<T>): React.JSX.Element => {
  const { t } = useTranslation();
  return (
    <>
      <Text as="span" size="sm" weight="semibold" className="w-11 shrink-0 text-right tabular-nums">
        {row.startsAt ?? ""}
      </Text>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          {row.isBreak && <Coffee size={12} className="shrink-0 text-ethereal-graphite/50" aria-hidden="true" />}
          <Text
            as="span"
            size={serif ? "md" : "sm"}
            weight={row.isBreak ? "normal" : "medium"}
            color={row.isBreak ? "muted" : "default"}
            className={cn("truncate", serif && "font-serif")}
          >
            {row.title}
          </Text>
          {source &&
            (source.matched ? (
              <Caption color="default" className="inline-flex shrink-0 items-center gap-0.5">
                <Check size={11} aria-hidden="true" />
                {source.text}
              </Caption>
            ) : (
              <Caption color="muted" className="shrink-0">
                {source.text}
              </Caption>
            ))}
        </span>
        {row.note && (
          <Text as="span" size="sm" color="graphite" className="truncate italic">
            {row.note}
          </Text>
        )}
      </span>
      {row.minutes !== null && (
        <Caption color="muted" className="shrink-0 tabular-nums">
          {t("rehearsals.plan.block.length", "{{minutes}} min", { minutes: row.minutes })}
        </Caption>
      )}
    </>
  );
};
