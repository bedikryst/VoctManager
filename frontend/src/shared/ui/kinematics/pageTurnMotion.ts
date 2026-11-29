/**
 * @file pageTurnMotion.ts
 * @description How a sheet's page changes beside its index, as the accepted
 * mock plays it. The old page leaves in 140 ms (ease-in) and the new one
 * arrives in 340 ms (ease-ink). A turn (`pageTurnOf`) travels 18 px: forward,
 * the old page goes left and the new one comes from the right; back, the
 * other way. Any other move fades the old page where it stands and raises the
 * new one 6 px into place. Transform as a whole string and opacity, so the
 * compositor runs it.
 *
 * Pass the direction as `custom` to both `AnimatePresence` and the page, so a
 * leaving page turns the way the arriving one does.
 * @module shared/ui/kinematics/pageTurnMotion
 */

import type { Variants } from "framer-motion";

import type { PageTurnDirection } from "@/shared/lib/navigation/pageTurn";

import { INK } from "./motion-presets";

const TRAVEL_PX = 18;
const RISE_PX = 6;
const EASE_IN = [0.4, 0, 1, 1] as const;

const at = (x: number, y: number): string => `translate(${x}px, ${y}px)`;

export const PAGE_TURN_VARIANTS: Variants = {
  enter: (direction: PageTurnDirection) => ({
    opacity: 0,
    transform: direction ? at(TRAVEL_PX * direction, 0) : at(0, RISE_PX),
  }),
  center: {
    opacity: 1,
    transform: at(0, 0),
    transition: { duration: 0.34, ease: INK.ease },
  },
  exit: (direction: PageTurnDirection) => ({
    opacity: 0,
    transform: at(-TRAVEL_PX * direction, 0),
    transition: { duration: 0.14, ease: EASE_IN },
  }),
};
