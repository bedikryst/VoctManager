/**
 * @file ProjectTabs.tsx
 * @description The project hub's two tab rows, both `RouteTabs` underline, so
 * every place in the hub has an address. `ProjectTabs` heads the hub's sheet
 * with its seven sections: Przegląd, Szczegóły, Program, Obsada, Próby, Ekipa,
 * Budżet. `ProjectSectionViews` is the second row inside a section that holds
 * views of its own: Program (Utwory, Partytura), Obsada (Osoby, Divisi) and
 * Próby (Oś, Utwory, Frekwencja). Budżet draws its own second row
 * (`BudgetTabs`). The section row is where in the project the reader is, so
 * its current tab takes the screen's one gold stroke (`stroke="place"`); a
 * view row marks its current view in ink. A view is a second row and not a
 * tab beside its section,
 * because a row of ten scrolls on every phone and splits one subject across
 * neighbours.
 * @module features/projects/components/ProjectTabs
 */

import React from "react";
import { useTranslation } from "react-i18next";

import { RouteTabs, type RouteTabItem } from "@/shared/ui/composites/RouteTabs";

import {
  PROJECT_HUB_SECTION_VIEWS,
  projectHubPath,
  type ProjectHubSectionWithViews,
} from "../lib/projectHubRoutes";

type SectionView = (typeof PROJECT_HUB_SECTION_VIEWS)[ProjectHubSectionWithViews][number];

interface ProjectTabsProps {
  readonly projectId: string;
  readonly className?: string;
}

export const ProjectTabs = ({ projectId, className }: ProjectTabsProps): React.JSX.Element => {
  const { t } = useTranslation();

  const tabs: RouteTabItem[] = [
    { to: projectHubPath(projectId), label: t("projects.hub.tabs.overview", "Przegląd"), end: true },
    { to: projectHubPath(projectId, "details"), label: t("projects.editor.tabs.details", "Szczegóły") },
    { to: projectHubPath(projectId, "program"), label: t("projects.editor.tabs.program", "Program") },
    { to: projectHubPath(projectId, "cast"), label: t("projects.editor.tabs.cast", "Obsada") },
    { to: projectHubPath(projectId, "rehearsals"), label: t("projects.editor.tabs.rehearsals", "Próby") },
    { to: projectHubPath(projectId, "crew"), label: t("projects.editor.tabs.crew", "Ekipa") },
    { to: projectHubPath(projectId, "budget"), label: t("projects.editor.tabs.budget", "Budżet") },
  ];

  return (
    <RouteTabs
      items={tabs}
      ariaLabel={t("projects.hub.tabs_aria", "Sekcje projektu")}
      stroke="place"
      className={className}
    />
  );
};

interface ProjectSectionViewsProps {
  readonly projectId: string;
  readonly section: ProjectHubSectionWithViews;
}

export const ProjectSectionViews = ({
  projectId,
  section,
}: ProjectSectionViewsProps): React.JSX.Element => {
  const { t } = useTranslation();

  const labels: Readonly<Record<SectionView, string>> = {
    program: t("projects.hub.views.program", "Utwory"),
    score: t("projects.hub.views.score", "Partytura"),
    cast: t("projects.hub.views.cast", "Osoby"),
    divisi: t("projects.hub.views.divisi", "Divisi"),
    rehearsals: t("projects.hub.views.rehearsals", "Oś"),
    "rehearsal-pieces": t("projects.hub.views.rehearsal_pieces", "Utwory"),
    attendance: t("projects.hub.views.attendance", "Frekwencja"),
  };

  const ariaLabels: Readonly<Record<ProjectHubSectionWithViews, string>> = {
    program: t("projects.hub.views_aria.program", "Widoki programu"),
    cast: t("projects.hub.views_aria.cast", "Widoki obsady"),
    rehearsals: t("projects.hub.views_aria.rehearsals", "Widoki prób"),
  };

  // The section's first view is its own address, so it matches that path alone.
  const views: readonly SectionView[] = PROJECT_HUB_SECTION_VIEWS[section];
  const items: RouteTabItem[] = views.map((view, index) => ({
    to: projectHubPath(projectId, view),
    label: labels[view],
    end: index === 0,
  }));

  return <RouteTabs items={items} ariaLabel={ariaLabels[section]} />;
};
