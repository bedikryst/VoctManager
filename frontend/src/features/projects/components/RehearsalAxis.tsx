/**
 * @file RehearsalAxis.tsx
 * @description Próby → Terminy: the project's evenings on their way to the
 * concert, in Kalendarz's row (`AgendaRow`, `.ai/04` § Inside the sheet) with
 * the months as section labels. The concert closes the axis on the cover's
 * material and opens Szczegóły → Plan dnia, the day the axis leads to.
 *
 * A rehearsal heads with what the evening is (its topic, else "Próba 3 z 5");
 * its byline holds the exceptions only (`tylko tenory i basy`,
 * `nieobowiązkowa`, `prowadzi Anna Nowak`), since tutti and the conductor are
 * the resting state. The exception column says what a conductor plans around:
 * on a coming evening `Bez planu` or `Plan niewysłany` and the absences
 * reported ahead; on a past one how many of those it called came, and the
 * seats nobody entered. A coming evening's `⋯` is `EveningMenu`, as in
 * Kalendarz.
 *
 * The past stays open above the future while it fits: up to three evenings.
 * Beyond that the last two stay open and the older fold into one line, so the
 * next evening is on the first screen however long the project has run.
 * Figures are read on the client from the project's caches, the same
 * definitions as the evening's page (`resolveInvited`, `tallyAttendance`).
 * @module features/projects/components/RehearsalAxis
 */

import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { History } from "lucide-react";

import { EveningMenu } from "@/features/schedule/manager/EveningMenu";
import { eveningHours } from "@/features/schedule/components/RehearsalRow";
import { groupByMonth } from "@/features/schedule/lib/monthGroups";
import { buildAttendanceIndex, resolveInvited, tallyAttendance } from "@/features/rehearsals/lib/attendanceStats";
import { eveningFacts } from "@/features/rehearsals/lib/eveningFacts";
import { eveningMomentOf } from "@/features/rehearsals/lib/eveningMoment";
import { useNow } from "@/shared/lib/dom/useNow";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { AgendaRow } from "@/shared/ui/composites/AgendaRow";
import { FoldLine } from "@/shared/ui/composites/FoldLine";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Text } from "@/shared/ui/primitives/typography";
import type { Project, Rehearsal } from "@/shared/types";

import { useProjectAttendances, useProjectParticipations, useProjectRehearsals } from "../api/project.queries";
import { getEventMomentPresentation } from "../lib/projectPresentation";
import { projectHubPath, rehearsalPagePath } from "../lib/projectHubRoutes";

/** A performance has no stated end; it is past once four hours have gone, as in Kalendarz. */
const PERFORMANCE_GRACE_MS = 4 * 60 * 60 * 1000;
/** The past stays open up to this many evenings; beyond it the older fold. */
const OPEN_PAST_LIMIT = 3;
/** How many of the latest past evenings stay open once the older fold. */
const OPEN_PAST_KEPT = 2;

type AxisEntry =
  | {
      readonly kind: "rehearsal";
      readonly id: string;
      readonly at: Date;
      readonly rehearsal: Rehearsal;
      readonly ordinal: { readonly n: number; readonly of: number };
      readonly isOver: boolean;
    }
  | { readonly kind: "concert"; readonly id: string; readonly at: Date; readonly isOver: boolean };

/** Whether the choir has the plan as it stands. */
const planIsUnsent = (rehearsal: Rehearsal): boolean => {
  if (!rehearsal.plan_announced_at) return true;
  const changed = rehearsal.plan_changed_at ? Date.parse(rehearsal.plan_changed_at) : 0;
  return changed > Date.parse(rehearsal.plan_announced_at);
};

