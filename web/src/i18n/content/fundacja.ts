/**
 * @file fundacja.ts
 * @description Everything about /fundacja except its words: the shape its Polish prose must have
 *  (zod, `.strict()`), the copy desk's key contract over that prose, and the page's chrome in all
 *  three locales. Same division as `kontakt.ts`: prose in `src/content/pages/fundacja.yaml` with
 *  per-field overlays, chrome here where a `Record<Locale, …>` makes the compiler demand every
 *  locale. /mecenat reads the board functions' words from here.
 *
 *  THIS FILE IS IMPORTED BY NODE, not only by Vite: the desk's extractor reads the contract below
 *  straight from here. Keep it free of `?raw`, `astro:assets` and anything only a bundler resolves.
 *
 *  Chrome carries no typography — `lib/typo.ts` gives each locale its own at build.
 * @module i18n/content/fundacja
 */

import { z } from "astro/zod";

import type { Locale } from "../config";
import type { CopyEntry, PageCopySpec } from "./copySpec";

// ── The prose, as a shape ─────────────────────────────────────────────────────────────────────

const foundationCopySchema = z
  .object({
    meta: z.object({ title: z.string(), description: z.string() }).strict(),
    opening: z.object({ listen: z.string() }).strict(),
    purpose: z.object({ sentence: z.string(), concerts: z.string(), entry: z.string() }).strict(),
    cycle: z
      .object({
        registerLabel: z.string(),
        actRow: z.string(),
        actQuote: z.string(),
        actQuoteSource: z.string(),
        actAimsSource: z.string(),
        onward: z.string(),
        listen: z.string(),
        moreComposers: z.string(),
        liturgy: z.string(),
        finale: z.string(),
        series: z.string(),
        press: z.string(),
        allLink: z.string(),
        filmCaption: z.string(),
      })
      .strict(),
    invitation: z.object({ h2: z.string(), hostsLabel: z.string(), bookingSubject: z.string() }).strict(),
    board: z
      .object({
        h2: z.string(),
        president: z.string(),
        vicePresident: z.string(),
        aboutLink: z.string(),
      })
      .strict(),
    registry: z
      .object({
        h2: z.string(),
        name: z.string(),
        seat: z.string(),
        founded: z.string(),
        registered: z.string(),
        supervisionLabel: z.string(),
        supervision: z.string(),
        representationLabel: z.string(),
        representation: z.string(),
        residentLabel: z.string(),
        goalsLabel: z.string(),
        goals: z.array(z.object({ id: z.string(), text: z.string() }).strict()).min(1),
        legalNote: z.string(),
        documentsLabel: z.string(),
        statuteLink: z.string(),
        privacyLink: z.string(),
        termsLink: z.string(),
        pressLink: z.string(),
        reports: z.string(),
        contactLabel: z.string(),
      })
      .strict(),
  })
  .strict();

export type FoundationCopy = z.infer<typeof foundationCopySchema>;

// ── The desk contract ─────────────────────────────────────────────────────────────────────────

