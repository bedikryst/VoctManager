/**
 * @file types.ts
 * @description Shared domain types for the editors feature slice.
 * Centralizes DTOs and enriched aggregates consumed by hooks and tabs.
 * @module features/projects/editors/types
 */

import type {
  Artist,
  Collaborator,
  CrewAssignment,
  DayPlanCalled,
  DayPlanKind,
  Participation,
} from "@/shared/types";

import type { ProjectEventKind } from "../constants/projectDomain";

export interface ProjectFormData {
  title: string;
  /** What the ensemble is singing at — a Mass is programmed against the order
   *  of the rite, a concert against a running order. */
  event_kind: ProjectEventKind;
  timezone: string;
  date_time: string;
  call_time: string;
  location_id: string | null;
  conductor: string | null;
  dress_code_male: string;
  dress_code_female: string;
  spotify_playlist_url: string;
  description: string;
  entrance_note: string;
  parking_note: string;
  dressing_room_note: string;
  onsite_contact_name: string;
  onsite_contact_phone: string;
}

/**
 * One point of the day plan as the editor holds it: the stored point's fields
 * under a client key, its clock trimmed to `HH:MM`. The plan is saved whole,
 * so a draft carries no server id.
 */
export interface DayPlanDraft {
  readonly key: string;
  readonly kind: DayPlanKind | "";
  readonly label: string;
  readonly note: string;
  readonly day: number;
  /** `HH:MM`, or null for a start taken from the point above. */
  readonly starts_at: string | null;
  readonly minutes: number | null;
  /** Null for the event's own venue. */
  readonly location_id: string | null;
  readonly called: DayPlanCalled;
  readonly called_sections: string;
}

/** What an edit may change of a point. */
export type DayPlanPatch = Partial<Omit<DayPlanDraft, "key">>;

/** Whom an evening calls, as `CallPicker` asks it. */
export type RehearsalTargetType = "TUTTI" | "SECTIONAL" | "CUSTOM";

export interface ProgramTabItem {
  id: string;
  order: number;
  piece: string;
  piece_id?: string;
  piece_title: string;
  is_encore: boolean;
  /** The slot code the picker writes; `""` for an unplaced or concert item. */
  liturgical_slot: string;
  /** The slot as the singer will read it — numbered and translated by the
   *  server. Never composed here. */
  slot_label: string;
  /** The arrangement pinned for this concert; `null` leaves the choice to the
   *  auto-selection. Only a piece published in more than one edition has
   *  anything to pin. */
  score_edition: string | null;
  /** Ticked plan rows for this piece across the project's rehearsals; `null`
   *  while nothing has been ticked anywhere and the figure would be noise. */
  rehearsed_count: number | null;
  /** When it was last worked on (ISO date of the rehearsal, not of the tick). */
  last_rehearsed_on: string | null;
}

export interface FeeMutation {
  type: "cast" | "crew";
  value: string;
}

export interface EnrichedParticipation extends Participation {
  artistData: Artist;
}

export interface EnrichedCrewAssignment extends CrewAssignment {
  crewData: Collaborator;
}
