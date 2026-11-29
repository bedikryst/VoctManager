/**
 * @file ShelfTab.tsx
 * @description One project on the cover's shelf. The open tab is paper joined
 * to the sheet below it (`shelf-paper` in panel.css), so the project it opened
 * and the tab read as one piece of paper; the others are words on the cover.
 * The open tab is marked by paper alone, never by gold: inside a project the
 * screen's one gold stroke belongs to the project's own index.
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

interface ShelfTabProps {
  readonly title: string;
  /** The weekday and the date, already set for the reader's language. */
  readonly when: string;
  readonly draftLabel: string | null;
  readonly to: string;
  readonly isOpen: boolean;
  readonly rest: ShelfPaperRest;
}

const TabLabel = ({
  title,
  when,
  draftLabel,
  onPaper,
  className,
}: {
  readonly title: string;
  readonly when: string;
  readonly draftLabel: string | null;
  readonly onPaper: boolean;
  readonly className: string;
}): React.JSX.Element => (
  <span
    aria-hidden={onPaper || undefined}
    className={cn(
      "relative col-start-1 row-start-1 flex flex-col justify-center whitespace-nowrap px-6",
      className,
    )}
  >
    <Heading
      as="span"
      size={null}
      weight="medium"
      color="inherit"
      className={cn(
        "max-w-72 truncate text-[21px] leading-[1.1] tracking-normal",
        onPaper ? "text-ethereal-ink" : "text-cover-ink",
      )}
    >
      {title}
    </Heading>
    <Text
      as="span"
      size={null}
      color="inherit"
      className={cn(
        "flex items-center text-xs leading-[1.35]",
        onPaper ? "text-ethereal-graphite" : "text-cover-quiet",
      )}
    >
      {draftLabel && (
        <Eyebrow
          as="span"
          size="overline-sm"
          color="inherit"
          className="mr-1.5 rounded-full border border-current px-1.5 py-0.5 leading-none"
        >
          {draftLabel}
        </Eyebrow>
      )}
      {when}
    </Text>
  </span>
);

export const ShelfTab = ({
  title,
  when,
  draftLabel,
  to,
  isOpen,
  rest,
}: ShelfTabProps): React.JSX.Element => (
  <Link
    to={to}
    aria-current={isOpen ? "page" : undefined}
    className="shelf-tab-clip relative grid h-14.5 shrink-0 rounded-t-[14px] outline-none focus-ring-inverse"
  >
    <span aria-hidden="true" className={cn("shelf-paper col-start-1 row-start-1", PAPER_STATE[isOpen ? "open" : rest])} />
    <TabLabel
      title={title}
      when={when}
      draftLabel={draftLabel}
      onPaper={false}
      className={cn(LABEL_FADE, isOpen ? "opacity-0" : "opacity-100")}
    />
    <TabLabel
      title={title}
      when={when}
      draftLabel={draftLabel}
      onPaper
      className={cn(LABEL_FADE, isOpen ? "opacity-100" : "opacity-0")}
    />
  </Link>
);
