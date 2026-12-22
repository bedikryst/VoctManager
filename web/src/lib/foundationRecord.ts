/**
 * @file foundationRecord.ts
 * @description What /fundacja says about the cycle, computed from the concert corpus at build: every
 *  performance sung so far in the order it was sung, with the sheet that announced it (the
 *  register and its posters), and the counts a page may set in prose. Nothing here holds a figure
 *  or a name typed by hand.
 *
 *  A PERFORMANCE IS ONE EVENING IN ONE PLACE. A programme sung in three towns is three rows; a row
 *  with `dates` is read from them (its own `date` is `dates[0]` by the schema's rule), a row
 *  without from its own `date` and `venue`. The town is the venue's tail, the rule the schema
 *  enforces and the landing reads; the place is its head, the building's name, so a street
 *  address between the two never reaches the page. An evening still ahead at the build is not on
 *  the record yet.
 *
 *  THE LITURGY IS SHOWN, NEVER COUNTED. A sung Mass (`variant: liturgy`) stands in the register,
 *  marked, and stays out of every count, as on the landing. Other rows outside the cycle (a private
 *  office) are not the foundation's to print and are skipped.
 *
 *  COVERAGE BELONGS TO ONE EVENING. A concert link that names an `outlet` is somebody else's
 *  account of an evening (an article, a broadcast, a photo report) and is printed under that
 *  evening; on a concert sung more than once its `on` date says which, and a missing or unmatched
 *  date fails the build rather than file the article under the wrong town.
 *
 *  THE FRAME BELONGS TO ONE EVENING TOO. The festival or series an evening was sung within and its
 *  credited partner are read as the concert page reads them: an evening's own, and the concert's
 *  fields for the evening the concert's row documents.
 *
 *  THE HEADLINE SAYS FREE. /mecenat states that the foundation's concerts are free to enter, so a
 *  cycle performance from the foundation's act on that is not recorded as free fails the build:
 *  the sentence must be rewritten before the page can say something false.
 * @module lib/foundationRecord
 */
import type { CollectionEntry } from "astro:content";

import { FOUNDATION } from "../data/foundation";
import { localizePath, type Locale } from "../i18n/config";
import { isEveningAhead } from "./calendar";
import { concertKey, overlayValue } from "./copyOverlay";

type Concert = CollectionEntry<"concerts">;

export interface Performance {
  readonly concertId: string;
  /** ISO date of the evening. */
  readonly date: string;
  /** The programme's title in this locale. */
  readonly title: string;
  /** The programme was sung before this evening: the register leaves its title cell empty. */
  readonly repeat: boolean;
  readonly town: string;
  /** The building the evening was sung in, where the venue names one before its town. */
  readonly place?: string;
  /** A sung liturgy, shown in the register and kept out of every count. */
  readonly liturgy: boolean;
  /** Sung after the foundation's act, so organised by the foundation. */
  readonly foundation: boolean;
  /** The evening's own sheet: the programme's poster on its first evening, a repeat's own one. */
  readonly poster?: string;
  /** The concert's page in this locale, where it has one. */
  readonly href?: string;
  /** The festival or series the evening was sung within, by its own name. */
  readonly frame?: EveningFrame;
  /** The partner credited for the evening, in this locale ("Partner: Miasto Poznań"). */
  readonly partner?: string;
  /** Somebody else's coverage of this evening, in the corpus's order. */
  readonly press: readonly PressLink[];
}

export interface EveningFrame {
  /** The same in every locale. */
  readonly name: string;
  readonly href: string;
  readonly kind: "festival" | "series";
}

export interface PressLink {
  /** The masthead or channel, as it names itself; the same in every locale. */
  readonly outlet: string;
  readonly href: string;
}

export interface FoundationRecord {
  /** Every performance on the record, oldest first. */
  readonly performances: readonly Performance[];
  /** Cycle programmes with at least one evening sung. */
  readonly programmes: number;
  /** Cycle evenings sung. */
  readonly concerts: number;
  /** Cycle evenings sung with free entry, as the corpus records each evening's admission. */
  readonly freeConcerts: number;
  /** Towns the cycle has been sung in, in the order it first reached them. */
  readonly towns: readonly string[];
  /** Year of the first evening. */
  readonly since: string;
}

const townOf = (venue: string | undefined): string => venue?.split(",").at(-1)?.trim() ?? "";
const placeOf = (venue: string | undefined): string | undefined => {
  const parts = venue?.split(",").map((part) => part.trim()) ?? [];
  return parts.length > 1 && parts[0] ? parts[0] : undefined;
};