export const RehearsalAxis = ({ project }: { readonly project: Project }): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const projectId = String(project.id);
  const nowMs = useNow(60_000).getTime();
  const [olderOpen, setOlderOpen] = useState(false);

  const { data: rehearsals } = useProjectRehearsals(projectId);
  const { data: participations } = useProjectParticipations(projectId);
  const { data: attendances } = useProjectAttendances(projectId);

  const evenings = useMemo(
    () =>
      rehearsals
        .filter((rehearsal) => String(rehearsal.project) === projectId)
        .sort((left, right) => left.date_time.localeCompare(right.date_time)),
    [rehearsals, projectId],
  );
  const seats = useMemo(
    () => participations.filter((seat) => String(seat.project) === projectId && seat.status !== "DEC"),
    [participations, projectId],
  );
  const attendanceIndex = useMemo(() => buildAttendanceIndex(attendances), [attendances]);
  const siblings = useMemo(() => evenings.map((evening) => evening.date_time), [evenings]);

  const entries = useMemo<AxisEntry[]>(() => {
    const list: AxisEntry[] = evenings.map((rehearsal, index) => ({
      kind: "rehearsal",
      id: `REH-${rehearsal.id}`,
      at: new Date(rehearsal.date_time),
      rehearsal,
      ordinal: { n: index + 1, of: evenings.length },
      isOver: eveningMomentOf(rehearsal, nowMs) === "after",
    }));
    const concertAt = project.date_time ? new Date(project.date_time) : null;
    if (concertAt && !Number.isNaN(concertAt.getTime())) {
      list.push({
        kind: "concert",
        id: `PROJ-${project.id}`,
        at: concertAt,
        isOver: nowMs > concertAt.getTime() + PERFORMANCE_GRACE_MS,
      });
    }
    return list.sort((left, right) => left.at.getTime() - right.at.getTime());
  }, [evenings, project.date_time, project.id, nowMs]);

  const past = entries.filter((entry) => entry.isOver);
  const coming = entries.filter((entry) => !entry.isOver);
  const folded = past.length > OPEN_PAST_LIMIT ? past.slice(0, past.length - OPEN_PAST_KEPT) : [];
  const shown = [...past.slice(folded.length), ...coming];

  const tallyOf = (rehearsal: Rehearsal) =>
    tallyAttendance(resolveInvited(rehearsal, seats), (participationId) =>
      attendanceIndex.get(String(rehearsal.id))?.get(participationId),
    );

  const pastAside = (rehearsal: Rehearsal): React.ReactNode => {
    const tally = tallyOf(rehearsal);
    if (tally.total === 0) return null;
    return (
      <>
        {tally.marked > 0 && (
          <Text as="span" size="sm" color="graphite" className="tabular-nums">
            {t("schedule.manager.attended", "obecnych {{attended}} z {{called}}", {
              attended: tally.present + tally.late,
              called: tally.total,
            })}
          </Text>
        )}
        {tally.none > 0 && (
          <Text as="span" size="sm" color="muted" className="tabular-nums">
            {t("projects.rehearsals.axis.gaps", "{{count}} bez wpisu", { count: tally.none })}
          </Text>
        )}
      </>
    );
  };

  const comingAside = (rehearsal: Rehearsal): React.ReactNode => {
    const reported = resolveInvited(rehearsal, seats).filter((seat) => {
      const status = attendanceIndex.get(String(rehearsal.id))?.get(String(seat.id))?.status;
      return status === "ABSENT" || status === "EXCUSED";
    }).length;
    const rows = rehearsal.plan ?? [];
    return (
      <>
        {rows.length === 0 ? (
          <Badge variant="ink">{t("schedule.manager.no_plan", "Bez planu")}</Badge>
        ) : (
          planIsUnsent(rehearsal) && (
            <Badge variant="neutral">{t("projects.rehearsals.axis.unsent", "Plan niewysłany")}</Badge>
          )
        )}
        {reported > 0 && (
          <Text as="span" size="sm" color="graphite" className="tabular-nums">
            {t("projects.rehearsals.axis.away", "{{count}} nie przyjdzie", { count: reported })}
          </Text>
        )}
      </>
    );
  };

  const renderRehearsal = (entry: Extract<AxisEntry, { kind: "rehearsal" }>): React.ReactNode => {
    const { rehearsal, ordinal } = entry;
    const zone = rehearsal.timezone;
    const ordinalLabel = t("schedule.agenda.rehearsal_of", "Próba {{n}} z {{of}}", ordinal);
    const topic = rehearsal.focus?.trim() ?? "";
    const title = topic || ordinalLabel;
    const byline = [
      topic ? ordinalLabel.toLocaleLowerCase(language) : null,
      ...eveningFacts(rehearsal, t, language, { withTutti: false }),
    ]
      .filter((part): part is string => part !== null)
      .join(", ");
    const hours = eveningHours(
      entry.at,
      rehearsal.end_date_time ? new Date(rehearsal.end_date_time) : null,
      language,
      zone,
    );
    const place = rehearsal.location?.name ?? null;
    const isComing = eveningMomentOf(rehearsal, nowMs) === "before";

    return (
      <AgendaRow
        key={entry.id}
        date={entry.at}
        timeZone={zone}
        kind="rehearsal"
        title={title}
        time={hours}
        byline={byline}
        bylinePhone={[byline, hours, place].filter(Boolean).join(", ")}
        place={place}
        aside={entry.isOver ? pastAside(rehearsal) : comingAside(rehearsal)}
        menu={
          isComing ? (
            <EveningMenu
              evening={{ ...rehearsal, id: String(rehearsal.id) }}
              project={{ id: projectId, title: project.title, date_time: project.date_time }}
              title={title}
              siblings={siblings}
            />
          ) : null
        }
        href={rehearsalPagePath({ projectId, rehearsalId: rehearsal.id, as: "manager" })}
      />
    );
  };

  const renderConcert = (entry: Extract<AxisEntry, { kind: "concert" }>): React.ReactNode => {
    const zone = project.timezone;
    const timeOf = (value: string | Date): string =>
      formatLocalizedDate(value, { hour: "2-digit", minute: "2-digit" }, language, zone);
    const moment = getEventMomentPresentation(project.event_kind);
    const momentLabel = t(moment.labelKey, moment.fallbackLabel);
    const downbeat = timeOf(entry.at);
    const call = project.call_time ? t("schedule.agenda.call", "zbiórka {{time}}", { time: timeOf(project.call_time) }) : null;
    const place = project.location?.name ?? null;
    return (
      <AgendaRow
        key={entry.id}
        date={entry.at}
        timeZone={zone}
        kind="concert"
        title={project.title}
        time={downbeat}
        byline={[momentLabel, call].filter(Boolean).join(", ")}
        bylinePhone={[
          t("schedule.agenda.moment_at", "{{moment}} o {{time}}", { moment: momentLabel, time: downbeat }),
          call,
          place,
        ]
          .filter(Boolean)
          .join(", ")}
        place={place}
        aside={null}
        menu={null}
        href={projectHubPath(projectId, "day-plan")}
      />
    );
  };

  const renderMonths = (list: readonly AxisEntry[]): React.ReactNode =>
    groupByMonth(list, (entry) => entry.at, language).map((month) => (
      <section key={month.key} className="mt-8 first:mt-2">
        <SectionLabel>{month.label}</SectionLabel>
        <ul className="border-t border-hairline">
          {month.items.map((entry) => (entry.kind === "concert" ? renderConcert(entry) : renderRehearsal(entry)))}
        </ul>
      </section>
    ));

  const foldedRehearsals = folded.filter(
    (entry): entry is Extract<AxisEntry, { kind: "rehearsal" }> => entry.kind === "rehearsal",
  );
  const foldedGaps = foldedRehearsals.filter((entry) => tallyOf(entry.rehearsal).none > 0).length;
  const foldedSummary = [
    t("projects.rehearsals.axis.earlier", "Wcześniej: {{rehearsals}}", {
      rehearsals: t("schedule.agenda.rehearsals_count", { count: foldedRehearsals.length }),
    }),
    foldedGaps > 0
      ? t("projects.rehearsals.axis.earlier_gaps", "{{count}} z lukami w obecności", { count: foldedGaps })
      : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div>
      {evenings.length === 0 && (
        <Text as="p" size="md" color="graphite" className="mb-2">
          {t("projects.rehearsals.axis.empty", "Projekt nie ma jeszcze prób.")}
        </Text>
      )}
      {folded.length > 0 && (
        <div className="border-y border-hairline">
          <FoldLine
            label={t("projects.rehearsals.axis.earlier_label", "Wcześniejsze próby")}
            summary={foldedSummary}
            icon={<History size={16} className="text-ethereal-graphite" />}
            open={olderOpen}
            onToggle={() => setOlderOpen((open) => !open)}
          >
            <div className="pb-4">{renderMonths(folded)}</div>
          </FoldLine>
        </div>
      )}
      {renderMonths(shown)}
    </div>
  );
};
