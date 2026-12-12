/**
 * @file useSiteCursor.ts
 * @description The site cursor. The pointer is the operating system's, drawn from the images in
 *  `cursor/fermata.ts`, so it never trails the mouse and its click point never moves. This hook
 *  decides three things about it:
 *   • its ink, from the ground under the pointer (`cursor/ink.ts`), measured whenever the pointer
 *     enters an element, the page scrolls beneath it, or a hover fill starts;
 *   • the fermata's arch, which rests lifted and closes onto its dot over an action. The frames are
 *     written as `data-cursor-frame` onto the element under the pointer, which restyles that element
 *     alone; reduced motion swaps them at once;
 *   • the two figures that have to paint in the document at the pointer, on the `.site-cursor`
 *     element: the loupe over a photograph that opens, and the film's scrub time.
 *
 *  Off for touch and coarse pointers, while the comment mode runs (`comment-mode/presence.ts`), on
 *  a page that keeps the system pointer (`<html data-native-cursor>`), and in forced colours, where
 *  the system's high-contrast pointer is the reader's own. `styles/cursor.css` applies every mark
 *  only under `.has-custom-cursor`.
 * @module features/landing/hooks/useSiteCursor
 */

import { useEffect } from "react";

import { commentModeActive, onCommentModeChange } from "../../../comment-mode/presence";
import { FRAME_COUNT, fermataStyleSheet } from "../cursor/fermata";
import { stampInk } from "../cursor/ink";
import { formatTime } from "../video/formatTime";

// The arch closes over an action whose cursor is the fermata itself. Photographs, film, frame
// halves, downloads and the scrub rail put a tool in the dot's place and leave the arch alone.
const ACTION_SELECTOR = 'a[href], button:enabled, summary, [role="link"], [role="button"]';
const TOOL_SELECTOR =
  '[data-image-open], [data-cursor], .vplayer-stage, .excerpts-line, .excerpts-glyph, a[download]';

// Closing takes 160 ms and opening 120 ms over the whole travel; a gesture reversed midway runs
// from where the arch stands, for the share of the travel that remains.
const CLOSE_MS = 160;
const OPEN_MS = 120;
const CLOSED = FRAME_COUNT - 1;

// The loupe over a `[data-image-open]` photograph (styles/cursor.css, `.is-frame.has-lens`).
//   SIZE  — the lens's diameter, and the same 60 the stylesheet draws. The sampled point has to
//           land at the lens's own centre, so these are one number kept in two files.
//   Z     — magnification against the rendition the PAGE is showing. A trigger publishes the
//           frame's renditions (up to 1920) where its panel is served 560 or 1200, so at this
//           factor the lens is still reading real pixels rather than stretching the panel's.
//   PRESS — where Z travels while the button is held. The lens pushing INTO the picture is the
//           press cue, in place of a box that changes size and takes the sampled centre with it.
//   LERP  — how fast it travels per frame: magnification that snaps reads as a glitch,
//           magnification that eases reads as glass. Reduced motion lands it at once.
const LENS_SIZE = 60;
const LENS_Z = 2.2;
const LENS_Z_PRESS = 2.9;
const LENS_Z_LERP = 0.16;

/**
 * Lens renditions, keyed by the trigger's `data-image-src`. The value is the candidate the
 * browser CHOSE, not the attribute: the loader hands it the trigger's own `sizes` + `srcset`
 * unchanged so it resolves to the same file `scripts/image-triggers.ts` warms on the same hover.
 * Requesting `src` directly would pull the 1920 into a window that had already fetched the 1200
 * — a second copy of a photograph already on its way.
 *
 * Module scope rather than effect scope because a decoded photograph outlives a hover, and the
 * hook mounts once per document. Nothing is evicted: one short string per photograph the pointer
 * has actually rested on.
 */
const lensSources = new Map<string, string>();
/** Requests in flight, so a pointer resting on a panel asks once instead of once per frame. */
const lensRequested = new Set<string>();

