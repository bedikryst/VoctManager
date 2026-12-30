/**
 * @file foundationSupport.ts
 * @description The few decisions /fundacja and /mecenat make that are not facts held elsewhere:
 *  who answers about patronage, where the statute is served from, and which of the two pages the
 *  site leads to. Every fact about a concert is read from the corpus (lib/foundationRecord); every
 *  fact about the foundation from `data/foundation.ts`. No amount lives here or anywhere these
 *  pages read: the board's decision is that no cost, rate, total or proportion is published.
 *  Spec: docs/specs/web-foundation-build-2026-12.md.
 * @module data/foundationSupport
 */

import type { BoardMember } from "./foundation";

/**
 * The board member who answers about patronage, by id: named on /mecenat with his function and
 * portrait (`fundacja-proba-florent`, so changing the id means changing the photograph too). Written
 * to at the foundation's patronage address (`FOUNDATION.mail.patronage`), never at a personal one.
 */
export const MECENAT_CONTACT: BoardMember["id"] = "florent";

/** The statute, as a public path under `web/public`. */
export const STATUTE_PATH = "/docs/Statut-VoctFoundation.pdf";

/**
 * Whether the site leads to /fundacja. While false the page is served at its address, in all three
 * locales, and nothing points there: no entry in the nav bar and the mobile card's fine print
 * (SiteChrome, StickyHeader) or in the footers (SiteFooter, islands/landing/SiteFooter), no second
 * button on /o-nas's foundation band, no road from /mecenat (its letterhead's name, the proof under
 * its ask, its breadcrumb, the foundation's foot). /kontakt's locus link and the foundation's
 * JSON-LD `url` (lib/foundationSchema) go to /o-nas#fundacja, and the page asks for `noindex`.
 * Two things cannot read it. The sitemap filter (`astro.config.mjs`) carries a `/fundacja$` clause
 * that has to agree with it. The root of `voctfoundation.*` redirects to /fundacja in either state
 * (`infra/nginx/prod.conf`, a 302): that is an address, not a link on the site.
 */
export const FOUNDATION_PAGE_LINKED: boolean = false;

/**
 * Whether the site leads to /mecenat: the key beside the patronage address in SiteFooter, the
 * vault's closing line (VaultModal), the landing's third door (FinalSupportSection), and no
 * `noindex` on the page. Turned off, it also needs a `/mecenat$` clause in the sitemap filter.
 */
export const MECENAT_PAGE_LINKED: boolean = true;