/** DECLARATION ORDER IS READING ORDER — the desk renders the page hero to coda from this list. */
const FOUNDATION_CONTRACT: readonly CopyEntry[] = [
  // ── Metadane ──────────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "meta.title",
    label: "Metadane · tytuł strony",
    note: "Read in a search result and a browser tab. Keep both names: the foundation first, the ensemble after.",
  },
  {
    kind: "field",
    path: "meta.description",
    label: "Metadane · opis strony",
    note: "Read under the title in a search result and a shared link: what the page holds.",
  },

  // ── Otwarcie ──────────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "opening.listen",
    label: "Otwarcie · przycisk filmu",
    note: "The one button of the opening, under the foundation's name: it starts the film of a concert, with sound, and the film's length follows it. An invitation to hear the ensemble, two or three words, no full stop.",
  },

  {
    kind: "field",
    path: "purpose.sentence",
    label: "Otwarcie · po co powstała fundacja",
    note: "The rest of the sentence that the foundation's name, set large right over it, begins: VoctFoundation … So it opens with the verb, in lower case, and ends with a full stop. It names VoctEnsemble once, with words on both sides; the name is a link. Each side is set on one line, so each stays under about twenty characters. The ensemble is older than the foundation: it goes on singing, the foundation never founded, runs or looks after it.",
  },
  {
    kind: "field",
    path: "purpose.concerts",
    label: "Otwarcie · od kiedy zespół koncertuje",
    note: "Small, under the sentence. Its subject is the ensemble, said outright, or the year would read as the foundation's. `{since}` is the year of the first concert.",
  },
  {
    kind: "field",
    path: "purpose.entry",
    label: "Otwarcie · wstęp wolny",
    note: "Follows at once, on the same line where there is room. What the foundation wants, in the words the site uses for free entry. A wish, not a promise and not a count.",
  },

  // ── Cykl ──────────────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "cycle.registerLabel",
    label: "Cykl · nagłówek dla czytnika ekranu",
    note: "The heading of the concerts and of the foundation's act, which stands between them. Read by a screen reader and never printed: to the eye the first concert's window says it.",
  },
  {
    kind: "field",
    path: "cycle.actRow",
    label: "Cykl · rejestr, ustanowienie fundacji",
    note: "The heading over the statute's sentence, between the concerts sung before the foundation and those sung since. Its date is printed beside it.",
  },
  {
    kind: "field",
    path: "cycle.actQuote",
    label: "Cykl · rejestr, zdanie statutu",
    note: "Large, under the act's name, in the locale's quotation marks (the page adds them). The statute's § 5 ust. 1, word for word. \"Sfera zadań publicznych\" is the public benefit act's term, so it keeps its established translation. Translate as a legal text, faithfully.",
  },
  {
    kind: "field",
    path: "cycle.actQuoteSource",
    label: "Cykl · rejestr, źródło zdania",
    note: "The citation under the quotation, no full stop.",
  },
  {
    kind: "field",
    path: "registry.goalsLabel",
    label: "Cykl · cele statutowe, wstęp",
    note: "The statute's own lead-in to its list of aims, colon included; the aims continue it. It stands right under the act.",
  },
  {
    kind: "list",
    path: "registry.goals",
    keyBy: "id",
    label: "Cel statutowy",
    note: "One aim of the statute's § 5 ust. 2, word for word: a grant officer checks a task against these words. Each continues the lead-in, so it starts in lower case and takes no full stop. The page letters them a–g, as the statute does. Translate as a legal text, faithfully.",
    fields: [{ path: "text", label: "treść" }],
  },
  {
    kind: "field",
    path: "cycle.actAimsSource",
    label: "Cykl · cele statutowe, źródło",
    note: "The citation beside the aims, set like the quotation's own. No full stop.",
  },
  {
    kind: "field",
    path: "cycle.onward",
    label: "Cykl · po ustanowieniu, zdanie",
    note: "Large, over everything sung since the act. It answers the opening's sentence (the foundation was established so that the ensemble goes on singing), so it repeats that sentence's own verb. \"With the foundation\" and no more: some of these evenings had another organiser. A plain sentence with a full stop, two lines at most.",
  },
  {
    kind: "field",
    path: "cycle.listen",
    label: "Cykl · przycisk nagrania",
    note: "The button on a programme's photograph: it plays selected passages of the concert's recording, and the recording's length follows it. Two or three words, no full stop.",
  },
  {
    kind: "field",
    path: "cycle.moreComposers",
    label: "Cykl · rejestr, kompozytorzy",
    note: "A programme's first composers and the rest unnamed. `{names}` is their list, separated by commas. Keep the slot.",
  },
  { kind: "field", path: "cycle.liturgy", label: "Cykl · rejestr, liturgia", note: "Follows a sung Mass's date after a comma (\"16 V 2026, liturgia\"), so lower case." },
  {
    kind: "field",
    path: "cycle.finale",
    label: "Cykl · koncert zamykający festiwal",
    note: "Under a concert's date and place: it closed somebody else's festival. `{name}` is the festival's Polish name, linked and already in quotation marks. Keep the slot; no full stop.",
  },
  {
    kind: "field",
    path: "cycle.series",
    label: "Cykl · koncert w cyklu innego organizatora",
    note: "Under a concert's date and place: it belonged to somebody else's concert series, never a festival. `{name}` is the series' Polish name, linked, with no quotation marks. Keep the slot; no full stop.",
  },
  {
    kind: "field",
    path: "cycle.press",
    label: "Cykl · rejestr, relacje",
    note: "Leads the line of outlets under an evening (articles, a broadcast, a photo report), with its colon. The outlets' names follow untranslated.",
  },
  { kind: "field", path: "cycle.allLink", label: "Cykl · odnośnik do koncertów", note: "Closes the list of concerts." },
  {
    kind: "field",
    path: "cycle.filmCaption",
    label: "Cykl · podpis filmu",
    note: "Opens the caption over the foot of the playing film, which shows selected excerpts and not the whole concert. `{title}` is the programme's title; the building, the town and the date follow it after a comma, so no full stop. Keep the slot.",
  },

  // ── Zaproszenie ───────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "invitation.h2",
    label: "Zaproszenie · nazwa",
    note: "The head is the act, addressed to a festival, a parish or an institution; the booking address stands under it, across the page. Also this part's name in the bar at the page's top, so two or three words.",
  },
  {
    kind: "field",
    path: "invitation.hostsLabel",
    label: "Zaproszenie · nad listą miejsc",
    note: "A label over the buildings the cycle was sung in (from the register): they hosted the ensemble. Short, no sentence.",
  },
  { kind: "field", path: "invitation.bookingSubject", label: "Zaproszenie · temat wiadomości" },

  // ── Zarząd ────────────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "board.h2", label: "Zarząd · nagłówek" },
  { kind: "field", path: "board.president", label: "Zarząd · prezes", note: "The KRS function, lower case." },
  {
    kind: "field",
    path: "board.vicePresident",
    label: "Zarząd · wiceprezes",
    note: "One word printed under a woman's and a man's name alike. Where the language genders the person, name the office instead (FR « vice-présidence du conseil »).",
  },
  { kind: "field", path: "board.aboutLink", label: "Zarząd · odnośnik do /o-nas" },

  // ── Dane i dokumenty ──────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "registry.h2",
    label: "Dane · nagłówek",
    note: "Also this part's name in the bar at the page's top, so three words at most.",
  },
  { kind: "field", path: "registry.name", label: "Dane · nazwa" },
  { kind: "field", path: "registry.seat", label: "Dane · siedziba" },
  { kind: "field", path: "registry.founded", label: "Dane · data ustanowienia" },
  {
    kind: "field",
    path: "registry.registered",
    label: "Dane · data wpisu do KRS",
    note: "Labels the KRS entry's date, under the act's. Grant forms ask for this one as the date of registration, so the label names the register.",
  },
  { kind: "field", path: "registry.supervisionLabel", label: "Dane · nadzór, etykieta" },
  {
    kind: "field",
    path: "registry.supervision",
    label: "Dane · nadzór",
    note: "Both supervising bodies the KRS names, as a register value: no full stop. The Prezydent Miasta is the city's mayor.",
  },
  {
    kind: "field",
    path: "registry.representationLabel",
    label: "Dane · sposób reprezentacji, etykieta",
    note: "The KRS's own name for the entry: who may sign for the foundation.",
  },
  {
    kind: "field",
    path: "registry.representation",
    label: "Dane · sposób reprezentacji",
    note: "The statute's § 13 ust. 2, as a register value: lower case, no full stop. Both modes stay; keep the citation's numbers.",
  },
  {
    kind: "field",
    path: "registry.residentLabel",
    label: "Dane · zespół-rezydent, etykieta",
    note: "The statute's term (§ 6 ust. 3), the label over the ensemble's name among the foundation's details.",
  },
  {
    kind: "field",
    path: "registry.legalNote",
    label: "Dane · nota prawna",
    note: "The non-distribution clause, the statute's § 24 ust. 2–3 word for word, with the citation at its end. /kontakt states the same fact in one clause; this is the full form. Translate as a legal text, faithfully.",
  },
  { kind: "field", path: "registry.documentsLabel", label: "Dokumenty · etykieta" },
  { kind: "field", path: "registry.statuteLink", label: "Dokumenty · statut" },
  { kind: "field", path: "registry.privacyLink", label: "Dokumenty · polityka prywatności" },
  { kind: "field", path: "registry.termsLink", label: "Dokumenty · regulamin darowizn" },
  { kind: "field", path: "registry.pressLink", label: "Dokumenty · materiały dla mediów" },
  {
    kind: "field",
    path: "registry.reports",
    label: "Dokumenty · sprawozdania",
    note: "Why there is no report yet, and when the first will exist: a fact of the accounting calendar, never a promise of where it will be published. `{year}` and `{approvalYear}` are computed. Keep both slots.",
  },
  {
    kind: "field",
    path: "registry.contactLabel",
    label: "Dane · kontakt, etykieta",
    note: "Labels the foundation's address in the list of its details, like the labels over it: no colon.",
  },
];

