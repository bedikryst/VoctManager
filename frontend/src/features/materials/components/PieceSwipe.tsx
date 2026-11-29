/**
 * @file PieceSwipe.tsx
 * @description The phone's swipe between piece pages, as the accepted mock
 * plays it. The page follows the finger (the one motion computed on the main
 * thread, as any drag is), and the page it turns to slides in beside it, 16 px
 * behind. Let go past a quarter of the sheet, or with a flick, and both ride
 * home: the old page leaves the sheet (260 ms, ease-out, finished by the
 * sheet's exit, `PAGE_TURN_VARIANTS`) while the new one comes to rest (300 ms,
 * ease-out). Let go short of it and both slide back.
 *
 * The page that slides in is a leaf, not the page itself: mounting a whole
 * piece page under a moving finger (its score gate, its player, its queries)
 * would cost the frames the finger needs. The leaf carries the page's head
 * (`PieceHeadLines`) at the height where the page's own head will stand once
 * the sheet is back at its top, so when the real page mounts under it and the
 * leaf fades (200 ms), only the body below the head appears. The leaf of the
 * project's first page is bare paper from the sheet's top: that page opens
 * on the index, whose title a copy could not match line for line (a
 * manager's carries its edit button inside the line), and two titles
 * crossing in the fade read as a fault. The leaf is portalled over the sheet
 * and clipped to it.
 *
 * A gesture belongs to the swipe only when it starts on the page, away from
 * the screen's edges (the system's back gesture), outside anything that takes
 * a horizontal drag of its own (a slider, a field, a row whose content does
 * overflow sideways), with one finger, and moves sideways before it moves
 * down. It is read from touch events, not pointer events: the browser cancels
 * a pointer the moment it decides to pan, and it decides that over any
 * sideways scroller, even a row of tabs with nothing to scroll. The page
 * wrapper carries `touch-action: pan-y pinch-zoom`, and once a drag is taken
 * as a swipe its moves are kept from the browser.
 * @module features/materials/components/PieceSwipe
 */

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";

import { pageScroller } from "@/shared/lib/dom/pageScroller";
import { pageTurnState } from "@/shared/lib/navigation/pageTurn";
import { SWIPE_EASE_OUT } from "@/shared/ui/kinematics/pageTurnMotion";

import type { PieceTurn, PieceTurnTarget } from "../lib/pieceTurn";
import { PieceEyebrow, PieceTitle, piecePositionLabel } from "./PieceHeadLines";

/** Movement under this is a finger settling, not a direction. */
const SLOP_PX = 10;
/** A sideways drag has to lead the vertical one by this much to be a swipe. */
const SIDEWAYS_LEAD = 1.2;
/** The gap between the two pages while they travel. */
const GAP_PX = 16;
/** A touch this close to the screen's side belongs to the system's back gesture. */
const EDGE_PX = 20;
/** Let go past this share of the sheet and the page turns. */
const COMMIT_SHARE = 0.25;
/** Or faster than this (px/ms) in the drag's own direction, past a short distance. */
const FLICK_SPEED = 0.4;
const FLICK_MIN_PX = 24;
/** The window the release velocity is read over. */
const VELOCITY_WINDOW_MS = 100;
const SETTLE_MS = 300;
const RETURN_MS = 220;
const FADE_MS = 200;
/** How long the leaf waits for the new page to mount before it fades anyway. */
const HANDOFF_LIMIT_MS = 900;
/** A click this soon after a drag came from the drag, not from a tap. */
const CLICK_GUARD_MS = 400;

const EASE_OUT = `cubic-bezier(${SWIPE_EASE_OUT.join(", ")})`;

const OWN_DRAG_SELECTOR = "input, textarea, select, [contenteditable='true'], [role='slider']";

type Way = 1 | -1;

/** Whether anything between the touch and the page scrolls sideways itself. */
const scrollsSideways = (from: Element, page: Element): boolean => {
  for (let element: Element | null = from; element && element !== page; element = element.parentElement) {
    if (element.scrollWidth > element.clientWidth + 1) {
      const { overflowX } = getComputedStyle(element);
      if (overflowX === "auto" || overflowX === "scroll") return true;
    }
  }
  return false;
};

