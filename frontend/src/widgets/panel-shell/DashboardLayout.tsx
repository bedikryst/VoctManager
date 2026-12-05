/**
 * @file DashboardLayout.tsx
 * @description Master shell for the VoctManager Dashboard.
 * Implements the Persistent App Shell pattern. The cover (`ShellCover`) frames
 * every route and the page is laid in its sheet, where it scrolls; each page
 * owns its own entrance (`PageTransition`), and the shell decides only WHEN a
 * route is a new mount. A route's `handle` picks its layout (`routeHandle.ts`):
 * the default keeps the page's padding and width cap inside the sheet; `bleed`
 * drops both and fills the sheet edge to edge.
 * @module widgets/panel-shell/DashboardLayout
 */

import React, { Suspense, useEffect, useState } from "react";
import { useLocation, useMatches, useOutlet } from "react-router-dom";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

import { useAuth } from "@/app/providers/AuthProvider";
import type { AuthUser } from "@/shared/auth/auth.types";
import { isArtist, isManager } from "@/shared/auth/rbac";
import { HANDBOOK_PATH, isUnderPath } from "@/shared/config/navigation/dashboard.config";
import { ShellCover } from "./ShellCover";
import { panelLayoutOf } from "./routeHandle";
import { PanelErrorBoundary } from "@/app/router/PanelErrorBoundary";
import { CommandPaletteProvider } from "./command/CommandPaletteProvider";
import { NotesPanelProvider } from "./notes/NotesPanelProvider";
import { PanelRouteWait } from "@/shared/ui/kinematics/PanelRouteWait";
import { usePushDeviceSync } from "@/features/notifications/hooks/usePushDeviceSync";
import { usePushNudgeHost } from "@/features/notifications/hooks/usePushNudgeHost";
import { usePushLiveRefresh } from "@/features/notifications/hooks/usePushLiveRefresh";
import { usePushOpened } from "@/features/notifications/hooks/usePushOpened";
import { usePushTraySync } from "@/features/notifications/hooks/usePushTraySync";
import { ProjectInvitationDialog } from "@/features/notifications/components/ProjectInvitationDialog";
import { DelegationBriefingDialog } from "@/features/notifications/components/DelegationBriefingDialog";
import { CustomAdminMessageToast } from "@/features/notifications/components/CustomAdminMessageToast";
import { FeedbackDock } from "@/features/feedback/components/FeedbackDock";
import { useFirstRunTakeover } from "@/features/dashboard/hooks/useFirstRunTakeover";
import {
  VocalRangeScreen,
  type VocalRangeEntrance,
} from "@/features/vocal-range/components/VocalRangeScreen";
import { snoozeVocalRangePrompt } from "@/features/vocal-range/lib/vocalRangeSession";
import { useBottomBarHeight, useBottomBarReserve } from "@/shared/lib/dom/useBottomBarSlot";
import { rememberWorkspace } from "@/shared/lib/navigation/lastWorkspace";
import { useOfflineSync } from "@/shared/offline/useOfflineSync";
import { OfflineStatusBadge } from "@/shared/offline/OfflineStatusBadge";
import { AppUpdatePrompt } from "@/shared/pwa/AppUpdatePrompt";
import { InstallAppPrompt } from "@/shared/pwa/InstallAppPrompt";

export interface DashboardRoutePreloader {
  readonly preload: () => Promise<unknown>;
  readonly scope?: "manager";
}

export interface DashboardDataPreloader {
  readonly preload: (context: {
    readonly queryClient: QueryClient;
    readonly user: AuthUser;
  }) => Promise<unknown>;
  readonly scope?: "artist" | "manager";
}

interface DashboardLayoutProps {
  readonly routePreloaders?: readonly DashboardRoutePreloader[];
  readonly dataPreloaders?: readonly DashboardDataPreloader[];
}

const EMPTY_ROUTE_PRELOADERS: readonly DashboardRoutePreloader[] = [];
const EMPTY_DATA_PRELOADERS: readonly DashboardDataPreloader[] = [];
const ROUTE_PRELOAD_IDLE_TIMEOUT_MS = 2500;
const ROUTE_PRELOAD_FALLBACK_DELAY_MS = 600;
const DATA_PRELOAD_IDLE_TIMEOUT_MS = 1200;
const DATA_PRELOAD_FALLBACK_DELAY_MS = 120;

const FINANCE_PATH = "/panel/finance";

/** Biuro's places, laid in one sheet (`OfficeSheet`). */
const OFFICE_PATHS = [FINANCE_PATH, "/panel/locations", HANDBOOK_PATH, "/panel/redakcja"] as const;

/**
 * The remount boundary of the routed page. Places whose sub-routes render
 * inside one standing layout share a key, so moving between them keeps it
 * mounted (its index, its header, its loaded data) and lets it animate the
 * change itself: a project's sheet and a singer's (the index stays, the page
 * turns), Biuro's places (one index), the settings sections, and the
 * messages inbox, where the route only picks the conversation the right pane
 * shows. Every other route keeps its full path and remounts.
 */
