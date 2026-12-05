/**
 * @file ProjectAttentionList.tsx
 * @description "Wymaga uwagi" on a project's first page: the one list of the
 * project's open work, each row a title, the sentence that says what is open,
 * and the place that resolves it. Derived from the queries the hub has already
 * warmed, so it costs no request of its own.
 *
 * The rows that threaten the evening come first (a declined seat left open, a
 * gap in the divisi, absences reported for the rehearsals ahead), then a
 * draft's note that the cast cannot see it, then the setup still missing. No
 * row is gold or crimson: open work a week before a concert is ordinary work,
 * and the gold on this page belongs to the state's one action.
 *
 * Reported absences sit one rehearsal at a time, so no single page answers
 * "which ones?": that row opens them as one list, and an absence request's
 * notification opens the same list through `?absences=1`.
 * @module features/projects/components/ProjectAttentionList
 */

import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";

import type { Project } from "@/shared/types";
import { Heading, Text } from "@/shared/ui/primitives/typography";

import { useProjectParticipations, useProjectRehearsals } from "../api/project.read.queries";
import { useScorePackageState } from "../api/project.score-package";
import { PROJECT_STATUS } from "../constants/projectDomain";
import { countAbsences } from "../lib/upcomingAbsences";
import { projectHubPath, rehearsalPagePath, type ProjectHubView } from "../lib/projectHubRoutes";
import { useProgramFulfillment } from "../ProjectCard/hooks/useProgramFulfillment";
import { useUpcomingAbsences } from "../ProjectCard/hooks/useUpcomingAbsences";
import { UpcomingAbsencesSheet } from "../ProjectCard/widgets/UpcomingAbsencesSheet";

interface AttentionRow {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  /** The place that resolves it, by its name, or the absence list. */
  readonly target?: { readonly label: string } & (
    | { readonly view: ProjectHubView }
    | { readonly opens: "absences" }
  );
}

interface ProjectAttentionListProps {
  readonly project: Project;
  /** Who declined after being cast, leaving seats open in the divisi. */
  readonly declinedWithSeats: readonly string[];
}

