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
    hero: z
      .object({
        title: z.string(),
        line: z.string(),
        admission: z.string(),
        quote: z.string(),
        quoteSource: z.string(),
        registryLink: z.string(),
      })
      .strict(),
    listen: z.object({ concert: z.string() }).strict(),
    cycle: z
      .object({
        h2: z.string(),
        registerLabel: z.string(),
        actRow: z.string(),
        liturgy: z.string(),
        press: z.string(),
        allLink: z.string(),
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
        socialLead: z.string(),
        contactLead: z.string(),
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
  { kind: "field", path: "meta.description", label: "Metadane · opis strony" },

  // ── Otwarcie ──────────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "hero.title",
    label: "Otwarcie · tytuł",
    note: "The page's title, beside the ensemble singing to its listeners: the foundation is the legal base of the ensemble. Read first by whoever checks the foundation (a grant officer, a parish, a journalist), so it states the tie and nothing more. Never say the foundation runs the ensemble: the statute says it may.",
  },
  {
    kind: "field",
    path: "hero.line",
    label: "Otwarcie · dwie daty",
    note: "One sentence under the title setting two dates side by side: since when the ensemble has sung the cycle, and when the foundation was established. `{since}` (a month and year) and `{founded}` (a full date) are set by the page in the reader's language; keep both. \"Established\", never \"has existed since\".",
  },
  {
    kind: "field",
    path: "hero.admission",
    label: "Otwarcie · wstęp wolny",
    note: "Follows the two dates in the same paragraph: at how many of the cycle's concerts entry was free. It answers the question a grant officer weighs and the KRS cannot show, whether the public could come in. `{free}` and `{concerts}` are counted from the register at build (the liturgy is never counted); keep both, and use the term the concert pages print for free entry.",
  },
  {
    kind: "field",
    path: "hero.quote",
    label: "Otwarcie · statut o zespole-rezydencie",
    note: "The statute's § 6 ust. 3, first sentence, quoted under the two dates: why the foundation carries a resident ensemble. Polish is the statute's own text and is never reworded. Translate it as a legal text, faithfully and whole; no quotation marks, the page sets it as a block quotation.",
  },
  {
    kind: "field",
    path: "hero.quoteSource",
    label: "Otwarcie · źródło cytatu",
    note: "Cites the statute under the quotation; keep the paragraph and section numbers.",
  },
  {
    kind: "field",
    path: "hero.registryLink",
    label: "Otwarcie · odnośnik do danych rejestrowych",
    note: "A quiet link beside the statute's, to the registry rows lower on the page. A noun phrase, no verb.",
  },

  // ── Cykl ──────────────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "cycle.h2",
    label: "Cykl · nagłówek",
    note: "Heads the contents: the programmes' titles with their years follow it. `{since}` is the year of the first concert.",
  },
  {
    kind: "field",
    path: "cycle.registerLabel",
    label: "Cykl · rejestr, nazwa",
    note: "Not printed: a screen reader announces it as the register's name.",
  },
  {
    kind: "field",
    path: "cycle.actRow",
    label: "Cykl · rejestr, ustanowienie fundacji",
    note: "Stands on the rule across the register at the act's date.",
  },
  { kind: "field", path: "cycle.liturgy", label: "Cykl · rejestr, liturgia", note: "A mark beside a sung Mass, lower case." },
  {
    kind: "field",
    path: "cycle.press",
    label: "Cykl · rejestr, relacje",
    note: "Leads the line of outlets under an evening (articles, a broadcast, a photo report), with its colon. The outlets' names follow untranslated.",
  },
  { kind: "field", path: "cycle.allLink", label: "Cykl · odnośnik do koncertów" },

  // ── Zaproszenie ───────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "invitation.h2",
    label: "Zaproszenie · nazwa",
    note: "The head is the act, addressed to a festival, a parish or an institution; the booking address stands under it.",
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
  { kind: "field", path: "registry.h2", label: "Dane · nagłówek" },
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
  { kind: "field", path: "registry.supervision", label: "Dane · nadzór" },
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
    note: "The statute's term (§ 6 ust. 3), over the ensemble's name.",
  },
  {
    kind: "field",
    path: "registry.goalsLabel",
    label: "Dane · cele statutowe, wstęp",
    note: "The statute's own lead-in to its list of aims, colon included; the aims continue it.",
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
  { kind: "field", path: "registry.socialLead", label: "Dane · media społecznościowe" },
  { kind: "field", path: "registry.contactLead", label: "Dane · kontakt", note: "Followed by the foundation's address as a link." },
];

/** Everything else in `fundacja.yaml`, with the reason it is not text a reader is meant to read. */
const FOUNDATION_NOT_COPY: Readonly<Record<string, string>> = {
  "listen.concert": "identity — the corpus id of the concert whose excerpts the register plays",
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
  /** Landmark names — they name the section rather than repeat its heading. */
  readonly cycleAria: string;
  readonly boardAria: string;
  readonly registryAria: string;
  /** The copy-to-clipboard affordance, resting and flashed. */
  readonly copy: string;
  readonly copied: string;
  /** Accessible name of a copy button. `{what}` is the field's own label, already localized. */
  readonly copyAria: string;
  /** The excerpts player. `listen` / `listenPause` are the line it stands as under its evening in
      the register: its visible words, so also its accessible name. The bar's words name the
      occasion as a concert, since the concert page says "evening" and the recording here is of a
      13:30 concert; the rest is the concert chrome's. */
  readonly excerpts: {
    readonly listen: string;
    readonly listenPause: string;
    readonly play: string;
    readonly pause: string;
    readonly region: string;
  };
}

export const FOUNDATION_CHROME: Record<Locale, FoundationChrome> = {
  pl: {
    cycleAria: "Cykl Koncertów Duchowych",
    boardAria: "Zarząd fundacji",
    registryAria: "Dane i dokumenty fundacji",
    copy: "Kopiuj",
    copied: "Skopiowano",
    copyAria: "Skopiuj: {what}",
    excerpts: {
      listen: "Posłuchaj fragmentów",
      listenPause: "Wstrzymaj",
      play: "Odtwórz fragmenty koncertu",
      pause: "Wstrzymaj fragmenty koncertu",
      region: "Odtwarzacz fragmentów koncertu",
    },
  },
  en: {
    cycleAria: "The Spiritual Concerts cycle",
    boardAria: "The foundation's board",
    registryAria: "The foundation's details and documents",
    copy: "Copy",
    copied: "Copied",
    copyAria: "Copy: {what}",
    excerpts: {
      listen: "Listen to excerpts",
      listenPause: "Pause",
      play: "Play excerpts from the concert",
      pause: "Pause excerpts from the concert",
      region: "Excerpts player",
    },
  },
  fr: {
    cycleAria: "Le cycle des Concerts spirituels",
    boardAria: "Le conseil d'administration de la fondation",
    registryAria: "Coordonnées et documents de la fondation",
    copy: "Copier",
    copied: "Copié",
    copyAria: "Copier : {what}",
    excerpts: {
      listen: "Écouter des extraits",
      listenPause: "Pause",
      play: "Écouter les extraits du concert",
      pause: "Mettre en pause les extraits du concert",
      region: "Lecteur des extraits du concert",
    },
  },
};
