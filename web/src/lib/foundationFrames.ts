/**
 * @file foundationFrames.ts
 * @description The archive's frames as /fundacja and /mecenat show them: found by name in the
 *  concert corpus, checked for what the page says they are, and captioned the one way both pages
 *  caption a frame. Spec: docs/specs/web-foundation-build-2026-12.md § 3, "Photographs".
 *
 *  A CAPTION NAMES THE OCCASION, THE ALT DESCRIBES THE PICTURE. A caption is built from the
 *  gallery entry's facts or its concert's: the programme's title (set in roman inside the italic
 *  caption), the building, the town and the date of the evening; a rehearsal reads as the
 *  rehearsal of its programme, with the year. The hand stands on a line of its own. A caption says
 *  nothing the data does not hold; what a frame shows is its `alt`. A frame inside a register row
 *  repeats neither the title nor the building, which the row prints beside it (`registerCaption`).
 *
 *  Dates are set with Roman months, as a programme book sets them, in every locale, and never break
 *  inside themselves.
 * @module lib/foundationFrames
 */
import type { CollectionEntry } from "astro:content";

import { FOUNDATION } from "../data/foundation";
import type { Locale } from "../i18n/config";
import { concertKey, overlayValue } from "./copyOverlay";
import { romanNumeral } from "./dates";
import { frameCredit, frameOccasion } from "./photoCredit";

type Concert = CollectionEntry<"concerts">;
type GalleryFrame = Concert["data"]["gallery"][number];

/** A frame of the corpus with the concert whose gallery holds it. */
export interface FoundFrame {
  readonly entry: Concert;
  readonly frame: GalleryFrame;
}

/** A caption's parts: the occasion's lead, the title set in roman, the rest, and the hand. */
export interface FrameCaption {
  readonly lead: string;
  readonly title?: string;
  readonly rest: string;
  readonly credit: string;
}

/** A rehearsal frame's occasion: `{title}` is the programme's title, set in roman; the caption
    adds the year. */
const REHEARSAL_OF: Record<Locale, string> = {
  pl: "Próba programu {title}",
  en: "Rehearsal for {title}",
  fr: "Répétition de {title}",
};
for (const [lang, template] of Object.entries(REHEARSAL_OF)) {
  if (template.split("{title}").length !== 2) {
    throw new Error(`[foundationFrames] REHEARSAL_OF.${lang} must carry {title} exactly once.`);
  }
}

/** "15 IV": the day and the Roman month. */
export const romanDayMonth = (iso: string): string =>
  `${Number(iso.slice(8, 10))}\u00a0${romanNumeral(Number(iso.slice(5, 7)))}`;

/** "15 IV 2026": the day, the Roman month and the year. */
export const romanDate = (iso: string): string => `${romanDayMonth(iso)}\u00a0${iso.slice(0, 4)}`;

/**
 * The frame named `img`, with its concert. What the page says the frame is binds it: a concert
 * frame must document an evening, and a rehearsal frame must be the work of a programme the
 * foundation organised, since it stands where a gift is asked for. A name that is no such frame
 * stops the build.
 */
export function galleryFrame(
  concerts: readonly Concert[],
  img: string,
  moment: "concert" | "rehearsal",
  page: string,
): FoundFrame {
  for (const entry of concerts) {
    const frame = entry.data.gallery.find((shot) => shot.img === img);
    if (!frame) continue;
    if (frame.moment !== moment) {
      throw new Error(`[${page}] "${img}" is a ${frame.moment} frame, and the page shows it as a ${moment} frame.`);
    }
    const date = frame.date ?? entry.data.date;
    if (moment === "rehearsal" && (!date || date < FOUNDATION.foundedOn)) {
      throw new Error(`[${page}] "${img}" is no rehearsal of a programme the foundation organised.`);
    }
    return { entry, frame };
  }
  throw new Error(`[${page}] "${img}" is in no concert's gallery.`);
}

const titleOf = (entry: Concert, lang: Locale): string =>
  overlayValue(concertKey(entry.id, "title"), lang) ?? entry.data.title;

/** The frame's alt in the reader's language. */
export const frameAlt = ({ entry, frame }: FoundFrame, lang: Locale): string =>
  overlayValue(concertKey(entry.id, `gallery.${frame.img}.alt`), lang) ?? frame.alt ?? "";

/** The frame's caption. */
export function frameCaption({ entry, frame }: FoundFrame, lang: Locale): FrameCaption {
  const occasion = frameOccasion(frame, entry.data);
  const credit = frameCredit(frame, lang);
  if (occasion.rehearsal) {
    const [lead = "", rest = ""] = REHEARSAL_OF[lang].split("{title}");
    const year = occasion.date ? `, ${occasion.date.slice(0, 4)}` : "";
    return { lead, title: titleOf(entry, lang), rest: `${rest}${year}`, credit };
  }
  const facts = [occasion.place, occasion.date && romanDate(occasion.date)].filter(Boolean).join(", ");
  return { lead: "", title: titleOf(entry, lang), rest: facts ? `, ${facts}` : "", credit };
}

/**
 * The caption of a concert frame inside its programme's register row. `evening` is the one of the
 * row's evenings it was taken at, named by town and date where the row has several: the row's line
 * for that evening gives the building, in the register's wording, which may differ from the
 * gallery's shorter one. A row with a single evening passes none, and the caption is the hand alone.
 */
export const registerCaption = (
  frame: GalleryFrame,
  evening: { readonly town: string; readonly date: string } | undefined,
  lang: Locale,
): FrameCaption => ({
  lead: evening ? `${evening.town}, ${romanDate(evening.date)}` : "",
  rest: "",
  credit: frameCredit(frame, lang),
});
