/**
 * @file ManagerDates.tsx
 * @description A manager's Kalendarz → Terminy (`/panel/schedule`): the
 * rehearsals and performances of every project in preparation, dates down the
 * page from the next one (`.ai/04` § Inside the sheet). Two folds stand above
 * the future: the open rolls with their one-tap fill (`OpenRolls`), then the
 * past, where each held evening shows how many of those it called came. Each
 * row heads with its kind (a concert's date on the cover's material, a
 * rehearsal led by what the evening is) and says its exception in its own
 * column: a draft project's `Szkic`, a coming evening's `Bez planu`. A coming
 * evening's `⋯` moves it, adds the next one a week on, or cancels it.
 *
 * The page has no gold. The project filter stands in the head (`?projekt=`),
 * and `Nowa próba` (outline, on the desk) asks for the project first unless
 * the filter has named one; it opens the project's own `NewRehearsalDialog`.
 * @module features/schedule/manager/ManagerDates
 */

import React, { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarHeart, CalendarPlus, ClipboardCheck, History, Plus, SlidersHorizontal } from "lucide-react";

import { NewRehearsalDialog } from "@/features/projects/components/NewRehearsalDialog";
import { getEventMomentPresentation } from "@/features/projects/lib/projectPresentation";
import { projectHubPath, rehearsalPagePath } from "@/features/projects/lib/projectHubRoutes";
import { useNow } from "@/shared/lib/dom/useNow";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/shared/ui/composites/DropdownMenu";
import { FoldLine } from "@/shared/ui/composites/FoldLine";
import { ToolbarButton } from "@/shared/ui/composites/ListToolbar";
import { PageHeader } from "@/shared/ui/composites/PageHeader";
import { SectionLabel } from "@/shared/ui/composites/SectionLabel";
import { SheetLoadError } from "@/shared/ui/composites/SheetLoadError";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { Badge } from "@/shared/ui/primitives/Badge";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { useManagerCalendar } from "../api/managerCalendar.queries";
import { AgendaRow } from "@/shared/ui/composites/AgendaRow";
import { eveningHours, rehearsalHeading } from "../components/RehearsalRow";
import { groupByMonth, type MonthGroup } from "../lib/monthGroups";
import type { CalendarProject } from "../types/managerCalendar.dto";
import { EveningMenu } from "./EveningMenu";
import { OpenRolls } from "./OpenRolls";
import { readManagerDates, type DatesEntry } from "./datesReading";

const PROJECT_PARAM = "projekt";
const dateOfEntry = (entry: DatesEntry): Date => entry.at;

