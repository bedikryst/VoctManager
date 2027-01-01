/**
 * @file foundationProgrammes.ts
 * @description The register of /fundacja as the page shows it: every programme once, with the
 *  evenings it was sung on and the photograph it is seen by, split at the foundation's act; one sung
 *  after it also with its verse and its composers. Dates, places and press come from lib/foundationRecord; this module
 *  adds what the corpus says about the programme itself.
 *  Spec: docs/specs/web-foundation-build-2026-12.md § 12.
 *
 *  THE FRAME IS THE CONCERT PAGE'S OPENING. A programme is shown by its concert's `heroImg`, the
 *  photograph the visitor lands on after clicking it, so the two cannot come apart. What the page
 *  needs to know about a frame (the part that survives the crop, the dark a strip fades into) stands
 *  in STRIPS or in SPREADS under the frame's own name: a concert given a new opening stops the build
 *  until the new frame is set here as well. A strip may show another frame of its concert's gallery
 *  (`shows`) where the opening does not hold in a fifth of a window; such a strip shares no
 *  photograph with the concert's page, and the page turns as any other.
 *
 *  A CAPTION CARRIES ONLY WHAT THE CORPUS HOLDS. The evening and the hand come from the gallery
 *  entry of the frame, or of the frame it was cut from. An opening the gallery does not hold has no
 *  caption.
 * @module lib/foundationProgrammes
 */
import type { CollectionEntry } from "astro:content";
import type { ImageMetadata } from "astro";

import { FOUNDATION } from "../data/foundation";
import type { Locale } from "../i18n/config";
import { KONCERTY_CHROME } from "../i18n/content/koncerty";
import { concertKey, overlayValue } from "./copyOverlay";
import { registerCaption, romanDate, type FrameCaption } from "./foundationFrames";
import type { FoundationRecord, Performance, PressLink } from "./foundationRecord";
import { bleedPair, photo } from "./photos";
import { attribution, isNamedComposer } from "./programmeTerms";
import { formatRef } from "./scriptureRef";
import { nbsp } from "./typo";

type Concert = CollectionEntry<"concerts">;

/** A programme's composers past this many are "and others": the line says what kind of music it
    was, and the concert's page lists every work. */
const COMPOSERS_NAMED = 5;

interface FrameSetting {
  /** The gallery frame a purpose-cut opening was cut from, whose facts its caption gives. */
  readonly cutFrom?: string;
}

/** A frame shown as a strip (components/foundation/FoundationStrips). */
interface StripSetting extends FrameSetting {
  /** The frame of the concert's gallery the strip shows in place of its opening. */
  readonly shows?: string;
  /** The photograph's own darkest tone, which the strip fades into under the type. */
  readonly ground: string;
  /** How much of the ground lies over the whole frame, 0–1, for one lit brighter than the evenings:
      its concert's page darkens it too. */
  readonly veil?: number;
  readonly at: StripCrop;
}

/** `object-position` of the cover crop, one for each shape a strip takes. */
export interface StripCrop {
  /** Standing beside the others: a fifth of the window wide and as tall as the window. */
  readonly tall: string;
  /** Lying under the others, as wide as the window: the landscape frame, then the phone's own cut. */
  readonly wide: string;
  readonly phone: string;
}

const STRIPS: Readonly<Record<string, StripSetting>> = {
  "kd-wcielenie-5": { ground: "#150c08", at: { tall: "49% 50%", wide: "50% 33%", phone: "50% 45%" } },
  "kd-wolanie-hero": { shows: "kd-wolanie-5", ground: "#07080b", at: { tall: "13% 50%", wide: "50% 88%", phone: "50% 100%" } },
  "kd-9-kart-1": { ground: "#04070c", at: { tall: "22% 50%", wide: "40% 30%", phone: "40% 38%" } },
  "kd-hymn-hero": { ground: "#07050c", cutFrom: "kd-hymn-2", at: { tall: "50% 50%", wide: "50% 30%", phone: "50% 30%" } },
  "kd-aeternam-3": { ground: "#100a06", at: { tall: "60% 50%", wide: "50% 45%", phone: "50% 60%" } },
};

