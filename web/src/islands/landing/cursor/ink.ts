/**
 * @file ink.ts
 * @description Chooses the cursor's ink from what is painted under the pointer, and writes it as
 *  `data-cursor-ink` on the element there (the aliases are in `fermata.ts`).
 *
 *  The ground is the first background at least 60 % opaque in `elementsFromPoint`, never the DOM
 *  ancestry: a fixed, transparent control such as the scroll-top mark sits over whatever section
 *  scrolls beneath it. Of the two inks, the one that contrasts more with that colour wins, so a
 *  gold button takes sepia inside a dark section and a page that marks paper with its own classes
 *  needs no list. A control that fills on hover is judged by the colour its transition is heading
 *  to, because the pointer is on it for the whole transition.
 *
 *  A photograph gets one ink from its mean colour, sampled at 8 x 8 px and kept per file, and
 *  film keeps night. Both add `-media`, which switches to the shadowed drawings: no single colour
 *  stands behind a mark there.
 * @module islands/landing/cursor/ink
 */

import { INKS, type Tone } from "./fermata";

type Rgb = readonly [number, number, number];

const hexRgb = (hex: string): Rgb => [
  Number.parseInt(hex.slice(1, 3), 16),
  Number.parseInt(hex.slice(3, 5), 16),
  Number.parseInt(hex.slice(5, 7), 16),
];
const inkRgb: Record<Tone, Rgb> = { paper: hexRgb(INKS.paper), night: hexRgb(INKS.night) };

const luminance = ([r, g, b]: Rgb): number => {
  const channel = (value: number): number => {
    const v = value / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};
const contrast = (a: Rgb, b: Rgb): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};
const toneFor = (ground: Rgb): Tone =>
  contrast(ground, inkRgb.paper) >= contrast(ground, inkRgb.night) ? "paper" : "night";

// Opacity below which a background is a tint over the ground beneath rather than the ground.
const OPAQUE = 153;

// One small canvas resolves any CSS colour syntax a computed style can return (rgb, color(),
// oklch) and samples photographs. Created on first use: the island also loads on touch devices.
let canvas: CanvasRenderingContext2D | null = null;
const context = (): CanvasRenderingContext2D | null => {
  if (!canvas) {
    const element = document.createElement("canvas");
    element.width = 8;
    element.height = 8;
    canvas = element.getContext("2d", { willReadFrequently: true });
  }
  return canvas;
};

function rgba(colour: string): Uint8ClampedArray | null {
  const ctx = context();
  if (!ctx) return null;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = "rgba(0, 0, 0, 0)";
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, 1, 1);
  return ctx.getImageData(0, 0, 1, 1).data;
}

function groundColour(element: Element, style: CSSStyleDeclaration): string {
  for (const animation of element.getAnimations()) {
    if (animation instanceof CSSTransition && animation.transitionProperty === "background-color") {
      const end = animation.effect instanceof KeyframeEffect ? animation.effect.getKeyframes().at(-1) : undefined;
      if (end && typeof end.backgroundColor === "string") return end.backgroundColor;
    }
  }
  return style.backgroundColor;
}

const photoTones = new Map<string, Tone | null>();

function photoTone(element: Element): Tone | null {
  const image = element instanceof HTMLPictureElement ? element.querySelector("img") : element;
  if (!(image instanceof HTMLImageElement) || !image.complete || image.naturalWidth === 0) return null;
  const key = image.currentSrc || image.src;
  const known = photoTones.get(key);
  if (known !== undefined) return known;
  let tone: Tone | null = null;
  const ctx = context();
  if (ctx) {
    try {
      ctx.clearRect(0, 0, 8, 8);
      ctx.drawImage(image, 0, 0, 8, 8);
      const data = ctx.getImageData(0, 0, 8, 8).data;
      const sum = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4) {
        sum[0] += data[i];
        sum[1] += data[i + 1];
        sum[2] += data[i + 2];
      }
      const pixels = data.length / 4;
      tone = toneFor([sum[0] / pixels, sum[1] / pixels, sum[2] / pixels]);
    } catch {
      // A photograph served without CORS taints the canvas; it keeps the night ink.
      tone = null;
    }
  }
  photoTones.set(key, tone);
  return tone;
}

/** Measure the ground at (x, y) and mark the element there with its ink. */
export function stampInk(x: number, y: number): void {
  const stack = document.elementsFromPoint(x, y);
  const target = stack[0];
  if (!target) return;
  let ink: string | null = null;
  for (const element of stack) {
    const style = getComputedStyle(element);
    if (element.matches("img, video, picture, canvas") || style.backgroundImage.includes("url(")) {
      ink = `${photoTone(element) ?? "night"}-media`;
      break;
    }
    const colour = rgba(groundColour(element, style));
    if (!colour || colour[3] < OPAQUE) continue;
    ink = toneFor([colour[0], colour[1], colour[2]]);
    break;
  }
  if (ink === null) target.removeAttribute("data-cursor-ink");
  else if (target.getAttribute("data-cursor-ink") !== ink) target.setAttribute("data-cursor-ink", ink);
}
