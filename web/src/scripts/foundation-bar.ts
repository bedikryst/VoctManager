/**
 * @file foundation-bar.ts
 * @description What the bar of /fundacja and /mecenat cannot know from a stylesheet: the ground under it, the part
 *  being read and whether the opening has passed. Markup and styles:
 *  components/foundation/FoundationBar.
 *
 *  READ, NOT OBSERVED. The act's night withdraws from the paper on a scroll timeline, so its edge
 *  moves on its own while the page scrolls; the boxes are read once a frame while anything moves,
 *  and the bar is written to only when an answer changes.
 *
 *  A PART BEGINS AT ITS NAME, or, where the name stands low in a photograph that is already the
 *  part, at what carries `data-bar-start`.
 *
 *  THE GROUND is night while anything marked `data-bar-night` lies under the bar's middle. An
 *  element that is not drawn has no box, so an act without its motion is paper from the start.
 *  Of two marked one in the other, or one over the other, the later in the page is the one seen.
 *  Where it is marked "flat", it is the plain night and nothing lit passes under the words: the bar
 *  lays no shade there, which would stand as a smear on the paper that opens next to it.
 *
 *  THE OPENING HAS PASSED when the part after it, `data-after-opening`, has come up over it: the
 *  opening holds still under that part, so its own box says nothing.
 * @module scripts/foundation-bar
 */

/** A part is being read once its name has risen past this share of the window. */
const READING_LINE = 0.5;
/** The opening has passed once this share of the window is all that is left of it. */
const OPENING_LEFT = 0.3;

export function setupFoundationBar(bar: HTMLElement): () => void {
  const nights = [...document.querySelectorAll<HTMLElement>("[data-bar-night]")];
  const next = document.querySelector<HTMLElement>("[data-after-opening]");
  const parts = [...bar.querySelectorAll<HTMLAnchorElement>("[data-bar-part]")].flatMap((link) => {
    const part = document.getElementById(link.hash.slice(1));
    const name = part?.querySelector("[data-bar-start]") ?? part?.querySelector("h2");
    return name ? [{ link, name }] : [];
  });

  const read = (): void => {
    const middle = bar.offsetHeight / 2;
    const night = nights.findLast((el) => {
      const box = el.getBoundingClientRect();
      return box.top <= middle && box.bottom > middle;
    });
    const ground = night ? "night" : "paper";
    if (bar.dataset.ground !== ground) bar.dataset.ground = ground;
    bar.toggleAttribute("data-flat", night?.dataset.barNight === "flat");

    const height = window.innerHeight;
    const past = (next?.getBoundingClientRect().top ?? 0) < height * OPENING_LEFT;
    bar.toggleAttribute("data-past", past);

    const line = height * READING_LINE;
    const current = parts.findLast(({ name }) => name.getBoundingClientRect().top < line);
    for (const part of parts) {
      if (part === current) part.link.setAttribute("aria-current", "location");
      else part.link.removeAttribute("aria-current");
    }
  };

  let frame = 0;
  const wake = (): void => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      read();
    });
  };
  window.addEventListener("scroll", wake, { passive: true });
  // The page's own height, too: a font or a photograph that arrives moves every part under it.
  const size = new ResizeObserver(wake);
  size.observe(document.body);
  read();

  return () => {
    window.removeEventListener("scroll", wake);
    size.disconnect();
    cancelAnimationFrame(frame);
  };
}
