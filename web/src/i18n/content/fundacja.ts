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
        turn: z.string(),
        supportLink: z.string(),
      })
      .strict(),
    listen: z.object({ concert: z.string() }).strict(),
    cycle: z
      .object({
        h2: z.string(),
        registerLabel: z.string(),
        actRow: z.string(),
        actQuote: z.string(),
        actSource: z.string(),
        liturgy: z.string(),
        press: z.string(),
        allLink: z.string(),
      })
      .strict(),
    support: z
      .object({
        h2: z.string(),
        cost: z.string(),
        ask: z.string(),
        donation: z.object({ h3: z.string(), body: z.string(), oneOff: z.string() }).strict(),
        mecenat: z.object({ h3: z.string(), link: z.string() }).strict(),
        partnership: z
          .object({
            h3: z.string(),
            hostsLabel: z.string(),
            bookingSubject: z.string(),
            inKind: z.string(),
            mailLink: z.string(),
            mailSubject: z.string(),
          })
          .strict(),
      })
      .strict(),
    transfer: z
      .object({
        h3: z.string(),
        recipientLabel: z.string(),
        accountLabel: z.string(),
        eurLabel: z.string(),
        titleLabel: z.string(),
        bankLabel: z.string(),
        scope: z.string(),
        namesRule: z.string(),
        tax: z.string(),
      })
      .strict(),
    join: z
      .object({
        summary: z.string(),
        note: z.string(),
        supportConsentHtml: z.string(),
        successTitle: z.string(),
        successBody: z.string(),
      })
      .strict(),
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

