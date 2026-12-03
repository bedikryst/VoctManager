/**
 * @file RunnerEvening.tsx
 * @description An evening's page for whoever runs it: a manager, from the
 * project's hub, or a leader the project lent the evening to, from the
 * songbook. One page for both, read from the lead sheet, which answers both
 * readers and states what each may do (`is_manager`, `may_plan`).
 *
 * The page walks the evening (`.ai/04` § Inside the sheet). Under the head,
 * the views `Plan · Obecność`. Before it: "Kto przyjdzie" as the choir system,
 * then the plan; the gold is `Ułóż z programu` while the plan is empty and
 * `Wyślij plan chórowi` while the choir has not had it as it stands. During it
 * (an hour before the start to the end): the system folds into one sentence,
 * the plan rules the point the clock has reached, the gold is `Sprawdź
 * obecność`, and the tuning fork stands in the head on the desk and in the
 * thumb row on a phone. After it: what the roll says, in a sentence, the plan
 * with its ticks, and the debrief; the gold is `Uzupełnij obecność` while the
 * roll has gaps, and `Przenieś niezrobione na <data>` stands under the plan
 * while the server offers a next evening and points to carry. A past evening
 * without a plan says so, and a manager may write down afterwards what was
 * rehearsed, which is what Utwory's minutes count. The debrief is the
 * leader's, written to the conductor; a manager reads it. On the Obecność
 * view the gold is `Wszyscy obecni` (`Pozostali obecni (3)` once anyone is
 * marked), one request that fills the gaps only, keeps reported absences and
 * is undone from its toast.
 *
 * A manager moves a coming evening from its head (its date, hours, room and,
 * with assistants, its leader) and changes whom it calls from `⋯`
 * (`Kto jest wezwany…`); a leader reads its facts. `?widok=obecnosc` opens
 * the page on its roll. The plan editor holds a draft the host guards
 * (`onDirtyChange`).
 * @module features/rehearsals/components/evening/RunnerEvening
 */

