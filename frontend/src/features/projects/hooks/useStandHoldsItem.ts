/**
 * @file useStandHoldsItem.ts
 * @description Answers whether a project's score stand shows one programme
 * item. A piece page's `Otwórz nuty` asks it first: when the stand shows the
 * piece, the stand opens there, so a rehearsal moves from piece to piece
 * without leaving it; otherwise (a built book that leaves the piece out) the
 * piece's own edition opens on its page.
 *
 * Without a book the stand walks the editions and shows every piece, so the
 * map is asked for only when the singer-facing `has_score_pdf` says there is
 * one; the map alone does not say whether this reader may open the book.
 * @module features/projects/hooks
 */

import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { projectKeys } from "../api/project.query-keys";
import { ProjectService } from "../api/project.service";
import { standHoldsItem } from "../lib/scoreBookOpening";

export const useStandHoldsItem = (): ((projectId: string, order: number, hasBook: boolean) => Promise<boolean>) => {
  const queryClient = useQueryClient();
  return useCallback(
    async (projectId: string, order: number, hasBook: boolean): Promise<boolean> => {
      if (!hasBook) return true;
      try {
        // A map already on the device answers at once, and the stand refetches
        // it as it opens, so a tap mid-rehearsal never waits on the network.
        const map = await queryClient.ensureQueryData({
          queryKey: projectKeys.scorePackage.map(projectId),
          queryFn: () => ProjectService.getScoreMap(projectId),
          retry: false,
          networkMode: "always",
        });
        return standHoldsItem(map, order);
      } catch {
        // An unreadable map leaves the stand on the editions, which hold it.
        return true;
      }
    },
    [queryClient],
  );
};
