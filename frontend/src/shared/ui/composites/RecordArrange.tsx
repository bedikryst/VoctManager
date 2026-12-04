/**
 * @file RecordArrange.tsx
 * @description The grip a `RecordRow` of an ordered list carries (`.ai/04`
 * § Lists, "Ordering"): its box, its drag through dnd-kit's sortable, its
 * arrows, and the motion it hands the row. 44 px under a finger, 32 px with a
 * mouse; at rest beside a row that still opens (`grip`) it stays graphite at
 * 60 % until reached for, so a column of grips does not read as a column of
 * its own. The arrows move the row one place a press (`onStep`); dnd-kit's
 * keyboard drag is not used, so a page registers the pointer sensor alone.
 *
 * A row that cannot move (alone in its run) takes `fixedRecordArrange`: the
 * grip's width without a grip, so the rows of a run start on one line.
 * `withinColumn` keeps a drag upright and inside its list.
 * @module shared/ui/composites/RecordArrange
 */

import React from "react";
import type { Modifier } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";

import { cn } from "@/shared/lib/utils";

import type { RecordRowArrange } from "./RecordList";

/** The grip's box: 44 px under a finger, 32 px with a mouse. */
const GRIP_BOX = "flex size-11 shrink-0 items-center justify-center rounded-chip fine-pointer:size-8";

/** The attribute naming a grip's row, so a page can hand focus back to a grip its move re-rendered. */
export const RECORD_GRIP_ATTRIBUTE = "data-record-grip";

/** A drag stays upright and inside its list. */
const withinColumn: Modifier = ({ transform, draggingNodeRect, containerNodeRect }) => {
  if (!draggingNodeRect || !containerNodeRect) return { ...transform, x: 0 };
  const top = containerNodeRect.top - draggingNodeRect.top;
  const bottom = containerNodeRect.bottom - draggingNodeRect.bottom;
  return { ...transform, x: 0, y: Math.min(Math.max(transform.y, top), bottom) };
};

export const RECORD_DRAG_MODIFIERS: Modifier[] = [withinColumn];

const keepNode = (): void => undefined;

/** The ordering of a row that cannot move: no grip, the grip's width. */
export const fixedRecordArrange = (scope: "mode" | "grip"): RecordRowArrange => ({
  scope,
  nodeRef: keepNode,
  dragging: false,
  handle: <span aria-hidden="true" className={GRIP_BOX} />,
});

interface RecordArrangeOptions {
  /** The sortable's id, and the value of the grip's `RECORD_GRIP_ATTRIBUTE`. */
  readonly id: string;
  readonly scope: "mode" | "grip";
  /** The grip's accessible name: what dragging it moves. */
  readonly label: string;
  /** Moves the row one place: -1 up, 1 down; a step past its run's edge does nothing. */
  readonly onStep: (delta: -1 | 1) => void;
}

/** A sortable row's ordering: its grip, the row's one drag surface, and its arrows. */
export const useRecordArrange = ({ id, scope, label, onStep }: RecordArrangeOptions): RecordRowArrange => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });

  const onKeyDown = (event: React.KeyboardEvent<HTMLSpanElement>): void => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    onStep(event.key === "ArrowUp" ? -1 : 1);
  };

  return {
    scope,
    nodeRef: setNodeRef,
    style: { transform: CSS.Translate.toString(transform), transition },
    dragging: isDragging,
    handle: (
      <span
        {...attributes}
        {...listeners}
        {...{ [RECORD_GRIP_ATTRIBUTE]: id }}
        onKeyDown={onKeyDown}
        aria-label={label}
        aria-keyshortcuts="ArrowUp ArrowDown"
        title={label}
        className={cn(
          GRIP_BOX,
          "cursor-grab touch-none focus-ring active:cursor-grabbing",
          scope === "grip"
            ? "text-ethereal-graphite/60 transition-colors hover:text-ethereal-ink focus-visible:text-ethereal-ink"
            : "text-ethereal-graphite",
        )}
      >
        <GripVertical size={16} aria-hidden="true" />
      </span>
    ),
  };
};
