/**
 * @file EveningFork.tsx
 * @description The evening's tuning fork (`.ai/04` § Inside the sheet: an
 * instrument, not a word). The glyph is drawn for the panel, since Lucide has
 * none: two tines, the stem and its ball, in ink. One fork a screen, and only
 * while the evening runs: 44 px in the page's head on the desk, 52 px round
 * in the phone's thumb row. Before and after, `Kamerton` waits in the head's
 * `⋯` and opens the same slip.
 *
 * The slip is the `PitchPipe` lying on the page (alabaster, `shadow-folio`):
 * the current plan point's starting pitches, each voice its own key and
 * `Podaj dźwięki` for all, the free twelve keys under them, and the piece's
 * title a choice among the plan's pieces. It is anchored to whatever the page
 * hands it (`anchor`): the fork while it stands, the head's acts otherwise.
 * @module features/rehearsals/components/evening/EveningFork
 */

import React, { useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import * as Popover from "@radix-ui/react-popover";

import { cn } from "@/shared/lib/utils";
import { PitchPipe, type PitchPipePiece } from "@/shared/ui/instruments/PitchPipe";

export const ForkGlyph = ({ className }: { readonly className?: string }): React.JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.7}
    strokeLinecap="round"
    aria-hidden="true"
    className={className}
  >
    <path d="M8.6 2.4v7.7a3.4 3.4 0 0 0 6.8 0V2.4M12 13.5v5.3" />
    <circle cx="12" cy="20.4" r="1.7" fill="currentColor" stroke="none" />
  </svg>
);

interface EveningForkProps {
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Where the fork stands while the evening runs; `menu` before and after. */
  readonly place: "head" | "thumb" | "menu";
  /** The head's acts, which anchor the slip when no fork stands. */
  readonly acts: React.ReactNode;
  readonly actsClassName?: string;
  readonly pieces: readonly PitchPipePiece[];
  readonly initialPieceId: string | null;
}

export const EveningFork = ({
  isOpen,
  onOpenChange,
  place,
  acts,
  actsClassName,
  pieces,
  initialPieceId,
}: EveningForkProps): React.JSX.Element => {
  const { t } = useTranslation();
  const forkRef = useRef<HTMLButtonElement>(null);

  const fork = (round: boolean): React.JSX.Element => (
    <button
      ref={forkRef}
      type="button"
      aria-label={t("rehearsals.evening.fork", "Kamerton")}
      aria-expanded={isOpen}
      onClick={() => onOpenChange(!isOpen)}
      className={cn(
        "flex shrink-0 items-center justify-center border transition-colors focus-ring",
        round
          ? "size-13 rounded-full border-ethereal-ink/30 shadow-paper"
          : "size-11 rounded-control border-ethereal-ink/40",
        isOpen
          ? "bg-ethereal-ink text-ethereal-alabaster"
          : cn("text-ethereal-ink hover:bg-ethereal-ink/5", round && "bg-ethereal-alabaster"),
      )}
    >
      <ForkGlyph className={round ? "size-7" : "size-6.5"} />
    </button>
  );

  const row = (
    <div className={actsClassName}>
      {acts}
      {place === "head" && fork(false)}
    </div>
  );

  return (
    <Popover.Root open={isOpen} onOpenChange={onOpenChange}>
      {place === "thumb" ? (
        <>
          {row}
          {createPortal(
            <Popover.Anchor asChild>
              <div className="fixed right-2.5 bottom-dock z-dock-bar">{fork(true)}</div>
            </Popover.Anchor>,
            document.body,
          )}
        </>
      ) : (
        <Popover.Anchor asChild>{row}</Popover.Anchor>
      )}
      <Popover.Portal>
        <Popover.Content
          align="end"
          side={place === "thumb" ? "top" : "bottom"}
          sideOffset={10}
          collisionPadding={12}
          // The fork toggles the slip itself; a press on it is not a press
          // outside, or the slip would close and reopen under the finger.
          onInteractOutside={(event) => {
            if (forkRef.current?.contains(event.target as Node)) event.preventDefault();
          }}
          // Opened from `⋯`, the slip arrives while the menu hands focus back
          // to its trigger; that move is not the reader leaving the slip.
          onFocusOutside={(event) => event.preventDefault()}
          className="z-popover w-88 max-w-(--radix-popover-content-available-width) origin-(--radix-popover-content-transform-origin) rounded-nested border border-hairline-strong bg-ethereal-alabaster p-4 shadow-folio popover-motion"
        >
          <PitchPipe bare pieces={pieces} initialPieceId={initialPieceId} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
};
