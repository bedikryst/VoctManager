/**
 * @file Portal.tsx
 * @description Renders children into `document.body`, escaping the page's
 * stacking context. Bottom-anchored floating surfaces (save bars, autosave
 * pills, the practice mini-player) MUST use this: rendered inline they live
 * inside the sheet, under the page transition that animates transform and
 * opacity. While a transform stands on an ancestor, that ancestor is the
 * containing block of a `position: fixed` child and opens a stacking context,
 * so the bar rides with the page, is clipped by it, and its `z-dock-bar` ranks
 * only inside it. Portalling to <body> puts it in the root stacking context,
 * fixed to the window, where its z-index actually wins. React context still
 * flows through the React tree, so hooks/providers keep working across the seam.
 * Inside a `SidePanel` it renders into the panel's layer instead
 * (`portalContainer.ts`).
 * @module shared/lib/dom/Portal
 */

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { usePortalContainer } from "./portalContainer";

export interface PortalProps {
  readonly children: React.ReactNode;
}

export const Portal = ({ children }: PortalProps): React.ReactPortal | null => {
  const [mounted, setMounted] = useState(false);
  const container = usePortalContainer();

  useEffect(() => setMounted(true), []);

  if (!mounted) return null;

  return createPortal(children, container);
};

Portal.displayName = "Portal";
