/**
 * @file EveningMenu.tsx
 * @description A coming evening's `⋯` in Terminy (`.ai/04` § Inside the sheet):
 * `Przesuń…` (a short dialog with the date and hour, "Chór dostanie
 * powiadomienie" under it, since a move goes out as `REHEARSAL_UPDATED`),
 * `Kolejna za tydzień` (the same evening a week on, at its hour, in its room,
 * calling the same people; disabled with its reason on or after the concert,
 * or on a day the project already rehearses) and `Odwołaj…` (confirmed, since
 * a cancellation reaches everyone who knew of the evening).
 * @module features/schedule/manager/EveningMenu
 */

import React, { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { CalendarClock, CalendarPlus, MoreHorizontal, X } from "lucide-react";

import {
  useDeleteRehearsal,
  useScheduleRehearsals,
  useUpdateRehearsal,
} from "@/features/projects/api/project.queries";
import { toastApiError } from "@/shared/api/errors";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { ConfirmModal } from "@/shared/ui/composites/ConfirmModal";
import { DateTimeField } from "@/shared/ui/composites/DateTimeField";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { recordActionClass } from "@/shared/ui/composites/RecordList";
import { SheetDialog } from "@/shared/ui/composites/SheetDialog";
import { Button } from "@/shared/ui/primitives/Button";
import type { CalendarEvening } from "../types/managerCalendar.dto";
import { nextWeekOf, type RehearsalEntry } from "./datesReading";

const WALL_CLOCK = "yyyy-MM-dd'T'HH:mm";
const wallClockOf = (iso: string, zone: string): string => formatInTimeZone(iso, zone, WALL_CLOCK);

interface EveningMenuProps {
  readonly entry: RehearsalEntry;
  /** What the row heads with, for the menu's and the dialogs' names. */
  readonly title: string;
  /** Every evening of the calendar, for the days the project already holds. */
  readonly evenings: readonly CalendarEvening[];
}

export const EveningMenu = ({ entry, title, evenings }: EveningMenuProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const formId = useId();
  const { evening, project } = entry;
  const zone = evening.timezone;
  const wall = wallClockOf(evening.date_time, zone);

  const [moving, setMoving] = useState(false);
  const [pick, setPick] = useState(wall);
  const [cancelling, setCancelling] = useState(false);

  const update = useUpdateRehearsal(project.id);
  const schedule = useScheduleRehearsals(project.id);
  const remove = useDeleteRehearsal(project.id);

  const dateLabel = (iso: string): string =>
    formatLocalizedDate(iso, { day: "numeric", month: "long" }, i18n.language, zone);
  const next = nextWeekOf(entry, evenings, wallClockOf);
  const nextIso = fromZonedTime(next.wall, zone).toISOString();
  const nextRefusal =
    next.refusal === "after_concert"
      ? t("schedule.manager.menu.next_week_after_concert", "Wypada w dniu koncertu lub po nim")
      : next.refusal === "taken"
        ? t("schedule.manager.menu.next_week_taken", "Tego dnia projekt ma już próbę")
        : undefined;

  const addNextWeek = async (): Promise<void> => {
    try {
      await schedule.mutateAsync({
        project_id: project.id,
        date_times: [nextIso],
        duration_minutes: evening.duration_minutes,
        timezone: zone,
        location_id: evening.location?.id ?? null,
        focus: "",
        is_mandatory: evening.is_mandatory,
        calls_instrumentalists: evening.calls_instrumentalists,
        called_sections: evening.called_sections,
        invited_participations: [...evening.invited_participations],
      });
      toast.success(
        t("schedule.manager.menu.next_week_done", "Dodano próbę {{date}}.", { date: dateLabel(nextIso) }),
      );
    } catch (error) {
      toastApiError(error, t, {
        fallbackDescription: t("schedule.manager.menu.next_week_error", "Nie udało się dodać próby."),
      });
    }
  };

  const openMove = (): void => {
    setPick(wall);
    setMoving(true);
  };

  const submitMove = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (pick === wall) {
      setMoving(false);
      return;
    }
    try {
      await update.mutateAsync({ id: evening.id, data: { date_time: fromZonedTime(pick, zone).toISOString() } });
      setMoving(false);
    } catch {
      // `useUpdateRehearsal` toasts the refusal itself; the dialog stays open on the pick.
    }
  };

  const confirmCancel = (): void => {
    remove.mutate(evening.id, {
      onSuccess: () => {
        setCancelling(false);
        toast.success(t("schedule.manager.menu.cancelled", "Próba odwołana."));
      },
    });
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="icon"
            size="icon"
            className={recordActionClass}
            aria-label={t("schedule.manager.menu.aria", "Więcej: {{title}}", { title })}
          >
            <MoreHorizontal size={16} aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem icon={<CalendarClock size={15} />} onSelect={openMove}>
            {t("schedule.manager.menu.move", "Przesuń…")}
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={<CalendarPlus size={15} />}
            disabled={next.refusal !== null || schedule.isPending}
            description={nextRefusal}
            onSelect={() => void addNextWeek()}
          >
            {t("schedule.manager.menu.next_week", "Kolejna za tydzień")}
          </DropdownMenuItem>
          <DropdownMenuItem icon={<X size={15} />} destructive onSelect={() => setCancelling(true)}>
            {t("schedule.manager.menu.cancel", "Odwołaj…")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <SheetDialog
        isOpen={moving}
        onClose={() => setMoving(false)}
        isBusy={update.isPending}
        size="sm"
        title={t("schedule.manager.move.title", "Przesuń próbę")}
        description={`${title}, ${project.title}`}
        footer={
          <>
            <Button variant="ghost" casing="sentence" onClick={() => setMoving(false)}>
              {t("common.actions.cancel", "Anuluj")}
            </Button>
            <Button type="submit" form={formId} variant="primary" casing="sentence" isLoading={update.isPending}>
              {t("schedule.manager.move.submit", "Przesuń")}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={(event) => void submitMove(event)}>
          <DateTimeField
            value={pick}
            onChange={setPick}
            label={t("schedule.manager.move.field", "Nowy termin")}
            note={t("rehearsals.evening.move_note", "Chór dostanie powiadomienie")}
          />
        </form>
      </SheetDialog>

      <ConfirmModal
        isOpen={cancelling}
        title={t("schedule.manager.cancel.title", "Odwołać próbę {{date}}?", { date: dateLabel(evening.date_time) })}
        description={t(
          "schedule.manager.cancel.body",
          "Próba zniknie z kalendarza. Jeśli chór o niej wiedział, dostanie powiadomienie.",
        )}
        confirmText={t("schedule.manager.cancel.confirm", "Odwołaj próbę")}
        casing="sentence"
        isLoading={remove.isPending}
        onConfirm={confirmCancel}
        onCancel={() => setCancelling(false)}
      />
    </>
  );
};
