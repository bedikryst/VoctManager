/**
 * @file useDetailsForm.ts
 * @description Encapsulates dirty-state tracking, payload construction,
 * and optimistic form mutations for a project's details: Szczegóły's two views
 * (Wydarzenie, Plan dnia) share one instance held by their layout route, so one
 * PATCH carries both, and `/panel/projects/new` holds its own for the event's
 * fields alone.
 * Implements the Baseline State Pattern to prevent Stale Dirty State loops.
 * The day plan is held in the plan's order (`orderPoints`), but only ever
 * re-sorted on an explicit commit: the plan is a list the producer types into,
 * and reordering it under an active cursor is the one thing it must not do.
 * It is saved whole, and the server orders it by the same rule.
 * @module features/projects/editors/hooks/useDetailsForm
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { fromZonedTime } from "date-fns-tz";

import { toastApiError } from "@/shared/api/errors";
import type { DayPlanPoint, Project } from "@/shared/types";
import {
  projectKeys,
  useCreateProject,
  useProjects,
  useUpdateProject,
} from "../../api/project.queries";
import { PROJECT_EVENT_KIND } from "../../constants/projectDomain";
import { defaultCalled, typicalDay } from "../../lib/dayPlanKinds";
import {
  clampDayOffset,
  orderPoints,
  readInputDate,
  readInputTime,
  shiftClockTime,
  toWallClockInput,
} from "../../lib/dayTimeline";
import type {
  DayPlanPointWriteDTO,
  ProjectCreateDTO,
  ProjectUpdateDTO,
} from "../../types/project.dto";
import type { DayPlanDraft, DayPlanPatch, ProjectFormData } from "../types";

/**
 * The form element every details view renders; `EditorActionBar` submits it by
 * this id, whichever view is open.
 */
export const DETAILS_FORM_ID = "details-form";

export interface UseDetailsFormResult {
  formData: ProjectFormData;
  setFormData: Dispatch<SetStateAction<ProjectFormData>>;
  /** The plan in its order as of the last commit (`commitDayPlanOrder`). */
  dayPlan: readonly DayPlanDraft[];
  isDirty: boolean;
  isSubmitting: boolean;
  /**
   * Adds a nameless point at the end of `day` (the plan's last day when
   * omitted) and returns its key, so the editor can open it.
   */
  addDayPlanPoint: (day?: number) => string;
  /** Adds points read off a list or laid by the typical day, in the plan's order. */
  insertDayPlanPoints: (points: readonly Omit<DayPlanDraft, "key">[]) => void;
  /**
   * Edits one point. A change of day re-sorts the plan at once: a day is
   * picked from a list, so it is a commit, not a keystroke.
   */
  updateDayPlanPoint: (key: string, patch: DayPlanPatch) => void;
  /**
   * Re-sorts the plan. Bound to the closing of a row, never to a keystroke: a
   * half-typed hour is a valid time (typing 19 passes through 01), so sorting
   * per keystroke would throw the row being edited across the list.
   */
  commitDayPlanOrder: () => void;
  removeDayPlanPoint: (key: string) => void;
  /**
   * Lays the day an event of this kind usually has (DP11), and sets the call
   * 15 minutes before its first point when none is set. False when the event
   * has no hour to count from.
   */
  layTypicalDay: () => boolean;
  handleSubmit: (event: FormEvent) => Promise<void>;
}

/** The plan's clocks are `HH:MM:SS` on the wire; the editor holds `HH:MM`. */
const toClockInput = (value: string | null | undefined): string | null =>
  value ? value.slice(0, 5) : null;

let draftSequence = 0;
const nextDraftKey = (): string => {
  draftSequence += 1;
  return `day-plan-${draftSequence}`;
};

