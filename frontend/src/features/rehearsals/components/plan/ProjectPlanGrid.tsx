/**
 * @file ProjectPlanGrid.tsx
 * @description Próby → Utwory: the project's plans read across, in the
 * sheet's grammar (`.ai/04` § Inside the sheet). Rows are the programme's
 * pieces, columns the rehearsals by date, and each cell what that evening
 * does with the piece — planned, in reserve, done, not done — so a conductor
 * sees which piece has not had an evening yet and gives it one without opening
 * eight plans. Every state has its own glyph; colour only repeats it.
 *
 * One sentence over the grid answers "czy zdążę": the minutes the coming
 * evenings hold against the minutes planned on them, the pieces neither
 * rehearsed nor planned, and what the figures cannot see. At the right, two
 * figures per piece: the minutes done and the minutes planned
 * (`readProjectPlans`).
 *
 * An evening that has not started takes a tap: an empty cell puts the piece
 * on that plan, a filled one takes it off (asking first when the row carries
 * a note, minutes, a clock or an exclusion — the tap would lose them). A piece
 * sitting twice on one evening opens the editor instead, which is the one
 * place that can say which copy goes. A started evening is the record and
 * only reads. The date heading opens that evening's plan either way.
 *
 * Layout follows the attendance register: a frozen name rail, the dates
 * scrolling sideways under it on a phone.
 * @module features/rehearsals/components/plan/ProjectPlanGrid
 */

import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { CalendarX2, Check, Circle, CircleDashed, Music, Plus, X } from "lucide-react";

import type { Rehearsal } from "@/shared/types";
import { cn } from "@/shared/lib/utils";
import { formatLocalizedDate, formatLocalizedTime } from "@/shared/lib/time/intl";
import { formatShortWeekday } from "@/shared/lib/time/weekday";
import { ConfirmModal } from "@/shared/ui/composites/ConfirmModal";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { Button } from "@/shared/ui/primitives/Button";
import { projectHubPath } from "@/features/projects/lib/projectHubRoutes";
import { Caption, Metric, Text } from "@/shared/ui/primitives/typography";
import type { ProjectPlanReading } from "../../lib/projectPlanReading";
import {
  useProjectPlanGrid,
  type PlanCellState,
  type PlanGridCell,
  type PlanGridColumn,
  type PlanGridRow,
} from "./useProjectPlanGrid";

interface ProjectPlanGridProps {
  readonly projectId: string;
  /** The project's rehearsals, sorted by date. */
  readonly rehearsals: readonly Rehearsal[];
  readonly onOpenPlan: (rehearsal: Rehearsal) => void;
}

/** A removal the conductor is asked about before the row and what it carries go. */
interface PendingRemoval {
  readonly rehearsalId: string;
  readonly pieceId: string;
  readonly title: string;
  readonly date: string;
}

const STATE_ORDER: readonly PlanCellState[] = ["planned", "reserve", "done", "not_done"];

const HEAD_CELL = "border-b border-hairline-strong px-4 py-3 text-left align-bottom font-normal";

const CellGlyph = ({ state }: { readonly state: PlanCellState }): React.JSX.Element => {
  switch (state) {
    case "done":
      return (
        <Check size={16} strokeWidth={2.25} className="text-ethereal-sage" aria-hidden="true" />
      );
    case "not_done":
      return <X size={14} className="text-ethereal-graphite/60" aria-hidden="true" />;
    case "reserve":
      return <CircleDashed size={13} className="text-ethereal-graphite" aria-hidden="true" />;
    case "planned":
      return <Circle size={11} className="fill-current text-ethereal-ink" aria-hidden="true" />;
  }
};

const CellMark = ({ cell }: { readonly cell: PlanGridCell }): React.JSX.Element | null => {
  if (cell.state === null) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 transition-opacity",
        cell.isPending && "opacity-40",
      )}
    >
      <CellGlyph state={cell.state} />
      {cell.count > 1 && (
        <Caption as="span" color="graphite" className="tabular-nums">
          {`×${cell.count}`}
        </Caption>
      )}
    </span>
  );
};

