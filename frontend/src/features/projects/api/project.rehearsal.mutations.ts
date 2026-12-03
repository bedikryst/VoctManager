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
  replaceOptimisticEntity,
  replaceEntityById,
} from "./project.query-utils";
import {
  buildOptimisticRehearsal,
  sortRehearsals,
} from "./project.optimistic";
import type {
  RehearsalCreateDTO,
  RehearsalUpdateDTO,
} from "../types/project.dto";

export const useCreateRehearsal = (projectId: string) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: RehearsalCreateDTO) =>
      ProjectService.createRehearsal(data),
    onMutate: async (data) => {
      const optimisticId = buildOptimisticId("rehearsal");
      const queryKey = projectKeys.rehearsals.byProject(projectId);

      await queryClient.cancelQueries({ queryKey });

      const previousRehearsals = queryClient.getQueryData<Rehearsal[]>(queryKey);

      queryClient.setQueryData<Rehearsal[]>(
        queryKey,
        (currentRehearsals = []) =>
          sortRehearsals([
            ...currentRehearsals,
            buildOptimisticRehearsal(data, optimisticId),
          ]),
      );

      return { optimisticId, previousRehearsals };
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
    onSuccess: (rehearsal, _variables, context) => {
      queryClient.setQueryData<Rehearsal[]>(
        projectKeys.rehearsals.byProject(projectId),
        (currentRehearsals) =>
          sortRehearsals(
            replaceOptimisticEntity(
              currentRehearsals,
              context?.optimisticId,
              rehearsal,
            ),
          ),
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
