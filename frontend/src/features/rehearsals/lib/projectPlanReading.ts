/**
 * @file projectPlanReading.ts
 * @description Próby → Utwory's figures, read off the project's plans: per
 * piece, the minutes done (its main rows ticked or read done on evenings
 * begun) and the minutes planned (its main rows on evenings not begun), and
 * for the sentence over the grid, the time ahead against the time claimed.
 *
 * A row's minutes are its length as the plan states it (`rowLengths`: its own
 * minutes, else the gap its clock leaves to the next fixed clock), so a plan
 * written in clocks alone counts too. Reserve rows count nothing: they are
 * what an evening does if time is left. What the figures cannot see is
 * counted beside them, so a total never pretends to be whole: coming rows
 * with no length, and begun evenings with no plan at all.
 * @module features/rehearsals/lib/projectPlanReading
 */

import type { Rehearsal, RehearsalPlanItem } from "@/shared/types";

import { eveningClocksOf, rowLengths } from "./rehearsalPlan";

export interface PlanEvening {
  readonly rehearsal: Pick<Rehearsal, "id" | "date_time" | "timezone" | "duration_minutes" | "end_date_time">;
  /** Null when no read carries the evening's plan yet. */
  readonly rows: readonly RehearsalPlanItem[] | null;
}

export interface PieceReading {
  /** Minutes of the piece's main rows done on evenings begun. */
  readonly doneMinutes: number;
  /** Minutes of the piece's main rows on evenings not begun. */
  readonly plannedMinutes: number;
  /** Some row of the piece was done, timed or not. */
  readonly rehearsed: boolean;
  /** The piece stands on a coming evening's plan, timed or not. */
  readonly planned: boolean;
}

export interface ProjectPlanReading {
  readonly pieces: ReadonlyMap<string, PieceReading>;
  readonly ahead: {
    readonly evenings: number;
    /** Evenings ahead with no end time: their length is unknown. */
    readonly untimed: number;
    /** The timed evenings' lengths, summed. */
    readonly lengthMinutes: number;
    /** Every main row's length on those evenings, breaks and free rows included. */
    readonly plannedMinutes: number;
    /** Main rows ahead (breaks aside) with no length to count. */
    readonly unsizedRows: number;
  };
  /** Begun evenings whose plan is empty: what was done on them is not counted. */
  readonly pastWithoutPlan: number;
}

const EMPTY_PIECE: PieceReading = { doneMinutes: 0, plannedMinutes: 0, rehearsed: false, planned: false };

export const readProjectPlans = (evenings: readonly PlanEvening[], nowMs: number): ProjectPlanReading => {
  const pieces = new Map<string, PieceReading>();
  const ahead = { evenings: 0, untimed: 0, lengthMinutes: 0, plannedMinutes: 0, unsizedRows: 0 };
  let pastWithoutPlan = 0;

  const touch = (pieceId: string, patch: (current: PieceReading) => PieceReading): void => {
    pieces.set(pieceId, patch(pieces.get(pieceId) ?? EMPTY_PIECE));
  };

  for (const { rehearsal, rows } of evenings) {
    const begun = Date.parse(rehearsal.date_time) <= nowMs;
    const plan = rows ?? [];
    if (!begun) {
      ahead.evenings += 1;
      if (rehearsal.duration_minutes) ahead.lengthMinutes += rehearsal.duration_minutes;
      else ahead.untimed += 1;
    } else if (rows !== null && plan.length === 0) {
      pastWithoutPlan += 1;
    }

    const main = plan.filter((row) => !row.is_reserve);
    const { start, end } = eveningClocksOf(rehearsal);
    const lengths = rowLengths(
      main.map((row) => ({ startsAt: row.starts_at || null, minutes: row.minutes })),
      start,
      end,
    );

    main.forEach((row, index) => {
      const minutes = lengths[index]?.minutes ?? null;
      const pieceId = row.piece === null ? null : String(row.piece);
      if (begun) {
        if (pieceId && row.done === true) {
          touch(pieceId, (current) => ({
            ...current,
            rehearsed: true,
            doneMinutes: current.doneMinutes + (minutes ?? 0),
          }));
        }
        return;
      }
      if (minutes !== null) ahead.plannedMinutes += minutes;
      else if (!row.is_break) ahead.unsizedRows += 1;
      if (pieceId) {
        touch(pieceId, (current) => ({
          ...current,
          planned: true,
          plannedMinutes: current.plannedMinutes + (minutes ?? 0),
        }));
      }
    });
  }

  return { pieces, ahead, pastWithoutPlan };
};
