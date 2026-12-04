/**
 * @file project.attendance.mutations.ts
 * @description React Query mutations a manager takes on a project's attendance
 * record outside the roll call: accepting a singer's reported absence from the
 * project's absence list, and putting one seat right from the project's
 * register.
 * @module features/projects/api
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toastApiError } from "@/shared/api/errors";
import { PERSONAL_READMODEL_KEYS } from "@/shared/api/queryPolicy";

import type { Attendance, AttendanceStatus } from "@/shared/types";

import { ProjectService } from "./project.service";
import { projectKeys } from "./project.query-keys";

interface AcceptAbsenceVariables {
  readonly projectId: string;
  readonly attendance: Attendance;
}

/**
 * Turns a reported absence into an excused one, keeping the singer's note.
 *
 * A POST to the create endpoint, not a PATCH of the row: the create is the
 * upsert the attendance service owns, and only the service tells the singer
 * they are excused. It tells them once — a second manager accepting the same
 * absence writes nothing new and sends nothing.
 */
export const useAcceptAbsence = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ attendance }: AcceptAbsenceVariables) =>
      ProjectService.createAttendance({
        rehearsal: String(attendance.rehearsal),
        participation: String(attendance.participation),
        status: "EXCUSED",
        minutes_late: null,
        excuse_note: attendance.excuse_note ?? "",
      }),
    onMutate: async ({ projectId, attendance }) => {
      const queryKey = projectKeys.attendances.byProject(projectId);

      await queryClient.cancelQueries({ queryKey });

      const previousAttendances = queryClient.getQueryData<Attendance[]>(queryKey);

      queryClient.setQueryData<Attendance[]>(queryKey, (currentAttendances = []) =>
        currentAttendances.map((record) =>
          String(record.id) === String(attendance.id)
            ? { ...record, status: "EXCUSED" }
            : record,
        ),
      );

      return { previousAttendances };
    },
    onError: (error, { projectId }, context) => {
      toastApiError(error);
      if (context?.previousAttendances) {
        queryClient.setQueryData(
          projectKeys.attendances.byProject(projectId),
          context.previousAttendances,
        );
      }
    },
    onSettled: () => {
      // `attendances.all` prefixes every attendance read: the project's own and
      // the Rehearsals workspace's flat register.
      queryClient.invalidateQueries({ queryKey: projectKeys.attendances.all });
      // The singer's own schedule shows the evening as excused from now on.
      queryClient.invalidateQueries({
        queryKey: PERSONAL_READMODEL_KEYS.scheduleDashboard,
      });
    },
  });
};

interface SetRegisterMarkVariables {
  readonly projectId: string;
  readonly rehearsal: string;
  readonly participation: string;
  /** The record already written for the seat, if any. */
  readonly record: Attendance | undefined;
  /** The state to write; `null` clears the seat back to no entry. */
  readonly status: AttendanceStatus | null;
}

/**
 * One seat's state written from the project's register (Próby → Frekwencja).
 *
 * A POST to the create endpoint, the attendance service's upsert, as the
 * roll call's own writes end up: the register shows begun evenings only, so a
 * manager's EXCUSED here is a correction of the record, never a verdict the
 * service would send to the singer. Minutes late and the singer's note stay as
 * they were where the state keeps them; clearing deletes the row.
 */
export const useSetRegisterMark = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ rehearsal, participation, record, status }: SetRegisterMarkVariables) => {
      if (status === null) {
        if (record) await ProjectService.deleteAttendance(record.id);
        return;
      }
      await ProjectService.createAttendance({
        rehearsal,
        participation,
        status,
        minutes_late: status === "LATE" ? (record?.minutes_late ?? null) : null,
        excuse_note: status === "PRESENT" ? "" : (record?.excuse_note ?? ""),
      });
    },
    onMutate: async ({ projectId, rehearsal, participation, record, status }) => {
      const queryKey = projectKeys.attendances.byProject(projectId);
      await queryClient.cancelQueries({ queryKey });
      const previousAttendances = queryClient.getQueryData<Attendance[]>(queryKey);

      queryClient.setQueryData<Attendance[]>(queryKey, (current = []) => {
        if (status === null) {
          return record ? current.filter((entry) => String(entry.id) !== String(record.id)) : current;
        }
        if (record) {
          return current.map((entry) => (String(entry.id) === String(record.id) ? { ...entry, status } : entry));
        }
        return [
          ...current,
          { id: `register-${rehearsal}-${participation}`, rehearsal, participation, status, minutes_late: null, excuse_note: "" },
        ];
      });

      return { previousAttendances };
    },
    onError: (error, { projectId }, context) => {
      toastApiError(error);
      if (context?.previousAttendances) {
        queryClient.setQueryData(projectKeys.attendances.byProject(projectId), context.previousAttendances);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: projectKeys.attendances.all });
      queryClient.invalidateQueries({ queryKey: PERSONAL_READMODEL_KEYS.scheduleDashboard });
    },
  });
};