/** Everything else in `fundacja.yaml`, with the reason it is not text a reader is meant to read. */
const FOUNDATION_NOT_COPY: Readonly<Record<string, string>> = {
  "registry.goals[].id": "identity — it is this goal's key part",
};

/** What `lib/pageCopy` needs to read this page, and the extractor to key it. */
export const FUNDACJA_PAGE: PageCopySpec<FoundationCopy> = {
  id: "fundacja",
  label: "Fundacja",
  schema: foundationCopySchema,
  contract: FOUNDATION_CONTRACT,
  notCopy: FOUNDATION_NOT_COPY,
};

// ── The chrome ────────────────────────────────────────────────────────────────────────────────

export interface FoundationChrome {
  /** The legal form, the first word of the registry line under the opening's name: the register's
      name is "Fundacja VoctFoundation", and the line completes the display name with it. */
  readonly legalForm: string;
  /** The locale's quotation marks round quoted words; `{text}` is the words. */
  readonly quotation: string;
  /** The same round a whole sentence, with its full stop where the locale sets it: Polish after the
      closing mark, English and French before it. `{text}` is the sentence without its stop. */
  readonly quotedSentence: string;
  /** The cycle's name as /mecenat's headline writes it, which no line break may split. */
  readonly cycleName: string;
  /** A register datum on one line, with the locale's colon: `{label}`, then `{value}`. */
  readonly datum: string;
  /** The bar's words for the page's parts: the board's, which its heading asks as a question, and
      the short forms of the two longer names, for a phone, where the four share one line. */
  readonly bar: { readonly board: string; readonly invitationShort: string; readonly registryShort: string };
  /** Landmark names — they name the section rather than repeat its heading. */
  readonly contentsAria: string;
  readonly filmAria: string;
  /** The copy-to-clipboard affordance, resting and flashed. */
  readonly copy: string;
  readonly copied: string;
  /** The opening's button while the film plays; it keeps its place, so the word is a pause. */
  readonly pause: string;
  /** Accessible name of a copy button. `{what}` is the field's own label, already localized. */
  readonly copyAria: string;
}

