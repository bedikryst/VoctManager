/**
 * @file SingerEvening.tsx
 * @description An evening's page for whoever sings in it, inside their
 * songbook: the head (the evening's place and distance, the date, the hours,
 * the room, whom it calls, who stands in front), this reader's own hours in
 * the evening, and the plan — what is rehearsed, in what order, which rows
 * leave their voice out, and, while the evening runs, the point the clock has
 * reached. A piece row leads to its page in the songbook.
 *
 * The answer is the head's: `Potwierdzam obecność` is the gold until the
 * reader confirms (`.ai/04` § Inside the sheet), `Nie przyjdę` beside it (in
 * `⋯` off the desk, where the gold and `⋯` are the row) opens the absence form
 * under the head, and once answered the outline reads `Zmień odpowiedź`. The
 * calendar entry and the printed plan wait in `⋯`. A held evening takes no answer: it belongs to the roll
 * call, and the server refuses a singer's own edit to it.
 *
 * Two sources, deliberately: the rehearsal is read on its own, the only read
 * carrying this reader's `calls_me` rows and `my_plan_window`; the schedule
 * beside it supplies the seat, so an answer written here is the same write as
 * one on the calendar's row. A reader with no seat in the programme gets the
 * evening without the answer, which is the truth about them.
 * @module features/rehearsals/components/evening/SingerEvening
 */

import React from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { CalendarOff, MoreHorizontal } from "lucide-react";

import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { usePiecePagePath } from "@/features/materials/hooks/usePiecePagePath";
import { AbsenceReportForm } from "@/features/schedule/components/AbsenceReportForm";
import { AddToCalendar } from "@/features/schedule/components/AddToCalendar";
import type { useScheduleData } from "@/features/schedule/hooks/useScheduleData";
import { useTimelineRehearsalCard } from "@/features/schedule/hooks/useTimelineRehearsalCard";
import type { TimelineEvent } from "@/features/schedule/types/schedule.dto";
import { useIsShellDesk } from "@/shared/lib/dom/useMediaQuery";
import { useNow } from "@/shared/lib/dom/useNow";
import { cn } from "@/shared/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { Button } from "@/shared/ui/primitives/Button";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { Caption, Text } from "@/shared/ui/primitives/typography";
import type { Rehearsal } from "@/shared/types";

import { currentPlanRowId, eveningDistanceLabel, eveningMomentOf, eveningOrdinalOf } from "../../lib/eveningMoment";
import { planWindowLabel } from "../../lib/planWindow";
import { RehearsalPlanTimeline } from "../plan/RehearsalPlanTimeline";
import { EveningHead } from "./EveningHead";

type ScheduleData = ReturnType<typeof useScheduleData>;

interface SingerEveningProps {
  readonly rehearsal: Rehearsal | undefined;
  readonly isError: boolean;
  /** This reader's seat for the evening; absent for anyone not cast in it. */
  readonly event: TimelineEvent | undefined;
  readonly evenings: readonly Pick<Rehearsal, "id" | "date_time">[];
  readonly onSubmitReport: ScheduleData["handleAbsenceSubmit"];
  readonly absenceRange: ScheduleData["absenceRange"];
  readonly backTo: { readonly to: string; readonly label: string };
}

export const SingerEvening = ({
  rehearsal,
  isError,
  event,
  evenings,
  onSubmitReport,
  absenceRange,
  backTo,
}: SingerEveningProps): React.JSX.Element => {
  const { t } = useTranslation();

  if (isError || !rehearsal) {
    // The server answers the same 404 for an evening that never existed and
    // one this reader is not called to, and so does this.
    return (
      <StatePanel
        variant="inline"
        className="py-14"
        icon={<CalendarOff size={22} aria-hidden="true" />}
        title={t("schedule.rehearsal.page.gone.title", "Nie ma takiej próby")}
        description={t(
          "schedule.rehearsal.page.gone.description",
          "Ta próba została odwołana albo nie jesteś na nią wezwany. Zajrzyj do harmonogramu.",
        )}
        actions={
          <Button variant="outline" casing="sentence" asChild>
            <Link to={backTo.to}>{backTo.label}</Link>
          </Button>
        }
      />
    );
  }

  return event ? (
    <SeatedEvening
      rehearsal={rehearsal}
      event={event}
      evenings={evenings}
      onSubmitReport={onSubmitReport}
      absenceRange={absenceRange}
    />
  ) : (
    <SingerSheet rehearsal={rehearsal} evenings={evenings} answer={null} />
  );
};

