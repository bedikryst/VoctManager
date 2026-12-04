/**
 * @file project.read.queries.ts
 * @description Read-only React Query hooks for Project server state.
 * @module features/projects/api
 */

import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type {
  Artist,
  Attendance,
  DayPlanWord,
  Collaborator,
  CrewAssignment,
  Participation,
  Piece,
  PieceCasting,
  ProgramItem,
  Project,
  ProjectSolos,
  Rehearsal,
  VoiceLineOption,
} from "@/shared/types";

import {
  RECONCILING_REFETCH,
  SESSION_STATIC_DICTIONARY,
} from "@/shared/api/queryPolicy";

import {
  ProjectService,
  type LiturgicalSlotVocabulary,
} from "./project.service";
import { projectKeys } from "./project.query-keys";
import {
  FAST_CHANGING_STALE_TIME,
  PROJECT_RELATION_STALE_TIME,
  STATIC_DICTIONARY_STALE_TIME,
} from "./project.query-utils";

const DISABLED_QUERY_STALE_TIME = Number.POSITIVE_INFINITY;
const PENDING_PROJECT_QUERY_ID = "pending";

interface PaginatedList<TData> {
  results?: TData[];
}

const getDisabledListQueryConfig = <TData>() => ({
  queryFn: async (): Promise<TData[]> => [],
  staleTime: DISABLED_QUERY_STALE_TIME,
  initialData: [] as TData[],
  initialDataUpdatedAt: 0,
});

const getDisabledDetailQueryConfig = <TData>() => ({
  queryFn: async (): Promise<TData | null> => null,
  staleTime: DISABLED_QUERY_STALE_TIME,
  initialData: null as TData | null,
  initialDataUpdatedAt: 0,
});

const extractListData = <TData>(
  data: TData[] | PaginatedList<TData> | unknown,
): TData[] => {
  if (Array.isArray(data)) {
    return data;
  }

  if (
    data &&
    typeof data === "object" &&
    "results" in data &&
    Array.isArray((data as PaginatedList<TData>).results)
  ) {
    return (data as PaginatedList<TData>).results ?? [];
  }

  return [];
};

const selectArtistsDictionary = (
  data: Artist[] | PaginatedList<Artist>,
): Artist[] => extractListData<Artist>(data);

const selectArtistsMap = (
  data: Artist[] | PaginatedList<Artist>,
): Map<string, Artist> =>
  new Map(
    extractListData<Artist>(data).map((artist) => [String(artist.id), artist]),
  );

const selectPiecesDictionary = (
  data: Piece[] | PaginatedList<Piece>,
): Piece[] => extractListData<Piece>(data);

const selectCollaboratorsDictionary = (
  data: Collaborator[] | PaginatedList<Collaborator>,
): Collaborator[] => extractListData<Collaborator>(data);

const selectVoiceLinesDictionary = (
  data: VoiceLineOption[] | PaginatedList<VoiceLineOption>,
): VoiceLineOption[] => extractListData<VoiceLineOption>(data);

const selectParticipations = (
  data: Participation[] | PaginatedList<Participation>,
): Participation[] => extractListData<Participation>(data);

const selectRehearsals = (
  data: Rehearsal[] | PaginatedList<Rehearsal>,
): Rehearsal[] => extractListData<Rehearsal>(data);

const selectCrewAssignments = (
  data: CrewAssignment[] | PaginatedList<CrewAssignment>,
): CrewAssignment[] => extractListData<CrewAssignment>(data);

const selectProgramItems = (
  data: ProgramItem[] | PaginatedList<ProgramItem>,
): ProgramItem[] => extractListData<ProgramItem>(data);

const selectPieceCastings = (
  data: PieceCasting[] | PaginatedList<PieceCasting>,
): PieceCasting[] => extractListData<PieceCasting>(data);

const selectAttendances = (
  data: Attendance[] | PaginatedList<Attendance>,
): Attendance[] => extractListData<Attendance>(data);

export const useProjects = (enabled = true) =>
  useSuspenseQuery({
    queryKey: projectKeys.projects.all,
    ...(enabled
      ? {
          queryFn: ProjectService.getAll,
          ...RECONCILING_REFETCH,
          staleTime: PROJECT_RELATION_STALE_TIME,
        }
      : getDisabledListQueryConfig<Project>()),
  });

/**
 * The same list for a reader mounted with the shell (the cover's shelf), which
 * must never suspend the panel around it: one key and one freshness with
 * `useProjects`, so the two read one cache entry.
 */
export const useProjectsQuietly = (enabled = true) =>
  useQuery<Project[]>({
    queryKey: projectKeys.projects.all,
    queryFn: ProjectService.getAll,
    enabled,
    ...RECONCILING_REFETCH,
    staleTime: PROJECT_RELATION_STALE_TIME,
  });