export const FOUNDATION_CHROME: Record<Locale, FoundationChrome> = {
  pl: {
    legalForm: "Fundacja",
    quotation: "„{text}”",
    quotedSentence: "„{text}”.",
    cycleName: "Koncerty Duchowe",
    datum: "{label}: {value}",
    bar: { board: "Zarząd", invitationShort: "Zaproszenie", registryShort: "Dane" },
    contentsAria: "Na tej stronie",
    filmAria: "Film z koncertu",
    copy: "Kopiuj",
    copied: "Skopiowano",
    copyAria: "Skopiuj: {what}",
    pause: "Zatrzymaj",
  },
  en: {
    legalForm: "Foundation",
    quotation: "“{text}”",
    quotedSentence: "“{text}.”",
    cycleName: "Spiritual Concerts",
    datum: "{label}: {value}",
    bar: { board: "Board", invitationShort: "Invitation", registryShort: "Details" },
    contentsAria: "On this page",
    filmAria: "Film of a concert",
    copy: "Copy",
    copied: "Copied",
    copyAria: "Copy: {what}",
    pause: "Pause",
  },
  fr: {
    legalForm: "Fondation",
    quotation: "« {text} »",
    quotedSentence: "« {text}. »",
    cycleName: "Concerts Spirituels",
    datum: "{label} : {value}",
    bar: { board: "Conseil", invitationShort: "Invitation", registryShort: "Documents" },
    contentsAria: "Sur cette page",
    filmAria: "Film d'un concert",
    copy: "Copier",
    copied: "Copié",
    copyAria: "Copier : {what}",
    pause: "Pause",
  },
};
