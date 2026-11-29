/**
 * @file pageTurn.ts
 * @description Which way a sheet's page turns, carried in the navigation's
 * state so the sheet that animates the change can read it: `1` forward (the
 * next piece, `]`), `-1` back (`[`), `0` for any other move (an index entry,
 * a link), which fades the page in place instead of turning it.
 *
 * A turn made by a swipe carries one more number, the sweep: how far the old
 * page still has to travel to leave the sheet, since the finger has already
 * carried it part of the way and the page that replaces it has been laid in
 * place by the swipe (`PieceSwipe`).
 *
 * `usePageTurnKeys` turns a page from the keyboard: `[` back, `]` forward.
 * It stands aside while the reader types, while a dialog or a menu is open
 * over the page (the score stand has keys of its own), and under a modifier.
 * AltGr is not a modifier here: it is how `[` and `]` are typed on a French
 * keyboard, and Windows reports it as Ctrl+Alt.
 * @module shared/lib/navigation/pageTurn
 */

import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

export type PageTurnDirection = -1 | 0 | 1;

interface PageTurnState {
  readonly turn: Exclude<PageTurnDirection, 0>;
  readonly sweep?: number;
}

/** How a page change moves, as the sheet's `AnimatePresence` takes it in `custom`. */
export interface PageTurnMotion {
  readonly direction: PageTurnDirection;
  /** Pixels the old page still travels after a swipe; null for any other move. */
  readonly sweep: number | null;
}

/** The navigation state for a turn; pass it to `Link` or `navigate`. */
export const pageTurnState = (direction: Exclude<PageTurnDirection, 0>, sweep?: number): PageTurnState =>
  sweep === undefined ? { turn: direction } : { turn: direction, sweep };

/** How a location was reached, read from its state. */
export const pageTurnOf = (state: unknown): PageTurnMotion => {
  if (typeof state !== "object" || state === null || !("turn" in state)) return { direction: 0, sweep: null };
  const { turn, sweep } = state as { readonly turn: unknown; readonly sweep?: unknown };
  if (turn !== 1 && turn !== -1) return { direction: 0, sweep: null };
  return { direction: turn, sweep: typeof sweep === "number" && Number.isFinite(sweep) ? sweep : null };
};

const isTypingTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']") !== null);

/**
 * A modal laid over the page owns the keyboard while it is open, and so does
 * an open menu (Radix mounts its `role="menu"` only while open, and sets no
 * `aria-modal`). A non-modal panel beside the page (a sheet with
 * `aria-modal="false"`) does not.
 */
const OVERLAY_SELECTOR = "[aria-modal='true'], [role='alertdialog'], [role='menu']";

/** Ctrl or Alt pressed as a shortcut, not as the AltGr that types the key. */
const hasShortcutModifier = (event: KeyboardEvent): boolean =>
  event.metaKey || ((event.ctrlKey || event.altKey) && !event.getModifierState("AltGraph"));

/** `[` and `]` turn to these addresses; null leaves that key to the page. */
export const usePageTurnKeys = (previous: string | null, next: string | null, enabled = true): void => {
  const navigate = useNavigate();

  useEffect(() => {
    if (!enabled) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "[" && event.key !== "]") return;
      if (event.defaultPrevented || event.repeat || hasShortcutModifier(event)) return;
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
