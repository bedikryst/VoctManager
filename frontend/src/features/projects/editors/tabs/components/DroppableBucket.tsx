/**
 * @file DroppableBucket.tsx
 * @description A drop target on the divisi board (a voice line, the pool).
 * Wraps `useDroppable` and tones the area in ink while a dragged person is
 * over it.
 * @module features/projects/editors/tabs/components/DroppableBucket
 */

import React from "react";
import { useDroppable } from "@dnd-kit/core";
import { useTranslation } from "react-i18next";
import { cn } from "@/shared/lib/utils";

export interface DroppableBucketProps {
  id: string;
  title?: string;
  className?: string;
  children?: React.ReactNode;
}

export function DroppableBucket({
  id,
  title,
  className = "",
  children,
}: DroppableBucketProps): React.JSX.Element {
  const { t } = useTranslation();
  const { isOver, setNodeRef } = useDroppable({
    id,
    data: {
      type: "Bucket",
      title,
    },
  });

  return (
    <div
      ref={setNodeRef}
      aria-label={
        title
          ? t(
              "projects.micro_cast.bucket.aria_with_title",
              "Sekcja upuszczania: {{title}}",
              { title },
            )
          : t("projects.micro_cast.bucket.aria", "Sekcja upuszczania")
      }
      className={cn(
        // The highlight is drawn INSIDE the box: a drop target that fills a
        // scroller edge-to-edge (the unassigned pool) would have an outward
        // ring clipped away by the scroller's overflow. Ink, as a selected row
        // is: the target is a place on the sheet, not the page's act.
        "relative transition-colors duration-200",
        isOver
          ? "bg-ethereal-ink/4 ring-1 ring-inset ring-ethereal-ink/20"
          : "bg-transparent",
        className,
      )}
    >
      <div className="relative flex h-full flex-col">{children}</div>
    </div>
  );
}