/**
 * Canonical single-project fetch backing the Project Hub. Reads `GET /api/projects/:id/`
 * so a deep-link (or F5) resolves the project on its own, independent of whether
 * the list query is loaded or paginated. Seeds `initialData` from the list cache so
 * navigating in from the dashboard paints instantly with no suspense flash, while a
 * cold load still suspends on the dedicated request. The detail cache is already kept
 * warm by the Project mutations (`projectKeys.projects.details`).
 */
export const useProject = (projectId: string | undefined) => {
  const queryClient = useQueryClient();

  return useSuspenseQuery({
    queryKey: projectKeys.projects.details(
      projectId ?? PENDING_PROJECT_QUERY_ID,
    ),
    ...(projectId
      ? {
          queryFn: (): Promise<Project | null> =>
            ProjectService.getById(projectId),
          ...RECONCILING_REFETCH,
          staleTime: PROJECT_RELATION_STALE_TIME,
          initialData: (): Project | undefined =>
            queryClient
              .getQueryData<Project[]>(projectKeys.projects.all)
              ?.find((project) => String(project.id) === String(projectId)),
          initialDataUpdatedAt: () =>
            queryClient.getQueryState(projectKeys.projects.all)?.dataUpdatedAt,
        }
      : getDisabledDetailQueryConfig<Project>()),
  });
};

interface ArtistsDictionaryOptions {
  /**
   * Paint from the cache, then refetch the roster behind it on every mount (the
   * 24 h `staleTime` still spaces out focus refetches). For a reader where a
   * day-old roster misleads: Obsada, where singers' range proposals arrive
   * daily. Every other reader keeps the 24 h dictionary.
   */
  readonly reconcile?: boolean;
}

export const useProjectArtistsDictionary = (
  enabled = true,
  { reconcile = false }: ArtistsDictionaryOptions = {},
) =>
  useSuspenseQuery({
    queryKey: projectKeys.dictionaries.artists,
    ...(enabled
      ? {
          queryFn: ProjectService.getArtistsDictionary,
          staleTime: STATIC_DICTIONARY_STALE_TIME,
          ...(reconcile ? RECONCILING_REFETCH : {}),
        }
      : getDisabledListQueryConfig<Artist>()),
    select: selectArtistsDictionary,
  });

export const useProjectArtistsMap = (enabled = true) =>
  useSuspenseQuery({
    queryKey: projectKeys.dictionaries.artists,
    ...(enabled
      ? {
          queryFn: ProjectService.getArtistsDictionary,
          staleTime: STATIC_DICTIONARY_STALE_TIME,
        }
      : getDisabledListQueryConfig<Artist>()),
    select: selectArtistsMap,
  });

export const useProjectPiecesDictionary = (enabled = true) =>
  useSuspenseQuery({
    queryKey: projectKeys.dictionaries.pieces,
    ...(enabled
      ? {
          queryFn: ProjectService.getPiecesDictionary,
          staleTime: STATIC_DICTIONARY_STALE_TIME,
        }
      : getDisabledListQueryConfig<Piece>()),
    select: selectPiecesDictionary,
  });

export const useProjectCollaboratorsDictionary = (enabled = true) =>
  useSuspenseQuery({
    queryKey: projectKeys.dictionaries.collaborators,
    ...(enabled
      ? {
          queryFn: ProjectService.getCollaboratorsDictionary,
          staleTime: STATIC_DICTIONARY_STALE_TIME,
        }
      : getDisabledListQueryConfig<Collaborator>()),
    select: selectCollaboratorsDictionary,
  });

export const useProjectVoiceLinesDictionary = (enabled = true) => {
  const { i18n } = useTranslation();

  return useSuspenseQuery({
    queryKey: projectKeys.dictionaries.voiceLines(i18n.language),
    ...(enabled
      ? {
          queryFn: ProjectService.getVoiceLinesDictionary,
          staleTime: STATIC_DICTIONARY_STALE_TIME,
        }
      : getDisabledListQueryConfig<VoiceLineOption>()),
    select: selectVoiceLinesDictionary,
  });
};

/**
 * The order of the Mass, named by the server in the reader's language.
 *
 * Deliberately not a suspense query, unlike the dictionaries above: a setlist
 * whose slot picker cannot load is still a setlist, and suspending (or throwing
 * into the tab's error boundary) would take the running order down with the
 * vocabulary. Callers render the picker only once `data` is there.
 */
export const useLiturgicalSlots = (enabled = true) => {
  const { i18n } = useTranslation();

  return useQuery<LiturgicalSlotVocabulary>({
    queryKey: projectKeys.dictionaries.liturgicalSlots(i18n.language),
    queryFn: ProjectService.getLiturgicalSlots,
    enabled,
    ...SESSION_STATIC_DICTIONARY,
  });
};

