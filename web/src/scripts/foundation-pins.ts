/**
 * @file foundation-pins.ts
 * @description What the sheets that hold still on /fundacja (a programme's window, the act) cannot
 *  know from a stylesheet: how tall each one came out, and that one has been covered. The motion
 *  itself is CSS (components/foundation/FoundationWindows, FoundationAct).
 *
 *  A SHEET TALLER THAN THE SCREEN holds only once its foot is in view. A sticky offset cannot name
 *  the element's own height, so it is measured here into `--pin-height`.
 *
 *  THE KEYBOARD NEVER LANDS UNDER A SHEET. A window the next one has covered still stands in the
 *  viewport, so the browser sees no reason to scroll to a link inside it. A focus that arrives by
 *  keyboard brings its window back whole.
 * @module scripts/foundation-pins
 */

/** Two positions this close are the same place on a fractional display. */
const SAME_PLACE_PX = 2;

export function setupFoundationPins(root: HTMLElement): () => void {
  const pins = [...root.querySelectorAll<HTMLElement>("[data-pin]")];
  const windows = pins.filter((pin) => "window" in pin.dataset);

  const measured = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (target instanceof HTMLElement) target.style.setProperty("--pin-height", `${target.offsetHeight}px`);
    }
  });
  for (const pin of pins) measured.observe(pin);

  let frame = 0;
  const onFocus = (event: FocusEvent): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches(":focus-visible")) return;
    const at = windows.findIndex((sheet) => sheet.contains(target));
    const sheet = windows[at];
    const stack = sheet?.parentElement;
    if (!sheet || !stack) return;
    // After the browser's own scroll to the focus, which would otherwise have the last word.
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const above = windows.slice(0, at).reduce((sum, earlier) => sum + earlier.offsetHeight, 0);
      const held = stack.getBoundingClientRect().top + window.scrollY + above + Math.max(0, sheet.offsetHeight - window.innerHeight);
      if (Math.abs(window.scrollY - held) > SAME_PLACE_PX) window.scrollTo({ top: held, behavior: "instant" });
    });
  };
  root.addEventListener("focusin", onFocus);

  return () => {
    measured.disconnect();
    cancelAnimationFrame(frame);
    root.removeEventListener("focusin", onFocus);
  };
}