/** A frame opened to the window's edges (components/foundation/FoundationAfterAct). */
interface SpreadSetting extends FrameSetting {
  /** `object-position` of the cover crop. */
  readonly position: string;
}

const SPREADS: Readonly<Record<string, SpreadSetting>> = {
  "kd-stworzenie-hero": { position: "50% 60%" },
};

export interface EveningLine {
  readonly iso: string;
  /** "20 I 2024". */
  readonly date: string;
  /** The town and the building. */
  readonly place: string;
  /** The festival or series the evening was sung within, linked to its own site. */
  readonly frame?: { readonly label: string; readonly href: string };
  readonly partner?: string;
  readonly press: readonly PressLink[];
}

/** The verse a programme was built on, in the reader's language, and where it comes from. */
export interface Verse {
  readonly text: string;
  readonly source?: string;
}

interface FrameView {
  readonly desktop: ImageMetadata;
  readonly mobile: ImageMetadata;
  readonly caption?: FrameCaption;
}

/** A programme first sung before the act, in its strip: what it was called, when and where. */
export interface StripView {
  readonly id: string;
  readonly title: string;
  readonly href?: string;
  readonly evenings: readonly EveningLine[];
  /** `opensPage`: the concert's page opens on the same photograph. */
  readonly frame: FrameView & { readonly ground: string; readonly veil: number; readonly at: StripCrop; readonly opensPage: boolean };
}

/** A programme first sung after the act, with everything the record holds about it. */
export interface ProgrammeView {
  readonly kind: "programme";
  readonly id: string;
  readonly title: string;
  readonly href?: string;
  readonly verse?: Verse;
  /** The programme's first composers, distinct, in its order, no name breaking inside itself; an
      anonymous work and a tradition name nobody and are left to "and others". */
  readonly composers: string;
  readonly evenings: readonly EveningLine[];
  readonly frame: FrameView & { readonly position: string };
}

/** A sung Mass: shown under its date, never a programme and never counted. */
export interface LiturgyView {
  readonly kind: "liturgy";
  readonly id: string;
  readonly title: string;
  readonly evening: EveningLine;
  readonly image?: ImageMetadata;
}

export interface FoundationProgrammes {
  /** The programmes first sung before the foundation was established, oldest first. */
  readonly before: readonly StripView[];
  /** What was sung after it, in order. */
  readonly after: readonly (ProgrammeView | LiturgyView)[];
}

/** The page's own words the register is composed with. */
export interface RegisterWords {
  /** Sets a quotation in the locale's marks: `{text}`. */
  readonly quotation: string;
  /** A programme's composers past the first few: `{names}`. */
  readonly moreComposers: string;
}

export const fill = (template: string, slots: Readonly<Record<string, string>>): string =>
  template.replace(/\{(\w+)\}/g, (match, name: string) => slots[name] ?? match);

/** A run that never breaks inside itself. */
export const unbroken = (text: string): string => text.replaceAll(" ", "\u00a0");

