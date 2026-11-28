# VoctEnsemble / VoctFoundation — public site (Astro)


![Astro 7](https://img.shields.io/badge/Astro_7.4-%23BC52EE.svg?logo=astro&logoColor=white)
![React 19](https://img.shields.io/badge/React_19-%2320232a.svg?logo=react&logoColor=%2361DAFB)
![TypeScript 6](https://img.shields.io/badge/TypeScript_6-%23007ACC.svg?logo=typescript&logoColor=white)
![View Transitions](https://img.shields.io/badge/View_Transitions-API-c6a45b)

The public site for VoctEnsemble (voctensemble.com / .pl) and VoctFoundation (voctfoundation.pl / .com / .org). All five domains resolve to the same Astro build. Hand-authored CSS, art-directed images, and React islands only where there's real state: the donation Vault, the audio Threshold gate, the header chrome. A separate app from the panel SPA at [`../frontend/`](../frontend/); both talk to the same Django backend at `/api/*`.

> **Why Astro and not the SPA?** The CSR shell was an SEO and performance regression for a charity applying for Google Ad Grants — crawlers got an empty `#root`. Astro emits static HTML, hydrates selectively, and gets cross-page transitions from the native View Transitions API instead of a client router.

Working notes for whoever edits this directory. The project overview is in the [root README](../README.md).

---

## Design rules here are different from the panel

**The root `CLAUDE.md` mandate does not apply in this directory.** No Tailwind, no Ethereal tokens, no typography primitives. Raw `<h1>`, `<p>`, custom CSS and hand-written gradients are all fine and mostly what's here. Four rules do apply:

* **No third parties that set a cookie or leak an IP.** No Google Fonts, no Maps, no Spotify embeds, no reCAPTCHA. The one third party is Plausible analytics (`src/layouts/BaseLayout.astro`): cookieless, disclosed in `/polityka-prywatnosci` §9. Fonts are self-hosted under `public/fonts/`, ambient audio under `public/ambient.m4a`. The privacy policy makes this claim, so the code has to keep it.
* **Every animated surface stays on `transform` and `opacity`,** honours `prefers-reduced-motion`, and degrades to something readable with JavaScript off.
* **Creative direction is *Nawa światła*** — sacred minimalism, A-B-C braid, light parchment palette. The spec in `.ai/07_marketing_public_site.md` governs every subpage.
* **Keep the dependency list short.** Currently: Astro, React, Lenis. Adding a fifth needs a reason.

---

## Architecture

```text
web/
├── astro.config.mjs   ← Astro config (build.format: "file", React integration, prefetch)
├── public/            ← Served verbatim at the site root
│   ├── fonts/         #   Self-hosted Cormorant Garamond + IBM Plex Sans/Mono (woff2, OFL)
│   ├── ambient.m4a    #   Sacred ambient track (gated behind the Threshold choice)
│   ├── docs/          #   Static PDFs (Statut, regulamin)
│   ├── robots.txt / sitemap.xml    # SEO; sitemap is hand-curated (5 URLs)
│   └── logo_icon.png / logo-mark.png / qr-bank.png  # Brand + payment assets
│
└── src/
    ├── pages/         ← Astro file-based routing (build.format: "file")
    │   ├── index.astro    # / — landing (full sacred-minimalism choreography)
    │   ├── koncerty.astro # /koncerty — concert stations + 5-century repertoire
    │   ├── o-nas.astro    # /o-nas — ensemble identity, director, partners
    │   └── kontakt.astro  # /kontakt — contact channels only, no form
    │
    ├── layouts/
    │   └── BaseLayout.astro  # <head> + SEO/OG + ClientRouter + Lenis + reveal/parallax
    │
    ├── components/    ← Astro components (zero JS unless explicitly hydrated)
    │   ├── BleedImage.astro      # Art-directed full-bleed <picture> (AVIF + WebP + parallax)
    │   ├── SiteChrome.astro      # Shared marketing header (light/dark tone variants)
    │   ├── SiteFooter.astro      # Static footer (KRS/NIP/REGON, channels, sitemap)
    │   └── landing/              # The 9 landing sections (Hero, Manifest, Ensemble, …)
    │
    ├── islands/       ← React islands — hydrate only the genuinely stateful pieces
    │   └── landing/
    │       ├── Preloader.tsx       # Opening rite (once-per-session, sessionStorage gated)
    │       ├── ThresholdGate.tsx   # "Enter in silence / with voice" — localStorage, 3h TTL
    │       ├── AudioController.tsx # Always-mounted owner of useChantAudio (WebAudio analyser)
    │       ├── StickyHeader.tsx    # Adaptive tint chrome — owns audio toggle + Wesprzyj
    │       ├── SiteCursor.tsx      # Custom cursor (desktop only, fine pointer)
    │       ├── SiteFooter.tsx      # Footer wordmark cursor reactivity
    │       ├── BrandGlyph.tsx      # Shared mask-based gold candle mark
    │       ├── VaultIsland.tsx     # Donation funnel — Vault + Regulamin + Gratitude + Failure
    │       └── vault/, hooks/, lib/, api/, providers/, constants/
    │
    ├── scripts/       ← Plain-TS scripts loaded by pages
    │   ├── landing.ts        # Cross-browser kinetic typography + reveal/parallax/rite-glow
    │   └── vault-triggers.ts # Capture-phase document delegate for [data-vault-open]
    │
    ├── styles/
    │   ├── tokens.css        # CSS custom-property design tokens (--candle, --ink, --paper…)
    │   ├── base.css          # Global reset, fonts, reveal, View Transitions, brand-glyph
    │   ├── landing.css       # Landing-only — sacred-minimalism choreography (large, intentional)
    │   └── vault.css         # Donation modals — extracted for subpage import
    │
    ├── data/landing/  ← Hand-curated content modules (TS, not collections — small + typed)
    │   ├── manifestLines.ts  #   Three-stanza ensemble manifest
    │   └── paths.ts          #   Six concert stations (poster + Spotify + meta)
    │
    ├── content.config.ts  # Astro Content Collections schema (concerts + repertoire)
    │
    ├── content/       ← Source-of-truth YAML for the team to edit
    │   ├── concerts/         #   Per-station YAML (one file per concert) — koncerty.astro reads this
    │   └── repertoire/       #   Five eras of sacred repertoire (Renaissance → contemporary)
    │
    ├── lib/photos.ts  # Extension-agnostic image lookup; `photo("name")` + `bleedPair("base")`
    ├── lib/videos.ts  # Film registry: stamped /video/*.mp4 names, served off a bind mount, never bundled
    ├── lib/audio.ts   # Recording registry: stamped /audio/*.m4a names, same arrangement
    └── assets/
        ├── photos/ ← 2560px build proxies (gitignored — uploaded to build host manually)
        │   └── .original-photos/ ← full-size camera archive; `npm run photos:proxy` reads it
        └── videos/ ← MP4 originals (gitignored — uploaded to build host manually)
```

> **`entities/` is intentionally omitted.** This is not an FSD codebase — it's an Astro site where domain content lives in YAML collections or hand-curated TS modules.

---

## Kinematics & Motion System

* **Astro `<ClientRouter />`** — native View Transitions API powers cross-page swaps. Cinematic root fade (320ms out / 540ms in) + shared `view-transition-name: voct-brand` so the candle mark morphs continuously between pages. Sacred tone, hardware-accelerated, zero JS.
* **Reveal pipeline** — `.reveal` (+ `data-d="1..4"` stagger) hidden via `html.reveal-ready` (inline head script with `data-astro-rerun` so it re-arms on every ClientRouter swap), IntersectionObserver toggles `.is-in`. Above-the-fold animates on load, persists once revealed.
* **Parallax** — JS-driven via `data-parallax="0.16"` (and optional `data-parallax-scale="1.5"` for scaled inset:0 layers). Native `animation-timeline` is still partial in Firefox/Safari, so we drive a single rAF scroll loop in `BaseLayout` instead.
* **Manifest raking light** — text-emanating glow (gold textShadow bloom + variable-font `wght` axis breath 320 → 480 peak → 360 settled + per-word stagger 28ms apart). No backdrop shaft — "sacrum nie zdobi, odsłania".
* **Lenis v1.3+** — window-level smooth scroll, mounted in BaseLayout. Fine-pointer + motion-allowed only. Re-anchored on `astro:after-swap`.

---

## Cross-Island Communication

Each Astro island is a **separate React root** — context providers from one don't reach the other. State that must cross island boundaries travels over `window` CustomEvents:

| Event | Direction | Payload | Owner |
|:---|:---|:---|:---|
| `voct:open-vault`   | header / footer / CTA → `VaultIsland`           | `{ amount?: number }` | `VaultIsland.VaultBridge` |
| `voct:toggle-audio` | `StickyHeader` → `AudioController`              | (none)                 | `AudioController` |
| `voct:audio-state`  | `AudioController` → `StickyHeader` (and any)    | `{ isOn: boolean }`    | `AudioController` (broadcaster) |

`window.__voctAudioOn` mirrors the audio state for race-proof reads (e.g. StickyHeader mounting after the controller).

---

## Routing, Cutover & nginx

* **Pages are static.** `build.format: "file"` emits `index.html`, `koncerty.html`, `kontakt.html`, `o-nas.html` to `dist/`. Production nginx (`../infra/nginx/prod.conf`) routes `try_files /<page>.html` for each clean URL.
* **`/_astro/*`** is content-addressed and served with `Cache-Control: public, max-age=31536000, immutable`.
* **`/home` legacy** — old SPA preview path; permanently redirects to `/` via nginx.
* **Production deploy is Dockerised end-to-end.** `frontend/Dockerfile` runs as a multi-stage build with `context: <repo root>` — Stage 1 builds the panel SPA, Stage 2 (`web-builder`) runs `npm ci` + `npm run build` for this Astro app, Stage 3 (nginx runtime) copies *both* dist trees into `/usr/share/nginx/html/app` and `/usr/share/nginx/html/marketing`. No `web/dist` host bind-mount; no Node on the host. `docker compose -f docker-compose.yml -f docker-compose.prod.yml build frontend` is the single command. **The build host must, however, contain `web/src/assets/photos/` and `web/src/assets/videos/` populated with the original files** (they are .gitignored — collaborator-owned). A missing photo fails the Astro stage with a clear `[photos] No image "<name>"` error; a missing video fails the bundled asset import.

---

## Backend Surface

The site calls only its own Django backend. Everything below is public except the comment mode, the one client that signs in.

* **`POST /api/payments/donations/initiate/`** — returns the link to Axepta's hosted payment page, and the Vault sends the browser there. The gateway returns `?donated=success|failure` and the result modal self-triggers.
* **`GET /api/payments/donations/progress/`** — the Vault's campaign line: SETTLED gateway donations plus the offline tallies (Zrzutka, transfers, other) that editors keep at `/panel/redakcja/zbiorka`, the goal, and whether the fill rail is drawn. Cached 60 s server-side; the Vault reads it once per page load.
* **`POST /api/payments/patronage/interest/`** — the patronage form: stores the lead and notifies the foundation.
* **`POST /api/outreach/notices/{subscribe,confirm,unsubscribe,preferences}/`** — the concert notice list (`/nuntius`), double opt-in. Confirm and unsubscribe are POSTs sent by the page, so a link scanner opening the mail cannot spend them.
* **`POST /api/outreach/reservations/`** — a guest's reply on `/rsvp`.
* **`/api/copydesk/*`** — the comment mode for signed-in editors (`src/comment-mode/api.ts`). It reuses the panel's session cookie, CSRF token (`/api/csrf/`) and token refresh (`/api/token/refresh/`).

`/kontakt` lists channels only; there is no contact form and no endpoint behind one.

---

## Conventions & Code Guidelines

* **Large media lives outside the repo.** `src/assets/photos/` and `src/assets/videos/` are `.gitignore`d (`web/.gitignore`) — originals belong to the artists and are uploaded manually to the build host before `npm run build`. `lib/photos.ts` resolves photos by bare name (`photo("hero-landing")`, `bleedPair("koncerty-hero")`). The files the site serves as they are — films in `public/video/`, concert recordings in `public/audio/` — are gitignored too, uploaded to the host by hand and bind-mounted into nginx (`docker-compose.prod.yml`); `npm run video:stamp` / `npm run audio:stamp` put a token of the bytes in each name, and `lib/videos.ts` / `lib/audio.ts` hold the stamped names. A concert's audio player is built only when its file is on the host, so the deploy after the upload is what makes it appear.
* **Adding a photograph is two steps.** Put the full-size frame in `src/assets/photos/.original-photos/`, then run `npm run photos:proxy` — it regenerates the flat 2560px proxies that `lib/photos.ts` actually globs, and leaves already-current ones untouched. Skipping the script and dropping a camera original straight into `src/assets/photos/` still builds, but sharp re-decodes that file once per rendition, which is what turned a full build into half an hour. **Only the proxies go to the build host**: the archive is excluded from the Docker context by the root `.dockerignore`, so uploading it would be dead weight. Caps and their sources are documented in `downscale-photos.mjs` — raise a `widths` ladder past 2560 and that constant has to move with it.
* **The press pack is built, not committed.** `npm run press:pack` writes `public/press/`: the press photographs cut to 16:9 and 4:5 (`press-pack/manifest.yaml`, originals in the gitignored `press-pack/photos/`), the kit of the next concert (`src/content/press-kits/`: release, programme and biogram PDFs, announcements, post, poster graphics, and the designer's print PDF from `press-pack/posters/` when there is one), the logotype, the readme and invoicing sheet, two ZIPs, and `index.json`. **Build it where the originals are and upload `public/press/` to the build host before deploying.** A host without it renders `/press` with its texts and a "write to us" mailto; a host with an index cut from other sources fails the build on `kitHash` (`lib/pressPack.ts`), because the page's copy buttons would disagree with the files beside them. The script refuses to build and names what it is waiting for, rather than shipping a pack with a gap.
* **Full-bleed images** go through `<BleedImage desktop mobile alt position … />` — it emits AVIF + WebP at responsive widths with a 1920px WebP fallback `<img src>`. In-flow images use Astro's `<Picture>`.
* **No external CSS frameworks.** Tokens in `tokens.css`, primitives in `base.css`, art-directed CSS per page or section. Tailwind is *not* installed here.
* **No `any`.** Strict TypeScript. The `astro check` gate must stay at `0 errors / 0 warnings`.
* **File header comment** required on every new file (project-root `CLAUDE.md` §5 still applies for documentation discipline, even though styling rules don't).
* **Write prose plainly — do not hand-place `&nbsp;`.** See below.
* **A line break between two tags prints a word space** (`compressHTML: true`, HTML rules). Where the gap between inline elements is a margin — a mid-dot span between two others — the tags touch in the source; break a long line inside a tag (`<span\n  >·</span>`), never between two.

---

## Micro-typography (orphans, widows, the rag)

Polish forbids leaving a one-letter word (`w`, `i`, `z`, `o`, `a`, `u`) at the end of a line, and a title must not be stranded from its name (`św.` / `Filipa`). None of that is something a browser does, and hand-placing `&nbsp;` across a site of this size never stays complete. So it is applied automatically, in two layers.

**1 · Pinned spaces — `src/lib/typo.ts` (the rule SSOT).** Per locale: Polish orphans + abbreviations, French spacing before high punctuation, and language-neutral bindings shared by all three (initials `J. S. Bach`, a numeral and what it counts, thousands groups, year ranges, and the spaced dash — pinned to the word BEFORE it so a dash never opens a line). Every rule only swaps a breakable space for an unbreakable one, so running it twice changes nothing.

Where it runs:

| Surface | Applied by | When |
|:---|:---|:---|
| Every rendered page, incl. `set:html` and YAML/content strings | `src/lib/typoHtml.ts` → `typography-static.mjs` | `astro build` (`voct:typography`) |
| The same, in the browser you proofread in | `src/lib/typoHtml.ts` → `src/middleware.ts` | `astro dev` |
| `public/*.html` (the hand-authored privacy policy — copied, never routed) | `typography-static.mjs` | `astro build` |
| React islands | `<Typo>` (`src/islands/landing/lib/Typo.tsx`), wrapping each component's root | render, server **and** client |

Islands are the one seam: the HTML pass deliberately skips `<astro-island>` subtrees, because rewriting text React is about to hydrate is a hydration mismatch — React answers by discarding the server HTML and re-rendering, which would erase the fix a moment after it appeared. `<Typo>` runs the same rules inside the render instead, so both sides agree. It cannot see into a child component, so **an island component that carries prose wraps its own root**; the build prints the exact spot when one is missed.

The escape hatch is `data-typo="off"` on any element whose spacing is layout rather than typesetting.

**2 · Rag and widows — `base.css`.** `text-wrap: balance` on headings, `text-wrap: pretty` on body copy. No space can fix the SHAPE of a paragraph; only the line-breaker can, and these two keep the last line from becoming a lone word. Art-directed `<br>` breaks (the landing's display type) are unaffected.

**Writing copy:** type the sentence, nothing else — in any locale, in `.astro`, in YAML, in a content module. Spell `&nbsp;` only for a binding the rules do NOT make: a full name (`Florent&nbsp;de&nbsp;Bazelaire`), a two-letter preposition pinned for a particular column, or a `·` separator that must not break. Those are decisions, and they survive the pass untouched.

**Verifying:** `npm run build` ends with `[voct:typography] pinned line breaks in N/N pages`. If it also warns, an island needs a `<Typo>` — the warning quotes the sentence.

---

## Available Scripts

Run from the `web/` directory:

| Command | Description |
|:---|:---|
| `npm run dev`     | Astro dev server with HMR (default port `4321`). The Dev Toolbar appears at the bottom of the page — **dev-only**, not present in builds. |
| `npm run build`   | Type-check + production build into `dist/`. Image pipeline (Sharp) runs here. |
| `npm run preview` | Serve `dist/` locally — the canonical way to verify production behaviour (caching, fonts, View Transitions). |
| `npm run check`   | `astro check` — TypeScript + Astro diagnostics. Required to stay 0/0 before merge. |

---

## Key Dependencies

* **Core:** `astro@7.4+`, `@astrojs/react@7+`, `react@19`, `react-dom@19`, `typescript@6`
* **Motion:** `lenis@1.3+` (window smooth-scroll only)
* **Tooling:** `@astrojs/check`

---

## Privacy & Browser Storage

The site does not set first-party cookies or embed third-party trackers; its only analytics is cookieless Plausible (§9). Browser storage is limited to a few strictly-necessary functional entries (documented in `/polityka-prywatnosci` §10 — the prose lives in `src/content/pages/polityka-prywatnosci.yaml`, and each key below is a structural field of that file rather than translatable copy):

| Key | Storage | Purpose | Lifetime |
|:---|:---|:---|:---|
| `voct.demo.audio` | localStorage | Threshold choice (silence / voice) | 3 hours |
| `voct.preloader.seen` | sessionStorage | Skip the opening rite on intra-session returns | tab close |
| `voct.preloader.rite-at` | localStorage | When the full rite was last met (watched or skipped); later sessions within the day get the question without it | 24 hours |
| `voct.preloader.last-load` | sessionStorage | Distinguish reload from ClientRouter swap | tab close |

No payment-gateway script loads on this site. The Vault gets a payment link from the backend and redirects the browser to the hosted page of BNP Paribas Axepta (PayU settles card payments). The gateway's scripts, and any cookies they set for the transaction (PSD2 SCA, fraud detection), run on that page, outside our domain, which is how the privacy policy describes them.

---

Creative direction and per-page spec: [`.ai/07_marketing_public_site.md`](../.ai/07_marketing_public_site.md).
