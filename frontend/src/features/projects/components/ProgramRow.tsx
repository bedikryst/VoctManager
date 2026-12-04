/**
 * @file ProgramRow.tsx
 * @description One piece of a project's programme on Program → Utwory, as a
 * `RecordRow` that opens the project's piece page. It leads with the piece's
 * number as the programme prints it (`bis` for an encore), the title in the
 * work's serif and the composer under it. In the list's columns the voicing,
 * the duration (stacked on a phone) and, on a wide list, the edition the
 * programme sings from: a select whose resting value names the edition where
 * the piece was published more than once, the imprint where once, and
 * `brak nut` in ink where never, the exception the book cannot bind. That
 * exception is also a flag below the wide list, so no width hides it.
 *
 * In a Mass a piece with no moment stands in its own place with a dashed
 * `Wybierz miejsce` instead of the columns (`PROGRAM_UNPLACED_COLUMNS`). The
 * row's `⋯` holds the moment, the encore (`Na bis` / `Do programu`), the
 * edition for the widths where its column is dropped, and the removal. The
 * grip comes from `useRecordArrange`, as Obsada's.
 * @module features/projects/components/ProgramRow
 */

import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { BookOpen, ListMusic, MapPin, MoreHorizontal, Star, Trash2 } from "lucide-react";

import { formatEditionImprint, formatEditionLabel } from "@/features/archive/constants/piecePdfs";
import { VoicingLetters } from "@/features/archive/components/VoicingLetters";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { fixedRecordArrange, useRecordArrange } from "@/shared/ui/composites/RecordArrange";
import {
  RecordRow,
  recordActionClass,
  type RecordColumn,
  type RecordRowArrange,
} from "@/shared/ui/composites/RecordList";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import { Select } from "@/shared/ui/primitives/Select";
import { Text } from "@/shared/ui/primitives/typography";

import { ENCORE_PLACE, type ProgrammeEntry } from "../hooks/useProjectProgramme";
import { projectPiecePath } from "../lib/projectHubRoutes";
import { formatClockDuration } from "../lib/programDuration";

/** Utwory's columns, in `ProgramRow`'s `meta` order: the voicing, the duration, the edition's control. */
export const PROGRAM_COLUMNS: readonly RecordColumn[] = [
  { width: "xl", align: "start" },
  { width: "xs", compact: "stack" },
  { width: "2xl", align: "start", from: "wide", control: true },
];

/** A piece with no moment yet: `Wybierz miejsce` stands where the columns would. */
export const PROGRAM_UNPLACED_COLUMNS: readonly RecordColumn[] = [
  { width: "xl", control: true, compact: "stack" },
];

export interface ProgramRowActs {
  /** Absent for a concert, whose pieces have no moment. */
  readonly onPlace?: () => void;
  readonly onEncore: () => void;
  readonly onEdition: () => void;
  readonly onSetEdition: (editionId: string) => void;
  readonly onRemove: () => void;
}

interface ProgramRowProps {
  readonly projectId: string;
  readonly entry: ProgrammeEntry;
  /** The row stands in its moment's place: no columns, `Wybierz miejsce` instead. */
  readonly unplaced: boolean;
  readonly acts: ProgramRowActs;
  readonly arrange?: RecordRowArrange;
}

