/**
 * @file project.rehearsal.mutations.ts
 * @description React Query mutations for project rehearsal scheduling.
 * @module features/projects/api
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toastApiError } from "@/shared/api/errors";
import { PERSONAL_READMODEL_KEYS } from "@/shared/api/queryPolicy";

import type { Rehearsal } from "@/shared/types";

import { leadSheetKeys } from "@/features/rehearsals/api/leadSheet.queries";

import { ProjectService } from "./project.service";
import { projectKeys } from "./project.query-keys";
import {
  buildOptimisticId,
  removeEntityById,
  replaceEntityById,
} from "./project.query-utils";
import {
  buildOptimisticRehearsal,
  sortRehearsals,
} from "./project.optimistic";
import type {
  RehearsalSeriesCreateDTO,
  RehearsalUpdateDTO,
} from "../types/project.dto";

/**
 * `Nowa próba`: one evening, or a weekly series to the concert, in one
 * request that creates all or none. The evenings are painted on the project's
 * list at once and replaced by the server's answer.
 */
export const useScheduleRehearsals = (projectId: string) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: RehearsalSeriesCreateDTO) => ProjectService.scheduleRehearsals(data),
    onMutate: async (data) => {
      const optimisticIds = data.date_times.map(() => buildOptimisticId("rehearsal"));
      const queryKey = projectKeys.rehearsals.byProject(projectId);

      await queryClient.cancelQueries({ queryKey });

      const previousRehearsals = queryClient.getQueryData<Rehearsal[]>(queryKey);

      queryClient.setQueryData<Rehearsal[]>(queryKey, (currentRehearsals = []) =>
        sortRehearsals([
          ...currentRehearsals,
          ...data.date_times.map((dateTime, index) =>
            buildOptimisticRehearsal(data, dateTime, optimisticIds[index]),
          ),
        ]),
      );

      return { optimisticIds, previousRehearsals };
    },
    onError: (_error, _variables, context) => {
      if (context?.previousRehearsals) {
        queryClient.setQueryData(
          projectKeys.rehearsals.byProject(projectId),
          context.previousRehearsals,
        );
      }
    },
    onSuccess: (created, _variables, context) => {
      const optimistic = new Set(context?.optimisticIds ?? []);
      queryClient.setQueryData<Rehearsal[]>(
        projectKeys.rehearsals.byProject(projectId),
        (currentRehearsals = []) =>
          sortRehearsals([
            ...currentRehearsals.filter((rehearsal) => !optimistic.has(String(rehearsal.id))),
            ...created,
          ]),
      );
    },
    onSettled: () => {
      // `rehearsals.all`, the prefix, so every list of evenings reconciles,
      // not only this project's.
      queryClient.invalidateQueries({ queryKey: projectKeys.rehearsals.all });
      // A scheduling change shows up in every cast chorister's personal
      // Schedule read-model — mark it stale (their dashboard focus-refetch
      // carries it across sessions).
      queryClient.invalidateQueries({
        queryKey: PERSONAL_READMODEL_KEYS.scheduleDashboard,
      });
    },
  });
};

/**
 * Also reconciles the lead sheets: an evening's page reads its facts through
 * one, and a move made from its head must show there at once.
 */
export const useUpdateRehearsal = (projectId: string) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: RehearsalUpdateDTO }) =>
      ProjectService.updateRehearsal(id, data),
    onMutate: async (variables) => {
      const queryKey = projectKeys.rehearsals.byProject(projectId);

      await queryClient.cancelQueries({ queryKey });

      const previousRehearsals = queryClient.getQueryData<Rehearsal[]>(queryKey);

      queryClient.setQueryData<Rehearsal[]>(
        queryKey,
        (currentRehearsals = []) =>
          sortRehearsals(
            currentRehearsals.map((rehearsal) =>
              String(rehearsal.id) === variables.id
                ? { ...rehearsal, ...variables.data }
                : rehearsal,
            ),
          ),
      );

      return { previousRehearsals };
    },
    onError: (error, _variables, context) => {
      toastApiError(error);
      if (context?.previousRehearsals) {
        queryClient.setQueryData(
          projectKeys.rehearsals.byProject(projectId),
          context.previousRehearsals,
        );
      }
    },
    onSuccess: (rehearsal, variables) => {
      queryClient.setQueryData<Rehearsal[]>(
        projectKeys.rehearsals.byProject(projectId),
        (currentRehearsals = []) =>
          sortRehearsals(
            replaceEntityById(currentRehearsals, variables.id, rehearsal) ??
              currentRehearsals,
          ),
      );
    },
    onSettled: () => {
      // `rehearsals.all`, the prefix, so every list of evenings reconciles,
      // not only this project's.
      queryClient.invalidateQueries({ queryKey: projectKeys.rehearsals.all });
      queryClient.invalidateQueries({ queryKey: leadSheetKeys.all });
      // A scheduling change shows up in every cast chorister's personal
      // Schedule read-model — mark it stale (their dashboard focus-refetch
      // carries it across sessions).
      queryClient.invalidateQueries({
        queryKey: PERSONAL_READMODEL_KEYS.scheduleDashboard,
      });
    },
  });
};

export const useDeleteRehearsal = (projectId: string) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => ProjectService.deleteRehearsal(id),
    onMutate: async (id) => {
      const queryKey = projectKeys.rehearsals.byProject(projectId);

      await queryClient.cancelQueries({ queryKey });

      const previousRehearsals = queryClient.getQueryData<Rehearsal[]>(queryKey);

      queryClient.setQueryData<Rehearsal[]>(
        queryKey,
        (currentRehearsals = []) => removeEntityById(currentRehearsals, id) ?? [],
      );

      return { previousRehearsals };
    },
    onError: (error, _variables, context) => {
      toastApiError(error);
      if (context?.previousRehearsals) {
        queryClient.setQueryData(
          projectKeys.rehearsals.byProject(projectId),
          context.previousRehearsals,
        );
      }
    },
    onSettled: () => {
      // `rehearsals.all`, the prefix, so every list of evenings reconciles,
      // not only this project's.
      queryClient.invalidateQueries({ queryKey: projectKeys.rehearsals.all });
      // A scheduling change shows up in every cast chorister's personal
      // Schedule read-model — mark it stale (their dashboard focus-refetch
      // carries it across sessions).
      queryClient.invalidateQueries({
        queryKey: PERSONAL_READMODEL_KEYS.scheduleDashboard,
      });
    },
  });
};
