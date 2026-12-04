/**
 * @file ProjectNewPage.tsx
 * @description Dedicated route for creating a project, from the event's
 * fields alone (`EventDetailsForm`, title included): the day's plan is written
 * later in Szczegóły → Plan dnia, once there is a project to plan. On success
 * the form hands back the persisted project and we land on its hub.
 * @module features/projects/ProjectNewPage
 */

import React, { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ChevronRight } from "lucide-react";

import type { Project } from "@/shared/types";
import { useUnsavedChangesWarning } from "@/shared/lib/dom/useUnsavedChangesWarning";
import { EditorActionBar } from "@/shared/ui/composites/EditorActionBar";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { Button } from "@/shared/ui/primitives/Button";
import { Heading } from "@/shared/ui/primitives/typography";

import { DETAILS_FORM_ID, useDetailsForm } from "./editors/hooks/useDetailsForm";
import { EventDetailsForm } from "./editors/tabs/EventDetailsForm";
import { projectHubPath } from "./lib/projectHubRoutes";
import { projectListPath } from "./lib/projectListScope";

export default function ProjectNewPage(): React.JSX.Element {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [isDirty, setDirty] = useState<boolean>(false);

  useUnsavedChangesWarning(isDirty);

  const handleSuccess = useCallback(
    (created?: Project) => {
      setDirty(false);
      if (created?.id) {
        navigate(projectHubPath(created.id));
      }
    },
    [navigate],
  );

  const detailsForm = useDetailsForm(undefined, handleSuccess, setDirty);

  return (
    <PageTransition>
      <div className="relative mx-auto max-w-4xl pb-24 pt-6">
        <header className="mb-8 flex items-center gap-3">
          <Button asChild variant="ghost" casing="sentence" size="sm" leftIcon={<ArrowLeft size={14} aria-hidden="true" />}>
            <Link to={projectListPath()}>{t("projects.hub.back", "Projekty")}</Link>
          </Button>
          <ChevronRight size={14} aria-hidden="true" className="text-ethereal-graphite/40" />
          <Heading as="h1" size="2xl" weight="medium">
            {t("projects.editor.new_project_title", "Tworzenie nowego projektu")}
          </Heading>
        </header>

        <EditorActionBar
          isOpen={detailsForm.isDirty}
          description={t("projects.details_tab.fab.create_description", "Projekt nie jest jeszcze zapisany.")}
          formId={DETAILS_FORM_ID}
          confirmText={t("projects.details_tab.fab.create", "Utwórz projekt")}
          isLoading={detailsForm.isSubmitting}
        />

        <EventDetailsForm form={detailsForm} isNew />
      </div>
    </PageTransition>
  );
}
