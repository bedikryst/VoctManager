/**
 * @file pageScroller.ts
 * @description Where a page scrolls. Inside the panel's shell that is the sheet
 * (`ShellCover` marks it `data-page-scroller`): the cover never moves, and the
 * page scrolls in the paper laid in it. Anywhere else (sign-in, the workspaces
 * that take the screen over) it is the document. Scroll events of the document
 * fire on `window`, not on its element, so the two are returned apart.
 * @module shared/lib/dom/pageScroller
 */

export const PAGE_SCROLLER_ATTRIBUTE = "data-page-scroller";

export interface PageScroller {
  /** The element whose `scrollTop` moves. */
  readonly element: HTMLElement;
  /** Where its `scroll` events arrive. */
  readonly events: HTMLElement | Window;
}

export const pageScroller = (): PageScroller => {
  const sheet = document.querySelector<HTMLElement>(`[${PAGE_SCROLLER_ATTRIBUTE}]`);
  if (sheet) return { element: sheet, events: sheet };
  const root = (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
  return { element: root, events: window };
};

/**
 * The sheet as an observer's or a listener's root, or null for the window:
 * what a hook that takes "null for the viewport" should use when the caller
 * means "the page".
 */
export const pageScrollRoot = (): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[${PAGE_SCROLLER_ATTRIBUTE}]`);

/** Back to the top of the page, as a route's first frame expects. */
export const scrollPageToTop = (): void => {
  pageScroller().element.scrollTo(0, 0);
};