const transitionKeyOf = (pathname: string): string => {
  const standing =
    /^(\/panel\/projects\/[^/]+|\/panel\/materials\/[^/]+|\/panel\/settings|\/panel\/messages)/.exec(pathname);
  if (standing) return standing[1];
  if (OFFICE_PATHS.some((prefix) => isUnderPath(pathname, prefix))) return "office";
  return pathname;
};

const DashboardRouteFallback = (): React.JSX.Element => (
  <div className="flex min-h-105 w-full items-center justify-center">
    <PanelRouteWait fullHeight={false} />
  </div>
);

export const DashboardLayout = ({
  routePreloaders = EMPTY_ROUTE_PRELOADERS,
  dataPreloaders = EMPTY_DATA_PRELOADERS,
}: DashboardLayoutProps): React.JSX.Element => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const queryClient = useQueryClient();
  const offlineSync = useOfflineSync();
  const dockBarHeight = useBottomBarHeight();
  const dockBarReserve = useBottomBarReserve();
  // Repairs a push subscription the server has stopped honouring. Here rather
  // than in the settings tab, because a member whose device row went inactive
  // has no symptom that would send them there.
  usePushDeviceSync();
  // Contextual "enable push here" offers are raised by features at the moment
  // push would have helped; the shell owns the controller that answers them.
  const pushNudgeSheet = usePushNudgeHost();
  // A push lands before the polled queries notice: reconcile the caches it
  // speaks for, so the banner and the panel never disagree.
  usePushLiveRefresh();
  // A tapped push reads the rows it spoke for; the tray and the app-icon badge
  // follow the bell from then on.
  usePushOpened();
  usePushTraySync();
  const canPreloadArtistRoutes = isArtist(user);
  const canPreloadManagerRoutes = isManager(user);
  // A full-screen first-run moment (the chorister's welcome, then the
  // vocal-range prompt) owns the install ask while it is up, so the ambient
  // pill stays quiet behind it. The conductor's concierge is an inline panel
  // and takes nothing over, so the pill can sit alongside it.
  const takeover = useFirstRunTakeover();
  // How the prompt enters depends on what is on screen when it falls due. On
  // the shell's first render with a user (login, app open, reload) it is the
  // curtain, and the panel assembling under it is never seen. After the
  // welcome it opens over the welcome's own scene, already lit. Later in a
  // session (the snooze ran out) it fades in over the panel. Tracked as state
  // adjusted during render, so the prompt's first frame already knows.
  const hasUser = user !== null;
  const [previous, setPrevious] = useState({ takeover, hasUser });
  const [promptEntrance, setPromptEntrance] = useState<VocalRangeEntrance>(
    takeover === "vocal-range" ? "curtain" : "over",
  );
  if (takeover !== previous.takeover || hasUser !== previous.hasUser) {
    setPrevious({ takeover, hasUser });
    if (takeover === "vocal-range" && previous.takeover !== "vocal-range") {
      setPromptEntrance(
        previous.takeover === "welcome"
          ? "lit"
          : previous.hasUser
            ? "over"
            : "curtain",
      );
    }
  }

  const outlet = useOutlet();
  const panelLayout = panelLayoutOf(useMatches());
  // A work surface that composes the desk edge to edge (`routeHandle.ts`).
  const isBleed = panelLayout === "bleed";

  const transitionKey = transitionKeyOf(location.pathname);

  useEffect(() => {
    document.body.classList.add("admin-mode");
    return () => document.body.classList.remove("admin-mode");
  }, []);

  // A board member who works only in Finanse signs in there next time.
  useEffect(() => {
    rememberWorkspace(isUnderPath(location.pathname, FINANCE_PATH) ? "finance" : "panel");
  }, [location.pathname]);

  useEffect(() => {
    if (routePreloaders.length === 0) return;

    const preloadEligibleRoutes = () => {
      const preloadTasks = routePreloaders
        .filter(
          ({ scope }) => scope !== "manager" || canPreloadManagerRoutes,
        )
        .map(({ preload }) => preload());

      void Promise.allSettled(preloadTasks);
    };

    const scheduleIdleCallback =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback.bind(window)
        : undefined;
    const cancelScheduledIdleCallback =
      typeof window.cancelIdleCallback === "function"
        ? window.cancelIdleCallback.bind(window)
        : undefined;

    if (scheduleIdleCallback && cancelScheduledIdleCallback) {
      const idleCallbackId = scheduleIdleCallback(preloadEligibleRoutes, {
        timeout: ROUTE_PRELOAD_IDLE_TIMEOUT_MS,
      });

      return () => cancelScheduledIdleCallback(idleCallbackId);
    }

    const timeoutId = window.setTimeout(
      preloadEligibleRoutes,
      ROUTE_PRELOAD_FALLBACK_DELAY_MS,
    );

    return () => window.clearTimeout(timeoutId);
  }, [canPreloadManagerRoutes, routePreloaders]);

  useEffect(() => {
    if (!user || dataPreloaders.length === 0) return;

    const preloadEligibleData = () => {
      const preloadTasks = dataPreloaders
        .filter(({ scope }) => {
          if (scope === "manager") return canPreloadManagerRoutes;
          if (scope === "artist") return canPreloadArtistRoutes;
          return true;
        })
        .map(({ preload }) => preload({ queryClient, user }));

      void Promise.allSettled(preloadTasks);
    };

    const scheduleIdleCallback =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback.bind(window)
        : undefined;
    const cancelScheduledIdleCallback =
      typeof window.cancelIdleCallback === "function"
        ? window.cancelIdleCallback.bind(window)
        : undefined;

    if (scheduleIdleCallback && cancelScheduledIdleCallback) {
      const idleCallbackId = scheduleIdleCallback(preloadEligibleData, {
        timeout: DATA_PRELOAD_IDLE_TIMEOUT_MS,
      });

      return () => cancelScheduledIdleCallback(idleCallbackId);
    }

    const timeoutId = window.setTimeout(
      preloadEligibleData,
      DATA_PRELOAD_FALLBACK_DELAY_MS,
    );

    return () => window.clearTimeout(timeoutId);
  }, [
    canPreloadArtistRoutes,
    canPreloadManagerRoutes,
    dataPreloaders,
    queryClient,
    user,
  ]);

  return (
    <NotesPanelProvider>
    <CommandPaletteProvider user={user}>
    <>
    <ShellCover user={user} logout={logout}>
      {/* The column starts at the sheet's left edge and fills it: lists, tables
          and registers take the sheet's width at every size, and a row's empty
          middle is the row's composition to solve, never a narrower list. Only
          prose keeps a reading measure, set by the page that holds it. */}
      <div
        className={
          isBleed
            ? "relative flex min-h-full w-full flex-col"
            : "relative flex min-h-full w-full flex-col px-4 pb-8 pt-5 sm:px-6 lg:px-16 lg:pb-12 lg:pt-10"
        }
      >
        <PanelErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<DashboardRouteFallback />}>
            {/* The key is the remount boundary and nothing else; see the
                `transitionKey` note above for which routes share one. The page
                owns its own arrival (`PageTransition`), which runs whether or
                not the route's chunk had to be fetched first. */}
            <div key={transitionKey} className="flex w-full flex-1 flex-col">
              {outlet}
            </div>
          </Suspense>
        </PanelErrorBoundary>
      </div>
      {/* While a bar holding controls (bulk, ordering, review, save, the
          player) floats over the sheet, the sheet scrolls that much further,
          so the last row of a list too short to scroll can still be brought
          out from under it. */}
      {dockBarReserve > 0 && (
        <div
          aria-hidden="true"
          className="shrink-0"
          style={{ height: `calc(${dockBarReserve}px + var(--bottom-dock-gap) + 0.75rem)` }}
        />
      )}
      {/* Inside the cover so they lie on the sheet like every dialog: their
          layer portals into the cover's overlay slot, and only the page under
          them goes inert. The briefing waits behind the invitation: a question
          that needs an answer goes before an instruction that needs reading. */}
      <ProjectInvitationDialog />
      <DelegationBriefingDialog />
    </ShellCover>
      {/* Mounted here, not on the dashboard, because the prompt is due at any
          route the panel opens on; the welcome that precedes it hands over
          through `useFirstRunTakeover`. */}
      <VocalRangeScreen
        open={takeover === "vocal-range"}
        mode="prompt"
        entrance={promptEntrance}
        onClose={snoozeVocalRangePrompt}
      />
      <CustomAdminMessageToast />
      {pushNudgeSheet}
      {/* The shell's ambient column — offline badge, update and install
          prompts — stacked so they can never overlap each other,
          clear of the phone's bottom bar (safe-area aware). Lives at body level already,
          so no Portal is needed here.

          `--dock-bar-h` is the measured height of whatever contextual bar (save,
          autosave, bulk, practice player) currently owns the band below; the
          `floating-dock` utility rides above it and settles back when it leaves.
          Ambient yields to what the member is doing, and neither one covers the
          other. The column is transparent to pointers: it spans the full width
          and every child re-arms its own hit area, so without this it would
          swallow taps meant for the page beneath.

          From 1024 px its right edge stops at a pinned notes rail, the same
          `--rail-pad` the sheet's margin reads: the pills centre over the page. */}
      <div
        className="pointer-events-none floating-dock fixed inset-x-0 z-40 flex flex-col items-center gap-2 lg:right-[var(--rail-pad,0px)]"
        style={{ "--dock-bar-h": `${dockBarHeight}px` } as React.CSSProperties}
      >
        <OfflineStatusBadge {...offlineSync} />
        {/* Above the install ask: this one is about the app the member is using
            right now, and it appears only in the minutes after a deploy. */}
        <AppUpdatePrompt />
        {/* A full-screen first-run moment owns the install ask while it's on
            screen — the ambient pill stays quiet until the member has crossed the
            threshold, then resumes its own cadence. One install nudge at a time. */}
        {takeover === null && <InstallAppPrompt />}
      </div>
      <FeedbackDock />
    </>
    </CommandPaletteProvider>
    </NotesPanelProvider>
  );
};

DashboardLayout.displayName = "DashboardLayout";
