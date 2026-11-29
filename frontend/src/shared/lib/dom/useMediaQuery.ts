/**
 * @file useMediaQuery.ts
 * @description Subscribe to a CSS media query from React. Used to branch UI by
 * input modality (e.g. a left drawer on a fine pointer vs a bottom sheet on
 * touch) — the JS mirror of the `fine-pointer:` CSS variant.
 * @module shared/lib/dom
 */

import { useEffect, useState } from "react";

export const useMediaQuery = (query: string): boolean => {
  const getMatch = (): boolean =>
    typeof window !== "undefined" && window.matchMedia(query).matches;

  const [matches, setMatches] = useState<boolean>(getMatch);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mediaQueryList = window.matchMedia(query);
    const handleChange = (): void => setMatches(mediaQueryList.matches);

    handleChange();
    mediaQueryList.addEventListener("change", handleChange);
    return () => mediaQueryList.removeEventListener("change", handleChange);
  }, [query]);

  return matches;
};

/** True on a mouse/trackpad (hover-capable, fine pointer); false on touch. */
export const useIsFinePointer = (): boolean =>
  useMediaQuery("(hover: hover) and (pointer: fine)");

/**
 * The width from which the panel's cover is a top bar with the sheet laid in
 * it, rather than the phone's two bars: Tailwind's `lg`, the `lg:` the shell's
 * classes use. Whatever drops from under the cover follows the same switch.
 */
export const SHELL_DESK_QUERY = "(min-width: 64rem)";

export const useIsShellDesk = (): boolean => useMediaQuery(SHELL_DESK_QUERY);

/**
 * The width from which a sheet's index stands as a column beside its page:
 * Tailwind's `xl`. Between the desk's switch and this one the index folds into
 * the open shelf tab and drops from it as a slip (`ShellSheet`). At 1366 a
 * piece page still has 950 px beside the column; at 1280 it would have 864.
 */
export const SHELL_INDEX_QUERY = "(min-width: 80rem)";

export const useIsShellIndexColumn = (): boolean => useMediaQuery(SHELL_INDEX_QUERY);
