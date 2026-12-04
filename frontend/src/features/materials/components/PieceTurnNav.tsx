/**
 * @file PieceTurnNav.tsx
 * @description How a piece page turns, in its two places.
 *
 * - `PieceTurnFoot` closes the page on the desk: the previous and the next
 *   piece, each with its key (`[`, `]`), the project's first page past either
 *   end of the programme.
 * - `PieceTurnChrome` belongs to the sheet, not to the page, so it stays put
 *   while the pages turn under it: it holds the keys (`[` `]`, and `N` for the
 *   project's score stand from any page of it), and on a phone the
 *   running head at the thumb ("3 z 8 · Laudes creaturarum", with ‹ ›), whose
 *   text alone changes (120 ms out, 200 ms in). The running head floats over
 *   the phone's bottom bar (`bottom-dock`) and, while it stands, publishes its
 *   clearance as `--running-head-clear` so the practice player rides above
 *   it rather than over it. It takes the thumb row (`thumbRow`), where the
 *   shell's feedback button then stands at its left, so it starts after the
 *   room the button publishes (`--thumb-lead`). On a phone it also holds the
 *   swipe that turns the page under the finger (`PieceSwipe`).
 *
 * Every link carries the turn's direction (`pageTurnState`), which the sheet
 * reads to turn the page the right way.
 * @module features/materials/components/PieceTurnNav
 */

import React, { useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { useIsShellDesk } from "@/shared/lib/dom/useMediaQuery";
import { useBottomBarSlot } from "@/shared/lib/dom/useBottomBarSlot";
import { useRunningHeadPresence } from "@/shared/lib/dom/thumbRow";
import { pageTurnState, useOpenKey, usePageTurnKeys } from "@/shared/lib/navigation/pageTurn";
import { cn } from "@/shared/lib/utils";
import { Heading, Text } from "@/shared/ui/primitives/typography";

import { usePieceTurn } from "../hooks/usePieceTurn";
import type { PieceTurn, PieceTurnTarget } from "../lib/pieceTurn";
import { PieceSwipe } from "./PieceSwipe";
import { STAND_KEY } from "../stand/StandIndexEntry";

/** The running head's 52 px and the gap kept above it. */
const RUNNING_HEAD_CLEAR = "3.75rem";

/** The screen's 10 px edge, then whatever stands before it in the thumb row. */
const RUNNING_HEAD_LEFT = { left: "calc(0.625rem + var(--thumb-lead, 0px))" } as const;

const TurnLink = ({
  target,
  direction,
}: {
  readonly target: PieceTurnTarget;
  readonly direction: -1 | 1;
}): React.JSX.Element => {
  const { t } = useTranslation();
  const forward = direction === 1;
  const key = (
    <Text
      as="kbd"
      size={null}
      weight="medium"
      color="inherit"
      className="mx-1 rounded-chip border border-hairline-strong px-1.25 py-0.5 text-[10.5px] leading-none"
    >
      {forward ? "]" : "["}
    </Text>
  );

  return (
    <Link
      to={target.to}
      state={pageTurnState(direction)}
      className={cn(
        "min-w-0 rounded-sm text-ethereal-graphite outline-none transition-colors duration-200 hover:text-ethereal-ink focus-ring",
        forward && "text-right",
      )}
    >
      <Text as="span" size={null} weight="medium" color="muted" className="mb-1 block text-xs leading-[1.4]">
        {forward ? (
          <>
            {t("materials.piece_page.turn_next", "następny")}
            {key}
          </>
        ) : (
          <>
            {key}
            {t("materials.piece_page.turn_previous", "poprzedni")}
          </>
        )}
      </Text>
      <Heading as="span" size={null} weight="medium" color="inherit" className="block text-[19px] leading-[1.2] tracking-normal text-balance lining-nums">
        {target.number && (
          <Text as="span" size={null} color="muted" className="mr-2 font-sans text-meta tabular-nums">
            {target.number}
          </Text>
        )}
        {target.title}
      </Heading>
    </Link>
  );
};

export const PieceTurnFoot = ({ turn }: { readonly turn: PieceTurn }): React.JSX.Element => {
  const { t } = useTranslation();
  return (
    <nav
      aria-label={t("materials.piece_page.turn_aria", "Kartkowanie programu")}
      className="mt-10 hidden max-w-155 grid-cols-2 gap-8 border-t border-hairline pt-4 lg:grid"
    >
      <TurnLink target={turn.previous} direction={-1} />
      <TurnLink target={turn.next} direction={1} />
    </nav>
  );
};

/** "3 z 8", or the encore's word. */
const usePositionLabel = (turn: PieceTurn): string => {
  const { t } = useTranslation();
  return turn.number === null
    ? t("projects.index.encore", "bis")
    : t("materials.piece_page.position_short", "{{n}} z {{total}}", { n: turn.number, total: turn.total });
};

const RunningHead = ({ pieceId, turn }: { readonly pieceId: string; readonly turn: PieceTurn }): React.JSX.Element => {
  const { t } = useTranslation();
  const slotRef = useBottomBarSlot();
  const position = usePositionLabel(turn);
  useRunningHeadPresence();

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--running-head-clear", RUNNING_HEAD_CLEAR);
    return () => {
      root.style.removeProperty("--running-head-clear");
    };
  }, []);

  const arrowClass =
    "flex h-full items-center justify-center rounded-nested text-ethereal-graphite outline-none transition-colors hover:text-ethereal-ink focus-ring-inset";

  return createPortal(
    <nav
      ref={slotRef}
      aria-label={t("materials.piece_page.running_head_aria", "Pagina")}
      style={RUNNING_HEAD_LEFT}
      className="fixed right-2.5 bottom-dock z-dock-bar grid h-13 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center rounded-nested border border-hairline-strong bg-ethereal-marble/85 shadow-paper backdrop-blur-md"
    >
      <Link
        to={turn.previous.to}
        state={pageTurnState(-1)}
        aria-label={t("materials.piece_page.turn_previous_aria", "Poprzedni: {{title}}", { title: turn.previous.title })}
        className={arrowClass}
      >
        <ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" />
      </Link>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={pieceId}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: 0.2 } }}
          exit={{ opacity: 0, transition: { duration: 0.12 } }}
          className="min-w-0 truncate text-center"
        >
          <Text as="span" size={null} weight="medium" color="graphite" className="text-meta tabular-nums">
            {position}
            {" · "}
          </Text>
          <Heading as="span" size={null} weight="medium" color="default" className="text-[17px] tracking-normal lining-nums">
            {turn.title}
          </Heading>
        </motion.span>
      </AnimatePresence>
      <Link
        to={turn.next.to}
        state={pageTurnState(1)}
        aria-label={t("materials.piece_page.turn_next_aria", "Następny: {{title}}", { title: turn.next.title })}
        className={arrowClass}
      >
        <ChevronRight size={20} strokeWidth={1.5} aria-hidden="true" />
      </Link>
    </nav>,
    document.body,
  );
};