/** The sheet's box on screen, and where the page's head stands in it. */
interface SheetGeometry {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly radius: string;
  /** The page's head, from the sheet's top edge, as it stands with the sheet scrolled to its top. */
  readonly headTop: number;
  /** The page's inset from the sheet's sides. */
  readonly inset: number;
}

interface Leaf {
  readonly way: Way;
  readonly target: PieceTurnTarget;
  /** The programme's count of numbered pieces, for the leaf's "4 z 8". */
  readonly total: number;
  readonly geometry: SheetGeometry;
  /** Where the leaf stands when it mounts. */
  readonly x: number;
}

interface Gesture {
  readonly touchId: number;
  readonly startX: number;
  readonly startY: number;
  readonly page: HTMLDivElement;
  /** The finger's x when the drag was taken as a swipe; null until then. */
  lockX: number | null;
  geometry: SheetGeometry | null;
  offset: number;
  way: Way | null;
  samples: { readonly time: number; readonly x: number }[];
}

/** Where the leaf stands for a page offset: beside the page, on the side it comes from. */
const leafX = (way: Way, offset: number, width: number): number =>
  way === 1 ? width + GAP_PX + offset : -(width + GAP_PX) + offset;

const translate = (x: number): string => `translate3d(${x}px, 0, 0)`;

const measure = (scroller: HTMLElement, page: HTMLElement): SheetGeometry => {
  const sheet = scroller.getBoundingClientRect();
  const pageBox = page.getBoundingClientRect();
  const head = page.querySelector("header")?.getBoundingClientRect() ?? pageBox;
  return {
    left: sheet.left,
    top: sheet.top,
    width: sheet.width,
    height: sheet.height,
    radius: getComputedStyle(scroller).borderRadius,
    headTop: Math.max(0, head.top - sheet.top + scroller.scrollTop),
    inset: pageBox.left - sheet.left,
  };
};

const velocityOf = (samples: Gesture["samples"]): number => {
  const last = samples[samples.length - 1];
  const first = samples[0];
  if (!last || !first || last.time === first.time) return 0;
  return (last.x - first.x) / (last.time - first.time);
};

/** Swallows the click a lifted finger may still fire after a drag. */
const guardNextClick = (): void => {
  const swallow = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), CLICK_GUARD_MS);
};

interface PieceSwipeProps {
  /** The open page's own element, inside the sheet's turning motion. */
  readonly pageRef: React.RefObject<HTMLDivElement | null>;
  /** Where this page turns; null where it does not (off a piece page, on the desk). */
  readonly turn: PieceTurn | null;
}

