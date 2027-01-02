/**
 * @file mensuralScore.ts
 * @description Voices of the sixteenth century drawn as SVG paths in that century's own signs:
 *  lozenge notes, C and F clefs, rests as strokes, no bar lines. Every shape is drawn here from
 *  straight strokes of a broad pen, so the page carries neither a music font nor an engraving.
 *
 *  ONE UNIT IS THE SPACE BETWEEN TWO STAFF LINES. Whoever places the drawing sets that space's size;
 *  the drawing's height follows from the number of voices and its width from the music.
 *
 *  THE VOICES SHARE ONE TIME, so what sounds together stands together. A longer wait takes more room
 *  than a shorter one but less than its length, as in any engraved score.
 *
 *  THE RESTS BEFORE A VOICE ENTERS stand together behind its clef, as a partbook has them: one
 *  space tall for a breve, two for a long.
 * @module lib/mensuralScore
 */

import type { Voice } from "../data/notation/caniteTuba";

interface Sign {
  /** When it starts and how long it lasts, in semiminims. */
  readonly at: number;
  readonly length: number;
  /** Diatonic steps over the staff's middle line; none for a rest. */
  readonly step: number | undefined;
}

/** Where in the piece a passage stands. One that `opens` it carries its clefs, signatures and
 *  mensuration; one that `continues` it begins a new line, with the clef and the signature alone, as
 *  a print repeats them; one that `ends` it comes in from the middle of a line. */
export type Passage = "opens" | "continues" | "ends";

export interface MensuralScore {
  readonly width: number;
  readonly height: number;
  /** The staves' lines, to be stroked at a hairline. */
  readonly lines: string;
  /** Clefs, signatures and the rests before an entry, to be filled. */
  readonly signature: string;
  /** Flats and mensuration signs, to be stroked at `SIGN_STROKE`. */
  readonly signs: string;
  /** Notes and the rests between them, to be filled. */
  readonly notes: string;
  /** The first staff's top line and the last one's bottom line. */
  readonly top: number;
  readonly bottom: number;
}

const BREVE = 8;
const SEMIBREVE = 4;
const MINIM = 2;

/** From one staff's middle line to the next one's. */
const STAFF_PITCH = 8.7;
/** Room over the first middle line and under the last for the notes beyond the staff. */
const STAFF_REACH = 3.4;
const LOZENGE_HALF_WIDTH = 0.64;
/** Where the clef, the flat and the mensuration sign stand, the rests counted before an entry, and
 *  the first note. */
const CLEF_X = 0.85;
const FLAT_X = 3.9;
const MENSURATION_X = 6.45;
const COUNTED_X = 8.35;
const FIRST_NOTE_X: Readonly<Record<Passage, number>> = { opens: 9.5, continues: 6.9, ends: LOZENGE_HALF_WIDTH };
/** Left of this stands the signature alone: notes that move stop being drawn here. */
export const NOTES_FROM_X = 8.7;
/** A semiminim's width. */
const TIME_UNIT = 2.05;
/** What each doubling of a length adds to its width, by a semiminim's. */
const TIME_GROWTH = 0.52;
/** After the last note, before the line that closes the staves. */
const END_AIR = 4;

export const SIGN_STROKE = 0.17;
/** The drawing's height for that many voices. */
export const scoreHeight = (voices: number): number => STAFF_PITCH * (voices - 1) + STAFF_REACH * 2;

const n = (value: number): string => String(Math.round(value * 100) / 100);

const rect = (x: number, y: number, width: number, height: number): string =>
  `M${n(x)} ${n(y)}h${n(width)}v${n(height)}h${n(-width)}z`;

const LOZENGE_HALF_HEIGHT = 0.82;
/** How far the hollow stands in from the edges the pen draws broad, and from the ones it draws thin,
 *  both by the lozenge's size. */
const LOZENGE_BROAD = 0.25;
const LOZENGE_THIN = 0.12;

function lozenge(x: number, y: number, hollow: boolean, scale = 1): string {
  const a = LOZENGE_HALF_WIDTH * scale;
  const b = LOZENGE_HALF_HEIGHT * scale;
  const outer = `M${n(x)} ${n(y - b)}L${n(x + a)} ${n(y)}L${n(x)} ${n(y + b)}L${n(x - a)} ${n(y)}z`;
  if (!hollow) return outer;
  // Along the two diagonals u = x/a + y/b and v = x/a - y/b the lozenge is the square |u|,|v| <= 1:
  // its upper right and lower left edges (v) are the pen's broad strokes. Wound the other way round.
  const u = 1 - LOZENGE_THIN * 2;
  const v = 1 - LOZENGE_BROAD * 2;
  const corner = (cu: number, cv: number): string =>
    `${n(x + (a * (cu + cv)) / 2)} ${n(y + (b * (cu - cv)) / 2)}`;
  return `${outer}M${corner(u, v)}L${corner(-u, v)}L${corner(-u, -v)}L${corner(u, -v)}z`;
}

