/**
 * @file project.optimistic.ts
 * @description Builders for typed optimistic Project domain cache entries.
 * @module features/projects/api
 */

import type {
  CrewAssignment,
  Participation,
  ProgramItem,
  Project,
  Rehearsal,
} from "@/shared/types";

import { PROJECT_STATUS } from "../constants/projectDomain";
import { compareProjectDateAsc } from "../lib/projectPresentation";
import type {
  CrewAssignmentCreateDTO,
  ParticipationCreateDTO,
  ProgramItemCreateDTO,
  ProjectCreateDTO,
  RehearsalSeriesCreateDTO,
} from "../types/project.dto";

export const sortRehearsals = (rehearsals: Rehearsal[]): Rehearsal[] =>
  [...rehearsals].sort((left, right) =>
    compareProjectDateAsc(left.date_time, right.date_time),
  );

export const sortProgramItems = (programItems: ProgramItem[]): ProgramItem[] =>
  [...programItems].sort((left, right) => left.order - right.order);

export const buildOptimisticProject = (
  data: ProjectCreateDTO,
  optimisticId: string,
): Project => ({
  id: optimisticId,
  title: data.title,
  date_time: data.date_time,
  timezone: data.timezone,
  call_time: data.call_time ?? null,
  // Optimistic stub: backend will replace with the LocationSnippet on refetch.
  location: null,
  conductor: data.conductor ?? null,
  conductor_name: null,
  dress_code_male: data.dress_code_male ?? null,
  dress_code_female: data.dress_code_female ?? null,
  spotify_playlist_url: data.spotify_playlist_url ?? null,
  description: data.description ?? null,
  // The server returns stored points with ids and positions; until then the
  // optimistic project draws no plan rather than rows it cannot key.
  day_plan: [],
  program: [],
  cast: [],
  status: PROJECT_STATUS.DRAFT,
  rehearsals_total: 0,
  rehearsals_upcoming: 0,
  cast_total: 0,
  crew_total: 0,
});

/** One evening of a series being created, on one of its dates. */
export const buildOptimisticRehearsal = (
  data: RehearsalSeriesCreateDTO,
  dateTime: string,
  optimisticId: string,
): Rehearsal => ({
  id: optimisticId,
  project: data.project_id,
  date_time: dateTime,
  duration_minutes: data.duration_minutes ?? null,
  timezone: data.timezone,
  // Optimistic stub: backend resolves the LocationSnippet on refetch.
  location: null,
  focus: data.focus ?? "",
  is_mandatory: data.is_mandatory,
  calls_instrumentalists: data.calls_instrumentalists ?? false,
  // The call's own rule, or the row would read a freshly booked sectional as
  // a tutti until the refetch lands.
  called_sections: data.called_sections ?? "",
  invited_participations: data.invited_participations ?? [],
  // The id is known; the name arrives with the refetch, and the row says
  // nothing about the leader until then rather than guessing one.
  led_by_artist_id: data.led_by_id ?? null,
  led_by_name: null,
  absent_count: 0,
});

export const buildOptimisticParticipation = (
  data: ParticipationCreateDTO,
  optimisticId: string,
): Participation => ({
  id: optimisticId,
  artist: data.artist,
  project: data.project,
  status: data.status,
});

export const buildOptimisticCrewAssignment = (
  data: CrewAssignmentCreateDTO,
  optimisticId: string,
): CrewAssignment => ({
  id: optimisticId,
  collaborator: data.collaborator,
  project: data.project,
  role_description: data.role_description ?? "",
  status: data.status ?? "INV",
});

export const buildOptimisticProgramItem = (
  data: ProgramItemCreateDTO,
  optimisticId: string,
): ProgramItem => ({
  id: optimisticId,
  project: data.project,
  piece: data.piece,
  order: data.order,
  is_encore: data.is_encore,
  liturgical_slot: data.liturgical_slot ?? "",
});
