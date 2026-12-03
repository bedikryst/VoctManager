/**
 * @file SingerNextRehearsal.tsx
 * @description A singer's first page of a project, on the desk: the plan of
 * their next rehearsal of it. The day, the hours as the page's title, the
 * venue and how much of the evening is theirs ("Śpiewasz całą próbę", their
 * window, or that the plan does not call their voice), then the plan itself
 * in the reading the rehearsal page uses (`RehearsalPlanTimeline`: clocks,
 * never the conductor's minutes). The rehearsal's own page holds the answer
 * to the call and the rest; the page links there. Last, taking the music
 * offline, since that is done before leaving for the church.
 *
 * On the phone the page follows the project's index on one sheet, so its
 * title steps below the project's (30 px there); on the desk it heads its own
 * page beside the column and takes the page title's size.
 *
 * Inside a member preview the page reads the member's evenings, and its links
 * stay out: they would open the manager's own songbook and calendar.
 * @module features/materials/components/SingerNextRehearsal
 */

import React from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { Button } from "@/shared/ui/primitives/Button";
import { Heading, Text } from "@/shared/ui/primitives/typography";
import { RehearsalPlanTimeline } from "@/features/rehearsals/components/plan/RehearsalPlanTimeline";
import { planWindowLabel } from "@/features/rehearsals/lib/planWindow";

import { useSingerProject } from "../hooks/useSingerProject";
import { materialsPiecePath } from "../lib/materialsViews";
import { rehearsalPagePath } from "@/features/projects/lib/projectHubRoutes";
import { OfflineReadyCard } from "./OfflineReadyCard";

const DAY_MS = 86_400_000;

const PAGE_TITLE_CLASS = "text-[26px] leading-[1.05] lining-nums lg:text-display-md lg:leading-[1.02] cover-wide:text-display-lg";

const daysUntil = (value: string): number => {
  const day = new Date(value);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((day.getTime() - today.getTime()) / DAY_MS);
};

export const SingerNextRehearsal = ({ projectId }: { readonly projectId: string }): React.JSX.Element => {
  const { t } = useTranslation();
  const { isPreview } = useArtistPreview();
  const { next } = useSingerProject(projectId);

  if (!next) {
    return (
      <div className="flex max-w-190 flex-col items-start gap-6">
        <Heading as="h1" size={null} weight="medium" className={`${PAGE_TITLE_CLASS} text-balance`}>
          {t("materials.project.no_rehearsal", "Żadna próba nie czeka teraz w kalendarzu.")}
        </Heading>
        {!isPreview && (
          <Button variant="ghost" casing="sentence" className="-ml-5" asChild>
            <Link to="/panel/schedule">{t("materials.project.open_calendar", "Otwórz kalendarz")}</Link>
          </Button>
        )}
        <OfflineReadyCard />
      </div>
    );
  }

  const { rehearsal } = next;
  const zone = rehearsal.timezone;
  const clock = (value: string): string =>
    formatLocalizedDate(value, { hour: "2-digit", minute: "2-digit" }, undefined, zone);
  const dayLabel = formatLocalizedDate(rehearsal.date_time, { weekday: "long", day: "numeric", month: "long" }, undefined, zone);
  const days = daysUntil(rehearsal.date_time);
  const eyebrow =
    days === 0
      ? t("materials.project.today", "Dziś, {{day}}", { day: dayLabel })
      : days === 1
        ? t("materials.project.tomorrow", "Jutro, {{day}}", { day: dayLabel })
        : dayLabel;
  const title = rehearsal.end_date_time
    ? t("materials.project.rehearsal_hours", "Próba {{start}}–{{end}}", {
        start: clock(rehearsal.date_time),
        end: clock(rehearsal.end_date_time),
      })
    : t("materials.project.rehearsal_at", "Próba o {{start}}", { start: clock(rehearsal.date_time) });

  const plan = rehearsal.plan ?? [];
  const window = rehearsal.my_plan_window ?? null;
  const windowLabel = planWindowLabel(window, t);
  const part =
    window && !window.calls_me
      ? t("materials.project.not_called", "Plan nie przewiduje Twojego głosu.")
      : windowLabel
        ? t("materials.project.my_part", "Śpiewasz {{window}}.", { window: windowLabel })
        : plan.length > 0
          ? t("materials.project.whole", "Śpiewasz całą próbę.")
          : null;
  const place = rehearsal.location?.name ?? null;

  return (
    <div className="flex max-w-190 flex-col">
      <Text as="p" size={null} weight="medium" color="muted" className="mb-3.5 text-meta leading-none">
        {eyebrow}
      </Text>
      <Heading as="h1" size={null} weight="medium" className={`mb-2 ${PAGE_TITLE_CLASS}`}>
        {title}
      </Heading>
      {(place || part) && (
        <Heading as="p" size={null} weight="normal" color="graphite" className="mb-6 text-[22px] italic leading-[1.2] tracking-normal lg:text-[25px]">
          {place}
          {place && part && <br />}
          {part}
        </Heading>
      )}

      {plan.length > 0 ? (
        <RehearsalPlanTimeline
          rows={plan}
          hrefOf={isPreview ? undefined : (row) => (row.piece ? materialsPiecePath(projectId, row.piece) : null)}
        />
      ) : (
        <Text as="p" size="md" color="graphite">
          {t("materials.project.no_plan", "Plan tej próby nie jest jeszcze rozpisany.")}
        </Text>
      )}

      {!isPreview && (
        <div className="mt-7">
          <Button variant="ghost" casing="sentence" className="-ml-5" asChild>
            <Link to={rehearsalPagePath({ projectId, rehearsalId: rehearsal.id, as: "singer" })}>
              {t("materials.project.open_rehearsal", "Otwórz próbę")}
            </Link>
          </Button>
        </div>
      )}

      <div className="mt-8">
        <OfflineReadyCard />
      </div>
    </div>
  );
};