const STEM_WIDTH = 0.13;
const STEM_LENGTH = 3.5;

/** The square of a breve or a long: broad across, thin at its sides, which stand out a little. */
function square(x: number, y: number, width: number): string {
  const half = 0.5;
  return (
    rect(x, y - half - 0.17, width, 0.34) +
    rect(x, y + half - 0.17, width, 0.34) +
    rect(x, y - half - 0.38, STEM_WIDTH, 2 * half + 0.76) +
    rect(x + width - STEM_WIDTH, y - half - 0.38, STEM_WIDTH, 2 * half + 0.76)
  );
}

function note(x: number, middle: number, step: number, length: number): string {
  const y = middle - step / 2;
  if (length >= BREVE) {
    const width = 1.5;
    const left = x - LOZENGE_HALF_WIDTH;
    return (
      square(left, y, width) +
      (length > BREVE ? rect(left + width - STEM_WIDTH, y, STEM_WIDTH, STEM_LENGTH) : "")
    );
  }
  // A dot adds a half to the note it stands by.
  const dotted = Math.log2(length) % 1 !== 0;
  const plain = dotted ? (length * 2) / 3 : length;
  const head = lozenge(x, y, plain >= MINIM);
  const stem =
    plain >= SEMIBREVE
      ? ""
      : step >= 0
        ? rect(
            x - STEM_WIDTH / 2,
            y + LOZENGE_HALF_HEIGHT - 0.12,
            STEM_WIDTH,
            STEM_LENGTH - LOZENGE_HALF_HEIGHT,
          )
        : rect(
            x - STEM_WIDTH / 2,
            y - STEM_LENGTH + 0.12,
            STEM_WIDTH,
            STEM_LENGTH - LOZENGE_HALF_HEIGHT,
          );
  // Beside the lozenge, in a space also when the note stands on a line.
  const dot = dotted
    ? lozenge(x + LOZENGE_HALF_WIDTH + 0.55, y - (step % 2 === 0 ? 0.5 : 0), false, 0.4)
    : "";
  return head + stem + dot;
}

const REST_WIDTH = 0.3;
/** Of a rest that fills a part of its space only. */
const SHORT_REST = 0.7;

/** A rest from its line: a breve fills the space over the middle line, a semibreve hangs in it, a
 *  minim stands in it. */
function rest(x: number, middle: number, length: number): string {
  const left = x - REST_WIDTH / 2;
  if (length >= BREVE) return rect(left, middle - 1, REST_WIDTH, 1);
  if (length >= SEMIBREVE) return rect(left, middle - 1, REST_WIDTH, SHORT_REST);
  return rect(left, middle - SHORT_REST, REST_WIDTH, SHORT_REST);
}

/** The clef on its own line, `y`. */
function clef(sign: "C" | "F", x: number, y: number): string {
  if (sign === "C") {
    const width = 0.95;
    return (
      rect(x, y - 2.1, 0.15, 4.2) +
      rect(x + width - 0.15, y - 1.5, 0.15, 3) +
      [-1, 0, 1].map((rung) => rect(x, y + rung - 0.2, width, 0.4)).join("")
    );
  }
  const right = x + 1.72;
  return (
    square(x, y, 0.95) +
    rect(x + 0.95 - STEM_WIDTH, y, STEM_WIDTH, 2.6) +
    lozenge(right, y - 0.72, false, 0.82) +
    lozenge(right, y + 0.72, false, 0.82) +
    rect(right - STEM_WIDTH / 2, y + 0.9, STEM_WIDTH, 2.2)
  );
}

const flat = (x: number, y: number): string =>
  `M${n(x)} ${n(y - 2.3)}V${n(y + 0.62)}C${n(x + 0.5)} ${n(y + 0.36)} ${n(x + 0.84)} ${n(y + 0.06)} ${n(x + 0.76)} ${n(y - 0.3)}C${n(x + 0.7)} ${n(y - 0.6)} ${n(x + 0.3)} ${n(y - 0.56)} ${n(x)} ${n(y - 0.2)}`;

