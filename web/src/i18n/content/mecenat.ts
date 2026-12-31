/**
 * @file mecenat.ts
 * @description Everything about /mecenat except its words: the shape its Polish prose must have
 *  (zod, `.strict()`), the copy desk's key contract over that prose, and the page's chrome in all
 *  three locales. Prose in `src/content/pages/mecenat.yaml`; the board functions are /fundacja's
 *  words and are read from `fundacja.ts`, not repeated here.
 *
 *  THIS FILE IS IMPORTED BY NODE, not only by Vite: the desk's extractor reads the contract below
 *  straight from here. Keep it free of `?raw`, `astro:assets` and anything only a bundler resolves.
 *
 *  Chrome carries no typography — `lib/typo.ts` gives each locale its own at build.
 * @module i18n/content/mecenat
 */

import { z } from "astro/zod";

import type { Locale } from "../config";
import type { CopyEntry, PageCopySpec } from "./copySpec";

// ── The prose, as a shape ─────────────────────────────────────────────────────────────────────

const mecenatCopySchema = z
  .object({
    meta: z.object({ title: z.string(), description: z.string() }).strict(),
    hero: z.object({ title: z.string(), turn: z.string(), supportLink: z.string() }).strict(),
    support: z.object({ h2: z.string(), cost: z.string(), ask: z.string(), proof: z.string() }).strict(),
    donation: z.object({ h3: z.string(), body: z.string(), oneOff: z.string() }).strict(),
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
    patron: z
      .object({
        title: z.string(),
        idea: z.string(),
        about: z.object({ h3: z.string(), body: z.string() }).strict(),
        presence: z.object({ h3: z.string(), body: z.string(), photoCaption: z.string() }).strict(),
        contact: z
          .object({
            lead: z.string(),
            ensembleRole: z.string(),
            role: z.string(),
            mailSubject: z.string(),
            transferLink: z.string(),
          })
          .strict(),
      })
      .strict(),
    inKind: z.object({ body: z.string(), mailLink: z.string(), mailSubject: z.string() }).strict(),
    coda: z.string(),
  })
  .strict();

export type MecenatCopy = z.infer<typeof mecenatCopySchema>;

// ── The desk contract ─────────────────────────────────────────────────────────────────────────

const NO_AMOUNT = "No amount, rate, total or proportion: the board decided none is published.";

/** DECLARATION ORDER IS READING ORDER — the desk renders the page top to bottom from this list. */
const MECENAT_CONTRACT: readonly CopyEntry[] = [
  // ── Metadane ──────────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "meta.title", label: "Metadane · tytuł strony" },
  { kind: "field", path: "meta.description", label: "Metadane · opis strony" },

  // ── Otwarcie ──────────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "hero.title",
    label: "Otwarcie · tytuł",
    note: "One sentence, the page's title, over the church full of listeners: entry is free because donors pay. The sentence under it turns on its last word. Short enough for three lines at display size. Koncerty Duchowe is the cycle's name; translate it the way the rest of the site does.",
  },
  {
    kind: "field",
    path: "hero.turn",
    label: "Otwarcie · dotąd i następny koncert",
    note: 'One sentence in one breath under the title: until now the donors were few, and the next concert comes about only once they are many. Its subject is the title\'s donors. Few and many answer each other, so keep the pair visible, and end on "many": the last word is set in gold and the light comes back on the full pews with it. No name, no amount, no date: no next concert is announced.',
  },
  { kind: "field", path: "hero.supportLink", label: "Otwarcie · odnośnik do wsparcia" },

  // ── Prośba ────────────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "support.h2",
    label: "Prośba · nagłówek",
    note: "Heads the ask, the first words on paper after the night.",
  },
  {
    kind: "field",
    path: "support.cost",
    label: "Prośba · koszt",
    note: `One breath under four frames of single voices at rehearsal: a concert is made at rehearsals, where the musicians put it together voice by voice, and the fees for that work cost the most. The only place either page states what a concert costs. ${NO_AMOUNT}`,
  },
  {
    kind: "field",
    path: "support.ask",
    label: "Prośba · zdanie",
    note: "On its own line after the sentence above: the reader asked once, short, through the verb: start the next concert with us. \"Next\" answers the opening's next concert; no date.",
  },
  {
    kind: "field",
    path: "support.proof",
    label: "Prośba · odnośnik do strony fundacji",
    note: "Under the ask, its proof: the road to the foundation's page (the concerts, the board, the documents).",
  },

  // ── Darowizna ─────────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "donation.h3", label: "Darowizna · nazwa" },
  {
    kind: "field",
    path: "donation.body",
    label: "Darowizna · akapit",
    note:
      "The standing order first: the transfer details it is set up from follow on the page. " +
      "Keep {zrzutka} once: the page sets the link to the monthly card road (Zrzutka.pl) there.",
  },
  {
    kind: "field",
    path: "donation.oneOff",
    label: "Darowizna · jednorazowo",
    note:
      "The online form follows it directly, and the transfer details come after the form, so the " +
      "account is named here, never pointed at.",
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
    note: "A standing rule of the foundation, stated plainly: donors' names are never published. Patrons are donors.",
  },
  {
    kind: "field",
    path: "transfer.tax",
    label: "Przelew · ulga podatkowa",
    note: "Polish tax law; translate, do not adapt. No article numbers.",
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

  // ── Mecenat ───────────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "patron.title",
    label: "Mecenat · tytuł",
    note: "Anna Marcisz's sentence, heading the patron's way. This part addresses the reader formally (Państwo / vous / you); the ask and the donation above use the familiar imperative.",
  },
  { kind: "field", path: "patron.idea", label: "Mecenat · idea" },
  { kind: "field", path: "patron.about.h3", label: "Mecenat · zakres, nagłówek" },
  {
    kind: "field",
    path: "patron.about.body",
    label: "Mecenat · zakres, akapit",
    note: `What a patron takes on: the musicians' fees of one concert, whole or in part. The patron's way only; a monthly giver has already met their own way above. ${NO_AMOUNT}`,
  },
  { kind: "field", path: "patron.presence.h3", label: "Mecenat · obecność, nagłówek" },
  { kind: "field", path: "patron.presence.body", label: "Mecenat · obecność, akapit" },
  { kind: "field", path: "patron.presence.photoCaption", label: "Mecenat · obecność, podpis zdjęcia" },
  { kind: "field", path: "patron.contact.lead", label: "Mecenat · kontakt, zaproszenie" },
  {
    kind: "field",
    path: "patron.contact.ensembleRole",
    label: "Mecenat · kontakt, rola w zespole",
    note: "Under the contact's name, above the board function: why a patron would talk to this person about a concert. Florent de Bazelaire conducts the ensemble; say that and no more (not \"founder\", which reads as the patron). Lower case, as the press releases print it.",
  },
  {
    kind: "field",
    path: "patron.contact.role",
    label: "Mecenat · kontakt, funkcja",
    note: "`{function}` is the KRS function as /fundacja words it.",
  },
  { kind: "field", path: "patron.contact.mailSubject", label: "Mecenat · kontakt, temat wiadomości" },
  {
    kind: "field",
    path: "patron.contact.transferLink",
    label: "Mecenat · kontakt, dane do przelewu",
    note: "A quiet link under the patronage address, back up to the transfer details, which stand over the tax deduction sentence: the link names both.",
  },

  // ── W naturze ─────────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "inKind.body",
    label: "Wsparcie w naturze",
    note: "Support in kind in one breath: a span from the first thing a concert needs to the last, never a list of its needs. The link to write to the foundation follows it.",
  },
  { kind: "field", path: "inKind.mailLink", label: "Wsparcie w naturze · napisz" },
  {
    kind: "field",
    path: "inKind.mailSubject",
    label: "Wsparcie w naturze · temat wiadomości",
    note: "Prefilled into the reader's mail client. Only the foundation's name stays.",
  },

  // ── Koda ──────────────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "coda", label: "Koda", note: "Anna Marcisz's sentence, set in italic as a person's words; the page ends on it." },
];

