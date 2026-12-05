/**
 * @file EngravedSign.tsx
 * @description The signs an empty state is engraved with, set in Leland at its own thicknesses.
 * - `stave`: a blank stave with only a clef, the place is yours to write in. The clef is the
 *   viewer's own unless given: treble, treble with an 8 below for tenors, bass; a viewer without
 *   a section gets a two-stave system with a brace. The app provides it (`ViewerClefContext`).
 * - `rest`: a whole-bar rest, nothing now and not the viewer's to change.
 * - `final`: the final double barline, a queue the viewer finished. `ruled` draws it in, the thin
 *   line, the pen lifted, the thick one, each top to bottom at the ruler's even speed; only when
 *   the viewer's own action just emptied the queue.
 * Staves and barlines are ruled as engraving programs rule them, as rectangles at the font's
 * thicknesses; the clefs, the brace and the rest are the font's glyphs.
 * @module shared/ui/engraving/EngravedSign
 */

import React, { createContext, useContext, useLayoutEffect, useMemo, useRef } from "react";
import { useReducedMotion } from "framer-motion";

import { cn } from "@/shared/lib/utils";

import { ENGRAVING, GLYPH_PATHS, type GlyphName } from "./lelandGlyphs";

export type Clef = "treble" | "treble8" | "bass" | "system";

export type EngravedSignSpec =
  | { readonly kind: "stave"; readonly clef?: Clef }
  | { readonly kind: "rest" }
  | { readonly kind: "final"; readonly ruled?: boolean };

/** Pixels per staff space in each empty-state slot. Inline is the larger, so the tenor's 8 reads. */
export const SIGN_STAFF_SPACE = { page: 6, inline: 6.5 } as const;

/** The ruler's pace for the final barline: a line, then the pen lifted before the next. */
const RULE_LINE_MS = 270;
const PEN_LIFTED_MS = 60;

const CLEF_GAP = 0.8;
const STAVE_WIDTH = 16;
const BAR_WIDTH = 8;
const REST_WIDTH = 1.3;
const BRACE_WIDTH = 0.25;

/** The signed-in viewer's clef, provided once at the app's root. */
export const ViewerClefContext = createContext<Clef>("system");

/** The clef of a singer's own part; anyone else reads a system. */
export function clefForVoiceType(voiceType: string | null | undefined): Clef {
  switch (voiceType) {
    case "SOP":
    case "MEZ":
    case "ALT":
    case "CT":
      return "treble";
    case "TEN":
      return "treble8";
    case "BAR":
    case "BAS":
      return "bass";
    default:
      return "system";
  }
}

interface Glyph {
  readonly name: GlyphName;
  readonly x: number;
  readonly y: number;
  readonly scale?: number;
}

interface Barline {
  readonly x: number;
  readonly w: number;
  readonly y0: number;
  readonly y1: number;
}

/** A sign in staff spaces, y up from the bottom line of the lowest stave. */
interface Layout {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly staves: readonly number[];
  readonly staveX1: number;
  readonly barlines: readonly Barline[];
  readonly glyphs: readonly Glyph[];
}

/** A barline from one stave's bottom line to another's top line, staff lines included. */
const span = (x: number, w: number, bottom: number, top: number): Barline => ({
  x,
  w,
  y0: bottom - ENGRAVING.staffLine / 2,
  y1: top + 4 + ENGRAVING.staffLine / 2,
});

