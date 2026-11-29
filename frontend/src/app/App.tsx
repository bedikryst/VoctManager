/**
 * @file App.tsx
 * @description Main application routing, global layout orchestrator, and notification registry.
 * Dynamically resolves rendering trees for the secure panel and public auth routes.
 * Implements Persistent App Shell architecture for the Dashboard with local route
 * suspension and idle preloading for panel modules.
 * @module core/App
 */

import React, { Suspense, lazy } from "react";
import {
  createBrowserRouter,
  createRoutesFromElements,
  Route,
  Outlet,
  Navigate,
} from "react-router-dom";
import { Toaster } from "sonner";

import { useTheme } from "@/shared/theme/useTheme";
import { PageTransition } from "@/shared/ui/kinematics/PageTransition";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import RouteErrorBoundary from "./router/RouteErrorBoundary";
import ProtectedRoute from "./router/ProtectedRoute";
import ManagerRoute from "./router/ManagerRoute";
import { PANEL_DATA_PRELOADERS } from "./router/panelDataPreloaders";
import {
  DashboardLayout,
  type DashboardRoutePreloader,
} from "@/widgets/panel-shell/DashboardLayout";
import { BLEED_ROUTE_HANDLE } from "@/widgets/panel-shell/routeHandle";

import { CSRFProvider } from "@/app/providers/CSRFProvider";

// A route's page may take props from its `<Route element>` (the hub's section
// layouts take the section they lay out).
type RouteModule<TProps extends object = object> = {
  default: React.ComponentType<TProps>;
};

type PreloadableRoute<TProps extends object = object> =
  React.LazyExoticComponent<React.ComponentType<TProps>> & {
    preload: () => Promise<RouteModule<TProps>>;
  };

function lazyWithPreload<TProps extends object = object>(
  factory: () => Promise<RouteModule<TProps>>,
): PreloadableRoute<TProps> {
  let modulePromise: Promise<RouteModule<TProps>> | undefined;

  // A REJECTED promise must not be memoised. React.lazy re-reads this on every
  // mount, so caching the failure makes a chunk that lost a tunnel, a flaky
  // hotspot or a mid-deploy request unloadable for the rest of the page's life —
  // and every "try again" a guaranteed no-op against a decision made once.
  const load = () => {
    modulePromise ??= factory().catch((error: unknown) => {
      modulePromise = undefined;
      throw error;
    });
    return modulePromise;
  };

  const Component = lazy(load) as PreloadableRoute<TProps>;
  Component.preload = load;

  return Component;
}

// Auth routes are public and lazy-loaded.
const Login = lazyWithPreload(() => import("@pages/auth/LoginPage"));
const Activate = lazyWithPreload(() => import("@pages/auth/ActivatePage"));
const ResetPassword = lazyWithPreload(
  () => import("@pages/auth/ResetPasswordPage"),
);
// Public printable legal documents (Terms / Privacy) — linkable outside auth.
const Legal = lazyWithPreload(() => import("@pages/auth/LegalPage"));

