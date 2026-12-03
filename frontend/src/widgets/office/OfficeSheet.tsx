/**
 * @file OfficeSheet.tsx
 * @description Biuro: the office work outside any project (money, venues, the
 * ensemble's documents, the site's copy), laid in the sheet as an index beside
 * its page (`ShellSheet`). The index lists Finanse's sections under their
 * heading, then, under a rule, Miejsca, Niezbędnik and Redakcja. The room's
 * word on the cover carries the screen's one gold stroke, so the index marks
 * its current entry in ink.
 *
 * What Biuro holds is the account's office room (`useShellRoom`): a manager's
 * holds Finanse, Miejsca and Niezbędnik, and Redakcja with the copy-desk
 * capability; an
 * account that edits the site's copy without being a manager has a Biuro of
 * Redakcja alone, which has nothing to list, so its page takes the sheet's
 * width. On a phone the index has no column, and the places stand as one row
 * of views over the page, scrolling in itself.
 *
 * Finanse and Redakcja are layout routes of their own under this one
 * (`FinanceWorkspace`, `CopyDeskWorkspace`): each owns the request its pages
 * share and the gate it implies. A page suspends and fails inside the sheet,
 * so the index stays on screen while a section loads or breaks.
 * @module widgets/office/OfficeSheet
 */

import React, { Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { PanelErrorBoundary } from "@/app/router/PanelErrorBoundary";
import { FINANCE_BASE, useFinanceSections } from "@/features/finance/workspace/financeSections";
import { useShellRoom } from "@/shared/lib/navigation/shellRooms";
import { RouteTabs, type RouteTabItem } from "@/shared/ui/composites/RouteTabs";
import {
  ShellIndex,
  ShellIndexHeading,
  ShellIndexPlace,
  ShellIndexRule,
} from "@/shared/ui/composites/ShellIndex";
import { ShellSheet } from "@/shared/ui/composites/ShellSheet";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";

export const OfficeSheet = (): React.JSX.Element => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const office = useShellRoom("office");
  const places = office?.places ?? [];
  const holdsFinance = places.some((place) => place.to === FINANCE_BASE);
  const finance = useFinanceSections(holdsFinance);
  const others = places.filter((place) => place.to !== FINANCE_BASE);

  const views: readonly RouteTabItem[] = [
    ...finance.map((section) => ({ to: section.to, label: section.label, end: section.end })),
    ...others.map((place) => ({ to: place.to, label: t(place.labelKey) })),
  ];
  const label = t("dashboard.shell.office.index", "Spis Biura");

  const index =
    views.length > 1 ? (
      <ShellIndex label={label} marker="ink">
        {holdsFinance && (
          <>
            <ShellIndexHeading>{t("finance.portfolio.title", "Finanse")}</ShellIndexHeading>
            {finance.map((section) => (
              <ShellIndexPlace
                key={section.to}
                to={section.to}
                label={section.label}
                count={section.count}
                end={section.end}
              />
            ))}
            {others.length > 0 && <ShellIndexRule />}
          </>
        )}
        {others.map((place) => (
          <ShellIndexPlace key={place.to} to={place.to} label={t(place.labelKey)} />
        ))}
      </ShellIndex>
    ) : null;

  const phoneTop = index ? <RouteTabs items={views} ariaLabel={label} className="mb-5" /> : undefined;

  return (
    <PageTransition className="flex min-h-full flex-col">
      <ShellSheet index={index} phoneTop={phoneTop}>
        <PanelErrorBoundary resetKey={pathname}>
          <Suspense
            fallback={
              <div className="flex min-h-105 items-center justify-center">
                <EtherealLoader fullHeight={false} />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </PanelErrorBoundary>
      </ShellSheet>
    </PageTransition>
  );
};

OfficeSheet.displayName = "OfficeSheet";
