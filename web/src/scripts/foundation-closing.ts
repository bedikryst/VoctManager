/**
 * @file foundation-closing.ts
 * @description The lines over the foot of /fundacja and /mecenat: the last seconds of the
 *  recording /fundacja opens with, drawn once from the window's left edge at that opening's own pace
 *  and drawn again when the window's size changes. Nothing plays and nothing moves. Markup and
 *  styles: components/foundation/FoundationClosing.
 * @module scripts/foundation-closing
 */

import { drawPassing, RECORDING_S, sheetOf } from "./film-lines";

/** Seconds of the recording shown, on a phone and on a wider window. */
const TAIL_NARROW = 9;
const TAIL_WIDE = 20;
const NARROW = 720;
/** The recording ends at this share of the window's width; past it is silence. */
const END_AT = 0.78;
/** The band the lines keep to, by the sheet's height: air over them, and over the word below. */
const BAND_TOP = 0.24;
const BAND_BOTTOM = 0.86;

export function setupClosingLines(canvas: HTMLCanvasElement): () => void {
  const draw = (): void => {
    const sheet = sheetOf(canvas);
    if (!sheet) return;
    const tail = sheet.width < NARROW ? TAIL_NARROW : TAIL_WIDE;
    const ink = getComputedStyle(canvas).color;
    drawPassing(
      sheet,
      {
        now: RECORDING_S - tail,
        needle: 0,
        span: tail / END_AT,
        top: sheet.height * BAND_TOP,
        bottom: sheet.height * BAND_BOTTOM,
        front: Infinity,
      },
      { ahead: ink, heard: ink },
    );
  };
  // Its first report comes at once, so this is the first drawing too.
  const size = new ResizeObserver(draw);
  size.observe(canvas);
  return () => size.disconnect();
}
