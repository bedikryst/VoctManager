/**
 * @file TimelineRehearsalCard.tsx
 * @description One rehearsal in a singer's calendar feed. Folded, it reads the
 * evening at a glance: the time, the place, whether it is optional or only for
 * some sections, who leads it, and the singer's own attendance. Unfolded, it
 * shows the start of the plan (the rest on the evening's own page), the focus,
 * the absences already reported, the way to the music, and the singer's act:
 * confirm presence or report a lateness or an absence, for this evening or a
 * run of days (`absenceRange`). A singer who leads the evening is offered its
 * plan and register.
 * @module features/schedule/components/TimelineRehearsalCard
 */

import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Clock,
  AlertCircle,
  CheckCircle2,
  XCircle,
  UserMinus,
  ArrowRight,
  Check,
  ChevronDown,
  ClipboardCheck,
  ListMusic,
  Music,
  AlignLeft,
  UserCheck,
} from "lucide-react";
import type { AttendanceStatus } from "@/shared/types";
import type {
  AbsenceRangeControls,
  ScheduleViewMode,
  TimelineEvent,
} from "../types/schedule.dto";
import { useTimelineRehearsalCard } from "../hooks/useTimelineRehearsalCard";
import { AbsenceReportForm } from "./AbsenceReportForm";
import { AddToCalendar } from "./AddToCalendar";
import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { INERT_SURFACE } from "@/shared/ui/primitives/inertSurface";
import { Button } from "@/shared/ui/primitives/Button";
import { GlassCard } from "@/shared/ui/composites/GlassCard";
import { Caption, Heading, Text, Eyebrow } from "@/shared/ui/primitives/typography";
import { DualTimeDisplay } from "@/widgets/utility/DualTimeDisplay";
import { LocationPreview } from "@/features/logistics/components/LocationPreview";
import { sectionNamesLabel } from "@/features/rehearsals/lib/sectionLabels";
import { planWindowLabel } from "@/features/rehearsals/lib/planWindow";
import { RehearsalPlanTimeline } from "@/features/rehearsals/components/plan/RehearsalPlanTimeline";
import { usePiecePagePath } from "@/features/materials/hooks/usePiecePagePath";
import { cn } from "@/shared/lib/utils";

/** How much of the plan the expanded card shows before it defers to the page. */
const PLAN_PREVIEW_ROWS = 4;

interface TimelineRehearsalCardProps {
  event: TimelineEvent;
  isExpanded: boolean;
  onToggle: () => void;
  onSubmitReport: (
    eventId: string,
    projectId: string | number,
    status: AttendanceStatus,
    notes: string,
  ) => Promise<boolean>;
  viewMode: ScheduleViewMode;
  /** Lets the absence form answer for a run of days, not just this evening. */
  absenceRange?: AbsenceRangeControls;
}

// A left accent strip in the status colour gives the (deliberately plainer)
// rehearsal card a clear identity and at-a-glance state, alongside the textual
// status badge (colour is never the only signal).
const statusAccent = (s: string | null | undefined) => {
  if (s === "PRESENT") return "border-l-ethereal-sage";
  if (s === "LATE") return "border-l-ethereal-incense";
  if (s === "ABSENT") return "border-l-ethereal-crimson";
  return "border-l-ethereal-gold/40";
};

interface RehearsalActionsProps {
  maskedStatus: string | null | undefined;
  currentMaskedStatus: string | null | undefined;
  isSubmitting: boolean;
  // The handlers need the click event (they stopPropagation under the card's
  // stretched toggle), so they take a MouseEvent — not a bare `() => void`.
  onConfirm: (event: React.MouseEvent) => void;
  onReport: (event: React.MouseEvent) => void;
  /** Mobile: full-width stacked, long label. Desktop: hug, short label. */
  fullWidth?: boolean;
}