const toDraft = (point: DayPlanPoint): DayPlanDraft => ({
  key: nextDraftKey(),
  kind: point.kind,
  label: point.label,
  note: point.note,
  day: point.day,
  starts_at: toClockInput(point.starts_at),
  minutes: point.minutes,
  location_id: point.location_id,
  called: point.called,
  called_sections: point.called_sections,
});

const toDrafts = (points: readonly DayPlanPoint[] | null | undefined): DayPlanDraft[] =>
  orderPoints((points ?? []).map(toDraft));

/**
 * A point as the API takes it. Rebuilt key by key, so the client key never
 * leaves, and the sections travel only with a sectional call.
 */
const toWritePoint = (point: DayPlanDraft): DayPlanPointWriteDTO => ({
  kind: point.kind,
  label: point.label.trim(),
  note: point.note.trim(),
  day: point.day,
  starts_at: point.starts_at || null,
  minutes: point.minutes,
  location_id: point.location_id || null,
  called: point.called,
  called_sections: point.called === "SECTIONS" ? point.called_sections : "",
});

/** The plan as the dirty check compares it: ordered, without client keys. */
const comparablePlan = (points: readonly DayPlanDraft[]): string =>
  JSON.stringify(orderPoints(points).map(toWritePoint));

const getProjectLocationId = (
  project: Project | null | undefined,
): string | null => {
  if (!project?.location) {
    return null;
  }

  return project.location.id;
};

const getProjectConductorId = (
  project: Project | null | undefined,
): string | null => {
  if (!project?.conductor) {
    return null;
  }

  return typeof project.conductor === "string"
    ? project.conductor
    : project.conductor.id;
};

const EMPTY_PROJECTS: Project[] = [];

/**
 * The single mapping from a stored project onto the editable form — used to
 * seed it, to reset it after a save, and to derive the baseline it is compared
 * against. One function rather than three copies, so a field added to the form
 * cannot be edited without ever making the save bar appear.
 */
const toFormData = (source: Project | null | undefined): ProjectFormData => ({
  title: source?.title || "",
  event_kind: source?.event_kind || PROJECT_EVENT_KIND.CONCERT,
  timezone: source?.timezone || "Europe/Warsaw",
  date_time: toWallClockInput(source?.date_time, source?.timezone),
  call_time: toWallClockInput(source?.call_time, source?.timezone),
  location_id: getProjectLocationId(source),
  conductor: getProjectConductorId(source),
  dress_code_male: source?.dress_code_male || "",
  dress_code_female: source?.dress_code_female || "",
  spotify_playlist_url: source?.spotify_playlist_url || "",
  description: source?.description || "",
  entrance_note: source?.entrance_note || "",
  parking_note: source?.parking_note || "",
  dressing_room_note: source?.dressing_room_note || "",
  onsite_contact_name: source?.onsite_contact_name || "",
  onsite_contact_phone: source?.onsite_contact_phone || "",
});

