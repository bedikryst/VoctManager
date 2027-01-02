/**
 * @file foundationProgrammes.ts
 * @description The register of /fundacja as the page shows it: every programme once, with the
 *  evenings it was sung on and the photograph it is seen by, split at the foundation's act; one sung
 *  after it also with its verse, its composers and whether entry was free. Dates, places, press and
 *  the event an evening belonged to come from lib/foundationRecord; this module adds what the corpus
 *  says about the programme itself, and words the event.
 *  Spec: docs/specs/web-foundation-build-2026-12.md § 12, § 14.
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
 *  entry of the frame, or of the frame it was cut from. A frame shown in SPREADS is in no gallery:
 *  the evening it was taken on is set there, from the note beside it in concerts.yaml.
 * @module lib/foundationProgrammes
 */
import type { CollectionEntry } from "astro:content";
import type { ImageMetadata } from "astro";

import { FOUNDATION } from "../data/foundation";
import type { Locale } from "../i18n/config";
import { KONCERTY_CHROME } from "../i18n/content/koncerty";
import { concertKey, overlayValue } from "./copyOverlay";
import { registerCaption, romanDate, type FrameCaption } from "./foundationFrames";
import type { EveningFrame, FoundationRecord, Performance, PressLink } from "./foundationRecord";
import { frameCredit } from "./photoCredit";
import { bleedPair } from "./photos";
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
interface SpreadSetting {
  /** `object-position` of the cover crop. */
  readonly position: string;
  /** ISO date of the evening the photograph was taken on, and its concert's recording made on. */
  readonly takenOn: string;
}

const SPREADS: Readonly<Record<string, SpreadSetting>> = {
  "kd-stworzenie-hero": { position: "50% 60%", takenOn: "2026-10-11" },
};

export interface EveningLine {
  readonly iso: string;
  /** "20 I 2024". */
  readonly date: string;
  /** The town and the building. */
  readonly place: string;
  /** At whose event the evening was sung: the festival or series by name, linked to its own site,
      with the page's words on either side. */
  readonly event?: { readonly before: string; readonly name: string; readonly after: string; readonly href: string };
  /** "Wstęp wolny", on a concert sung after the act. */
  readonly admission?: string;
  readonly partner?: string;
  readonly press: readonly PressLink[];
}

/** The verse a programme was built on, in the reader's language, and where it comes from. */
export interface Verse {
  readonly text: string;
  readonly source?: string;
}

interface FramePair {
  readonly desktop: ImageMetadata;
  readonly mobile: ImageMetadata;
}

interface FrameView extends FramePair {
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
  /** `evening`: the town and the day the photograph was taken, and its credit: an opening frame
      stands outside the gallery, so the ensemble's archive is its hand. */
  readonly frame: FramePair & { readonly position: string; readonly evening: string };
}

/** A sung Mass: shown in type under its date, never a programme and never counted. */
export interface LiturgyView {
  readonly kind: "liturgy";
  readonly id: string;
  readonly title: string;
  readonly evening: EveningLine;
  /** What the Mass was and what the ensemble sang in it. */
  readonly occasion?: string;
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
  /** The last concert of a festival, and a concert of a series: `{name}`. */
  readonly finale: string;
  readonly series: string;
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
  const eventOf = ({ name, href, kind, finale }: EveningFrame): NonNullable<EveningLine["event"]> => {
    // An evening inside a festival, with no place in it on record, is the house's chip, all of it the link.
    if (kind === "festival" && !finale) return { before: "", name: fill(KONCERTY_CHROME[lang].festivalChip, { name }), after: "", href };
    const template = kind === "series" ? words.series : words.finale;
    const [before, after, ...more] = template.split("{name}");
    if (before === undefined || after === undefined || more.length > 0) {
      throw new Error(`[foundationProgrammes] "${template}" (${lang}) must carry {name} exactly once.`);
    }
    return { before, name: kind === "series" ? name : fill(words.quotation, { text: name }), after, href };
  };

  // A building keeps its Polish name in every locale, so it takes the Polish bindings in every
  // locale: "św." stays with its saint on the English and the French page too.
  const lineOf = (p: Performance): EveningLine => ({
    iso: p.date,
    date: romanDate(p.date),
    place: nbsp([p.town, p.place].filter(Boolean).join(", ")),
    ...(p.frame ? { event: eventOf(p.frame) } : {}),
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

  const settingOf = <S>(entry: Concert, settings: Readonly<Record<string, S>>): { name: string; setting: S } => {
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
      const occasion = overlayValue(concertKey(id, "occasion"), lang) ?? entry.data.occasion;
      after.push({ kind: "liturgy", id, title: head.title, evening: lineOf(head), ...(occasion ? { occasion } : {}) });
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
    const taken = sung.find((p) => p.date === setting.takenOn);
    if (!taken) throw new Error(`[foundationProgrammes] "${name}" is set to ${setting.takenOn}, and "${id}" was not sung then.`);
    const verse = verseOf(entry);
    after.push({
      ...programme,
      kind: "programme",
      evenings: sung.map((p) => ({ ...lineOf(p), ...(p.free ? { admission: KONCERTY_CHROME[lang].freeAdmission } : {}) })),
      ...(verse ? { verse } : {}),
      composers: composersOf(entry),
      frame: { ...bleedPair(name), position: setting.position, evening: `${taken.town}, ${romanDate(taken.date)}, ${unbroken(frameCredit({}, lang))}` },
    });
  }
  return { before, after };
}
