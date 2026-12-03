/**
 * @file SidePanel.tsx
 * @description The shell of a long record or an editor opened from a list: a
 * sheet of paper on the right edge of the shell's sheet, its full height, the
 * sheet's whole width below its width cap. It lies on `SheetOverlay`: inside
 * the sheet, under the cover's bar, over a 7 % veil, since seeing the list is
 * the reason for a panel; the cover stays live.
 *
 * Every way out (the veil, Escape, the close button, a click on the cover)
 * closes it through `onClose`, and with `isDirty` each asks first, so an editor
 * never draws its own "unsaved changes" question.
 * @module shared/ui/composites/SidePanel
 */

import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { motion, type Transition } from "framer-motion";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { SheetOverlay } from "./SheetOverlay";

/**
 * The width cap from `sm` up: `md` 28 rem, a short form (a collaborator);
 * `lg` 36 rem, a record or a long form (an artist); `xl` 42 rem, a form
 * holding a map (a venue).
 */
export type SidePanelSize = "md" | "lg" | "xl";

const SIZE_CLASS: Record<SidePanelSize, string> = {
  md: "sm:max-w-md",
  lg: "sm:max-w-xl",
  xl: "sm:max-w-2xl",
};

const ENTER: Transition = { type: "spring", damping: 26, stiffness: 220 };
/** A short ease-in: the entrance spring's settling tail would hold the panel
 *  on screen after it has visibly left. */
const EXIT: Transition = { duration: 0.22, ease: "circIn" };

export interface SidePanelProps {
  readonly isOpen: boolean;
  /** Closes the panel; with `isDirty`, only once the manager agrees. */
  readonly onClose: () => void;
  /** Unsaved changes: every way out asks first. */
  readonly isDirty?: boolean;
  /** The record's name or the editor's title; also the dialog's name. */
  readonly title: React.ReactNode;
  /** One muted line under the title, running on under the actions: beside
   *  three icon buttons on a phone it would wrap into a narrow column. */
  readonly byline?: React.ReactNode;
  /** Before the title, from `sm` up: an avatar. On a phone its width goes to
   *  the title, which would otherwise break a two-word name. */
  readonly leading?: React.ReactNode;
  /** Beside the close button: at most one icon button and one menu, as on a
   *  `RecordRow`. */
  readonly actions?: React.ReactNode;
  /** Pinned under the body: an editor's one submit. A submit here sits outside
   *  the form and names it with `form`. */
  readonly footer?: React.ReactNode;
  readonly size?: SidePanelSize;
  readonly children: React.ReactNode;
}

export const SidePanel = ({
  isOpen,
  onClose,
  isDirty = false,
  title,
  byline,
  leading,
  actions,
  footer,
  size = "lg",
  children,
}: SidePanelProps): React.JSX.Element => {
  const { t } = useTranslation();

  return (
    <SheetOverlay isOpen={isOpen} onClose={onClose} isDirty={isDirty} veil="panel">
      <motion.section
        data-overlay-surface=""
        initial={{ transform: "translateX(100%)" }}
        animate={{ transform: "translateX(0%)" }}
        exit={{ transform: "translateX(100%)", transition: EXIT }}
        transition={ENTER}
        className={cn(
          // A sheet of paper laid over the list: its cast is its edge, so it
          // carries no rim of its own.
          "absolute inset-y-0 right-0 flex w-full flex-col bg-ethereal-alabaster shadow-paper",
          SIZE_CLASS[size],
        )}
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-hairline px-5 py-3 md:px-6">
          {leading && <div className="hidden shrink-0 sm:flex">{leading}</div>}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-3">
              <Dialog.Title asChild>
                <Text as="h2" size="lg" weight="semibold" className="min-w-0 flex-1 py-1 wrap-break-word">
                  {title}
                </Text>
              </Dialog.Title>
              {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
              <Dialog.Close asChild>
                <Button
                  variant="icon"
                  size="icon"
                  className="-mr-2 shrink-0"
                  aria-label={t("common.actions.close", "Zamknij")}
                >
                  <X size={18} aria-hidden="true" />
                </Button>
              </Dialog.Close>
            </div>
            {byline && (
              <Text as="div" size="sm" color="muted" className="-mt-1 pb-1">
                {byline}
              </Text>
            )}
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 md:p-6">{children}</div>

        {footer && <div className="shrink-0 border-t border-hairline px-5 py-4 md:px-6">{footer}</div>}
      </motion.section>
    </SheetOverlay>
  );
};