// Secure shell entry points are lazy-loaded and warmed after the dashboard shell mounts.
const DashboardHome = lazyWithPreload(
  () => import("@features/dashboard/DashboardHome"),
);
const SettingsPage = lazyWithPreload(() => import("@pages/panel/SettingsPage"));
const LogisticsLocationsPage = lazyWithPreload(
  () => import("@pages/panel/LogisticsLocationsPage"),
);
const Schedule = lazyWithPreload(() => import("@features/schedule/Schedule"));
// Opened from one rehearsal card by the few people standing in for the
// conductor, so it is never preloaded — but it lives with the member routes,
// not the manager tree: a stand-in holds no manager session.
const LeadSheet = lazyWithPreload(() => import("@features/rehearsals/LeadSheet"));
// The evening as a singer reads it — the address the plan's push deep-links
// to. Preloaded with the member routes: it is opened from the schedule, from
// the spotlight and from a notification, and it is opened on the way out.
const RehearsalPage = lazyWithPreload(
  () => import("@features/rehearsals/RehearsalPage"),
);
// Reached from the home-screen shortcut, never from inside the app, so it is
// left out of the preload set: paying for it on every member session would buy
// nothing for the readers who never installed the app.
const NextRehearsalRoute = lazyWithPreload(
  () => import("@features/rehearsals/NextRehearsalRoute"),
);
const MaterialsLayout = lazyWithPreload(
  () => import("@features/materials/MaterialsLayout"),
);
const Materials = lazyWithPreload(() =>
  import("@features/materials/Materials").then((m) => ({
    default: m.Materials,
  })),
);
const SingerProjectLayout = lazyWithPreload(
  () => import("@features/materials/SingerProjectLayout"),
);
const SingerProjectFirstPage = lazyWithPreload(
  () => import("@features/materials/SingerProjectFirstPage"),
);
const SingerPiecePage = lazyWithPreload(
  () => import("@features/materials/SingerPiecePage"),
);
const ChoristerHubPage = lazyWithPreload(
  () => import("@features/chorister-hub/ChoristerHubPage"),
);
const MessagesPage = lazyWithPreload(
  () => import("@features/messages/MessagesPage"),
);

// Manager-only feature trees remain lazy, then preload only for manager sessions.
const Rehearsals = lazyWithPreload(
  () => import("@features/rehearsals/Rehearsals"),
);
const ArtistManagement = lazyWithPreload(
  () => import("@pages/panel/ArtistsPage"),
);
// Deliberately NOT preloaded with the rest of the manager tree: it pulls in all
// four artist surfaces at once, and it is opened from one row, occasionally.
const ArtistPreviewPage = lazyWithPreload(
  () => import("@features/artist-preview/ArtistPreviewPage"),
);
const ProjectDashboard = lazyWithPreload(() =>
  import("@features/projects/ProjectDashboard").then((m) => ({
    default: m.ProjectDashboard,
  })),
);
const ProjectHubLayout = lazyWithPreload(
  () => import("@features/projects/ProjectHubLayout"),
);
const ProjectHubSection = lazyWithPreload(
  () => import("@features/projects/ProjectHubSection"),
);
const ProjectFirstPage = lazyWithPreload(
  () => import("@features/projects/ProjectFirstPage"),
);
const ProjectPiecePage = lazyWithPreload(
  () => import("@features/projects/ProjectPiecePage"),
);
const ProjectNewPage = lazyWithPreload(
  () => import("@features/projects/ProjectNewPage"),
);
const ProjectProgramPage = lazyWithPreload(
  () => import("@features/projects/ProjectProgramPage"),
);
const ProjectScorePage = lazyWithPreload(
  () => import("@features/projects/ProjectScorePage"),
);
const ProjectCastPage = lazyWithPreload(
  () => import("@features/projects/ProjectCastPage"),
);
const ProjectDivisiPage = lazyWithPreload(
  () => import("@features/projects/ProjectDivisiPage"),
);
const ProjectRehearsalsPage = lazyWithPreload(
  () => import("@features/projects/ProjectRehearsalsPage"),
);
const ProjectAttendancePage = lazyWithPreload(
  () => import("@features/projects/ProjectAttendancePage"),
);
const ProjectCrewPage = lazyWithPreload(
  () => import("@features/projects/ProjectCrewPage"),
);
const ProjectBudgetPage = lazyWithPreload(
  () => import("@features/projects/ProjectBudgetPage"),
);
const BudgetOverviewPage = lazyWithPreload(
  () => import("@features/finance/budget/BudgetOverviewPage"),
);
const BudgetFeesPage = lazyWithPreload(
  () => import("@features/finance/budget/FeesPage"),
);
const BudgetPlanPage = lazyWithPreload(
  () => import("@features/finance/budget/PlanPage"),
);
const BudgetExpensesPage = lazyWithPreload(
  () => import("@features/finance/budget/ExpensesPage"),
);
const BudgetFundingPage = lazyWithPreload(
  () => import("@features/finance/budget/FundingPage"),
);
const ProjectDetailsPage = lazyWithPreload(
  () => import("@features/projects/ProjectDetailsPage"),
);
const ArchiveManagement = lazyWithPreload(
  () => import("@pages/panel/ArchivePage"),
);
const PieceCardPage = lazyWithPreload(
  () => import("@features/archive/piece-card/PieceCardPage"),
);
const ArchiveComposersPage = lazyWithPreload(
  () => import("@features/archive/ArchiveComposersPage"),
);
const CrewManagement = lazyWithPreload(
  () => import("@features/crew/CrewManagement"),
);

