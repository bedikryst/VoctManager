/**
 * @file useCrewAssignments.ts
 * @description Ekipa's reading of a project's crew and its writes. The crew is
 * derived from the ASSIGNMENTS, not from the collaborator dictionary: a
 * booking whose collaborator the dictionary has not caught up with still
 * stands, under the name the booking carries. The pool is the other half:
 * collaborators without a booking here. Both read in specialty order, then
 * by surname, the order a production sheet lists its crew in.
 * @module features/projects/editors/hooks/useCrewAssignments
 */

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { toastApiError } from "@/shared/api/errors";
import { getCrewSpecialtyOrder } from "@/features/crew/constants/crewSpecialties";
import type { Collaborator, CrewAssignment, CrewAssignmentStatus } from "@/shared/types";

import {
  useCreateCrewAssignment,
  useDeleteCrewAssignment,
  useProjectCollaboratorsDictionary,
  useProjectCrewAssignments,
  useUpdateCrewAssignment,
} from "../../api/project.queries";

export interface CrewMemberEntry {
  readonly assignmentId: string;
  /** The collaborator, or a stand-in under the booking's own name while the dictionary lags. */
  readonly person: Collaborator;
  /** What they do on THIS concert, if the producer wrote it down. */
  readonly role: string;
  readonly status: CrewAssignmentStatus;
}

export interface UseCrewAssignmentsResult {
  readonly crew: readonly CrewMemberEntry[];
  /** Collaborators not booked here. */
  readonly pool: readonly Collaborator[];
  /** The base holds nobody at all, not merely nobody unbooked. */
  readonly isBaseEmpty: boolean;
  readonly isMutating: boolean;
  /** The booking or collaborator a write is in flight for. */
  readonly processingId: string | null;
  readonly assign: (collaboratorId: string) => Promise<void>;
  readonly remove: (assignmentId: string) => Promise<void>;
  readonly setRole: (assignmentId: string, role: string) => Promise<void>;
  readonly setConfirmed: (assignmentId: string, confirmed: boolean) => Promise<void>;
}

const EMPTY_COLLABORATORS: Collaborator[] = [];
const EMPTY_CREW_ASSIGNMENTS: CrewAssignment[] = [];

const fullName = (person: Collaborator): string => `${person.first_name} ${person.last_name}`.trim();

const bySpecialtyThenName = (left: Collaborator, right: Collaborator): number => {
  const rankDelta = getCrewSpecialtyOrder(left.specialty) - getCrewSpecialtyOrder(right.specialty);
  if (rankDelta !== 0) return rankDelta;
  return left.last_name.localeCompare(right.last_name, "pl") || fullName(left).localeCompare(fullName(right), "pl");
};

export const useCrewAssignments = (projectId: string): UseCrewAssignmentsResult => {
  const { t } = useTranslation();

  const collaborators = useProjectCollaboratorsDictionary().data ?? EMPTY_COLLABORATORS;
  const crewAssignments = useProjectCrewAssignments(projectId).data ?? EMPTY_CREW_ASSIGNMENTS;

  const createAssignment = useCreateCrewAssignment(projectId);
  const updateAssignment = useUpdateCrewAssignment(projectId);
  const deleteAssignment = useDeleteCrewAssignment(projectId);

  const [processingId, setProcessingId] = useState<string | null>(null);

  const collaboratorById = useMemo(
    () => new Map(collaborators.map((person) => [String(person.id), person])),
    [collaborators],
  );

  const bookings = useMemo(
    () => crewAssignments.filter((assignment) => String(assignment.project) === String(projectId)),
    [crewAssignments, projectId],
  );

  const crew = useMemo<CrewMemberEntry[]>(() => {
    const unknownName = t("projects.crew.card.unknown", "Nieznany współpracownik");
    return bookings
      .map((assignment) => ({
        assignmentId: String(assignment.id),
        person: collaboratorById.get(String(assignment.collaborator)) ?? {
          id: String(assignment.collaborator),
          first_name: assignment.collaborator_name?.trim() || unknownName,
          last_name: "",
          specialty: "OTHER" as const,
        },
        role: assignment.role_description?.trim() ?? "",
        status: assignment.status,
      }))
      .sort((left, right) => bySpecialtyThenName(left.person, right.person));
  }, [bookings, collaboratorById, t]);

  const pool = useMemo(() => {
    const booked = new Set(bookings.map((assignment) => String(assignment.collaborator)));
    return collaborators.filter((person) => !booked.has(String(person.id))).sort(bySpecialtyThenName);
  }, [bookings, collaborators]);

  const write = async (key: string, run: () => Promise<unknown>, fallbackDescription: string): Promise<void> => {
    setProcessingId(key);
    try {
      await run();
    } catch (error) {
      toastApiError(error, t, { fallbackDescription });
    } finally {
      setProcessingId(null);
    }
  };

  return {
    crew,
    pool,
    isBaseEmpty: collaborators.length === 0,
    isMutating: createAssignment.isPending || updateAssignment.isPending || deleteAssignment.isPending,
    processingId,
    // The role is written on the booked row, where the person it describes is
    // already visible; a booking with no role reads as its specialty until then.
    assign: (collaboratorId) =>
      write(
        collaboratorId,
        () => createAssignment.mutateAsync({ project: projectId, collaborator: collaboratorId, role_description: "" }),
        t("projects.crew.toast.assign_error_desc", "Nie udało się przypisać członka ekipy do projektu."),
      ),
    remove: (assignmentId) =>
      write(
        assignmentId,
        () => deleteAssignment.mutateAsync(assignmentId),
        t("projects.crew.toast.remove_error_desc", "Nie udało się odpiąć członka ekipy z projektu."),
      ),
    setRole: (assignmentId, role) =>
      write(
        assignmentId,
        () => updateAssignment.mutateAsync({ id: assignmentId, data: { role_description: role } }),
        t("projects.crew.toast.role_error_desc", "Nie udało się zapisać roli na tym koncercie."),
      ),
    setConfirmed: (assignmentId, confirmed) =>
      write(
        assignmentId,
        () => updateAssignment.mutateAsync({ id: assignmentId, data: { status: confirmed ? "CON" : "INV" } }),
        t("projects.crew.toast.status_error_desc", "Nie udało się zmienić statusu rezerwacji."),
      ),
  };
};
