/**
 * @file ShellSheet.tsx
 * @description A sheet laid out as an index and its page, for a route that
 * takes the sheet edge to edge (`BLEED_ROUTE_HANDLE`). Three forms, by width:
 *
 * - From 1280 px (`SHELL_INDEX_QUERY`) the index is a column on the left,
 *   360 px wide and 400 px from 1600, the page's own paper divided from it by
 *   a hairline. The column stands still while the page scrolls the sheet, and
 *   scrolls in itself when a programme is longer than the window.
 * - From 1024 px to 1280 px the index folds into the open shelf tab
 *   (`shellIndexFold`) and drops from it as a slip, joined to the tab's paper:
 *   240 ms in on ease-ink, 180 ms out, transform and opacity only, as the
 *   accepted mock plays it. Where the shelf has no open tab to fold into (a
 *   finished project, a room such as Biuro) the column stays.
 * - On a phone the page stands alone, under whatever the route puts ahead of
 *   it (`phoneTop`): the index itself on a project's first page, the way back
 *   to it elsewhere (`ShellBackLink`).
 *
 * The page keeps the mock's margins: 44 px at the sides and 34 px at the top,
 * 64 px and 40 px from 1600. A page that is one bounded pane rather than a
 * scroll (`fill`, an open conversation with its composer at the foot) is the
 * sheet's visible height with no margin at the foot, so its own stream is
 * the one band that scrolls.
 * @module shared/ui/composites/ShellSheet
 */

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft } from "lucide-react";

import { useIsShellDesk, useIsShellIndexColumn } from "@/shared/lib/dom/useMediaQuery";
import { useShellIndexFold, type ShellIndexFold } from "@/shared/lib/navigation/shellIndexFold";
import { INK } from "@/shared/ui/kinematics/motion-presets";
import { Text } from "@/shared/ui/primitives/typography";

const EASE_IN = [0.4, 0, 1, 1] as const;

/** The column, sized and padded as the mock sets it at each width. */
const COLUMN_CLASS =
  "no-scrollbar sticky top-0 h-(--sheet-h) self-start overflow-y-auto overscroll-contain border-r border-hairline-strong px-7 pb-5 pt-7.5 cover-wide:px-8 cover-wide:pb-6 cover-wide:pt-8.5";

const DESK_PAGE_CLASS = "min-w-0 px-11 pb-12 pt-8.5 cover-wide:px-16 cover-wide:pt-10";

const DESK_FILL_PAGE_CLASS =
  "flex h-(--sheet-h) min-h-0 min-w-0 flex-col px-11 pt-8.5 cover-wide:px-16 cover-wide:pt-10";

const PHONE_PAGE_CLASS = "min-w-0 px-4.5 pb-10 pt-5 sm:px-6";

/** The slip's distance from the window's foot: the cover's 28 px. */
const SLIP_FOOT_REM = 1.75;

interface ShellSheetProps {
  /**
   * The column's content. Null where the sheet has nothing to list (a Biuro
   * that holds the copy desk alone): the page then takes the sheet's width.
   */
  readonly index: React.ReactNode | null;
  readonly children: React.ReactNode;
  /** Ahead of the page on a phone, where the index has no place of its own. */
  readonly phoneTop?: React.ReactNode;
  /** On the desk, the page is one pane of the sheet's height; see the file's description. */
  readonly fill?: boolean;
}

export const ShellSheet = ({ index, children, phoneTop, fill = false }: ShellSheetProps): React.JSX.Element => {
  const isColumn = useIsShellIndexColumn();
  const isDesk = useIsShellDesk();
  const fold = useShellIndexFold();
  const hasIndex = index !== null;
  const folds = hasIndex && isDesk && !isColumn && fold !== null && fold.canFold;
  const register = fold?.register;

  useEffect(() => {
    if (!folds || !register) return undefined;
    return register();
  }, [folds, register]);

  const deskPageClass = fill ? DESK_FILL_PAGE_CLASS : DESK_PAGE_CLASS;

  if (isDesk && !hasIndex) {
    return <div className={deskPageClass}>{children}</div>;
  }

  if (isColumn || (isDesk && !folds)) {
    return (
      <div className="grid min-h-full grid-cols-[22.5rem_minmax(0,1fr)] cover-wide:grid-cols-[25rem_minmax(0,1fr)]">
        <aside className={COLUMN_CLASS}>{index}</aside>
        <div className={deskPageClass}>{children}</div>
      </div>
    );
  }

  if (folds && fold) {
    return (
      <>
        <div className={deskPageClass}>{children}</div>
        <IndexSlip fold={fold}>{index}</IndexSlip>
      </>
    );
  }

  return (
    <div className={PHONE_PAGE_CLASS}>
      {phoneTop}
      {children}
    </div>
  );
};

/**
 * A phone's way back from a page to the sheet's first page, where the index
 * stands: the page's `phoneTop` everywhere but on the first page itself.
 */
export const ShellBackLink = ({ to, label }: { readonly to: string; readonly label: string }): React.JSX.Element => (
  <Link
    to={to}
    className="mb-4 inline-flex max-w-full items-center gap-1 rounded-chip text-ethereal-graphite outline-none transition-colors hover:text-ethereal-ink focus-ring"
  >
    <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
    <Text as="span" size="base" color="inherit" className="truncate">
      {label}
    </Text>
  </Link>
);

interface SlipPosition {
  readonly left: number;
  readonly top: number;
}

/**
 * The folded index, hung from the open tab. It closes on a press outside it
 * and the tab, on Escape (handing focus back to the tab), and on any change of
 * address, which the fold itself owns.
 */
const IndexSlip = ({
  fold,
  children,
}: {
  readonly fold: ShellIndexFold;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { isOpen, close, anchorRef } = fold;
  const slipRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<SlipPosition | null>(null);

  useLayoutEffect(() => {
    if (!isOpen) return undefined;
    const measure = (): void => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      setPosition({ left: rect.left, top: rect.bottom });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [isOpen, anchorRef]);

  useEffect(() => {
    if (!isOpen) return undefined;
    slipRef.current?.focus({ preventScroll: true });
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (slipRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      close();
      anchorRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, close, anchorRef]);

  return createPortal(
    <AnimatePresence>
      {isOpen && position && (
        <motion.div
          ref={slipRef}
          tabIndex={-1}
          initial={{ opacity: 0, transform: "translateY(-8px) scale(0.985)" }}
          animate={{
            opacity: 1,
            transform: "translateY(0px) scale(1)",
            transition: { duration: 0.24, ease: INK.ease },
          }}
          exit={{
            opacity: 0,
            transform: "translateY(-6px) scale(0.985)",
            transition: { duration: 0.18, ease: EASE_IN },
          }}
          style={{
            left: position.left,
            top: position.top,
            maxHeight: `calc(100dvh - ${position.top}px - ${SLIP_FOOT_REM}rem)`,
          }}
          className="no-scrollbar fixed z-popover w-95 origin-top-left overflow-y-auto overscroll-contain rounded-tab rounded-tl-none bg-ethereal-marble px-7 pb-5 pt-7.5 text-ethereal-ink shadow-folio outline-none"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
};