// Standalone, fullscreen authed route; sibling of the dashboard shell, not nested in it.
const DocumentViewerPage = lazyWithPreload(
  () => import("@pages/panel/DocumentViewerPage"),
);

// The copy desk — the site's editorial surface. A LAYOUT TAKEOVER: its own
// shell, its own route tree, and none of the panel's chrome around it. Kept out
// of PANEL_ROUTE_PRELOADERS deliberately — the chunk belongs to the handful of
// accounts holding `can_edit_site_copy`, not to every session that signs in.
const CopyDeskShell = lazyWithPreload(() =>
  import("@/widgets/copy-desk-shell/CopyDeskShell").then((m) => ({
    default: m.CopyDeskShell,
  })),
);
const CopyDeskContentsPage = lazyWithPreload(
  () => import("@pages/copydesk/CopyDeskContentsPage"),
);
const CopyDeskScopePage = lazyWithPreload(
  () => import("@pages/copydesk/CopyDeskScopePage"),
);
const CopyDeskReviewPage = lazyWithPreload(
  () => import("@pages/copydesk/CopyDeskReviewPage"),
);
const CopyDeskCollectionPage = lazyWithPreload(
  () => import("@pages/copydesk/CopyDeskCollectionPage"),
);

// The finance workspace — the second layout takeover, built for a board member
// who opens Voct only to do finance. Unlike the copy desk it IS preloaded for
// manager sessions: every manager's rail and dashboard lead into it.
const FinanceShell = lazyWithPreload(() =>
  import("@/widgets/finance-shell/FinanceShell").then((m) => ({
    default: m.FinanceShell,
  })),
);
const FinanceOverviewPage = lazyWithPreload(
  () => import("@features/finance/workspace/OverviewPage"),
);
const FinancePayablesPage = lazyWithPreload(
  () => import("@features/finance/workspace/PayablesPage"),
);
const FinanceSourcesPage = lazyWithPreload(
  () => import("@features/finance/workspace/SourcesPage"),
);
const FundingSourcePage = lazyWithPreload(
  () => import("@features/finance/overview/FundingSourcePage"),
);
const FinanceProjectsPage = lazyWithPreload(
  () => import("@features/finance/workspace/ProjectsPage"),
);
const FinanceExportsPage = lazyWithPreload(
  () => import("@features/finance/workspace/ExportsPage"),
);

