/**
 * @file Tooltip.tsx
 * @description A short name for a control that shows only its glyph (the
 * cover's tools below 1600 px, the notes rail, icon buttons), on hover and
 * keyboard focus. A Radix tooltip,
 * so it never opens on touch; a term that must reveal on touch is a
 * `GlossaryTerm`. Focus opens it only when the focus is visible: focus that a
 * closing surface hands back after a tap or a click would open a name nobody
 * asked for, and on touch it would stay until the next tap.
 * @module shared/ui/primitives/Tooltip
 */

import React, { useEffect, useRef, useState } from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { motion, AnimatePresence } from "framer-motion";
import { Label } from "./typography";

export const TooltipProvider = TooltipPrimitive.Provider;

interface TooltipProps {
  children: React.ReactNode;
  content: string;
  side?: "top" | "right" | "bottom" | "left";
  disabled?: boolean;
}

// The transform as one string, so framer hands it to the compositor (WAAPI);
// `x`/`y`/`scale` as separate keys would run on the main thread.
const INITIAL_PROPS = {
  top: { opacity: 0, transform: "translateY(6px) scale(0.96)" },
  right: { opacity: 0, transform: "translateX(-6px) scale(0.96)" },
  bottom: { opacity: 0, transform: "translateY(-6px) scale(0.96)" },
  left: { opacity: 0, transform: "translateX(6px) scale(0.96)" },
} as const;

const RESTING = { opacity: 1, transform: "translate(0px, 0px) scale(1)" } as const;

export const Tooltip = ({
  children,
  content,
  side = "right",
  disabled = false,
}: TooltipProps): React.JSX.Element => {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // A tooltip that becomes redundant while open (its label appeared beside the
  // trigger) closes at once.
  useEffect(() => {
    if (disabled) {
      setIsOpen(false);
    }
  }, [disabled]);

  const handleOpenChange = (open: boolean) => {
    if (disabled) {
      setIsOpen(false);
      return;
    }
    const trigger = triggerRef.current;
    if (
      open &&
      trigger &&
      !trigger.matches(":hover") &&
      !trigger.matches(":focus-visible") &&
      !trigger.querySelector(":focus-visible")
    ) {
      return;
    }
    setIsOpen(open);
  };

  return (
    <TooltipPrimitive.Root
      open={isOpen}
      onOpenChange={handleOpenChange}
      delayDuration={10}
    >
      <TooltipPrimitive.Trigger ref={triggerRef} asChild>
        {children}
      </TooltipPrimitive.Trigger>

      <AnimatePresence>
        {isOpen && !disabled && (
          <TooltipPrimitive.Portal forceMount key="tooltip-portal">
            <TooltipPrimitive.Content
              forceMount
              side={side}
              sideOffset={10}
              className="z-popover pointer-events-none"
            >
              {/* A slip of paper: the sheet's alabaster with paper's small
                  cast, square, its label in ink. */}
              <motion.div
                initial={INITIAL_PROPS[side]}
                animate={RESTING}
                exit={INITIAL_PROPS[side]}
                transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
                className="relative bg-ethereal-alabaster px-2.5 py-1.5 shadow-folio"
              >
                <Label size="sm" weight="medium" color="default" className="whitespace-nowrap">
                  {content}
                </Label>
              </motion.div>
            </TooltipPrimitive.Content>
          </TooltipPrimitive.Portal>
        )}
      </AnimatePresence>
    </TooltipPrimitive.Root>
  );
};
