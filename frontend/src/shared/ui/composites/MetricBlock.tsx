/**
 * @file MetricBlock.tsx
 * @description Any KPI: a label over a display figure and its unit. The label
 * is a field's (`FieldLabel`'s recipe: sentence case at reading size, graphite),
 * so a figure reads as a property of the record it stands in, not as a
 * dashboard tile's overline. The figure is ink: a measurement is neither a
 * failure (crimson) nor an action (gold). A figure the next one is read
 * against (a plan beside its actual) is `reference`, in graphite, so the eye
 * lands on the one the page is about. A shortfall is said in the sentence or
 * the row that owns it, not by recolouring the number.
 * @module shared/ui/composites/MetricBlock
 */

import React from "react";
import { cn } from "@/shared/lib/utils";
import { Label, Metric, Unit } from "@/shared/ui/primitives/typography";

export interface MetricBlockProps extends React.HTMLAttributes<HTMLElement> {
  label: string;
  value: string | number | null | undefined;
  unit?: string;
  icon?: React.ReactNode;
  interactiveMode?: "glass" | "minimal";
  /** The figure another is read against: set in graphite. */
  reference?: boolean;
}

export function MetricBlock({
  label,
  value,
  unit,
  icon,
  interactiveMode = "minimal",
  reference = false,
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
      <div className="flex items-center gap-1.5 text-ethereal-graphite">
        {icon &&
          React.cloneElement(
            icon as React.ReactElement<{
              size?: number;
              strokeWidth?: number;
              className?: string;
            }>,
            { size: 14, strokeWidth: 1.5 },
          )}
        <Label size="base" color="graphite">
          {label}
        </Label>
      </div>

      <div className="flex items-baseline gap-2">
        <Metric color={reference ? "graphite" : "default"}>{value}</Metric>
        {/* Cormorant's x-height is small: below `xl` an italic unit beside a
            4xl figure reads as a speck, not as "%" or "zł". */}
        {unit && (
          <Unit size="xl" color="graphite">
            {unit}
          </Unit>
        )}
      </div>
    </article>
  );
}
