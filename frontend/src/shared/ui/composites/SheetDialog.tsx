/**
 * @file SheetDialog.tsx
 * @description A short creation or a short record over a list (`Nowa próba`,
 * a new piece, a composer): alabaster with `shadow-paper`, laid on
 * `SheetOverlay` within the sheet over a 30 % veil. It rises 8 px as it fades
 * in (240 ms, ease-ink) and leaves in 160 ms.
 *
 * Anchored near the top, never centred: a phone keyboard covers the lower
 * half, and a dialog that grows (similar titles, a series of dates) would move
 * its field under the cursor. Its height is capped inside the sheet, and the
 * body scrolls between a fixed head (a sans title, a muted line, the close
 * button) and a fixed foot (the acts, the submit naming its form with `form`).
 * Every way out goes through `onClose`, asking first with `isDirty`.
 * @module shared/ui/composites/SheetDialog
 */

import React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { motion, type Transition } from "framer-motion";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/shared/lib/utils";
import { INK } from "@/shared/ui/kinematics/motion-presets";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { SheetOverlay } from "./SheetOverlay";

/** The width cap: `sm` 24 rem (one field), `md` 28 rem, `lg` 34 rem (a form
 *  of several sections), `xl` 42 rem (a record with a list in it). */
export type SheetDialogSize = "sm" | "md" | "lg" | "xl";

const SIZE_CLASS: Record<SheetDialogSize, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-136",
  xl: "max-w-2xl",
};

/** A creation stands an eighth down the sheet; a record, which runs longer,
 *  a twelfth. */
const ANCHOR_CLASS = {
  creation: "top-1/8 max-h-5/6",
  record: "top-1/12 max-h-7/8",
} as const;

const ENTER: Transition = { duration: 0.24, ease: INK.ease };
const EXIT: Transition = { duration: 0.16, ease: "easeIn" };

export interface SheetDialogProps {
  readonly isOpen: boolean;
  readonly onClose: () => void;
  /** Typed work: every way out asks first. */
  readonly isDirty?: boolean;
  /** A write in flight: the dialog stays until it settles. */
  readonly isBusy?: boolean;
  readonly title: React.ReactNode;
  /** One muted line under the title (the project a creation belongs to). */
  readonly description?: React.ReactNode;
  /** Before the title: a record's portrait. */
  readonly leading?: React.ReactNode;
  /** Beside the close button: a record's save state. */
  readonly actions?: React.ReactNode;
  /** The acts under the body, right-aligned; a submit names the form. */
  readonly footer?: React.ReactNode;
  readonly size?: SheetDialogSize;
  readonly anchor?: keyof typeof ANCHOR_CLASS;
  /** Where focus goes on close, when the opener does not outlive the dialog. */
  readonly returnFocusId?: string;
  /** `dialog` for a dialog nobody opened (see `SheetOverlay`). */
  readonly focusOnOpen?: "control" | "dialog";
  readonly className?: string;
  readonly children: React.ReactNode;
}

export const SheetDialog = ({
  isOpen,
  onClose,
  isDirty = false,
  isBusy = false,
  title,
  description,
  leading,
  actions,
  footer,
  size = "md",
  anchor = "creation",
  returnFocusId,
  focusOnOpen,
  className,
  children,
}: SheetDialogProps): React.JSX.Element => {
  const { t } = useTranslation();

  return (
    <SheetOverlay
      isOpen={isOpen}
      onClose={onClose}
      isDirty={isDirty}
      isBusy={isBusy}
      veil="dialog"
      isDescribed={description !== undefined}
      returnFocusId={returnFocusId}
      focusOnOpen={focusOnOpen}
    >
      {/* Both side insets plus auto margins centre it under its cap and keep
          a 16 px gutter on a phone. */}
      <motion.section
        data-overlay-surface=""
        initial={{ opacity: 0, transform: "translateY(8px)" }}
        animate={{ opacity: 1, transform: "translateY(0px)" }}
        exit={{ opacity: 0, transform: "translateY(8px)", transition: EXIT }}
        transition={ENTER}
        className={cn(
          "absolute inset-x-4 mx-auto flex flex-col rounded-nested bg-ethereal-alabaster shadow-paper",
          SIZE_CLASS[size],
          ANCHOR_CLASS[anchor],
          className,
        )}
      >
        <header className="flex shrink-0 items-start gap-3 px-5 pb-1 pt-5 md:px-6">
          {leading && <div className="shrink-0 self-center">{leading}</div>}
          <div className="min-w-0 flex-1 self-center">
            <Dialog.Title asChild>
              <Text as="h2" size="lg" weight="semibold" className="wrap-break-word">
                {title}
              </Text>
            </Dialog.Title>
            {description !== undefined && (
              <Dialog.Description asChild>
                <Text as="p" size="sm" color="muted" className="mt-1">
                  {description}
                </Text>
              </Dialog.Description>
            )}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-1 self-center">{actions}</div>}
          <Dialog.Close asChild>
            <Button
              variant="icon"
              size="icon"
              className="-mr-2 -mt-2 shrink-0"
              aria-label={t("common.actions.close", "Zamknij")}
              disabled={isBusy}
            >
              <X size={18} aria-hidden="true" />
            </Button>
          </Dialog.Close>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-2 pt-4 md:px-6">{children}</div>

        {/* On a phone the acts fill their row: two that fit share it, and
            when a longer pair wraps, each takes a whole row instead of one
            hanging at the right above the other. */}
        {footer && (
          <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-hairline px-5 py-4 max-sm:*:grow md:px-6">
            {footer}
          </footer>
        )}
      </motion.section>
    </SheetOverlay>
  );
};