function layoutOf(sign: EngravedSignSpec, viewerClef: Clef): Layout {
  const clef = sign.kind === "stave" ? (sign.clef ?? viewerClef) : null;
  if (clef === "system") {
    // Lower stave on 0, upper on 8. The brace is one em (four spaces) tall and is scaled whole
    // to the system's twelve: squeezed sideways it would thin into a parenthesis.
    const braceScale = 12 / 4;
    const braceX = -0.3 - BRACE_WIDTH * braceScale;
    return {
      xMin: braceX - 0.2,
      xMax: STAVE_WIDTH,
      yMin: -0.6,
      yMax: 13.6,
      staves: [0, 8],
      staveX1: STAVE_WIDTH,
      barlines: [span(0, ENGRAVING.thinBarline, 0, 8)],
      glyphs: [
        { name: "brace", x: braceX, y: 0, scale: braceScale },
        { name: "gClef", x: CLEF_GAP, y: 9 },
        { name: "fClef", x: CLEF_GAP, y: 3 },
      ],
    };
  }
  if (clef !== null) {
    const glyph: Glyph =
      clef === "bass"
        ? { name: "fClef", x: CLEF_GAP, y: 3 }
        : { name: clef === "treble8" ? "gClef8vb" : "gClef", x: CLEF_GAP, y: 1 };
    // One box for every clef, so staves line up whichever clef they carry.
    return {
      xMin: -0.2,
      xMax: STAVE_WIDTH,
      yMin: -2.8,
      yMax: 5.6,
      staves: [0],
      staveX1: STAVE_WIDTH,
      barlines: [],
      glyphs: [glyph],
    };
  }
  if (sign.kind === "rest") {
    return {
      xMin: -0.2,
      xMax: BAR_WIDTH + 0.2,
      yMin: -0.4,
      yMax: 4.4,
      staves: [0],
      staveX1: BAR_WIDTH,
      barlines: [span(0, ENGRAVING.thinBarline, 0, 0), span(BAR_WIDTH - ENGRAVING.thinBarline, ENGRAVING.thinBarline, 0, 0)],
      glyphs: [{ name: "restWhole", x: BAR_WIDTH / 2 - REST_WIDTH / 2, y: 3 }],
    };
  }
  const thickX = BAR_WIDTH - ENGRAVING.thickBarline;
  const thinX = thickX - ENGRAVING.thinThickSeparation - ENGRAVING.thinBarline;
  return {
    xMin: -0.2,
    xMax: BAR_WIDTH + 0.2,
    yMin: -0.4,
    yMax: 4.4,
    staves: [0],
    staveX1: BAR_WIDTH,
    barlines: [span(thinX, ENGRAVING.thinBarline, 0, 0), span(thickX, ENGRAVING.thickBarline, 0, 0)],
    glyphs: [],
  };
}

export interface EngravedSignProps {
  sign: EngravedSignSpec;
  /** Pixels per staff space (`SIGN_STAFF_SPACE`). */
  space: number;
  className?: string;
}

export function EngravedSign({ sign, space, className }: EngravedSignProps): React.JSX.Element {
  const reduced = useReducedMotion() ?? false;
  const viewerClef = useContext(ViewerClefContext);
  const layout = useMemo(() => layoutOf(sign, viewerClef), [sign, viewerClef]);
  const ruled = sign.kind === "final" && sign.ruled === true && !reduced;
  const barRefs = useRef<Array<HTMLDivElement | null>>([]);

  useLayoutEffect(() => {
    if (!ruled) return undefined;
    const animations = barRefs.current
      .filter((node): node is HTMLDivElement => node !== null)
      .map((node, i) =>
        node.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], {
          duration: RULE_LINE_MS,
          delay: i * (RULE_LINE_MS + PEN_LIFTED_MS),
          easing: "linear",
          fill: "backwards",
        }),
      );
    return () => animations.forEach((animation) => animation.cancel());
  }, [ruled]);

  const width = (layout.xMax - layout.xMin) * space;
  const height = (layout.yMax - layout.yMin) * space;
  const Y = (y: number): number => layout.yMax - y;

  return (
    <div className={cn("relative shrink-0", className)} style={{ width, height }} aria-hidden="true">
      <svg
        className="absolute inset-0 overflow-visible"
        width={width}
        height={height}
        viewBox={`${layout.xMin} 0 ${layout.xMax - layout.xMin} ${layout.yMax - layout.yMin}`}
        fill="currentColor"
      >
        {layout.staves.flatMap((bottom) =>
          [0, 1, 2, 3, 4].map((line) => (
            <rect
              key={`${bottom}-${line}`}
              x={0}
              y={Y(bottom + line) - ENGRAVING.staffLine / 2}
              width={layout.staveX1}
              height={ENGRAVING.staffLine}
            />
          )),
        )}
        {layout.glyphs.map((glyph) => (
          <path
            key={glyph.name}
            d={GLYPH_PATHS[glyph.name]}
            transform={`translate(${glyph.x} ${Y(glyph.y)})${glyph.scale ? ` scale(${glyph.scale})` : ""}`}
          />
        ))}
      </svg>
      {layout.barlines.map((bar, i) => (
        <div
          key={i}
          ref={(node) => {
            barRefs.current[i] = node;
          }}
          className="absolute origin-top bg-current"
          style={{
            left: (bar.x - layout.xMin) * space,
            top: Y(bar.y1) * space,
            width: bar.w * space,
            height: (bar.y1 - bar.y0) * space,
          }}
        />
      ))}
    </div>
  );
}
