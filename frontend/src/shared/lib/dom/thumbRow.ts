/**
 * @file thumbRow.ts
 * @description Whether a running head stands at the phone's thumb, the row
 * just above the bottom bar (`bottom-dock`). A piece page's running head
 * reports itself here while it is mounted; the shell's feedback button reads
 * it and, while the row is taken, stands in that row beside the running head
 * instead of floating above it, where it would lie on the page's own controls
 * (the practice player's play button, at rest).
 *
 * The button publishes the room it takes as `--thumb-lead`, and the running
 * head starts after it, so neither needs to know the other's size.
 * @module shared/lib/dom/thumbRow
 */

import { useLayoutEffect } from "react";
import { create } from "zustand";

interface ThumbRowState {
  readonly heads: number;
  readonly enter: () => void;
  readonly leave: () => void;
}

const useThumbRowStore = create<ThumbRowState>((set) => ({
  heads: 0,
  enter: () => set((state) => ({ heads: state.heads + 1 })),
  leave: () => set((state) => ({ heads: Math.max(0, state.heads - 1) })),
}));

/** Call from a running head: the row is taken while it is mounted. */
export const useRunningHeadPresence = (): void => {
  useLayoutEffect(() => {
    useThumbRowStore.getState().enter();
    return () => useThumbRowStore.getState().leave();
  }, []);
};

/** True while a running head stands at the thumb. */
export const useRunningHeadStands = (): boolean => useThumbRowStore((state) => state.heads > 0);
