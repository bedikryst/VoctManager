/**
 * @file usePiecePagePath.ts
 * @description The address of a piece's page for this reader. A manager reads
 * every piece inside the project's own sheet (`projectPiecePath`), beside the
 * index that holds its preparation; everyone else reads it in their songbook
 * (`materialsPiecePath`), beside the index of the project they sing in. Every
 * link the panel draws to a piece page is built here. The server's own links
 * (a push, an e-mail, the notification that mirrors them) name the songbook's
 * address, which opens the same page for any reader the songbook serves.
 * @module features/materials/hooks/usePiecePagePath
 */

import { useCallback } from "react";

import { useAuth } from "@/app/providers/AuthProvider";
import { isManager } from "@/shared/auth/rbac";
import { projectPiecePath } from "@/features/projects/lib/projectHubRoutes";

import { materialsPiecePath } from "../lib/materialsViews";

export type PiecePagePath = (projectId: string | number, pieceId: string | number) => string;

export const usePiecePagePath = (): PiecePagePath => {
  const { user } = useAuth();
  const manager = isManager(user);
  return useCallback(
    (projectId, pieceId) => (manager ? projectPiecePath(projectId, pieceId) : materialsPiecePath(projectId, pieceId)),
    [manager],
  );
};
