/**
 * @file tailwindMerge.ts
 * @description tailwind-merge taught the Ethereal theme, so `cn()` can tell a
 * custom design token apart from a colour.
 * @module shared/lib
 */

import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge ships knowing stock Tailwind only. Every token this project
 * adds in `app/styles/panel.css` is, to it, an unrecognised value — and an
 * unrecognised `text-*` / `bg-*` / `shadow-*` value falls through to the COLOUR
 * group, where the next real colour deletes it. `text-overline` sitting beside
 * `text-ethereal-incense/60` is not a conflict, but it was resolved as one, and
 * every overline in the panel silently lost its font-size and inherited 16px.
 *
 * So this ledger is not optional bookkeeping: a token that exists in `@theme`
 * but is missing here is a token that can be erased at runtime with no error,
 * no warning, and nothing to see in the built CSS. Add tokens in both places or
 * in neither.
 *
 * The two failure modes it prevents:
 *  - DELETION — a custom value read as a colour and dropped (`text-overline`,
 *    `bg-noise`).
 *  - NON-RESOLUTION — a custom value read as nothing at all, so it never
 *    conflicts with its stock counterpart and both survive (`rounded-nested`
 *    against a caller's `rounded-xl`), leaving CSS source order to decide.
 */
export const etherealTwMerge = extendTailwindMerge<"focus-ring">({
  extend: {
    // Namespaces Tailwind v4 derives utilities from; the keys mirror the
    // `--<namespace>-*` prefixes declared in panel.css.
    theme: {
      // --color-* → every colour token in panel.css. An unknown `bg-*`/`text-*`
      // value would fall through to the colour group anyway, which is where a
      // colour belongs; the ledger names them so that resolution is declared
      // rather than an accident of the fallback. That matters most for the
      // materials whose whole point is to survive a theme swap: the inverse
      // trio, the piano's two (a keyboard's white keys stay light on either
      // ground) and the desk, the ground every route stands on.
      color: [
        "ethereal-alabaster",
        "ethereal-parchment",
        "ethereal-marble",
        "ethereal-gold",
        "ethereal-gold-deep",
        "ethereal-sage",
        "ethereal-amethyst",
        "ethereal-incense",
        "ethereal-lapis",
        "ethereal-ink",
        "ethereal-graphite",
        "ethereal-crimson",
        "ethereal-crimson-light",
        "surface-inverse",
        "ink-on-inverse",
        "line-on-inverse",
        "piano-ivory",
        "piano-ebony",
        "score-desk",
        "folder",
        "folder-ink",
        "folder-quiet",
        "folder-rule",
        "hairline",
        "hairline-strong",
        "glass-surface",
        "glass-border",
      ],
      // --text-* → the uppercase overline role (the one that was being
      // deleted), and the sheet's type: its meta line, the cover's sign and
      // tab, the display rungs.
      text: [
        "overline",
        "overline-sm",
        "meta",
        "tab",
        "sign",
        "display-sm",
        "display-md",
        "display-lg",
        "display-xl",
      ],
      // --radius-* → the four-step scale, and the cover's sheet and tab.
      radius: ["surface", "nested", "control", "chip", "sheet", "tab"],
      // --shadow-* → glass elevation, and paper's two casts: a sheet and a slip.
      shadow: [
        "glass-ethereal",
        "glass-ethereal-hover",
        "glass-solid",
        "glass-outline-hover",
        "paper",
        "folio",
      ],
      // --blur-* → the shared backdrop radius (blur-* and backdrop-blur-*).
      blur: ["ethereal"],
      // --ease-* → the motion law's curves for CSS transitions.
      ease: ["ink", "std", "slip"],
    },

    // Hand-written `@utility` classes. These have no theme namespace to be
    // derived from, so each is named into the group it belongs to.
    classGroups: {
      // A background IMAGE. Left in the colour group it and the surface's
      // background-colour would eat each other, in whichever order they met.
      "bg-image": ["bg-noise"],
      z: [
        {
          z: [
            "dock-bar",
            "nav-sheet",
            "focus-trap",
            "popover",
            "toast",
          ],
        },
      ],
      // Bottom-bar clearance: a real bottom offset, and must therefore be
      // overridable by (and override) a stock one. `floating-dock` is named here
      // rather than derived, since its class carries no `bottom-` prefix; it
      // also sets a transform, which this ledger cannot express — one more
      // reason it stays the shell's own utility and not a general-purpose one
      // handed a caller's className.
      bottom: [{ bottom: ["dock"] }, "floating-dock"],
      animate: ["ethereal-breath"],
      // The one focus recipe, in its four placements: a control takes one, and
      // a caller's choice replaces the component's.
      "focus-ring": [
        "focus-ring",
        "focus-ring-inset",
        "focus-ring-within",
        "focus-ring-inverse",
      ],
    },
  },
});
