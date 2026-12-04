/**
 * @file ProjectDetailsPage.tsx
 * @description Szczegóły's layout route (`/details`): it holds the project's
 * details form and its save bar, and hands the form down to the section's two
 * views, Wydarzenie and Plan dnia, through the outlet context. The form lives
 * here, above `ProjectHubSection`, because that route fades a view in by
 * remounting it on every move between views: held any lower, a move to the
 * other view would drop what was typed, and the two views could not leave in
 * one PATCH. The hub lets a move between the two pass unasked
 * (`ProjectHubLayout`'s work area); leaving the section discards the draft
 * after its confirm.
 * @module features/projects/ProjectDetailsPage
 */

import React from "react";
import { Outlet, useOutletContext } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { EditorActionBar } from "@/shared/ui/composites/EditorActionBar";

import type { ProjectHubContext } from "./ProjectHubLayout";
import { DETAILS_FORM_ID, useDetailsForm, type UseDetailsFormResult } from "./editors/hooks/useDetailsForm";

/** What Szczegóły's views read: the hub's context and the shared form. */
export interface ProjectDetailsContext extends ProjectHubContext {
  readonly detailsForm: UseDetailsFormResult;
}

/** The project stays where it is after a save; the form resets itself. */
const STAY_AFTER_SAVE = (): void => undefined;

export default function ProjectDetailsPage(): React.JSX.Element {
  const { t } = useTranslation();
  const hub = useOutletContext<ProjectHubContext>();
  const detailsForm = useDetailsForm(String(hub.project.id), STAY_AFTER_SAVE, hub.setDirty);
  const context: ProjectDetailsContext = { ...hub, detailsForm };

  return (
    <div className="relative w-full pb-24">
      <EditorActionBar
        isOpen={detailsForm.isDirty}
        description={t("projects.details_tab.fab.description", "Zmiany w szczegółach wydarzenia i planie dnia.")}
        formId={DETAILS_FORM_ID}
        confirmText={t("projects.details_tab.fab.save", "Zapisz zmiany")}
        isLoading={detailsForm.isSubmitting}
      />
      <Outlet context={context} />
    </div>
  );
}
