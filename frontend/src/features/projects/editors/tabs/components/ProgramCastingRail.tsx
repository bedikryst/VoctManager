/**
 * @file ProgramCastingRail.tsx
 * @description The programme as a worklist: every piece with how far its casting
 * has got, and one click to open it on the board. The conductor's first
 * question here is "which piece is still short?", and a list answers it
 * without being opened. A section of the sheet (`SectionLabel`, its size the
 * pieces cast of those with requirements); the open piece is marked in ink,
 * as a selected row is. Titles wrap and an instrumental piece says so on a
 * line under its title, so the column never trades a title for a mark.
 * @module features/projects/editors/tabs/components/ProgramCastingRail
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";

import type { PieceProgress } from "../../hooks/useMicroCasting";
import { cn } from "@/shared/lib/utils";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Text } from "@/shared/ui/primitives/typography";

export interface ProgramCastingRailItem {
  readonly pieceId: string;
  readonly position: number;
  readonly title: string;
  readonly progress: PieceProgress;
}

interface ProgramCastingRailProps {
  readonly items: readonly ProgramCastingRailItem[];
  readonly selectedPieceId: string | null;
  readonly onSelect: (pieceId: string) => void;
}

export const ProgramCastingRail = ({
  items,
  selectedPieceId,
  onSelect,
}: ProgramCastingRailProps): React.JSX.Element => {
  const { t } = useTranslation();

  const scored = items.filter((item) => item.progress.hasRequirements);
  const ready = scored.filter((item) => item.progress.missing === 0).length;

  return (
    <section className="shrink-0">
      <SectionLabel
        count={
          scored.length > 0
            ? t("projects.micro_cast.program.ready", "obsadzone {{done}} z {{total}}", {
                done: ready,
                total: scored.length,
              })
            : undefined
        }
      >
        {t("projects.micro_cast.label.pieces_in_program", "Program")}
      </SectionLabel>
      <ul className="max-h-[32dvh] overflow-y-auto border-y border-hairline [&>li+li]:border-t [&>li+li]:border-hairline">
        {items.map((item) => {
          const isSelected = item.pieceId === selectedPieceId;
          const { missing, hasRequirements, isInstrumental } = item.progress;

          return (
            <li key={item.pieceId}>
              <button
                type="button"
                onClick={() => onSelect(item.pieceId)}
                aria-current={isSelected ? "true" : undefined}
                className={cn(
                  "relative flex w-full items-baseline gap-2.5 py-2.5 pl-3 pr-2 text-left transition-colors focus-ring-inset",
                  isSelected ? "bg-ethereal-ink/5" : "hover:bg-ethereal-ink/3",
                )}
              >
                {isSelected && (
                  <span aria-hidden="true" className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-ethereal-ink" />
                )}

                <Text as="span" size="xs" color="muted" className="w-5 shrink-0 tabular-nums">
                  {item.position}
                </Text>

                {/* The title wraps: the column is narrow, and a worklist
                    whose entries read `Wac…` names nothing. */}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <Text
                    as="span"
                    size="sm"
                    weight={isSelected ? "semibold" : "medium"}
                    color={isSelected ? "default" : "graphite"}
                    className="text-pretty"
                  >
                    {item.title}
                  </Text>
                  {/* Stated the moment the only seats are players': this is
                      the piece leaving the choir's songbook and book. */}
                  {isInstrumental && (
                    <Text as="span" size="xs" color="muted">
                      {t("materials.piece.instrumental_badge", "Instrumentalny")}
                    </Text>
                  )}
                </span>

                {hasRequirements && missing > 0 && (
                  <Text as="span" size="sm" weight="medium" color="default" className="shrink-0 tabular-nums">
                    {t("projects.program.gaps_count", "{{count}} luk", { count: missing })}
                  </Text>
                )}

                {hasRequirements && missing === 0 && (
                  <span className="shrink-0 text-ethereal-graphite" title={t("projects.program.fulfilled", "Obsadzony")}>
                    <Check size={14} aria-hidden="true" />
                    <span className="sr-only">{t("projects.program.fulfilled", "Obsadzony")}</span>
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