/**
 * The conductor's words from earlier plans, offered beside the kinds when a
 * point is named (DP4). Not a suspense query: a plan whose suggestions cannot
 * load still takes the kinds and a typed word. A save that adds a word
 * invalidates it (`useDetailsForm`).
 */
export const useDayPlanWords = (enabled = true) =>
  useQuery<DayPlanWord[]>({
    queryKey: projectKeys.dayPlanWords,
    queryFn: ProjectService.getDayPlanWords,
    enabled,
    staleTime: STATIC_DICTIONARY_STALE_TIME,
  });

export const useProjectParticipations = (projectId: string | undefined) =>
  useSuspenseQuery({
    queryKey: projectKeys.participations.byProject(
      projectId ?? PENDING_PROJECT_QUERY_ID,
    ),
    ...(projectId
      ? {
          queryFn: () => ProjectService.getParticipationsByProject(projectId),
          ...RECONCILING_REFETCH,
          staleTime: PROJECT_RELATION_STALE_TIME,
        }
      : getDisabledListQueryConfig<Participation>()),
    select: selectParticipations,
  });

export const useProjectRehearsals = (projectId: string | undefined) =>
  useSuspenseQuery({
    queryKey: projectKeys.rehearsals.byProject(
      projectId ?? PENDING_PROJECT_QUERY_ID,
    ),
    ...(projectId
      ? {
          queryFn: () => ProjectService.getRehearsalsByProject(projectId),
          ...RECONCILING_REFETCH,
          staleTime: PROJECT_RELATION_STALE_TIME,
        }
      : getDisabledListQueryConfig<Rehearsal>()),
    select: selectRehearsals,
  });

export const useProjectCrewAssignments = (projectId: string | undefined) =>
  useSuspenseQuery({
    queryKey: projectKeys.crewAssignments.byProject(
      projectId ?? PENDING_PROJECT_QUERY_ID,
    ),
    ...(projectId
      ? {
          queryFn: () => ProjectService.getCrewAssignmentsByProject(projectId),
          ...RECONCILING_REFETCH,
          staleTime: PROJECT_RELATION_STALE_TIME,
        }
      : getDisabledListQueryConfig<CrewAssignment>()),
    select: selectCrewAssignments,
  });

export const useProjectProgram = (projectId: string | undefined) =>
  useSuspenseQuery({
    queryKey: projectKeys.program.byProject(
      projectId ?? PENDING_PROJECT_QUERY_ID,
    ),
    ...(projectId
      ? {
          queryFn: () => ProjectService.getProgramByProject(projectId),
          ...RECONCILING_REFETCH,
          staleTime: FAST_CHANGING_STALE_TIME,
        }
      : getDisabledListQueryConfig<ProgramItem>()),
    select: selectProgramItems,
  });

export const useProjectPieceCastings = (projectId: string | undefined) =>
  useSuspenseQuery({
    queryKey: projectKeys.pieceCastings.byProject(
      projectId ?? PENDING_PROJECT_QUERY_ID,
    ),
    ...(projectId
      ? {
          queryFn: () => ProjectService.getPieceCastingsByProject(projectId),
          ...RECONCILING_REFETCH,
          staleTime: FAST_CHANGING_STALE_TIME,
        }
      : getDisabledListQueryConfig<PieceCasting>()),
    select: selectPieceCastings,
  });

const EMPTY_PROJECT_SOLOS: ProjectSolos = {
  solo_assignments: [],
  legacy_solos: [],
};

/** Named and legacy solos across the programme; the manager's read only. */
export const useProjectSolos = (projectId: string | undefined) =>
  useSuspenseQuery({
    queryKey: projectKeys.pieceCastings.solosByProject(
      projectId ?? PENDING_PROJECT_QUERY_ID,
    ),
    ...(projectId
      ? {
          queryFn: () => ProjectService.getSolosByProject(projectId),
          ...RECONCILING_REFETCH,
          staleTime: FAST_CHANGING_STALE_TIME,
        }
      : {
          queryFn: async (): Promise<ProjectSolos> => EMPTY_PROJECT_SOLOS,
          staleTime: DISABLED_QUERY_STALE_TIME,
          initialData: EMPTY_PROJECT_SOLOS,
          initialDataUpdatedAt: 0,
        }),
  });

export const useProjectAttendances = (projectId: string | undefined) =>
  useSuspenseQuery({
    queryKey: projectKeys.attendances.byProject(
      projectId ?? PENDING_PROJECT_QUERY_ID,
    ),
    ...(projectId
      ? {
          queryFn: () => ProjectService.getAttendancesByProject(projectId),
          ...RECONCILING_REFETCH,
          staleTime: FAST_CHANGING_STALE_TIME,
        }
      : getDisabledListQueryConfig<Attendance>()),
    select: selectAttendances,
  });
