/**
 * @file FactList.tsx
 * @description A record's facts read, not edited: the label in graphite at a
 * smaller size, the value in ink, one fact to a line. From `sm` the label keeps
 * a fixed gutter so the values share one left edge; below it the value goes
 * under its label. `PropertyRow` is the same line holding a control.
 *
 * A fact without a value is the caller's to leave out: an empty line says
 * nothing a reader can use.
 * @module shared/ui/composites/FactList
 */

import React from "react";

import { cn } from "@/shared/lib/utils";
import { Text } from "@/shared/ui/primitives/typography";

export interface Fact {
  readonly id: string;
  readonly label: string;
  readonly value: React.ReactNode;
}

/** `page` 9 rem, beside a page's column; `dialog` 7 rem, in a dialog's 28. */
export type FactListGutter = "page" | "dialog";

const GUTTER_CLASS: Record<FactListGutter, string> = {
  page: "sm:w-36",
  dialog: "sm:w-28",
};

interface FactListProps {
  readonly facts: readonly Fact[];
  readonly gutter?: FactListGutter;
  readonly className?: string;
}

export const FactList = ({
  facts,
  gutter = "page",
  className,
}: FactListProps): React.JSX.Element => (
  <dl className={cn("flex flex-col gap-2.5", className)}>
    {facts.map((fact) => (
      <div key={fact.id} className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-4">
        <Text as="dt" size="sm" color="graphite" className={cn("shrink-0", GUTTER_CLASS[gutter])}>
          {fact.label}
        </Text>
        <Text as="dd" size="base" className="min-w-0 whitespace-pre-line wrap-break-word">
          {fact.value}
        </Text>
      </div>
    ))}
  </dl>
);
