/**
 * @file MetricBlock.tsx
 * @description Any KPI: a label over a display figure and its unit. The figure
 * is ink, always: a measurement is neither a failure (crimson) nor an action
 * (gold). A shortfall is said in the sentence or the row that owns it, not by
 * recolouring the number.
 * @module shared/ui/composites/MetricBlock
 */

import React from "react";
import { cn } from "@/shared/lib/utils";
import { Eyebrow, Metric, Unit } from "@/shared/ui/primitives/typography";

export interface MetricBlockProps extends React.HTMLAttributes<HTMLElement> {
  label: string;
  value: string | number | null | undefined;
  unit?: string;
  icon?: React.ReactNode;
  interactiveMode?: "glass" | "minimal";
}

export function MetricBlock({
  label,
  value,
  unit,
  icon,
  interactiveMode = "minimal",
  className,
  ...props
}: MetricBlockProps): React.JSX.Element {
  // No `backdrop-filter` in glass mode. The only thing behind a metric stratum
  // is its own card's soft gradient bloom, so a blur here re-samples a gradient
  // — nothing to see, paid on every scroll frame of a permanently mounted tile.
  const glassClasses =
    interactiveMode === "glass"
      ? "p-5 md:p-6 lg:p-8 transition-colors duration-700 group-hover:bg-ethereal-marble/40"
      : "group flex cursor-default flex-col gap-1";

  return (
    <article
      className={cn("relative flex flex-col gap-2", glassClasses, className)}
      {...props}
    >
      <div
        className={cn(
          "flex items-center gap-1 md:gap-2 transition-colors duration-500 group-hover:text-ethereal-ink/75 hover:text-ethereal-ink/75",
          interactiveMode === "glass"
            ? "text-ethereal-incense/70"
            : "text-ethereal-incense/60",
        )}
      >
        {icon &&
          React.cloneElement(
            icon as React.ReactElement<{
              size?: number;
              strokeWidth?: number;
              className?: string;
            }>,
            { size: 14, strokeWidth: 1.5 },
          )}
        <Eyebrow color="inherit">{label}</Eyebrow>
      </div>

      <div className="flex items-baseline gap-2">
        <Metric color="default">{value}</Metric>
        {unit && (
          <Unit size="sm" color="muted">
            {unit}
          </Unit>
        )}
      </div>
    </article>
  );
}
