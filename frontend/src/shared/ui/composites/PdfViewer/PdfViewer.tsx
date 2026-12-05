/**
 * @file PdfViewer.tsx
 * @description Headless, gated PDF reading instrument. Renders a prefetched
 * page window (current ± neighbours) so page turns swap two ready canvases
 * instead of flashing a loader; adds edge-tap/swipe/shift+wheel/pedal-key navigation,
 * pinch and ctrl+wheel zoom with a live CSS preview, a screen wake lock and an
 * immersive performance mode (fullscreen, chrome hidden, page filling the
 * screen edge to edge). A zoom step holds a copy of the page over it until the
 * new raster is drawn, so the page never blanks between sizes.
 *
 * Its chrome lives in two bands reserved above and below the page and never
 * lies over it: the top band holds the tool slot on the left and performance
 * mode, export and the shell's close on the right; the bottom band turns pages
 * around a label that opens the sheet, where contents, page jump, fit, the
 * file and the host's tabs live. Performance mode removes both bands.
 * The stage is the inverse island by default; `ground="desk"` lays the page on
 * the score desk as square paper, with the bands' controls unchanged but
 * written in the page's ink.
 * Annotation features mount through the toolbarSlot / renderPageOverlay /
 * overlaySlot / modalSlot / sheetTabs seams, a wrapping shell's close through
 * utilitySlot, and a bound book's printed page numbers through pageLabels.
 * @module shared/ui/composites/PdfViewer
 */