export const ProgramRow = ({ projectId, entry, unplaced, acts, arrange }: ProgramRowProps): React.JSX.Element => {
  const { t } = useTranslation();
  // A dialog opens once the menu has handed focus back to its trigger, so the
  // dialog returns focus there when it closes.
  const chosen = useRef<(() => void) | null>(null);
  const choose = (act: () => void) => () => {
    chosen.current = act;
  };

  const isEncore = entry.place === ENCORE_PLACE;
  const hasScore = entry.editions.length > 0;
  const noScore = t("projects.program.row.no_score", "brak nut");

  const editionCell =
    entry.editions.length > 1 && entry.edition ? (
      <Select
        size="sm"
        className="w-full"
        value={entry.edition.id}
        onValueChange={acts.onSetEdition}
        options={entry.editions.map((link) => ({ value: link.id, label: formatEditionLabel(link) }))}
        ariaLabel={t("projects.program.edition.aria", "Wydanie nut: {{title}}", { title: entry.title })}
      />
    ) : entry.edition ? (
      <Text as="span" size="sm" color="graphite" className="truncate">
        {formatEditionImprint(entry.edition) ?? formatEditionLabel(entry.edition)}
      </Text>
    ) : (
      <Text as="span" size="sm" weight="medium" color="default">
        {noScore}
      </Text>
    );

  const placeButton = acts.onPlace ? (
    <Button
      variant="outline"
      size="sm"
      casing="sentence"
      className="border-dashed border-hairline-strong"
      onClick={acts.onPlace}
    >
      {t("projects.program.row.choose_place", "Wybierz miejsce")}
    </Button>
  ) : null;

  return (
    <RecordRow
      open={{ to: projectPiecePath(projectId, entry.pieceId) }}
      title={entry.title}
      voice="work"
      leading={
        <Text as="span" size="sm" color="muted" className="w-7 text-right tabular-nums">
          {entry.number === null ? t("projects.index.encore", "bis") : entry.number}
        </Text>
      }
      flags={
        hasScore ? null : (
          <Badge variant="ink" className="@6xl:hidden">
            {noScore}
          </Badge>
        )
      }
      facts={[entry.composer]}
      meta={
        unplaced
          ? [placeButton]
          : [
              entry.voicing ? <VoicingLetters voicing={entry.voicing} /> : null,
              formatClockDuration(entry.durationSeconds),
              editionCell,
            ]
      }
      arrange={arrange}
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="icon"
              size="icon"
              className={recordActionClass}
              aria-label={t("projects.program.row.menu_aria", "Więcej: {{title}}", { title: entry.title })}
            >
              <MoreHorizontal size={16} aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            onCloseAutoFocus={() => {
              const act = chosen.current;
              chosen.current = null;
              act?.();
            }}
          >
            {acts.onPlace && (
              <DropdownMenuItem icon={<MapPin size={16} />} onSelect={choose(acts.onPlace)}>
                {t("projects.program.row.place", "Miejsce w liturgii…")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              icon={isEncore ? <ListMusic size={16} /> : <Star size={16} />}
              onSelect={acts.onEncore}
            >
              {isEncore
                ? t("projects.program.row.to_programme", "Do programu")
                : t("projects.program.row.to_encore", "Na bis")}
            </DropdownMenuItem>
            {entry.editions.length > 1 && (
              <DropdownMenuItem
                icon={<BookOpen size={16} />}
                description={entry.edition ? formatEditionLabel(entry.edition) : undefined}
                onSelect={choose(acts.onEdition)}
              >
                {t("projects.program.row.edition", "Wydanie…")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem destructive icon={<Trash2 size={16} />} onSelect={acts.onRemove}>
              {t("projects.program.row.remove", "Usuń z programu")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    />
  );
};

/** A row alone in its place: the grip's width, no grip. */
export const FixedProgramRow = (
  props: Omit<ProgramRowProps, "arrange"> & { readonly scope: "mode" | "grip" },
): React.JSX.Element => {
  const { scope, ...rowProps } = props;
  return <ProgramRow {...rowProps} arrange={fixedRecordArrange(scope)} />;
};

/** A programme row with its grip; its arrows move the row one place within its place. */
export const SortableProgramRow = ({
  scope,
  onStep,
  ...props
}: Omit<ProgramRowProps, "arrange"> & {
  readonly scope: "mode" | "grip";
  readonly onStep: (delta: -1 | 1) => void;
}): React.JSX.Element => {
  const { t } = useTranslation();
  const arrange = useRecordArrange({
    id: props.entry.id,
    scope,
    onStep,
    label: t("projects.program.order.drag_aria", "Przeciągnij, aby zmienić kolejność: {{title}}", {
      title: props.entry.title,
    }),
  });
  return <ProgramRow {...props} arrange={arrange} />;
};
