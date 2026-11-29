/**
 * @file PieceHeadLines.tsx
 * @description The first two lines of a piece page's head: its place in the
 * programme ("3 z 8 w programie", or "Bis") and its title in Cormorant. The
 * page draws them, and so does the leaf a phone swipe slides in ahead of the
 * page it opens (`PieceSwipe`), so the leaf's head lands on the very
 * pixels where the page's own head then stands.
 * @module features/materials/components/PieceHeadLines
 */

import React from "react";
import type { TFunction } from "i18next";

import { Heading, Text } from "@/shared/ui/primitives/typography";

const TITLE_CLASS = "mb-2 text-display-sm leading-[1.02] text-balance lining-nums lg:text-display-md cover-wide:text-display-lg";

/** "3 z 8 w programie", or "Bis" for an encore (a null number). */
export const piecePositionLabel = (t: TFunction, number: number | string | null, total: number): string =>
  number === null
    ? t("materials.piece_page.position_encore", "Bis")
    : t("materials.piece_page.position", "{{n}} z {{total}} w programie", { n: number, total });

export const PieceEyebrow = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
  <Text as="p" size={null} weight="medium" color="muted" className="mb-3.5 text-meta leading-none">
    {children}
  </Text>
);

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