export function foundationProgrammes(
  concerts: readonly Concert[],
  record: FoundationRecord,
  words: RegisterWords,
  lang: Locale,
): FoundationProgrammes {
  // A building keeps its Polish name in every locale, so it takes the Polish bindings in every
  // locale: "św." stays with its saint on the English and the French page too.
  const lineOf = (p: Performance): EveningLine => ({
    iso: p.date,
    date: romanDate(p.date),
    place: nbsp([p.town, p.place].filter(Boolean).join(", ")),
    // A series' name already says what it is; a festival's is said by the house's chip.
    ...(p.frame
      ? {
          frame: {
            label: p.frame.kind === "series" ? p.frame.name : fill(KONCERTY_CHROME[lang].festivalChip, { name: p.frame.name }),
            href: p.frame.href,
          },
        }
      : {}),
    ...(p.partner ? { partner: p.partner } : {}),
    press: p.press,
  });

  const verseOf = (entry: Concert): Verse | undefined => {
    const { inscriptioGloss, inscriptioRef } = entry.data;
    const text = overlayValue(concertKey(entry.id, "inscriptioGloss"), lang) ?? inscriptioGloss?.pl;
    if (!text) return undefined;
    const source = inscriptioRef
      ? formatRef(inscriptioRef, lang, overlayValue(concertKey(entry.id, "inscriptioRef.source"), lang) ?? inscriptioRef.source?.pl)
      : "";
    return { text: fill(words.quotation, { text }), ...(source ? { source } : {}) };
  };

  const composersOf = (entry: Concert): string => {
    // The programme's works, not its ritornello: the line names what the programme lists.
    const all = [...new Set(entry.data.program.map((item) => item.composer))];
    const named = all.filter(isNamedComposer).slice(0, COMPOSERS_NAMED);
    const names = named.map((composer) => unbroken(attribution(composer, lang))).join(", ");
    return names && named.length < all.length ? fill(words.moreComposers, { names }) : names;
  };

  const settingOf = <S extends FrameSetting>(entry: Concert, settings: Readonly<Record<string, S>>): { name: string; setting: S } => {
    const name = entry.data.heroImg;
    const setting = name === undefined ? undefined : settings[name];
    if (!name || !setting) {
      throw new Error(`[foundationProgrammes] "${entry.id}" opens on "${name ?? "no heroImg"}", which is not set for its side of the act.`);
    }
    return { name, setting };
  };

  /** `listed`: the gallery's frame the facts come from, where it has to be there. */
  const frameOf = (entry: Concert, name: string, listed: string | undefined, evenings: readonly Performance[]): FrameView => {
    const source = listed ?? name;
    const shot = entry.data.gallery.find((frame) => frame.img === source);
    if (listed && !shot) {
      throw new Error(`[foundationProgrammes] "${listed}", shown or cut for "${name}", is not in the gallery of "${entry.id}".`);
    }
    if (!shot) return bleedPair(name);
    const evening = evenings.find((p) => p.date === (shot.date ?? entry.data.date));
    if (shot.moment === "rehearsal" || !evening) {
      throw new Error(`[foundationProgrammes] "${source}" is no concert frame of an evening of "${entry.id}" in the register.`);
    }
    return { ...bleedPair(name), caption: registerCaption(shot, evenings.length > 1 ? evening : undefined, lang) };
  };

  const byId = new Map(concerts.map((entry) => [entry.id, entry]));
  const evenings = new Map<string, Performance[]>();
  for (const p of record.performances) {
    const list = evenings.get(p.concertId);
    if (list) list.push(p);
    else evenings.set(p.concertId, [p]);
  }

  const before: StripView[] = [];
  const after: (ProgrammeView | LiturgyView)[] = [];
  for (const [id, sung] of evenings) {
    const entry = byId.get(id);
    const head = sung[0];
    if (!entry || !head) throw new Error(`[foundationProgrammes] the register's "${id}" is not in the corpus.`);
    // A programme is placed by its first evening.
    const early = head.date < FOUNDATION.foundedOn;
    if (head.liturgy) {
      if (early || sung.length !== 1) {
        throw new Error(`[foundationProgrammes] the liturgy "${id}" needs one evening, after the act: the strips before it hold programmes.`);
      }
      const image = entry.data.about?.img;
      after.push({ kind: "liturgy", id, title: head.title, evening: lineOf(head), ...(image ? { image: photo(image) } : {}) });
      continue;
    }
    const programme = { id, title: head.title, ...(head.href ? { href: head.href } : {}), evenings: sung.map(lineOf) };
    if (early) {
      const { name, setting } = settingOf(entry, STRIPS);
      const { shows, cutFrom, ground, veil = 0, at } = setting;
      const frame = frameOf(entry, shows ?? name, shows ?? cutFrom, sung);
      before.push({ ...programme, frame: { ...frame, ground, veil, at, opensPage: !shows } });
      continue;
    }
    const { name, setting } = settingOf(entry, SPREADS);
    const verse = verseOf(entry);
    after.push({
      ...programme,
      kind: "programme",
      ...(verse ? { verse } : {}),
      composers: composersOf(entry),
      frame: { ...frameOf(entry, name, setting.cutFrom, sung), position: setting.position },
    });
  }
  return { before, after };
}
