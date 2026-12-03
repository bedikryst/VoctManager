/**
 * @file SingerPiecePage.tsx
 * @description A piece's page in a singer's project sheet
 * (`/panel/materials/:projectId/:pieceId`): `PiecePage`, told where it turns
 * and which of the reader's own rehearsals take this piece. Default export
 * for the lazy route.
 * @module features/materials/SingerPiecePage
 */

import React, { useCallback, useMemo } from "react";
import { useParams } from "react-router-dom";

import { PiecePage } from "./PiecePage";
import { useSingerProject } from "./hooks/useSingerProject";
import { usePieceTurn } from "./hooks/usePieceTurn";
import { materialsPiecePath, materialsProjectPath } from "./lib/materialsViews";
import { PieceOnRehearsals } from "./components/PieceOnRehearsals";
import { rehearsalPagePath } from "@/features/projects/lib/projectHubRoutes";

export default function SingerPiecePage(): React.JSX.Element {
  const { projectId = "", pieceId = "" } = useParams<{ projectId: string; pieceId: string }>();
  const { rehearsals } = useSingerProject(projectId);
  const pathOf = useCallback((piece: string) => materialsPiecePath(projectId, piece), [projectId]);
  const firstPagePath = materialsProjectPath(projectId);
  const turn = usePieceTurn(projectId, pieceId, firstPagePath, pathOf);
  const evenings = useMemo(() => rehearsals.map((item) => item.rehearsal), [rehearsals]);

  return (
    <PiecePage
      projectId={projectId}
      pieceId={pieceId}
      sheet={{
        turn,
        firstPagePath,
        rehearsals: (
          <PieceOnRehearsals pieceId={pieceId} rehearsals={evenings} hrefOf={(rehearsalId) => rehearsalPagePath({ projectId, rehearsalId, as: "singer" })} asManager={false} />
        ),
      }}
    />
  );
}