/** The sentence over the grid: the time ahead, the untouched pieces, the blind spots. */
const useAheadSentence = (
  reading: ProjectPlanReading,
  rows: readonly PlanGridRow[],
): string => {
  const { t, i18n } = useTranslation();
  const { ahead } = reading;
  const parts: string[] = [];
  if (ahead.evenings === 0) {
    parts.push(t("rehearsals.plan.grid.ahead.none", "Do koncertu nie ma już prób."));
  } else {
    const evenings = t("schedule.agenda.rehearsals_count", { count: ahead.evenings });
    const values = { evenings, length: ahead.lengthMinutes, planned: ahead.plannedMinutes, untimed: ahead.untimed };
    parts.push(
      ahead.untimed === ahead.evenings
        ? t("rehearsals.plan.grid.ahead.no_length", "Do koncertu {{evenings}} bez godziny końca; w planach {{planned}} min.", values)
        : ahead.untimed > 0
          ? t(
              "rehearsals.plan.grid.ahead.part_length",
              "Do koncertu {{evenings}}, razem {{length}} min (bez godziny końca: {{untimed}}); w planach {{planned}} min.",
              values,
            )
          : t("rehearsals.plan.grid.ahead.length", "Do koncertu {{evenings}}, razem {{length}} min; w planach {{planned}} min.", values),
    );
  }
  const untouched = rows
    .filter((row) => {
      const piece = reading.pieces.get(row.pieceId);
      return !piece?.rehearsed && !piece?.planned;
    })
    .map((row) => row.title);
  if (untouched.length > 0) {
    parts.push(
      t("rehearsals.plan.grid.ahead.untouched", "Jeszcze bez próby i bez planu: {{titles}}.", {
        titles: new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(untouched),
      }),
    );
  }
  if (ahead.unsizedRows > 0) {
    parts.push(
      t("rehearsals.plan.grid.ahead.unsized", "Punkty bez czasu: {{count}}; nie wchodzą do minut w planach.", {
        count: ahead.unsizedRows,
      }),
    );
  }
  if (reading.pastWithoutPlan > 0) {
    parts.push(
      t("rehearsals.plan.grid.ahead.unplanned", "Minione próby bez planu: {{count}}; nie wchodzą do minut przećwiczonych.", {
        count: reading.pastWithoutPlan,
      }),
    );
  }
  return parts.join(" ");
};

