/**
 * @file PageTransition.tsx
 * @description The panel's route entrance — the ONE ramp a page is allowed.
 *
 * It carries the ink law (`INK` in motion-presets): the page waits at half-ink
 * and is inked to full, and it does not travel. A surface that entered from
 * `opacity: 0` was a hole that then filled itself in, and for the length of a
 * `y` it was a composited layer per page; neither buys anything a reader wants.
 *
 * There is deliberately no `exit`. Nothing above this wraps it in an
 * `AnimatePresence`, so an exit variant would be dead configuration — and under
 * the law the outgoing page has nowhere to fade TO. The shell hands over by
 * remounting on its route key; this is the arrival half, and the only half.
 *
 * @module shared/ui/kinematics/PageTransition
 */

import React, { useEffect } from "react";
import { motion } from "framer-motion";

import { cn } from "@/shared/lib/utils";
import { scrollPageToTop } from "@/shared/lib/dom/pageScroller";
import { INK } from "./motion-presets";

interface PageTransitionProps {
  children: React.ReactNode;
  /**
   * Layout escape hatch, merged through `cn()`. The page grows to fill the
   * column it stands in (the shell's sheet), so a short page still reaches the
   * sheet's foot; outside a flex column the growth does nothing.
   */
  className?: string;
}

export const PageTransition = ({
  children,
  className,
}: PageTransitionProps): React.JSX.Element => {
  useEffect(() => {
    scrollPageToTop();
  }, []);

  return (
    <motion.div
      initial={{ opacity: INK.half }}
      animate={{ opacity: 1 }}
      transition={{ duration: INK.in, ease: INK.ease }}
      className={cn("w-full flex-1", className)}
    >
      {children}
    </motion.div>
  );
};
