/**
 * @file StandIndexEntry.tsx
 * @description `Nuty` at the head of a project's programme, in both indexes
 * (a manager's and a singer's), and so on a phone at the head of the first
 * page's programme: the score stand, with where the reader stopped on this
 * device under it ("Ave verum · s. 3", or "od początku" the first time) and
 * its key, `N`, on the desk.
 * @module features/materials/stand/StandIndexEntry
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { ShellIndexOpener } from "@/shared/ui/composites/ShellIndex";

import { useStandPlace } from "./standResume";

/** The key that opens the stand from anywhere in the project (`PieceTurnChrome`). */
export const STAND_KEY = "n";

interface StandIndexEntryProps {
  readonly projectId: string;
  /** The stand's address for this reader (`projectScorePath`). */
  readonly to: string;
  /** A piece's title by its id, or null for a piece no longer in the programme. */
  readonly titleOf: (pieceId: string) => string | null;
}

export const StandIndexEntry = ({ projectId, to, titleOf }: StandIndexEntryProps): React.JSX.Element => {
  const { t } = useTranslation();
  const place = useStandPlace(projectId);
  const title = place ? titleOf(place.pieceId) : null;
  const line =
    place && title
      ? t("score_stand.resume_line", "{{title}} · s. {{page}}", { title, page: place.page })
      : t("score_stand.from_start", "od początku");

  return (
    <ShellIndexOpener
      to={to}
      label={t("score_stand.index_entry", "Nuty")}
      line={line}
      keyHint={STAND_KEY.toUpperCase()}
    />
  );
};
