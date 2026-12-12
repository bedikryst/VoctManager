/**
 * @file SiteCursor.tsx
 * @description Renders the element the site cursor paints its loupe and scrub time on, and wires
 *  the hook that drives the native marks (hooks/useSiteCursor).
 * @module widgets/landing/SiteCursor
 */

import { useRef } from "react";

import { useSiteCursor } from "./hooks/useSiteCursor";

export function SiteCursor(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useSiteCursor(ref);
  return <div ref={ref} className="site-cursor" aria-hidden="true" />;
}