const PANEL_ROUTE_PRELOADERS: readonly DashboardRoutePreloader[] = [
  { preload: DashboardHome.preload },
  { preload: SettingsPage.preload },
  { preload: MessagesPage.preload },
  { preload: ChoristerHubPage.preload },
  { preload: MaterialsLayout.preload },
  { preload: Materials.preload },
  { preload: SingerProjectLayout.preload },
  { preload: SingerProjectFirstPage.preload },
  { preload: SingerPiecePage.preload },
  { preload: Schedule.preload },
  { preload: RehearsalPage.preload },
  { scope: "manager", preload: FinanceShell.preload },
  { scope: "manager", preload: FinanceOverviewPage.preload },
  { scope: "manager", preload: FinancePayablesPage.preload },
  { scope: "manager", preload: FinanceSourcesPage.preload },
  { scope: "manager", preload: FundingSourcePage.preload },
  { scope: "manager", preload: FinanceProjectsPage.preload },
  { scope: "manager", preload: FinanceExportsPage.preload },
  { scope: "manager", preload: Rehearsals.preload },
  { scope: "manager", preload: ArtistManagement.preload },
  { scope: "manager", preload: ProjectDashboard.preload },
  { scope: "manager", preload: ProjectHubLayout.preload },
  { scope: "manager", preload: ProjectHubSection.preload },
  { scope: "manager", preload: ProjectFirstPage.preload },
  { scope: "manager", preload: ProjectPiecePage.preload },
  { scope: "manager", preload: ProjectNewPage.preload },
  { scope: "manager", preload: ProjectProgramPage.preload },
  { scope: "manager", preload: ProjectScorePage.preload },
  { scope: "manager", preload: ProjectCastPage.preload },
  { scope: "manager", preload: ProjectDivisiPage.preload },
  { scope: "manager", preload: ProjectRehearsalsPage.preload },
  { scope: "manager", preload: ProjectAttendancePage.preload },
  { scope: "manager", preload: ProjectCrewPage.preload },
  { scope: "manager", preload: ProjectBudgetPage.preload },
  { scope: "manager", preload: BudgetOverviewPage.preload },
  { scope: "manager", preload: BudgetFeesPage.preload },
  { scope: "manager", preload: BudgetPlanPage.preload },
  { scope: "manager", preload: BudgetExpensesPage.preload },
  { scope: "manager", preload: ProjectDetailsPage.preload },
  { scope: "manager", preload: ArchiveManagement.preload },
  { scope: "manager", preload: PieceCardPage.preload },
  { scope: "manager", preload: ArchiveComposersPage.preload },
  { scope: "manager", preload: CrewManagement.preload },
  { scope: "manager", preload: LogisticsLocationsPage.preload },
];

/**
 * Root layout for the data router. Hosts the app-wide CSRF provider, the
 * outer (null) Suspense boundary and the toast portal, then yields to the
 * matched route via `<Outlet>`. The panel's body classes are static and come
 * from `index.html` + `body.theme-panel` in `panel.css`; nothing here restates
 * them. Migrated off the
 * declarative `<BrowserRouter>` so feature routes can use `useBlocker`
 * (e.g. the Project Hub's unsaved-changes guard) — unavailable in declarative
 * routers.
 *
 * Every route lives under `/panel`, which is also the PWA manifest's scope:
 * anything outside it is the public site and must open there, not in the
 * installed app. nginx redirects the SPA's older top-level addresses here.
 *
 * Suspense strategy: EtherealLoader is panel-only.
 *  - Auth lazy routes (`/panel/login`, `/panel/activate`) and
 *    `/panel/documents/*` suspend against this outer boundary with a `null`
 *    fallback, so no global spinner flashes on public auth or full-screen
 *    authed surfaces.
 *  - Only the dashboard tree's lazy chunks resolve against the inner boundary
 *    that renders <EtherealLoader />.
 *
 * NO Google Maps provider lives on this route tree, deliberately. It used to
 * wrap <ProtectedRoute>, which loaded the Maps SDK for every authenticated
 * surface including a phone dashboard with no map on it. The SDK is now gated by
 * its consumers (features/logistics/components/MapsProvider) — do not reinstate
 * a provider here to fix a "map not loading" report; the fix is a consumer that
 * forgot its own gate.
 */
function RootLayout(): React.JSX.Element {
  // sonner paints its own skin and would otherwise pick it from the OS, which
  // is the wrong source once the member can force a theme per device. The
  // controller has already resolved `system` away, so hand it the literal.
  const { resolved } = useTheme();

  return (
    <CSRFProvider>
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
      <Toaster
        position="top-right"
        theme={resolved}
        richColors
        closeButton
        duration={4000}
      />
    </CSRFProvider>
  );
}

