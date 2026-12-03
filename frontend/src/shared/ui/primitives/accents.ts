/**
 * @file accents.ts
 * @description SSOT for the panel's CATEGORY accents — the colour a taxonomy
 * hands to its chip, its balance-bar tile, its overline and its map marker.
 * Three dictionaries (voice sections, crew specialties, location categories)
 * each carried a private copy of these class tables, which is how two of them
 * ended up spending `ethereal-crimson` on a resting category: a soprano, a
 * hotel. Crimson is the alarm colour, so it is absent from `EtherealAccent`
 * altogether — a taxonomy cannot reach for it, and a genuine alert keeps the
 * only crimson on the screen. Gold is absent for the same kind of reason: it
 * marks the primary action and the current tab, and a category is neither.
 *
 * A taxonomy picks an accent; every surface derives its treatment from these
 * tables, so a chip can never disagree with the pin that marks the same thing.
 * @module shared/ui/primitives/accents
 */

import type { BadgeVariant } from "./Badge";

/** The six non-alarm accents a category may claim. */
export type EtherealAccent =
  | "lapis"
  | "amethyst"
  | "sage"
  | "graphite"
  | "incense"
  | "ink";

/** Chip tone — the accent as a `Badge` variant. */
export const ACCENT_BADGE: Record<EtherealAccent, BadgeVariant> = {
  lapis: "lapis",
  amethyst: "amethyst",
  sage: "success",
  graphite: "neutral",
  incense: "incense",
  ink: "ink",
};

/** Typography `color` for an `Eyebrow`/`Text` set in the accent. */
export const ACCENT_TEXT: Record<
  EtherealAccent,
  "lapis" | "amethyst" | "sage" | "graphite" | "incense" | "default"
> = {
  lapis: "lapis",
  amethyst: "amethyst",
  sage: "sage",
  graphite: "graphite",
  incense: "incense",
  ink: "default",
};

/** Proportional-bar fill inside a balance tile. */
export const ACCENT_BAR: Record<EtherealAccent, string> = {
  lapis: "bg-ethereal-lapis/55",
  amethyst: "bg-ethereal-amethyst/55",
  sage: "bg-ethereal-sage/55",
  graphite: "bg-ethereal-graphite/45",
  incense: "bg-ethereal-incense/55",
  ink: "bg-ethereal-ink/45",
};

/**
 * The accent at full strength, for a mark small enough that a tint would not
 * read: a section's dot before a tab or a group, a singer's range bar.
 */
export const ACCENT_FILL: Record<EtherealAccent, string> = {
  lapis: "bg-ethereal-lapis",
  amethyst: "bg-ethereal-amethyst",
  sage: "bg-ethereal-sage",
  graphite: "bg-ethereal-graphite",
  incense: "bg-ethereal-incense",
  ink: "bg-ethereal-ink",
};

/**
 * The accent at 40 %, the second state of a choir system's mark or bar: a
 * seat that comes but has not confirmed, an invitation still unanswered.
 */
export const ACCENT_PALE: Record<EtherealAccent, string> = {
  lapis: "bg-ethereal-lapis/40",
  amethyst: "bg-ethereal-amethyst/40",
  sage: "bg-ethereal-sage/40",
  graphite: "bg-ethereal-graphite/40",
  incense: "bg-ethereal-incense/40",
  ink: "bg-ethereal-ink/40",
};

/** The accent as a hollow mark's outline: a seat reported away. */
export const ACCENT_OUTLINE: Record<EtherealAccent, string> = {
  lapis: "border border-ethereal-lapis",
  amethyst: "border border-ethereal-amethyst",
  sage: "border border-ethereal-sage",
  graphite: "border border-ethereal-graphite",
  incense: "border border-ethereal-incense",
  ink: "border border-ethereal-ink",
};

/** Balance tile when it is the active filter. */
export const ACCENT_TILE_ACTIVE: Record<EtherealAccent, string> = {
  lapis:
    "border-ethereal-lapis/45 bg-ethereal-lapis/[0.04] ring-1 ring-ethereal-lapis/30",
  amethyst:
    "border-ethereal-amethyst/45 bg-ethereal-amethyst/[0.04] ring-1 ring-ethereal-amethyst/30",
  sage: "border-ethereal-sage/45 bg-ethereal-sage/[0.04] ring-1 ring-ethereal-sage/30",
  graphite:
    "border-ethereal-graphite/40 bg-ethereal-graphite/[0.05] ring-1 ring-ethereal-graphite/25",
  incense:
    "border-ethereal-incense/50 bg-ethereal-incense/[0.06] ring-1 ring-ethereal-incense/30",
  ink: "border-ethereal-ink/35 bg-ethereal-ink/[0.04] ring-1 ring-ethereal-ink/20",
};

/** Balance tile at rest — a hairline that hints the accent on hover. */
export const ACCENT_TILE_IDLE: Record<EtherealAccent, string> = {
  lapis: "border-hairline-strong hover:border-ethereal-lapis/30",
  amethyst: "border-hairline-strong hover:border-ethereal-amethyst/30",
  sage: "border-hairline-strong hover:border-ethereal-sage/30",
  graphite: "border-hairline-strong hover:border-ethereal-graphite/30",
  incense: "border-hairline-strong hover:border-ethereal-incense/40",
  ink: "border-hairline-strong hover:border-ethereal-ink/25",
};

/**
 * The accent as a raw CSS variable, for the places a class cannot reach —
 * Google Maps markers and inline `style` on a pin shell.
 */
export const ACCENT_MARKER: Record<EtherealAccent, string> = {
  lapis: "var(--color-ethereal-lapis)",
  amethyst: "var(--color-ethereal-amethyst)",
  sage: "var(--color-ethereal-sage)",
  graphite: "var(--color-ethereal-graphite)",
  incense: "var(--color-ethereal-incense)",
  ink: "var(--color-ethereal-ink)",
};

/**
 * An avatar's monogram on a section's tint: ink initials on a share of the
 * accent (`--monogram-tint`: 17 % on light, more on dark, where the same share
 * reads as grey) inside a 55 % ring, so the section reads at a glance and the
 * initials hold their contrast on every accent.
 */
export const ACCENT_MONOGRAM: Record<EtherealAccent, string> = {
  lapis: "border border-ethereal-lapis/55 bg-ethereal-lapis/(--monogram-tint) text-ethereal-ink",
  amethyst: "border border-ethereal-amethyst/55 bg-ethereal-amethyst/(--monogram-tint) text-ethereal-ink",
  sage: "border border-ethereal-sage/55 bg-ethereal-sage/(--monogram-tint) text-ethereal-ink",
  graphite: "border border-ethereal-graphite/55 bg-ethereal-graphite/(--monogram-tint) text-ethereal-ink",
  incense: "border border-ethereal-incense/55 bg-ethereal-incense/(--monogram-tint) text-ethereal-ink",
  ink: "border border-ethereal-ink/55 bg-ethereal-ink/(--monogram-tint) text-ethereal-ink",
};
