/**
 * @file useScoreStandPath.ts
 * @description The project's score stand at the reader's address: a manager's
 * over the hub, everyone else's over the songbook's project, as
 * `usePiecePagePath` picks a piece page.
 * @module features/materials/hooks/useScoreStandPath
 */

import { useCallback } from "react";

import { useAuth } from "@/app/providers/AuthProvider";
import { isManager } from "@/shared/auth/rbac";
import { projectScorePath, type ScoreStandTarget } from "@/features/projects/lib/projectHubRoutes";

export type ScoreStandPath = (target: Omit<ScoreStandTarget, "as">) => string;

export const useScoreStandPath = (): ScoreStandPath => {
  const { user } = useAuth();
  const manager = isManager(user);
  return useCallback(
    (target) => projectScorePath({ ...target, as: manager ? "manager" : "singer" }),
    [manager],
  );
};
