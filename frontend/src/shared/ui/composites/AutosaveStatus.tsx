/**
 * @file AutosaveStatus.tsx
 * @description Passive save status for instant-save work areas.
 * Shares the anchor of `EditorActionBar` so a single screen region answers
 * "is my work saved?" across the whole hub: deferred surfaces show the action
 * bar ("Unsaved changes → Save"), instant surfaces show this autosave pill
 * ("Saving…" → "Saved"). Failures are intentionally NOT shown here — they stay
 * in the dedicated red toast channel so a transient success never masks an error.
 * @module shared/ui/composites/AutosaveStatus
 */

import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AnimatePresence, motion } from "framer-motion";
import { Check } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { Portal } from "@/shared/lib/dom/Portal";
import { useBottomBarSlot } from "@/shared/lib/dom/useBottomBarSlot";
import { Text } from "@/shared/ui/primitives/typography";

export interface AutosaveStatusProps {
  /** True while at least one autosave mutation for this surface is in flight. */
  isSaving: boolean;
  /** Suppress the success confirmation when a save in the batch failed. */
  saveFailed?: boolean;
  /** Document headers can render the status in flow. */
  placement?: "dock" | "inline";
  /** How long the "Saved" confirmation lingers after saving settles (ms). */
  savedLingerMs?: number;
  /** Optional extra class for the floating wrapper. */
  className?: string;
}

type Phase = "idle" | "saving" | "saved";

/** The bulk bar's entrance: the transform as one string, so it runs on the compositor. */
const EASE = { duration: 0.3, ease: [0.16, 1, 0.3, 1] as const };

export const AutosaveStatus = ({
  isSaving,
  saveFailed = false,
  placement = "dock",
  savedLingerMs = 1800,
  className,
}: AutosaveStatusProps): React.JSX.Element => {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<Phase>("idle");
  const wasSaving = useRef(false);

  useEffect(() => {
    if (isSaving) {
      wasSaving.current = true;
      setPhase("saving");
      return;
    }

    if (!wasSaving.current) {
      return;
    }

    // Saving just settled — show a brief confirmation, then fade to idle.
    wasSaving.current = false;
    setPhase(saveFailed ? "idle" : "saved");
    const timeoutId = window.setTimeout(() => setPhase("idle"), savedLingerMs);
    return () => window.clearTimeout(timeoutId);
  }, [isSaving, saveFailed, savedLingerMs]);

  const isSavingPhase = phase === "saving";
  const label = isSavingPhase
    ? t("common.autosave.saving", "Zapisywanie…")
    : t("common.autosave.saved", "Zapisano");

  if (placement === "inline") {
    return (
      <Text as="span" size="sm" color="graphite" role="status" className={className}>
        {phase !== "idle" ? label : null}
      </Text>
    );
  }

  return <DockAutosaveStatus phase={phase} label={label} className={className} />;
};

const DockAutosaveStatus = ({ phase, label, className }: {
  phase: Phase;
  label: string;
  className?: string;
}): React.JSX.Element => {
  // Passive: it moves the shell's ambient column, never the sheet's length.
  const slotRef = useBottomBarSlot({ passive: true });
  const isSavingPhase = phase === "saving";

  return (
    <Portal>
    <AnimatePresence>
      {phase !== "idle" && (
        <motion.div
          key="autosave-status"
          ref={slotRef}
          role="status"
          aria-live="polite"
          initial={{ transform: "translateY(60px)", opacity: 0 }}
          animate={{ transform: "translateY(0px)", opacity: 1 }}
          exit={{ transform: "translateY(60px)", opacity: 0 }}
          transition={EASE}
          className={cn(
            "pointer-events-none fixed inset-x-0 bottom-dock z-dock-bar mx-auto flex w-fit items-center gap-2 rounded-nested border border-hairline-strong bg-ethereal-alabaster px-4 py-2 shadow-glass-solid",
            className,
          )}
        >
          {!isSavingPhase && (
            <Check size={14} strokeWidth={2.5} className="text-ethereal-sage" aria-hidden="true" />
          )}
          <Text as="span" size="sm" color="graphite">
            {label}
          </Text>
        </motion.div>
      )}
    </AnimatePresence>
    </Portal>
  );
};