/**
 * The rendition to sample, or `null` while it is still arriving.
 *
 * The lens draws its file over the `<img>`'s box, so the file has to be the shape of what that box
 * shows. By default that is the photograph the frame opens. A trigger whose `<img>` is a different
 * cut of it (a portrait cut from a landscape frame) declares `data-lens="cut"`, and the lens
 * samples the `<img>`'s own renditions instead: the whole frame drawn over a box of another shape
 * is squeezed into it, and the patch under the ring is not the patch the pointer stands on. Those
 * renditions are chosen for the width the lens draws them at fully pressed, so the `<img>`'s
 * ladder has to reach that far.
 */
const lensSourceFor = (
  trigger: HTMLElement,
  shown: HTMLImageElement,
  boxWidth: number,
): string | null => {
  const cut = trigger.dataset.lens === "cut";
  const key = cut ? shown.getAttribute("src") : trigger.dataset.imageSrc;
  if (!key) return null;
  const ready = lensSources.get(key);
  if (ready) return ready;
  if (lensRequested.has(key)) return null;
  lensRequested.add(key);
  const img = new Image();
  img.decoding = "async";
  // `sizes` before `srcset` before `src`: the candidate is chosen the moment the source set is,
  // and an unset `sizes` at that moment is chosen against a 100vw default.
  if (cut) {
    img.sizes = `${Math.ceil(boxWidth * LENS_Z_PRESS)}px`;
    if (shown.srcset) img.srcset = shown.srcset;
  } else {
    if (trigger.dataset.imageSizes) img.sizes = trigger.dataset.imageSizes;
    if (trigger.dataset.imageSrcset) img.srcset = trigger.dataset.imageSrcset;
  }
  img.src = key;
  const settle = (): void => {
    lensSources.set(key, img.currentSrc || key);
  };
  if (img.complete && img.naturalWidth > 0) settle();
  else img.addEventListener("load", settle, { once: true });
  return null;
};

/** The marks' stylesheet, built once per document and adopted again if a swap ever drops it. */
let marks: CSSStyleSheet | null = null;
const adoptMarks = (): void => {
  if (!marks) {
    marks = new CSSStyleSheet();
    marks.replaceSync(fermataStyleSheet());
  }
  if (!document.adoptedStyleSheets.includes(marks)) {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, marks];
  }
};

