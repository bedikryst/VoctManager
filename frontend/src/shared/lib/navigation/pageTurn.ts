/**
 * @file pageTurn.ts
 * @description Which way a sheet's page turns, carried in the navigation's
 * state so the sheet that animates the change can read it: `1` forward (the
 * next piece, `]`), `-1` back (`[`), `0` for any other move (an index entry,
 * a link), which fades the page in place instead of turning it.
 *
 * `usePageTurnKeys` turns a page from the keyboard: `[` back, `]` forward.
 * It stands aside while the reader types, while a dialog is open over the
 * page (the score stand has keys of its own), and under a modifier.
 * @module shared/lib/navigation/pageTurn
 */

import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

export type PageTurnDirection = -1 | 0 | 1;

interface PageTurnState {
  readonly turn: Exclude<PageTurnDirection, 0>;
}

/** The navigation state for a turn; pass it to `Link` or `navigate`. */
export const pageTurnState = (direction: Exclude<PageTurnDirection, 0>): PageTurnState => ({
  turn: direction,
});

/** The direction a location was reached in, read from its state. */
export const pageTurnOf = (state: unknown): PageTurnDirection => {
  if (typeof state !== "object" || state === null || !("turn" in state)) return 0;
  const { turn } = state as { readonly turn: unknown };
  return turn === 1 || turn === -1 ? turn : 0;
};

const isTypingTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']") !== null);

/**
 * A modal laid over the page owns the keyboard while it is open. A non-modal
 * panel beside the page (a sheet with `aria-modal="false"`) does not.
 */
const OVERLAY_SELECTOR = "[aria-modal='true'], [role='alertdialog']";

/** `[` and `]` turn to these addresses; null leaves that key to the page. */
export const usePageTurnKeys = (previous: string | null, next: string | null, enabled = true): void => {
  const navigate = useNavigate();

  useEffect(() => {
    if (!enabled) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "[" && event.key !== "]") return;
      if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (isTypingTarget(event.target) || document.querySelector(OVERLAY_SELECTOR)) return;
      const back = event.key === "[";
      const to = back ? previous : next;
      if (!to) return;
      event.preventDefault();
      navigate(to, { state: pageTurnState(back ? -1 : 1) });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previous, next, enabled, navigate]);
};
