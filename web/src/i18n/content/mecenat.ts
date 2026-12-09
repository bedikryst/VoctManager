/**
 * @file mecenat.ts
 * @description Everything about /mecenat except its words: the shape its Polish prose must have
 *  (zod, `.strict()`), the copy desk's key contract over that prose, and the page's chrome in all
 *  three locales. Prose in `src/content/pages/mecenat.yaml`; the board functions and the tax
 *  sentence are /fundacja's words and are read from `fundacja.ts`, not repeated here.
 *
 *  THIS FILE IS IMPORTED BY NODE, not only by Vite: the desk's extractor reads the contract below
 *  straight from here. Keep it free of `?raw`, `astro:assets` and anything only a bundler resolves.
 * @module i18n/content/mecenat
 */

import { z } from "astro/zod";

import type { Locale } from "../config";
import type { CopyEntry, PageCopySpec } from "./copySpec";

// ── The prose, as a shape ─────────────────────────────────────────────────────────────────────

const mecenatCopySchema = z
  .object({
    meta: z.object({ title: z.string(), description: z.string() }).strict(),
    h1: z.string(),
    idea: z.string(),
    about: z.object({ h2: z.string(), body: z.string(), names: z.string() }).strict(),
    presence: z.object({ h2: z.string(), body: z.string(), photoCaption: z.string() }).strict(),
    coda: z.string(),
    contact: z
      .object({ lead: z.string(), role: z.string(), mailSubject: z.string(), transferLink: z.string() })
      .strict(),
    proof: z.string(),
  })
  .strict();

export type MecenatCopy = z.infer<typeof mecenatCopySchema>;

// ── The desk contract ─────────────────────────────────────────────────────────────────────────

/** DECLARATION ORDER IS READING ORDER — the desk renders the page top to bottom from this list. */
const MECENAT_CONTRACT: readonly CopyEntry[] = [
  { kind: "field", path: "meta.title", label: "Metadane · tytuł strony" },
  { kind: "field", path: "meta.description", label: "Metadane · opis strony" },
  {
    kind: "field",
    path: "h1",
    label: "Nagłówek · tytuł",
    note: "Anna Marcisz's sentence. The page addresses the reader formally throughout (Państwo / vous / you).",
  },
  { kind: "field", path: "idea", label: "Idea" },
  { kind: "field", path: "about.h2", label: "Zakres mecenatu · nagłówek" },
  {
    kind: "field",
    path: "about.body",
    label: "Zakres mecenatu · akapit",
    note: "What a patron takes on: the musicians' fees of one concert, whole or in part. No amount, anywhere.",
  },
  {
    kind: "field",
    path: "about.names",
    label: "Zakres mecenatu · nazwiska",
    note: "Printed under /fundacja's tax sentence: patrons, like every donor, are not named in public.",
  },
  { kind: "field", path: "presence.h2", label: "Obecność · nagłówek" },
  { kind: "field", path: "presence.body", label: "Obecność · akapit" },
  { kind: "field", path: "presence.photoCaption", label: "Obecność · podpis zdjęcia" },
  { kind: "field", path: "coda", label: "Koda", note: "Anna Marcisz's sentence, set in italic as a person's words." },
  { kind: "field", path: "contact.lead", label: "Kontakt · zaproszenie" },
  { kind: "field", path: "contact.role", label: "Kontakt · funkcja", note: "`{function}` is the KRS function as /fundacja words it." },
  { kind: "field", path: "contact.mailSubject", label: "Kontakt · temat wiadomości" },
  {
    kind: "field",
    path: "contact.transferLink",
    label: "Kontakt · dane do przelewu",
    note: "A quiet link under the foundation's registry line, to the transfer details on /fundacja.",
  },
  { kind: "field", path: "proof", label: "Odnośnik do strony fundacji" },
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

export interface MecenatChrome {
  /** The page's name in the breadcrumb trail, under the foundation. */
  readonly crumb: string;
  readonly contactAria: string;
  readonly copy: string;
  readonly copied: string;
  /** Accessible name of the address's copy button. `{what}` is the address. */
  readonly copyAria: string;
}

export const MECENAT_CHROME: Record<Locale, MecenatChrome> = {
  pl: {
    crumb: "Mecenat",
    contactAria: "Kontakt w sprawie mecenatu",
    copy: "Kopiuj",
    copied: "Skopiowano",
    copyAria: "Skopiuj: {what}",
  },
  en: {
    crumb: "Patronage",
    contactAria: "Contact about patronage",
    copy: "Copy",
    copied: "Copied",
    copyAria: "Copy: {what}",
  },
  fr: {
    crumb: "Mécénat",
    contactAria: "Contact pour le mécénat",
    copy: "Copier",
    copied: "Copié",
    copyAria: "Copier : {what}",
  },
};