const NO_AMOUNT = "No amount, rate, total or proportion: the board decided none is published.";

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
    note: "One sentence, the page's title, beside the church full of listeners: entry is free because donors pay. The sentence under it turns on its last word. Short enough for three lines at display size. Koncerty Duchowe is the cycle's name; translate it the way the rest of the site does.",
  },
  {
    kind: "field",
    path: "hero.turn",
    label: "Otwarcie · dotąd i następny koncert",
    note: "One sentence in one breath under the title: until now the donors were few, and the next concert comes about only once they are many. Its subject is the title's donors. Few and many answer each other, so keep the pair visible. No name, no amount, no date: no next concert is announced.",
  },
  { kind: "field", path: "hero.supportLink", label: "Otwarcie · odnośnik do wsparcia" },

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
  {
    kind: "field",
    path: "cycle.actQuote",
    label: "Cykl · rejestr, statut o zespole-rezydencie",
    note: "The statute's § 6 ust. 3, first sentence, quoted under the act's name: why the foundation carries a resident ensemble. Polish is the statute's own text and is never reworded. Translate it as a legal text, faithfully and whole; no quotation marks, the page sets it as a block quotation.",
  },
  {
    kind: "field",
    path: "cycle.actSource",
    label: "Cykl · rejestr, źródło cytatu",
    note: "Cites the statute under the quotation; keep the paragraph and section numbers.",
  },
  { kind: "field", path: "cycle.liturgy", label: "Cykl · rejestr, liturgia", note: "A mark beside a sung Mass, lower case." },
  {
    kind: "field",
    path: "cycle.press",
    label: "Cykl · rejestr, relacje",
    note: "Leads the line of outlets under an evening (articles, a broadcast, a photo report), with its colon. The outlets' names follow untranslated.",
  },
  { kind: "field", path: "cycle.allLink", label: "Cykl · odnośnik do koncertów" },

  // ── Wsparcie ──────────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "support.h2",
    label: "Wsparcie · nagłówek",
    note: "Stands in the margin right after the last concert of the register: the ask.",
  },
  {
    kind: "field",
    path: "support.cost",
    label: "Wsparcie · koszt",
    note: `One breath over a frame of singers at their scores: a concert is made at rehearsals, where the musicians put it together voice by voice, and the fees for that work cost the most. The only place either page states what a concert costs; /mecenat links here for it. ${NO_AMOUNT}`,
  },
  {
    kind: "field",
    path: "support.ask",
    label: "Wsparcie · prośba",
    note: "On its own line after the sentence above: the reader asked once, short, through the verb: start the next concert with us. \"Next\" answers the opening's next concert; no date.",
  },
  { kind: "field", path: "support.donation.h3", label: "Darowizna · nazwa" },
  {
    kind: "field",
    path: "support.donation.body",
    label: "Darowizna · akapit",
    note:
      "The standing order first: the transfer details it is set up from stand directly under it. " +
      "Keep {zrzutka} once: the page sets the link to the monthly card road (Zrzutka.pl) there.",
  },
  {
    kind: "field",
    path: "support.donation.oneOff",
    label: "Darowizna · jednorazowo",
    note: "Under the transfer details; the online form follows it.",
  },
  { kind: "field", path: "support.mecenat.h3", label: "Mecenat · nazwa" },
  {
    kind: "field",
    path: "support.mecenat.link",
    label: "Mecenat · odnośnik",
    note: "Beside the patron's portrait, name and address, with no sentence: the link names the question /mecenat answers, what a patron covers.",
  },
  {
    kind: "field",
    path: "support.partnership.h3",
    label: "Zaproszenie · nazwa",
    note: "The head is the act, addressed to a festival, a parish or an institution; the booking address stands under it.",
  },
  {
    kind: "field",
    path: "support.partnership.hostsLabel",
    label: "Zaproszenie · nad listą miejsc",
    note: "A label over the buildings the cycle was sung in (from the register): they hosted the ensemble. Short, no sentence.",
  },
  { kind: "field", path: "support.partnership.bookingSubject", label: "Zaproszenie · temat wiadomości" },
  {
    kind: "field",
    path: "support.partnership.inKind",
    label: "Wsparcie w naturze",
    note: "Support in kind in one breath: a span from the first thing a concert needs to the last, never a list of its needs. The link to write to the foundation follows it.",
  },
  { kind: "field", path: "support.partnership.mailLink", label: "Wsparcie w naturze · napisz" },
  {
    kind: "field",
    path: "support.partnership.mailSubject",
    label: "Wsparcie w naturze · temat wiadomości",
    note: "Prefilled into the reader's mail client. Only the foundation's name stays.",
  },

  // ── Przelew ───────────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "transfer.h3", label: "Przelew · nagłówek" },
  { kind: "field", path: "transfer.recipientLabel", label: "Przelew · odbiorca" },
  { kind: "field", path: "transfer.accountLabel", label: "Przelew · numer konta" },
  { kind: "field", path: "transfer.eurLabel", label: "Przelew · konto w euro" },
  {
    kind: "field",
    path: "transfer.titleLabel",
    label: "Przelew · etykieta tytułu",
    note: "The label only. The transfer title itself stays Polish in every locale — it is what the foundation books the money under.",
  },
  { kind: "field", path: "transfer.bankLabel", label: "Przelew · bank" },
  { kind: "field", path: "transfer.scope", label: "Przelew · przeznaczenie darowizn" },
  {
    kind: "field",
    path: "transfer.namesRule",
    label: "Przelew · zasada: nazwiska",
    note: "A standing rule of the foundation, stated plainly: donors' names are never published. Patrons are donors; /mecenat links here for it.",
  },
  {
    kind: "field",
    path: "transfer.tax",
    label: "Przelew · ulga podatkowa",
    note: "Polish tax law; translate, do not adapt. No article numbers. /mecenat links here for it.",
  },

  // ── Zgłoszenie ────────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "join.summary", label: "Zgłoszenie · rozwijany nagłówek" },
  { kind: "field", path: "join.note", label: "Zgłoszenie · akapit" },
  {
    kind: "field",
    path: "join.supportConsentHtml",
    label: "Zgłoszenie · klauzula zgody",
    note: "A consent clause: name the three data points and the purpose exactly. The link's path is localized at render.",
  },
  { kind: "field", path: "join.successTitle", label: "Zgłoszenie · potwierdzenie, tytuł" },
  { kind: "field", path: "join.successBody", label: "Zgłoszenie · potwierdzenie, treść" },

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
  "listen.concert": "identity — the corpus id of the concert whose excerpts the register plays and whose gallery the opening photograph comes from",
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

