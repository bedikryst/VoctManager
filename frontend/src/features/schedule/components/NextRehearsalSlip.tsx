/**
 * @file NextRehearsalSlip.tsx
 * @description A singer's next rehearsal, the one slip that lies on Kalendarz's
 * page above the dates. It says when and where in a sentence a singer can
 * write down, what the evening is about, and which part of it is theirs, and it
 * carries the one act the state asks for: gold `Potwierdzam obecność` until the
 * singer confirms, `Zgłoś nieobecność` beside it. The plan and the pieces are a
 * link to the evening's page, not a third button.
 *
 * From an hour before the start to the end the slip says the rehearsal is
 * under way and the link leads into it. A reader with no participation (a
 * manager) gets the facts and the link without the reply.
 * @module features/schedule/components/NextRehearsalSlip
 */
import React from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { cn } from "@/shared/lib/utils";
import { useNow } from "@/shared/lib/dom/useNow";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import { planWindowLabel } from "@/features/rehearsals/lib/planWindow";
import type { Rehearsal } from "@/shared/types";
import { useTimelineRehearsalCard } from "../hooks/useTimelineRehearsalCard";
import type { AbsenceRangeControls, TimelineEvent } from "../types/schedule.dto";
import { AbsenceReportForm } from "./AbsenceReportForm";

/** An en dash held to the hours on both sides, so a range never breaks after it. */
const RANGE_DASH = "\u2060–\u2060";

/** The evening is under way from an hour before its start. */
const LIVE_BEFORE_MS = 60 * 60 * 1000;
/** A rehearsal with no stored end is taken to last three hours. */
const DEFAULT_LENGTH_MS = 3 * 60 * 60 * 1000;

const isUnderWay = (event: TimelineEvent, now: Date): boolean => {
  const start = event.date_time.getTime();
  const end = event.ends_at?.getTime() ?? start + DEFAULT_LENGTH_MS;
  return now.getTime() >= start - LIVE_BEFORE_MS && now.getTime() <= end;
};

