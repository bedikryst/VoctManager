/**
 * @file ProjectMaterialGroup.tsx
 * @description One project in the songbook: its header (date, readiness ring
 * or the reader's role on it, the offline download), `Nuty` (the project's
 * score stand, `ProjectScoreStand`), "Powiadom chór" for whoever may tell the
 * choir, and the programme's piece rows, whose scores open on that stand at
 * their piece wherever it holds them. Inside a
 * member preview it shows what the member has and opens nothing that would act
 * as the manager.
 * @module features/materials/components
 */

import React, { useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Archive,
  BookOpen,
  Briefcase,
  CalendarDays,
  EyeOff,
  ShieldCheck,
  Wand2,
} from "lucide-react";

import { useStandHoldsItem } from "@/features/projects/hooks/useStandHoldsItem";
import { isClosedProjectStatus } from "@/features/projects/constants/projectDomain";
import { NotifyChoirButton } from "@/features/annotations";
import { useAuth } from "@/app/providers/AuthProvider";
import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { isManager } from "@/shared/auth/rbac";
import { CompletionRing } from "@/shared/ui/composites/CompletionRing";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { Eyebrow, Text } from "@/shared/ui/primitives/typography";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { cn } from "@/shared/lib/utils";
import { PieceRow } from "./PieceRow";
import { OfflineDownloadControl } from "./OfflineDownloadControl";
import { useScoreStandPath } from "../hooks/useScoreStandPath";
import { isReadinessWithheld, practisedProgram } from "../lib/readiness";
import type { MaterialsDashboardGroup } from "../types/materials.dto";

interface ProjectMaterialGroupProps {
  group: MaterialsDashboardGroup;
}

