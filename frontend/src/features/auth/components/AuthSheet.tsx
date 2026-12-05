/**
 * @file AuthSheet.tsx
 * @description The paper a threshold screen is written on: a square sheet of
 * alabaster with `shadow-paper` on the desk, the material of every record and
 * dialog behind the sign-in (`.ai/04` § The desk, "What one works on is
 * paper"). No radius, rim, glass or glow, so the first surface a member meets
 * is the one they will work on.
 *
 * `AuthSheet` is the sheet alone (the activation form beside its greeting);
 * `AuthThreshold` is the solitary composition the sign-in, the reset and a
 * closed or finished activation share: the wordmark, then the sheet, at one
 * width, so the last screen of one journey and the first of the next are the
 * same object. Both rise into place on the compositor.
 * @module features/auth/components/AuthSheet
 */

import React from "react";
import { motion } from "framer-motion";
import { cn } from "@/shared/lib/utils";
import { EASE } from "@/shared/ui/kinematics/motion-presets";
import { AuthBrand } from "@features/auth/components/AuthBrand";

/** A step of the entrance: fades in while rising `travel` px. */
const rise = (travel: number, delay: number) =>
  ({
    initial: { opacity: 0, transform: `translateY(${travel}px)` },
    animate: { opacity: 1, transform: "translateY(0px)" },
    transition: { duration: 0.6, delay, ease: EASE.buttery },
  }) as const;

interface AuthSheetProps {
  readonly children: React.ReactNode;
  /** Seconds before it rises: the sheet follows what stands above or beside it. */
  readonly delay?: number;
  readonly className?: string;
}

export const AuthSheet = ({
  children,
  delay = 0.1,
  className,
}: AuthSheetProps): React.JSX.Element => (
  <motion.div
    {...rise(18, delay)}
    className={cn("bg-ethereal-alabaster px-6 py-8 shadow-paper sm:px-10 sm:py-10", className)}
  >
    {children}
  </motion.div>
);

interface AuthThresholdProps {
  /** The line under the wordmark. */
  readonly tagline: string;
  readonly children: React.ReactNode;
}

export const AuthThreshold = ({
  tagline,
  children,
}: AuthThresholdProps): React.JSX.Element => (
  <div className="w-full max-w-[26rem]">
    <motion.div {...rise(12, 0)} className="mb-9 flex flex-col items-center">
      <AuthBrand tagline={tagline} />
    </motion.div>
    <AuthSheet>{children}</AuthSheet>
  </div>
);
