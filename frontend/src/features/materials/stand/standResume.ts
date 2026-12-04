/**
 * @file standResume.ts
 * @description Where the reader last stood on a project's score stand, kept
 * on this device per project: the piece and the page counted inside it. The
 * stand opens there when its address names no piece, and the project's index
 * says it under `Nuty` ("Ave verum · s. 3").
 *
 * Held in memory as well as in storage, and read through
 * `useSyncExternalStore`, so the index beneath an open stand follows the pages
 * as they turn. With storage unavailable the place still holds for the
 * session.
 * @module features/materials/stand/standResume
 */

import { useCallback, useSyncExternalStore } from "react";

export interface StandPlace {
  readonly pieceId: string;
  /** The page inside the piece, from 1. */
  readonly page: number;
}

const storageKey = (projectId: string): string => `voct.score-stand.place:${projectId}`;

const places = new Map<string, StandPlace | null>();
const listeners = new Set<() => void>();

const parsePlace = (raw: string | null): StandPlace | null => {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { pieceId, page } = value as { readonly pieceId?: unknown; readonly page?: unknown };
    if (typeof pieceId !== "string" || !pieceId) return null;
    return { pieceId, page: typeof page === "number" && Number.isInteger(page) && page > 0 ? page : 1 };
  } catch {
    return null;
  }
};

export const readStandPlace = (projectId: string): StandPlace | null => {
  if (!places.has(projectId)) {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(storageKey(projectId));
    } catch {
      // The stand opens at the first piece when storage is unavailable.
    }
    places.set(projectId, parsePlace(raw));
  }
  return places.get(projectId) ?? null;
};

export const writeStandPlace = (projectId: string, place: StandPlace): void => {
  const held = readStandPlace(projectId);
  if (held && held.pieceId === place.pieceId && held.page === place.page) return;
  places.set(projectId, place);
  try {
    window.localStorage.setItem(storageKey(projectId), JSON.stringify(place));
  } catch {
    // The place holds for this session.
  }
  for (const listener of listeners) listener();
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The reader's last place on this project's stand, live. */
export const useStandPlace = (projectId: string): StandPlace | null => {
  const read = useCallback(() => readStandPlace(projectId), [projectId]);
  return useSyncExternalStore(subscribe, read);
};
