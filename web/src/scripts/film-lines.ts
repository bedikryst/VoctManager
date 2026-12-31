/**
 * @file film-lines.ts
 * @description A film's own sound drawn whole, a short line for each tone the microphones held: the
 *  progress bar of the film in /fundacja's opening (scripts/foundation-opening). The tones are traced
 *  by `scripts/film-lines.py`; many are overtones, so nothing may caption the drawing as the
 *  singers' parts or as a score.
 * @module scripts/film-lines
 */

import trace from "../data/filmLines/landing-modal.json";

interface HeldTone {
  readonly start: number;
  readonly end: number;
  /** How loud it stood in the recording, 0–1. */
  readonly strength: number;
  /** Its middle pitch, in semitones. */
  readonly pitch: number;
}

const tones: readonly HeldTone[] = trace.lines.map(
  ([start = 0, length = 0, strength = 0, pitch = 0]) => ({
    start: start / 100,
    end: (start + length) / 100,
    strength: strength / 100,
    pitch: pitch / trace.pitchSteps,
  }),
);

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

const NEEDLE = 1.5;
const clampedNeedle = (x: number, width: number): number =>
  Math.min(Math.max(x, 0), width - NEEDLE);

/** The recording from the second `from` to its end across the sheet, heard up to `now`, with the
 *  needle there. */
export function drawWhole(
  { ctx, width, height }: Sheet,
  { from, now }: { readonly from: number; readonly now: number },
  inks: Inks,
): void {
  ctx.clearRect(0, 0, width, height);
  const perSecond = width / (trace.duration - from);
  for (const tone of tones) {
    if (tone.end <= from) continue;
    const start = Math.max(tone.start, from);
    const heard = tone.start < now;
    ctx.fillStyle = heard ? inks.heard : inks.ahead;
    ctx.globalAlpha = heard ? 0.95 : 0.25 + 0.5 * tone.strength;
    const y = height - ((tone.pitch - trace.low) / (trace.high - trace.low)) * height;
    ctx.fillRect((start - from) * perSecond, y, Math.max(1, (tone.end - start) * perSecond), 1);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = inks.heard;
  ctx.fillRect(clampedNeedle((now - from) * perSecond, width), 0, NEEDLE, height);
}