export const ManagerDates = (): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const now = useNow(60_000);
  const { data: calendar, isLoading, isError, refetch } = useManagerCalendar();
  const [searchParams, setSearchParams] = useSearchParams();
  const [rollsOpen, setRollsOpen] = useState(false);
  const [pastOpen, setPastOpen] = useState(false);
  const [filling, setFilling] = useState<ReadonlySet<string>>(new Set());
  const [creatingFor, setCreatingFor] = useState<string | null>(null);

  const projects = calendar?.projects ?? [];
  const requested = searchParams.get(PROJECT_PARAM);
  const projectId = requested && projects.some((project) => project.id === requested) ? requested : null;
  const filtered = projectId ? (projects.find((project) => project.id === projectId) ?? null) : null;

  const view = useMemo(
    () => (calendar ? readManagerDates(calendar, projectId, now.getTime()) : null),
    [calendar, projectId, now],
  );
  const openRolls = (view?.openRolls ?? []).filter((entry) => !filling.has(entry.evening.id));
  const eveningsByProject = useMemo(() => {
    const byProject = new Map<string, string[]>();
    for (const evening of calendar?.evenings ?? []) {
      byProject.set(evening.project, [...(byProject.get(evening.project) ?? []), evening.date_time]);
    }
    return byProject;
  }, [calendar]);

  const chooseProject = (value: string): void => {
    setSearchParams(
      (prev) => {
        if (value) prev.set(PROJECT_PARAM, value);
        else prev.delete(PROJECT_PARAM);
        return prev;
      },
      { replace: true },
    );
  };

  const markFilling = (id: string, on: boolean): void =>
    setFilling((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const allProjects = t("schedule.manager.all_projects", "Wszystkie projekty");
  const filter = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ToolbarButton
          icon={<SlidersHorizontal size={16} aria-hidden="true" />}
          label={filtered?.title ?? allProjects}
          on={filtered !== null}
          className="md:max-w-64"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuRadioGroup value={projectId ?? ""} onValueChange={chooseProject}>
          <DropdownMenuRadioItem value="">{allProjects}</DropdownMenuRadioItem>
          {projects.map((project) => (
            <DropdownMenuRadioItem key={project.id} value={project.id}>
              {project.title}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const newRehearsalLabel = t("schedule.manager.new_rehearsal", "Nowa próba");
  const newRehearsal =
    projects.length === 0 ? null : filtered ? (
      <Button variant="outline" casing="sentence" className="hidden md:inline-flex" onClick={() => setCreatingFor(filtered.id)}>
        {newRehearsalLabel}
      </Button>
    ) : (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" casing="sentence" className="hidden md:inline-flex">
            {newRehearsalLabel}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>{t("schedule.manager.new_rehearsal_for", "Dla projektu")}</DropdownMenuLabel>
          {projects.map((project) => (
            <DropdownMenuItem key={project.id} icon={<Plus size={15} />} onSelect={() => setCreatingFor(project.id)}>
              {project.title}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );

  const subscribeLabel = t("schedule.dashboard.subscribe_ics", "Subskrybuj kalendarz");
  const headActions = (
    <div className="flex items-center gap-2">
      {filter}
      <Button variant="ghost" size="icon" asChild className="h-11 w-11">
        <Link to="/panel/settings/calendar" aria-label={subscribeLabel} title={subscribeLabel}>
          <CalendarPlus size={18} aria-hidden="true" />
        </Link>
      </Button>
      {newRehearsal}
    </div>
  );

  const renderRow = (entry: DatesEntry, isPast: boolean): React.ReactNode => {
    const draft =
      entry.project.status === "DRAFT" ? <Badge variant="neutral">{t("schedule.manager.draft", "Szkic")}</Badge> : null;

    if (entry.kind === "concert") {
      return <ConcertEntry key={entry.id} project={entry.project} draft={draft} />;
    }

    const { evening, project, ordinal } = entry;
    const zone = evening.timezone;
    const { title, byline } = rehearsalHeading(t, i18n.language, evening.focus, project.title, ordinal);
    const hours = eveningHours(
      entry.at,
      evening.end_date_time ? new Date(evening.end_date_time) : null,
      i18n.language,
      zone,
    );
    const place = evening.location?.name ?? null;
    const roll = evening.roll;
    const aside = isPast ? (
      roll && roll.called > 0 ? (
        <Text as="span" size="sm" color="graphite" className="tabular-nums">
          {t("schedule.manager.attended", "obecnych {{attended}} z {{called}}", {
            attended: roll.attended,
            called: roll.called,
          })}
        </Text>
      ) : null
    ) : (
      <>
        {draft}
        {!evening.has_plan && <Badge variant="ink">{t("schedule.manager.no_plan", "Bez planu")}</Badge>}
      </>
    );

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
        aside={aside}
        menu={
          isPast ? null : (
            <EveningMenu
              evening={evening}
              project={project}
              title={title}
              siblings={eveningsByProject.get(project.id) ?? []}
            />
          )
        }
        href={rehearsalPagePath({ projectId: project.id, rehearsalId: evening.id, as: "manager" })}
      />
    );
  };

  const renderMonths = (months: MonthGroup<DatesEntry>[], isPast: boolean): React.ReactNode =>
    months.map((month) => (
      <section key={month.key} className="mt-8 first:mt-6">
        <SectionLabel>{month.label}</SectionLabel>
        <ul className="border-t border-hairline">{month.items.map((entry) => renderRow(entry, isPast))}</ul>
      </section>
    ));

  const upcomingMonths = groupByMonth(view?.upcoming ?? [], dateOfEntry, i18n.language);
  const pastMonths = groupByMonth(view?.past ?? [], dateOfEntry, i18n.language);

  const past = view?.past ?? [];
  const pastRehearsals = past.filter((entry) => entry.kind === "rehearsal").length;
  const pastPerformances = past.length - pastRehearsals;
  const pastParts = [
    pastRehearsals > 0 ? t("schedule.agenda.rehearsals_count", { count: pastRehearsals }) : null,
    pastPerformances > 0 ? t("schedule.agenda.performances_count", { count: pastPerformances }) : null,
  ].filter((part): part is string => part !== null);
  const pastSummary =
    pastParts.length === 2
      ? t("schedule.agenda.past_both", "Minione: {{first}} i {{second}}", { first: pastParts[0], second: pastParts[1] })
      : t("schedule.agenda.past_one", "Minione: {{what}}", { what: pastParts[0] });

  const hasFolds = openRolls.length > 0 || past.length > 0;

  return (
    <PageTransition>
      <div className="relative pb-6 pt-6">
        <PageHeader
          size="compact"
          room="calendar"
          title={t("schedule.dashboard.title_room", "Kalendarz")}
          rightContent={headActions}
        />

        {isLoading ? (
          <EtherealLoader fullHeight={false} message={t("schedule.loading", "Pobieranie grafiku...")} />
        ) : isError || !view ? (
          <SheetLoadError onRetry={() => void refetch()} />
        ) : (
          <div>
            {hasFolds && (
              <div className="divide-y divide-hairline border-y border-hairline">
                {openRolls.length > 0 && (
                  <FoldLine
                    label={t("schedule.manager.rolls.label", "Listy obecności do uzupełnienia")}
                    summary={t("schedule.manager.rolls.summary", "{{count}} list obecności czeka na uzupełnienie", {
                      count: openRolls.length,
                    })}
                    icon={<ClipboardCheck size={16} className="text-ethereal-graphite" />}
                    open={rollsOpen}
                    onToggle={() => setRollsOpen((open) => !open)}
                  >
                    <OpenRolls
                      entries={openRolls}
                      onFilled={(id) => markFilling(id, true)}
                      onRestored={(id) => markFilling(id, false)}
                    />
                  </FoldLine>
                )}
                {past.length > 0 && (
                  <FoldLine
                    label={t("schedule.agenda.past_label", "Minione")}
                    summary={pastSummary}
                    icon={<History size={16} className="text-ethereal-graphite" />}
                    open={pastOpen}
                    onToggle={() => setPastOpen((open) => !open)}
                  >
                    <div className="pb-4">{renderMonths(pastMonths, true)}</div>
                  </FoldLine>
                )}
              </div>
            )}

            {renderMonths(upcomingMonths, false)}

            {view.upcoming.length === 0 && (
              <StatePanel
                icon={<CalendarHeart size={22} aria-hidden="true" />}
                title={t("schedule.manager.empty_title", "Nic przed nami")}
                description={
                  filtered
                    ? t("schedule.manager.empty_project", "Ten projekt nie ma już zaplanowanych terminów.")
                    : t("schedule.manager.empty_all", "Żaden projekt w przygotowaniu nie ma zaplanowanych terminów.")
                }
                className="mt-8"
              />
            )}
          </div>
        )}
      </div>

      {creatingFor && (
        <NewRehearsalDialog projectId={creatingFor} isOpen onClose={() => setCreatingFor(null)} />
      )}
    </PageTransition>
  );
};

interface ConcertEntryProps {
  readonly project: CalendarProject;
  readonly draft: React.ReactNode;
}

/** A performance in Terminy: its date on the cover's material, its title in
 *  the serif; the row opens the project's first page. */
const ConcertEntry = ({ project, draft }: ConcertEntryProps): React.JSX.Element => {
  const { t, i18n } = useTranslation();
  const at = new Date(project.date_time ?? "");
  const zone = project.timezone;
  const timeOf = (value: string | Date): string =>
    formatLocalizedDate(value, { hour: "2-digit", minute: "2-digit" }, i18n.language, zone);
  const moment = getEventMomentPresentation(project.event_kind);
  const momentLabel = t(moment.labelKey, moment.fallbackLabel);
  const downbeat = timeOf(at);
  const call = project.call_time ? t("schedule.agenda.call", "zbiórka {{time}}", { time: timeOf(project.call_time) }) : null;
  const place = project.location?.name ?? null;

  return (
    <AgendaRow
      date={at}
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
      aside={draft}
      menu={null}
      href={projectHubPath(project.id)}
    />
  );
};