/** Tempus imperfectum diminutum: a half circle struck through. */
const cutHalfCircle = (x: number, y: number): string => {
  const radius = 1.02;
  const mouth = 0.62;
  const reach = Math.sqrt(radius * radius - mouth * mouth);
  return `M${n(x + reach)} ${n(y - mouth)}A${radius} ${radius} 0 1 0 ${n(x + reach)} ${n(y + mouth)}M${n(x + 0.12)} ${n(y - 1.7)}V${n(y + 1.7)}`;
};

const STEPS = "CDEFGAB";
const diatonic = (letter: string, octave: number): number =>
  octave * STEPS.length + STEPS.indexOf(letter);
const CLEF_PITCH = { C: diatonic("C", 4), F: diatonic("F", 3) } as const;
/** The pitch on a staff's middle line. */
const middlePitch = ({ clef: { sign, line } }: Voice): number => CLEF_PITCH[sign] - (line - 3) * 2;

function read(voice: Voice): Sign[] {
  let at = 0;
  return voice.notes.split(/\s+/).map((word) => {
    const [, letter, octave, value] = /^(?:([A-G])(\d)|-):(\d+)$/.exec(word) ?? [];
    const length = Number(value);
    if (!length)
      throw new Error(`[mensural score] ${voice.name}: "${word}" is neither a note nor a rest.`);
    const step =
      letter && octave ? diatonic(letter, Number(octave)) - middlePitch(voice) : undefined;
    const sign = { at, length, step };
    at += length;
    return sign;
  });
}

/** The strokes of a wait before an entry: longs first, then the breve left over. */
function countedRests(x: number, middle: number, length: number): string {
  let drawn = "";
  let left = x;
  for (let breves = length / BREVE; breves > 0; breves -= 2) {
    drawn +=
      breves > 1 ? rect(left, middle - 1, REST_WIDTH, 2) : rect(left, middle - 1, REST_WIDTH, 1);
    left += 0.95;
  }
  return drawn;
}

/** Draws the voices from the top staff down. */
export function drawMensuralScore(voices: readonly Voice[], passage: Passage): MensuralScore {
  const parts = voices.map(read);
  const starts = [...new Set(parts.flatMap((signs) => signs.map((sign) => sign.at)))].sort(
    (a, b) => a - b,
  );
  const across = new Map<number, number>();
  let x = FIRST_NOTE_X[passage];
  starts.forEach((at, i) => {
    across.set(at, x);
    const next = starts[i + 1];
    x += next === undefined ? END_AIR : TIME_UNIT * (1 + TIME_GROWTH * Math.log2(next - at));
  });
  const width = x;

  const middles = voices.map((_, i) => STAFF_REACH + STAFF_PITCH * i);
  let lines = "";
  let signature = "";
  let signs = "";
  let notes = "";
  voices.forEach((voice, i) => {
    const middle = middles[i] ?? 0;
    for (let line = -2; line <= 2; line += 1) lines += `M0 ${n(middle + line)}H${n(width)}`;
    if (passage !== "ends") {
      signature += clef(voice.clef.sign, CLEF_X, middle - (voice.clef.line - 3));
      const flatStep = diatonic("B", voice.clef.sign === "C" ? 3 : 2) - middlePitch(voice);
      signs += flat(FLAT_X, middle - flatStep / 2);
      if (passage === "opens") signs += cutHalfCircle(MENSURATION_X, middle);
    }
    (parts[i] ?? []).forEach((sign, k) => {
      const place = across.get(sign.at) ?? 0;
      if (sign.step !== undefined) notes += note(place, middle, sign.step, sign.length);
      else if (passage === "opens" && k === 0) signature += countedRests(COUNTED_X, middle, sign.length);
      else notes += rests(place, middle, sign, across);
    });
  });
  return {
    width,
    height: scoreHeight(voices.length),
    lines,
    signature,
    signs,
    notes,
    top: (middles[0] ?? 0) - 2,
    bottom: (middles.at(-1) ?? 0) + 2,
  };
}

/** A rest inside the music, a stroke for each breve it fills where that breve begins. */
function rests(
  place: number,
  middle: number,
  sign: Sign,
  across: ReadonlyMap<number, number>,
): string {
  let drawn = "";
  for (let at = sign.at; at < sign.at + sign.length; at += BREVE) {
    const here = at === sign.at ? place : across.get(at);
    if (here !== undefined) drawn += rest(here, middle, sign.at + sign.length - at);
  }
  return drawn;
}
