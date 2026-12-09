/**
 * @file chrome-night.ts
 * @description Night glass for a light bar. While a night band passes under the bar's foot, the bar
 *  carries `is-night`; each bar styles that state itself (SiteChrome, FoundationChrome). A bar
 *  opts in with `data-night-bands`, the selector of the bands it watches. A bar without the
 *  attribute (the dark tone, which is night already) is left alone.
 *
 *  Both bars' scripts import this module, so it evaluates once per tab and re-arms on every
 *  `astro:page-load`: ClientRouter swaps the bar and the bands with the document.
 *
 *  THE STRIP IS THE BAR'S OWN FOOT, MEASURED. The two bars differ in height and both grow by the
 *  safe-area inset, and a strip given as a share of the viewport closes to nothing on a short
 *  phone (10 % of 568 is less than a bar). The bar is fixed, so its foot is one number per
 *  viewport; a resize (a phone's toolbars, a rotation) measures it again.
 * @module scripts/chrome-night
 */

let nightObserver: IntersectionObserver | undefined;
let nightResizeTimer = 0;

function armNight(): void {
  nightObserver?.disconnect();
  nightObserver = undefined;
  const bar = document.querySelector<HTMLElement>("[data-night-bands]");
  const selector = bar?.dataset.nightBands;
  if (!bar || !selector) return;
  const bands = Array.from(document.querySelectorAll(selector));
  if (!bands.length) {
    bar.classList.remove("is-night");
    return;
  }
  // A one-pixel line along the bar's bottom edge. The observer's first report sets the class, so a
  // re-arm on resize never drops it first and fades the glass out and back.
  const foot = Math.max(1, Math.round(bar.getBoundingClientRect().bottom));
  const under = new Set<Element>();
  nightObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) under.add(entry.target);
        else under.delete(entry.target);
      }
      bar.classList.toggle("is-night", under.size > 0);
    },
    { rootMargin: `${1 - foot}px 0px ${foot - window.innerHeight}px 0px`, threshold: 0 },
  );
  for (const band of bands) nightObserver.observe(band);
}

document.addEventListener("astro:page-load", armNight);
window.addEventListener(
  "resize",
  () => {
    window.clearTimeout(nightResizeTimer);
    nightResizeTimer = window.setTimeout(armNight, 150);
  },
  { passive: true },
);
armNight();