export function useSiteCursor(cursorRef: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = cursorRef.current;
    if (!el) return;
    if (!window.matchMedia("(pointer: fine) and (hover: hover)").matches) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const forcedColors = window.matchMedia("(forced-colors: active)");
    adoptMarks();

    // The island persists across ClientRouter swaps (transition:persist), so this effect runs once,
    // while Astro replaces body.className with the new page's on every swap: the after-swap
    // listener below puts the class back, or leaves it off on a `data-native-cursor` page.
    const cursorOff = (): boolean =>
      commentModeActive() ||
      document.documentElement.hasAttribute("data-native-cursor") ||
      forcedColors.matches;
    const syncClass = (): void => {
      document.body.classList.toggle("has-custom-cursor", !cursorOff());
    };
    syncClass();
    const dropModeWatch = onCommentModeChange(syncClass);
    forcedColors.addEventListener("change", syncClass);

    let pointerX = 0;
    let pointerY = 0;
    let hasPointer = false;
    let hovered: Element | null = null;

    const measure = (): void => {
      if (hasPointer && !cursorOff()) stampInk(pointerX, pointerY);
    };

    // ── The arch ──────────────────────────────────────────────────────────────────────────────
    let closing = false;
    let frame = 0;
    let frameRaf: number | null = null;
    let framed: Element | null = null;

    // The frame follows the pointer from element to element, so an arch still opening after the
    // pointer has left a link keeps opening on whatever the pointer now stands on.
    const paintFrame = (): void => {
      if (framed && framed !== hovered) framed.removeAttribute("data-cursor-frame");
      framed = hovered;
      if (!hovered) return;
      const step = String(Math.round(frame));
      if (step === "0") hovered.removeAttribute("data-cursor-frame");
      else if (hovered.getAttribute("data-cursor-frame") !== step) hovered.setAttribute("data-cursor-frame", step);
    };

    const moveArch = (): void => {
      if (frameRaf !== null) {
        window.cancelAnimationFrame(frameRaf);
        frameRaf = null;
      }
      const target = closing ? CLOSED : 0;
      if (reducedMotion.matches || frame === target) {
        frame = target;
        paintFrame();
        return;
      }
      const from = frame;
      const duration = ((closing ? CLOSE_MS : OPEN_MS) * Math.abs(target - from)) / CLOSED;
      const start = performance.now();
      const draw = (now: number): void => {
        const t = Math.min(1, (now - start) / duration);
        frame = from + (target - from) * (1 - (1 - t) ** 2);
        paintFrame();
        frameRaf = t < 1 ? window.requestAnimationFrame(draw) : null;
      };
      draw(start);
    };

    const setHovered = (target: Element | null): void => {
      hovered = target;
      const action = target?.closest(ACTION_SELECTOR) ?? null;
      const next = Boolean(action && !action.closest(TOOL_SELECTOR));
      if (next === closing) {
        paintFrame();
        return;
      }
      closing = next;
      moveArch();
    };

    // ── The loupe and the scrub time ──────────────────────────────────────────────────────────
    let lensUrl: string | null = null;
    let lensRect: DOMRect | null = null;
    let lensZ = LENS_Z;
    let raf: number | null = null;

    const clearLens = (): void => {
      if (!lensUrl) return;
      lensUrl = null;
      lensRect = null;
      lensZ = LENS_Z;
      el.classList.remove("has-lens");
      el.style.removeProperty("--lens");
      el.style.removeProperty("--lens-w");
      el.style.removeProperty("--lens-h");
      el.style.removeProperty("--lens-x");
      el.style.removeProperty("--lens-y");
    };

    /**
     * Put the point the pointer stands on at the lens's centre, clamped to the photograph's own
     * edges, as a loupe reaching the margin of a print stops panning rather than sliding off onto
     * the table. A photograph narrower than the lens has no room to pan and is centred instead.
     */
    const paintLens = (): void => {
      const rect = lensRect;
      if (!rect) return;
      const wanted = el.classList.contains("is-down") ? LENS_Z_PRESS : LENS_Z;
      lensZ += (wanted - lensZ) * (reducedMotion.matches ? 1 : LENS_Z_LERP);
      const w = rect.width * lensZ;
      const h = rect.height * lensZ;
      const half = LENS_SIZE / 2;
      const x =
        w > LENS_SIZE
          ? Math.min(0, Math.max(LENS_SIZE - w, half - (pointerX - rect.left) * lensZ))
          : (LENS_SIZE - w) / 2;
      const y =
        h > LENS_SIZE
          ? Math.min(0, Math.max(LENS_SIZE - h, half - (pointerY - rect.top) * lensZ))
          : (LENS_SIZE - h) / 2;
      el.style.setProperty("--lens-w", `${w}px`);
      el.style.setProperty("--lens-h", `${h}px`);
      el.style.setProperty("--lens-x", `${x}px`);
      el.style.setProperty("--lens-y", `${y}px`);
    };

    // Frames continue only while the lens is up, to ease its press; everywhere else one paint per
    // move is all the figure needs.
    const render = (): void => {
      el.style.transform = `translate3d(${pointerX}px, ${pointerY}px, 0) translate(-50%, -50%)`;
      if (lensUrl) paintLens();
      raf = lensUrl ? window.requestAnimationFrame(render) : null;
    };

    const move = (event: MouseEvent): void => {
      pointerX = event.clientX;
      pointerY = event.clientY;
      hasPointer = true;
      const target = event.target instanceof Element ? event.target : null;
      // The scrub rail publishes the media duration (data-duration); the hovered X maps to the
      // timestamp shown above the native upright. Pointer capture during a drag keeps retargeting
      // mousemove here, so the time stays live when the pointer strays off the rail mid-scrub.
      const seekEl = target?.closest<HTMLElement>('[data-cursor="seek"]') ?? null;
      const frameEl = seekEl ? null : (target?.closest<HTMLElement>("[data-image-open]") ?? null);
      // Ordinary surfaces need nothing here; a figure that was showing needs one pass to clear.
      if (!seekEl && !frameEl && !el.classList.contains("is-seek") && !el.classList.contains("is-frame")) {
        return;
      }

      if (seekEl) {
        const rect = seekEl.getBoundingClientRect();
        const duration = Number(seekEl.dataset.duration);
        el.setAttribute(
          "data-time",
          Number.isFinite(duration) && duration > 0 && rect.width > 0
            ? formatTime(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * duration)
            : "",
        );
      }
      el.classList.toggle("is-seek", Boolean(seekEl));
      el.classList.toggle("is-frame", Boolean(frameEl));

      // The loupe measures the IMAGE's box, not the trigger's: a trigger that is a NAME rather than
      // a picture (the colophon's photographers) has no `<img>` and keeps the native lens mark.
      // While the frame's rendition arrives, the photograph already on the page stands in for it.
      const lensImg = frameEl?.querySelector<HTMLImageElement>("img") ?? null;
      const lensBox = lensImg?.getBoundingClientRect() ?? null;
      const nextLens =
        frameEl && lensImg && lensBox
          ? (lensSourceFor(frameEl, lensImg, lensBox.width) ??
            (lensImg.naturalWidth ? lensImg.currentSrc : null))
          : null;
      if (lensBox && nextLens) {
        lensRect = lensBox;
        if (nextLens !== lensUrl) {
          lensUrl = nextLens;
          el.style.setProperty("--lens", `url("${nextLens}")`);
          el.classList.add("has-lens");
        }
      } else {
        clearLens();
      }

      if (raf !== null) window.cancelAnimationFrame(raf);
      render();
    };

    // ── Listeners ─────────────────────────────────────────────────────────────────────────────
    const over = (event: PointerEvent): void => {
      if (event.pointerType !== "mouse") return;
      pointerX = event.clientX;
      pointerY = event.clientY;
      hasPointer = true;
      measure();
      setHovered(event.target instanceof Element ? event.target : null);
    };
    const out = (event: PointerEvent): void => {
      if (event.pointerType === "mouse" && event.relatedTarget === null) setHovered(null);
    };
    const fill = (event: TransitionEvent): void => {
      if (
        event.propertyName === "background-color" &&
        event.target instanceof Element &&
        event.target.matches(":hover")
      ) {
        measure();
      }
    };
    let scrollRaf: number | null = null;
    const scroll = (): void => {
      if (scrollRaf !== null) return;
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = null;
        measure();
      });
    };
    // The pointer stays put across a navigation: the new page is measured where it already is.
    const afterSwap = (): void => {
      syncClass();
      adoptMarks();
      framed = null;
      setHovered(hasPointer ? document.elementFromPoint(pointerX, pointerY) : null);
      measure();
    };

    const leave = (): void => {
      el.style.opacity = "0";
    };
    const enter = (): void => {
      el.style.opacity = "";
    };
    // The press deepens the loupe's magnification (paintLens).
    const down = (event: MouseEvent): void => {
      if (event.button === 0 && !cursorOff()) el.classList.add("is-down");
    };
    const up = (): void => {
      el.classList.remove("is-down");
    };

    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", out);
    document.addEventListener("transitionrun", fill);
    document.addEventListener("astro:after-swap", afterSwap);
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("mousemove", move, { passive: true });
    window.addEventListener("mouseleave", leave);
    window.addEventListener("mouseenter", enter);
    window.addEventListener("mousedown", down);
    window.addEventListener("mouseup", up);
    window.addEventListener("blur", up);

    return () => {
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("transitionrun", fill);
      document.removeEventListener("astro:after-swap", afterSwap);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseleave", leave);
      window.removeEventListener("mouseenter", enter);
      window.removeEventListener("mousedown", down);
      window.removeEventListener("mouseup", up);
      window.removeEventListener("blur", up);
      forcedColors.removeEventListener("change", syncClass);
      dropModeWatch();
      if (frameRaf !== null) window.cancelAnimationFrame(frameRaf);
      if (scrollRaf !== null) window.cancelAnimationFrame(scrollRaf);
      if (raf !== null) window.cancelAnimationFrame(raf);
      framed?.removeAttribute("data-cursor-frame");
      document.body.classList.remove("has-custom-cursor");
    };
  }, [cursorRef]);
}
