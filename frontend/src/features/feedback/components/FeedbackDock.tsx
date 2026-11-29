/**
 * @file FeedbackDock.tsx
 * @description The always-available way to report something, and the sheet it
 * opens.
 *
 * Anchoring: this renders as a member of the shell's ambient floating column, not
 * as its own fixed element. That column already owns the band above the mobile
 * nav and stacks whatever is transiently in it (offline badge, install prompt),
 * so joining it is what keeps a permanent button from landing on top of a pill
 * that appears without warning — flexbox spaces them, nothing has to guess the
 * other's height. The column in turn rides above whatever contextual bar owns the
 * band below it (see the `floating-dock` utility), which is what stops a save bar
 * or the practice player from burying the one control a member reaches for when
 * something has gone wrong.
 *
 * It stays BELOW the nav's own z-layer: a floating button that paints over
 * navigation is a trap, not an affordance, which also means every modal and sheet
 * simply covers it.
 *
 * On the phone's cover only. From 1024 px the cover holds the same act (a glyph
 * beside the bell, or a row in the avatar menu below 1600 px), permanent and one
 * click away without covering the record's right edge. On the phone, where the
 * column runs to the screen's edge, it stands on the left: the
 * right edge is every list row's actions column (`RecordRow`'s menu), and a
 * button parked there took the tap meant for the menu of whichever row passed
 * under it. On the left it covers the start of a title, so it also steps out of
 * the way while the page scrolls down, and returns when the page scrolls back up
 * or comes to rest. The sheet it opens is mounted here at every width, since
 * the cover's glyph opens the same store.
 *
 * Where a running head stands at the thumb (`thumbRow`), the button leaves the
 * column for that row: left of the running head, the same height, on the
 * running head's layer. Above it, in the column, it lay on the page's own
 * controls (the practice player's play button, at rest) and took their taps.
 * In the row it covers only what the running head's band already covers, so
 * it no longer steps aside on a scroll. It publishes the room it takes as
 * `--thumb-lead`, where the running head starts.
 * @module features/feedback/components/FeedbackDock
 */

import React, { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { MessageCircleHeart } from "lucide-react";

import { useFeedbackStore } from "@/app/store/useFeedbackStore";
import { cn } from "@/shared/lib/utils";
import { SHELL_DESK_QUERY, useIsShellDesk } from "@/shared/lib/dom/useMediaQuery";
import { pageScroller } from "@/shared/lib/dom/pageScroller";
import { useRunningHeadStands } from "@/shared/lib/dom/thumbRow";
import { installErrorTrail } from "../lib/errorTrail";
import { FeedbackSheet } from "./FeedbackSheet";

/** Movement smaller than this is a finger settling, not a direction. */
const SCROLL_JITTER_PX = 6;
/** Near the top nothing sits under the button yet. */
const TOP_ZONE_PX = 80;
/** How long the page must be still before the button comes back. */
const REST_DELAY_MS = 700;
/** The room the button takes in the thumb row: its 52 px and an 8 px gap. */
const THUMB_LEAD = "3.75rem";

/**
 * True while the phone's page is being scrolled down. The page scrolls in the
 * shell's sheet (`pageScroller`), so that offset is the one to follow; a page
 * that scrolls an inner element never hides the button, which is the safe
 * failure.
 */
const useScrollingDown = (): boolean => {
  const [scrollingDown, setScrollingDown] = useState(false);

  useEffect(() => {
    const desk = window.matchMedia(SHELL_DESK_QUERY);
    const scroller = pageScroller();
    let lastY = scroller.element.scrollTop;
    let restTimer: number | undefined;

    const onScroll = (): void => {
      const y = scroller.element.scrollTop;
      const delta = y - lastY;
      if (Math.abs(delta) < SCROLL_JITTER_PX) return;
      lastY = y;
      if (desk.matches) return;

      setScrollingDown(delta > 0 && y > TOP_ZONE_PX);
      window.clearTimeout(restTimer);
      restTimer = window.setTimeout(() => setScrollingDown(false), REST_DELAY_MS);
    };

    scroller.events.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.events.removeEventListener("scroll", onScroll);
      window.clearTimeout(restTimer);
    };
  }, []);

  return scrollingDown;
};

/** Publishes the button's room in the thumb row while it stands there. */
const useThumbLead = (active: boolean): void => {
  useLayoutEffect(() => {
    if (!active) return undefined;
    const root = document.documentElement;
    root.style.setProperty("--thumb-lead", THUMB_LEAD);
    return () => {
      root.style.removeProperty("--thumb-lead");
    };
  }, [active]);
};

export const FeedbackDock = (): React.JSX.Element => {
  const { t } = useTranslation();
  const openFeedback = useFeedbackStore((state) => state.openFeedback);
  const isOpen = useFeedbackStore((state) => state.isOpen);
  const prefersReducedMotion = useReducedMotion();
  const scrollingDown = useScrollingDown();
  const isDesk = useIsShellDesk();
  const inThumbRow = useRunningHeadStands() && !isDesk;
  useThumbLead(inThumbRow);

  // Mounted once with the shell, so this is where the ambient error listeners
  // belong — they must already be watching when the fault the member reports
  // actually happens.
  useEffect(() => installErrorTrail(), []);

  const stepsAside = scrollingDown && !isOpen && !inThumbRow;
  const transform = isOpen
    ? "translateY(0px) scale(0.8)"
    : stepsAside
      ? "translateY(16px) scale(1)"
      : "translateY(0px) scale(1)";

  const button = (
    <motion.button
      key={inThumbRow ? "thumb" : "column"}
      type="button"
      onClick={() => openFeedback()}
      aria-label={t("feedback.dock.aria", "Zgłoś problem lub pomysł")}
      title={t("feedback.dock.aria", "Zgłoś problem lub pomysł")}
      // Faded out behind the open sheet, so it also leaves the tab order —
      // an invisible control that still takes focus is worse than a visible one.
      // Stepping aside during a scroll is momentary, so it keeps its place in
      // the order and stays announced.
      aria-hidden={isOpen}
      tabIndex={isOpen ? -1 : 0}
      initial={prefersReducedMotion ? false : { opacity: 0, transform: "translateY(0px) scale(0.8)" }}
      animate={
        prefersReducedMotion
          ? { opacity: isOpen || stepsAside ? 0 : 1 }
          : { opacity: isOpen || stepsAside ? 0 : 1, transform }
      }
      transition={
        prefersReducedMotion ? { duration: 0 } : { duration: 0.28, ease: [0.16, 1, 0.3, 1] }
      }
      className={cn(
        "pointer-events-auto flex shrink-0 items-center justify-center rounded-full lg:hidden",
        inThumbRow
          ? "fixed bottom-dock left-2.5 z-dock-bar size-13"
          : "ml-4 size-12 self-start sm:ml-6",
        // Opaque paper with a slip's cast: over a moving page a translucent
        // button shows the rows through its glyph.
        "border border-hairline-strong bg-ethereal-alabaster text-ethereal-graphite shadow-folio",
        "transition-colors hover:text-ethereal-ink active:scale-[0.94]",
        "focus-ring",
        (isOpen || stepsAside) && "pointer-events-none",
      )}
    >
      <MessageCircleHeart size={20} strokeWidth={1.6} aria-hidden="true" />
    </motion.button>
  );

  return (
    <>
      {/* In the thumb row it leaves the column, whose transform would anchor
          a fixed child to the column instead of the screen. */}
      {inThumbRow ? createPortal(button, document.body) : button}
      <FeedbackSheet />
    </>
  );
};

FeedbackDock.displayName = "FeedbackDock";
