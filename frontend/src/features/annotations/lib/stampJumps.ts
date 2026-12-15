/**
 * @file stampJumps.ts
 * @description Where a navigation stamp leads. D.S., D.C. and To Coda are
 * instructions to go somewhere, so on the stand a tap on one goes there, with
 * the same "Wróć" chip a jump link offers.
 *
 * The target is worked out from the page every time, not stored: D.S. leads to
 * the Segno on the same edition, To Coda to the Coda, D.C. to the top of the
 * first page. Moving the Segno therefore moves the jump. Only a stamp whose
 * sign is missing, or present more than once, needs a target of its own, set
 * with "Wskaż cel" and stored on the stamp (`target_page`, `target_y`); a
 * stored target always wins, so a conductor can also point past a printed sign
 * the stand cannot see.
 *
 * With two signs, the one on the stamp's own layer is taken when it is the only
 * one there: the choir's D.S. pairs with the choir's Segno, not with a singer's
 * private one.
 * @module features/annotations/lib/stampJumps
 */

import { layerOf } from "./layers";
import {
  isStamp,
  type ScoreAnnotation,
  type StampMark,
  type StampPayload,
} from "../types/annotations.dto";

/** The sign each sign-seeking stamp looks for. */
const SIGN_OF = { ds: "segno", to_coda: "coda" } as const;

export type JumpSign = (typeof SIGN_OF)[keyof typeof SIGN_OF];

/** Symbols that lead somewhere when tapped. */
export const JUMP_STAMP_SYMBOLS: ReadonlySet<string> = new Set(["ds", "dc", "to_coda"]);

export const isJumpStamp = (symbol: string): boolean => JUMP_STAMP_SYMBOLS.has(symbol);

/**
 * A jump the stand can follow (`page`, `y` on the edition), or why it cannot:
 * the sign it looks for is not on the edition, or is there more than once.
 * `source` says how the target was found, which is what the stamp's card says.
 */
export type StampJump =
  | { kind: "target"; page: number; y: number; source: "set" | "start" | JumpSign }
  | { kind: "missing"; sign: JumpSign }
  | { kind: "ambiguous"; sign: JumpSign; count: number };

/** The sign's own page, at the sign's height: the stand brings that height into view. */
const signTarget = (sign: StampMark, source: JumpSign): StampJump => ({
  kind: "target",
  page: sign.page_number,
  y: sign.payload.y,
  source,
});

/**
 * Where `stamp` leads among `marks` (the edition's, as this reader has them),
 * or null when its symbol leads nowhere.
 */
export const resolveStampJump = (
  stamp: StampMark,
  marks: readonly ScoreAnnotation[],
): StampJump | null => {
  const { symbol, target_page: page, target_y: y } = stamp.payload;
  if (!isJumpStamp(symbol)) return null;
  if (typeof page === "number" && page >= 1) {
    return { kind: "target", page, y: typeof y === "number" ? y : 0, source: "set" };
  }
  if (symbol === "dc") return { kind: "target", page: 1, y: 0, source: "start" };

  const sign = SIGN_OF[symbol as keyof typeof SIGN_OF];
  const signs = marks.filter(
    (mark): mark is StampMark =>
      isStamp(mark) && mark.payload.symbol === sign && mark.edition === stamp.edition,
  );
  if (signs.length === 1) return signTarget(signs[0], sign);
  if (signs.length === 0) return { kind: "missing", sign };

  const ownLayer = layerOf(stamp);
  const onLayer = signs.filter((mark) => layerOf(mark) === ownLayer);
  if (onLayer.length === 1) return signTarget(onLayer[0], sign);
  return { kind: "ambiguous", sign, count: signs.length };
};

/** A stamp with the target set by hand taken off, so the sign on the page leads again. */
export const withoutTarget = ({ x, y, symbol, scale }: StampPayload): StampPayload =>
  scale === undefined ? { x, y, symbol } : { x, y, symbol, scale };