// Single source of truth for the RSVP pair — placed full-width at the foot of
// the collapsed card on touch, and hugging-right inside the expanded panel on
// desktop. One definition, so the two placements can never drift apart.
const RehearsalActions = ({
  maskedStatus,
  currentMaskedStatus,
  isSubmitting,
  onConfirm,
  onReport,
  fullWidth = false,
}: RehearsalActionsProps): React.JSX.Element => {
  const { t } = useTranslation();
  return (
    <>
      {maskedStatus !== "PRESENT" && (
        <Button
          variant="primary"
          size="touch"
          onClick={onConfirm}
          disabled={isSubmitting}
          isLoading={isSubmitting}
          leftIcon={!isSubmitting ? <Check size={13} aria-hidden="true" /> : undefined}
          className={cn(
            "bg-ethereal-sage border-ethereal-sage hover:bg-ethereal-sage/80",
            fullWidth && "w-full",
          )}
        >
          {fullWidth
            ? t("schedule.rehearsal.action.confirm_long", "Potwierdź Obecność")
            : t("schedule.rehearsal.action.confirm_short", "Potwierdź")}
        </Button>
      )}
      <Button
        variant="outline"
        size="touch"
        onClick={onReport}
        leftIcon={<AlertCircle size={13} aria-hidden="true" />}
        className={cn(
          fullWidth && "w-full",
          maskedStatus === "ABSENT" &&
            "text-ethereal-crimson hover:border-ethereal-crimson/30",
        )}
      >
        {currentMaskedStatus
          ? t("schedule.rehearsal.action.edit", "Edytuj")
          : t("schedule.rehearsal.action.report_issue", "Zgłoś problem")}
      </Button>
    </>
  );
};

