/**
 * @file DeskNotice.tsx
 * @description A page of the desk that has nothing to show but a sentence: a
 * refusal (the review is the publisher's, the collection the administrators'),
 * a page the corpus does not hold, a request that did not come back. The
 * sentence is the page's title (`SheetHead`), its reason the muted line under
 * it, and at most one act after that. No card, glyph or overline: the page
 * opens where every other page of the desk opens, under the same back link,
 * so a refusal reads as an answer rather than an error.
 * @module features/copydesk/components/DeskNotice
 */

import React from "react";

import { SheetHead } from "@/shared/ui/composites/SheetHead";
import { Text } from "@/shared/ui/primitives/typography";

interface DeskNoticeProps {
  readonly title: string;
  readonly description: string;
  /** The one thing to do about it, if anything can be done. */
  readonly action?: React.ReactNode;
  /** A failure the reader can retry is announced; a settled refusal is not. */
  readonly isAlert?: boolean;
}

export const DeskNotice = ({ title, description, action, isAlert = false }: DeskNoticeProps): React.JSX.Element => (
  <div role={isAlert ? "alert" : undefined} className="max-w-2xl">
    <SheetHead title={title} />
    <Text color="muted" className="-mt-1.5 text-pretty">
      {description}
    </Text>
    {action && <div className="mt-7 flex flex-wrap items-center gap-2">{action}</div>}
  </div>
);
