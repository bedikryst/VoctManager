/**
 * @file ProjectAttendancePage.tsx
 * @description Próby → Frekwencja: the project's attendance read as a
 * register (`.ai/04` § Inside the sheet), the season's table over the
 * project's begun evenings. The roll is taken on the evening's Obecność, which
 * a column's day opens; a mark's slip puts one seat right from here, the gap
 * or the wrong entry the register is where one notices. One sentence says what the register
 * adds up to; under each evening on the desk its figures (`9 z 10`, the seats
 * nobody entered). Then the sections as the choir system, and one sentence
 * naming who comes late and who misses evenings unexcused, ending in the
 * season's register in Kalendarz.
 * @module features/projects/ProjectAttendancePage
 */

import React, { useMemo } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { buildAttendanceIndex } from "@/features/rehearsals/lib/attendanceStats";
import { SeasonLegend, SeasonRegisterTable } from "@/features/schedule/manager/SeasonRegisterTable";
import { SeasonSentence, SectionSystem } from "@/features/schedule/manager/SeasonSummary";
import { seasonFigures, seasonSections, type SeasonSection } from "@/features/schedule/manager/seasonRegister";
import { useNow } from "@/shared/lib/dom/useNow";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Text } from "@/shared/ui/primitives/typography";

import type { ProjectHubContext } from "./ProjectHubLayout";
import {
  useProjectArtistsMap,
  useProjectAttendances,
  useProjectParticipations,
  useProjectRehearsals,
} from "./api/project.read.queries";
import { useSetRegisterMark } from "./api/project.attendance.mutations";
import { NewRehearsalAction } from "./components/NewRehearsalAction";
import { rehearsalPagePath } from "./lib/projectHubRoutes";
import { projectRegisterOf } from "./lib/projectRegister";

const SEASON_REGISTER_PATH = "/panel/schedule/attendance";

/** "Spóźnienia: Agnieszka Szymańska (2), Piotr Mazur (1). Nieobecności bez usprawiedliwienia: …" */
const useHabitsSentence = (sections: readonly SeasonSection[]): string => {
  const { t, i18n } = useTranslation();
  const list = new Intl.ListFormat(i18n.language, { type: "conjunction" });
  const members = sections.flatMap((section) => section.members);
  const named = (pick: (late: number, absent: number) => number): string =>
    list.format(
      members
        .filter((member) => pick(member.tally.late, member.tally.absent) > 0)
        .sort((left, right) => pick(right.tally.late, right.tally.absent) - pick(left.tally.late, left.tally.absent))
        .map(
          (member) =>
            `${member.singer.first_name} ${member.singer.last_name} (${pick(member.tally.late, member.tally.absent)})`,
        ),
    );
  const late = named((lateCount) => lateCount);
  const absent = named((_, absentCount) => absentCount);
  if (!late && !absent) {
    return t(
      "projects.attendance.habits.none",
      "Nikt się nie spóźnił ani nie opuścił próby bez usprawiedliwienia.",
    );
  }
  return [
    late ? t("projects.attendance.habits.late", "Spóźnienia: {{names}}.", { names: late }) : null,
    absent
      ? t("projects.attendance.habits.absent", "Nieobecności bez usprawiedliwienia: {{names}}.", { names: absent })
      : null,
  ]
    .filter(Boolean)
    .join(" ");
};

export default function ProjectAttendancePage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const { project } = useOutletContext<ProjectHubContext>();
  const projectId = String(project.id);
  const nowMs = useNow(60_000).getTime();

  const { data: rehearsals } = useProjectRehearsals(projectId);
  const { data: participations } = useProjectParticipations(projectId);
  const { data: attendances } = useProjectAttendances(projectId);
  const { data: artists } = useProjectArtistsMap();

  const built = useMemo(
    () =>
      projectRegisterOf({
        project: { id: projectId, title: project.title },
        rehearsals,
        seats: participations.filter((seat) => String(seat.project) === projectId && seat.status !== "DEC"),
        attendanceIndex: buildAttendanceIndex(attendances),
        artists,
        nowMs,
      }),
    [projectId, project.title, rehearsals, participations, attendances, artists, nowMs],
  );
  const sections = useMemo(
    () => seasonSections(built.grid, "name", i18n.language, built.sectionOf),
    [built, i18n.language],
  );
  const figures = useMemo(() => seasonFigures(built.grid, sections), [built, sections]);
  const habits = useHabitsSentence(sections);
  const setMark = useSetRegisterMark();

  return (
    <>
      <NewRehearsalAction project={project} />
      {built.grid.evenings.length === 0 ? (
        <Text as="p" size="md" color="graphite">
          {t("projects.attendance.empty", "Frekwencja stanie tu po pierwszej próbie.")}
        </Text>
      ) : (
        <>
          <Text as="p" size="base" color="graphite" className="mb-5 max-w-3xl">
            <SeasonSentence figures={figures} />
          </Text>
          <SeasonLegend />
          <SeasonRegisterTable
            register={built.grid}
            sections={sections}
            runsBy="month"
            eveningHref={(evening) =>
              rehearsalPagePath({ projectId, rehearsalId: evening.id, as: "manager", view: "roll" })
            }
            footing={built.footing}
            onSetMark={(singer, evening, status) => {
              const entry = built.entryOf(singer, evening);
              if (!entry) return;
              setMark.mutate({ projectId, rehearsal: evening.id, ...entry, status });
            }}
          />
          <section className="mt-10">
            <SectionLabel count={t("projects.attendance.sections_size", "obecność w projekcie")}>
              {t("schedule.season.sections", "Sekcje")}
            </SectionLabel>
            <SectionSystem sections={sections} />
          </section>
          <section className="mt-10">
            <SectionLabel>{t("projects.attendance.habits.title", "Spóźnienia i nieobecności")}</SectionLabel>
            <Text as="p" size="md" color="graphite" className="max-w-205">
              {habits}{" "}
              <Link
                to={SEASON_REGISTER_PATH}
                className="rounded-chip text-ethereal-ink underline decoration-hairline-strong underline-offset-4 focus-ring"
              >
                {t("projects.attendance.season_link", "Sezon w Kalendarzu")}
              </Link>
            </Text>
          </section>
        </>
      )}
    </>
  );
}
