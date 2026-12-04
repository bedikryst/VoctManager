/**
 * @file project.program.mutations.ts
 * @description React Query mutations for project program items.
 * @module features/projects/api
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toastApiError } from "@/shared/api/errors";

import type { ProgramItem } from "@/shared/types";

import { ProjectService } from "./project.service";
import { projectKeys } from "./project.query-keys";
import {
  buildOptimisticId,
  removeEntityById,
  replaceOptimisticEntity,
  replaceEntityById,
} from "./project.query-utils";
import {
  buildOptimisticProgramItem,
  sortProgramItems,
} from "./project.optimistic";
import type {
  ProgramItemCreateDTO,
  ProgramItemUpdateDTO,
  ProgrammeOrderDTO,
} from "../types/project.dto";

export const useCreateProgramItem = (projectId: string) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: ProgramItemCreateDTO) =>
      ProjectService.createProgramItem(data),
    onMutate: async (data) => {
      const optimisticId = buildOptimisticId("programItem");
      const queryKey = projectKeys.program.byProject(projectId);

      await queryClient.cancelQueries({ queryKey });

      const previousProgramItems =
        queryClient.getQueryData<ProgramItem[]>(queryKey);

      queryClient.setQueryData<ProgramItem[]>(
        queryKey,
        (currentProgramItems = []) =>
          sortProgramItems([
            ...currentProgramItems,
            buildOptimisticProgramItem(data, optimisticId),
          ]),
      );

      return { optimisticId, previousProgramItems };
    },
    onError: (error, _variables, context) => {
      toastApiError(error);
      if (context?.previousProgramItems) {
        queryClient.setQueryData(
          projectKeys.program.byProject(projectId),
          context.previousProgramItems,
        );
      }
    },
    onSuccess: (programItem, _variables, context) => {
      queryClient.setQueryData<ProgramItem[]>(
        projectKeys.program.byProject(projectId),
        (currentProgramItems) =>
          sortProgramItems(
            replaceOptimisticEntity(
              currentProgramItems,
              context?.optimisticId,
              programItem,
            ),
          ),
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: projectKeys.program.byProject(projectId),
      });
      queryClient.invalidateQueries({ queryKey: projectKeys.program.all });
    },
  });
};

export const useUpdateProgramItem = (projectId: string) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: ProgramItemUpdateDTO }) =>
      ProjectService.updateProgramItem(id, data),
    onMutate: async (variables) => {
      const queryKey = projectKeys.program.byProject(projectId);

      await queryClient.cancelQueries({ queryKey });

      const previousProgramItems =
        queryClient.getQueryData<ProgramItem[]>(queryKey);

      queryClient.setQueryData<ProgramItem[]>(
        queryKey,
        (currentProgramItems = []) =>
          sortProgramItems(
            currentProgramItems.map((programItem) =>
              String(programItem.id) === variables.id
                ? { ...programItem, ...variables.data }
                : programItem,
            ),
          ),
      );

      return { previousProgramItems };
    },
    onError: (error, _variables, context) => {
      toastApiError(error);
      if (context?.previousProgramItems) {
        queryClient.setQueryData(
          projectKeys.program.byProject(projectId),
          context.previousProgramItems,
        );
      }
    },
    onSuccess: (programItem, variables) => {
      queryClient.setQueryData<ProgramItem[]>(
        projectKeys.program.byProject(projectId),
        (currentProgramItems = []) =>
          sortProgramItems(
            replaceEntityById(currentProgramItems, variables.id, programItem) ??
              currentProgramItems,
          ),
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: projectKeys.program.byProject(projectId),
      });
      queryClient.invalidateQueries({ queryKey: projectKeys.program.all });
    },
  });
};

/**
 * A programme in the order the manager just gave it, with any moment or encore
 * the same edit changed. Optimistic: the list on screen is the order just
 * built, so the round-trip must not snap it back. The answer is the programme
 * as the server filed it, which replaces the optimistic one whole.
 */
export const useSaveProgrammeOrder = (projectId: string) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: ProgrammeOrderDTO) =>
      ProjectService.saveProgrammeOrder(data),
    onMutate: async (data) => {
      const queryKey = projectKeys.program.byProject(projectId);

      await queryClient.cancelQueries({ queryKey });

      const previousProgramItems =
        queryClient.getQueryData<ProgramItem[]>(queryKey);
      const rowById = new Map(data.order.map((row) => [row.id, row]));

      queryClient.setQueryData<ProgramItem[]>(
        queryKey,
        (currentProgramItems = []) =>
          sortProgramItems(
            currentProgramItems.map((programItem) => {
              const row = rowById.get(String(programItem.id));
              if (!row) return programItem;
              return {
                ...programItem,
                order: row.order,
                liturgical_slot:
                  row.liturgical_slot ?? programItem.liturgical_slot,
                is_encore: row.is_encore ?? programItem.is_encore,
              };
            }),
          ),
      );

      return { previousProgramItems };
    },
    onError: (error, _variables, context) => {
      toastApiError(error);
      if (context?.previousProgramItems) {
        queryClient.setQueryData(
          projectKeys.program.byProject(projectId),
          context.previousProgramItems,
        );
      }
    },
    onSuccess: (programItems) => {
      queryClient.setQueryData<ProgramItem[]>(
        projectKeys.program.byProject(projectId),
        sortProgramItems(programItems),
      );
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: projectKeys.program.all });
    },
  });
};

export const useDeleteProgramItem = (projectId: string) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => ProjectService.deleteProgramItem(id),
    onMutate: async (id) => {
      const queryKey = projectKeys.program.byProject(projectId);

      await queryClient.cancelQueries({ queryKey });

      const previousProgramItems =
        queryClient.getQueryData<ProgramItem[]>(queryKey);

      queryClient.setQueryData<ProgramItem[]>(
        queryKey,
        (currentProgramItems = []) =>
          removeEntityById(currentProgramItems, id) ?? [],
      );

      return { previousProgramItems };
    },
    onError: (error, _variables, context) => {
      toastApiError(error);
      if (context?.previousProgramItems) {
        queryClient.setQueryData(
          projectKeys.program.byProject(projectId),
          context.previousProgramItems,
        );
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({
        queryKey: projectKeys.program.byProject(projectId),
      });
      queryClient.invalidateQueries({ queryKey: projectKeys.program.all });
    },
  });
};
