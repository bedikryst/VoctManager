/**
 * @file foundationSupport.ts
 * @description The few decisions /fundacja and /mecenat make that are not facts held elsewhere:
 *  who answers about patronage, where the statute is served from, and whether the two pages are
 *  public yet. Every fact about a concert is read from the corpus (lib/foundationRecord); every
 *  fact about the foundation from `data/foundation.ts`. No amount lives here or anywhere these
 *  pages read: the board's decision is that no cost, rate, total or proportion is published.
 *  Spec: docs/specs/web-foundation-build-2026-12.md.
 * @module data/foundationSupport
 */

import type { BoardMember } from "./foundation";

/**
 * The board member who answers about patronage, by id: named on /fundacja and /mecenat. Written to
 * at the foundation's patronage address (`FOUNDATION.mail.patronage`), never at a personal one.
 * The /fundacja sentence that names this person is declined Polish copy, so changing the id means
 * rewriting that sentence too.
 */
export const MECENAT_CONTACT: BoardMember["id"] = "florent";

/** The statute, as a public path under `web/public`. */
export const STATUTE_PATH = "/docs/Statut-VoctFoundation.pdf";

/**
 * Whether /fundacja and /mecenat are public. They are, and `voctfoundation.*` lands on /fundacja
 * (`infra/nginx/prod.conf`, a 302 so the choice stays reversible). The flag is kept as the one
 * switch that takes every link to them off the site again: the footers (SiteFooter,
 * islands/landing/SiteFooter), the vault's closing line (VaultModal), the nav bar and the mobile
 * card's fine print (SiteChrome, StickyHeader), the second button on /o-nas's foundation band,
 * /kontakt's locus link (back to /o-nas#fundacja), the landing's third door in
 * FinalSupportSection, the foundation's JSON-LD `url` (lib/foundationSchema), and `noindex` on
 * both pages. Three things cannot read it and would have to follow by hand: a production 404 for
 * both paths in every locale (a regex location in `prod.conf`), the root redirect of
 * `voctfoundation.*`, and a `/(fundacja|mecenat)$` clause in the sitemap filter
 * (`astro.config.mjs`).
 */
export const FOUNDATION_PAGE_LINKED = true;