export const PieceSwipe = ({ pageRef, turn }: PieceSwipeProps): React.JSX.Element | null => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [leaf, setLeaf] = useState<Leaf | null>(null);
  const leafRef = useRef<HTMLDivElement | null>(null);
  const turnRef = useRef(turn);
  /** True from a release until both pages have come to rest. */
  const settlingRef = useRef(false);
  const enabled = turn !== null;

  useEffect(() => {
    turnRef.current = turn;
  }, [turn]);

  useEffect(() => {
    if (!enabled) return undefined;
    const scroller = pageScroller().element;
    let gesture: Gesture | null = null;
    let frame = 0;

    const paint = (): void => {
      frame = 0;
      if (!gesture || gesture.lockX === null) return;
      gesture.page.style.transform = translate(gesture.offset);
      const leafElement = leafRef.current;
      if (leafElement && gesture.geometry && gesture.way) {
        leafElement.style.transform = translate(leafX(gesture.way, gesture.offset, gesture.geometry.width));
      }
    };

    const showLeafFor = (current: Gesture, way: Way): void => {
      const pages = turnRef.current;
      if (!pages || !current.geometry) return;
      current.way = way;
      setLeaf({
        way,
        target: way === 1 ? pages.next : pages.previous,
        total: pages.total,
        geometry: current.geometry,
        x: leafX(way, current.offset, current.geometry.width),
      });
    };

    // A settle outlives this effect: turning to the project's first page ends
    // the swipe there, and the leaf still has to come to rest and fade.
    const pageReplaced = (old: HTMLDivElement): Promise<void> =>
      new Promise((resolve) => {
        const began = performance.now();
        const check = (): void => {
          const current = pageRef.current;
          if ((current && current !== old) || performance.now() - began > HANDOFF_LIMIT_MS) resolve();
          else requestAnimationFrame(check);
        };
        check();
      });

    const finish = (): void => {
      settlingRef.current = false;
      setLeaf(null);
    };

    // A navigation that did not replace the page (a prompt held it, or it led
    // to the same address) leaves the page where the finger let go of it.
    const restoreIfKept = (page: HTMLDivElement): void => {
      if (pageRef.current !== page) return;
      page.style.transform = "";
      page.style.willChange = "";
    };

    const turnPage = (done: Gesture, geometry: SheetGeometry, way: Way, target: PieceTurnTarget): void => {
      const leafElement = leafRef.current;
      const from = leafX(way, done.offset, geometry.width);
      navigate(target.to, { state: pageTurnState(way, geometry.width + GAP_PX - Math.abs(done.offset)) });
      if (!leafElement) {
        void pageReplaced(done.page).then(() => {
          restoreIfKept(done.page);
          finish();
        });
        return;
      }
      const arrive = leafElement.animate([{ transform: translate(from) }, { transform: translate(0) }], {
        duration: SETTLE_MS,
        easing: EASE_OUT,
        fill: "forwards",
      });
      void Promise.all([arrive.finished, pageReplaced(done.page)])
        .then(() => {
          // Behind the leaf, which then fades off the page that stayed.
          restoreIfKept(done.page);
          return leafElement.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: "linear", fill: "forwards" })
            .finished;
        })
        .catch(() => undefined)
        .then(finish);
    };

    const slideBack = (done: Gesture, geometry: SheetGeometry, way: Way | null): void => {
      const page = done.page;
      const back = page.animate([{ transform: translate(done.offset) }, { transform: translate(0) }], {
        duration: RETURN_MS,
        easing: EASE_OUT,
        fill: "forwards",
      });
      const leafElement = leafRef.current;
      const leafBack =
        leafElement && way
          ? leafElement.animate(
              [{ transform: translate(leafX(way, done.offset, geometry.width)) }, { transform: translate(leafX(way, 0, geometry.width)) }],
              { duration: RETURN_MS, easing: EASE_OUT, fill: "forwards" },
            ).finished
          : Promise.resolve();
      void Promise.all([back.finished, leafBack])
        .catch(() => undefined)
        .then(() => {
          page.style.transform = "";
          page.style.willChange = "";
          back.cancel();
          finish();
        });
    };

    /** Our finger among a touch event's changed touches. */
    const ownTouch = (event: TouchEvent): Touch | null => {
      if (!gesture) return null;
      for (const touch of Array.from(event.changedTouches)) {
        if (touch.identifier === gesture.touchId) return touch;
      }
      return null;
    };

    const settle = (done: Gesture, lifted: boolean): void => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (done.lockX === null || !done.geometry) return;

      guardNextClick();
      settlingRef.current = true;
      const geometry = done.geometry;
      const velocity = velocityOf(done.samples);
      const far = Math.abs(done.offset) >= geometry.width * COMMIT_SHARE;
      const flicked =
        Math.abs(velocity) >= FLICK_SPEED && Math.abs(done.offset) >= FLICK_MIN_PX && Math.sign(velocity) === Math.sign(done.offset);
      const way: Way = done.offset < 0 ? 1 : -1;
      const pages = turnRef.current;
      const target = pages ? (way === 1 ? pages.next : pages.previous) : null;

      if (lifted && (far || flicked) && target && done.way === way) {
        turnPage(done, geometry, way, target);
      } else {
        slideBack(done, geometry, done.way);
      }
    };

    const onTouchEnd = (event: TouchEvent): void => {
      const touch = ownTouch(event);
      if (!gesture || !touch) return;
      const done = gesture;
      gesture = null;
      settle(done, event.type === "touchend");
    };

    // Not passive: once the drag is taken as a swipe, its moves are kept from
    // the browser, which would otherwise pan whatever sideways scroller lies
    // under the finger (a row of tabs is one even when nothing in it overflows).
    // Registered for as long as a piece page is open, not from a qualifying
    // touchstart: a touch sequence is classed as blocking or not when it
    // starts, and Safari gives a `touchmove` listener added during that
    // touchstart moves it cannot cancel (WebKit bug 184251), so the swipe would
    // never take hold.
    const onTouchMove = (event: TouchEvent): void => {
      const touch = ownTouch(event);
      if (!gesture || !touch) return;
      if (event.touches.length > 1) {
        // A second finger: a pinch, not a turn.
        const done = gesture;
        gesture = null;
        settle(done, false);
        return;
      }
      const dx = touch.clientX - gesture.startX;
      const dy = touch.clientY - gesture.startY;

      if (gesture.lockX === null) {
        if (Math.abs(dy) > SLOP_PX && Math.abs(dy) >= Math.abs(dx)) {
          // A scroll: the browser has it.
          gesture = null;
          return;
        }
        if (Math.abs(dx) <= SLOP_PX || Math.abs(dx) < Math.abs(dy) * SIDEWAYS_LEAD) return;
        if (!event.cancelable) {
          // The browser is already scrolling with this finger.
          gesture = null;
          return;
        }
        gesture.lockX = touch.clientX;
        gesture.geometry = measure(scroller, gesture.page);
        gesture.page.style.willChange = "transform";
      }

      if (event.cancelable) event.preventDefault();
      gesture.offset = touch.clientX - gesture.lockX;
      gesture.samples.push({ time: event.timeStamp, x: touch.clientX });
      while (gesture.samples.length > 2 && event.timeStamp - (gesture.samples[0]?.time ?? 0) > VELOCITY_WINDOW_MS) {
        gesture.samples.shift();
      }
      const way: Way | null = gesture.offset < 0 ? 1 : gesture.offset > 0 ? -1 : gesture.way;
      if (way !== null && way !== gesture.way) showLeafFor(gesture, way);
      if (!frame) frame = requestAnimationFrame(paint);
    };

    const onTouchStart = (event: TouchEvent): void => {
      if (gesture || settlingRef.current || event.touches.length !== 1) return;
      const touch = event.changedTouches[0];
      const page = pageRef.current;
      const target = event.target;
      if (!touch || !page || !(target instanceof Element) || !page.contains(target)) return;
      if (touch.clientX < EDGE_PX || touch.clientX > window.innerWidth - EDGE_PX) return;
      if (target.closest(OWN_DRAG_SELECTOR) || scrollsSideways(target, page)) return;
      gesture = {
        touchId: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        page,
        lockX: null,
        geometry: null,
        offset: 0,
        way: null,
        samples: [],
      };
    };

    scroller.addEventListener("touchstart", onTouchStart, { passive: true });
    scroller.addEventListener("touchmove", onTouchMove, { passive: false });
    scroller.addEventListener("touchend", onTouchEnd);
    scroller.addEventListener("touchcancel", onTouchEnd);
    return () => {
      scroller.removeEventListener("touchstart", onTouchStart);
      scroller.removeEventListener("touchmove", onTouchMove);
      scroller.removeEventListener("touchend", onTouchEnd);
      scroller.removeEventListener("touchcancel", onTouchEnd);
      if (frame) cancelAnimationFrame(frame);
      if (gesture && gesture.lockX !== null) {
        gesture.page.style.transform = "";
        gesture.page.style.willChange = "";
        setLeaf(null);
      }
      gesture = null;
    };
  }, [enabled, navigate, pageRef]);

  if (!leaf) return null;

  const { geometry, target } = leaf;
  const isFirstPage = target.kind === "first-page";

  // No z-index of its own: last in the body, the leaf paints over the page and
  // stays under everything that floats on a rung (the running head, the
  // feedback button, the shelf slip), as the page it stands for would.
  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed overflow-hidden font-sans text-ethereal-ink antialiased"
      style={{
        left: geometry.left,
        top: geometry.top,
        width: geometry.width,
        height: geometry.height,
        borderRadius: geometry.radius,
      }}
    >
      <div
        key={leaf.way}
        ref={leafRef}
        className="absolute inset-x-0 bottom-0 bg-ethereal-marble"
        style={{ top: isFirstPage ? 0 : geometry.headTop, paddingInline: geometry.inset, transform: translate(leaf.x) }}
      >
        {!isFirstPage && (
          <>
            <PieceEyebrow>{piecePositionLabel(t, target.kind === "encore" ? null : target.number, leaf.total)}</PieceEyebrow>
            <PieceTitle as="p">{target.title}</PieceTitle>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};
