/**
 * @file CopyDeskWorkspace.tsx
 * @description Redakcja, the copy desk, as a part of Biuro: the layout route
 * every page of the desk renders under, inside Biuro's sheet (`OfficeSheet`).
 * The cover stays around it, so the way out of the desk is the cover's, and
 * the desk keeps only what is true of all its pages.
 *
 * **The gate.** One request answers "may this account be here at all", and
 * the 403 it can return IS the refusal screen. Every page below then reads
 * that same cache entry instead of asking again. The copy desk is a
 * capability, not a role (`canEditSiteCopy`), so this is its only gate.
 *
 * **The sitting.** A sitting is this visit and nothing longer: what it has
 * written, whether a digest has been raised for it, and how it is being read.
 * Leaving the desk ends it; the proposals themselves are on the server either
 * way. "I have finished" (`SittingClosure`) belongs to the sitting, not to any
 * one page, so it stands at the head of every page, beside the step back to
 * the contents from a page of text.
 *
 * What the workspace deliberately does NOT do is stamp anything. Reading marks
 * are per page and per reader (`CopyScopeVisit`); a desk-wide stamp written on
 * the way out would declare the whole corpus read because somebody opened one
 * page of it.
 * @module features/copydesk/components/CopyDeskWorkspace
 */

import React, { Suspense, useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { useCopyDeskContents } from "../api/copydesk.queries";
import { useCopyDeskSitting } from "../model/sittingStore";
import type { CopyDeskContents } from "../types/copydesk.dto";
import { CopyDeskAccessRefusal } from "./CopyDeskAccessRefusal";
import { SittingClosure } from "./SittingClosure";
import { ShellBackLink } from "@/shared/ui/composites/ShellSheet";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";

const COPY_DESK_PATH = "/panel/redakcja";

/** What every page under `/panel/redakcja` is handed, already loaded and gated. */
export interface CopyDeskOutletContext {
  readonly contents: CopyDeskContents;
}

export const CopyDeskWorkspace = (): React.JSX.Element => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const { data: contents, isLoading, error, refetch } = useCopyDeskContents();
  const resetSitting = useCopyDeskSitting((state) => state.resetSitting);

  useEffect(() => resetSitting, [resetSitting]);

  const isContents = pathname.replace(/\/$/, "") === COPY_DESK_PATH;

  // Data first, and deliberately: with the reconciling tier every mount
  // re-asks, so a corpus already in hand must survive a refetch that fails on
  // a train. The refusal is for having nothing to show.
  if (!contents) {
    return isLoading ? (
      <EtherealLoader fullHeight={false} message={t("copy_desk.loading", "Otwieram redakcję...")} />
    ) : (
      <div className="mx-auto w-full max-w-xl py-12">
        <CopyDeskAccessRefusal error={error} onRetry={() => void refetch()} />
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col">
      {/* Empty on the contents until this visit has written something. */}
      <div className="flex items-start justify-between gap-3 empty:hidden">
        {!isContents && <ShellBackLink to={COPY_DESK_PATH} label={t("copy_desk.review.back", "Spis treści")} />}
        <div className="ml-auto empty:hidden">
          <SittingClosure />
        </div>
      </div>
      <Suspense fallback={<EtherealLoader fullHeight={false} />}>
        <Outlet context={{ contents } satisfies CopyDeskOutletContext} />
      </Suspense>
    </div>
  );
};

CopyDeskWorkspace.displayName = "CopyDeskWorkspace";