export const TimelineRehearsalCard = ({
  event,
  isExpanded,
  onToggle,
  onSubmitReport,
  viewMode,
  absenceRange,
}: TimelineRehearsalCardProps): React.JSX.Element => {
  const { t } = useTranslation();
  const piecePagePath = usePiecePagePath();
  const tz = (event.rawObj as { timezone?: string })?.timezone;
  const {
    reportingMode,
    setReportingMode,
    isSubmitting,
    currentMaskedStatus,
    reportForm,
    setReportForm,
    isExcusedOrLate,
    handleConfirmPresence,
    handleSubmitReport,
    enableReportingMode,
    range,
  } = useTimelineRehearsalCard(
    event,
    onSubmitReport,
    onToggle,
    isExpanded,
    absenceRange,
  );

  const maskedStatus = currentMaskedStatus;
  // The reader's own hours, beside the evening's own. This is the number a
  // person plans the evening around, so it sits on the collapsed face rather
  // than behind the chevron — the point of deriving it is lost if it has to be
  // looked for.
  const windowLabel = planWindowLabel(event.planWindow, t);
  const skipsReader = event.planWindow?.calls_me === false;
  // The preview stops at the reserve divider: "if time allows" is the page's
  // detail, not what a singer prepares the evening from.
  const planRows = (event.plan ?? []).filter((row) => !row.is_reserve);
  const firstPiece = planRows.find((row) => row.piece !== null);
  // The tile names the first piece whatever it is, but links it only when its
  // music opens for this reader — an instrumental item, through a singer's
  // seat, would land on "Nie znaleziono utworu". Otherwise the shelf.
  const firstPieceOpens = firstPiece !== undefined && firstPiece.piece_open !== false;
  const rehearsalHref = `/panel/schedule/rehearsal/${String((event.rawObj as { id: string }).id)}`;
  // The lead sheet is the planner's only door to the plan editor, so the
  // button names the plan whenever the server says it is there.
  const leadActionLabel = event.iPlan
    ? t("schedule.rehearsal.lead_action_plan", "Plan próby i obecność")
    : t("schedule.rehearsal.lead_action", "Sprawdź obecność");
  // A conductor sees the rehearsal but isn't cast in it — no participation to
  // RSVP against, so the self-attendance controls are withheld.
  const canRsvp = !!event.participationId;
  // In a preview the RSVP pair stays on screen — the singer has it, and whether
  // they have answered is half the question being asked — but it must not fire:
  // a manager may set anybody's attendance, so this tap would record the
  // singer's absence for real, in their name, from a read-only screen.
  const { isPreview } = useArtistPreview();

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="group relative"
    >
      <GlassCard
        variant="ethereal"
        padding="none"
        isHoverable={false}
        className={cn(
          "overflow-hidden border-l-[3px] transition-all duration-300",
          statusAccent(maskedStatus),
          isExpanded
            ? "ring-1 ring-ethereal-gold/25"
            : "hover:ring-1 hover:ring-ethereal-gold/15",
        )}
      >
        {/* ── main row ─────────────────────────────────────────────── */}
        <div className="relative flex items-stretch rounded-xl">
          {/* stretched click-layer (real <button>, sits under the location
              badge) — toggles the inline detail without nesting controls */}
          <button
            type="button"
            onClick={() => { if (!reportingMode) onToggle(); }}
            aria-expanded={isExpanded}
            aria-label={t("schedule.rehearsal.toggle_detail", "Pokaż szczegóły próby: {{title}}", {
              title: event.title,
            })}
            className="absolute inset-0 z-[1] cursor-pointer rounded-xl focus-ring"
          />
          {/* content column */}
          <div className="flex-1 min-w-0 px-4 py-3.5 flex flex-col justify-center gap-1.5">
            {/* badges row */}
            <div className="flex flex-wrap items-center gap-1.5">
              <Eyebrow
                as="span"
                className="px-2 py-0.5 bg-ethereal-alabaster border border-ethereal-incense/20 rounded shadow-glass-ethereal"
              >
                {t("schedule.rehearsal.badge", "Próba")}
              </Eyebrow>
              {!event.is_mandatory && (
                <Eyebrow
                  as="span"
                  color="incense"
                  className="px-2 py-0.5 bg-ethereal-incense/10 rounded border border-ethereal-incense/20"
                >
                  {t("schedule.rehearsal.optional", "Opcjonalna")}
                </Eyebrow>
              )}
              {/* Tutti is the resting case and says nothing; a sectional names
                  the sections it called, so the reader knows why this evening
                  is theirs. */}
              {event.calledSections && (
                <Eyebrow
                  as="span"
                  color="amethyst"
                  className="px-2 py-0.5 rounded border border-ethereal-amethyst/20 bg-ethereal-amethyst/10"
                >
                  {t("rehearsals.dashboard.sectional_only", "Tylko: {{sections}}", {
                    sections: sectionNamesLabel(event.calledSections, t),
                  })}
                </Eyebrow>
              )}
              {/* "Prowadzisz" is the evening announced as THIS reader's, not
                  the right to take its roll (that is the register below): a
                  leader with two of the week's four sectionals gets the badge
                  on two cards and the register on all four. */}
              {event.iStandInFront && (
                <Eyebrow
                  as="span"
                  color="default"
                  className="flex items-center gap-1 rounded border border-ethereal-gold/25 bg-ethereal-gold/10 px-2 py-0.5"
                >
                  <ClipboardCheck size={11} aria-hidden="true" />
                  {t("schedule.rehearsal.leading_badge", "Prowadzisz")}
                </Eyebrow>
              )}
              {maskedStatus === "PRESENT" && (
                <Eyebrow as="span" color="sage" className="px-2 py-0.5 rounded border flex items-center gap-1 bg-ethereal-sage/10 border-ethereal-sage/20">
                  <CheckCircle2 size={11} aria-hidden="true" />
                  {t("schedule.rehearsal.status_present", "Potwierdzona")}
                </Eyebrow>
              )}
              {maskedStatus === "LATE" && (
                <Eyebrow as="span" color="incense" className="px-2 py-0.5 rounded border flex items-center gap-1 bg-ethereal-incense/10 border-ethereal-incense/20">
                  <Clock size={11} aria-hidden="true" />
                  {t("schedule.rehearsal.status_late", "Spóźnienie")}
                </Eyebrow>
              )}
              {maskedStatus === "ABSENT" && (
                <Eyebrow as="span" color="crimson" className="px-2 py-0.5 rounded border flex items-center gap-1 bg-ethereal-crimson/10 border-ethereal-crimson/20">
                  <XCircle size={11} aria-hidden="true" />
                  {t("schedule.rehearsal.status_absent", "Nieobecność")}
                </Eyebrow>
              )}
            </div>

            {/* title */}
            <Heading
              as="h3"
              size="xl"
              weight="bold"
              color={isExcusedOrLate ? "graphite" : "default"}
              className="line-clamp-2"
            >
              {event.title}
            </Heading>

            {/* meta */}
            <div className="flex flex-wrap items-center gap-3 mt-0.5">
              {/* Start AND end: after the date itself, when they get to leave is
                  the fact a singer plans the evening around — and the one this
                  card could not state at all until rehearsals carried a length. */}
              <DualTimeDisplay
                value={event.date_time}
                endValue={event.ends_at}
                timeZone={tz}
                icon={<Clock size={13} className="text-ethereal-gold" aria-hidden="true" />}
                containerClassName="flex items-center gap-1.5"
                primaryTimeClassName="flex items-center gap-1.5 font-semibold text-ethereal-ink"
              />
              {windowLabel && (
                <span className="flex items-center gap-1.5">
                  <ClipboardCheck
                    size={13}
                    className={
                      skipsReader ? "text-ethereal-incense" : "text-ethereal-gold"
                    }
                    aria-hidden="true"
                  />
                  <Caption
                    color={skipsReader ? "muted" : "default"}
                    className={cn(!skipsReader && "font-semibold tabular-nums")}
                  >
                    {skipsReader
                      ? windowLabel
                      : t(
                          "schedule.rehearsal.plan.my_part_inline",
                          "Twoja część {{window}}",
                          { window: windowLabel },
                        )}
                  </Caption>
                </span>
              )}
              <span className="relative z-[2] flex min-w-0 max-w-full">
                <LocationPreview
                  locationRef={event.location}
                  fallback={t("schedule.rehearsal.no_location", "Brak")}
                  variant="minimal"
                />
              </span>
              {/* Who leads, only when it is somebody else: the conductor is
                  the resting case, and the reader's own evening already
                  carries the badge above. */}
              {event.ledBy && !event.iStandInFront && (
                <span className="flex items-center gap-1.5">
                  <UserCheck size={13} className="text-ethereal-gold" aria-hidden="true" />
                  <Caption color="muted">
                    {t("schedule.rehearsal.led_by", "Prowadzi: {{name}}", {
                      name: event.ledBy.name,
                    })}
                  </Caption>
                </span>
              )}
            </div>
          </div>

          {/* chevron (decorative — stretched button owns the toggle) */}
          <div className="shrink-0 flex items-center pr-4">
            <motion.div
              animate={{ rotate: isExpanded ? 180 : 0 }}
              transition={{ duration: 0.25 }}
              className="rounded-full bg-ethereal-ink/[0.04] p-1.5 text-ethereal-incense/40 transition-colors group-hover:bg-ethereal-gold/10 group-hover:text-ethereal-gold"
            >
              <ChevronDown size={16} aria-hidden="true" />
            </motion.div>
          </div>
        </div>

        {/* ── the register, for whoever is taking this evening ───────────
             Outside the collapsible detail and outside the RSVP block on
             purpose: a stand-in should not have to expand a card to find the
             one thing they came for, and they may also be singing in the
             programme — in which case both this and the RSVP pair belong on
             the same card. Past evenings keep it: correcting the roll call the
             morning after is part of having taken it. */}
        {event.iLead && (
          <div
            inert={isPreview}
            className={cn(
              "border-t border-ethereal-gold/15 bg-ethereal-gold/5 px-4 py-3",
              isPreview && INERT_SURFACE,
            )}
          >
            {/* A jump out of the preview would open the MANAGER's own register
                for this evening under the singer's header — the page is scoped
                to whoever asks for it, never to whoever is being previewed. */}
            {isPreview ? (
              <Button
                variant="secondary"
                size="touch"
                inert
                className={cn("w-full sm:w-auto", INERT_SURFACE)}
              >
                <ClipboardCheck size={14} aria-hidden="true" />
                {leadActionLabel}
              </Button>
            ) : (
              <Button variant="secondary" size="touch" asChild className="w-full sm:w-auto">
                <Link
                  to={`/panel/schedule/lead/${String((event.rawObj as { id: string }).id)}`}
                  className="inline-flex items-center justify-center gap-2"
                >
                  <ClipboardCheck size={14} aria-hidden="true" />
                  {leadActionLabel}
                </Link>
              </Button>
            )}
          </div>
        )}

        {/* ── action buttons — mobile: stacked full-width (no clipping),
             desktop: sidebar inside the expanded panel ─────────────────── */}
        {viewMode === "UPCOMING" && canRsvp && !reportingMode && (
          <div
            inert={isPreview}
            className={cn(
              "flex flex-col gap-2 px-4 pb-4 pt-0 sm:hidden",
              isPreview && INERT_SURFACE,
            )}
          >
            <RehearsalActions
              fullWidth
              maskedStatus={maskedStatus}
              currentMaskedStatus={currentMaskedStatus}
              isSubmitting={isSubmitting}
              onConfirm={handleConfirmPresence}
              onReport={enableReportingMode}
            />
          </div>
        )}

        <AnimatePresence>
          {/* ── absence reporting form ──────────────────────────────── */}
          {reportingMode && (
            <motion.div
              key="report-form"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25 }}
              className="overflow-hidden border-t border-ethereal-crimson/15 bg-ethereal-crimson/5"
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

          {/* ── expanded details ────────────────────────────────────── */}
          {isExpanded && !reportingMode && (
            <motion.div
              key="details"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.28 }}
              className="overflow-hidden border-t border-ethereal-incense/15 bg-ethereal-alabaster/20"
            >
              {/* The evening's own page, first and gold. It leads the
                  expansion rather than trailing the plan box, because what
                  opens first is an empty-state line ("brak planu") on exactly
                  the rehearsals where the page has the most left to say. Past
                  evenings keep it — that is where the singer who missed
                  Wednesday reads what was actually got through — but not under
                  a verb that promises something still to come. */}
              <div className="px-4 pt-4 sm:px-6 sm:pt-6">
                <Button variant="primary" size="sm" asChild className="w-full sm:w-max">
                  <Link to={rehearsalHref} className="inline-flex items-center justify-center gap-2">
                    <ListMusic size={13} aria-hidden="true" />
                    {viewMode === "PAST"
                      ? t("schedule.rehearsal.plan.open_past", "Zobacz przebieg próby")
                      : t("schedule.rehearsal.plan.open", "Otwórz próbę")}
                  </Link>
                </Button>
              </div>

              <div className="p-4 sm:p-6 space-y-4 sm:space-y-0 sm:grid sm:grid-cols-2 sm:gap-6">
                {/* The plan, under its topic line. The topic is named as the
                    topic — it is the evening's headline, not its order — and
                    the empty line speaks only when there is neither. */}
                <div className="flex flex-col gap-2">
                  <Eyebrow as="h4" color="muted" className="flex items-center gap-1.5">
                    <ListMusic size={13} aria-hidden="true" />
                    {t("schedule.rehearsal.plan.title", "Plan próby")}
                  </Eyebrow>
                  <GlassCard variant="light" padding="sm" isHoverable={false} className="flex-1 rounded-2xl">
                    {event.focus && (
                      <>
                        <Eyebrow as="span" color="muted" className="mb-1 flex items-center gap-1.5">
                          <AlignLeft size={12} aria-hidden="true" />
                          {t("schedule.rehearsal.focus_title", "Temat próby")}
                        </Eyebrow>
                        <Text size="base" color="default" className="italic font-serif whitespace-pre-wrap leading-relaxed">
                          {event.focus}
                        </Text>
                      </>
                    )}
                    {!event.focus && planRows.length === 0 && (
                      <Text size="sm" color="muted" className="italic">
                        {t("schedule.rehearsal.details.no_focus", "Brak szczegółowego planu dla tej próby.")}
                      </Text>
                    )}
                    {/* The order itself, not a count of it: "4 punkty" tells a
                        singer nothing they can prepare from, and the first
                        titles tell them whether tonight is theirs. The whole
                        plan, with the notes and the exclusions, is one tap
                        further on — this is the trailer, not the reel. */}
                    {planRows.length > 0 && (
                      <div className={cn(event.focus && "mt-3 border-t border-ethereal-incense/15 pt-3")}>
                        <RehearsalPlanTimeline rows={planRows.slice(0, PLAN_PREVIEW_ROWS)} />
                        {planRows.length > PLAN_PREVIEW_ROWS && (
                          <Caption color="muted" className="mt-2 block">
                            {t(
                              "schedule.rehearsal.plan.more_rows",
                              { count: planRows.length - PLAN_PREVIEW_ROWS },
                            )}
                          </Caption>
                        )}
                      </div>
                    )}
                  </GlassCard>
                  {(event.absences ?? 0) > 0 && (
                    <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-ethereal-crimson/5 border border-ethereal-crimson/20 shadow-glass-ethereal w-max">
                      <UserMinus size={13} className="text-ethereal-crimson" aria-hidden="true" />
                      <Eyebrow as="span" color="crimson">
                        {t("schedule.rehearsal.details.reported_absences", "Zgłoszone nieobecności:")}{" "}
                        {event.absences}
                      </Eyebrow>
                    </div>
                  )}
                </div>

                {/* materials */}
                <div className="flex flex-col gap-2">
                  <Eyebrow as="h4" color="muted" className="flex items-center gap-1.5">
                    <Music size={13} aria-hidden="true" />
                    {t("schedule.rehearsal.details.materials_title", "Twoje Nuty")}
                  </Eyebrow>
                  {/* Peer of the plan box beside it, not a louder rival: the
                      shelf is the secondary destination here, since the page
                      above leads to the same scores in the order they will be
                      rehearsed. An opaque surface next to a translucent one
                      read as the card's main offer. */}
                  <GlassCard
                    variant="light"
                    padding="sm"
                    isHoverable={false}
                    className="flex flex-1 flex-col rounded-2xl"
                    contentClassName="items-center justify-center text-center"
                  >
                    <Text size="sm" weight="bold" color="default" className="mb-1">
                      {t("schedule.rehearsal.details.materials_subtitle", "Przygotuj się do próby")}
                    </Text>
                    {/* When the plan names what is played first, the songbook
                        is not the answer — that piece is. A generic jump to
                        the shelf makes the reader look up what they were just
                        told. */}
                    <Text size="sm" color="muted" className="mb-3 px-4">
                      {firstPiece
                        ? t(
                            "schedule.rehearsal.details.materials_first_piece",
                            "Zaczynacie od: {{title}}",
                            { title: firstPiece.title },
                          )
                        : t("schedule.rehearsal.details.materials_desc", "Pobierz nuty PDF i przećwicz swoje partie z odtwarzaczem.")}
                    </Text>
                    {/* A jump out of the preview would land the manager in
                        their OWN songbook under the singer's header. */}
                    {isPreview ? (
                      <Button variant="secondary" size="sm" inert className={INERT_SURFACE}>
                        {t("schedule.rehearsal.details.materials_button", "Materiały")}
                        <ArrowRight size={13} aria-hidden="true" />
                      </Button>
                    ) : (
                      <Button variant="secondary" size="sm" asChild>
                        <Link
                          to={
                            firstPiece && firstPieceOpens
                              ? piecePagePath(String(event.project_id), String(firstPiece.piece))
                              : "/panel/materials"
                          }
                          className="inline-flex items-center gap-2"
                        >
                          {firstPiece && firstPieceOpens
                            ? t("schedule.rehearsal.details.materials_open_piece", "Otwórz nuty")
                            : t("schedule.rehearsal.details.materials_button", "Materiały")}
                          <ArrowRight size={13} aria-hidden="true" />
                        </Link>
                      </Button>
                    )}
                  </GlassCard>
                </div>
              </div>

              {viewMode === "UPCOMING" && (
                <div className="px-4 sm:px-6 pb-4">
                  <AddToCalendar event={event} tone="light" />
                </div>
              )}

              {/* desktop action buttons inside expanded — hidden on mobile (bottom row handles it) */}
              {viewMode === "UPCOMING" && canRsvp && (
                <div
                  inert={isPreview}
                  className={cn(
                    "hidden sm:flex gap-2 px-6 pb-5 pt-0 justify-end border-t border-ethereal-incense/10",
                    isPreview && INERT_SURFACE,
                  )}
                >
                  <RehearsalActions
                    maskedStatus={maskedStatus}
                    currentMaskedStatus={currentMaskedStatus}
                    isSubmitting={isSubmitting}
                    onConfirm={handleConfirmPresence}
                    onReport={enableReportingMode}
                  />
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </GlassCard>
    </motion.div>
  );
};
