/**
 * @file gifs.mjs
 * @description The README's animated takes, as GIFs, cut from the 60 fps clips
 * that clips.mjs films and ../bugalski-dev publishes (see CUTS). Cutting needs
 * neither the dev stack nor the model. Both READMEs embed the English takes.
 *   node gifs.mjs                      # every GIF
 *   node gifs.mjs annotations agent    # only the named ones
 * GIFs land in out/gifs/ as <name>-en.gif; copy them to docs/assets/.
 */

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { OUT, toGif } from "./lib.mjs";

const DIR = join(OUT, "gifs");
/** The published clips. README_MEDIA_CLIPS names another folder. */
const CLIPS = process.env.README_MEDIA_CLIPS
  ?? fileURLToPath(new URL("../../../bugalski-dev/public/media/cv/", import.meta.url));

/**
 * GIFs cut from the clips, as [start, end, speed] in the clip's seconds. A
 * README GIF runs about half as long as its clip: a hold is shortened by
 * cutting into it, which shows no seam because nothing moves in it, and the
 * taps between tools, the pointer's travel and the scrolls run at double
 * speed. Strokes, the pinch, the drag and every stop on the review stay at
 * their own pace. The times belong to one recording: after a retake, or a new
 * join of vm-ingestion, measure them again.
 */
const CUTS = {
  // A singer's own layer on the stand (clips.mjs `stand-draw`).
  annotations: {
    clip: "vm-stand-draw.mp4",
    // The README shows it 340 px wide; 600 keeps the marks sharp on a dense
    // screen at three quarters of the weight of 680.
    width: 600,
    segments: [
      [0.6, 1.4], // the whole page
      [1.4, 2.4], // two fingers spread over the first systems
      [3.3, 5.6, 2], // the tool panel, the pen, its colour
      [5.75, 7.2], // a circle round the p
      [7.7, 8.85, 2], // the highlighter
      [8.85, 9.9], // the Latin words highlighted
      [10.8, 12.55, 2], // the shapes, the hairpin
      [12.55, 13.5], // a crescendo into the printed mf
      [13.5, 14.6, 2], // the cover
      [14.6, 16.3], // the German underlay covered
      [16.3, 17.8, 2], // browse, done
      [18.6, 21.8], // the fingers close on the whole page and its marks
    ],
  },
  // The portfolio's join of two takes at the click on "Review and approve":
  // the upload and progress of a paid run (clips.mjs `ingest`), its drawer
  // stilled on each step, then `ingest-review`. Made in ../bugalski-dev by
  // `npm run clips -- ingestion`.
  "score-ingestion": {
    clip: "vm-ingestion.mp4",
    width: 960,
    segments: [
      [1.0, 1.6], // the archive
      [1.6, 2.8, 2], // Upload PDF, the drawer opens
      [3.4, 4.7], // the score dropped, the model reading it
      [4.7, 10.9, 1.6], // the steps, one after another
      [10.9, 11.8], // done
      [12.8, 13.62, 2], // to Review and approve
      [13.62, 14.8], // the review: the fields still to check
      [15.75, 17.7, 2], // the pointer onto the card, the scroll
      [17.7, 18.9], // the composer, matched
      [20.15, 21.5, 2],
      [21.5, 22.8], // the sung text and its IPA
      [23.85, 25.3, 2],
      [25.3, 26.4], // the translation
      [27.25, 28.7, 2],
      [28.7, 31.2], // the programme note it can write
    ],
  },
  // The conductor's question to the support agent and its answer (clips.mjs
  // `agent`). Cropped to the sheet, where both stand, so they read at the
  // README's width; the thread list the answer is opened from is outside it.
  "support-agent": {
    clip: "vm-agent.mp4",
    width: 960,
    crop: [0.25, 0, 0.75, 0.8],
    segments: [
      [0.7, 1.3], // the screen the question comes from
      [1.4, 2.2, 2], // to the account menu
      [2.2, 2.8],
      [3.0, 3.5, 2], // Report a problem or an idea
      [3.5, 4.3], // the dialog rises
      [4.5, 5.2, 2], // Unclear
      [5.2, 5.5],
      [5.5, 9.2, 2], // the question typed
      [9.2, 9.9],
      [10.3, 10.8], // Send
      [10.8, 12.2], // the report received
      [14.2, 20.1], // the answer in Messages
    ],
  },
  // The plan's editor (clips.mjs `plan`), from the sent plan to the changes sent.
  "rehearsal-plan": {
    clip: "vm-plan.mp4",
    width: 960,
    segments: [
      [0.9, 1.5], // the plan as the choir has it
      [1.5, 2.45, 2], // to Edit plan
      [2.45, 3.2], // the editor
      [3.7, 4.35, 2],
      [4.35, 6.1], // a piece dragged up, the save bar in
      [6.6, 7.2, 2],
      [7.2, 8.5], // another lengthened
      [9.0, 9.6, 2],
      [9.6, 11.6, 1.6], // a note
      [11.6, 12.2],
      [12.8, 13.6], // down to the end of the plan
      [14.5, 15.1, 2],
      [15.1, 15.9], // a piece of the programme added
      [16.4, 17.0, 2],
      [17.0, 17.7], // a break
      [18.5, 19.05, 2],
      [19.05, 21.6], // saved and sent
    ],
  },
};

const names = process.argv.slice(2);
const unknown = names.filter((name) => !(name in CUTS));
if (unknown.length) throw new Error(`no GIF named ${unknown.join(", ")}; there are ${Object.keys(CUTS).join(", ")}`);

mkdirSync(DIR, { recursive: true });
for (const name of names.length ? names : Object.keys(CUTS)) {
  const { clip, ...cut } = CUTS[name];
  const gif = join(DIR, `${name}-en.gif`);
  toGif(join(CLIPS, clip), gif, cut);
  console.log("gif", gif);
}
