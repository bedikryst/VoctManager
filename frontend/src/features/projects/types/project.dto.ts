/**
 * @file project.dto.ts
 * @description Data Transfer Objects for Project domain mutations.
 * Strictly mirrors backend payload contracts to protect the network boundary.
 */

import type {
  Attendance,
  CrewAssignmentStatus,
  DayPlanCalled,
  DayPlanKind,
  VoiceLine,
  ParticipationStatus,
} from "@/shared/types";

import type {
  ProjectEventKind,
  ProjectStatus,
} from "../constants/projectDomain";

export interface ProjectCreateDTO {
  title: string;
  date_time: string;
  timezone: string;
  call_time?: string | null;
  conductor?: string | null;
  location_id?: string | null;
  dress_code_male?: string | null;
  dress_code_female?: string | null;
  spotify_playlist_url?: string | null;
  description?: string | null;
  status?: ProjectStatus;
  event_kind?: ProjectEventKind;
  /** The whole plan, replaced on save; the server stores it in the plan's order. */
  day_plan?: DayPlanPointWriteDTO[];
  entrance_note?: string | null;
  parking_note?: string | null;
  dressing_room_note?: string | null;
  onsite_contact_name?: string | null;
  onsite_contact_phone?: string | null;
}

/**
 * One point of the day plan as the editor sends it (`DayPlanPointDTO`). It
 * carries no id: the plan is saved whole. A kind or a label is required.
 */
export interface DayPlanPointWriteDTO {
  kind: DayPlanKind | "";
  label: string;
  note: string;
  day: number;
  /** `HH:MM` on the point's day, or null for a start taken from the point above. */
  starts_at: string | null;
  minutes: number | null;
  /** Null for the event's own venue. */
  location_id: string | null;
  called: DayPlanCalled;
  called_sections: string;
}

export type ProjectUpdateDTO = Partial<ProjectCreateDTO> & {
  status?: ProjectStatus;
};

export interface ParticipationCreateDTO {
  artist: string;
  project: string;
  status: ParticipationStatus;
  /** This singer's seat in the concert's line-up; `""` clears it. */
  default_voice_line?: VoiceLine | "";
  /** Leads their voice section here, which heads them in every cast listing. */
  is_section_leader?: boolean;
  /** Comes straight to the venue instead of travelling with the group. */
  joins_on_site?: boolean;
}

export type ParticipationUpdateDTO = Partial<ParticipationCreateDTO>;

/**
 * A voice section in the order the conductor just gave it. Sent whole, because
 * moving one name moves every name under it — and written silently: a singer who
 * changed places has had nothing about their engagement changed.
 */
export interface CastOrderDTO {
  project: string;
  order: readonly { participation: string; section_rank: number }[];
}

/**
 * A programme in its new order (`POST program-items/reorder/`), every piece
 * once. A row may carry the moment or the encore the same edit gave it, so a
 * piece moved to another moment is one request. The server files the order by
 * the pieces' places and answers with the programme as stored.
 */
export interface ProgrammeOrderDTO {
  project: string;
  order: readonly {
    id: string;
    order: number;
    liturgical_slot?: string;
    is_encore?: boolean;
  }[];
}

export interface CrewAssignmentCreateDTO {
  collaborator: string;
  project: string;
  role_description?: string;
  status?: CrewAssignmentStatus;
}

export type CrewAssignmentUpdateDTO = Partial<CrewAssignmentCreateDTO>;

/**
 * `POST rehearsals/series/`: one evening on each instant of `date_times`
 * (`Nowa próba`, once or `Co tydzień do koncertu`), everything else shared;
 * created all or none.
 */
export interface RehearsalSeriesCreateDTO {
  project_id: string;
  date_times: string[];
  /** Length in minutes; null = nobody timed it, and no surface states an end. */
  duration_minutes?: number | null;
  timezone: string;
  location_id?: string | null;
  focus?: string;
  is_mandatory: boolean;
  calls_instrumentalists?: boolean;
  /** A sectional's SATB letters in canonical order ("SA"); "" = the whole cast. */
  called_sections?: string;
  invited_participations?: string[];
  /** Who stands in front; null = the project's conductor. */
  led_by_id?: string | null;
}

export interface RehearsalUpdateDTO {
  date_time?: string;
  /** Null clears an end the conductor no longer promises; absent leaves it alone. */
  duration_minutes?: number | null;
  timezone?: string;
  location_id?: string | null;
  focus?: string;
  is_mandatory?: boolean;
  calls_instrumentalists?: boolean;
  called_sections?: string;
  invited_participations?: string[];
  /** Null hands the evening back to the conductor; absent leaves it alone. */
  led_by_id?: string | null;
}

export interface ProgramItemCreateDTO {
  project: string;
  piece: string;
  order: number;
  is_encore: boolean;
  /** Slot code from the served vocabulary; `""` clears it. The labels the app
   *  shows are derived from it server-side and are never sent back. */
  liturgical_slot?: string;
}

export type ProgramItemUpdateDTO = Partial<ProgramItemCreateDTO> & {
  /**
   * The published arrangement this concert sings from; `null` returns the row to
   * auto-selection (the piece's default edition, else the most recent). Written
   * only where the piece has more than one — and it settles more than which PDF
   * binds into the score book: the divisi the casting board offers and the
   * practice tracks the singers are served both follow it.
   */
  score_edition?: string | null;
};

/** One seat on the divisi board: this participant, on this voice line. */
export interface PieceCastingBoardRowDTO {
  participation: string;
  voice_line: VoiceLine;
  gives_pitch: boolean;
  notes: string;
}

/**
 * The whole divisi board for one piece, sent as one declarative write. Rows the
 * payload omits are deleted server-side — the board is the truth, not a list of
 * edits — which is what keeps a Save at one request and one message per singer.
 */
export interface PieceCastingBoardDTO {
  project: string;
  piece: string;
  castings: PieceCastingBoardRowDTO[];
}

/** One piece's board inside a multi-piece write. */
export interface PieceBoardDTO {
  piece: string;
  castings: PieceCastingBoardRowDTO[];
}

/**
 * Several boards of one project, saved as one act — what filling the programme
 * from the line-up sends. Each board is still declarative, so every board must
 * carry the seats that are to survive it, not only the ones being added.
 */
export interface PieceCastingBoardsDTO {
  project: string;
  boards: PieceBoardDTO[];
}

/**
 * One named solo position as the editor sends it. `id` is present once the
 * position is saved and survives renames and reordering; `participation` null
 * leaves the position open.
 */
export interface SoloAssignmentRowDTO {
  id?: string;
  label: string;
  score_reference: string;
  participation: string | null;
  notes: string;
  gives_pitch: boolean;
  position: number;
}

/**
 * Every named solo of one piece, sent as one declarative write: positions the
 * payload omits are removed. It never touches the piece's choral seats.
 */
export interface PieceSoloAssignmentsDTO {
  project: string;
  piece: string;
  solo_assignments: SoloAssignmentRowDTO[];
}

/** Gives one legacy `SOLO` row a name, carrying its performer, notes and pitch. */
export interface ConvertLegacySoloDTO {
  casting: string;
  label: string;
  score_reference: string;
  position: number;
}

export interface AttendanceCreateDTO {
  rehearsal: string;
  participation: string;
  status: Attendance["status"];
  minutes_late?: number | null;
  excuse_note?: string | null;
}

export interface AttendanceUpdateDTO {
  status?: Attendance["status"];
  minutes_late?: number | null;
  excuse_note?: string | null;
}