export function foundationRecord(concerts: readonly Concert[], lang: Locale, now: Date = new Date()): FoundationRecord {
  const hrefConcerts = localizePath("/koncerty", lang);
  const rows = concerts.filter((entry) => entry.data.cycle || entry.data.variant === "liturgy");

  const evenings = rows.flatMap((entry) => {
    const c = entry.data;
    const own = c.dates.length > 0
      ? c.dates.map((d) => ({ date: d.date, time: d.time, endTime: d.endTime, venue: d.venue, admission: d.admission ?? c.admission, poster: d.poster, festival: d.festival, funding: d.funding }))
      : c.date
        ? [{ date: c.date, time: c.time, endTime: c.endTime, venue: c.venue, admission: c.admission, poster: undefined, festival: undefined, funding: undefined }]
        : [];
    return own
      .filter((evening) => !isEveningAhead(evening, now))
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((evening, i) => ({ entry, evening, first: i === 0 }));
  });
  evenings.sort((a, b) => a.evening.date.localeCompare(b.evening.date));

  // Every piece of coverage is resolved to the evening it is about before anything is printed:
  // against all of the concert's evenings, so a link dated to one still ahead is not an error.
  for (const entry of rows) {
    const c = entry.data;
    const dates = c.dates.length > 0 ? c.dates.map((d) => d.date) : c.date ? [c.date] : [];
    for (const link of c.links.filter((l) => l.outlet)) {
      if (!link.on && dates.length > 1) {
        throw new Error(`[foundationRecord] ${entry.id}: the "${link.outlet}" link needs \`on\`, the date of the evening it covers.`);
      }
      if (link.on && !dates.includes(link.on)) {
        throw new Error(`[foundationRecord] ${entry.id}: the "${link.outlet}" link is dated ${link.on}, which is none of the concert's evenings.`);
      }
    }
  }
  const pressOn = (entry: Concert, date: string): PressLink[] =>
    entry.data.links.flatMap((link) =>
      link.outlet && (link.on ?? date) === date ? [{ outlet: link.outlet, href: link.href }] : [],
    );

  const performances: Performance[] = evenings.map(({ entry, evening, first }) => {
    const c = entry.data;
    const poster = first ? (evening.poster ?? c.poster) : evening.poster;
    const place = placeOf(evening.venue);
    const documented = evening.date === c.date;
    const festival = evening.festival ?? (documented ? c.festival : undefined);
    const partner = evening.funding
      ? (overlayValue(concertKey(entry.id, `dates.${evening.date}.funding`), lang) ?? evening.funding)
      : documented && c.funding
        ? (overlayValue(concertKey(entry.id, "funding"), lang) ?? c.funding)
        : undefined;
    return {
      concertId: entry.id,
      date: evening.date,
      title: overlayValue(concertKey(entry.id, "title"), lang) ?? c.title,
      repeat: !first,
      town: townOf(evening.venue),
      ...(place ? { place } : {}),
      liturgy: !c.cycle,
      foundation: evening.date >= FOUNDATION.foundedOn,
      ...(poster ? { poster } : {}),
      ...(c.hasPage ? { href: `${hrefConcerts}/${entry.id}` } : {}),
      ...(festival ? { frame: { name: festival.name, href: festival.url, kind: festival.kind } } : {}),
      ...(partner ? { partner } : {}),
      press: pressOn(entry, evening.date),
    };
  });

  const cycleEvenings = evenings.filter(({ entry }) => entry.data.cycle);
  const unfree = cycleEvenings.find(({ evening }) => evening.date >= FOUNDATION.foundedOn && evening.admission !== "free");
  if (unfree) {
    throw new Error(
      `[foundationRecord] ${unfree.entry.id} on ${unfree.evening.date} is the foundation's and is not recorded as free; /mecenat's headline says it is. Rewrite the headline or the record.`,
    );
  }
  const since = cycleEvenings[0]?.evening.date.slice(0, 4);
  if (!since) throw new Error("[foundationRecord] the corpus holds no sung cycle evening.");

  return {
    performances,
    programmes: new Set(cycleEvenings.map(({ entry }) => entry.id)).size,
    concerts: cycleEvenings.length,
    freeConcerts: cycleEvenings.filter(({ evening }) => evening.admission === "free").length,
    towns: [...new Set(cycleEvenings.map(({ evening }) => townOf(evening.venue)).filter(Boolean))],
    since,
  };
}

/**
 * Fails the build when a count would need a different Polish form than the sentence around it was
 * written in ("dwa programy" but "pięć programów"). Polish is the source; the other locales' copy
 * is written against the same number by the desk.
 */
export function assertPolishForm(count: number, form: "one" | "few" | "many", where: string): void {
  const actual = new Intl.PluralRules("pl-PL").select(count);
  if (actual !== form) {
    throw new Error(
      `[foundationRecord] ${where}: ${count} takes the Polish "${actual}" form, but the copy is written in the "${form}" form. Rewrite the sentence for this number.`,
    );
  }
}
