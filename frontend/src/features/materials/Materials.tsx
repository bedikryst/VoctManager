/**
 * @file Materials.tsx
 * @description A singer's songbook (`/panel/materials`), the whole shelf as a
 * list page (`ListPage`): the title `Śpiewnik`, two tabs that partition the
 * reader's projects, those still to sing and the archive of finished ones
 * (`?widok=archiwum`, the address the cover's `Archiwum` opens), each with its
 * size, then the search and, while anything is left to learn, the quick
 * filter `5 do przećwiczenia`. Each project is a section
 * (`ProjectMaterialGroup`) with its pieces as rows.
 *
 * The artist preview renders the same page as the singer it previews, under
 * its own head, so the title and the filter (which reads the singer's private
 * readiness) are left out there.
 * @module features/materials/Materials
 */

import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import { useLocation, useSearchParams } from "react-router-dom";
import { Music, Search } from "lucide-react";

import { useAuth } from "@/app/providers/AuthProvider";
import { useArtistPreview } from "@/app/providers/ArtistPreviewProvider";
import { useMaterialsData } from "./hooks/useMaterialsData";
import { ProjectMaterialGroup } from "./components/ProjectMaterialGroup";
import { practisedProgram } from "./lib/readiness";
import { materialsViewFromParams, withMaterialsView, type MaterialsView } from "./lib/materialsViews";

import { FilterToggle } from "@/shared/ui/composites/FilterTokens";
import { ListPage } from "@/shared/ui/composites/ListPage";
import { ListToolbar } from "@/shared/ui/composites/ListToolbar";
import { PageHeader } from "@/shared/ui/composites/PageHeader";
import { RouteTabs, type RouteTabItem } from "@/shared/ui/composites/RouteTabs";
import { StatePanel } from "@/shared/ui/composites/StatePanel";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { Input } from "@/shared/ui/primitives/Input";
import type { MaterialsDashboardGroup, MaterialsProgramItem } from "./types/materials.dto";

/**
 * What is left to learn in a project: the music the reader sings, has a
 * readiness to report on, and has not marked as known. A project the reader
 * runs rather than sings has none.
 */
const leftToLearn = (group: MaterialsDashboardGroup): MaterialsProgramItem[] =>
  group.participationId === null
    ? []
    : practisedProgram(group.program).filter(
        (item) => item.piece.my_readiness !== null && item.piece.my_readiness !== "READY",
      );

export const Materials = (): React.JSX.Element => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { isPreview } = useArtistPreview();
  const [searchQuery, setSearchQuery] = useState<string>("");
  // The view lives in the address, so the cover's `Archiwum` opens it.
  const [searchParams] = useSearchParams();
  const { pathname } = useLocation();
  const view = materialsViewFromParams(searchParams);
  const viewHref = (next: MaterialsView): string => {
    const query = withMaterialsView(searchParams, next).toString();
    return query ? `${pathname}?${query}` : pathname;
  };
  const [onlyUnpracticed, setOnlyUnpracticed] = useState<boolean>(false);

  const { isLoading, isError, filteredGroups } = useMaterialsData(searchQuery, !!user);

  const { upcoming, archived } = useMemo(
    () => ({
      upcoming: filteredGroups.filter((g) => g.project.status !== "DONE"),
      // The archive reads back from the concert sung last.
      archived: filteredGroups.filter((g) => g.project.status === "DONE").reverse(),
    }),
    [filteredGroups],
  );

  const unpracticedCount = useMemo(
    () => upcoming.reduce((sum, group) => sum + leftToLearn(group).length, 0),
    [upcoming],
  );
  // The filter switches itself off once nothing is left for it to find.
  const filterOn = onlyUnpracticed && view === "upcoming" && !isPreview && unpracticedCount > 0;

  const displayedGroups = useMemo<MaterialsDashboardGroup[]>(() => {
    const base = view === "upcoming" ? upcoming : archived;
    if (!filterOn) return base;
    return base
      .map((group) => ({ ...group, program: leftToLearn(group) }))
      .filter((group) => group.program.length > 0);
  }, [view, upcoming, archived, filterOn]);

  useEffect(() => {
    if (isError) {
      toast.error(t("materials.dashboard.sync_error_title", "Błąd synchronizacji"), {
        description: t(
          "materials.dashboard.sync_error_desc",
          "Nie udało się załadować materiałów. Odśwież stronę.",
        ),
      });
    }
  }, [isError, t]);

  if (isLoading) {
    return (
      <PageTransition>
        <EtherealLoader message={t("materials.dashboard.syncing", "Synchronizacja biblioteki...")} />
      </PageTransition>
    );
  }

  const tabs: readonly RouteTabItem[] = [
    {
      to: viewHref("upcoming"),
      label: t("materials.dashboard.tab_upcoming", "Nadchodzące"),
      count: upcoming.length,
      active: view === "upcoming",
    },
    {
      to: viewHref("archive"),
      label: t("materials.dashboard.tab_archive", "Archiwum"),
      count: archived.length,
      active: view === "archive",
    },
  ];

  const showFilter = view === "upcoming" && !isPreview && unpracticedCount > 0;

  const empty = searchQuery.trim()
    ? {
        title: t("materials.dashboard.empty_search_title", "Żaden utwór nie pasuje"),
        description: t("materials.dashboard.empty_search_desc", "Zmień wyszukiwanie."),
      }
    : view === "archive"
      ? {
          title: t("materials.dashboard.empty_archive_title", "Archiwum jest puste"),
          description: t(
            "materials.dashboard.empty_archive_desc",
            "Tu trafią materiały z zakończonych już koncertów.",
          ),
        }
      : {
          title: t("materials.dashboard.empty_title", "Brak przypisanych materiałów"),
          description: t(
            "materials.dashboard.empty_desc",
            "W tej chwili nie masz nadchodzących projektów lub dyrygent nie zatwierdził jeszcze żadnego programu.",
          ),
        };

  return (
    <PageTransition className="flex flex-col">
      <ListPage
        header={
          isPreview ? null : (
            <PageHeader size="compact" title={t("materials.dashboard.title", "Śpiewnik")} />
          )
        }
      >
        <RouteTabs items={tabs} ariaLabel={t("materials.dashboard.view_aria", "Widok materiałów")} />

        <ListToolbar
          search={
            <Input
              leftIcon={<Search size={16} aria-hidden="true" />}
              type="search"
              aria-label={t("materials.dashboard.search_placeholder", "Szukaj utworu lub kompozytora…")}
              placeholder={t("materials.dashboard.search_placeholder", "Szukaj utworu lub kompozytora…")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          }
          census={
            showFilter ? (
              <FilterToggle
                label={t("materials.dashboard.filter_unpracticed", "{{count}} do przećwiczenia", {
                  count: unpracticedCount,
                })}
                pressed={filterOn}
                onToggle={() => setOnlyUnpracticed((prev) => !prev)}
              />
            ) : undefined
          }
        />

        {displayedGroups.length > 0 ? (
          <div className="flex flex-col gap-10">
            {displayedGroups.map((group) => (
              <ProjectMaterialGroup key={group.project.id} group={group} />
            ))}
          </div>
        ) : (
          <StatePanel
            variant="inline"
            className="px-5 py-10"
            sign={searchQuery.trim() ? undefined : { kind: "rest" }}
            icon={<Music size={32} aria-hidden="true" />}
            title={empty.title}
            description={empty.description}
          />
        )}
      </ListPage>
    </PageTransition>
  );
};
