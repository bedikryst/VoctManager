/**
 * @file foundation-pins.ts
 * @description What a sheet that holds still on /fundacja (the act) cannot know from a stylesheet:
 *  how tall it came out. One taller than the screen holds only once its foot is in view, and a
 *  sticky offset cannot name the element's own height, so it is measured here into `--pin-height`.
 *  The motion itself is CSS (components/foundation/FoundationAct).
 * @module scripts/foundation-pins
 */

export function setupFoundationPins(root: HTMLElement): () => void {
  const measured = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (target instanceof HTMLElement) target.style.setProperty("--pin-height", `${target.offsetHeight}px`);
    }
  });
  for (const pin of root.querySelectorAll<HTMLElement>("[data-pin]")) measured.observe(pin);
  return () => measured.disconnect();
}
