/**
 * @file shellMemory.ts
 * @description The last address inside each shelf tab and each room, for this
 * browser tab and this account. Switching to a project or a room returns to
 * the page left there, as the project list remembers its own filters
 * (`projectListPath`). Places are keyed by the account, so a second account
 * signed in on the same tab inherits none of them; the logout also clears the
 * tab's session storage.
 *
 * What is kept is a place, not a visit. One-shot parameters (a row to focus,
 * a form to open, a prompt to raise) are dropped before an address is stored,
 * so returning does not replay them. A page that finds nothing at its address
 * calls `useNotAPlace`, which takes that address out of every place holding
 * it and refuses it for the rest of the session, so the tab or the room does
 * not lead back to it. The page's effect runs before the cover's remembering
 * one (children's effects run first), hence the refusal as well as the removal.
 * @module shared/lib/navigation/shellMemory
 */

import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const PREFIX = "voct.shell.";

/** Parameters a page consumes on arrival; a place never keeps them. */
const ONE_SHOT_PARAMS = ["focus", "nowy", "new", "announce", "absences", "rehearsal"] as const;

/** Addresses a page reported as finding nothing, for this page load. */
const missing = new Set<string>();

const storageKey = (owner: string, key: string): string => `${PREFIX}${owner}.${key}`;

/** The address as a place: the path and its lasting parameters. */
export const placeAddress = (pathname: string, search: string): string => {
  const params = new URLSearchParams(search);
  for (const name of ONE_SHOT_PARAMS) params.delete(name);
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
};

export const rememberShellPlace = (owner: string, key: string, address: string): void => {
  if (missing.has(address)) return;
  try {
    window.sessionStorage.setItem(storageKey(owner, key), address);
  } catch {
    // Storage refused (a private window's quota): the place opens at its entry.
  }
};

export const recallShellPlace = (owner: string, key: string): string | null => {
  try {
    const address = window.sessionStorage.getItem(storageKey(owner, key));
    return address && !missing.has(address) ? address : null;
  } catch {
    return null;
  }
};

const forgetShellAddress = (address: string): void => {
  missing.add(address);
  try {
    const storage = window.sessionStorage;
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key?.startsWith(PREFIX) && storage.getItem(key) === address) storage.removeItem(key);
    }
  } catch {
    // Nothing stored, nothing to take out.
  }
};

/** For a page that finds nothing at its address: the address is no place to return to. */
export const useNotAPlace = (): void => {
  const { pathname, search } = useLocation();
  useEffect(() => {
    forgetShellAddress(placeAddress(pathname, search));
  }, [pathname, search]);
};

/** `useNotAPlace` for a branch of a page that returns early, where a hook cannot go. */
export const NotAPlace = (): null => {
  useNotAPlace();
  return null;
};

/** A project's place, apart for its hub and its songbook pages: a tab returns only to its own kind. */
export const projectMemoryKey = (surface: "hub" | "songbook", projectId: string): string =>
  `project.${surface}.${projectId}`;
export const roomMemoryKey = (roomId: string): string => `room.${roomId}`;
