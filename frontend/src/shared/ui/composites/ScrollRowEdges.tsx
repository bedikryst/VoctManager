/**
 * @file ScrollRowEdges.tsx
 * @description The edge a sideways-scrolling row of links shows where more of
 * them continue: the row fades there and a chevron stands over the fade. The
 * rows have no scrollbar, so without it a phone would show four tabs of seven
 * and say nothing of the rest. `SectionIndex` and the underline `RouteTabs`
 * share it.
 *
 * The chevron is a pointer shortcut that scrolls the row by most of its width.
 * It is hidden from the keyboard and from assistive tech, which reach every
 * link in order anyway.
 * @module shared/ui/composites/ScrollRowEdges
 */

import React, { useCallback, useLayoutEffect, useState, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/shared/lib/utils";

export interface HiddenEdges {
  readonly start: boolean;
  readonly end: boolean;
}

/** Slack for subpixel scroll positions. */
const EDGE_SLACK_PX = 1;

/** Share of the row's width one chevron press scrolls, leaving a label of context. */
const PAGE_SHARE = 0.7;

/** The fade on the scrolling row itself, on each side that hides links. */
export const edgeMaskClass = (hidden: HiddenEdges): string =>
  cn(hidden.start && "mask-l-from-80%", hidden.end && "mask-r-from-75%");

/**
 * Which edges of `rowRef` hide links, kept current on scroll and resize.
 * `contentKey` names what the links' boxes depend on (their labels and
 * counts), so a row whose content changes without changing size is measured
 * again.
 */
export const useScrollRowEdges = (
  rowRef: RefObject<HTMLElement | null>,
  contentKey: string,
): { readonly hidden: HiddenEdges; readonly scrollPage: (direction: 1 | -1) => void } => {
  const [hidden, setHidden] = useState<HiddenEdges>({ start: false, end: false });

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;
    const measure = (): void => {
      const start = row.scrollLeft > EDGE_SLACK_PX;
      const end = row.scrollLeft + row.clientWidth < row.scrollWidth - EDGE_SLACK_PX;
      setHidden((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };
    measure();
    row.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(row);
    return () => {
      row.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, [rowRef, contentKey]);

  const scrollPage = useCallback(
    (direction: 1 | -1): void => {
      const row = rowRef.current;
      if (!row) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      row.scrollBy({ left: direction * row.clientWidth * PAGE_SHARE, behavior: reduce ? "auto" : "smooth" });
    },
    [rowRef],
  );

  return { hidden, scrollPage };
};

/** The chevron over a faded edge. Its parent is the positioned box around the row. */
export const EdgeChevron = ({
  side,
  onPress,
}: {
  readonly side: "start" | "end";
  readonly onPress: () => void;
}): React.JSX.Element => (
  <button
    type="button"
    tabIndex={-1}
    aria-hidden="true"
    onClick={onPress}
    className={cn(
      "absolute inset-y-0 z-10 flex w-7 items-center text-ethereal-graphite transition-colors hover:text-ethereal-ink",
      side === "start" ? "left-0 justify-start" : "right-0 justify-end",
    )}
  >
    {side === "start" ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
  </button>
);