export const ProjectMaterialGroup = ({
  group,
}: ProjectMaterialGroupProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { user } = useAuth();
  // Inside a member preview the session is still the manager's, so anything
  // that writes would write as them on a screen that promises only to look.
  const { isPreview } = useArtistPreview();
  const navigate = useNavigate();
  const standPath = useScoreStandPath();
  const standHoldsItem = useStandHoldsItem();
  const isArchived = group.project.status === "DONE";
  const hasProgram = group.program.length > 0;

  // Only the music this singer is given counts: an instrumental item on the
  // list has no readiness control, so it cannot be the piece that keeps the
  // ring short of a hundred. A programme of nothing but such items keeps its
  // offline control and simply draws no ring.
  const practised = practisedProgram(group.program);
  const total = practised.length;
  const ready = practised.filter(
    (item) => item.piece.my_readiness === "READY",
  ).length;
  const readyPct = total > 0 ? Math.round((ready / total) * 100) : 0;
  const ringTone =
    readyPct === 100 ? "sage" : readyPct > 0 ? "gold" : "graphite";
  // The ring and its caption follow the withholding — 0/N here would read as
  // "has not touched a single piece", which is a claim nobody made. The rule
  // itself lives in one place, shared with `useProjectReadiness`.
  const readinessWithheld = isReadinessWithheld(group.program);
  // No seat, no readiness to report — and no ring, which would read "0 of N
  // pieces ready" about somebody who was never asked. The absence of a
  // participation is the honest test: a stand-in who also SINGS the programme
  // has one and keeps the ring, and only rows that reach here without one (the
  // podium, a delegation on a programme the reader is not cast in) lose it.
  const hasNoSeat = group.participationId === null;
  // "Powiadom chór" is the conductor's: a manager, or the podium of this one
  // project. Not a stand-in — the choir hears of new marks from whoever is
  // answerable for them. Nothing to tell once the concert is behind it or
  // called off, and never from a preview, whose reader is not the one shown.
  const canNotifyChoir =
    !isPreview &&
    !isClosedProjectStatus(group.project.status) &&
    (isManager(user) || group.isConducting);
  // A row's "Nuty" opens the project's stand at its piece rather than the
  // piece's edition alone, so a rehearsal turns from piece to piece on one
  // stand. Not in a preview, which opens nothing as the manager.
  const projectId = group.project.id;
  const hasBook = group.project.has_score_pdf;
  const openStandAt = useCallback(
    async (pieceId: string, order: number): Promise<boolean> => {
      if (!(await standHoldsItem(projectId, order, hasBook))) return false;
      navigate(standPath({ projectId, pieceId }));
      return true;
    },
    [hasBook, navigate, projectId, standHoldsItem, standPath],
  );

  return (
    <div className={`space-y-4 ${isArchived ? "opacity-70" : "opacity-100"}`}>
      <div className="flex flex-col items-start justify-between gap-3 border-b border-ethereal-gold/30 pb-4 sm:flex-row">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`mt-0.5 shrink-0 p-2 rounded-lg ${
              isArchived ? "bg-ethereal-marble" : "bg-ethereal-gold/10"
            }`}
          >
            <Briefcase
              size={15}
              className={
                isArchived ? "text-ethereal-graphite" : "text-ethereal-gold"
              }
              aria-hidden="true"
            />
          </div>
          <div className="min-w-0">
            <Eyebrow
              color={isArchived ? "muted" : "default"}
              className="block"
            >
              {group.project.title}
            </Eyebrow>
            <div className="flex items-center gap-1.5 mt-1">
              <CalendarDays
                size={11}
                className="text-ethereal-graphite shrink-0"
                aria-hidden="true"
              />
              <Eyebrow color="muted">
                {formatLocalizedDate(group.project.date_time)}
              </Eyebrow>
            </div>
          </div>
        </div>

        {isArchived ? (
          <div className="shrink-0 flex items-center gap-1.5 px-2.5 py-1 bg-ethereal-marble/60 border border-ethereal-marble rounded-lg shadow-glass-solid">
            <Archive
              size={11}
              className="text-ethereal-graphite"
              aria-hidden="true"
            />
            <Eyebrow color="muted">
              {t("materials.project.archived_badge", "Archiwum")}
            </Eyebrow>
          </div>
        ) : hasNoSeat ? (
          // A project run rather than sung: no personal readiness to report, so
          // the completion ring (always 0/N here) would only mislead. Show what
          // this person is to the project instead — the full cast lives on each
          // piece.
          <div className="shrink-0 flex items-center gap-2.5">
            {hasProgram && <OfflineDownloadControl group={group} />}
            <div className="flex items-center gap-1.5 rounded-lg border border-ethereal-gold/30 bg-ethereal-gold/10 px-2.5 py-1 shadow-glass-solid">
              {group.isManaging ? (
                <ShieldCheck
                  size={11}
                  className="text-ethereal-gold"
                  aria-hidden="true"
                />
              ) : (
                <Wand2
                  size={11}
                  className="text-ethereal-gold"
                  aria-hidden="true"
                />
              )}
              <Eyebrow color="default">
                {group.isConducting
                  ? t("materials.project.conducting_badge", "Prowadzisz")
                  : group.isManaging
                    ? t("materials.project.managing_badge", "Zarządzasz")
                    : t("materials.project.standing_in_badge", "Asystent")}
              </Eyebrow>
            </div>
          </div>
        ) : (
          hasProgram && (
            <div className="shrink-0 flex items-center gap-2.5">
              <OfflineDownloadControl group={group} />
              {total === 0 ? null : readinessWithheld ? (
                <Badge
                  variant="neutral"
                  icon={<EyeOff size={11} aria-hidden="true" />}
                  title={t(
                    "materials.project.readiness_withheld_hint",
                    "Gotowość partii to prywatna notatka chórzysty — nie pokazujemy jej nikomu innemu.",
                  )}
                >
                  {t("materials.project.readiness_withheld", "Gotowość ukryta")}
                </Badge>
              ) : (
                <>
                  <Text
                    size="xs"
                    color="muted"
                    className="hidden text-right leading-tight sm:block"
                  >
                    {t("materials.project.readiness_caption", "{{ready}} z {{total}} partii gotowych", {
                      ready,
                      total,
                    })}
                  </Text>
                  <CompletionRing value={readyPct} tone={ringTone} size={44}>
                    <span className="text-[11px] font-bold tabular-nums text-ethereal-ink">
                      {ready}/{total}
                    </span>
                  </CompletionRing>
                </>
              )}
            </div>
          )
        )}
      </div>

      {/* The project's score stand, at the head of the pieces: the whole
          programme with the pencil in it, opened where the reader last
          stopped. In a preview the button stays, dimmed, and opens nothing:
          the stand would be the manager's, with their pencil and their copy
          number, over the singer's page. */}
      {hasProgram && !isArchived && (
        <div inert={isPreview} className={cn(isPreview && INERT_SURFACE)}>
          <Button
            variant="secondary"
            size="touch"
            leftIcon={<BookOpen size={14} aria-hidden="true" />}
            onClick={() => navigate(standPath({ projectId }))}
            className="w-full sm:w-auto"
          >
            {t("score_stand.index_entry", "Nuty")}
          </Button>
        </div>
      )}

      {canNotifyChoir && hasProgram && (
        <NotifyChoirButton projectId={group.project.id} surface="page" />
      )}

      <div className="flex flex-col gap-3">
        {group.program.map((item) => (
          <PieceRow
            key={item.piece.id}
            piece={item.piece}
            projectId={group.project.id}
            order={item.order}
            isEncored={item.is_encore}
            isArchived={isArchived}
            hideReadiness={hasNoSeat}
            canNotifyChoir={canNotifyChoir}
            openInStand={isPreview ? undefined : openStandAt}
          />
        ))}
      </div>
    </div>
  );
};