export const ProjectPlanGrid = ({
  projectId,
  rehearsals,
  onOpenPlan,
}: ProjectPlanGridProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { rows, columns, reading, cellOf, setInPlan } = useProjectPlanGrid(projectId, rehearsals);
  const sentence = useAheadSentence(reading, rows);
  const [removal, setRemoval] = useState<PendingRemoval | null>(null);

  // Resolved once for the grid rather than once per cell.
  const stateLabels = useMemo(
    () =>
      new Map<PlanCellState | "none", string>([
        ["planned", t("rehearsals.plan.grid.state.planned", "W planie")],
        ["reserve", t("rehearsals.plan.grid.state.reserve", "Jeśli starczy czasu")],
        ["done", t("rehearsals.plan.grid.state.done", "Przerobione")],
        ["not_done", t("rehearsals.plan.grid.state.not_done", "Nieprzerobione")],
        ["none", t("rehearsals.plan.grid.state.none", "Poza planem")],
      ]),
    [t],
  );

  const columnDates = useMemo(
    () =>
      new Map(
        columns.map((column) => {
          const { rehearsal } = column;
          return [
            String(rehearsal.id),
            {
              weekday: formatShortWeekday(rehearsal.date_time, rehearsal.timezone),
              day: formatLocalizedDate(
                rehearsal.date_time,
                { day: "numeric" },
                undefined,
                rehearsal.timezone,
              ),
              month: formatLocalizedDate(
                rehearsal.date_time,
                { month: "short" },
                undefined,
                rehearsal.timezone,
              ),
              time: formatLocalizedTime(
                rehearsal.date_time,
                { hour: "2-digit", minute: "2-digit" },
                undefined,
                rehearsal.timezone,
              ),
              spoken: formatLocalizedDate(
                rehearsal.date_time,
                { weekday: "long", day: "numeric", month: "long" },
                undefined,
                rehearsal.timezone,
              ),
              // No weekday: this one follows "próby" in a sentence, where a
              // nominative weekday cannot stand.
              inline: formatLocalizedDate(
                rehearsal.date_time,
                { day: "numeric", month: "long" },
                undefined,
                rehearsal.timezone,
              ),
            },
          ] as const;
        }),
      ),
    [columns],
  );

  const tapCell = (column: PlanGridColumn, row: PlanGridRow, cell: PlanGridCell): void => {
    const rehearsalId = String(column.rehearsal.id);
    if (cell.count > 1) {
      onOpenPlan(column.rehearsal);
      return;
    }
    if (cell.state === null) {
      setInPlan(rehearsalId, row.pieceId, true);
      return;
    }
    if (cell.carriesContent) {
      setRemoval({
        rehearsalId,
        pieceId: row.pieceId,
        title: row.title,
        date: columnDates.get(rehearsalId)?.inline ?? "",
      });
      return;
    }
    setInPlan(rehearsalId, row.pieceId, false);
  };

  const confirmRemoval = (): void => {
    if (removal) setInPlan(removal.rehearsalId, removal.pieceId, false);
    setRemoval(null);
  };

  const renderHeader = (column: PlanGridColumn): React.JSX.Element => {
    const { rehearsal } = column;
    const dates = columnDates.get(String(rehearsal.id));
    const letters =
      (rehearsal.invited_participations?.length ?? 0) === 0 ? rehearsal.called_sections ?? "" : "";
    const detail = [dates?.time, letters].filter(Boolean).join(" · ");
    const description = [dates?.spoken, dates?.time, rehearsal.focus]
      .filter((part): part is string => Boolean(part))
      .join(" · ");

    return (
      <th
        key={rehearsal.id}
        scope="col"
        title={description}
        className="min-w-16 border-b border-hairline-strong p-0 align-top font-normal"
      >
        <button
          type="button"
          onClick={() => onOpenPlan(rehearsal)}
          aria-label={t("rehearsals.plan.grid.open_plan", "Otwórz plan próby: {{date}}", {
            date: description,
          })}
          className="flex w-full flex-col items-center gap-0.5 px-1 pb-2 pt-3 transition-colors hover:bg-ethereal-ink/3 focus-ring-inset"
        >
          <Caption color="muted">{dates?.weekday}</Caption>
          <Metric as="span" size="lg" className="leading-none">
            {dates?.day}
          </Metric>
          <Caption color="muted">{dates?.month}</Caption>
          <Caption color="muted" className="whitespace-nowrap tabular-nums">
            {detail}
          </Caption>
          {column.sendState && (
            <Caption color={column.sendState === "unsent" ? "default" : "muted"}>
              {column.sendState === "unsent"
                ? t("rehearsals.plan.grid.unsent", "Niewysłane")
                : t("rehearsals.plan.grid.draft", "Szkic")}
            </Caption>
          )}
        </button>
      </th>
    );
  };

  const renderCell = (column: PlanGridColumn, row: PlanGridRow): React.JSX.Element => {
    const rehearsalId = String(column.rehearsal.id);
    const cell = cellOf(rehearsalId, row.pieceId);
    const state = stateLabels.get(cell.state ?? "none") ?? "";
    const described = t("rehearsals.plan.grid.cell", "{{piece}}, {{date}}: {{state}}", {
      piece: row.title,
      date: columnDates.get(rehearsalId)?.spoken ?? "",
      state:
        cell.count > 1
          ? `${state}, ${t("rehearsals.plan.grid.times", "{{times}} razy", { times: cell.count })}`
          : state,
    });

    if (column.isLocked) {
      return (
        <td
          key={rehearsalId}
          title={described}
          className="border-b border-hairline bg-ethereal-ink/2 p-0"
        >
          <span className="flex h-11 items-center justify-center" aria-hidden="true">
            <CellMark cell={cell} />
          </span>
          <span className="sr-only">{described}</span>
        </td>
      );
    }

    const action =
      cell.count > 1
        ? t("rehearsals.plan.grid.action.open", "Otwórz plan tej próby")
        : cell.state === null
          ? t("rehearsals.plan.grid.action.add", "Dodaj do planu")
          : t("rehearsals.plan.grid.action.remove", "Usuń z planu");
    const label = `${described}. ${action}`;

    return (
      <td
        key={rehearsalId}
        className="border-b border-hairline p-0 group-hover/row:bg-ethereal-ink/3"
      >
        <button
          type="button"
          onClick={() => tapCell(column, row, cell)}
          title={label}
          aria-label={label}
          className="group/cell flex h-11 w-full items-center justify-center transition-colors duration-150 hover:bg-ethereal-ink/6 focus-ring-inset"
        >
          {cell.state === null && !cell.isPending ? (
            <Plus
              size={14}
              className="text-ethereal-graphite opacity-0 transition-opacity group-hover/cell:opacity-100 group-focus-visible/cell:opacity-100"
              aria-hidden="true"
            />
          ) : (
            <CellMark cell={cell} />
          )}
        </button>
      </td>
    );
  };

  const minutesLabel = (minutes: number, touched: boolean): string =>
    minutes > 0
      ? t("rehearsals.plan.grid.minutes", "{{minutes}} min", { minutes })
      : touched
        ? t("rehearsals.plan.grid.untimed", "bez czasu")
        : "—";

  const renderFigures = (row: PlanGridRow): React.JSX.Element => {
    const piece = reading.pieces.get(row.pieceId);
    return (
      <>
        <td className="border-b border-l border-hairline border-l-hairline-strong px-3 text-right group-hover/row:bg-ethereal-ink/3">
          <Text as="span" size="sm" color={piece?.rehearsed ? "default" : "muted"} className="whitespace-nowrap tabular-nums">
            {minutesLabel(piece?.doneMinutes ?? 0, piece?.rehearsed ?? false)}
          </Text>
        </td>
        <td className="border-b border-hairline px-3 text-right group-hover/row:bg-ethereal-ink/3">
          <Text as="span" size="sm" color={piece?.planned ? "default" : "muted"} className="whitespace-nowrap tabular-nums">
            {minutesLabel(piece?.plannedMinutes ?? 0, piece?.planned ?? false)}
          </Text>
        </td>
      </>
    );
  };

  const renderBody = (): React.JSX.Element => {
    if (columns.length === 0) {
      return (
        <StatePanel
          variant="inline"
          className="px-5 py-10"
          icon={<CalendarX2 size={24} aria-hidden="true" />}
          title={t("rehearsals.plan.grid.empty.rehearsals_title", "Brak prób")}
          description={t(
            "rehearsals.plan.grid.empty.rehearsals_desc",
            "Każda zapisana próba stanie się tu kolumną.",
          )}
        />
      );
    }

    if (rows.length === 0) {
      return (
        <StatePanel
          variant="inline"
          className="px-5 py-10"
          icon={<Music size={24} aria-hidden="true" />}
          title={t("rehearsals.plan.grid.empty.program_title", "Program jest pusty")}
          description={t(
            "rehearsals.plan.grid.empty.program_desc",
            "Każdy utwór programu dostanie tu swój wiersz.",
          )}
          actions={
            <Button asChild variant="outline" size="sm">
              <Link to={projectHubPath(projectId, "program")}>
                {t("rehearsals.plan.grid.empty.program_action", "Otwórz program")}
              </Link>
            </Button>
          }
        />
      );
    }

    return (
      // `border-separate`, as in the attendance register: a collapsed border
      // belongs to the table and detaches from a sticky cell as it scrolls.
      <table className="w-full border-separate border-spacing-0 text-left">
        <caption className="sr-only">
          {t(
            "rehearsals.plan.grid.caption",
            "Plany prób: wiersze to utwory programu, kolumny to próby.",
          )}
        </caption>

        <thead>
          <tr>
            <th
              scope="col"
              className={cn(HEAD_CELL, "sticky left-0 z-10 min-w-44 border-r border-r-hairline-strong bg-ethereal-marble")}
            >
              <Caption color="muted">{t("rehearsals.plan.grid.piece", "Utwór")}</Caption>
            </th>

            {columns.map(renderHeader)}

            <th scope="col" className={cn(HEAD_CELL, "border-l border-l-hairline-strong px-3 text-right")}>
              <Caption color="muted">{t("rehearsals.plan.grid.done_minutes", "Przećwiczone")}</Caption>
            </th>
            <th scope="col" className={cn(HEAD_CELL, "px-3 text-right")}>
              <Caption color="muted">{t("rehearsals.plan.grid.planned_minutes", "W planach")}</Caption>
            </th>
          </tr>
        </thead>

        <tbody>
          {rows.map((row) => (
            <tr key={row.pieceId} className="group/row">
              <th
                scope="row"
                className="sticky left-0 z-10 border-b border-r border-hairline border-r-hairline-strong bg-ethereal-marble px-4 text-left font-normal"
              >
                <Text
                  as="span"
                  size="sm"
                  weight="medium"
                  truncate
                  title={row.title}
                  className="block max-w-40 sm:max-w-64"
                >
                  {row.title}
                </Text>
              </th>

              {columns.map((column) => renderCell(column, row))}

              {renderFigures(row)}
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const hasGrid = columns.length > 0 && rows.length > 0;

  return (
    <>
      {hasGrid && (
        <Text as="p" size="md" color="graphite" className="mb-6 max-w-205">
          {sentence}
        </Text>
      )}
      <div className="overflow-x-auto">{renderBody()}</div>
      {hasGrid && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          {STATE_ORDER.map((state) => (
            <span key={state} className="flex items-center gap-1.5">
              <span className="flex h-5 w-5 items-center justify-center">
                <CellGlyph state={state} />
              </span>
              <Caption color="graphite">{stateLabels.get(state)}</Caption>
            </span>
          ))}
          <Caption color="muted" className="sm:ml-auto">
            {t(
              "rehearsals.plan.grid.hint",
              "Pole przyszłej próby dodaje utwór do planu albo go usuwa; data otwiera próbę",
            )}
          </Caption>
        </div>
      )}

      <ConfirmModal
        isOpen={removal !== null}
        title={t("rehearsals.plan.grid.remove.title", "Usunąć „{{title}}” z planu?", {
          title: removal?.title ?? "",
        })}
        description={t(
          "rehearsals.plan.grid.remove.desc",
          "W planie próby {{date}} ten punkt ma notatkę, minuty, godzinę lub wykluczenia — przepadną razem z nim.",
          { date: removal?.date ?? "" },
        )}
        confirmText={t("rehearsals.plan.grid.remove.confirm", "Usuń z planu")}
        isDestructive={true}
        onConfirm={confirmRemoval}
        onCancel={() => setRemoval(null)}
      />
    </>
  );
};
