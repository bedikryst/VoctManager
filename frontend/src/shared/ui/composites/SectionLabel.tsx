/**
 * @file SectionLabel.tsx
 * @description A section's label inside the shell's sheet: an italic Cormorant
 * line naming what sits under it, the voice the sheet's index uses for its own
 * groups (`.ai/04` § Inside the sheet). Beside it the section's size, and at
 * most one action at its right, which wraps to a line of its own before it
 * would break the label. No glyph and no card: the rows under it carry
 * their own hairlines, and the page's one gold mark is its primary action.
 * @module shared/ui/composites/SectionLabel
 */
import React from "react";

import { cn } from "@/shared/lib/utils";
import { Caption, Heading } from "@/shared/ui/primitives/typography";

interface SectionLabelProps {
  readonly children: React.ReactNode;
  /** The section's size, set in the sans beside the label ("3", "5 grudnia"). */
  readonly count?: React.ReactNode;
  /** The section's one action, at its right. */
  readonly action?: React.ReactNode;
  readonly as?: "h2" | "h3";
  readonly id?: string;
  readonly className?: string;
}

export const SectionLabel = ({
  children,
  count,
  action,
  as = "h2",
  id,
  className,
}: SectionLabelProps): React.JSX.Element => (
  <div className={cn("mb-2.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1", className)}>
    <Heading
      as={as}
      id={id}
      size={null}
      weight="medium"
      color="graphite"
      className="text-xl italic leading-tight tracking-normal md:text-[22px]"
    >
      {children}
    </Heading>
    {count != null && (
      <Caption color="muted" className="tabular-nums">
        {count}
      </Caption>
    )}
    {action && <div className="ml-auto flex items-center gap-4">{action}</div>}
  </div>
);
