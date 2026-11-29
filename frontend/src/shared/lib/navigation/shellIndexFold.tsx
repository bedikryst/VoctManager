/**
 * @file shellIndexFold.tsx
 * @description The index folded into the open shelf tab. From the desk's
 * switch (1024 px) to the column's (1280 px) a sheet has no room for its index
 * beside the page, so the index folds into the tab that opened the sheet: the
 * tab grows a caret, and clicking it drops the index as a slip joined to the
 * tab's paper. Two parties meet here. The cover draws the tab and owns this
 * state (`useShellIndexFoldState`, handed down by `ShellIndexFoldProvider`);
 * the sheet holds the index (`ShellSheet`) and registers it while it is
 * folded. A sheet whose project has no tab on the shelf (a finished one) has
 * nothing to fold into, and keeps its column. The slip closes on any change of
 * address, so choosing an entry closes it.
 * @module shared/lib/navigation/shellIndexFold
 */

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

export interface ShellIndexFold {
  /** The shelf has an open tab for the index to fold into. */
  readonly canFold: boolean;
  /** A sheet on screen has folded its index into the open tab. */
  readonly hasIndex: boolean;
  readonly isOpen: boolean;
  readonly toggle: () => void;
  readonly close: () => void;
  /** Held by the sheet while its index is folded; returns the release. */
  readonly register: () => () => void;
  /** The open tab, which the slip hangs from. */
  readonly anchorRef: React.RefObject<HTMLElement | null>;
}

const ShellIndexFoldContext = createContext<ShellIndexFold | null>(null);

export const useShellIndexFoldState = (canFold: boolean): ShellIndexFold => {
  const { pathname } = useLocation();
  const anchorRef = useRef<HTMLElement | null>(null);
  const [holders, setHolders] = useState(0);
  // The address the slip was opened on: a slip belongs to one page, and any
  // move (an entry chosen in it, a link elsewhere) leaves it behind closed.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const hasIndex = canFold && holders > 0;
  const isOpen = hasIndex && openOn === pathname;

  const toggle = useCallback(
    () => setOpenOn((current) => (current === pathname ? null : pathname)),
    [pathname],
  );
  const close = useCallback(() => setOpenOn(null), []);
  const register = useCallback(() => {
    setHolders((count) => count + 1);
    return () => setHolders((count) => count - 1);
  }, []);

  return useMemo<ShellIndexFold>(
    () => ({ canFold, hasIndex, isOpen, toggle, close, register, anchorRef }),
    [canFold, hasIndex, isOpen, toggle, close, register],
  );
};

export const ShellIndexFoldProvider = ({
  value,
  children,
}: {
  readonly value: ShellIndexFold;
  readonly children: React.ReactNode;
}): React.JSX.Element => <ShellIndexFoldContext.Provider value={value}>{children}</ShellIndexFoldContext.Provider>;

/** The fold, or null outside the panel's cover (a page rendered on its own). */
export const useShellIndexFold = (): ShellIndexFold | null => useContext(ShellIndexFoldContext);