const MECENAT_NOT_COPY: Readonly<Record<string, string>> = {};

export const MECENAT_PAGE: PageCopySpec<MecenatCopy> = {
  id: "mecenat",
  label: "Mecenat",
  schema: mecenatCopySchema,
  contract: MECENAT_CONTRACT,
  notCopy: MECENAT_NOT_COPY,
};

// ── The chrome ────────────────────────────────────────────────────────────────────────────────

/** The transfer notice's labels and refusals — complete in every locale, or the page is broken for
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

export interface MecenatChrome {
  /** The page's name in the breadcrumb trail, under the foundation. */
  readonly crumb: string;
  /** The page's parts in its bar, where a phone's line is shared by three. The gift is named there by
      its own heading, the transfer by its own on a wider window. */
  readonly bar: {
    readonly transferShort: string;
    readonly patron: string;
    readonly patronShort: string;
  };
  /** Landmark names — they name the section rather than repeat its heading. */
  readonly contentsAria: string;
  readonly contactAria: string;
  /** The copy-to-clipboard affordance, resting and flashed. */
  readonly copy: string;
  readonly copied: string;
  /** Accessible name of a copy button. `{what}` is the field's own label or the address. */
  readonly copyAria: string;
  readonly form: PatronFormChrome;
}

export const MECENAT_CHROME: Record<Locale, MecenatChrome> = {
  pl: {
    crumb: "Mecenat",
    bar: { transferShort: "Przelew", patron: "Mecenat koncertu", patronShort: "Mecenat" },
    contentsAria: "Na tej stronie",
    contactAria: "Kontakt w sprawie mecenatu",
    copy: "Kopiuj",
    copied: "Skopiowano",
    copyAria: "Skopiuj: {what}",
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
  },
  en: {
    crumb: "Patronage",
    bar: { transferShort: "Transfer", patron: "Concert patronage", patronShort: "Patronage" },
    contentsAria: "On this page",
    contactAria: "Contact about patronage",
    copy: "Copy",
    copied: "Copied",
    copyAria: "Copy: {what}",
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
  },
  fr: {
    crumb: "Mécénat",
    bar: { transferShort: "Virement", patron: "Mécénat d'un concert", patronShort: "Mécénat" },
    contentsAria: "Sur cette page",
    contactAria: "Contact pour le mécénat",
    copy: "Copier",
    copied: "Copié",
    copyAria: "Copier : {what}",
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
  },
};