export const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<RootLayout />} errorElement={<RouteErrorBoundary />}>
      <Route path="/" element={<Navigate to="/panel" replace />} />
      <Route
        path="/panel/login"
        element={
          <PageTransition>
            <Login />
          </PageTransition>
        }
      />
      <Route
        path="/panel/activate"
        element={
          <PageTransition>
            <Activate />
          </PageTransition>
        }
      />
      <Route
        path="/panel/reset-password"
        element={
          <PageTransition>
            <ResetPassword />
          </PageTransition>
        }
      />
      <Route
        path="/panel/legal/:type"
        element={
          <PageTransition>
            <Legal />
          </PageTransition>
        }
      />
      <Route
        path="/panel/legal"
        element={<Navigate to="/panel/legal/terms" replace />}
      />

      <Route element={<ProtectedRoute />}>
        <Route
          path="/panel"
          element={
            <Suspense fallback={<EtherealLoader />}>
              <DashboardLayout
                routePreloaders={PANEL_ROUTE_PRELOADERS}
                dataPreloaders={PANEL_DATA_PRELOADERS}
              />
            </Suspense>
          }
        >
          {/* Home resolves to a project's sheet, or lays the empty shelf in
              the sheet's own geometry; both take the sheet edge to edge. */}
          <Route index element={<DashboardHome />} handle={BLEED_ROUTE_HANDLE} />
          <Route element={<ManagerRoute />}>
            {/* The settlements workspace's old address, still in bookmarks and
                in the contract notification's link. */}
            <Route
              path="contracts"
              element={<Navigate to="/panel/finance" replace />}
            />
            <Route path="rehearsals" element={<Rehearsals />} />
            <Route path="artists" element={<ArtistManagement />} />
            <Route
              path="artists/:artistId/preview"
              element={<ArtistPreviewPage />}
            />
            <Route path="projects" element={<ProjectDashboard />} />
            <Route path="projects/new" element={<ProjectNewPage />} />
            {/* Every path here is built by `projectHubPath`
                (`features/projects/lib/projectHubRoutes.ts`); change both. */}
            <Route path="projects/:id" element={<ProjectHubLayout />} handle={BLEED_ROUTE_HANDLE}>
              <Route index element={<ProjectFirstPage />} />
              <Route path="piece/:pieceId" element={<ProjectPiecePage />} />
              <Route path="details" element={<ProjectDetailsPage />} />
              <Route path="program" element={<ProjectHubSection section="program" />}>
                <Route index element={<ProjectProgramPage />} />
                <Route path="score" element={<ProjectScorePage />} />
              </Route>
              <Route path="cast" element={<ProjectHubSection section="cast" />}>
                <Route index element={<ProjectCastPage />} />
                <Route path="divisi" element={<ProjectDivisiPage />} />
              </Route>
              <Route path="rehearsals" element={<ProjectHubSection section="rehearsals" />}>
                <Route index element={<ProjectRehearsalsPage view="timeline" />} />
                <Route path="pieces" element={<ProjectRehearsalsPage view="pieces" />} />
                <Route path="attendance" element={<ProjectAttendancePage />} />
              </Route>
              <Route path="crew" element={<ProjectCrewPage />} />
              <Route path="budget" element={<ProjectBudgetPage />}>
                <Route index element={<BudgetOverviewPage />} />
                <Route path="plan" element={<BudgetPlanPage />} />
                <Route path="people" element={<BudgetFeesPage />} />
                <Route path="costs" element={<BudgetExpensesPage />} />
                <Route path="funding" element={<BudgetFundingPage />} />
              </Route>
            </Route>
            <Route
              path="archive-management"
              element={<ArchiveManagement />}
            />
            <Route
              path="archive-management/composers"
              element={<ArchiveComposersPage />}
            />
            {/* A new piece is a dialog over the library (`NEW_PIECE_PARAM` in
                libraryScope.ts). The route stays, or `:id` below would read
                "new" as a piece id. */}
            <Route
              path="archive-management/new"
              element={<Navigate to="/panel/archive-management?nowy=1" replace />}
            />
            <Route
              path="archive-management/:id"
              element={<PieceCardPage />}
              handle={BLEED_ROUTE_HANDLE}
            />
            {/* Legacy deep-links (notifications, older bookmarks) — the edit +
                verify screens are now one Piece Card at /:id. */}
            <Route
              path="archive-management/:id/edit"
              element={<Navigate to=".." replace relative="path" />}
            />
            <Route
              path="archive-management/:id/review"
              element={<Navigate to=".." replace relative="path" />}
            />
            <Route path="crew" element={<CrewManagement />} />
            <Route
              path="locations"
              element={<LogisticsLocationsPage />}
            />
          </Route>
          <Route path="resources" element={<ChoristerHubPage />} />
          <Route path="materials" element={<MaterialsLayout />}>
            <Route index element={<Materials />} />
            <Route path=":projectId" element={<SingerProjectLayout />} handle={BLEED_ROUTE_HANDLE}>
              <Route index element={<SingerProjectFirstPage />} />
              <Route path=":pieceId" element={<SingerPiecePage />} />
            </Route>
          </Route>
          <Route path="schedule" element={<Schedule />} />
          <Route
            path="schedule/lead/:rehearsalId"
            element={<LeadSheet />}
          />
          <Route path="schedule/next" element={<NextRehearsalRoute />} />
          <Route
            path="schedule/rehearsal/:rehearsalId"
            element={<RehearsalPage />}
          />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="settings/:section" element={<SettingsPage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route path="messages/channel/:channelId" element={<MessagesPage />} />
          <Route path="messages/:threadId" element={<MessagesPage />} />
        </Route>

        <Route
          path="/panel/documents/:docType/:docId"
          element={<DocumentViewerPage />}
        />

        {/* `/panel/redakcja/przeglad` is an address promised in three places —
            the push, the digest e-mail's CTA and the bell's deep link — so the
            tree owns it as well as its own front page. The desk's shell gates
            the whole tree on one request and renders its own Suspense inside
            the rail; nothing here belongs to <DashboardLayout>. */}
        <Route
          path="/panel/redakcja"
          element={
            <Suspense fallback={<EtherealLoader />}>
              <CopyDeskShell />
            </Suspense>
          }
        >
          <Route index element={<CopyDeskContentsPage />} />
          <Route path="przeglad" element={<CopyDeskReviewPage />} />
          {/* Not copy: the vault's live collection figure, staff only. */}
          <Route path="zbiorka" element={<CopyDeskCollectionPage />} />
          {/* A scope is a dotted key (`concert.wcielenie`), which is one path
              segment; the static routes above outrank it either way. */}
          <Route path=":scope" element={<CopyDeskScopePage />} />
          <Route path="*" element={<Navigate to="/panel/redakcja" replace />} />
        </Route>

        {/* The finance workspace takes the screen over, so it is a sibling of
            the panel tree rather than a child of <DashboardLayout>. Its shell
            gates the tree on the overview request and suspends each section
            inside its own frame. */}
        <Route element={<ManagerRoute />}>
          <Route
            path="/panel/finance"
            element={
              <Suspense fallback={<EtherealLoader />}>
                <FinanceShell />
              </Suspense>
            }
          >
            <Route index element={<FinanceOverviewPage />} />
            <Route path="payables" element={<FinancePayablesPage />} />
            <Route path="sources" element={<FinanceSourcesPage />} />
            <Route path="sources/:sourceId" element={<FundingSourcePage />} />
            <Route path="projects" element={<FinanceProjectsPage />} />
            <Route path="exports" element={<FinanceExportsPage />} />
            <Route path="*" element={<Navigate to="/panel/finance" replace />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/panel" replace />} />
    </Route>,
  ),
);