const useCountdown = (date: Date, now: Date): string => {
  const { t } = useTranslation();
  const minutes = Math.round((date.getTime() - now.getTime()) / 60000);
  if (minutes <= 0) return t("schedule.hero.countdown.now", "Trwa teraz");
  if (minutes < 60) return t("schedule.hero.countdown.minutes", "Za {{count}} min", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("schedule.hero.countdown.hours", "Za {{count}} godz.", { count: hours });
  const days = Math.round(hours / 24);
  if (days === 1) return t("schedule.hero.countdown.tomorrow", "Jutro");
  return t("schedule.hero.countdown.days", "Za {{count}} dni", { count: days });
};

interface NextRehearsalSlipProps {
  readonly event: TimelineEvent;
  /** "próba 3 z 3", when the evening's place in its project is known. */
  readonly ordinalLabel: string | null;
  /** The evening's page; null inside a preview. */
  readonly href: string | null;
  readonly onSubmitReport: Parameters<typeof useTimelineRehearsalCard>[1];
  readonly absenceRange: AbsenceRangeControls;
}

export const NextRehearsalSlip = ({
  event,
  ordinalLabel,
  href,
  onSubmitReport,
  absenceRange,
}: NextRehearsalSlipProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const now = useNow();
  const { isPreview } = useArtistPreview();
  const countdown = useCountdown(event.date_time, now);
  const live = isUnderWay(event, now);
  const timeZone = (event.rawObj as Rehearsal).timezone ?? undefined;

  const {
    reportingMode,
    setReportingMode,
    isSubmitting,
    currentMaskedStatus,
    reportForm,
    setReportForm,
    handleConfirmPresence,
    handleSubmitReport,
    enableReportingMode,
    range,
  } = useTimelineRehearsalCard(event, onSubmitReport, () => undefined, false, absenceRange);

  const day = formatLocalizedDate(
    event.date_time,
    { weekday: "long", day: "numeric", month: "long" },
    i18n.language,
    timeZone,
  );
  const timeOf = (value: Date): string =>
    formatLocalizedDate(value, { hour: "2-digit", minute: "2-digit" }, i18n.language, timeZone);
  const hours = event.ends_at ? `${timeOf(event.date_time)}${RANGE_DASH}${timeOf(event.ends_at)}` : timeOf(event.date_time);
  const windowLabel = planWindowLabel(event.planWindow, t);
  const skipsReader = event.planWindow?.calls_me === false;
  const canReply = Boolean(event.participationId);
  const kicker = [live ? null : countdown, ordinalLabel].filter(Boolean).join(", ");

  return (
    <section
      aria-label={t("schedule.hero.next_rehearsal", "Najbliższa próba")}
      className="rounded-control bg-ethereal-alabaster px-5 py-4.5 shadow-folio"
    >
      <div className="flex flex-wrap items-center gap-2">
        {live && (
          <Badge variant="ink" pulse>
            {t("schedule.slip.under_way", "Trwa próba")}
          </Badge>
        )}
        {kicker && (
          <Text as="span" size="sm" weight="medium" color="muted">
            {kicker.charAt(0).toUpperCase() + kicker.slice(1)}
          </Text>
        )}
        {currentMaskedStatus === "PRESENT" && (
          <Badge variant="success">{t("schedule.rehearsal.status_present", "Potwierdzona")}</Badge>
        )}
      </div>

      <Heading as="h2" size="2xl" className="mt-2 leading-tight tabular-nums">
        {day}, {hours}
      </Heading>
      <Text as="p" size="sm" color="graphite" className="mt-1.5">
        {[event.location?.name, event.title].filter(Boolean).join(" · ")}
      </Text>
      {event.focus && (
        <Text as="p" size="sm" color="graphite">
          {event.focus}
        </Text>
      )}
      {event.ledBy && !event.iStandInFront && (
        <Text as="p" size="sm" color="graphite">
          {t("schedule.rehearsal.led_by", "Prowadzi: {{name}}", { name: event.ledBy.name })}
        </Text>
      )}
      {windowLabel && (
        <Text as="p" size="sm" weight="semibold" className="mt-2 tabular-nums text-ethereal-ink">
          {skipsReader
            ? windowLabel
            : t("schedule.rehearsal.plan.my_part_inline", "Twoja część {{window}}", { window: windowLabel })}
        </Text>
      )}

      {canReply && !reportingMode && (
        <div
          inert={isPreview}
          className={cn("mt-4 flex flex-col gap-2 sm:flex-row", isPreview && INERT_SURFACE)}
        >
          {currentMaskedStatus !== "PRESENT" && !live && (
            <Button
              variant="primary"
              casing="sentence"
              size="touch"
              onClick={handleConfirmPresence}
              isLoading={isSubmitting}
              disabled={isSubmitting}
              className="w-full sm:w-auto"
            >
              {t("schedule.slip.confirm", "Potwierdzam obecność")}
            </Button>
          )}
          <Button
            variant="outline"
            casing="sentence"
            size="touch"
            onClick={enableReportingMode}
            className="w-full sm:w-auto"
          >
            {currentMaskedStatus === "ABSENT"
              ? t("schedule.slip.change_report", "Zmień zgłoszenie")
              : t("schedule.slip.report_absence", "Zgłoś nieobecność")}
          </Button>
        </div>
      )}

      <AnimatePresence>
        {reportingMode && (
          <motion.div
            key="slip-report-form"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="mt-4 border-t border-hairline pt-2"
          >
            <AbsenceReportForm
              reportForm={reportForm}
              setReportForm={setReportForm}
              isSubmitting={isSubmitting}
              onSubmit={handleSubmitReport}
              onCancel={() => setReportingMode(false)}
              range={range}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {href && !reportingMode && (
        <Link
          to={href}
          className="mt-3.5 inline-flex items-center gap-1 rounded-chip text-sm font-medium text-ethereal-ink underline-offset-4 outline-none hover:underline focus-ring"
        >
          {live
            ? t("schedule.rehearsal.plan.open_live", "Wejdź w trwającą próbę")
            : t("schedule.slip.plan_link", "Plan próby i nuty")}
          <ChevronRight size={15} aria-hidden="true" />
        </Link>
      )}
    </section>
  );
};