import React, {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Document, Page, pdfjs } from "react-pdf";
import { useQuery } from "@tanstack/react-query";
import { motion, AnimatePresence } from "framer-motion";
import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { FileWarning, WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/shared/lib/utils";
import { isEditableTarget } from "@/shared/lib/dom/editableTarget";
import { useWakeLock } from "@/shared/lib/hardware/useWakeLock";
import { Button } from "@/shared/ui/primitives/Button";
import { Text } from "@/shared/ui/primitives/typography";
import { EtherealLoader } from "@/shared/ui/kinematics/EtherealLoader";
import { StatePanel } from "@/shared/ui/composites/StatePanel";

import {
  PdfViewerProps,
  PdfViewerEvent,
  LoadErrorReason,
  type BlobFetchError,
  type PdfPageRegion,
} from "./types";
import {
  ZOOM_STEP,
  MIN_ZOOM,
  MAX_ZOOM,
  DEFAULT_ZOOM,
  SWIPE_EDGE_TOLERANCE_PX,
  PREFETCH_MAX_ZOOM,
  SCROLL_EDGE_TOLERANCE_PX,
  AFTERIMAGE_MAX_PIXELS,
} from "./constants";
import { folioText, pageLabelText, resolvePageLabelling } from "./pageLabels";
import { planScrollTurn, readableScrollRange } from "./scrollTurn";
import { clampValue, buildPdfFileName, classifyLoadError, createDownloadAnchor } from "./utils";
import { PdfToolbar } from "./components/PdfToolbar";
import { PdfBottomNav } from "./components/PdfBottomNav";
import { PdfSheet } from "./components/PdfSheet";
import { PdfReadingPanel } from "./components/PdfReadingPanel";
import { TapZoneHints } from "./components/TapZoneHints";
import { usePdfState } from "./hooks/usePdfState";
import { usePdfOutline, type OutlineCapableDocument } from "./hooks/usePdfOutline";
import { usePrefetchedPages } from "./hooks/usePrefetchedPages";
import { useImmersiveMode } from "./hooks/useImmersiveMode";
import { useViewerGestures } from "./hooks/useViewerGestures";
import {
  PdfImmersiveProvider,
  PdfPageTextProvider,
  PdfToolLayoutProvider,
  PdfTopRowClaimProvider,
} from "./context";
import type { PdfContentsEntry, PdfSheetTab } from "./types";

/** The sheet's own tab, beside the host's. */
const MAIN_SHEET_TAB = "reading";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

const CHIP_PAGE_DURATION_MS = 1200;

/**
 * Where the page about to be shown must be parked. `bottom` is what turning
 * BACK through a page too tall for one screen needs, or the reader arrives at
 * music they have already sung; `focus` is a jump to a known spot on the page
 * (a marking), which would otherwise land above the thing it was aimed at.
 */
type PendingPark = { mode: "top" } | { mode: "bottom" } | { mode: "focus"; y: number };

export const PdfViewer = ({
  fetchBlob,
  docKey,
  initialPage = 1,
  volatile: isVolatile = false,
  title,
  subtitle,
  fileName,
  tempo,
  onEvent,
  toolbarSlot,
  renderPageOverlay,
  overlaySlot,
  modalSlot,
  onPageApiChange,
  claimKey,
  keyScope = "window",
  toolLayout = "row",
  utilitySlot,
  pageLabels,
  contents,
  contentsTitle,
  describePage,
  sheetSection,
  sheetTabs,
  mainTabLabel,
  canExport = true,
  fitScope,
  preferredFit,
  ground = "inverse",
  deskWide = false,
  onPageAspectChange,
  className,
}: PdfViewerProps): React.JSX.Element => {
  const { t } = useTranslation();
  const isDesk = ground === "desk";

  const rootRef = useRef<HTMLDivElement | null>(null);

  const emitEvent = useCallback(
    (event: PdfViewerEvent) => onEvent?.(event),
    [onEvent],
  );

  const handleImmersiveChange = useCallback((active: boolean) => {
    emitEvent({ type: "immersive_change", active });
  }, [emitEvent]);

  // Resolved before the page geometry, because performance mode changes what
  // "fit the page" means — no chrome to clear, no comfort cap on width.
  const { isImmersive, enter: enterImmersive, exit: exitImmersive } =
    useImmersiveMode(rootRef, handleImmersiveChange);

  const {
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
  } = usePdfState({
    immersive: isImmersive,
    fitScope,
    preferredFit,
    desk: isDesk ? (deskWide ? "wide" : "fitted") : undefined,
  });

  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pageAspects, setPageAspects] = useState<{
    url: string;
    byPage: Record<number, number>;
  } | null>(null);
  const [viewerError, setViewerError] = useState<LoadErrorReason | null>(null);
  const initialisedDocument = useRef<string | number | undefined>(undefined);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  // An open markup bar takes the whole top row (`useClaimPdfTopRow`).
  const [isTopRowClaimed, setTopRowClaimed] = useState(false);
  const [isSheetOpen, setSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState(MAIN_SHEET_TAB);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // The page box mounts only once react-pdf has loaded the document, a render
  // or more after this component, so the observers below follow the node
  // itself: an effect keyed on anything else can run while it is still absent
  // and never look again. The ref stays for callers that read the box on demand.
  const pageBoxRef = useRef<HTMLDivElement | null>(null);
  const [pageBoxNode, setPageBoxNode] = useState<HTMLDivElement | null>(null);
  const attachPageBox = useCallback((node: HTMLDivElement | null) => {
    pageBoxRef.current = node;
    setPageBoxNode(node);
  }, []);
  // Live rendered-page box (CSS px), measured for the overlay seam. Observed via
  // ResizeObserver so it stays correct across zoom, page change and reflow.
  const [pageBox, setPageBox] = useState<{ width: number; height: number } | null>(null);

  // The visible page's canvas, and a copy of it held over the page while a new
  // zoom renders (see the afterimage effect below).
  const visibleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  /**
   * The canvas holding the visible page's last whole raster: what a zoom step
   * copies. Not `visibleCanvasRef`, which a zoom step has already pointed at a
   * fresh, empty canvas by the time the copy is taken (see the afterimage effect).
   */
  const rasterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const afterimageRef = useRef<HTMLCanvasElement | null>(null);
  /** The page the afterimage is covering, or null while it is put away. */
  const afterimagePageRef = useRef<number | null>(null);
  const attachAfterimage = useCallback((node: HTMLCanvasElement | null) => {
    afterimageRef.current = node;
    afterimagePageRef.current = null;
  }, []);
  const clearAfterimage = useCallback(() => {
    afterimagePageRef.current = null;
    const afterimage = afterimageRef.current;
    if (!afterimage) return;
    afterimage.style.display = "";
    // Zero size releases the copy's memory at once.
    afterimage.width = 0;
    afterimage.height = 0;
  }, []);

  /** The overlay's one reader of the page's pixels (`PdfPageGeometry.readPixels`). */
  const readPagePixels = useCallback((region: PdfPageRegion): ImageData | null => {
    const canvas = visibleCanvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return null;
    const left = Math.max(0, Math.floor(region.x * canvas.width));
    const top = Math.max(0, Math.floor(region.y * canvas.height));
    const right = Math.min(canvas.width, Math.ceil((region.x + region.w) * canvas.width));
    const bottom = Math.min(canvas.height, Math.ceil((region.y + region.h) * canvas.height));
    if (right <= left || bottom <= top) return null;
    try {
      return canvas.getContext("2d")?.getImageData(left, top, right - left, bottom - top) ?? null;
    } catch {
      // A canvas the browser will not read back (tainted, or lost with its
      // context) has nothing to say.
      return null;
    }
  }, []);

  // Transient page-position chip while performance mode hides the page nav.
  // How to turn is shown by the zones themselves (`TapZoneHints`), never said.
  const [chip, setChip] = useState<{ id: number; text: string } | null>(null);
  const chipTimerRef = useRef<number | null>(null);

  const {
    data: documentBlob,
    isPending: isFetchingBlob,
    isFetching: isRefetchingBlob,
    fetchStatus: blobFetchStatus,
    isError: isFetchError,
    error: fetchError,
    refetch: retryFetch,
  } = useQuery({
    queryKey: ["pdf", docKey],
    queryFn: async () => {
      if (!fetchBlob) throw new Error("No fetchBlob provided");
      return await fetchBlob();
    },
    enabled: !!fetchBlob && !!docKey,
    staleTime: isVolatile ? 0 : Infinity,
    refetchOnMount: isVolatile ? "always" : true,
    // Never on focus: the blob is megabytes and alt-tabbing is not a request
    // for a fresh render.
    refetchOnWindowFocus: false,
    // A refusal (4xx) answers the same way every time, and a server-assembled
    // copy would be composed again for each retry; only other failures retry.
    retry: (failureCount, error) => {
      const status = (error as BlobFetchError | undefined)?.response?.status;
      const refused = typeof status === "number" && status >= 400 && status < 500;
      return !refused && failureCount < 2;
    },
  });

  const resolvedFileName = useMemo(
    () => buildPdfFileName(title, fileName),
    [fileName, title],
  );

  const supportsNativeShare = useMemo(() => {
    if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof File === "undefined") return false;
    try {
      if (typeof navigator.canShare !== "function") return true;
      return navigator.canShare({
        files: [new File([""], resolvedFileName, { type: "application/pdf" })],
      });
    } catch {
      return false;
    }
  }, [resolvedFileName]);

  const resolveViewerErrorMessage = useCallback((reason: LoadErrorReason): string => {
    return reason === "permission_denied"
      ? t("pdf_viewer.error_403", "You do not have permission to view this document.")
      : t("pdf_viewer.error_generic", "The document could not be loaded.");
  }, [t]);

  const flagViewerError = useCallback((error: unknown) => {
    const reason = classifyLoadError(error);
    const message = error instanceof Error ? error.message : undefined;
    setViewerError(reason);
    emitEvent({ type: "load_error", reason, message });
  }, [emitEvent]);

  const pendingParkRef = useRef<PendingPark>({ mode: "top" });

  /** Consume the parking instruction against the page that is on screen NOW. */
  const parkViewport = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const park = pendingParkRef.current;
    pendingParkRef.current = { mode: "top" };
    const maxScroll = readableScrollRange(
      Math.max(viewport.scrollHeight - viewport.clientHeight, 0),
    );
    let top = 0;
    if (park.mode === "bottom") {
      top = maxScroll;
    } else if (park.mode === "focus") {
      const page = pageBoxRef.current?.getBoundingClientRect();
      const frame = viewport.getBoundingClientRect();
      const pageTop = page ? viewport.scrollTop + page.top - frame.top : 0;
      const centred = pageTop + park.y * (page?.height ?? 0) - viewport.clientHeight / 2;
      top = clampValue(centred, 0, maxScroll);
    }
    viewport.scrollTo({ top, left: 0 });
  }, [viewportRef]);

  const changePage = useCallback((nextPage: number, focusY?: number) => {
    if (!numPages) return;
    const clamped = clampValue(nextPage, 1, numPages);
    if (focusY !== undefined) pendingParkRef.current = { mode: "focus", y: focusY };
    if (currentPage !== clamped) {
      emitEvent({ type: "page_change", from: currentPage, to: clamped });
      setCurrentPage(clamped);
      return;
    }
    // Already here: no render will follow to consume the instruction, but a
    // mark halfway down a page taller than the screen still has to be brought
    // into view.
    if (focusY !== undefined) parkViewport();
  }, [emitEvent, numPages, currentPage, setCurrentPage, parkViewport]);

  /**
   * A reader's turn — which is not always a page. Whether a screenful or a page
   * is the unit is MEASURED, never inferred from the fit: a whole-page fit
   * overflows too, once the reader zooms or where the minimum page width
   * outgrows a short box, and turning past the rest of the page there would
   * turn past music. Layout rounding is not music (`readableScrollRange`); the
   * step itself is `planScrollTurn`.
   */
  const turnPage = useCallback((delta: 1 | -1) => {
    const viewport = viewportRef.current;
    if (viewport) {
      const maxScroll = readableScrollRange(viewport.scrollHeight - viewport.clientHeight);
      if (maxScroll > 0) {
        const remaining = delta === 1 ? maxScroll - viewport.scrollTop : viewport.scrollTop;
        const advance = planScrollTurn(remaining, viewport.clientHeight);
        if (advance > 0) {
          viewport.scrollTo({
            top: viewport.scrollTop + delta * advance,
            left: viewport.scrollLeft,
          });
          return;
        }
      }
    }
    // Only a turn that lands somewhere may leave a parking instruction behind —
    // otherwise a refused turn at the last page would silently steer the NEXT
    // navigation (an outline jump, a page typed in) to the wrong edge.
    const target = currentPage + delta;
    if (numPages === null || target < 1 || target > numPages) return;
    pendingParkRef.current = { mode: delta === 1 ? "top" : "bottom" };
    changePage(target);
  }, [changePage, currentPage, numPages, viewportRef]);

  const changeZoom = useCallback((delta: number) => {
    const next = clampValue(Number((zoom + delta).toFixed(2)), MIN_ZOOM, MAX_ZOOM);
    if (next !== zoom) {
      emitEvent({ type: "zoom_change", from: zoom, to: next });
      startTransition(() => setZoom(next));
    }
  }, [emitEvent, zoom, setZoom]);

  const resetZoom = useCallback(() => {
    if (zoom !== DEFAULT_ZOOM) {
      emitEvent({ type: "zoom_change", from: zoom, to: DEFAULT_ZOOM });
      startTransition(() => setZoom(DEFAULT_ZOOM));
    }
  }, [emitEvent, zoom, setZoom]);

  const handleRetry = useCallback(() => {
    emitEvent({ type: "retry" });
    setViewerError(null);
    setBlobUrl(null);
    void retryFetch();
  }, [emitEvent, retryFetch]);

  // Outline (PDF bookmarks) → in-viewer "jump to piece" navigation.
  const { outline, loadOutline } = usePdfOutline(blobUrl);

  const handleDocumentLoadSuccess = useCallback((pdf: OutlineCapableDocument) => {
    const totalPages = pdf.numPages;
    setNumPages(totalPages);
    const firstLoad = initialisedDocument.current !== docKey;
    setCurrentPage((page) => clampValue(firstLoad ? initialPage : page, 1, totalPages));
    initialisedDocument.current = docKey;
    emitEvent({ type: "load_success", numPages: totalPages });
    loadOutline(pdf);
  }, [docKey, emitEvent, initialPage, loadOutline, setCurrentPage, setNumPages]);

  const handleOpenInBrowser = useCallback(() => {
    if (!blobUrl) return;
    window.open(blobUrl, "_blank", "noopener,noreferrer");
    emitEvent({ type: "open_in_browser" });
  }, [blobUrl, emitEvent]);

  const handleDownload = useCallback(async () => {
    if (isDownloading || !documentBlob) return;
    setIsDownloading(true);
    try {
      createDownloadAnchor(documentBlob, resolvedFileName);
      emitEvent({ type: "download", fileName: resolvedFileName, succeeded: true });
    } catch (error) {
      emitEvent({ type: "load_error", reason: classifyLoadError(error), message: error instanceof Error ? error.message : undefined });
      emitEvent({ type: "download", fileName: resolvedFileName, succeeded: false });
    } finally {
      setIsDownloading(false);
    }
  }, [documentBlob, emitEvent, isDownloading, resolvedFileName]);

  const handleShare = useCallback(async () => {
    if (!supportsNativeShare || isSharing || !documentBlob) return;
    setIsSharing(true);
    let succeeded = false;
    let cancelled = false;
    try {
      const shareFile = new File([documentBlob], resolvedFileName, {
        type: documentBlob.type || "application/pdf",
      });
      if (typeof navigator.canShare === "function" && !navigator.canShare({ files: [shareFile] })) {
        await handleDownload();
        return;
      }
      await navigator.share({ files: [shareFile], title, text: subtitle });
      succeeded = true;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") cancelled = true;
      else emitEvent({ type: "load_error", reason: classifyLoadError(error), message: error instanceof Error ? error.message : undefined });
    } finally {
      setIsSharing(false);
      emitEvent({ type: "share", fileName: resolvedFileName, succeeded, cancelled });
    }
  }, [documentBlob, emitEvent, handleDownload, isSharing, resolvedFileName, subtitle, supportsNativeShare, title]);

  const showChip = useCallback((text: string, durationMs: number) => {
    setChip({ id: Date.now(), text });
    if (chipTimerRef.current) window.clearTimeout(chipTimerRef.current);
    chipTimerRef.current = window.setTimeout(() => setChip(null), durationMs);
  }, []);

  useEffect(() => () => {
    if (chipTimerRef.current) window.clearTimeout(chipTimerRef.current);
  }, []);

  const isIdle = !fetchBlob;
  // The one attempt made without signal found nothing in the device's store,
  // and the retries are parked until the network returns. Not a failure: the
  // query resumes by itself on reconnect and the document opens where it is.
  const isWaitingForNetwork = !isIdle && isFetchingBlob && blobFetchStatus === "paused";
  const showLoadingState =
    (isIdle && !blobUrl) || (!isIdle && (isFetchingBlob || isRefetchingBlob) && !isWaitingForNetwork && !blobUrl);
  const showPdfChrome = !!blobUrl && numPages !== null && !isFetchError && !viewerError;
  // Printed numbers, once the document's length can confirm they fit it.
  const labelling = useMemo(
    () => resolvePageLabelling(pageLabels, numPages),
    [pageLabels, numPages],
  );
  const errorReason = isFetchError ? classifyLoadError(fetchError) : viewerError;
  const errorMessage = errorReason ? resolveViewerErrorMessage(errorReason) : null;

  // An open score on a stand must never sleep mid-rehearsal.
  useWakeLock(!!blobUrl && !isFetchError);

  const { pagesToRender, stablePage, markRendered } = usePrefetchedPages({
    currentPage,
    numPages,
    resetKey: blobUrl,
    prefetchNeighbors: zoom <= PREFETCH_MAX_ZOOM,
  });

  // A prefetched page can become visible without react-pdf loading it again.
  const visibleAspect = pageAspects?.url === blobUrl ? pageAspects.byPage[stablePage] : undefined;
  useLayoutEffect(() => {
    if (visibleAspect === undefined) return;
    reportPageAspect(visibleAspect);
    onPageAspectChange?.(visibleAspect);
  }, [visibleAspect, reportPageAspect, onPageAspectChange]);

  // A turned page opens at its top edge, like turning paper — unless the turn
  // that brought us here asked for somewhere else.
  useEffect(() => {
    parkViewport();
  }, [stablePage, parkViewport]);

  // A new size takes the page's raster away: react-pdf keys its canvas on the
  // scale, so the commit swaps in a fresh canvas, which it then sizes and hides
  // until the new raster is done — white paper with the marks floating over
  // it. The outgoing canvas keeps its pixels until react-pdf zeroes it in a
  // passive effect, after this layout effect, so the copy is taken from it
  // (`rasterCanvasRef`) onto a canvas stretched over the page box, and put away
  // once the page reports its new render. The copy is laid on white first: a
  // copy of nothing must read as paper, never as a black page. A copy already
  // up stays through further steps: the page under it is blank. A turned page
  // is a raster of its own, so the copy goes with the page it was taken from.
  const rasterKeyRef = useRef({ zoom, width: renderedPageWidth, page: stablePage });
  useLayoutEffect(() => {
    const previous = rasterKeyRef.current;
    rasterKeyRef.current = { zoom, width: renderedPageWidth, page: stablePage };
    if (stablePage !== previous.page) {
      clearAfterimage();
      // A page turned to was usually rendered ahead, out of sight. One still
      // rendering, or not yet sized, is recorded when it reports its render.
      const canvas = visibleCanvasRef.current;
      rasterCanvasRef.current =
        canvas && canvas.style.width && canvas.style.visibility !== "hidden" ? canvas : null;
      return;
    }
    if (zoom === previous.zoom && renderedPageWidth === previous.width) return;
    if (afterimagePageRef.current !== null) return;
    const source = rasterCanvasRef.current;
    const afterimage = afterimageRef.current;
    // Hidden means a render is still under way: there is no whole page to copy.
    if (!source || !afterimage || source.style.visibility === "hidden") return;
    if (source.width === 0 || source.height === 0) return;
    const fit = Math.min(1, Math.sqrt(AFTERIMAGE_MAX_PIXELS / (source.width * source.height)));
    afterimage.width = Math.max(1, Math.round(source.width * fit));
    afterimage.height = Math.max(1, Math.round(source.height * fit));
    const context = afterimage.getContext("2d", { alpha: false });
    if (!context) return;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, afterimage.width, afterimage.height);
    context.drawImage(source, 0, 0, afterimage.width, afterimage.height);
    afterimage.style.display = "block";
    afterimagePageRef.current = stablePage;
  }, [zoom, renderedPageWidth, stablePage, clearAfterimage]);

  const handlePageRendered = useCallback((page: number) => {
    markRendered(page);
    if (page === rasterKeyRef.current.page) rasterCanvasRef.current = visibleCanvasRef.current;
    if (page === afterimagePageRef.current) clearAfterimage();
  }, [markRendered, clearAfterimage]);

  const handlePageRenderError = useCallback((page: number, error: unknown) => {
    if (page === afterimagePageRef.current) clearAfterimage();
    flagViewerError(error);
  }, [clearAfterimage, flagViewerError]);

  // A new fit is a new statement of how big the music should be, so it becomes
  // the baseline: a zoom calibrated for the old fit (or the other orientation)
  // would leave the page hanging off the side of the screen, and a kept scroll
  // offset would open the score mid-stave. Guarded on an actual change — the
  // setter is stable, but reacting to `zoom` here would undo every zoom.
  const previousFitRef = useRef(resolvedFit);
  const previousImmersiveRef = useRef(isImmersive);
  useEffect(() => {
    const fitChanged = previousFitRef.current !== resolvedFit;
    const immersiveChanged = previousImmersiveRef.current !== isImmersive;
    previousFitRef.current = resolvedFit;
    previousImmersiveRef.current = isImmersive;
    // Performance mode re-fits by itself — no chrome to clear, no comfort cap —
    // so an `auto` that tips page↔two-thirds on the way in or out is a side effect of
    // pressing a button, not a new statement about size. Wiping a magnification
    // the singer set for this stand, mid-concert, on a stray centre tap, is not
    // something to do to them.
    if (!fitChanged || immersiveChanged) return;
    setZoom(DEFAULT_ZOOM);
    viewportRef.current?.scrollTo({ top: 0, left: 0 });
  }, [resolvedFit, isImmersive, setZoom, viewportRef]);

  // Page-position feedback while chrome is hidden.
  const immersiveRef = useRef(isImmersive);
  immersiveRef.current = isImmersive;
  const numPagesRef = useRef(numPages);
  numPagesRef.current = numPages;
  const labellingRef = useRef(labelling);
  labellingRef.current = labelling;
  useEffect(() => {
    if (!immersiveRef.current || !numPagesRef.current) return;
    const labels = labellingRef.current;
    showChip(
      labels ? pageLabelText(t, labels, stablePage) : `${stablePage} / ${numPagesRef.current}`,
      CHIP_PAGE_DURATION_MS,
    );
  }, [stablePage, showChip, t]);

  const handlePageDelta = useCallback((delta: 1 | -1) => {
    turnPage(delta);
  }, [turnPage]);

  const suppressExitClick = useRef(false);
  const handleCenterTap = useCallback(() => {
    if (isImmersive) {
      // The browser can dispatch this tap's click after the page has left
      // performance mode and its annotation buttons have become active.
      suppressExitClick.current = true;
      exitImmersive();
    }
  }, [exitImmersive, isImmersive]);

  // Gesture-zoom commit: flushSync so the layout is at the real zoom before the
  // caller clears its CSS preview transform — one paint, no snap-back. Scroll is
  // adjusted so the gesture's focal point stays put.
  const handleZoomTo = useCallback((nextZoom: number, focal: { x: number; y: number }) => {
    const next = clampValue(Number(nextZoom.toFixed(2)), MIN_ZOOM, MAX_ZOOM);
    const prev = zoomRef.current;
    if (next === prev) return;
    emitEvent({ type: "zoom_change", from: prev, to: next });
    flushSync(() => setZoom(next));
    const viewport = viewportRef.current;
    if (viewport) {
      const ratio = next / prev;
      viewport.scrollLeft = (viewport.scrollLeft + focal.x) * ratio - focal.x;
      viewport.scrollTop = (viewport.scrollTop + focal.y) * ratio - focal.y;
    }
  }, [emitEvent, setZoom, viewportRef]);

  // Does the page ACTUALLY overflow? Measured, not inferred from the zoom
  // number or the fit: a portrait page zoomed on a landscape screen still fits
  // sideways, and handing the browser `pan-x` there would eat the swipe that
  // turns the page. The vertical edges ride along because the page controls
  // must not read "last page, nothing further" while half a page is still
  // below the fold. Observed on both boxes, because the canvas settles at its
  // new size a beat after the zoom state changes.
  const [isPannableX, setIsPannableX] = useState(false);
  const [scrollEdges, setScrollEdges] = useState({ atTop: true, atBottom: true });
  useEffect(() => {
    const viewport = viewportRef.current;
    const page = pageBoxNode;
    if (!viewport) return;
    const measure = () => {
      setIsPannableX(
        viewport.scrollWidth - viewport.clientWidth > SWIPE_EDGE_TOLERANCE_PX,
      );
      const maxScroll = readableScrollRange(viewport.scrollHeight - viewport.clientHeight);
      const next = maxScroll === 0
        ? { atTop: true, atBottom: true }
        : {
            atTop: viewport.scrollTop <= SCROLL_EDGE_TOLERANCE_PX,
            atBottom: viewport.scrollTop >= maxScroll - SCROLL_EDGE_TOLERANCE_PX,
          };
      setScrollEdges((current) =>
        current.atTop === next.atTop && current.atBottom === next.atBottom
          ? current
          : next,
      );
    };
    measure();
    viewport.addEventListener("scroll", measure, { passive: true });
    if (!page || typeof ResizeObserver === "undefined") {
      return () => viewport.removeEventListener("scroll", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(page);
    observer.observe(viewport);
    return () => {
      viewport.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, [viewportRef, pageBoxNode, stablePage, renderedPageWidth]);

  // Whether a turn has anywhere to go — a page away OR a screenful away.
  const canTurnBack = currentPage > 1 || !scrollEdges.atTop;
  const canTurnForward =
    (numPages !== null && currentPage < numPages) || !scrollEdges.atBottom;

  useViewerGestures({
    viewportRef,
    pinchTargetRef: pageBoxRef,
    enabled: showPdfChrome,
    zoom,
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    onPageDelta: handlePageDelta,
    onCenterTap: handleCenterTap,
    onZoomTo: handleZoomTo,
  });

  const handleKeyboardShortcuts = useCallback((event: KeyboardEvent) => {
    if (!blobUrl || isFetchError) return;

    const target = event.target as HTMLElement | null;
    const inField = isEditableTarget(event.target);
    const inPopper = Boolean(target?.closest?.("[data-radix-popper-content-wrapper]"));
    const inViewer = Boolean(target && rootRef.current?.contains(target));
    const outsideScope = keyScope === "viewer" && target !== document.body && !inViewer;

    if (event.key === "Escape") {
      // A menu open over the viewer (the annotation toolbar's ⋯) closes itself
      // first; putting a tool down or leaving immersive is the next Escape's.
      if (inPopper || (outsideScope && !isImmersive)) return;
      // The open sheet is the nearest thing to close: a field in it gives up
      // its focus first, then the sheet goes, and the score stays open.
      if (isSheetOpen) {
        event.preventDefault();
        event.stopPropagation();
        if (inField) target?.blur();
        else setSheetOpen(false);
        return;
      }
      if (claimKey?.(event)) return;
      // A field in the viewer's chrome keeps Escape for itself: it gives up
      // its focus, and the score stays open.
      // Capture phase + stopPropagation, so a wrapping Radix dialog never sees
      // it. Only the viewer's own fields: this listener is on the window, and a
      // dialog's field elsewhere on the page, or a popover's, closes its own.
      if (inField && inViewer) {
        event.preventDefault();
        event.stopPropagation();
        target?.blur();
        return;
      }
      if (isImmersive) {
        // Capture phase + stopPropagation so Esc leaves immersive without also
        // closing a wrapping Radix dialog.
        event.preventDefault();
        event.stopPropagation();
        exitImmersive();
      }
      return;
    }

    if (inField || inPopper) return;

    // The sheet keeps the reader's keys while it is open: its slider answers
    // arrows, and a page turning under it would move the score being chosen in.
    if (isSheetOpen) return;

    // An embedded viewer shares the page with a form: a key pressed on one of
    // its buttons is that control's, not a page turn or a tool.
    if (outsideScope) return;

    // An overlay's own keys (annotation tools, undo, a selection's nudge) come
    // before the page turns that share them.
    if (claimKey?.(event)) return;

    // Plain keys only — ctrl/⌘/alt combos belong to the browser and to
    // feature shortcuts. Shift stays: Shift+Space.
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const isSpace = event.key === " ";
    if (isSpace && ["BUTTON", "A"].includes(target?.tagName || "")) return;

    // Prev/next also cover Bluetooth page-turn pedals out of the box — their
    // factory profiles emit arrows, PageUp/PageDown or Space.
    if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key) || (isSpace && event.shiftKey)) {
      event.preventDefault();
      turnPage(-1);
      return;
    }
    if (["ArrowRight", "ArrowDown", "PageDown"].includes(event.key) || (isSpace && !event.shiftKey)) {
      event.preventDefault();
      turnPage(1);
      return;
    }
    if (event.key === "Home") { event.preventDefault(); changePage(1); return; }
    if (event.key === "End" && numPages) { event.preventDefault(); changePage(numPages); return; }
    if (event.key === "-" || event.key === "_") { event.preventDefault(); changeZoom(-ZOOM_STEP); return; }
    if (event.key === "+" || event.key === "=") { event.preventDefault(); changeZoom(ZOOM_STEP); return; }
    if (event.key === "0") { event.preventDefault(); resetZoom(); }
  }, [blobUrl, isFetchError, isImmersive, isSheetOpen, claimKey, keyScope, exitImmersive, changePage, turnPage, numPages, changeZoom, resetZoom]);

  useEffect(() => {
    if (docKey) emitEvent({ type: "open", docKey });
  }, [docKey, emitEvent]);

  // Surface the live page handle so an overlaySlot can drive navigation — and
  // the rendered page width, which is what tells a writing tool whether there
  // is room to write at all.
  useEffect(() => {
    onPageApiChange?.({
      currentPage,
      numPages,
      goToPage: changePage,
      turnPage,
      pageWidth: pageBox?.width ?? null,
    });
  }, [onPageApiChange, currentPage, numPages, changePage, turnPage, pageBox]);

  useEffect(() => {
    // Guard against a non-Blob slipping through (e.g. a persisted cache entry
    // rehydrated as `{}`): createObjectURL throws "Overload resolution failed"
    // on anything that isn't a Blob/MediaSource. Treat it as "no document".
    if (!(documentBlob instanceof Blob)) { setBlobUrl(null); return; }
    const url = URL.createObjectURL(documentBlob);
    setBlobUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [documentBlob]);

  useEffect(() => {
    window.addEventListener("keydown", handleKeyboardShortcuts, true);
    return () => window.removeEventListener("keydown", handleKeyboardShortcuts, true);
  }, [handleKeyboardShortcuts]);

  // Measure the rendered page box for the overlay seam. Only wired when a
  // caller actually needs the overlay, so the common viewer pays nothing. Keyed
  // on whether there is an overlay, never on the render function's identity: a
  // caller's overlay is rebuilt with every change to its marks, and a fresh
  // observer per change re-measured the page each time. One observer per page
  // box sees every zoom, fit and page change by itself. A new document starts
  // with no box, so its marks are never drawn on the previous document's
  // geometry; the fresh observer's first report supplies the new one.
  const hasPageOverlay = renderPageOverlay !== undefined;
  useEffect(() => {
    setPageBox(null);
    if (!hasPageOverlay || !pageBoxNode || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      // Same box, same object: handing back a new object for a sub-pixel
      // wobble would push it through the page API and the toolbar for nothing.
      setPageBox((current) =>
        current &&
        Math.abs(current.width - rect.width) < 0.5 &&
        Math.abs(current.height - rect.height) < 0.5
          ? current
          : { width: rect.width, height: rect.height },
      );
    });
    observer.observe(pageBoxNode);
    return () => observer.disconnect();
  }, [hasPageOverlay, pageBoxNode, blobUrl]);

  // The sheet opens from the bottom band, and performance mode puts the bands
  // away: it must not wait under the stage for the reader's return.
  useEffect(() => {
    if (isImmersive) setSheetOpen(false);
  }, [isImmersive]);

  const openSheet = useCallback(() => {
    setSheetTab(MAIN_SHEET_TAB);
    setSheetOpen(true);
  }, []);
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  const goToAndCloseSheet = useCallback((page: number) => {
    changePage(page);
    setSheetOpen(false);
  }, [changePage]);

  /** A page as every control of this viewer words it. */
  const pageText = useCallback(
    (page: number): string => (labelling ? pageLabelText(t, labelling, page) : folioText(t, page)),
    [labelling, t],
  );

  // The host's contents where it has them; the PDF's own bookmarks otherwise,
  // which carry no number for a page that prints none, as a printed contents.
  const sheetContents = useMemo<readonly PdfContentsEntry[]>(() => {
    if (contents) return contents;
    return outline.map((entry, index) => {
      const folio = labelling ? labelling.folioOf(entry.page) : entry.page;
      return {
        key: `${entry.page}-${index}`,
        title: entry.title,
        page: entry.page,
        depth: entry.depth,
        note: folio === null ? undefined : folioText(t, folio),
      };
    });
  }, [contents, outline, labelling, t]);

  const place = describePage?.(currentPage) ?? null;

  // Edge-to-edge in performance mode: a rounded corner over a full-bleed page
  // would clip actual music. Paper on the desk is square in every mode. Shared
  // by the page and the afterimage over it, which must read as the same sheet.
  const pageCornerClass = cn(
    !isDesk && !isImmersive && "rounded-surface",
    !isDesk && !isImmersive && isCompactViewport && "rounded-nested",
    isDesk && "paper-dim-dark",
  );
  // The bands' region on the desk: the same controls, in the page's ink. Not in
  // performance mode, which has no bands and keeps only island chrome. On the
  // island nothing is added, not even a wrapper.
  const bandInkClass = isDesk && !isImmersive ? "pdf-band-ink" : undefined;
  const inBandInk = (node: React.ReactNode): React.ReactNode =>
    bandInkClass ? <div className={cn("contents", bandInkClass)}>{node}</div> : node;

  return (
    <PdfImmersiveProvider value={isImmersive}>
    <PdfToolLayoutProvider value={toolLayout}>
    <PdfTopRowClaimProvider value={setTopRowClaimed}>
    <PdfPageTextProvider value={pageText}>
    <div
      ref={rootRef}
      onPointerDownCapture={() => { suppressExitClick.current = false; }}
      onClickCapture={(event) => {
        if (!suppressExitClick.current || event.detail === 0) return;
        suppressExitClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
      className={cn(
        "relative flex min-h-0 h-full w-full flex-1 flex-col overflow-hidden",
        isDesk ? "bg-score-desk text-ethereal-ink" : "bg-surface-inverse text-ink-on-inverse",
        className,
      )}
    >
      {!isDesk && (
        <div className="pointer-events-none absolute inset-0 bg-noise opacity-[0.02] mix-blend-color-burn light-ground-film" aria-hidden="true" />
      )}

      {/* The top band: reserved height, so what sits in it (the tool slot on
          the left, the utility controls on the right, both positioned over
          it below) never reaches the page. */}
      {!isImmersive && <div className="h-12 shrink-0" aria-hidden="true" />}

      {/* Shown before the document too, when the shell has a control in it:
          a stand that is loading or has failed must still close. Steps aside
          while an open markup bar holds the top row. The wrapper only carries
          the band's ink; `contents` keeps the toolbar positioned against the
          viewer. */}
      {!isImmersive && !isTopRowClaimed && inBandInk(
        <PdfToolbar
          showDocumentControls={showPdfChrome}
          blobUrl={blobUrl}
          canExport={canExport}
          supportsNativeShare={supportsNativeShare}
          isSharing={isSharing}
          isDownloading={isDownloading}
          utilitySlot={utilitySlot}
          onOpenInBrowser={handleOpenInBrowser}
          onShare={handleShare}
          onDownload={handleDownload}
          onEnterImmersive={enterImmersive}
        />,
      )}

      {/* Annotation tools live at the left of the top band; its right end is
          the utility controls (performance mode, export, the shell's close).
          As a row the width is capped so the two never overlap on a phone,
          until the open bar claims the row and spans it edge to edge. As a
          rail (`tool-rail:`, see toolRail.ts; only where the host allows it)
          the slot runs from the band down the page's left margin and stops
          above the bottom band; the cap no longer applies. The toolbar owns
          its own collapse-to-trigger, and in performance mode it shows only
          what a reader holding a tool needs to put it down. */}
      {showPdfChrome && toolbarSlot && (
        <div
          className={cn(
            "pointer-events-none absolute left-2 top-1 z-20 sm:left-4",
            isTopRowClaimed
              ? "right-2 sm:right-4"
              : "max-w-[calc(100%-13rem)] sm:max-w-[calc(100%-16rem)]",
            toolLayout === "rail" && "tool-rail:bottom-14 tool-rail:max-w-none",
            bandInkClass,
          )}
          data-pdf-gesture-exempt
        >
          {toolbarSlot}
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          ref={viewportRef}
          // data-pdf-viewport marks the scroll container for overlay content
          // that re-implements panning (e.g. finger-pan while a pen tool draws).
          data-pdf-viewport
          className={cn(
            "ethereal-scroll h-full overflow-auto overscroll-contain",
            // The fit clears exactly this padding (FIT_VERTICAL_RESERVE_*).
            // Performance mode has no bands to keep the page off, so every
            // inset there is black frame the reader has to squint past.
            isImmersive ? "p-0" : isDesk ? "px-5 py-9" : "p-2 sm:px-6 sm:py-3",
          )}
          style={{ touchAction: isPannableX ? "pan-x pan-y" : "pan-y" }}
        >
          {/* items-center vertically centres a page that fits (mobile letterbox
              → chrome sits in the top/bottom margins, off the music); with
              min-h-full it's overflow-safe — a taller-than-viewport (zoomed)
              page grows the box, so centring collapses to top-aligned + scroll. */}
          <div className="mx-auto flex min-h-full w-full items-center justify-center">
            {showLoadingState ? (
              <div className="flex min-h-full w-full items-center justify-center py-16"><EtherealLoader tempo={tempo} /></div>
            ) : isWaitingForNetwork ? (
              <div className="flex min-h-full w-full items-center justify-center px-6 py-12 sm:px-10">
                <StatePanel
                  tone="warning"
                  icon={<WifiOff size={28} className="text-ethereal-gold" aria-hidden="true" />}
                  title={t("pdf_viewer.offline_title", "No internet connection")}
                  description={t(
                    "pdf_viewer.offline_description",
                    "This document isn't stored on this device. It will open on its own once you're back online.",
                  )}
                  className="w-full max-w-md shadow-glass-ethereal"
                />
              </div>
            ) : isFetchError || viewerError ? (
              <div className="flex min-h-full w-full items-center justify-center px-6 py-12 sm:px-10">
                <StatePanel
                  tone="danger"
                  icon={<FileWarning size={28} className="text-ethereal-crimson" aria-hidden="true" />}
                  title={t("pdf_viewer.unavailable_title", "Document unavailable")}
                  description={errorMessage ?? t("pdf_viewer.error_generic", "The document could not be loaded.")}
                  actions={<Button variant="secondary" onClick={handleRetry}>{t("common.actions.retry", "Retry")}</Button>}
                  className="w-full max-w-md shadow-glass-ethereal"
                />
              </div>
            ) : blobUrl && renderedPageWidth ? (
              <Document
                file={blobUrl}
                onLoadSuccess={handleDocumentLoadSuccess}
                onLoadError={flagViewerError}
                onSourceError={flagViewerError}
                loading={<div className="flex min-h-full w-full items-center justify-center py-16"><EtherealLoader tempo={tempo} /></div>}
                className="mx-auto"
              >
                {/* Page window: the stable page sits in flow and defines the
                    box; the target + neighbours render invisibly on top so a
                    page turn swaps two READY canvases — no loader, no flash.
                    This element is also the pinch-preview transform target. */}
                <div ref={attachPageBox} className="relative w-fit">
                  {pagesToRender.map((page) => {
                    const isVisible = page === stablePage;
                    return (
                      <div
                        key={page}
                        className={isVisible ? "relative" : "invisible pointer-events-none absolute inset-0"}
                        aria-hidden={!isVisible}
                      >
                        <Page
                          pageNumber={page}
                          width={renderedPageWidth}
                          scale={zoom}
                          devicePixelRatio={devicePixelRatio}
                          canvasBackground="#ffffff"
                          canvasRef={isVisible ? visibleCanvasRef : undefined}
                          renderAnnotationLayer
                          renderTextLayer
                          onRenderSuccess={() => handlePageRendered(page)}
                          onLoadSuccess={({ originalWidth, originalHeight }) => {
                            const aspect = originalHeight / originalWidth;
                            if (!Number.isFinite(aspect) || aspect <= 0) return;
                            setPageAspects((current) => {
                              const byPage = current?.url === blobUrl ? current.byPage : {};
                              return byPage[page] === aspect
                                ? current
                                : { url: blobUrl, byPage: { ...byPage, [page]: aspect } };
                            });
                          }}
                          onLoadError={flagViewerError}
                          onRenderError={(error) => handlePageRenderError(page, error)}
                          loading={isVisible
                            ? <div className="flex min-h-[12rem] items-center justify-center py-8"><EtherealLoader tempo={tempo} /></div>
                            : null}
                          className={cn(
                            "overflow-hidden bg-white",
                            pageCornerClass,
                            !isImmersive && (isDesk ? "shadow-paper" : "shadow-glass-ethereal"),
                          )}
                        />
                      </div>
                    );
                  })}
                  {/* The afterimage: shown only while a zoom step renders. */}
                  <canvas
                    ref={attachAfterimage}
                    aria-hidden="true"
                    className={cn("pointer-events-none absolute inset-0 hidden h-full w-full", pageCornerClass)}
                  />
                  {renderPageOverlay && pageBox && (
                    // z-10 lifts the annotation surface ABOVE react-pdf's
                    // text layer (z-index 2) and annotation layer (z-index 3)
                    // so pen/comment input is captured instead of being
                    // swallowed by native text selection. In browse mode the
                    // surface is pointer-events:none, so text selection still
                    // passes through to the layer below.
                    <div
                      className="pointer-events-none absolute inset-0 z-10"
                      data-pdf-gesture-exempt
                      data-pdf-pinch-through
                    >
                      {renderPageOverlay({
                        pageNumber: stablePage,
                        width: pageBox.width,
                        height: pageBox.height,
                        scale: zoom,
                        readPixels: readPagePixels,
                      })}
                    </div>
                  )}
                </div>
              </Document>
            ) : (
              <div className="flex min-h-full w-full items-center justify-center py-16"><EtherealLoader tempo={tempo} /></div>
            )}
          </div>
        </div>

        {showPdfChrome && isImmersive && (
          <TapZoneHints
            viewportRef={viewportRef}
            pageBoxRef={pageBoxRef}
            measureKey={`${stablePage}:${renderedPageWidth ?? 0}:${zoom}`}
          />
        )}

        {/* Transient notices over the page area only; content opts back into
            pointer events on its own surface. */}
        {showPdfChrome && overlaySlot && (
          <div className="pointer-events-none absolute inset-0 z-20" data-pdf-gesture-exempt>
            {overlaySlot}
          </div>
        )}
      </div>

      {/* The bottom band, reserved before the document arrives so the page
          is fitted once, to the box it will keep. */}
      {!isImmersive && (
        <div className={cn("box-content h-12 shrink-0 pb-[env(safe-area-inset-bottom)]", bandInkClass)}>
          {showPdfChrome && (
            <PdfBottomNav
              currentPage={currentPage}
              numPages={numPages}
              labelling={labelling}
              place={place}
              zoom={zoom}
              minZoom={MIN_ZOOM}
              maxZoom={MAX_ZOOM}
              zoomStep={ZOOM_STEP}
              canTurnBack={canTurnBack}
              canTurnForward={canTurnForward}
              onTurn={turnPage}
              onZoomChange={changeZoom}
              onResetZoom={resetZoom}
              isSheetOpen={isSheetOpen}
              onOpenSheet={openSheet}
            />
          )}
        </div>
      )}

      <AnimatePresence>
        {showPdfChrome && isSheetOpen && numPages !== null && (
          <PdfSheet
            key="sheet"
            title={title}
            activeTab={sheetTab}
            onTabChange={setSheetTab}
            onClose={closeSheet}
            tabs={[
              {
                id: MAIN_SHEET_TAB,
                label: mainTabLabel ?? t("pdf_viewer.sheet_document", "Dokument"),
                content: (
                  <PdfReadingPanel
                    contents={sheetContents}
                    contentsTitle={contentsTitle ?? t("pdf_viewer.outline_title", "Spis treści")}
                    currentPage={currentPage}
                    numPages={numPages}
                    labelling={labelling}
                    onGoTo={changePage}
                    onGoToAndClose={goToAndCloseSheet}
                    onCloseSheet={closeSheet}
                    fitMode={fitMode}
                    resolvedFit={resolvedFit}
                    onFitModeChange={setFitMode}
                    hostSection={sheetSection}
                    file={
                      canExport
                        ? {
                            canOpenInBrowser: !!blobUrl,
                            supportsNativeShare,
                            isSharing,
                            isDownloading,
                            onDownload: handleDownload,
                            onShare: handleShare,
                            onOpenInBrowser: handleOpenInBrowser,
                          }
                        : null
                    }
                  />
                ),
              } satisfies PdfSheetTab,
              ...(sheetTabs ?? []),
            ]}
          />
        )}
      </AnimatePresence>

      {/* Modal layer (the annotation guide): above every piece of chrome, so
          nothing behind it — the bottom nav's arrows above all — can be
          reached while it is open. */}
      {showPdfChrome && modalSlot && (
        <div className="pointer-events-none absolute inset-0 z-30" data-pdf-gesture-exempt>
          {modalSlot}
        </div>
      )}

      {/* Transient feedback chip: page position in performance mode. */}
      <AnimatePresence>
        {chip && (
          <motion.div
            key={chip.id}
            initial={{ opacity: 0, x: "-50%", y: 8 }}
            animate={{ opacity: 1, x: "-50%", y: 0 }}
            exit={{ opacity: 0, x: "-50%" }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="pointer-events-none absolute bottom-8 left-1/2 z-30 rounded-full border border-line-on-inverse bg-surface-inverse/90 px-4 py-2 shadow-[0_8px_32px_rgba(0,0,0,0.4)] backdrop-blur-md"
            data-pdf-gesture-exempt
          >
            <Text
              color="ink-on-inverse"
              className="text-xs font-medium tabular-nums tracking-wider"
            >
              {chip.text}
            </Text>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </PdfPageTextProvider>
    </PdfTopRowClaimProvider>
    </PdfToolLayoutProvider>
    </PdfImmersiveProvider>
  );
};
