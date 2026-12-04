/**
 * @file thinParts.ts
 * @description The programme's parts that hold fewer than two voices, which
 * Obsada names under its choir system so a conductor sees the balance against
 * the programme without opening Divisi.
 *
 * A part is one choral line a piece requires in the edition the concert binds
 * (`scopedRequirements`, solos left out). Its voices are the seats cast on that
 * line whose singer confirmed; before the project is published nobody has
 * answered yet, so there every seat not declined counts. A piece without
 * declared parts says nothing.
 * @module features/projects/lib/thinParts
 */

import { scopedRequirements } from "@/features/archive/constants/divisiScope";
import type { Participation, Piece, PieceCasting, ProgramItem } from "@/shared/types";

import { choralRequirements } from "./soloAssignments";

/** Below this a part has no one to lean on. */
const ENOUGH_VOICES = 2;

export interface ThinPart {
  /** The part's name inside its arrangement ("Tenor 2", or "Tenor" undivided). */
  readonly name: string;
  readonly voices: number;
}

export interface ThinPiece {
  readonly pieceId: string;
  readonly title: string;
  readonly parts: readonly ThinPart[];
}

interface ThinPartsInput {
  readonly program: readonly ProgramItem[];
  readonly pieces: readonly Piece[];
  readonly castings: readonly PieceCasting[];
  readonly participations: readonly Participation[];
  /** Whether answers count: after publication only the confirmed sing. */
  readonly countConfirmedOnly: boolean;
}

export const thinPartsOf = ({
  program,
  pieces,
  castings,
  participations,
  countConfirmedOnly,
}: ThinPartsInput): ThinPiece[] => {
  const statusOf = new Map(participations.map((seat) => [String(seat.id), seat.status]));
  const sings = (participationId: string): boolean => {
    const status = statusOf.get(participationId);
    if (status === undefined || status === "DEC") return false;
    return countConfirmedOnly ? status === "CON" : true;
  };

  return [...program]
    .sort((left, right) => left.order - right.order)
    .flatMap((item) => {
      const pieceId = String(item.piece);
      const piece = pieces.find((candidate) => String(candidate.id) === pieceId);
      if (!piece) return [];
      const parts = choralRequirements(scopedRequirements(piece, item.score_edition)).flatMap((requirement) => {
        const voices = castings.filter(
          (casting) =>
            String(casting.piece) === pieceId &&
            casting.voice_line === requirement.voice_line &&
            sings(String(casting.participation)),
        ).length;
        return voices < ENOUGH_VOICES
          ? [{ name: requirement.voice_line_display || requirement.voice_line, voices }]
          : [];
      });
      return parts.length > 0 ? [{ pieceId, title: piece.title, parts }] : [];
    });
};
