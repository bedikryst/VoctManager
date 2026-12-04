/**
 * @file PieceHeadLines.tsx
 * @description The first line of a piece page's head: its title in Cormorant.
 * The page draws it, and so does the leaf a phone swipe slides in ahead of the
 * page it opens (`PieceSwipe`), so the leaf's head lands on the very pixels
 * where the page's own head then stands. The piece's place in the programme
 * is not on the page: the phone's running head says it, and on the desk the
 * index marks the piece.
 * @module features/materials/components/PieceHeadLines
 */

import React from "react";

import { Heading } from "@/shared/ui/primitives/typography";

const TITLE_CLASS = "mb-2 text-display-sm leading-[1.02] text-balance lining-nums lg:text-display-md cover-wide:text-display-lg";

export const PieceTitle = ({
  as = "h1",
  children,
}: {
  /** The page's heading is its `h1`; a leaf's copy of it is a plain line. */
  readonly as?: "h1" | "p";
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <Heading as={as} size={null} weight="medium" className={TITLE_CLASS}>
    {children}
  </Heading>
);
