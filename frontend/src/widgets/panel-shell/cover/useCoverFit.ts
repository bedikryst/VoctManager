/**
 * @file useCoverFit.ts
 * @description How many of the cover's collapse steps the top bar needs, found
 * by measuring, not by breakpoints: the bar's content depends on the titles on
 * the shelf, the language and the rooms the account has, and no width chosen
 * in advance knows those. The caller lists the steps in the order they apply
 * (`Nowy projekt` to a `+`, then the shelf's other tabs one by one into `+N`,
 * then `Archiwum`); this hook answers how many of them are applied.
 *
 * Each pass renders whole, measures where the bar's last element ends, and
 * applies one more step while it ends past the bar's content edge. The passes
 * run in layout effects, so only the fitted bar is ever painted. Nothing is
 * measured before `document.fonts.ready`: fallback metrics are narrower than
 * Cormorant's and give the wrong collapse. A width change or a late font load
 * starts the count again from the whole bar.
 * @module widgets/panel-shell/cover/useCoverFit
 */

import { useEffect, useLayoutEffect, useState, type RefObject } from "react";

/** Subpixel slack, so a bar that ends on its edge to the half pixel still fits. */
const EDGE_SLACK_PX = 0.5;

export const useCoverFit = (
  barRef: RefObject<HTMLElement | null>,
  endRef: RefObject<HTMLElement | null>,
  stepCount: number,
  contentKey: string,
): number => {
  const [fontsReady, setFontsReady] = useState(false);
  const [epoch, setEpoch] = useState(0);

  useEffect(() => {
    let live = true;
    const refit = (): void => setEpoch((value) => value + 1);
    void document.fonts.ready.then(() => {
      if (live) setFontsReady(true);
    });
    document.fonts.addEventListener("loadingdone", refit);
    return () => {
      live = false;
      document.fonts.removeEventListener("loadingdone", refit);
    };
  }, []);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar || typeof ResizeObserver === "undefined") return undefined;
    let width = bar.clientWidth;
    const observer = new ResizeObserver(() => {
      if (bar.clientWidth === width) return;
      width = bar.clientWidth;
      setEpoch((value) => value + 1);
    });
    observer.observe(bar);
    return () => observer.disconnect();
  }, [barRef]);

  const key = `${contentKey}|${stepCount}|${epoch}`;
  const [fit, setFit] = useState({ key, level: 0 });
  // A new content or width starts from the whole bar, already in this render.
  if (fit.key !== key) setFit({ key, level: 0 });
  const level = fit.key === key ? fit.level : 0;

  useLayoutEffect(() => {
    if (!fontsReady || level >= stepCount) return;
    const bar = barRef.current;
    const end = endRef.current;
    if (!bar || !end) return;
    const edge = bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight);
    if (end.getBoundingClientRect().right > edge + EDGE_SLACK_PX) {
      setFit({ key, level: level + 1 });
    }
  }, [barRef, endRef, fontsReady, key, level, stepCount]);

  return level;
};
