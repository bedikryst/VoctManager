/**
 * @file photograph-step.ts
 * @description The step between /fundacja and a concert's page: the photograph both pages show stays
 *  on the screen and the page around it changes, on the way in and on the way back. This module says
 *  which photograph that is and where it lies on either page; the choreography is
 *  styles/transitions.css (the "photograph" direction).
 *
 *  ONE NAME ON BOTH PAGES. The element whose frame a concert's photograph fills carries
 *  `data-frame-of="<concert id>"`, on /fundacja's windows and on the concert's hero. A navigation
 *  between two pages that show the same one takes the step; every other turns the leaf.
 *
 *  THE PHOTOGRAPH, NOT ITS CROP. The two pages crop one frame differently, and a window of /fundacja
 *  is nearly always caught half covered by its neighbour, so neither element can travel itself: two
 *  crops laid over each other show everything twice. What travels is a copy of the whole photograph,
 *  laid exactly over the one on the screen and moved to where the next page draws it. It waits
 *  behind the page, where only the transition's snapshot sees it. A frame lit brighter than the
 *  evenings lies under a veil on both pages (`--veil`, set on /fundacja's window); the copy wears it
 *  too, or the step would flash between two dark pages.
 *
 *  Nothing here decides where a link leads. Reduced motion, a browser without view transitions, a
 *  photograph off the screen and one that will not decode all leave the navigation as it was.
 * @module scripts/photograph-step
 */

const DIRECTION = "photograph";
/** The router's own attribute for the direction, held on `<html>` for the whole transition. */
const DIRECTION_ATTRIBUTE = "data-astro-transition";
/** Less of the photograph than this share of the window, and there is nothing to hold on to. */
const LEAST_IN_VIEW = 0.2;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
}

interface Step {
  readonly concert: string;
  readonly copy: HTMLImageElement;
  /** Where the copy lies on the page being left; followed until the page is gone. */
  from: Box;
  frame: number;
}

const framesOf = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>("[data-frame-of]")];

const photographIn = (frame: HTMLElement): HTMLImageElement | null => frame.querySelector<HTMLImageElement>("picture.bleed img");

/** How much of the window's height the frame shows: a window of /fundacja is covered by the next. */
const inView = (frame: HTMLElement): number => {
  const box = frame.getBoundingClientRect();
  const cover = frame.matches("[data-window]") ? frame.nextElementSibling?.getBoundingClientRect().top : undefined;
  return (Math.min(box.bottom, window.innerHeight, cover ?? Infinity) - Math.max(box.top, 0)) / window.innerHeight;
};

/** Where the whole photograph lies, past the crop its frame makes and under every transform on it.
    `ratio` comes from the file, because the attributes state the landscape one's on a phone too. */
const photographBox = (img: HTMLImageElement, ratio: number): Box => {
  const crop = img.getBoundingClientRect();
  const [x = 50, y = 50] = getComputedStyle(img).objectPosition.split(" ").map(Number.parseFloat);
  const width = Math.max(crop.width, crop.height * ratio);
  return {
    left: crop.left + ((crop.width - width) * x) / 100,
    top: crop.top + ((crop.height - width / ratio) * y) / 100,
    width,
  };
};

const ratioOf = (img: HTMLImageElement): number => img.naturalWidth / img.naturalHeight;

/** 0–1, how much of the night lies over the whole frame; the concert's hero states none. */
const veilOf = (frame: HTMLElement | undefined): number => Number.parseFloat(frame?.style.getPropertyValue("--veil") ?? "") || 0;

/** The photograph on the screen that the incoming page shows as well, copied and laid over itself. */
const takeUp = async (incoming: Document): Promise<Step | undefined> => {
  const next = new Map(framesOf(incoming).map((frame) => [frame.dataset.frameOf, frame]));
  const [frame] = framesOf(document)
    .filter((candidate) => next.has(candidate.dataset.frameOf) && inView(candidate) >= LEAST_IN_VIEW)
    .sort((a, b) => inView(b) - inView(a));
  const concert = frame?.dataset.frameOf;
  const shown = frame && photographIn(frame);
  if (!concert || !shown?.currentSrc || !shown.naturalWidth) return undefined;

  const copy = new Image();
  copy.className = "photograph-step";
  copy.alt = "";
  copy.src = shown.currentSrc;
  copy.style.setProperty("--veil", String(Math.max(veilOf(frame), veilOf(next.get(concert)))));
  try {
    await copy.decode();
  } catch {
    return undefined;
  }
  const ratio = ratioOf(copy);
  const step: Step = { concert, copy, from: photographBox(shown, ratio), frame: 0 };
  // The page can still be scrolled while the next one is on its way, up to the frame it is taken in.
  const follow = (): void => {
    step.from = photographBox(shown, ratio);
    copy.style.width = `${step.from.width}px`;
    copy.style.transform = `translate(${step.from.left}px, ${step.from.top}px)`;
    copy.classList.toggle("ends-in-view", step.from.top + step.from.width / ratio < window.innerHeight);
    step.frame = requestAnimationFrame(follow);
  };
  follow();
  document.body.append(copy);
  return step;
};

const letGo = (step: Step): void => {
  cancelAnimationFrame(step.frame);
  step.copy.remove();
};

/** Says where the photograph lies on the page that has arrived, once that page has been laid out. */
const setDown = (step: Step): void => {
  const root = document.documentElement;
  const frame = framesOf(document).find((candidate) => candidate.dataset.frameOf === step.concert);
  const photograph = frame && photographIn(frame);
  // Come back to another part of the page: the photograph has nowhere to go, and the leaf turns.
  if (!photograph || inView(frame) < LEAST_IN_VIEW) {
    root.removeAttribute(DIRECTION_ATTRIBUTE);
    return;
  }
  const { from } = step;
  const to = photographBox(photograph, ratioOf(step.copy));
  root.style.setProperty("--photograph-scale", String(to.width / from.width));
  root.style.setProperty("--photograph-move", `${to.left - from.left}px, ${to.top - from.top}px`);
};

const clear = (): void => {
  for (const name of ["--photograph-scale", "--photograph-move"]) document.documentElement.style.removeProperty(name);
};

let held: Step | undefined;

document.addEventListener("astro:before-preparation", (event) => {
  const load = event.loader;
  event.loader = async () => {
    await load();
    if (event.defaultPrevented || event.signal.aborted || event.newDocument === document) return;
    if (!("startViewTransition" in document) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // The open mobile menu is what is being left, not the page under it.
    if (event.direction === "menu") return;
    const step = await takeUp(event.newDocument);
    if (!step) return;
    if (event.signal.aborted) {
      letGo(step);
      return;
    }
    held = step;
    // Another link pressed meanwhile: that navigation starts with nothing in hand.
    event.signal.addEventListener("abort", () => {
      letGo(step);
      if (held === step) held = undefined;
    }, { once: true });
    event.direction = DIRECTION;
  };
});

document.addEventListener("astro:before-swap", (event) => {
  const step = held;
  held = undefined;
  if (!step) return;
  letGo(step);
  const { ready, finished } = event.viewTransition;
  ready.then(() => setDown(step)).catch(() => undefined);
  finished.catch(() => undefined).then(clear);
});
