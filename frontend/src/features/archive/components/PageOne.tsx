/**
 * @file PageOne.tsx
 * @description The score as the library's face: the top of a piece's first
 * page, 86 × 62 px, white, with paper's small cast (`shadow-folio`) and dimmed
 * on the dark theme like every score on the desk. The raster is the backend's,
 * one per edition (`page_one`). A piece without one keeps the slot empty, with
 * no fill, so the titles still hold one edge: blank paper would claim a score
 * that is not there.
 * @module features/archive/components/PageOne
 */

import React from "react";

interface PageOneProps {
  /** The raster's URL, or null for a piece without a score (or not drawn yet). */
  readonly src: string | null;
}

export const PageOne = ({ src }: PageOneProps): React.JSX.Element =>
  src ? (
    <span className="block h-15.5 w-21.5 overflow-hidden bg-white shadow-folio paper-dim-dark">
      <img
        src={src}
        alt=""
        width={86}
        height={62}
        loading="lazy"
        decoding="async"
        className="block h-full w-full object-cover object-top"
      />
    </span>
  ) : (
    <span className="block h-15.5 w-21.5" aria-hidden="true" />
  );
