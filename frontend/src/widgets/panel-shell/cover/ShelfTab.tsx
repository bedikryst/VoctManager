/**
 * @file ShelfTab.tsx
 * @description One project on the cover's shelf. The open tab is paper joined
 * to the sheet below it (`shelf-paper` in panel.css), so the project it opened
 * and the tab read as one piece of paper; the others are words on the cover.
 * The open tab is marked by paper alone, never by gold: inside a project the
 * screen's one gold stroke belongs to the project's own index. A draft or an
 * overdue project carries a chip in the second line, beside its date, so the
 * chip never widens the tab.
 *
 * Below the index column's width the open tab also carries that index
 * (`shellIndexFold`): it becomes a button with a caret after the title, and
 * clicking it drops the index from under the tab instead of following a link.
 *
 * How the paper moves is the accepted mock's (`brand-lab/project-shell/`):
 * between two tabs it crossfades (200 ms); into a room it retracts into the
 * sheet (240 ms, ease-in) and comes back out of it (280 ms, ease-ink). The
 * labels cross from the cover's ink to the paper's ink with the paper. Every
 * move is transform and opacity, so the cover never relayouts.
 * @module widgets/panel-shell/cover/ShelfTab
 */

import React from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { Eyebrow, Heading, Text } from "@/shared/ui/primitives/typography";

/**
 * Where a closed tab's paper waits. `room`: a room is the current place, so
 * the paper went down into the sheet and comes back up from it. `away`:
 * another tab or no place is current, so the paper is faded where it stands.
 */
export type ShelfPaperRest = "room" | "away";

const PAPER_STATE: Readonly<Record<"open" | ShelfPaperRest, string>> = {
  open: "opacity-100 [transform:translateY(0)] [transition:transform_280ms_var(--ease-ink),opacity_200ms_var(--ease-std)]",
  // Slides first, then turns opaque where the tab's clip hides it.
  room: "opacity-100 [transform:translateY(105%)] [transition:transform_240ms_var(--ease-in),opacity_0s_linear_240ms]",
  // Fades first, then returns to the tab's foot unseen.
  away: "opacity-0 [transform:translateY(0)] [transition:opacity_200ms_var(--ease-std),transform_0s_linear_200ms]",
};

const LABEL_FADE = "transition-opacity duration-200 ease-std";

const TAB_CLASS = "shelf-tab-clip relative grid h-14.5 shrink-0 rounded-t-[14px] outline-none focus-ring-inverse";

/** The open tab holding its sheet's index, folded below the column's width. */
export interface ShelfTabFold {
  readonly isOpen: boolean;
  readonly onToggle: () => void;
  readonly anchorRef: React.RefObject<HTMLElement | null>;
}

interface ShelfTabProps {
  readonly title: string;
  /** The weekday and the date, already set for the reader's language. */
  readonly when: string;
  /** The chip before the date (`Szkic`, `Po terminie`), or null. */
  readonly flagLabel: string | null;
  readonly to: string;
  readonly isOpen: boolean;
  readonly rest: ShelfPaperRest;
  /** Given only to the open tab, and only while its index is folded. */
  readonly fold?: ShelfTabFold;
}

const TabLabel = ({
  title,
  when,
  flagLabel,
  onPaper,
  caret,
  className,
}: {
  readonly title: string;
  readonly when: string;
  readonly flagLabel: string | null;
  readonly onPaper: boolean;
  /** The caret after the title, turned over while the index is down. */
  readonly caret: "closed" | "open" | null;
  readonly className: string;
}): React.JSX.Element => (
  <span
    aria-hidden={onPaper || undefined}
    className={cn(
      "relative col-start-1 row-start-1 flex flex-col justify-center whitespace-nowrap px-6",
      className,
    )}
  >
    <span className={cn("flex min-w-0 items-center", onPaper ? "text-ethereal-ink" : "text-cover-ink")}>
      <Heading
        as="span"
        size={null}
        weight="medium"
        color="inherit"
        className="max-w-72 truncate text-[21px] leading-[1.1] tracking-normal"
      >
        {title}
      </Heading>
      {caret && (
        <ChevronDown
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className={cn(
            "ml-1.5 shrink-0 transition-transform duration-240 ease-ink",
            caret === "open" && "rotate-180",
          )}
        />
      )}
    </span>
    <Text
      as="span"
      size={null}
      color="inherit"
      className={cn(
        "flex items-center text-xs leading-[1.35]",
        onPaper ? "text-ethereal-graphite" : "text-cover-quiet",
      )}
    >
      {flagLabel && (
        <Eyebrow
          as="span"
          size="overline-sm"
          color="inherit"
          className="mr-1.5 rounded-full border border-current px-1.5 py-0.5 leading-none"
        >
          {flagLabel}
        </Eyebrow>
      )}
      {when}
    </Text>
  </span>
);

export const ShelfTab = ({
  title,
  when,
  flagLabel,
  to,
  isOpen,
  rest,
  fold,
}: ShelfTabProps): React.JSX.Element => {
  const caret = fold ? (fold.isOpen ? "open" : "closed") : null;
  const content = (
    <>
      <span aria-hidden="true" className={cn("shelf-paper col-start-1 row-start-1", PAPER_STATE[isOpen ? "open" : rest])} />
      <TabLabel
        title={title}
        when={when}
        flagLabel={flagLabel}
        onPaper={false}
        caret={caret}
        className={cn(LABEL_FADE, isOpen ? "opacity-0" : "opacity-100")}
      />
      <TabLabel
        title={title}
        when={when}
        flagLabel={flagLabel}
        onPaper
        caret={caret}
        className={cn(LABEL_FADE, isOpen ? "opacity-100" : "opacity-0")}
      />
    </>
  );

  if (fold) {
    return (
      <button
        ref={(node) => {
          fold.anchorRef.current = node;
        }}
        type="button"
        onClick={fold.onToggle}
        aria-expanded={fold.isOpen}
        aria-current="page"
        className={cn(TAB_CLASS, "text-left")}
      >
        {content}
      </button>
    );
  }

  return (
    <Link to={to} aria-current={isOpen ? "page" : undefined} className={TAB_CLASS}>
      {content}
    </Link>
  );
};
