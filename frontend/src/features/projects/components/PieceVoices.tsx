/**
 * @file PieceVoices.tsx
 * @description A piece page's "Głosy w tym utworze", as a manager reads it:
 * each line of the divisi this concert sings (the arrangement its programme
 * item binds), with how many of the cast are on it against how many it needs.
 * A line still short stands on a dashed edge, the panel's mark for something
 * open. The divisi board is one link away, where the gaps are filled.
 *
 * Counts only live seats: a singer who declined keeps a casting row that no
 * longer sings.
 * @module features/projects/components/PieceVoices
 */

import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { scopedRequirements } from "@/features/archive/constants/divisiScope";
import { cn } from "@/shared/lib/utils";
import { Text } from "@/shared/ui/primitives/typography";

import {
  useProjectParticipations,
  useProjectPieceCastings,
  useProjectPiecesDictionary,
  useProjectProgram,
} from "../api/project.read.queries";
import { choralRequirements } from "../lib/soloAssignments";
import { projectHubPath } from "../lib/projectHubRoutes";

interface PieceVoicesProps {
  readonly projectId: string;
  readonly pieceId: string;
}

export const PieceVoices = ({ projectId, pieceId }: PieceVoicesProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { data: pieces } = useProjectPiecesDictionary();
  const { data: program } = useProjectProgram(projectId);
  const { data: castings } = useProjectPieceCastings(projectId);
  const { data: participations } = useProjectParticipations(projectId);

  const lines = useMemo(() => {
    const piece = pieces.find((candidate) => String(candidate.id) === pieceId);
    const item = program.find((candidate) => String(candidate.piece) === pieceId);
    const live = new Set(participations.filter((part) => part.status !== "DEC").map((part) => String(part.id)));
    return choralRequirements(scopedRequirements(piece, item?.score_edition)).map((requirement) => ({
      key: `${requirement.edition ?? ""}-${requirement.voice_line}`,
      name: requirement.voice_line_display || requirement.voice_line,
      needed: requirement.quantity,
      cast: castings.filter(
        (casting) =>
          String(casting.piece) === pieceId &&
          casting.voice_line === requirement.voice_line &&
          live.has(String(casting.participation)),
      ).length,
    }));
  }, [pieces, program, castings, participations, pieceId]);

  return (
    <div className="flex flex-col items-start gap-3">
      {lines.length > 0 ? (
        <ul className="flex flex-wrap gap-1.75">
          {lines.map((line) => (
            <li
              key={line.key}
              className={cn(
                "flex items-baseline gap-2 rounded-control border px-2.5 py-2",
                line.cast < line.needed
                  ? "border-dashed border-ethereal-incense/45"
                  : "border-transparent bg-ethereal-alabaster",
              )}
            >
              <Text as="span" size="sm" weight="medium" color="graphite">
                {line.name}
              </Text>
              <Text as="span" size="sm" weight="semibold" className="tabular-nums">
                {t("projects.piece_voices.count", "{{cast}} z {{needed}}", {
                  cast: line.cast,
                  needed: line.needed,
                })}
              </Text>
            </li>
          ))}
        </ul>
      ) : (
        <Text as="p" size="md" color="graphite">
          {t("projects.piece_voices.none", "Utwór nie ma jeszcze rozpisanych głosów.")}
        </Text>
      )}
      <Link
        to={projectHubPath(projectId, "divisi")}
        className="rounded-sm text-ethereal-graphite underline decoration-hairline-strong underline-offset-4 outline-none transition-colors hover:text-ethereal-ink focus-ring"
      >
        <Text as="span" size="sm" weight="medium" color="inherit">
          {t("projects.piece_voices.open_divisi", "Otwórz divisi")}
        </Text>
      </Link>
    </div>
  );
};
