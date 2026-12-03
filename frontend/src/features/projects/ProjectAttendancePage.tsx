/**
 * @file ProjectAttendancePage.tsx
 * @description The project's Frekwencja: the attendance matrix, and under it
 * the reliability board read from the same cache — which sections show up,
 * how attendance runs from evening to evening, and who is chronically late or
 * away. A bar of the trend opens that evening's page.
 * @module features/projects/ProjectAttendancePage
 */

import React, { useMemo } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";

import { ReliabilityBoard } from "@/features/rehearsals/components/ReliabilityBoard";
import { useRehearsalAnalytics } from "@/features/rehearsals/hooks/useRehearsalAnalytics";
import { buildAttendanceIndex } from "@/features/rehearsals/lib/attendanceStats";
import { useNow } from "@/shared/lib/dom/useNow";

import type { ProjectHubContext } from "./ProjectHubLayout";
import {
  useProjectArtistsMap,
  useProjectAttendances,
  useProjectParticipations,
  useProjectRehearsals,
} from "./api/project.read.queries";
import { AttendanceMatrixTab } from "./editors/tabs/AttendanceMatrixTab";
import { rehearsalPagePath } from "./lib/projectHubRoutes";

export default function ProjectAttendancePage(): React.JSX.Element {
  const { project, setDirty } = useOutletContext<ProjectHubContext>();
  const navigate = useNavigate();
  const projectId = String(project.id);
  const nowMs = useNow(60_000).getTime();

  const { data: rehearsals } = useProjectRehearsals(projectId);
  const { data: participations } = useProjectParticipations(projectId);
  const { data: attendances } = useProjectAttendances(projectId);
  const { data: artistMap } = useProjectArtistsMap();

  const evenings = useMemo(
    () => [...rehearsals].sort((left, right) => Date.parse(left.date_time) - Date.parse(right.date_time)),
    [rehearsals],
  );
  const seats = useMemo(() => participations.filter((seat) => seat.status !== "DEC"), [participations]);
  const attendanceIndex = useMemo(() => buildAttendanceIndex(attendances), [attendances]);
  const analytics = useRehearsalAnalytics(evenings, seats, attendanceIndex, artistMap, nowMs);

  return (
    <div className="flex flex-col gap-10">
      <AttendanceMatrixTab projectId={project.id} onDirtyStateChange={setDirty} />
      <ReliabilityBoard
        analytics={analytics}
        projectTitle={project.title}
        onOpenRehearsal={(rehearsalId) =>
          navigate(rehearsalPagePath({ projectId, rehearsalId, as: "manager" }))
        }
      />
    </div>
  );
}
