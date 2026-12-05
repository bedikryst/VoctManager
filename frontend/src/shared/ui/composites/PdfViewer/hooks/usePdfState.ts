/**
 * @file usePdfState.ts
 * @description Geometry of the reading surface: viewport measurement, page
 * aspect and the fit maths that decides how large a page is drawn.
 *
 * The rule the rest of the viewer leans on: `renderedPageWidth` is the BASE
 * width for a fit; `zoom` multiplies it. The fit is a mode the reader chooses
 * and the device remembers. A reader who has not chosen sees the whole page:
 * singers read a score a page at a time, most of them on a tablet, and a page
 * cut at two thirds turns them mid-system. Two thirds, the width and `auto`
 * (which picks two thirds where it draws the music meaningfully bigger) stay
 * in the reading panel.
 * @module shared/ui/composites/PdfViewer
 */

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import {
  DEFAULT_ZOOM,
  COMPACT_VIEWPORT_THRESHOLD,
  DEFAULT_PAGE_ASPECT,
} from "../constants";
import { resolvePageFit, type PageFitInput } from "../fit";
import type { FitMode } from "../types";

interface UsePdfStateArgs {
  /**
   * Performance mode: no bands, no dialog chrome. The page then answers to the
   * screen alone — every inset the fit maths keeps for the scroll box's padding
   * is dead space, and the comfort cap on width is a cage.
   */
  immersive?: boolean;
  /**
   * Bucket the remembered fit is stored under. The choice describes a reading
   * posture — score on a stand vs. sheet in the hand — so it must not travel
   * between kinds of document (see `PdfViewerProps.fitScope`).
   */
  fitScope?: string;
  /**
   * Fit the document itself asks for on the stand (see
   * `PdfViewerProps.preferredFit`). Applied only while `immersive`, and never
   * stored: it is the edition's requirement, not the reader's habit.
   */
  preferredFit?: FitMode;
  desk?: PageFitInput["desk"];
}

const FIT_STORAGE_PREFIX = "voct.pdf.fit_mode";

const isFitMode = (value: string | null): value is FitMode =>
  value === "auto" || value === "page" || value === "width" || value === "two-thirds";

/**
 * `half` is a stored choice from before the partial fit became two thirds. A
 * reader who chose it asked for the larger music, so it maps to its successor
 * rather than falling back to `auto`.
 */
const LEGACY_HALF_FIT = "half";

const fitStorageKey = (scope: string): string => `${FIT_STORAGE_PREFIX}:${scope}`;

/** Before a reader has chosen, the whole page. */
const DEFAULT_FIT: FitMode = "page";

/** The fit a reader last chose on this device — it describes their eyes, not the document. */
const readStoredFit = (scope: string): FitMode => {
  if (typeof window === "undefined") return DEFAULT_FIT;
  try {
    const stored = window.localStorage.getItem(fitStorageKey(scope));
    if (stored === LEGACY_HALF_FIT) return "two-thirds";
    return isFitMode(stored) ? stored : DEFAULT_FIT;
  } catch {
    return DEFAULT_FIT;
  }
};

export const usePdfState = ({
  immersive = false,
  fitScope = "document",
  preferredFit,
  desk,
}: UsePdfStateArgs = {}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);

  const [numPages, setNumPages] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  // Page height / width. Seeded with A4 so the first paint is already near-fit,
  // then corrected from the real page.
  const [pageAspect, setPageAspect] = useState(DEFAULT_PAGE_ASPECT);
  const [fitMode, setFitModeState] = useState<FitMode>(() => readStoredFit(fitScope));
  // On the stand the edition's requirement outranks the habit; everywhere else
  // the reader's own choice holds. Derived rather than seeded into state, so a
  // different edition in the same open viewer takes effect without a remount,
  // and the habit the bottom nav shows and stores is never overwritten by it.
  const effectiveFit: FitMode = immersive && preferredFit ? preferredFit : fitMode;

  const setFitMode = useCallback((next: FitMode) => {
    setFitModeState(next);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(fitStorageKey(fitScope), next);
    } catch {
      // Private mode / storage disabled: the choice still holds for the session.
    }
  }, [fitScope]);

  const isCompactViewport = viewportWidth > 0 && viewportWidth < COMPACT_VIEWPORT_THRESHOLD;

  const { renderedPageWidth, resolvedFit } = useMemo(
    () =>
      resolvePageFit({
        viewportWidth,
        viewportHeight,
        pageAspect,
        immersive,
        fitMode: effectiveFit,
        desk,
      }),
    [effectiveFit, immersive, viewportWidth, viewportHeight, pageAspect, desk],
  );

  const devicePixelRatio = useMemo(() => {
    if (typeof window === "undefined") return 1;
    return Math.min(window.devicePixelRatio || 1, 2);
  }, []);

  const measureOuterBox = Boolean(desk && !immersive);
  useEffect(() => {
    if (!viewportRef.current) return;
    const element = viewportRef.current;

    const updateViewportSize = () => {
      setViewportWidth(measureOuterBox ? element.offsetWidth : element.clientWidth);
      setViewportHeight(measureOuterBox ? element.offsetHeight : element.clientHeight);
    };
    updateViewportSize();

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", updateViewportSize);
      return () => window.removeEventListener("resize", updateViewportSize);
    }

    const observer = new ResizeObserver((entries) => {
      if (measureOuterBox) {
        updateViewportSize();
        return;
      }
      const entry = entries[0];
      setViewportWidth(entry?.contentRect.width ?? element.clientWidth);
      setViewportHeight(entry?.contentRect.height ?? element.clientHeight);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [measureOuterBox]);

  // Fed from the rendered page's intrinsic dimensions; ignores noise so an
  // identical aspect never churns the layout.
  const reportPageAspect = useCallback((aspect: number) => {
    if (!Number.isFinite(aspect) || aspect <= 0) return;
    setPageAspect((current) =>
      Math.abs(current - aspect) < 0.001 ? current : aspect,
    );
  }, []);

  return {
    viewportRef,
    numPages,
    setNumPages,
    currentPage,
    setCurrentPage,
    zoom,
    setZoom,
    fitMode,
    setFitMode,
    resolvedFit,
    renderedPageWidth,
    isCompactViewport,
    devicePixelRatio,
    reportPageAspect,
  };
};
