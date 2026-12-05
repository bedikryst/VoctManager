/**
 * @file PanelRouteWait.tsx
 * @description The phone's route hand stays mounted while auth, a route chunk or
 * the home query takes over the same wait. The desk has space for a local hand.
 */

import { createContext, useCallback, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useIsShellDesk } from "@/shared/lib/dom/useMediaQuery";
import { EtherealLoader } from "./EtherealLoader";

const RouteWaitContext = createContext<(() => () => void) | null>(null);

export function PanelRouteWaitProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const desk = useIsShellDesk();
  const [waits, setWaits] = useState(0);
  const register = useCallback(() => {
    setWaits(count => count + 1);
    return () => setWaits(count => count - 1);
  }, []);

  return (
    <RouteWaitContext.Provider value={desk ? null : register}>
      {children}
      {!desk && waits > 0 && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
          <EtherealLoader fullHeight={false} message={t("shared.loader.opening_panel")} />
        </div>
      )}
    </RouteWaitContext.Provider>
  );
}

export function PanelRouteWait({ fullHeight = true }: { fullHeight?: boolean }) {
  const register = useContext(RouteWaitContext);
  useLayoutEffect(() => register?.(), [register]);
  return register ? null : <EtherealLoader fullHeight={fullHeight} />;
}