export const ProjectAttentionList = ({
  project,
  declinedWithSeats,
}: ProjectAttentionListProps): React.JSX.Element => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const id = String(project.id);

  const { data: rehearsals } = useProjectRehearsals(id);
  const { data: participations } = useProjectParticipations(id);
  const { data: scorePackage } = useScorePackageState(id);
  const { enrichedProgram } = useProgramFulfillment(project);
  const absenceGroups = useUpcomingAbsences(id);
  const [isAbsencesOpen, setAbsencesOpen] = useState<boolean>(false);

  // `?absences=1` opens the absence list on arrival, the contract an absence
  // request's notification deep-links to. Consumed at once: it describes how
  // the reader got here, and left in place it would reopen the sheet on every
  // back navigation.
  const [searchParams, setSearchParams] = useSearchParams();
  const wantsAbsences = searchParams.get("absences") === "1";
  useEffect(() => {
    if (!wantsAbsences) return;
    setAbsencesOpen(true);
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("absences");
        return next;
      },
      { replace: true },
    );
  }, [wantsAbsences, setSearchParams]);

  const rows = useMemo<AttentionRow[]>(() => {
    const next: AttentionRow[] = [];
    const divisi = t("projects.hub.views.divisi", "Divisi");
    const details = t("projects.editor.tabs.details", "Szczegóły");
    const score = t("projects.hub.views.score", "Książka nutowa");
    const dayPlan = t("projects.hub.views.day_plan", "Plan dnia");

    // Worded so the sentence never has to agree with the number or the
    // gender of whoever declined.
    if (declinedWithSeats.length > 0) {
      next.push({
        id: "declined",
        title: t("projects.overview.attention.declined", "Odmowa po obsadzeniu"),
        detail: t("projects.overview.attention.declined_desc", {
          names: declinedWithSeats.join(", "),
          defaultValue: "{{names}}. Zwolnione miejsca w divisi czekają puste.",
        }),
        target: { label: divisi, view: "divisi" },
      });
    }

    const programGaps = enrichedProgram.filter((item) => item.statusVariant === "ink").length;
    if (programGaps > 0) {
      next.push({
        id: "program-gaps",
        title: t("projects.overview.attention.program_gaps", "Luki w obsadzie programu"),
        detail: t("projects.overview.attention.program_gaps_desc", {
          n: programGaps,
          defaultValue: "Utwory bez pełnego divisi: {{n}}.",
        }),
        target: { label: divisi, view: "divisi" },
      });
    }

    const upcomingAbsences = countAbsences(absenceGroups);
    if (upcomingAbsences > 0) {
      next.push({
        id: "absences",
        title: t("projects.overview.attention.absences", "Zgłoszone nieobecności na próbach"),
        detail: t("projects.overview.attention.absences_desc", {
          n: upcomingAbsences,
          defaultValue: "Na nadchodzących próbach: {{n}}.",
        }),
        target: { label: t("projects.overview.attention.absences_open", "Pokaż"), opens: "absences" },
      });
    }

    if ((project.status || PROJECT_STATUS.DRAFT) === PROJECT_STATUS.DRAFT) {
      next.push({
        id: "draft",
        title: t("projects.overview.attention.draft", "Szkic: obsada go jeszcze nie widzi"),
        detail: t(
          "projects.overview.attention.draft_desc",
          "Nic nie wychodzi na zewnątrz aż do publikacji. Śpiewacy zobaczą projekt, kiedy go opublikujesz.",
        ),
      });
    }

    if (participations.length === 0) {
      next.push({
        id: "no-cast",
        title: t("projects.overview.attention.no_cast", "Brak obsady wokalnej"),
        detail: t("projects.overview.attention.no_cast_desc", "Nikt nie jest jeszcze zaproszony do tego projektu."),
        target: { label: t("projects.editor.tabs.cast", "Obsada"), view: "cast" },
      });
    }

    if (enrichedProgram.length === 0) {
      next.push({
        id: "no-program",
        title: t("projects.overview.attention.no_program", "Pusty program wydarzenia"),
        detail: t("projects.overview.attention.no_program_desc", "Program nie ma jeszcze żadnego utworu."),
        target: { label: t("projects.editor.tabs.program", "Program"), view: "program" },
      });
    }

    if (rehearsals.length === 0) {
      next.push({
        id: "no-rehearsals",
        title: t("projects.overview.attention.no_rehearsals", "Brak zaplanowanych prób"),
        detail: t("projects.overview.attention.no_rehearsals_desc", "Żadna próba nie jest jeszcze w kalendarzu."),
        target: { label: t("projects.editor.tabs.rehearsals", "Próby"), view: "rehearsals" },
      });
    }

    if (!project.day_plan || project.day_plan.length === 0) {
      next.push({
        id: "no-day-plan",
        title: t("projects.overview.attention.no_day_plan", "Brak planu dnia"),
        detail: t("projects.overview.attention.no_day_plan_desc", "Dzień wydarzenia nie ma jeszcze rozpisanego przebiegu."),
        target: { label: dayPlan, view: "day-plan" },
      });
    }

    if (!project.score_pdf) {
      next.push({
        id: "no-score",
        title: t("projects.overview.attention.no_score", "Brak książki nutowej"),
        detail: t("projects.overview.attention.no_score_desc", "Książka nutowa dla śpiewaków nie jest jeszcze złożona."),
        target: { label: score, view: "score" },
      });
    } else if (scorePackage?.is_stale) {
      next.push({
        id: "stale-score",
        title: t("projects.overview.attention.stale_score", "Książka nutowa nieaktualna"),
        detail: t(
          "projects.overview.attention.stale_score_desc",
          "Program albo nuty zmieniły się od ostatniego złożenia książki nutowej.",
        ),
        target: { label: score, view: "score" },
      });
    }

    if (!project.dress_code_female && !project.dress_code_male) {
      next.push({
        id: "no-dress",
        title: t("projects.overview.attention.no_dress", "Brak ustalonego dress code'u"),
        detail: t("projects.overview.attention.no_dress_desc", "Strój na wydarzenie nie jest jeszcze ustalony."),
        target: { label: details, view: "details" },
      });
    }

    return next;
  }, [
    absenceGroups,
    declinedWithSeats,
    enrichedProgram,
    participations.length,
    project,
    rehearsals.length,
    scorePackage?.is_stale,
    t,
  ]);

  return (
    <section aria-labelledby="project-attention-title" className="max-w-205">
      <Heading
        id="project-attention-title"
        as="h2"
        size={null}
        weight="medium"
        color="graphite"
        className="mb-3 text-[22px] italic leading-none"
      >
        {t("projects.overview.attention.title", "Wymaga uwagi")}
      </Heading>

      {rows.length === 0 ? (
        <div className="border-y border-hairline-strong py-4">
          <Heading as="p" size={null} weight="medium" color="default" className="text-[21px] leading-[1.25] tracking-normal">
            {t("projects.overview.attention.clear_title", "Wszystko gotowe")}
          </Heading>
          <Text as="p" size="base" color="graphite">
            {t(
              "projects.overview.attention.clear_desc",
              "Produkcja jest skompletowana — nic nie wymaga teraz Twojej uwagi.",
            )}
          </Text>
        </div>
      ) : (
        <ul className="border-t border-hairline-strong">
          {rows.map((row) => {
            const body = (
              <>
                <span className="min-w-0">
                  <Heading
                    as="span"
                    size={null}
                    weight="medium"
                    color="default"
                    className="block text-[21px] leading-[1.25] tracking-normal lining-nums"
                  >
                    {row.title}
                  </Heading>
                  <Text as="span" size="base" color="graphite" className="block leading-[1.45]">
                    {row.detail}
                  </Text>
                </span>
                {row.target && (
                  <Text as="span" size="base" weight="medium" color="inherit" className="shrink-0">
                    {row.target.label}
                  </Text>
                )}
              </>
            );
            const target = row.target;
            return (
              <li key={row.id} className="border-b border-hairline-strong">
                {target ? (
                  <button
                    type="button"
                    onClick={() =>
                      "opens" in target ? setAbsencesOpen(true) : navigate(projectHubPath(id, target.view))
                    }
                    aria-haspopup={"opens" in target ? "dialog" : undefined}
                    className="flex w-full items-baseline justify-between gap-6 py-4 text-left text-ethereal-graphite outline-none transition-colors hover:text-ethereal-ink focus-ring-inset"
                  >
                    {body}
                  </button>
                ) : (
                  <div className="flex items-baseline justify-between gap-6 py-4">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <UpcomingAbsencesSheet
        isOpen={isAbsencesOpen}
        onClose={() => setAbsencesOpen(false)}
        projectTitle={project.title}
        groups={absenceGroups}
        onOpenRehearsal={(rehearsalId) => {
          setAbsencesOpen(false);
          navigate(rehearsalPagePath({ projectId: id, rehearsalId, as: "manager" }));
        }}
        onOpenMatrix={() => {
          setAbsencesOpen(false);
          navigate(projectHubPath(id, "attendance"));
        }}
      />
    </section>
  );
};
