/**
 * @file EmptyShelf.tsx
 * @description Home when no project is in preparation, and so the first
 * screen anyone sees while the ensemble has no new programme. It keeps a
 * project sheet's geometry, column and page, so the first project to arrive
 * does not shift the layout:
 *
 * - the page: today's date, quiet, then one sentence, "Żaden projekt nie jest
 *   teraz w przygotowaniu.", and under it a manager's gold `Nowy projekt` (the
 *   cover drops its dashed pill meanwhile) or a singer's next date in the
 *   calendar;
 * - the column: the last finished project, lying closed in the cover's
 *   material under a tab reading `Ostatnio zakończony`. A manager's folder
 *   opens it; a singer's says the music went back to the library, since a
 *   finished project takes its music with it.
 *
 * Folder and sentence share one top line at 31 % of the sheet's height. Below
 * 1280 px the folder lies under the sentence.
 * @module features/dashboard/components/EmptyShelf
 */

import React from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";

import { NEW_PROJECT_PATH } from "@/features/projects/lib/projectListScope";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { useIsShellIndexColumn } from "@/shared/lib/dom/useMediaQuery";
import { Button } from "@/shared/ui/primitives/Button";
import { Heading, Text } from "@/shared/ui/primitives/typography";

/** The shared top line: 31 % of the sheet's height, as the mock sets it. */
const TOP_LINE = { paddingTop: "calc(var(--sheet-h) * 0.31)" } as const;

export interface ClosedProject {
  readonly title: string;
  /** The day and the hour, already set for the reader. */
  readonly when: string;
  readonly place: string | null;
  /** A manager's folder opens the project; a singer's has nowhere to go. */
  readonly to: string | null;
}

interface EmptyShelfProps {
  readonly role: "manager" | "singer";
  readonly lastClosed: ClosedProject | null;
  /** A singer's next date anywhere in the calendar, already set. */
  readonly nextDate?: string | null;
}

const Folder = ({ project }: { readonly project: ClosedProject }): React.JSX.Element => {
  const { t } = useTranslation();
  const body = (
    <>
      <Text
        as="span"
        size={null}
        weight="medium"
        color="inherit"
        className="inline-block rounded-t-[10px] bg-folder px-4 pb-1.75 pt-2.25 text-[11px] uppercase leading-none tracking-[0.05em] text-folder-quiet"
      >
        {t("dashboard.empty.last_closed", "Ostatnio zakończony")}
      </Text>
      <span className="block rounded-tab rounded-tl-none bg-folder px-6 pb-5 pt-5.5 text-folder-ink shadow-folio">
        <Heading as="span" size={null} weight="medium" color="inherit" className="mb-2.5 block text-[29px] leading-[1.08] tracking-normal text-balance lining-nums">
          {project.title}
        </Heading>
        <Text as="span" size={null} color="inherit" className="block text-[13.5px] leading-[1.45] text-folder-quiet">
          {project.when}
        </Text>
        {project.place && (
          <Text as="span" size={null} color="inherit" className="block text-[13.5px] leading-[1.45] text-folder-quiet">
            {project.place}
          </Text>
        )}
        <span className="mt-3.5 block border-t border-folder-rule pt-3">
          {project.to ? (
            <Text as="span" size={null} weight="medium" color="inherit" className="text-meta leading-none">
              {t("dashboard.empty.open_archive", "Otwórz w archiwum")}
            </Text>
          ) : (
            <Heading as="span" size={null} weight="normal" color="inherit" className="text-base italic leading-[1.35] tracking-normal">
              {t("dashboard.empty.music_returned", "Nuty wróciły do biblioteki.")}
            </Heading>
          )}
        </span>
      </span>
    </>
  );

  return project.to ? (
    <Link to={project.to} className="block max-w-105 rounded-tab outline-none focus-ring">
      {body}
    </Link>
  ) : (
    <div className="block max-w-105">{body}</div>
  );
};

export const EmptyShelf = ({ role, lastClosed, nextDate = null }: EmptyShelfProps): React.JSX.Element => {
  const { t } = useTranslation();
  const isColumn = useIsShellIndexColumn();
  const today = formatLocalizedDate(new Date(), { weekday: "long", day: "numeric", month: "long" });

  const words = (
    <>
      <Text as="p" size={null} weight="medium" color="muted" className="mb-4.5 text-meta leading-none">
        {today}
      </Text>
      <Heading
        as="h1"
        size={null}
        weight="medium"
        className="mb-6.5 max-w-[12.5em] text-display-sm leading-[1.04] tracking-normal text-balance lg:text-display-lg cover-wide:text-display-xl"
      >
        {t("dashboard.empty.title", "Żaden projekt nie jest teraz w przygotowaniu.")}
      </Heading>
      {role === "manager" ? (
        <Button variant="primary" casing="sentence" asChild>
          <Link to={NEW_PROJECT_PATH} className="inline-flex items-center gap-2.5">
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            {t("dashboard.shell.shelf.new", "Nowy projekt")}
          </Link>
        </Button>
      ) : (
        <Heading as="p" size={null} weight="normal" color="graphite" className="max-w-[32em] text-lg leading-[1.45] tracking-normal lg:text-[21px]">
          {nextDate
            ? t("dashboard.empty.next_date", "Najbliższy termin w kalendarzu: {{when}}.", { when: nextDate })
            : t("dashboard.empty.no_date", "W kalendarzu nie ma teraz żadnego terminu.")}
        </Heading>
      )}
    </>
  );

  if (isColumn) {
    return (
      <div className="grid min-h-(--sheet-h) grid-cols-[22.5rem_minmax(0,1fr)] cover-wide:grid-cols-[25rem_minmax(0,1fr)]">
        <aside className="border-r border-hairline-strong px-7 cover-wide:px-8" style={TOP_LINE}>
          {lastClosed && <Folder project={lastClosed} />}
        </aside>
        <div className="max-w-245 px-13 cover-wide:px-16" style={TOP_LINE}>
          {words}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 px-4.5 pb-10 pt-8.5 sm:px-6 lg:px-11 lg:pt-[calc(var(--sheet-h)*0.31)]">
      <div>{words}</div>
      {lastClosed && <Folder project={lastClosed} />}
    </div>
  );
};
