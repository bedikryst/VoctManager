/**
 * @file managerCalendar.dto.ts
 * @description The two reads of a manager's Kalendarz, as the server sends them
 * (`roster/queries/calendar_queries.py`): Terminy's dates across the projects
 * in preparation, each begun evening with its roll's figures, and
 * Frekwencja's season register, one strip of marks per singer.
 * @module features/schedule/types/managerCalendar
 */

import type { ProjectEventKind, ProjectStatus } from "@/features/projects/constants/projectDomain";
import type { AttendanceStatus } from "@/shared/types";

export interface CalendarPlace {
  readonly id: string;
  readonly name: string;
}

export interface CalendarProject {
  readonly id: string;
  readonly title: string;
  readonly status: ProjectStatus;
  readonly date_time: string | null;
  readonly timezone: string;
  readonly call_time: string | null;
  readonly event_kind: ProjectEventKind;
  readonly location: CalendarPlace | null;
}

/**
 * A begun evening's roll: the seats it calls (less the declined), how many
 * have a row, and of those who came, came late, were excused or absent.
 * `gaps` is what `Wszyscy obecni` would write.
 */
export interface CalendarRoll {
  readonly called: number;
  readonly entered: number;
  readonly gaps: number;
  readonly attended: number;
  readonly late: number;
  readonly excused: number;
  readonly absent: number;
}

export interface CalendarEvening {
  readonly id: string;
  readonly project: string;
  readonly date_time: string;
  readonly end_date_time: string | null;
  readonly timezone: string;
  readonly duration_minutes: number | null;
  readonly focus: string;
  readonly is_mandatory: boolean;
  readonly called_sections: string;
  readonly calls_instrumentalists: boolean;
  readonly invited_participations: readonly string[];
  readonly location: CalendarPlace | null;
  readonly has_plan: boolean;
  /** Null until the register opens, two hours before the start. */
  readonly roll: CalendarRoll | null;
}

export interface ManagerCalendar {
  readonly projects: readonly CalendarProject[];
  readonly evenings: readonly CalendarEvening[];
}

/**
 * One singer at one evening. Null where the evening did not call them and
 * nothing was written; `status: null` where it called them and nobody
 * entered them.
 */
export interface SeasonMark {
  readonly status: AttendanceStatus | null;
  readonly minutes_late?: number | null;
  readonly filled_in_bulk?: boolean;
  readonly recorded_at?: string | null;
}

export interface SeasonSinger {
  readonly artist: string;
  readonly first_name: string;
  readonly last_name: string;
  readonly voice_type: string | null;
  /** One per evening, in the evenings' order. */
  readonly marks: readonly (SeasonMark | null)[];
}

export interface SeasonEvening {
  readonly id: string;
  readonly project: string;
  readonly date_time: string;
  readonly timezone: string;
  readonly focus: string;
  readonly is_mandatory: boolean;
  readonly called_sections: string;
}

export interface SeasonRegister {
  /** The year the season starts in: 2026 is 1 September 2026 to 31 August 2027. */
  readonly season: number;
  readonly starts_on: string;
  readonly ends_on: string;
  /** Every season with an evening, the current one first. */
  readonly seasons: readonly number[];
  /** In the order their runs of columns stand. */
  readonly projects: readonly { readonly id: string; readonly title: string }[];
  /** The season's begun evenings, a project's evenings one run. */
  readonly evenings: readonly SeasonEvening[];
  readonly singers: readonly SeasonSinger[];
}