interface PieceTurnChromeProps {
  readonly projectId: string;
  /** The piece whose page is open; null off the piece pages. */
  readonly pieceId: string | null;
  readonly firstPagePath: string;
  readonly pathOf: (pieceId: string) => string;
  /** The open page's element, which a swipe carries on a phone. */
  readonly pageRef: React.RefObject<HTMLDivElement | null>;
  /** The project's score stand, which `N` opens from any page of it; null leaves the key. */
  readonly standPath: string | null;
}

export const PieceTurnChrome = ({
  projectId,
  pieceId,
  firstPagePath,
  pathOf,
  pageRef,
  standPath,
}: PieceTurnChromeProps): React.JSX.Element => {
  const isDesk = useIsShellDesk();
  const turn = usePieceTurn(projectId, pieceId, firstPagePath, pathOf);
  usePageTurnKeys(turn?.previous.to ?? null, turn?.next.to ?? null, turn !== null);
  useOpenKey(STAND_KEY, standPath);
  const phoneTurn = turn && pieceId && !isDesk ? turn : null;

  return (
    <>
      {phoneTurn && pieceId && <RunningHead pieceId={pieceId} turn={phoneTurn} />}
      {/* Mounted off the piece pages too: a swipe that turns to the first page
          still has its leaf to bring to rest there. */}
      <PieceSwipe pageRef={pageRef} turn={phoneTurn} />
    </>
  );
};