import React, { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { CalendarOff, MoreHorizontal } from "lucide-react";

import { useProjectDelegates } from "@/features/projects/api/project.delegates";
import { useUpdateRehearsal } from "@/features/projects/api/project.rehearsal.mutations";
import { CallDialog } from "@/features/projects/components/CallDialog";
import { EVENING_ROLL_VIEW, EVENING_VIEW_PARAM } from "@/features/projects/lib/projectHubRoutes";
import { toastApiError } from "@/shared/api/errors";
import { useIsShellDesk } from "@/shared/lib/dom/useMediaQuery";
import { useNow } from "@/shared/lib/dom/useNow";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { cn } from "@/shared/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { SheetTabs, type SheetTabItem } from "@/shared/ui/composites/SheetTabs";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import type { PitchPipePiece } from "@/shared/ui/instruments/PitchPipe";
import type { Rehearsal } from "@/shared/types";

import { useUpdateLeadSheet } from "../../api/leadSheet.queries";
import { useCarryOverPlan, useMarkPlanItem, useRehearsalPlan } from "../../api/plan.queries";
import { useFillAttendanceGaps, useUndoAttendanceFill } from "../../api/rehearsals.queries";
import { useLeadSheetData } from "../../hooks/useLeadSheetData";
import { isRegisterOpen, type AttendanceTally } from "../../lib/attendanceStats";
import { CHOIR_SECTIONS, censusTotals, eveningCensusOf } from "../../lib/eveningCensus";
import {
  currentPlanRowId,
  eveningDistanceLabel,
  eveningMomentOf,
  eveningOrdinalOf,
} from "../../lib/eveningMoment";
import { RehearsalDebrief } from "../RehearsalDebrief";
import { RehearsalPlanEditor } from "../plan/RehearsalPlanEditor";
import { RehearsalPlanReadView } from "../plan/RehearsalPlanReadView";
import { RehearsalPlanTimeline } from "../plan/RehearsalPlanTimeline";
import { usePlanPublication } from "../plan/usePlanPublication";
import { ComingSystem } from "./ComingSystem";
import { EveningFork } from "./EveningFork";
import { EveningHead, type EveningLeader } from "./EveningHead";
import { RollCall } from "./RollCall";

type EveningView = "PLAN" | "ATTENDANCE";

interface RunnerEveningProps {
  readonly projectId: string;
  readonly rehearsalId: string;
  /** The project's evenings as this reader sees them, for "Próba 1 z 3". */
  readonly evenings: readonly Pick<Rehearsal, "id" | "date_time">[];
  /** The plan editor holds an unsaved draft, which the host guards. */
  readonly onDirtyChange: (isDirty: boolean) => void;
  /** Where the refusal sends a reader the evening is no longer open to. */
  readonly backTo: { readonly to: string; readonly label: string };
}

/** "9 osób obecnych, 1 usprawiedliwienie, 3 osoby bez wpisu." */
const useTallySentence = (): ((stats: AttendanceTally) => string) => {
  const { t } = useTranslation();
  return (stats) => {
    const parts = [
      stats.present > 0 ? t("rehearsals.evening.tally.present", "{{count}} obecnych", { count: stats.present }) : "",
      stats.late > 0 ? t("rehearsals.evening.tally.late", "{{count}} spóźnień", { count: stats.late }) : "",
      stats.excused > 0
        ? t("rehearsals.evening.tally.excused", "{{count}} usprawiedliwień", { count: stats.excused })
        : "",
      stats.absent > 0 ? t("rehearsals.evening.tally.absent", "{{count}} nieobecności", { count: stats.absent }) : "",
      stats.none > 0 ? t("rehearsals.evening.tally.none", "{{count}} bez wpisu", { count: stats.none }) : "",
    ].filter(Boolean);
    const sentence = parts.join(", ");
    return `${sentence.charAt(0).toLocaleUpperCase()}${sentence.slice(1)}.`;
  };
};

export const RunnerEvening = ({
  projectId,
  rehearsalId,
  evenings,
  onDirtyChange,
  backTo,
}: RunnerEveningProps): React.JSX.Element => {
  const { t } = useTranslation();
  const { isLoading, isError, leadSheet, cast, artistMap, attendanceMap, stats } = useLeadSheetData(rehearsalId);

  if (isLoading) {
    return (
      <div className="flex min-h-105 items-center justify-center">
        <EtherealLoader fullHeight={false} />
      </div>
    );
  }

  if (isError || !leadSheet) {
    // One refusal for both halves of the same answer: the evening never
    // existed, or it is no longer this reader's to run. The server does not
    // tell them apart on purpose, and neither does this.
    return (
      <StatePanel
        variant="inline"
        className="py-14"
        icon={<CalendarOff size={22} aria-hidden="true" />}
        title={t("rehearsals.lead.gone.title", "Ta próba nie jest już Twoja")}
        description={t(
          "rehearsals.lead.gone.description",
          "Nie jesteś już asystentem w tym projekcie albo próby już nie ma. Zapytaj menedżera, jeśli to pomyłka.",
        )}
        actions={
          <Button variant="outline" casing="sentence" asChild>
            <Link to={backTo.to}>{backTo.label}</Link>
          </Button>
        }
      />
    );
  }

  return (
    <RunnerSheet
      key={String(leadSheet.rehearsal.id)}
      projectId={projectId}
      rehearsal={leadSheet.rehearsal}
      isManager={leadSheet.is_manager}
      mayPlan={leadSheet.may_plan}
      cast={cast}
      artistMap={artistMap}
      attendanceMap={attendanceMap}
      stats={stats}
      evenings={evenings}
      onDirtyChange={onDirtyChange}
    />
  );
};

interface RunnerSheetProps {
  readonly projectId: string;
  readonly rehearsal: Rehearsal;
  readonly isManager: boolean;
  readonly mayPlan: boolean;
  readonly cast: ReturnType<typeof useLeadSheetData>["cast"];
  readonly artistMap: ReturnType<typeof useLeadSheetData>["artistMap"];
  readonly attendanceMap: ReturnType<typeof useLeadSheetData>["attendanceMap"];
  readonly stats: AttendanceTally;
  readonly evenings: RunnerEveningProps["evenings"];
  readonly onDirtyChange: (isDirty: boolean) => void;
}

const RunnerSheet = ({
  projectId,
  rehearsal,
  isManager,
  mayPlan,
  cast,
  artistMap,
  attendanceMap,
  stats,
  evenings,
  onDirtyChange,
}: RunnerSheetProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const rehearsalId = String(rehearsal.id);
  const nowMs = useNow().getTime();
  const isDesk = useIsShellDesk();
  const tallySentence = useTallySentence();

  const [searchParams] = useSearchParams();
  const [view, setView] = useState<EveningView>(() =>
    searchParams.get(EVENING_VIEW_PARAM) === EVENING_ROLL_VIEW ? "ATTENDANCE" : "PLAN",
  );
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [fillOnOpen, setFillOnOpen] = useState(false);
  const [isForkOpen, setIsForkOpen] = useState(false);
  const [isCallOpen, setIsCallOpen] = useState(false);

  const planQuery = useRehearsalPlan(rehearsalId);
  const publication = usePlanPublication(rehearsal, planQuery.data);
  const markPlanItem = useMarkPlanItem(rehearsalId);
  const carryPlan = useCarryOverPlan(rehearsalId);
  const fillGaps = useFillAttendanceGaps();
  const undoFill = useUndoAttendanceFill();
  const updateSheet = useUpdateLeadSheet(rehearsalId);
  const updateRehearsal = useUpdateRehearsal(projectId);
  const { data: delegates = [] } = useProjectDelegates(projectId, isManager);
  const leaders = useMemo<EveningLeader[]>(
    () =>
      delegates
        .filter((delegate) => delegate.can_take_roll_call)
        .map((delegate) => ({ artistId: delegate.artist, name: delegate.artist_name })),
    [delegates],
  );

  const rows = useMemo(() => planQuery.data?.rows ?? rehearsal.plan ?? [], [planQuery.data?.rows, rehearsal.plan]);
  const carryOffer = planQuery.data?.carry_over ?? null;
  const moment = eveningMomentOf(rehearsal, nowMs);
  const hasStarted = Date.parse(rehearsal.date_time) <= nowMs;
  const currentId = moment === "during" ? currentPlanRowId(rows, rehearsal, nowMs) : null;

  const census = useMemo(() => {
    const invited = rehearsal.invited_participations ?? [];
    const rule = rehearsal.called_sections ?? "";
    const called = invited.length > 0 ? [] : CHOIR_SECTIONS.filter((key) => rule === "" || rule.includes(key));
    return eveningCensusOf(
      cast.map((seat) => ({
        id: String(seat.id),
        name: `${seat.artist_detail.first_name} ${seat.artist_detail.last_name}`,
        status: seat.status,
        voiceType: seat.artist_detail.voice_type ?? seat.artist_voice_type,
        voiceLine: seat.default_voice_line,
      })),
      (participationId) => attendanceMap.get(participationId),
      called,
    );
  }, [cast, attendanceMap, rehearsal.invited_participations, rehearsal.called_sections]);
  const totals = censusTotals(census);

  // The tuning fork's pieces: the plan's pieces with stored pitches, once
  // each, in the plan's order; it opens on the point the clock has reached.
  const forkPieces = useMemo<PitchPipePiece[]>(() => {
    const seen = new Set<string>();
    return rows.flatMap((row) => {
      if (!row.piece || seen.has(row.piece) || row.piece_starting_pitches.length === 0) return [];
      seen.add(row.piece);
      return [{ id: row.piece, title: row.piece_title ?? row.title, pitches: row.piece_starting_pitches }];
    });
  }, [rows]);
  const currentPiece = rows.find((row) => row.id === currentId)?.piece ?? null;
  const forkPlace = moment !== "during" ? "menu" : isDesk ? "head" : "thumb";

  const ordinal = eveningOrdinalOf(rehearsalId, evenings);
  const when =
    eveningDistanceLabel(rehearsal, nowMs, i18n.language) ?? t("rehearsals.evening.under_way", "trwa");
  const over = ordinal
    ? t("rehearsals.evening.over", "Próba {{n}} z {{of}}, {{when}}", { n: ordinal.n, of: ordinal.of, when })
    : `${when.charAt(0).toLocaleUpperCase(i18n.language)}${when.slice(1)}`;

  const markAllPresent = async (): Promise<void> => {
    const gaps = cast.flatMap((seat) => (attendanceMap.get(String(seat.id)) ? [] : [String(seat.id)]));
    if (gaps.length === 0) return;
    const toastId = `evening-fill:${rehearsalId}`;
    try {
      const written = await fillGaps.mutateAsync({ rehearsalId, gaps });
      const ids = written.map((row) => String(row.id));
      toast.success(t("rehearsals.evening.filled", "Wpisano jako obecnych: {{count}}.", { count: ids.length }), {
        id: toastId,
        action: {
          label: t("common.actions.undo", "Cofnij"),
          onClick: () => {
            undoFill.mutate(
              { rehearsalId, ids },
              {
                onError: (error) =>
                  toastApiError(error, t, {
                    fallbackDescription: t("rehearsals.evening.undo_error", "Nie udało się cofnąć wpisu."),
                  }),
              },
            );
          },
        },
      });
    } catch (error) {
      toastApiError(error, t, {
        id: toastId,
        fallbackDescription: t("rehearsals.toast.bulk_error_desc", "Nie udało się zapisać masowej obecności."),
      });
    }
  };

  const carryOver = async (): Promise<void> => {
    try {
      const carried = await carryPlan.mutateAsync();
      toast.success(
        t("rehearsals.evening.carried", "Na plan próby {{date}} trafiło punktów: {{count}}.", {
          count: carried.carried,
          date: formatLocalizedDate(carried.date_time, { day: "numeric", month: "long" }, i18n.language, carried.timezone),
        }),
      );
    } catch (error) {
      toastApiError(error, t, {
        fallbackDescription: t("rehearsals.evening.carry_error", "Nie udało się przenieść punktów planu."),
      });
    }
  };

  const openEditor = (fill: boolean): void => {
    setFillOnOpen(fill);
    setIsEditorOpen(true);
  };

  const canCall = isManager && moment === "before";

  // The gold walks the evening; at most one, and only while the state asks.
  const gold = ((): { readonly label: string; readonly run: () => void; readonly busy?: boolean } | null => {
    if (view === "ATTENDANCE") {
      if (stats.none === 0 || !isRegisterOpen(rehearsal.date_time, nowMs)) return null;
      return {
        label:
          stats.marked === 0
            ? t("rehearsals.evening.gold.all_present", "Wszyscy obecni")
            : t("rehearsals.evening.gold.rest_present", "Pozostali obecni ({{count}})", { count: stats.none }),
        run: () => void markAllPresent(),
        busy: fillGaps.isPending,
      };
    }
    if (isEditorOpen) return null;
    if (moment === "before") {
      if (!mayPlan) return null;
      if (rows.length === 0) {
        return { label: t("rehearsals.evening.gold.from_program", "Ułóż z programu"), run: () => openEditor(true) };
      }
      if (!publication.canSend) return null;
      return {
        label: publication.isPublished
          ? t("rehearsals.evening.gold.send_changes", "Wyślij zmiany chórowi")
          : t("rehearsals.evening.gold.send", "Wyślij plan chórowi"),
        run: () => void publication.send(),
        busy: publication.isSending,
      };
    }
    if (moment === "during") {
      return { label: t("rehearsals.evening.gold.check", "Sprawdź obecność"), run: () => setView("ATTENDANCE") };
    }
    if (stats.none === 0) return null;
    return { label: t("rehearsals.evening.gold.complete", "Uzupełnij obecność"), run: () => setView("ATTENDANCE") };
  })();

  const acts = (
    <>
      {gold && (
        <Button
          variant="primary"
          casing="sentence"
          className="h-11 flex-1 md:h-10 md:flex-none md:py-0"
          onClick={gold.run}
          isLoading={gold.busy}
          disabled={gold.busy}
        >
          {gold.label}
        </Button>
      )}
      {(forkPlace === "menu" || canCall) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="icon" size="icon" aria-label={t("rehearsals.evening.more", "Więcej")}>
              <MoreHorizontal size={16} aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {canCall && (
              <DropdownMenuItem onSelect={() => setIsCallOpen(true)}>
                {t("projects.rehearsals.call.menu", "Kto jest wezwany…")}
              </DropdownMenuItem>
            )}
            {forkPlace === "menu" && (
              <DropdownMenuItem onSelect={() => setIsForkOpen(true)}>
                {t("rehearsals.evening.fork", "Kamerton")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );

  const views: SheetTabItem<EveningView>[] = [
    { id: "PLAN", label: t("rehearsals.evening.plan", "Plan") },
    { id: "ATTENDANCE", label: t("rehearsals.evening.attendance", "Obecność") },
  ];

  const markPlan = (itemId: string, done: boolean): Promise<unknown> => markPlanItem.mutateAsync({ itemId, done });
  const saveFocus = (focus: string): Promise<unknown> => updateSheet.mutateAsync({ focus });
  const saveDebrief = (debrief: string): Promise<unknown> => updateSheet.mutateAsync({ debrief });

  const plan = mayPlan ? (
    isEditorOpen ? (
      <RehearsalPlanEditor
        rehearsal={rehearsal}
        access={isManager ? "manager" : "planner"}
        onDirtyChange={onDirtyChange}
        onClose={() => setIsEditorOpen(false)}
        fillProgramOnOpen={fillOnOpen}
      />
    ) : (
      <RehearsalPlanReadView
        rehearsal={rehearsal}
        size={isManager ? "default" : "stand"}
        isOver={moment === "after"}
        // After the evening an empty plan is written up by a manager only:
        // the record of what was rehearsed, which Utwory's minutes count.
        onEdit={moment === "after" && rows.length === 0 && !isManager ? undefined : () => openEditor(false)}
        onMarkItem={hasStarted ? markPlan : undefined}
        currentId={currentId}
      />
    )
  ) : (
    <section>
      <SectionLabel>{t("rehearsals.evening.plan", "Plan")}</SectionLabel>
      {rows.length > 0 ? (
        <RehearsalPlanTimeline
          rows={rows}
          size="stand"
          onMark={hasStarted ? markPlan : undefined}
          currentId={currentId}
          className="pt-2"
        />
      ) : (
        <Text size="sm" color="muted" className="italic">
          {moment === "after"
            ? t("rehearsals.evening.plan_none", "Ta próba nie miała planu.")
            : t("rehearsals.evening.plan_empty", "Plan tej próby nie został jeszcze ułożony.")}
        </Text>
      )}
    </section>
  );

  const openRoll = (
    <button
      type="button"
      onClick={() => setView("ATTENDANCE")}
      className="ml-1.5 rounded-chip text-ethereal-ink underline decoration-hairline-strong underline-offset-4 focus-ring"
    >
      {t("rehearsals.evening.open_roll", "Otwórz listę")}
    </button>
  );

  return (
    <div className={cn("flex flex-col", forkPlace === "thumb" && "pb-16")}>
      <EveningHead
        rehearsal={rehearsal}
        over={over}
        canMove={isManager && moment === "before"}
        onMove={(patch) => updateRehearsal.mutate({ id: rehearsalId, data: patch })}
        leaders={leaders}
        onSaveFocus={saveFocus}
        acts={
          <EveningFork
            isOpen={isForkOpen}
            onOpenChange={setIsForkOpen}
            place={forkPlace}
            acts={acts}
            actsClassName="flex shrink-0 items-center gap-2"
            pieces={forkPieces}
            initialPieceId={currentPiece}
          />
        }
      />

      <SheetTabs
        items={views}
        value={view}
        onChange={setView}
        ariaLabel={t("rehearsals.evening.views", "Plan albo obecność")}
        className="mb-6"
      />

      {/* Hidden, never unmounted, while the roll is shown: an open editor may
          hold a draft, and the switch is not a way to lose it. */}
      <div hidden={view !== "PLAN"}>
        {moment === "before" ? (
          cast.length > 0 && (
            <section>
              <SectionLabel
                count={t("rehearsals.evening.coming.total", "{{expected}} z {{called}} wezwanych", totals)}
              >
                {t("rehearsals.evening.coming.title", "Kto przyjdzie")}
              </SectionLabel>
              <ComingSystem census={census} />
            </section>
          )
        ) : (
          cast.length > 0 && (
          <Text as="p" size="md" color="graphite" className="mb-8 max-w-205">
            {moment === "during" && stats.marked === 0
              ? t(
                  "rehearsals.evening.during_unchecked",
                  "{{expected}} z {{called}} wezwanych miało przyjść; lista jeszcze niesprawdzona.",
                  totals,
                )
              : tallySentence(stats)}
            {stats.none > 0 && openRoll}
          </Text>
          )
        )}

        {plan}

        {moment === "after" && carryOffer && (
          <div className="mt-6 flex flex-col items-start gap-2 md:flex-row md:items-center md:gap-4">
            <Button
              variant="outline"
              casing="sentence"
              className="shrink-0"
              onClick={() => void carryOver()}
              isLoading={carryPlan.isPending}
              disabled={carryPlan.isPending}
            >
              {t("rehearsals.evening.carry", "Przenieś niezrobione na {{date}}", {
                date: formatLocalizedDate(
                  carryOffer.date_time,
                  { day: "numeric", month: "long" },
                  i18n.language,
                  carryOffer.timezone,
                ),
              })}
            </Button>
            <Text as="p" size="sm" color="muted">
              {t("rehearsals.evening.carry_hint", "{{titles}} trafią na koniec planu tej próby.", {
                count: carryOffer.titles.length,
                titles: new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(carryOffer.titles),
              })}
            </Text>
          </div>
        )}

        {moment !== "before" && (
          <div className="mt-10">
            <RehearsalDebrief rehearsal={rehearsal} onSave={isManager ? undefined : saveDebrief} />
          </div>
        )}
      </div>

      <div hidden={view !== "ATTENDANCE"}>
        <RollCall
          rehearsal={rehearsal}
          cast={cast}
          artistMap={artistMap}
          attendanceMap={attendanceMap}
          stats={stats}
          allowSpan={isManager}
        />
      </div>

      {isCallOpen && (
        <CallDialog
          projectId={projectId}
          evening={{ ...rehearsal, id: rehearsalId }}
          description={over}
          isOpen
          onClose={() => setIsCallOpen(false)}
        />
      )}
    </div>
  );
};