/** The interest form's labels and refusals — complete in every locale, or the page is broken for
    somebody. Prose around the form (its summary, the consent, the receipt) is copy. */
export interface PatronFormChrome {
  readonly firstName: string;
  readonly lastName: string;
  readonly email: string;
  readonly submit: string;
  readonly sending: string;
  readonly errorRequired: string;
  readonly errorEmail: string;
  readonly errorConsent: string;
  /** Followed by the foundation's address as a link. */
  readonly errorNetwork: string;
  readonly noscript: string;
}

export interface FoundationChrome {
  /** Landmark names — they name the section rather than repeat its heading. */
  readonly cycleAria: string;
  readonly supportAria: string;
  readonly transferAria: string;
  readonly boardAria: string;
  readonly registryAria: string;
  /** The copy-to-clipboard affordance, resting and flashed. */
  readonly copy: string;
  readonly copied: string;
  /** Accessible name of a copy button. `{what}` is the field's own label, already localized. */
  readonly copyAria: string;
  /** A rehearsal frame's caption: `{title}` is the programme's title, set in italic; the page
      adds the year. */
  readonly rehearsalOf: string;
  readonly form: PatronFormChrome;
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
    supportAria: "Wsparcie",
    transferAria: "Dane do przelewu",
    boardAria: "Zarząd fundacji",
    registryAria: "Dane i dokumenty fundacji",
    copy: "Kopiuj",
    copied: "Skopiowano",
    copyAria: "Skopiuj: {what}",
    rehearsalOf: "Próba programu {title}",
    form: {
      firstName: "Imię",
      lastName: "Nazwisko",
      email: "Adres e-mail",
      submit: "Wyślij zgłoszenie",
      sending: "Wysyłanie…",
      errorRequired: "Uzupełnij imię, nazwisko i adres e-mail.",
      errorEmail: "Sprawdź adres e-mail.",
      errorConsent: "Potrzebujemy Twojej zgody, żeby się odezwać.",
      errorNetwork: "Nie udało się wysłać zgłoszenia. Spróbuj ponownie albo napisz na",
      noscript: "Formularz wymaga JavaScriptu. Możesz też po prostu napisać do fundacji.",
    },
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
    supportAria: "Support",
    transferAria: "Bank transfer details",
    boardAria: "The foundation's board",
    registryAria: "The foundation's details and documents",
    copy: "Copy",
    copied: "Copied",
    copyAria: "Copy: {what}",
    rehearsalOf: "Rehearsal for {title}",
    form: {
      firstName: "First name",
      lastName: "Last name",
      email: "E-mail address",
      submit: "Send",
      sending: "Sending…",
      errorRequired: "Please fill in your first name, last name and e-mail address.",
      errorEmail: "Please check the e-mail address.",
      errorConsent: "We need your consent to get in touch.",
      errorNetwork: "The form could not be sent. Try again, or write to",
      noscript: "The form needs JavaScript. You can simply write to the foundation instead.",
    },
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
    supportAria: "Soutien",
    transferAria: "Coordonnées bancaires",
    boardAria: "Le conseil d'administration de la fondation",
    registryAria: "Coordonnées et documents de la fondation",
    copy: "Copier",
    copied: "Copié",
    copyAria: "Copier : {what}",
    rehearsalOf: "Répétition de {title}",
    form: {
      firstName: "Prénom",
      lastName: "Nom",
      email: "Adresse e-mail",
      submit: "Envoyer",
      sending: "Envoi…",
      errorRequired: "Merci d'indiquer votre prénom, votre nom et votre adresse e-mail.",
      errorEmail: "Merci de vérifier l'adresse e-mail.",
      errorConsent: "Nous avons besoin de votre accord pour vous recontacter.",
      errorNetwork: "Le formulaire n'a pas pu être envoyé. Réessayez, ou écrivez à",
      noscript: "Le formulaire nécessite JavaScript. Vous pouvez aussi écrire directement à la fondation.",
    },
    excerpts: {
      listen: "Écouter des extraits",
      listenPause: "Pause",
      play: "Écouter les extraits du concert",
      pause: "Mettre en pause les extraits du concert",
      region: "Lecteur des extraits du concert",
    },
  },
};
