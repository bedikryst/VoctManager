/**
 * @file DivisiBucket.tsx
 * @description One voice line on the casting board: what it needs, who is on it,
 * and how big the hole is. A column of the sheet, not a card: the line's name
 * and its figure over an ink rule, then its people as rows on hairlines, the
 * way a part is listed on a printed cast sheet. A line still short is ordinary
 * work in progress, not an alarm, so no state colours the column; the figure
 * and the sentence under the rows say it.
 * @module features/projects/editors/tabs/components/DivisiBucket
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";

import type { PieceCasting } from "@/shared/types";
import type { CastMember } from "../../hooks/useMicroCasting";
import { Text } from "@/shared/ui/primitives/typography";
import { CastMemberChip } from "./CastMemberChip";
import { DroppableBucket } from "./DroppableBucket";

interface DivisiBucketProps {
  readonly voiceLine: string;
  readonly title: string;
  /** `null` when the piece declares no requirement — free assignment mode. */
  readonly requirement: number | null;
  readonly castings: readonly PieceCasting[];
  readonly memberMap: Map<string, CastMember>;
  readonly showAnswerState: boolean;
  readonly onUpdateNote: (castingId: string, note: string) => void;
  readonly onTogglePitch: (castingId: string) => void;
}

export const DivisiBucket = ({
  voiceLine,
  title,
  requirement,
  castings,
  memberMap,
  showAnswerState,
  onUpdateNote,
  onTogglePitch,
}: DivisiBucketProps): React.JSX.Element => {
  const { t } = useTranslation();

  // A declined singer occupies the row but does not cover the seat, so the
  // figure and the pool count tell the same story.
  const covered = castings.filter(
    (casting) =>
      memberMap.get(String(casting.participation))?.status !== "DEC",
  ).length;

  const missing = requirement === null ? 0 : Math.max(requirement - covered, 0);
  const over = requirement === null ? 0 : Math.max(covered - requirement, 0);
  const isComplete = requirement !== null && missing === 0 && over === 0;
  const rows = castings.flatMap((casting) => {
    const member = memberMap.get(String(casting.participation));
    return member ? [{ casting, member }] : [];
  });

  return (
    <DroppableBucket id={voiceLine} title={title} className="h-full">
      <div className="flex items-baseline justify-between gap-3 border-b border-ethereal-ink/25 pb-1.5">
        <Text as="h4" size="sm" weight="semibold" truncate>
          {title}
        </Text>
        <span className="flex shrink-0 items-center gap-1 text-ethereal-graphite">
          {isComplete && <Check size={13} aria-hidden="true" />}
          <Text as="span" size="sm" color="graphite" className="tabular-nums">
            {requirement === null ? covered : `${covered}/${requirement}`}
          </Text>
        </span>
      </div>

      {/* The column keeps a row's height while empty: it is still where a
          dragged person lands, and the head alone is too thin a target. */}
      <div className="flex min-h-11 flex-1 flex-col divide-y divide-hairline">
        {rows.map(({ casting, member }) => (
          <CastMemberChip
            key={casting.id}
            member={member}
            casting={casting}
            showAnswerState={showAnswerState}
            onUpdateNote={onUpdateNote}
            onTogglePitch={onTogglePitch}
          />
        ))}

        {missing > 0 && (
          <Text as="p" size="sm" color="graphite" className="py-2">
            {t("projects.micro_cast.status.missing", "Brakuje {{count}}", {
              count: missing,
            })}
          </Text>
        )}

        {over > 0 && (
          <Text as="p" size="sm" color="graphite" className="py-2">
            {t("projects.micro_cast.status.over", "Ponad plan: {{count}}", {
              count: over,
            })}
          </Text>
        )}
      </div>
    </DroppableBucket>
  );
};
