/**
 * @file fermata.ts
 * @description The site cursor's marks, drawn as native cursor images: a fermata whose arch rests
 *  lifted and closes onto its dot over an action, and the tools that take the dot's place over film,
 *  photographs, frame halves, downloads and text.
 *
 *  Every mark comes in two inks — sepia for paper, gold for night — and two sets: plain for solid
 *  grounds, and shadowed for photographs and film, where no single ground colour stands behind the
 *  mark. The images are built once, in the browser, into a constructed stylesheet of custom
 *  properties; `styles/cursor.css` decides which surface shows which alias, and `ink.ts` decides
 *  which ink and set an element resolves to (`data-cursor-ink`).
 *
 *  Built here rather than written into the CSS because four sets of fourteen images on every page
 *  would ship to touch visitors who never see one. A constructed sheet survives the client router,
 *  which rewrites every attribute of `<html>` on each navigation.
 * @module islands/landing/cursor/fermata
 */

export type Tone = "paper" | "night";

/** The two inks, also the reference colours `ink.ts` measures a ground against. */
export const INKS: Record<Tone, string> = { paper: "#463426", night: "#e1c68a" };

/** Frames of the arch from rest (0, lifted 3 px) to closed onto the dot (FRAME_COUNT - 1). */
export const FRAME_COUNT = 6;

const SHADOWS: Record<Tone, string> = { paper: "#f6f1e6", night: "#100d0a" };
const REST_LIFT = 3;
// Tools draw the arch partly lifted, leaving room under it for the glyph.
const TOOL_LIFT = 2;
// Film tools grow the whole mark about the dot; 32 px is the size above which Chromium hides a
// custom cursor wherever it meets browser UI, and the shadowed film frame uses all of it.
const FILM_SCALE = 1.15;

const ARCH =
  "M2.8 16.4C2.8 9.5 7.6 4.7 14 4.7S25.2 9.5 25.2 16.4H24.1C23.5 10.6 19.5 6.7 14 6.7S4.5 10.6 3.9 16.4Z";
// The dot is the click point: every drawing keeps it at (14, 12) of its own 28 x 24 design box.
const DOT = '<circle cx="14" cy="12" r="3"/>';

const TOOLS = {
  play: '<path d="M10.6 7.2v9.6l8.4-4.8z"/>',
  pause: '<path d="M10 7.5h2.7v9H10zm5.3 0H18v9h-2.7z"/>',
  seek: '<path d="M13.2 6.8h1.6v15h-1.6z"/>',
  lens: '<circle cx="13" cy="11" r="4.3" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m15.4 14.8 1.2-1.1 3.5 3.9-1.2 1z"/>',
  text: '<path d="M9.8 3.2q2.5-.2 4.2 1.3 1.7-1.5 4.2-1.3v1.5q-2.2 0-3.4 1.3v12q1.2 1.3 3.4 1.3v1.5q-2.5.2-4.2-1.3-1.7 1.5-4.2 1.3v-1.5q2.2 0 3.4-1.3V6q-1.2-1.3-3.4-1.3z"/>',
  previous: '<path d="m15.8 8-5.3 4 5.3 4v-2.1L13.1 12l2.7-1.9z"/>',
  next: '<path d="m12.2 8 5.3 4-5.3 4v-2.1l2.7-1.9-2.7-1.9z"/>',
  download: '<path d="M13.1 8h1.8v5l2-1.8 1 1.2-3.9 3.8-3.9-3.8 1-1.2 2 1.8z"/>',
} as const;
type Tool = keyof typeof TOOLS;
const TOOL_NAMES = Object.keys(TOOLS) as Tool[];
const FILM_TOOLS: ReadonlySet<Tool> = new Set(["play", "pause"]);

interface Box {
  width: number;
  height: number;
  x: number;
  y: number;
  transform: string;
}

function boxFor(tool: Tool | null, shaded: boolean): Box {
  if (tool && FILM_TOOLS.has(tool)) {
    return { width: 32, height: 32, x: 16, y: 16, transform: `translate(16 16) scale(${FILM_SCALE}) translate(-14 -12)` };
  }
  // The shadow's blur needs room beyond the drawing on every side.
  if (shaded) return { width: 32, height: 30, x: 16, y: 16, transform: "translate(2 4)" };
  return { width: 28, height: 24, x: 14, y: 12, transform: "" };
}

const shadowFilter = (colour: string): string =>
  `<defs><filter id="s" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB">` +
  `<feMorphology in="SourceAlpha" operator="dilate" radius=".4" result="grown"/>` +
  `<feGaussianBlur in="grown" stdDeviation="1.2" result="soft"/>` +
  `<feFlood flood-color="${colour}" flood-opacity=".85"/>` +
  `<feComposite in2="soft" operator="in" result="shade"/>` +
  `<feMerge><feMergeNode in="shade"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;

function cursorValue(tone: Tone, lift: number, tool: Tool | null, shadedSet: boolean): string {
  const shaded = shadedSet || (tool !== null && FILM_TOOLS.has(tool));
  const box = boxFor(tool, shaded);
  const inner =
    tool === "text"
      ? TOOLS.text
      : `<path transform="translate(0 ${-lift})" d="${ARCH}"/>${tool ? TOOLS[tool] : DOT}`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}">` +
    (shaded ? shadowFilter(SHADOWS[tone]) : "") +
    `<g transform="${box.transform}"><g color="${INKS[tone]}" fill="currentColor"${shaded ? ' filter="url(#s)"' : ""}>${inner}</g></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${box.x} ${box.y}, ${tool === "text" ? "text" : "auto"}`;
}

const frameLift = (frame: number): number => REST_LIFT * (1 - frame / (FRAME_COUNT - 1));
const suffixes = [
  ...Array.from({ length: FRAME_COUNT }, (_, frame) => String(frame)),
  ...TOOL_NAMES,
];

/** The stylesheet text: every image as `--fermata-<tone><set>-<frame|tool>`, and the `--mark-*`
 *  aliases each `data-cursor-ink` value resolves to. Night is the site's ground, so the root
 *  declares it until the pointer has measured an element. */
export function fermataStyleSheet(): string {
  const images: string[] = [];
  for (const tone of ["paper", "night"] as const) {
    for (const set of ["", "-m"]) {
      for (let frame = 0; frame < FRAME_COUNT; frame += 1) {
        images.push(`--fermata-${tone}${set}-${frame}: ${cursorValue(tone, frameLift(frame), null, set === "-m")};`);
      }
      for (const tool of TOOL_NAMES) {
        images.push(`--fermata-${tone}${set}-${tool}: ${cursorValue(tone, TOOL_LIFT, tool, set === "-m")};`);
      }
    }
  }
  const aliases = (tone: Tone, set: string): string =>
    suffixes.map((suffix) => `--mark-${suffix}: var(--fermata-${tone}${set}-${suffix});`).join("");
  return [
    `:root { ${images.join("")} ${aliases("night", "")} }`,
    `[data-cursor-ink="paper"] { ${aliases("paper", "")} }`,
    `[data-cursor-ink="night"] { ${aliases("night", "")} }`,
    `[data-cursor-ink="paper-media"] { ${aliases("paper", "-m")} }`,
    `[data-cursor-ink="night-media"] { ${aliases("night", "-m")} }`,
  ].join("\n");
}
