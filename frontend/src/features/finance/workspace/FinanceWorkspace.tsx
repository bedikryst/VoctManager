/**
 * @file FinanceWorkspace.tsx
 * @description Finanse, the first part of Biuro: the layout route every
 * finance section renders under, inside Biuro's sheet (`OfficeSheet`), whose
 * index lists the sections. The workspace owns the one overview request and
 * hands it to every section through the Outlet context, so switching sections
 * never asks again, and it gates the sections on it: a loader until it
 * arrives, the error panel when it fails with nothing in hand.
 *
 * A section opens under its own title, with "Finanse" above it
 * (`SheetHead`), as a project's section opens under "Przygotowanie"; its act
 * stands in that head (`FinanceHeadActions`). A funding source's own page
 * heads itself.
 * @module features/finance/workspace/FinanceWorkspace
 */

import React, { Suspense, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { useFinanceOverview } from "../api/finance.queries";
import { BudgetLoadError } from "../components/BudgetLoadError";
import type { FinanceOutletContext } from "./financeOutlet";
import { useFinanceSections } from "./financeSections";
import { SheetHead } from "@/shared/ui/composites/SheetHead";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";

export const FinanceWorkspace = (): React.JSX.Element => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const overview = useFinanceOverview();
  const sections = useFinanceSections();
  const section = sections.find((candidate) => candidate.to === pathname.replace(/\/$/, ""));
  const data = overview.data;
  const [headActions, setHeadActions] = useState<HTMLElement | null>(null);

  return (
    <div className="flex min-w-0 flex-col">
      {section && (
        <SheetHead
          over={t("finance.portfolio.title", "Finanse")}
          title={section.label}
          actionsRef={setHeadActions}
        />
      )}
      {/* Data first: an overview already in hand survives a refetch that
          fails. The error panel is for having nothing to show. */}
      {data ? (
        <Suspense fallback={<EtherealLoader fullHeight={false} />}>
          <Outlet context={{ overview: data, headActions } satisfies FinanceOutletContext} />
        </Suspense>
      ) : overview.isLoading ? (
        <EtherealLoader
          fullHeight={false}
          message={t("finance.portfolio.loading", "Wczytuję rozliczenia…")}
        />
      ) : (
        <div className="w-full max-w-xl py-12">
          <BudgetLoadError onRetry={() => void overview.refetch()} />
        </div>
      )}
    </div>
  );
};

FinanceWorkspace.displayName = "FinanceWorkspace";