export const useDetailsForm = (
  projectId: string | undefined,
  onSuccess: (updatedProject?: Project) => void,
  onDirtyStateChange?: (isDirty: boolean) => void,
): UseDetailsFormResult => {
  const { t } = useTranslation();

  const projectsQuery = useProjects(Boolean(projectId));
  const projects = projectsQuery.data ?? EMPTY_PROJECTS;

  const project = useMemo(
    () =>
      projectId
        ? projects.find((candidate) => String(candidate.id) === String(projectId)) ??
          null
        : null,
    [projectId, projects],
  );

  const createProjectMutation = useCreateProject();
  const updateProjectMutation = useUpdateProject();
  const queryClient = useQueryClient();

  const [baseline, setBaseline] = useState<Project | null>(project);

  const [formData, setFormData] = useState<ProjectFormData>(() =>
    toFormData(project),
  );

  const [dayPlan, setDayPlan] = useState<DayPlanDraft[]>(() => toDrafts(project?.day_plan));

  const resetFormToProject = useCallback((source: Project) => {
    setBaseline(source);
    setFormData(toFormData(source));
    setDayPlan(toDrafts(source.day_plan));
  }, []);

  useEffect(() => {
    if (project && String(project.id) !== String(baseline?.id)) {
      resetFormToProject(project);
    }
  }, [baseline?.id, project, resetFormToProject]);

  const isDirty = useMemo(() => {
    if (!baseline) {
      return (
        formData.title.trim() !== "" ||
        formData.date_time !== "" ||
        dayPlan.length > 0
      );
    }

    // Compared against the same projection the form was seeded from, field by
    // field in one shot: an enumerated comparison silently stops covering every
    // field the moment one is added to the form and not to the list.
    const basicFieldsChanged =
      JSON.stringify(formData) !== JSON.stringify(toFormData(baseline));

    // Compared in the plan's order on both sides, so a row typed below its
    // place and not yet committed reads as the edit it is, not as a move.
    const dayPlanChanged = comparablePlan(dayPlan) !== comparablePlan(toDrafts(baseline.day_plan));

    return basicFieldsChanged || dayPlanChanged;
  }, [baseline, formData, dayPlan]);

  useEffect(() => {
    onDirtyStateChange?.(isDirty);
  }, [isDirty, onDirtyStateChange]);

  const addDayPlanPoint = useCallback(
    (day?: number): string => {
      const key = nextDraftKey();
      setDayPlan((previous) => {
        const last = previous[previous.length - 1];
        const targetDay = clampDayOffset(day ?? last?.day ?? 0);
        // A point added below others flows from the one above it (DP6); the
        // first point of a plan takes the call's clock, else an hour before
        // the event, so it opens the day with a promise.
        const opensPlan = previous.length === 0;
        const callClock =
          readInputDate(formData.call_time) === readInputDate(formData.date_time)
            ? readInputTime(formData.call_time)
            : null;
        const eventClock = readInputTime(formData.date_time);
        const startsAt = opensPlan && targetDay === 0
          ? (callClock ?? (eventClock ? shiftClockTime(eventClock, -60) : null))
          : null;
        const point: DayPlanDraft = {
          key,
          kind: "",
          label: "",
          note: "",
          day: targetDay,
          starts_at: startsAt,
          minutes: null,
          location_id: null,
          called: "ALL",
          called_sections: "",
        };
        const before = previous.filter((existing) => existing.day <= targetDay);
        const after = previous.filter((existing) => existing.day > targetDay);
        return [...before, point, ...after];
      });
      return key;
    },
    [formData.call_time, formData.date_time],
  );

  const insertDayPlanPoints = useCallback((points: readonly Omit<DayPlanDraft, "key">[]): void => {
    setDayPlan((previous) => orderPoints([...previous, ...points.map((point) => ({ ...point, key: nextDraftKey() }))]));
  }, []);

  const updateDayPlanPoint = useCallback((key: string, patch: DayPlanPatch): void => {
    setDayPlan((previous) => {
      const updated = previous.map((point) => (point.key === key ? { ...point, ...patch } : point));
      return patch.day !== undefined ? orderPoints(updated) : updated;
    });
  }, []);

  const commitDayPlanOrder = useCallback((): void => {
    setDayPlan((previous) => orderPoints(previous));
  }, []);

  const removeDayPlanPoint = useCallback((key: string): void => {
    setDayPlan((previous) => previous.filter((point) => point.key !== key));
  }, []);

  const layTypicalDay = useCallback((): boolean => {
    const day = typicalDay(formData.event_kind, formData.date_time);
    if (!day) return false;
    insertDayPlanPoints(
      day.points.map((point) => ({
        kind: point.kind,
        label: "",
        note: "",
        day: point.day,
        starts_at: point.startsAt,
        minutes: point.minutes,
        location_id: null,
        called: defaultCalled(point.kind),
        called_sections: "",
      })),
    );
    if (!formData.call_time) {
      setFormData((previous) => ({ ...previous, call_time: day.callTime }));
    }
    return true;
  }, [formData.call_time, formData.date_time, formData.event_kind, insertDayPlanPoints]);

  const handleSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();

    if (!isDirty) {
      return;
    }

    // Refused here rather than left to the API, whose answer would name a row
    // by its index in a list the producer reads by its clocks.
    if (dayPlan.some((point) => !point.kind && !point.label.trim())) {
      toast.error(
        t("projects.day_plan.toast.unnamed", "Każdy punkt planu potrzebuje nazwy. Nazwij go albo usuń."),
      );
      return;
    }

    if (dayPlan.some((point) => point.called === "SECTIONS" && !point.called_sections)) {
      toast.error(
        t("projects.day_plan.toast.no_sections", "Punkt dla wybranych sekcji potrzebuje choć jednej sekcji."),
      );
      return;
    }

    const toastId = toast.loading(
      t("projects.details.toast.saving", "Zapisywanie szczegółów projektu..."),
    );

    try {
      const safeDateTimeStr =
        formData.date_time.length === 16
          ? `${formData.date_time}:00`
          : formData.date_time;

      const safeCallTimeStr =
        formData.call_time?.length === 16
          ? `${formData.call_time}:00`
          : formData.call_time;

      const absoluteDateTime = fromZonedTime(
        safeDateTimeStr,
        formData.timezone,
      ).toISOString();

      const absoluteCallTime = safeCallTimeStr
        ? fromZonedTime(safeCallTimeStr, formData.timezone).toISOString()
        : null;

      const payload = {
        title: formData.title,
        event_kind: formData.event_kind,
        timezone: formData.timezone,
        date_time: absoluteDateTime,
        call_time: absoluteCallTime,
        location_id: formData.location_id,
        conductor: formData.conductor,
        dress_code_male: formData.dress_code_male || "",
        dress_code_female: formData.dress_code_female || "",
        spotify_playlist_url: formData.spotify_playlist_url || "",
        description: formData.description || "",
        day_plan: orderPoints(dayPlan).map(toWritePoint),
        entrance_note: formData.entrance_note || "",
        parking_note: formData.parking_note || "",
        dressing_room_note: formData.dressing_room_note || "",
        onsite_contact_name: formData.onsite_contact_name || "",
        onsite_contact_phone: formData.onsite_contact_phone || "",
      };

      let savedProject: Project;

      if (baseline?.id) {
        // The hub's header edits an existing project's title in place, and
        // this form, seeded once on mount, would send back the title it was
        // seeded with. So an update leaves the title out.
        const { title: _title, ...fields } = payload;
        const updatePayload: ProjectUpdateDTO = fields;
        savedProject = await updateProjectMutation.mutateAsync({
          id: String(baseline.id),
          data: updatePayload,
        });

        toast.success(
          t(
            "projects.details.toast.update_success",
            "Zaktualizowano projekt i harmonogram",
          ),
          { id: toastId },
        );
      } else {
        const createPayload: ProjectCreateDTO = payload;
        savedProject = await createProjectMutation.mutateAsync(createPayload);

        toast.success(
          t(
            "projects.details.toast.create_success",
            "Utworzono nowy projekt z harmonogramem",
          ),
          { id: toastId },
        );
      }

      resetFormToProject(savedProject);
      // A word typed for the first time is a suggestion from now on (DP4).
      void queryClient.invalidateQueries({ queryKey: projectKeys.dayPlanWords });
      onSuccess(savedProject);
    } catch (error: unknown) {
      toastApiError(error, t, { id: toastId });
    }
  };

  return {
    formData,
    setFormData,
    dayPlan,
    isDirty,
    isSubmitting:
      createProjectMutation.isPending || updateProjectMutation.isPending,
    addDayPlanPoint,
    insertDayPlanPoints,
    updateDayPlanPoint,
    commitDayPlanOrder,
    removeDayPlanPoint,
    layTypicalDay,
    handleSubmit,
  };
};
