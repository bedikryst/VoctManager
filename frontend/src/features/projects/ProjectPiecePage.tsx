/**
 * @file ProjectPiecePage.tsx
 * @description A piece's page inside a project's sheet, as a manager reads it
 * (`projectPiecePath`): `PiecePage` beside the project's index, with what the
 * office adds to it. "Na próbach" reads every rehearsal of the project with
 * the conductor's minutes, "Głosy w tym utworze" sets the divisi against the
 * cast, and the piece's card in the library is one link away. The music is
 * read from the manager's own songbook, which holds every programme of the
 * season whether or not they sing in it. Default export for the lazy route.
 * @module features/projects/ProjectPiecePage
 */

import React, { Suspense, useCallback } from "react";
import { useOutletContext, useParams } from "react-router-dom";

import { pieceCardPath } from "@/features/archive/constants/libraryScope";
import { PiecePage } from "@/features/materials/PiecePage";
import { PieceOnRehearsals } from "@/features/materials/components/PieceOnRehearsals";
import { usePieceTurn } from "@/features/materials/hooks/usePieceTurn";

import type { ProjectHubContext } from "./ProjectHubLayout";
import { useProjectRehearsals } from "./api/project.read.queries";
import { PieceVoices } from "./components/PieceVoices";
import { projectHubPath, projectPiecePath } from "./lib/projectHubRoutes";

const rehearsalPath = (rehearsalId: string): string => `/panel/rehearsals?rehearsal=${rehearsalId}`;

const ProjectPieceRehearsals = ({
  projectId,
  pieceId,
}: {
  readonly projectId: string;
  readonly pieceId: string;
}): React.JSX.Element => {
  const { data: rehearsals } = useProjectRehearsals(projectId);
  return <PieceOnRehearsals pieceId={pieceId} rehearsals={rehearsals} hrefOf={rehearsalPath} asManager />;
};

export default function ProjectPiecePage(): React.JSX.Element {
  const { project } = useOutletContext<ProjectHubContext>();
  const { pieceId = "" } = useParams<{ pieceId: string }>();
  const id = String(project.id);
  const firstPagePath = projectHubPath(id);
  const pathOf = useCallback((piece: string) => projectPiecePath(id, piece), [id]);
  const turn = usePieceTurn(id, pieceId, firstPagePath, pathOf);

  return (
    <PiecePage
      projectId={id}
      pieceId={pieceId}
      sheet={{
        turn,
        firstPagePath,
        rehearsals: (
          <Suspense fallback={null}>
            <ProjectPieceRehearsals projectId={id} pieceId={pieceId} />
          </Suspense>
        ),
        manager: {
          voices: (
            <Suspense fallback={null}>
              <PieceVoices projectId={id} pieceId={pieceId} />
            </Suspense>
          ),
          libraryPath: pieceCardPath(pieceId, null),
        },
      }}
    />
  );
}
