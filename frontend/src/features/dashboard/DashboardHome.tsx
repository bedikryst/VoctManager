/**
 * @file DashboardHome.tsx
 * @description The panel's home, `/panel`, which is not a page of its own:
 * it resolves to the project in preparation whose next event comes soonest
 * (`useManagerHome`, `useSingerHome`) and replaces the address with that
 * project's first page, so the address names the project. A manager lands on
 * the hub, a singer on their project page. The scores' front door, `/panel/nuty`
 * (the PWA's `Nuty` shortcut), resolves the same way to that project's score
 * stand. With nothing in preparation it
 * lays out the empty shelf (`EmptyShelf`). When the reads it resolves from
 * fail, it says so and offers to ask again (`SheetLoadError`).
 *
 * A singer's one-time welcome is held here, on home, before anything
 * resolves: it greets them by name over the panel, and home is where it is
 * owed (`useFirstRunTakeover`). Home resolves once the welcome is done.
 * @module features/dashboard/DashboardHome
 */

import React from "react";
import { Navigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useAuth } from "@/app/providers/AuthProvider";
import type { AuthUser } from "@/shared/auth/auth.types";
import { isArtist, isManager } from "@/shared/auth/rbac";
import { formatLocalizedDate } from "@/shared/lib/time/intl";
import { SheetLoadError } from "@/shared/ui/composites/SheetLoadError";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { artistKeys } from "@/features/artists/api/artist.queries";
import { ArtistService } from "@/features/artists/api/artist.service";
import { projectHubPath, projectScorePath } from "@/features/projects/lib/projectHubRoutes";
import { getLocationLabel } from "@/features/projects/lib/projectPresentation";
import { useSingerHome } from "@/features/materials/hooks/useSingerProject";
import { materialsProjectPath } from "@/features/materials/lib/materialsViews";
import type { ScheduleDashboardItem } from "@/features/schedule/types/schedule.dto";

import { EmptyShelf } from "./components/EmptyShelf";
import { WelcomeMoment } from "./components/WelcomeMoment";
import { useFirstRunTakeover } from "./hooks/useFirstRunTakeover";
import { useManagerHome } from "./hooks/useManagerHome";

const PROFILE_STALE_TIME = 1000 * 60 * 5;

const HomeLoader = (): React.JSX.Element => (
  <div className="flex min-h-(--sheet-h) items-center justify-center">
    <EtherealLoader fullHeight={false} />
  </div>
);

/** "wtorek, 1 grudnia, 18:00" in the event's own zone. */
const whenOf = (value: string, timeZone?: string): string =>
  `${formatLocalizedDate(value, { weekday: "long", day: "numeric", month: "long" }, undefined, timeZone)}, ${formatLocalizedDate(
    value,
    { hour: "2-digit", minute: "2-digit" },
    undefined,
    timeZone,
  )}`;

const nextDateOf = (item: ScheduleDashboardItem | null): string | null => {
  if (!item) return null;
  if (item.type === "REHEARSAL") return whenOf(item.rehearsal.date_time, item.rehearsal.timezone);
  return whenOf(item.project.date_time, item.project.timezone);
};

/** Home opens its project's first page; the scores' front door, its score stand. */
type HomeOpens = "page" | "stand";

const ManagerHome = ({ opens }: { readonly opens: HomeOpens }): React.JSX.Element => {
  const home = useManagerHome(true);

  if (home.isError) return <SheetLoadError onRetry={home.retry} />;
  if (!home.isLoaded) return <HomeLoader />;
  if (home.projectId) {
    const to =
      opens === "stand"
        ? projectScorePath({ projectId: home.projectId, as: "manager" })
        : projectHubPath(home.projectId);
    return <Navigate to={to} replace />;
  }

  const closed = home.lastClosed;
  return (
    <PageTransition className="flex min-h-full flex-col">
      <EmptyShelf
        role="manager"
        lastClosed={
          closed
            ? {
                title: closed.title,
                when: whenOf(closed.date_time, closed.timezone),
                place: getLocationLabel(closed.location),
                to: projectHubPath(closed.id),
              }
            : null
        }
      />
    </PageTransition>
  );
};

/** The singer's name as the welcome says it: the vocative in Polish. */
const useWelcomeName = (user: AuthUser | null): string => {
  const { t } = useTranslation();
  const artistId = user?.artist_profile_id ?? null;
  const { data: profile } = useQuery({
    queryKey: artistKeys.artists.details(artistId ?? "anonymous"),
    queryFn: () => ArtistService.getById(String(artistId)),
    enabled: artistId !== null,
    staleTime: PROFILE_STALE_TIME,
  });
  if (user?.profile?.language === "pl" && profile?.first_name_vocative) return profile.first_name_vocative;
  return user?.first_name || t("common.artist_generic", "Artysty");
};

const SingerHome = ({
  user,
  opens,
}: {
  readonly user: AuthUser | null;
  readonly opens: HomeOpens;
}): React.JSX.Element => {
  const takeover = useFirstRunTakeover();
  const home = useSingerHome(isArtist(user));
  const name = useWelcomeName(user);

  if (takeover === "welcome") return <WelcomeMoment name={name} />;
  if (home.isError) return <SheetLoadError onRetry={home.retry} />;
  if (!home.isLoaded) return <HomeLoader />;
  if (home.projectId) {
    const to =
      opens === "stand"
        ? projectScorePath({ projectId: home.projectId, as: "singer" })
        : materialsProjectPath(home.projectId);
    return <Navigate to={to} replace />;
  }

  const closed = home.lastClosed;
  return (
    <PageTransition className="flex min-h-full flex-col">
      <EmptyShelf
        role="singer"
        lastClosed={
          closed
            ? {
                title: closed.project.title,
                when: whenOf(closed.project.date_time, closed.project.location?.timezone),
                place: closed.project.location?.name ?? null,
                to: null,
              }
            : null
        }
        nextDate={nextDateOf(home.nextInCalendar)}
      />
    </PageTransition>
  );
};

export default function DashboardHome({ opens = "page" }: { readonly opens?: HomeOpens }): React.JSX.Element {
  const { user, isLoading } = useAuth();

  if (isLoading) return <HomeLoader />;
  return isManager(user) ? <ManagerHome opens={opens} /> : <SingerHome user={user} opens={opens} />;
}
