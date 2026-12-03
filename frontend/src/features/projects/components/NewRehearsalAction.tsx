/**
 * @file NewRehearsalAction.tsx
 * @description Próby's act in the section head, on all three views:
 * `Nowa próba`, which opens `NewRehearsalDialog` filled from the project's
 * rhythm. Gold follows the state (`.ai/04` § Inside the sheet): it is the
 * gold only while no rehearsal stands between now and the concert, the one
 * moment the section asks for it; otherwise it is an outline, as in
 * Kalendarz. On a phone it fills the head's row.
 * @module features/projects/components/NewRehearsalAction
 */

import React, { useState } from "react";
import { useTranslation } from "react-i18next";

import { useNow } from "@/shared/lib/dom/useNow";
import { Button } from "@/shared/ui/primitives/Button";
import type { Project } from "@/shared/types";

import { useProjectRehearsals } from "../api/project.queries";
import { NewRehearsalDialog } from "./NewRehearsalDialog";
import { SectionHeadActions } from "./SectionHeadActions";

export const NewRehearsalAction = ({ project }: { readonly project: Project }): React.JSX.Element => {
  const { t } = useTranslation();
  const projectId = String(project.id);
  const nowMs = useNow(60_000).getTime();
  const { data: rehearsals } = useProjectRehearsals(projectId);
  const [isOpen, setIsOpen] = useState(false);

  const concertMs = project.date_time ? Date.parse(project.date_time) : Number.NaN;
  const beforeConcert = Number.isNaN(concertMs) || nowMs < concertMs;
  const hasComing = rehearsals.some((rehearsal) => {
    const at = Date.parse(rehearsal.date_time);
    return String(rehearsal.project) === projectId && at > nowMs && (Number.isNaN(concertMs) || at < concertMs);
  });

  return (
    <>
      <SectionHeadActions>
        <Button
          variant={beforeConcert && !hasComing ? "primary" : "outline"}
          casing="sentence"
          className="h-11 flex-1 md:h-10 md:flex-none md:py-0"
          onClick={() => setIsOpen(true)}
        >
          {t("schedule.manager.new_rehearsal", "Nowa próba")}
        </Button>
      </SectionHeadActions>
      {isOpen && <NewRehearsalDialog projectId={projectId} isOpen onClose={() => setIsOpen(false)} />}
    </>
  );
};
