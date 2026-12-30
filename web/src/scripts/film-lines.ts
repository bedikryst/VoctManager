/**
 * @file film-lines.ts
 * @description The film's own sound as lines on a canvas, in two drawings: the passing window round
 *  a needle that stands at "now" (`drawPassing`), and the whole recording at once (`drawWhole`).
 *  Each line is a tone the microphones held, traced by `scripts/film-lines.py`; many are overtones,
 *  so nothing may caption the drawing as the singers' parts or as a score.
 *
 *  SECONDS IN, PIXELS OUT. The module knows neither the film nor the page: the caller says which
 *  second stands where, so a drawing is the same whoever drives it (scripts/foundation-opening,
 *  scripts/foundation-closing).
 * @module scripts/film-lines
 */

import trace from "../data/filmLines/landing-modal.json";

interface HeldTone {
  readonly start: number;
  readonly end: number;
  /** How loud it stood in the recording, 0–1. */
  readonly strength: number;
  /** Its middle pitch, and each point's distance from it, in semitones. */
  readonly pitch: number;
  readonly bends: readonly number[];
}

/** A tone's bends drawn larger than the axis has them: a held tone moves by a fraction of a
 *  semitone, which at the axis's own scale is a straight line. */
const BEND_SCALE = 1.9;

const tones: readonly HeldTone[] = trace.lines.map((line) => {
  const [start = 0, length = 0, strength = 0, first = 0, ...steps] = line;
  const pitches = [first / trace.pitchSteps];
  for (const step of steps) pitches.push((pitches.at(-1) ?? 0) + step / trace.pitchSteps);
  const pitch = pitches.reduce((sum, value) => sum + value, 0) / pitches.length;
  return {
    start: start / 100,
    end: (start + length) / 100,
    strength: strength / 100,
    pitch,
    bends: pitches.map((value) => value - pitch),
  };
});

/** The recording's length in seconds. */
export const RECORDING_S = trace.duration;

const longestTone = Math.max(...tones.map((tone) => tone.end - tone.start));

/** The first tone that starts at or after `second` (the tones are sorted by start). */
function firstFrom(second: number): number {
  let low = 0;
  let high = tones.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((tones[middle]?.start ?? Infinity) < second) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** A canvas in CSS pixels, its backing store at the screen's density. */
export interface Sheet {
  readonly ctx: CanvasRenderingContext2D;
  readonly width: number;
  readonly height: number;
}

/** Past twice the CSS pixel a hairline gains nothing and a phone fills twice the pixels. */
const DENSITY_CAP = 2;

export function sheetOf(canvas: HTMLCanvasElement): Sheet | undefined {
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const density = Math.min(window.devicePixelRatio || 1, DENSITY_CAP);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  ctx.setTransform(density, 0, 0, density, 0, 0);
  return { ctx, width, height };
}

export interface Inks {
  /** Tones still to come. */
  readonly ahead: string;
  /** Tones already heard. */
  readonly heard: string;
}

export interface Passage {
  /** The second that stands at the needle. */
  readonly now: number;
  /** The needle's x. */
  readonly needle: number;
  /** Seconds between the needle and the right edge. */
  readonly span: number;
  /** The band the pitch axis fills. */
  readonly top: number;
  readonly bottom: number;
  /** Nothing right of this x is drawn: the entrance's moving edge. */
  readonly front: number;
}

/** The passing window: what is to come right of the needle, what has been heard left of it, fading
 *  towards the sheet's edge. Clears the sheet. */
export function drawPassing({ ctx, width, height }: Sheet, passage: Passage, inks: Inks): void {
  const { now, needle, span, top, bottom, front } = passage;
  ctx.clearRect(0, 0, width, height);
  if (width <= needle || bottom <= top) return;

  const perSecond = (width - needle) / span;
  const perSemitone = (bottom - top) / (trace.high - trace.low);
  const from = now - needle / perSecond;
  const to = now + span;
  const first = firstFrom(from - longestTone);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const strokeTones = (left: number, right: number, dress: (tone: HeldTone) => void): void => {
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, 0, right - left, height);
    ctx.clip();
    for (let i = first; i < tones.length; i += 1) {
      const tone = tones[i];
      if (!tone || tone.start > to) break;
      const x0 = needle + (tone.start - now) * perSecond;
      const x1 = needle + (tone.end - now) * perSecond;
      if (x1 < left || x0 > right) continue;
      const middle = bottom - (tone.pitch - trace.low) * perSemitone;
      const last = tone.bends.length - 1;
      const xAt = (k: number): number => x0 + ((x1 - x0) * k) / last;
      const yAt = (k: number): number => middle - (tone.bends[k] ?? 0) * perSemitone * BEND_SCALE;
      dress(tone);
      ctx.beginPath();
      ctx.moveTo(x0, yAt(0));
      for (let k = 1; k < last; k += 1) {
        ctx.quadraticCurveTo(xAt(k), yAt(k), (xAt(k) + xAt(k + 1)) / 2, (yAt(k) + yAt(k + 1)) / 2);
      }
      ctx.lineTo(x1, yAt(last));
      ctx.stroke();
    }
    ctx.restore();
  };

  if (now > 0) {
    ctx.strokeStyle = inks.heard;
    strokeTones(0, needle, (tone) => {
      ctx.lineWidth = 1.4 + tone.strength * 1.9;
    });
    // The fade is taken out of the finished strokes, so it holds for an ink in any colour notation.
    const fade = ctx.createLinearGradient(0, 0, needle, 0);
    fade.addColorStop(0, "rgb(0 0 0 / 0)");
    fade.addColorStop(1, "rgb(0 0 0 / 1)");
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  const edge = Math.min(front, width);
  if (edge > needle) {
    ctx.strokeStyle = inks.ahead;
    strokeTones(needle, edge, (tone) => {
      ctx.lineWidth = 0.8 + tone.strength * 1.9;
      ctx.globalAlpha = 0.28 + 0.72 * tone.strength;
    });
  }
}

/** The whole recording across the sheet, heard up to `now`, with the needle there. */
export function drawWhole({ ctx, width, height }: Sheet, now: number, inks: Inks): void {
  ctx.clearRect(0, 0, width, height);
  const perSecond = width / trace.duration;
  for (const tone of tones) {
    const heard = tone.start < now;
    ctx.fillStyle = heard ? inks.heard : inks.ahead;
    ctx.globalAlpha = heard ? 0.95 : 0.25 + 0.5 * tone.strength;
    const y = height - ((tone.pitch - trace.low) / (trace.high - trace.low)) * height;
    ctx.fillRect(tone.start * perSecond, y, Math.max(1, (tone.end - tone.start) * perSecond), 1);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = inks.heard;
  ctx.fillRect(Math.min(now * perSecond, width - 1.5), 0, 1.5, height);
}
