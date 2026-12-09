/**
 * @file shareImage.ts
 * @description The link-preview image (og:image / twitter:image) for every public page, built in
 *  one place so no page can pick its own format or forget the dimensions.
 *
 *  JPEG, not the WebP the page itself uses: link scrapers are not browsers, and JPEG is the one
 *  format every one of them renders. The dimensions travel with the URL because Facebook and
 *  Messenger process an image of unknown size asynchronously — the first scrape of a URL they
 *  have not seen before (and `http://…` is a different URL from `https://…` to their cache, which
 *  is what a link typed without a scheme becomes) then renders the card with no picture at all.
 *
 *  A page may cut its photograph to the card's own 1.91:1 (`cut`, sharp's `position`), when the
 *  scraper's centre crop of a taller frame would lose what the card is about. Uncut, the card is
 *  the whole photograph and each platform crops it as it likes.
 * @module lib/shareImage
 */

import type { ImageMetadata } from "astro";
import { getImage } from "astro:assets";

/** The width Facebook recommends for a large card. A narrower source is never upscaled. */
const SHARE_WIDTH = 1200;

/** The large card's proportion on Facebook, LinkedIn and X: 1200 × 628. */
const CARD_ASPECT = 1.91;

export interface ShareImage {
  /** Root-relative URL of the built file; BaseLayout makes it absolute against SITE. */
  src: string;
  width: number;
  height: number;
  /** MIME type for og:image:type. */
  type: string;
}

export async function shareImage(source: ImageMetadata, cut?: string): Promise<ShareImage> {
  if (cut) {
    // Sharp crops only when both sides are given, and never enlarges: the widest card this
    // photograph can supply is the ceiling, so the dimensions written beside the URL stay true.
    const width = Math.min(SHARE_WIDTH, source.width, Math.round(source.height * CARD_ASPECT));
    const height = Math.round(width / CARD_ASPECT);
    const built = await getImage({ src: source, width, height, fit: "cover", position: cut, format: "jpg" });
    return { src: built.src, width, height, type: "image/jpeg" };
  }
  const width = Math.min(SHARE_WIDTH, source.width);
  const built = await getImage({ src: source, width, format: "jpg" });
  return {
    src: built.src,
    width,
    height: Math.round((source.height * width) / source.width),
    type: "image/jpeg",
  };
}
