/**
 * @file ProjectDashboard.tsx
 * @description The project list, a list page in the shell's sheet
 * (`ListPage`): the title "Projekty" with "Nowy projekt" as its one primary
 * action, then the list headed by two tabs that partition every project,
 * "W przygotowaniu" and "Archiwum", each with its size.
 *
 * The toolbar searches the shelf by title, venue and conductor. Its census line
 * holds the shelf's exceptions as quick filters ("2 szkice", "2 po terminie")
 * and, only while something narrows the shelf, "2 z 5": at rest the tab
 * already states the size. Each project is a `ProjectRow` opening its hub;
 * finishing and deleting live in the row's menu. The address carries the
 * shelf, the search and the chip (`projectListScope`), so the hub's way back
 * returns to the list the manager left.
 * @module features/projects/ProjectDashboard
 */

import React from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Layers, Plus, Search } from "lucide-react";

import { ConfirmModal } from "@/shared/ui/composites/ConfirmModal";
import { FilterToggle, FilterTokens, type FilterToken } from "@/shared/ui/composites/FilterTokens";
import { ListPage } from "@/shared/ui/composites/ListPage";
import { ListCensus, ListToolbar, ToolbarButton } from "@/shared/ui/composites/ListToolbar";
import { PageHeader } from "@/shared/ui/composites/PageHeader";
import { RecordColumnHeads, RecordList } from "@/shared/ui/composites/RecordList";
import { RouteTabs, type RouteTabItem } from "@/shared/ui/composites/RouteTabs";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { Input } from "@/shared/ui/primitives/Input";

import { PROJECT_COLUMNS, ProjectRow, projectColumnHeads } from "./components/ProjectRow";
import { useProjectDashboard } from "./hooks/useProjectDashboard";
import { NEW_PROJECT_PATH, PROJECT_QUICK_FILTERS, type ProjectQuickFilter } from "./lib/projectListScope";

export const ProjectDashboard = (): React.JSX.Element => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    shelf,
    shelfHref,
    shelfCounts,
    searchTerm,
    setSearchTerm,
    quickFilter,
    toggleQuickFilter,
    quickFilterCounts,
    resetFilters,
    isNarrowed,
    displayProjects,
    todayStart,
    changeStatus,
    projectToDelete,
    requestDelete,
    cancelDelete,
    isDeleting,
    executeDelete,
  } = useProjectDashboard();

  const tabs: readonly RouteTabItem[] = [
    {
      to: shelfHref("open"),
      label: t("projects.dashboard.tab_open", "W przygotowaniu"),
      count: shelfCounts.open,
      active: shelf === "open",
    },
    {
      to: shelfHref("archive"),
      label: t("projects.dashboard.tab_archive", "Archiwum"),
      count: shelfCounts.archive,
      active: shelf === "archive",
    },
  ];

  const quickFilterLabels: Readonly<Record<ProjectQuickFilter, string>> = {
    draft: t("projects.dashboard.quick_draft", "{{count}} szkiców", {
      count: quickFilterCounts.draft,
    }),
    overdue: t("projects.dashboard.quick_overdue", "{{count}} po terminie", {
      count: quickFilterCounts.overdue,
    }),
  };

  const term = searchTerm.trim();
  const tokens: FilterToken[] = term
    ? [
        {
          id: "search",
          label: t("projects.dashboard.search_token", 'Fraza: "{{term}}"', { term }),
          clear: () => setSearchTerm(""),
        },
      ]
    : [];

  const shelfTotal = shelfCounts[shelf];
  const census = (
    <>
      {isNarrowed && (
        <ListCensus
          narrowed={t("projects.dashboard.census_narrowed", "{{visible}} z {{total}}", {
            visible: displayProjects.length,
            total: shelfTotal,
          })}
        />
      )}
      {PROJECT_QUICK_FILTERS.filter((id) => quickFilterCounts[id] > 0).map((id) => (
        <FilterToggle
          key={id}
          label={quickFilterLabels[id]}
          pressed={quickFilter === id}
          onToggle={() => toggleQuickFilter(id)}
        />
      ))}
      <FilterTokens tokens={tokens} onClearAll={resetFilters} className="contents" />
    </>
  );
  const hasCensus =
    isNarrowed || PROJECT_QUICK_FILTERS.some((id) => quickFilterCounts[id] > 0);

  const empty = isNarrowed
    ? {
        title: t("projects.dashboard.empty_filtered_title", "Żaden projekt nie pasuje"),
        description: t(
          "projects.dashboard.empty_filtered_desc",
          "Zmień wyszukiwanie albo wyłącz filtr.",
        ),
      }
    : shelf === "archive"
      ? {
          title: t("projects.dashboard.empty_archive_title", "Archiwum jest puste"),
          description: t(
            "projects.dashboard.empty_archive_desc",
            "Trafiają tu projekty zakończone i odwołane.",
          ),
        }
      : {
          title: t("projects.dashboard.empty_open_title", "Nic w przygotowaniu"),
          description: t(
            "projects.dashboard.empty_open_desc",
            "Nowy koncert zaczyna się od przycisku „Nowy projekt”.",
          ),
        };

  return (
    <PageTransition className="flex flex-col">
      <ListPage
        header={
          <PageHeader
            size="compact"
            title={t("projects.dashboard.title", "Projekty")}
            rightContent={
              <ToolbarButton
                variant="primary"
                icon={<Plus size={16} aria-hidden="true" />}
                label={t("projects.dashboard.new_project", "Nowy projekt")}
                onClick={() => navigate(NEW_PROJECT_PATH)}
              />
            }
          />
        }
      >
        <RouteTabs
          items={tabs}
          ariaLabel={t("projects.dashboard.tabs_aria", "Projekty według stanu")}
        />

        <ListToolbar
          search={
            <Input
              leftIcon={<Search size={16} aria-hidden="true" />}
              type="search"
              aria-label={t("projects.dashboard.search_placeholder", "Szukaj projektu…")}
              placeholder={t("projects.dashboard.search_placeholder", "Szukaj projektu…")}
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
          }
          census={hasCensus ? census : undefined}
        />

        <div>
        {displayProjects.length > 0 && (
          <RecordColumnHeads columns={PROJECT_COLUMNS} headMeta={projectColumnHeads(t)} reserveActions />
        )}
        <RecordList
          label={
            shelf === "archive"
              ? t("projects.dashboard.tab_archive", "Archiwum")
              : t("projects.dashboard.tab_open", "W przygotowaniu")
          }
          columns={PROJECT_COLUMNS}
          empty={{
            icon: <Layers size={32} aria-hidden="true" />,
            sign: isNarrowed ? undefined : shelf === "archive" ? { kind: "rest" } : { kind: "stave" },
            ...empty,
          }}
        >
          {displayProjects.map((project) => (
            <ProjectRow
              key={project.id}
              project={project}
              todayStart={todayStart}
              onChangeStatus={changeStatus}
              onDelete={requestDelete}
            />
          ))}
        </RecordList>
        </div>
      </ListPage>

      <ConfirmModal
        isOpen={projectToDelete !== null}
        title={t("projects.dashboard.delete_modal_title", "Usunąć projekt?")}
        description={t(
          "projects.dashboard.delete_modal_desc",
          "Ta akcja jest nieodwracalna i usunie również powiązane próby, obsadę oraz przypisania ekipy.",
        )}
        onConfirm={executeDelete}
        onCancel={cancelDelete}
        isLoading={isDeleting}
      />
    </PageTransition>
  );
};
