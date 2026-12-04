/**
 * @file ProjectSectionViews.tsx
 * @description The second row inside a project section that holds views of
 * its own: Program (Utwory, Partytura), Obsada (Osoby, Divisi), Próby
 * (Terminy, Utwory, Frekwencja) and Szczegóły (Wydarzenie, Plan dnia). Budżet
 * draws its own second row (`BudgetTabs`). The
 * section itself is an entry in the project's index, which carries the
 * screen's gold stroke, so this row marks its current view in ink
 * (`RouteTabs` underline). A view is a second row and not an entry of its
 * own, because it is a way of reading one subject, not another subject.
 * @module features/projects/components/ProjectSectionViews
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
    score: t("projects.hub.views.score", "Książka nutowa"),
    cast: t("projects.hub.views.cast", "Osoby"),
    divisi: t("projects.hub.views.divisi", "Divisi"),
    rehearsals: t("projects.hub.views.rehearsals", "Terminy"),
    "rehearsal-pieces": t("projects.hub.views.rehearsal_pieces", "Utwory"),
    attendance: t("projects.hub.views.attendance", "Frekwencja"),
    details: t("projects.hub.views.details", "Wydarzenie"),
    "day-plan": t("projects.hub.views.day_plan", "Plan dnia"),
  };

  const ariaLabels: Readonly<Record<ProjectHubSectionWithViews, string>> = {
    program: t("projects.hub.views_aria.program", "Widoki programu"),
    cast: t("projects.hub.views_aria.cast", "Widoki obsady"),
    rehearsals: t("projects.hub.views_aria.rehearsals", "Widoki prób"),
    details: t("projects.hub.views_aria.details", "Widoki szczegółów"),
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