interface SeatedEveningProps {
  readonly rehearsal: Rehearsal;
  readonly event: TimelineEvent;
  readonly evenings: SingerEveningProps["evenings"];
  readonly onSubmitReport: SingerEveningProps["onSubmitReport"];
  readonly absenceRange: SingerEveningProps["absenceRange"];
}

/** The answer, written exactly as the calendar's row writes it: one hook, one write. */
const SeatedEvening = ({
  rehearsal,
  event,
  evenings,
  onSubmitReport,
  absenceRange,
}: SeatedEveningProps): React.JSX.Element => {
  const answer = useTimelineRehearsalCard(event, onSubmitReport, () => undefined, false, absenceRange);
  return <SingerSheet rehearsal={rehearsal} evenings={evenings} answer={{ event, card: answer }} />;
};

interface SingerSheetProps {
  readonly rehearsal: Rehearsal;
  readonly evenings: SingerEveningProps["evenings"];
  readonly answer: {
    readonly event: TimelineEvent;
    readonly card: ReturnType<typeof useTimelineRehearsalCard>;
  } | null;
}

const SingerSheet = ({ rehearsal, evenings, answer }: SingerSheetProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const { isPreview } = useArtistPreview();
  const piecePagePath = usePiecePagePath();
  const nowMs = useNow().getTime();

  const rows = rehearsal.plan ?? [];
  const moment = eveningMomentOf(rehearsal, nowMs);
  const currentId = moment === "during" ? currentPlanRowId(rows, rehearsal, nowMs) : null;
  const windowLabel = planWindowLabel(rehearsal.my_plan_window, t);
  const skipsReader = rehearsal.my_plan_window?.calls_me === false;

  const ordinal = eveningOrdinalOf(String(rehearsal.id), evenings);
  const when =
    eveningDistanceLabel(rehearsal, nowMs, i18n.language) ?? t("rehearsals.evening.under_way", "trwa");
  const over = ordinal
    ? t("rehearsals.evening.over", "Próba {{n}} z {{of}}, {{when}}", { n: ordinal.n, of: ordinal.of, when })
    : `${when.charAt(0).toLocaleUpperCase(i18n.language)}${when.slice(1)}`;

  const isDesk = useIsShellDesk();
  const card = answer?.card ?? null;
  // A late arrival is said up to the end, so the answer stays open while the
  // evening runs; confirming is asked for only before it.
  const canAnswer = Boolean(answer?.event.participationId) && moment !== "after";
  const status = card?.currentMaskedStatus ?? null;
  const hasCalendarEntry = Boolean(answer) && moment === "before";
  const asksToConfirm = canAnswer && card !== null && moment === "before" && status !== "PRESENT";
  // While the evening runs the only answer left is a late arrival, so the
  // outline says it and opens the report on it.
  const isLateAnswer = moment === "during" && !status;
  const declineLabel = status
    ? t("rehearsals.evening.answer.change", "Zmień odpowiedź")
    : isLateAnswer
      ? t("rehearsals.evening.answer.late", "Spóźnię się")
      : t("rehearsals.evening.answer.decline", "Nie przyjdę");
  const offersDecline = canAnswer && card !== null && !card.reportingMode;
  const openReport = (eventClick: Pick<Event, "stopPropagation">): void => {
    if (!card) return;
    if (isLateAnswer) card.setReportForm({ ...card.reportForm, status: "LATE" });
    card.enableReportingMode(eventClick);
  };
  // Off the desk the head's acts are one row (`.ai/04` § Inside the sheet): the
  // gold the full width and `⋯` beside it, so while the gold stands the decline
  // waits in `⋯`. Once answered, the outline takes the gold's place.
  const declineInMenu = offersDecline && asksToConfirm && !isDesk;

  const acts = (
    <div
      inert={isPreview}
      className={cn("flex shrink-0 items-center gap-2 print-hidden", isPreview && INERT_SURFACE)}
    >
      {asksToConfirm && card && (
        <Button
          variant="primary"
          casing="sentence"
          className="h-11 flex-1 md:h-10 md:flex-none md:py-0"
          onClick={card.handleConfirmPresence}
          isLoading={card.isSubmitting}
          disabled={card.isSubmitting}
        >
          {t("rehearsals.evening.answer.confirm", "Potwierdzam obecność")}
        </Button>
      )}
      {offersDecline && card && !declineInMenu && (
        <Button
          variant="outline"
          casing="sentence"
          className={cn("h-11 md:h-10 md:py-0", !asksToConfirm && "flex-1 md:flex-none")}
          onClick={openReport}
        >
          {declineLabel}
        </Button>
      )}
      {(declineInMenu || hasCalendarEntry || rows.length > 0) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="icon" size="icon" aria-label={t("rehearsals.evening.more", "Więcej")}>
              <MoreHorizontal size={16} aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {declineInMenu && card && (
              <>
                <DropdownMenuItem onSelect={openReport}>{declineLabel}</DropdownMenuItem>
                {(hasCalendarEntry || rows.length > 0) && <DropdownMenuSeparator />}
              </>
            )}
            {answer && hasCalendarEntry && <AddToCalendar event={answer.event} layout="items" />}
            {hasCalendarEntry && rows.length > 0 && <DropdownMenuSeparator />}
            {rows.length > 0 && (
              <DropdownMenuItem onSelect={() => window.print()}>
                {t("rehearsals.evening.print", "Drukuj plan")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );

  const answerLine =
    status === "PRESENT"
      ? t("rehearsals.evening.answer.confirmed", "Potwierdzono obecność.")
      : status === "ABSENT"
        ? t("rehearsals.evening.answer.away", "Zgłoszono nieobecność.")
        : status === "LATE"
          ? t("rehearsals.evening.answer.late", "Zgłoszono spóźnienie.")
          : null;

  return (
    <div className="print-sheet flex flex-col">
      <EveningHead rehearsal={rehearsal} over={over} canMove={false} onMove={() => undefined} acts={acts} />

      <AnimatePresence initial={false}>
        {card?.reportingMode && (
          <motion.div
            key="report"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="mb-8 max-w-160 print-hidden"
          >
            <AbsenceReportForm
              reportForm={card.reportForm}
              setReportForm={card.setReportForm}
              isSubmitting={card.isSubmitting}
              onSubmit={card.handleSubmitReport}
              onCancel={() => card.setReportingMode(false)}
              range={card.range}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {(windowLabel || answerLine) && (
        <div className="mb-8 flex max-w-205 flex-col gap-1">
          {windowLabel && (
            <Text as="p" size="md" color="graphite">
              {t("rehearsals.evening.my_part", "Twoja część: {{window}}", { window: windowLabel })}
            </Text>
          )}
          {skipsReader && (
            <Caption color="muted">
              {t(
                "schedule.rehearsal.plan.not_called_hint",
                "Wezwanie zostaje w mocy — obecność liczy się jak zwykle.",
              )}
            </Caption>
          )}
          {answerLine && moment !== "after" && (
            <Text as="p" size="md" color="graphite">
              {answerLine}
            </Text>
          )}
        </div>
      )}

      <section>
        <SectionLabel>{t("rehearsals.evening.plan", "Plan")}</SectionLabel>
        {rows.length > 0 ? (
          <RehearsalPlanTimeline
            rows={rows}
            currentId={currentId}
            // A row whose music the songbook withholds from this reader (an
            // instrumental item, through a singer's seat) reads like a free
            // row: the address would only answer "Nie znaleziono".
            hrefOf={(row) =>
              row.piece && row.piece_open !== false ? piecePagePath(rehearsal.project, row.piece) : null
            }
            className="pt-2"
          />
        ) : (
          <Text size="sm" color="muted" className="italic">
            {moment === "after"
              ? t("schedule.rehearsal.plan.empty_past", "Dla tej próby nie ułożono planu.")
              : t("rehearsals.evening.plan_empty", "Plan tej próby nie został jeszcze ułożony.")}
          </Text>
        )}
      </section>
    </div>
  );
};
