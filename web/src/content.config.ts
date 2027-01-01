/**
 * @file content.config.ts
 * @description Content collections for the public site — concert "stations" and the
 *  seven-century repertoire catalog as typed DATA (Zod-validated), not hard-coded markup.
 *  The team edits two YAML files (src/content/*.yaml); KoncertyPage renders from them.
 *  Image fields hold bare photo() names (no extension) resolved at build via src/assets.
 * @module content.config
 */
import { defineCollection } from "astro:content";
import { file } from "astro/loaders";
import { z } from "astro/zod";
import { AUDIO_KEYS } from "./lib/audio";
import { SCRIPTURE_BOOKS } from "./lib/scriptureRef";

/**
 * The vernacular of a foreign original — the slot `textPl` and `inscriptioPl` used to fill.
 *
 * THE SUFFIX THIS REPLACED MEANT TWO THINGS. `textPl` was never "the Polish variant of `text`" in
 * the i18n sense — it was the vernacular of a foreign original, and on the English page that slot
 * has to hold English. Adding `textEn` beside it would have put a locale and a piece of content
 * behind one suffix, with nothing to tell a later reader which `Pl` was which.
 *
 * IT IS POLISH-ONLY AND `.strict()` SAYS SO. Since stage C3 this file holds no translations at all
 * — `en` and `fr` live in `concerts.{en,fr}.yaml` under the copy desk's keys (lib/copyOverlay), so
 * that the one operation which rewrites this file by hand never has to open a map to add a locale.
 * Strict rather than stripped, because zod's default would drop a hand-added `en:` in silence and
 * the value would simply never appear on the page.
 */
const localized = z.object({ pl: z.string() }).strict();

/**
 * A citation under an incipit, stored structurally because every visible part of "Iz 11, 1" is a
 * language choice — see lib/scriptureRef, which owns the book abbreviations and the marks. Carries
 * a chapter-and-verse `scripture` list, a named `source` (an antiphon, an introit, a prayer — not
 * every incipit comes from a numbered verse), or both; an empty reference would print nothing at
 * all, so at least one is required.
 */
const scriptureRef = z
  .object({
    scripture: z
      .array(
        z.object({
          book: z.enum(SCRIPTURE_BOOKS),
          chapter: z.string(),
          /** Septuagint/Vulgate numbering, printed in parentheses ("Ps 98 (97)"). */
          chapterAlt: z.string().optional(),
          /** Verse groups: one entry per contiguous run ("Ps 84, 2–4. 7" is `["2–4", "7"]`),
              because the mark BETWEEN two groups is the one Polish sets as a full stop and
              English as a comma. */
          verses: z.array(z.string()).optional(),
        }),
      )
      .optional(),
    source: localized.optional(),
  })
  .refine((r) => (r.scripture?.length ?? 0) > 0 || r.source !== undefined, {
    message: "A reference needs a `scripture` citation, a named `source`, or both.",
  });

/**
 * A venue line ends with the place it stood in, and the landing's ledger reads that tail as a
 * proper name: everything after the last comma, printed as-is beside the count of evenings
 * (EnsembleSection's WHERE tile). So the tail must look like a place — an initial capital, then
 * letters, spaces, dots and hyphens ("Kraków", "Nowy Sącz", "Bielsko-Biała"). It is the street
 * and the building detail this rejects: "Bazylika NSPJ, ul. Kopernika 26, Kraków" is the order
 * the tile needs, and the same address written the other way round puts "ul. Kopernika 26" on
 * the landing under a numeral, silently and in a register that reads as a town.
 */
const PLACE_TAIL = /^\p{Lu}[\p{L}\s.-]*$/u;

const placeTail = (venue: string): string => venue.split(",").at(-1)?.trim() ?? "";

/** The frame an evening is sung within — its name, and its own page.
 *
 *  STRUCTURED, because several surfaces need different halves of one fact: the concert page prints
 *  the name, the note and the link; the /koncerty station prints the name as a chip and a link to
 *  the frame's own site; and the announced-evening meta names it in the sentence a result page
 *  shows. The NAME stays as written in every locale — it is a proper name — and the words around it
 *  are chrome. It reaches the JSON-LD nowhere: `superEvent` would be validated as a second event on
 *  facts that are not ours (see lib/eventSchema).
 *
 *  `kind` says which words: a FESTIVAL ("Fenomen Człowieka") or a SERIES of concerts somebody else
 *  runs through a season (the Grand Prix's chamber concerts). The two are not interchangeable in
 *  print — "w ramach festiwalu" about a concert series is a false claim about the organiser.
 *
 *  `role` is set only where the evening's place in the festival is confirmed: "finale" when it
 *  closes the festival (the foundation's realisation sheet says so in words). An edition number is
 *  not a role and is never inferred from one. */
const festival = z
  .object({
    name: z.string(),
    url: z.string().url(),
    kind: z.enum(["festival", "series"]).default("festival"),
    role: z.enum(["finale"]).optional(),
  })
  .strict()
  .optional();

/** One named role of an evening (conductor, the opening word, light direction…). The ROLE is copy
 *  and the name never is. */
const credit = z.object({ role: z.string(), name: z.string() });

/** One group of an evening's performers: a voice part, or the instrumentalists who played beside
 *  them. */
const rosterGroup = z.object({
  voice: z.string(),
  names: z.array(z.string()),
  /** Instrumentalists rather than a voice part — one instrument or an ensemble such as a string
      quartet: the group prints on its own line under the voices, so a violin never lands mid-row
      between the basses and the conductor. Groups keep their index in `groups` either way — it is
      the overlay key. */
  instrument: z.boolean().optional(),
});

const concerts = defineCollection({
  loader: file("src/content/concerts.yaml"),
  schema: z.object({
    order: z.number(),
    /** Is this evening one of the numbered Koncerty Duchowe?
     *
     *  THE CYCLE IS A CLAIM, NOT A LAYOUT. The ensemble also sings liturgies and weddings; they
     *  belong in this corpus (they happened, they have a programme, /o-nas dates them) and they
     *  are NOT stations — they carry no numeral, stand outside the Via, and the announcement
     *  surfaces must never name one as the next concert. `variant` is the plate a station is drawn
     *  on and is independent: Aeternam is a memoriam plate and a numbered station, and a wedding
     *  would be a liturgy plate and neither.
     *
     *  The numeral itself is DERIVED from position among these (lib/cycle) rather than stored, so
     *  an evening inserted between two others cannot renumber the rest wrongly — the same reason
     *  the via-rail's percentages are computed and the landing's evening count is counted. */
    cycle: z.boolean().default(true),
    latin: z.string(),
    title: z.string(),
    /** What the programme was about, as the foundation lists it beside the title in the ensemble's
        record on /fundacja ("Hymn Poległym — Modlitwa o pokój na Ukrainie"). Only for a title that
        does not already carry it (Aeternam's does); the concert's own page does not print it. */
    subtitle: localized.optional(),
    /** The place half of the presentational dateline ("Bazylika NSPJ, Kraków"), per locale. The
        date half is NOT stored: it is formatted from `date` (or, where the day is vague, from
        `dateLabel`) so that translating the line cannot carry a Polish date into English, and
        cannot drift from the structured value it restates. */
    metaPlace: localized,
    /** The dateline's date where there is no `date` to format — a tour across a year, a season.
        Copy, not a date, so it is held per locale ("jesień 2025" → "autumn 2025"). It is also
        what the via-rail's abbreviation falls back to when there is no `date` to shorten
        (`viaMoment`, lib/dates). */
    dateLabel: localized.optional(),
    /** Venue name alone — feeds schema.org Place.name (`metaPlace` is display-only). */
    venue: z.string().optional(),
    /** Which room, where the building has more than one, or whatever else a reader standing at the
        address still has to work out — a staircase, a side door, a courtyard. Visible on the door
        band of an evening still ahead, and true of the sung evening afterwards, so it survives the
        page's turn from invitation to record. Keep it to the practical fact; the room's atmosphere
        belongs to `prologue`. */
    venueNote: z.string().optional(),
    /** ISO date (YYYY-MM-DD) for schema.org startDate. Omitted when the date is vague
        (a season or bare year); JSON-LD then skips startDate rather than fabricate one. */
    date: z.string().optional(),
    /** Concert hour "HH:MM" for a single-date concert — shown after `meta` in the detail
        hero and folded into the JSON-LD startDate. Tour entries carry time per-date. */
    time: z.string().optional(),
    /** When the slot ENDS, "HH:MM", where somebody published it — a festival's schedule, a
        hall's booking. It is not a duration of ours and must never be presented as one: the
        running orders are untimed and `lib/eventSchema` keeps no durations, so this prints as a
        window ("13:30–14:30") and nothing else. Set it only from a source; an hour guessed from
        the number of works would be the wrong kind of precise. Feeds JSON-LD `endDate`. */
    endTime: z.string().optional(),
    /** Street address of the venue (e.g. "ul. Kopernika 26, Kraków") — JSON-LD Place.address,
        and visible on the door band of an evening still ahead. */
    address: z.string().optional(),
    /** A map of the address, as a link the reader FOLLOWS — nothing on this site requests a third
        party (.ai/07), so this is an `href` and never an embed. Stored rather than composed from
        `address`, because building a maps query in code would pick a provider on the reader's
        behalf without the corpus ever saying which. */
    mapUrl: z.string().url().optional(),
    /** The evening's event page on Facebook — the one place a reader can say "I'm going" and hand
        the evening to somebody else. A link the reader FOLLOWS, never an embed or a share button
        (.ai/07: no third-party requests), and a field rather than a `links` row because `links` are
        the documentary trail of a night that is over (a broadcast, a photo report) and never expire,
        whereas this door is worth opening only while the evening is ahead: the concert page's door
        band and the /koncerty station print it under the date gate, and JSON-LD carries it as
        `sameAs` in both tenses. Deliberately NOT on the landing — its announcement sends a reader
        to the concert page, and the page sends them on. */
    facebookEvent: z.string().url().optional(),
    /** What the door costs. Set it ONLY where the ensemble actually recorded the answer: "free"
        emits a price-0 Offer, "paid" emits the honest negative without inventing a ticket price,
        and leaving it unset emits neither. A touring concert states this per date instead (see
        `dates`), since one programme can be free in one city and ticketed in the next.

        JSON-LD everywhere, and VISIBLE on an evening that has not happened yet: whether the door
        is open is the first thing a reader deciding whether to come needs, and it would otherwise
        be restated as a `facts` chip — one fact in two homes, one of them translated by hand. The
        chip's wording is chrome (a complete triple), not copy, for the same reason. */
    admission: z.enum(["free", "paid"]).optional(),
    /** The festival or series this evening is sung within (see `festival` above). Its chip on
        /koncerty is printed from here, so no `facts` row restates it. */
    festival,
    /** What the festival's own edition is about, in a sentence or two, where the frame is worth
        more to a reader than the bare name. Copy, so it is translated; and somebody else's event,
        so it states what the frame is and how it rhymes with this programme, then stops. No appeal
        on the organiser's behalf (.ai/07 rules out donation-first framing), and nothing about their
        work that their own site says better — `festival.url` is the door to that. */
    festivalNote: z.string().optional(),
    /** Who presents the evening where it is somebody else — an outside organiser who booked the
        programme. A proper name, printed nowhere on the page (the festival note names them in a
        sentence) and carried by JSON-LD as the event's `organizer` beside the ensemble's own. */
    organizer: z.string().optional(),
    /** The public body behind the evening, credited in the organiser's own words ("Partner: Miasto
        Poznań"). Copy, so it is translated; printed under the festival block of the door band
        while the evening is ahead. */
    funding: z.string().optional(),
    /** What a sung Mass was and what the ensemble did in it, two sentences at most: /fundacja prints
        it under the Mass's place, where a concert's evening names its festival or series. Facts only. */
    occasion: z.string().optional(),
    /** /o-nas milestone editorial — the About page derives its "Via" list from this
        collection (single source of truth with /koncerty). All fields optional:
        place falls back to `venue`, blurb to `essence`; a missing img renders the
        milestone row text-only. */
    about: z
      .object({
        /** Short display place for the milestone row, e.g. "Kraków · Łódź". */
        place: z.string().optional(),
        /** One-sentence o-nas note (shorter register than `essence`). */
        blurb: z.string().optional(),
        /** photo() base name for the 3:2 milestone image. */
        img: z.string().optional(),
      })
      .strict()
      .optional(),
    accent: z.string(),
    essence: z.string(),
    /** The evening as the LANDING announces it — the Proximum band's paragraph, and the only
        field written for a reader who has not decided to come yet.

        It exists because `essence` is a programme note and is set as one: /koncerty prints it
        serif italic at 42ch in a dark nave, where it is the station's own voice. The landing
        prints the same words in the reading sans on parchment, under a poster, above a door —
        the register of an invitation, which that paragraph is not. Rather than shorten one text
        until it serves neither surface, the evening gets a second, forward-facing one.

        Falls back to `essence`, exactly as `about.blurb` does, so an evening announced before the
        desk has written an invitation still stands. Never restate what the band already prints
        beside it: the title, the place, the date, the hour and whether the door is free. */
    invitation: z.string().optional(),
    facts: z.array(z.string()).default([]),
    variant: z.enum(["default", "memoriam", "liturgy"]).default("default"),
    reverse: z.boolean().default(false),
    /** Pre-blurred station-card wash — photo() base name, generated by blur-stations.cjs and
        served raw (~4 kB) as a CSS background on /koncerty. Blurred to nothing, so it never
        needs responsive variants. */
    bg: z.string(),
    /** The station's photograph, used full-bleed on the detail-page hero — photo() base name,
        resolved through bleedPair (so `-desktop` / `-mobile` can be genuinely different frames,
        not two sizes of one). It is also the frame /fundacja shows the programme by, and a click
        there leads to this hero, so both read this one field (lib/foundationProgrammes): a frame
        named here needs its setting there. A gallery frame may stand here; the concert page then
        leaves it out of its own gallery. Falls back to `<bg>-desktop` for stations with no
        separate canonical original (the liturgy plate). This is also the JSON-LD / OG image for
        the station (koncerty.astro), so it is the frame that stands for the evening off-site as
        well as on it. */
    heroImg: z.string().optional(),
    /** Extra black rising from the hero's bottom edge, 0–1, fading out by 60% height. The veil's
        standing gradients are shaped for a dark church interior, where the foot only has to seat
        the title; a frame carrying a SATURATED COLOUR in its foreground (Wołanie's red velvet
        seats) needs that foot deeper and taller, and needs it without touching the upper frame —
        a flat scrim would have dulled the raking light that is the reason to use the photograph.
        Per station: the six evenings have no single correct veil. */
    heroFoot: z.number().min(0).max(1).optional(),
    /** Where the subject ends in the 2:3 `-mobile` crop, as a fraction of its height from the top:
        the feet of the people, above a quiet floor. Set, a phone stands the subject on the type
        rather than running the type across it. Unset ⇒ the type sits over the frame, which suits a
        crop with no calm foot to give it. Read off the crop, so it moves when the crop is recut. */
    heroFloor: z.number().min(0).max(1).optional(),
    /** The hero's `object-position` on a landscape window, for a frame whose subject stands where
        the type hangs. A hero draws a 3:2 photograph wider than the window, and this spends that
        slack sideways: the heading column keeps the left, so a low first number moves the subject
        right of it. */
    heroPosition: z.string().optional(),
    /** The hero photograph's height against the hero on a landscape window, 1.15 when unset. A
        deeper frame lowers the subject and widens the slack `heroPosition` has to spend. */
    heroZoom: z.number().min(1.15).max(1.6).optional(),
    /** Where the subject stands on a landscape window, as a CSS position: the frame falls off to the
        site's dark around it. For a photograph lit brighter than the other evenings, where a veil
        from the foot would only blacken the people, who are already the darkest thing in it. */
    heroLight: z.string().optional(),
    /** The frame this concert wears OFF the site — the Open Graph image a pasted link previews
     *  with. photo() base name, 1.91:1, falling back to the hero when unset.
     *
     *  IT EXISTS BECAUSE THE HERO IS THE WRONG PICTURE FOR A LINK SOMEBODY FORWARDS. The hero is
     *  a photograph of the room, which is right above a title the page prints anyway and silent
     *  about the four facts a reader deciding whether to come actually needs — the day, the hour,
     *  the place and the door. A poster states all four and is a standing A-sheet, so it cannot
     *  BE the hero; mounted on its own ground at 1200x630 it is exactly the preview (web/
     *  poster-art.cjs). Set it on an evening that is still ahead, where a link is an invitation;
     *  a sung evening is a document and its hero is the honest frame for it. The one exception is
     *  a sung evening whose desktop hero was photographed before it (an empty room standing in
     *  for a concert that had not happened): there `share` names a 1.91:1 cut of a frame from the
     *  evening's gallery, and goes the day the hero itself is cut from the evening. */
    share: z.string().optional(),
    /** Framed poster — photo() base name. Absent for the liturgy plate. */
    poster: z.string().optional(),
    /** The poster's own name, and the accessible name of the button it becomes on all three
        surfaces that hang it. Optional in the schema, never absent in practice: each surface falls
        back to the chrome's template (i18n/content/koncert `poster.altFallback`) rather than open a
        nameless control. */
    posterAlt: z.string().optional(),
    /** Who drew the poster, as a FINISHED list of hands separated by " · " — no label, which the
        locale supplies (lib/photoCredit `designCredit`), and no translation, because these are
        names. It is printed only where the poster stands ALONE and large enough to be read, i.e.
        inside the frame it opens in (the landing's announcement, the station on /koncerty, the
        coda of /koncerty/[id]); a credit under a 300px thumbnail is a colophon none of those
        surfaces carries. An evening whose designer is not on record leaves it unset and the frame
        prints no line — never "archiwum zespołu", which is a claim about a camera and not about a
        drawing hand. */
    posterCredit: z.string().optional(),
    realizacja: z.string().optional(),
    spotify: z.string().url().optional(),
    /** The concert's outward links, labelled for /koncerty. A link that is coverage by somebody
        else (an article, a broadcast, a photo report) names its `outlet`, the masthead or channel
        as it names itself, never translated; /fundacja's register then prints it under the evening
        it covers. `on` is that evening's date, required where the concert has more than one
        (lib/foundationRecord fails the build on a missing or unmatched one). */
    links: z
      .array(
        z.object({
          label: z.string(),
          href: z.string().url(),
          outlet: z.string().optional(),
          on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        }),
      )
      .default([]),
    /** When true, /koncerty/[id] generates a dedicated page for this entry. */
    hasPage: z.boolean().default(false),
    /** The founder's own name for the programme, shown on the detail page instead of a
        bare work count (e.g. "Dziesięć spojrzeń — i bis"). Falls back to the label alone. */
    programLede: z.string().optional(),
    /** The dramaturgy of the evening — why THIS order. A short unsigned editorial lede that
        opens the programme ("kolejność jest częścią kompozycji"), grounded in the sequence
        itself, never in an invented quote. Rendered above the work list. */
    programArc: z.string().optional(),
    /** A quiet factual footnote for the WHOLE programme, rendered in the programme foot beside
        the standing texts/translations note. For what the work-list itself cannot carry — e.g.
        a touring concert whose instrumental interludes differed between evenings, so the list
        shows the ogniwa common to both. Facts only; the editorial voice belongs to programArc. */
    programNote: z.string().optional(),
    /** Overrides the standing provenance line under the programme ("Teksty łacińskie i
        oryginalne — z programów zespołu; przekłady polskie własne"). Set it whenever that
        sentence would not be true of THIS page — e.g. 9 Kart, whose Polish comes from the
        concert programme (the psalter the ensemble actually sang), not from us. Provenance is
        a claim like any other: it has to be right per page, so state less rather than guess. */
    textNote: z.string().optional(),
    /** The threshold of the evening — a short scene-setting beat rendered as a dark band right
        after the hero (place, hour, the rite of entry). Draws the reader across the doorway into
        the experience before the reflection. Grounded, never staged detail we can't attest. */
    prologue: z.string().optional(),
    /** Movements of the programme — the salvation-history acts the work-list is grouped into.
        Each program item names its movement `id`; the page emits an act header (Latin · Polish
        + one guiding line) whenever the movement changes. Empty ⇒ a flat list (back-compatible). */
    movements: z
      .array(
        z.object({
          id: z.string(),
          lat: z.string(),
          /** The act's name in the reader's language, under the Latin. */
          gloss: localized,
          line: z.string().optional(),
          /** A full-bleed dark scripture beat rendered BEFORE this act — the night nave
              returning mid-reading at a dramatic hinge. Use sparingly (earned pivots only). */
          interlude: z
            .object({
              lat: z.string(),
              gloss: localized.optional(),
              ref: scriptureRef.optional(),
            })
            .optional(),
        }),
      )
      .default([]),
    /** Self-hosted concert film (selected fragments), rendered in the shared custom player.
        `asset` is resolved through `lib/videos.ts`; `poster` is a photo() base name
        (falls back to the hero bg). `portrait` switches the player to the height-driven 9:16
        frame for phone-shot audience documents (their caption + note hang as a plaque beside
        it); `note` is the honest provenance line — which work, whose recording. */
    video: z
      .object({
        asset: z.enum(["landing-modal", "landing-wolanie"]),
        caption: z.string().optional(),
        note: z.string().optional(),
        poster: z.string().optional(),
        portrait: z.boolean().default(false),
      })
      .optional(),
    /** A short self-hosted reel of the evening's sound, played from a glyph in the hero and a bar
        fixed to the foot of the viewport. `asset` resolves through `lib/audio.ts`; `duration` is
        the file's length in seconds, printed before a byte of it has loaded (the player never
        preloads). Each chapter is an offset into the file and the INDEX of the work it belongs to
        in `program`, so its name is the programme's own in every locale and nothing here is copy. */
    excerpts: z
      .object({
        asset: z.enum(AUDIO_KEYS),
        duration: z.number().positive(),
        chapters: z
          .array(z.object({ at: z.number().nonnegative(), program: z.number().int().nonnegative() }))
          .min(1),
      })
      .optional(),
    /** Named "obsada" credits for the detail page — role → person (conductor, the Jesuit
        who gives the opening word, light direction…). Rendered as a quiet colophon block. */
    credits: z.array(credit).default([]),
    /** The evening's forces as a count and instruments, no names ("12 głosów · skrzypce ·
        organy"), where the cast is confirmed. Printed on the foundation's realisation sheet under
        the named performers; the names themselves stay in `credits` and `realizacja`, so a
        musician this line counts is not thereby named. */
    forces: localized.optional(),
    /** The performers of THIS evening — the singers as they stood that night, grouped by voice
        part, and the instrumentalists who played beside them, grouped by instrument; the page
        closes the voices with the conductor from `credits`. CONSENT SCOPE: names are cleared for
        concert pages ONLY — never reuse them on /o-nas, the landing or press materials. Line-ups
        are per-evening (guests, later departures), so never frame the list as the ensemble's
        fixed roster or "founders". `detail` glosses a group (e.g. which works the solo quartet
        joined); `note` is a quiet factual footnote for the whole block (e.g. the debut sung
        without fees). */
    roster: z
      .object({
        groups: z.array(rosterGroup.extend({ detail: z.string().optional() })),
        note: z.string().optional(),
      })
      .optional(),
    /** Every evening this programme was or will be sung — a tour, or a sung programme booked
        again. When present the detail page shows a "Wykonania" itinerary and JSON-LD emits one
        MusicEvent per item.

        A PERFORMANCE STATES ITS OWN EVENING. The fields mirror the row's evening fields and mean
        the same thing; while an item is the next evening ahead, `lib/cycle.upcomingStation` hands
        every announcing surface the row with that item laid over it, and an evening field the item
        leaves unset is UNSET for that evening — never inherited from the row, whose Facebook event,
        room and festival belong to another night.

        A row that has its own `date` as well keeps that evening as `dates[0]` (same day, venue and
        hour — refused otherwise): the row stays the record of the night it describes, and the
        items after it are the repeats. The copy fields are on the desk under
        `dates.<date>.<field>` (copydesk/contract.mjs). */
    dates: z
      .array(
        z
          .object({
            date: z.string(), // ISO YYYY-MM-DD
            venue: z.string(), // full venue + city
            time: z.string().optional(), // e.g. "20:00"
            endTime: z.string().optional(),
            /** Street address of THIS evening's venue — JSON-LD Place.address, same contract
                as the concert-level `address`. */
            address: z.string().optional(),
            /** Admission for THIS evening (see the concert-level `admission`). */
            admission: z.enum(["free", "paid"]).optional(),
            metaPlace: localized.optional(),
            venueNote: z.string().optional(),
            mapUrl: z.string().url().optional(),
            facebookEvent: z.string().url().optional(),
            festival,
            festivalNote: z.string().optional(),
            organizer: z.string().optional(),
            funding: z.string().optional(),
            invitation: z.string().optional(),
            poster: z.string().optional(),
            posterAlt: z.string().optional(),
            posterCredit: z.string().optional(),
            share: z.string().optional(),
            /** Who performs THIS evening, for a repeat sung by other people than the row's night:
                the row's `credits` and `roster` shapes, under the same consent scope. It speaks in
                the row's labels, never its own: every role and group must be one the row holds,
                since the page prints it from the row's desk key (refused below otherwise), which
                is also why a group carries no `detail` gloss here. The concert page leads with
                this cast while its evening is the one the page announces. */
            credits: z.array(credit).optional(),
            roster: z
              .object({ groups: z.array(rosterGroup), note: z.string().optional() })
              .strict()
              .optional(),
          })
          .strict(),
      )
      .default([]),
    /** Documentary photographs from the evening (detail page gallery + the /obrazy archive).
        Each `img` is a bare photo() base name; missing files are skipped at build
        (photoOptional), so a slot can be declared before the image is uploaded.

        THE UNIT IS THE RUN, NOT THE FRAME. Consecutive entries sharing (moment, venue, date)
        form one run — the rehearsal, or a single city of a tour — and it is the RUN that carries
        an inscription on both surfaces (lib/galleryRuns). Everything a whole run shares is
        therefore stated per frame and read once: the place is not a sentence repeated under
        fifteen photographs, which is what these captions were before 2026-08-08. Frames are
        stored in the order they were taken, because the run boundary is derived from adjacency.

        `credit` is the photographer, and it is a FIELD rather than a substring of `caption`
        for the same reason: the gallery foot gathers the evening's photographers into one
        colophon and the lightbox sets the name in its own voice. It names a hand from OUTSIDE
        the ensemble, and an entry with neither `credit` nor `source` was taken by the ensemble
        itself — every surface prints that as "archiwum zespołu" (lib/photoCredit) instead of
        leaving the frame unattributed. Absence is therefore a claim rather than a gap, so a
        third-party frame always carries one of the two. */
    gallery: z
      .array(
        z.object({
          img: z.string(),
          alt: z.string().optional(),
          /** A note about THIS photograph and no other — the rare frame whose own subject needs
              stating. It is NOT the place: a caption that repeats across a run belongs in
              `venue`/`date`, where it is read once. Empty across the archive today, and that is
              the correct resting state rather than a gap to fill. */
          caption: z.string().optional(),
          credit: z.string().optional(),
          /** The outlet a frame comes from, where no individual photographer is on record —
              a title's own coverage of the evening. Held apart from `credit` because "fot."
              over a masthead credits it with an authorship nobody claimed; the surfaces label
              it "źródło:" and print it after the hands. Set one or the other, never both. */
          source: z.string().optional(),
          /** Which run this frame belongs to. `rehearsal` is set only where true — a rehearsal
              held in the concert's own church would otherwise merge into the evening itself,
              which venue alone cannot prevent. */
          moment: z.enum(["rehearsal", "concert"]).default("concert"),
          /** Display venue for this frame, set only where the evening had more than one — on a
              tour, which city a photograph comes from is a fact about the PHOTOGRAPH and cannot
              be derived from `dates`. Falls back to the concert's own `venue`. Deliberately
              shorter than `dates[].venue`, which carries the legal name for JSON-LD; this one is
              read in a run's inscription at 26px. */
          venue: z.string().optional(),
          /** ISO date (YYYY-MM-DD) of the evening this frame documents — again only where the
              concert has several. Falls back to the concert's `date`; a run whose date resolves
              to nothing prints its place alone rather than inventing one. */
          date: z.string().optional(),
          /** Opens its run as the PLATE on /obrazy — one photograph at up to 904px against the
              rest of the run at a third of that. The default is the run's first frame, which is
              right for nine of the ten runs because a run opens where the evening did. Set this
              only where the default is measurably wrong, and measure before setting it: the one
              case is `kd-hymn-0`, which led its run at mean luma 9 and p90 24 — a black
              rectangle standing 698px tall. Same lever, for the same reason, as `Path.frame` on
              the landing band (docs/specs/web-imagines-spec.md §8). */
          plate: z.boolean().default(false),
        }),
      )
      .default([]),
    /** Verbum — the spoken threshold word: the live introduction given before the music
        begins (rite 01 on /koncerty). Distinct from `reflection` (the conductor's own
        authored note): this is someone else's live voice, transcribed and lightly edited
        for readability — edits are subtractive/corrective only, never paraphrase, and the
        page discloses the editing in a micro note. `quote` is a verbatim excerpt for the
        prominent blockquote; `text` is the full transcript behind a native reveal,
        `\n\n`-separated into paragraphs; `bridge` is OUR unsigned hand-off line closing
        the section (editorial register, not the speaker's). CONSENT: speaker consent
        covers the concert page — do not lift quotes to the landing or /koncerty without
        asking again. A film of the word (if any) joins later as a player under the
        transcript once its asset lands in assets/videos. */
    verbum: z
      .object({
        /** The speaker's name and title alone — "o." is "Fr" in English and "P." in French, so it
            is copy. The evening's date is appended from the concert's own `date` at render. */
        speaker: localized,
        quote: z.string(),
        text: z.string(),
        bridge: z.string().optional(),
      })
      .optional(),
    /** Florent-authored single reflection paragraph (concert page). */
    reflection: z.string().optional(),
    /** Author attribution for the reflection paragraph. */
    reflectionAttribution: z.string().optional(),
    /** OUR editorial bridge paragraph — rendered UNSIGNED, beneath the signed `reflection`.
        Never place editorial prose under `reflectionAttribution` (see concert-pages spec §1). */
    reflectionNote: z.string().optional(),
    /** Latin epigraph that opens the concert page (typically a biblical source). */
    inscriptio: z.string().optional(),
    /** The epigraph in the reader's language. Note that this slot ALSO carries a standalone
        editorial gloss where a work has no `inscriptio` at all ("tekst: H. M. MacGill (1876)",
        "aranżacja współczesna kolędy polskiej") — those entries are notes, not translations, and
        must be rendered per locale rather than translated back against a Latin that isn't there. */
    inscriptioGloss: localized.optional(),
    /** Structural citation for the inscription — see the `scriptureRef` note above. */
    inscriptioRef: scriptureRef.optional(),
    /** Optional in-page pull-quote (composer or director on a single work). */
    pullQuote: z
      .object({
        text: z.string(),
        attribution: z.string(),
        about: z.string().optional(),
      })
      .optional(),
    /** The piece that RETURNS through the evening, declared once.
     *
     *  WHY IT IS DECLARED AND NOT COUNTED. A return is carried in the programme by `clasp` — one
     *  row per return — and /koncerty/[id] prints every one of them, because that page IS the
     *  programme book. The compact list on /koncerty prints none, and must not: nine
     *  "Miserere — część N" rows inside a station's disclosure are a drum roll, not a contents
     *  list. So the evening states the return once and that list marks it.
     *
     *  `times` is how many times the piece sounds across the evening. It is authored because it
     *  cannot be derived: 9 Kart's returns are nine differently-labelled clasps, and Pochwała's
     *  opening episode is not a clasp at all — it precedes work 01 and has nothing to hang on.
     *
     *  `numbered` says whether the returning piece is one of the numbered works, and the two
     *  cases render differently. True ⇒ the row already in the programme takes the mark (9 Kart:
     *  the Miserere is work 01 and returns in nine parts). False ⇒ the piece stands OUTSIDE the
     *  numbering and the list grows one unnumbered row at its head (Pochwała: Spiegel im Spiegel
     *  opens the evening and is the mirror of the programme rather than a work in it). The
     *  superRefine below holds that claim against the programme, so neither case can be asserted
     *  by hand and quietly contradicted by the work list. */
    ritornello: z
      .object({
        composer: z.string(),
        years: z.string().optional(),
        work: z.string(),
        year: z.string().optional(),
        times: z.number().int().min(2),
        numbered: z.boolean().default(false),
      })
      .strict()
      .optional(),
    program: z
      .array(
        z.object({
          /** As printed. An attribution in words ("Anonim / aranż. Brian Kay") or a name Polish
              spells its own way is rendered per locale by lib/programmeTerms. */
          composer: z.string(),
          /** Composer life-dates as a single string, e.g. "1942–2019" or "ur. 1973"; the
              qualifiers are lib/programmeTerms' closed vocabulary, and an unknown one fails the
              build. */
          years: z.string().optional(),
          /** The work as it is printed, and copy (`program.<i>.workHtml` on the desk). Plain text
              with ONE allowance: `<em>` around a foreign title standing inside a vernacular
              phrase ("Ménétrier z cyklu <em>Impressions d'enfance</em> op. 28"), which is the
              only emphasis a work line has ever needed. Every surface renders this field as
              markup and the press pack flattens it (lib/plainText), so nothing else may be
              written here. */
          work: z.string(),
          /** Year of composition, with the qualifiers lib/programmeTerms renders per locale
              ("ok. 1638", "XVI w.", "oprac. Paul Drayton 2019"). */
          year: z.string().optional(),
          /** Movement `id` this work belongs to (see concert-level `movements`). Consecutive
              items sharing an id sit under one act header. */
          movement: z.string().optional(),
          /** Vocal scoring as printed in the score, e.g. "a 8", "a 12 · SAATBB + SAATBB"; the
              instruments ("skrzypce i organy") are words lib/programmeTerms renders per locale. */
          voicing: z.string().optional(),
          /** Duration as printed, e.g. "10′". */
          duration: z.string().optional(),
          /** Where the work stands in THIS programme — one clause, two short sentences at most,
              and the only field that changes when a work is sung again in another evening.
           *
           *  IT EXISTS BECAUSE ONE FIELD WAS DOING TWO JOBS. `note` used to carry both what a work
           *  is and what it does here, so reusing a work meant copying a paragraph and appending a
           *  new tail to it — four works on this page came over from `wolanie-gor` that way, one of
           *  them with no tail at all, and the tails converged on a single move repeated like a
           *  checklist. Split, the facts are shared honestly (a poem's author does not change
           *  between concerts) and only this clause is written and translated afresh.
           *
           *  Write it in the present and make it true of the sung evening as well: a page turns
           *  from invitation to record on the first deploy after its date, and nothing that
           *  survives that turn may be phrased so the turn falsifies it.
           *
           *  A reading, not a scheme. Where a programme has an organising text, cite it only where
           *  the work genuinely turns it over; the same citation hung on work after work stops
           *  being a reading (docs/koncert-pochwala-stworzenia §3). */
          locus: z.string().optional(),
          /** What the work IS, independent of the programme it stands in — where it comes from,
              how it is scored, whose words it sets (drawn from the ensemble's own programme book,
              factual, never a fabricated quote). Two evenings singing one work may carry the same
              `note` word for word, because the fact is the same; what it does differently belongs
              in `locus`. Rendered as a quiet programme-book gloss. */
          note: z.string().optional(),
          /** A rubric — what HAPPENED in the room while this work sounded, printed the way a
              missal prints its instructions: not what was sung, but what was done. Reserved for
              an action the ensemble's own run-sheet wrote against the work ("OTWARCIE OŁTARZA
              podczas utworu" — the Veit Stoss altarpiece opening under Elgar's Lux aeterna).
              It is a stage direction, so keep it short, past-tense and attestable: prose about
              the work belongs in `note`, and an action BETWEEN works is a `clasp`. */
          rubric: z.string().optional(),
          /** Sung text in the original language (Latin / German / English…), verbatim. Store
              as a YAML block scalar to preserve line breaks. */
          text: z.string().optional(),
          /** The sung text in the reader's language, per locale. Where a canonical published
              translation of a hymn exists, use it and credit it rather than inventing one — an
              invented English of "Es ist ein Ros'" reads as an error to anyone who knows the
              repertoire. Store as a YAML block scalar under each locale key. */
          textGloss: localized.optional(),
          /** A clasp/refrain label rendered as a slim hairline row AFTER this item — used for
              "9 Kart", where Miserere returns between the psalms (e.g. "Miserere — część II"). */
          clasp: z.string().optional(),
          /** The words the clasp actually sang, verbatim — for a clasp that is a performed
              fragment rather than a mere marker ("Przerwa" carries none). In 9 Kart each return
              of the Miserere brings the next two verses of Psalm 51, so the psalm runs across
              the whole programme exactly as the evening distributed it. Store as a block scalar. */
          claspText: z.string().optional(),
          /** The clasp's words in the reader's language, per locale. */
          claspTextGloss: localized.optional(),
          /** Liturgical incipit / source verse in Latin (concert page only). */
          inscriptio: z.string().optional(),
          /** The incipit in the reader's language — or, where there is no `inscriptio`, the
              work's standalone editorial gloss (see the concert-level field). */
          inscriptioGloss: localized.optional(),
          inscriptioRef: scriptureRef.optional(),
          bis: z.boolean().default(false),
        }),
      )
      .default([]),
  })
  /**
   * The landing's WHERE tile is DERIVED — it counts the evenings the register's five concerts
   * stood and names the places they stood in, so that a sixth concert adds itself instead of
   * rotting a hand-kept number (EnsembleSection). Both halves of that derivation read this file
   * and neither can tell a mistake from data, which is why they are guarded here rather than
   * described in a comment the person editing the YAML never opens.
   *
   * The failure both rules prevent is the same one and it is silent: the tile still renders, the
   * build still passes, and the page states something false about where this ensemble has sung.
   * That is the class of drift `lib/litany` refuses by failing the build over an ambiguous
   * surname, and this tile was the one derivation on the landing with no such floor.
   */
  .superRefine((concert, ctx) => {
    // The dateline is now half data and half copy, and the data half has two possible homes: an
    // ISO `date` the formatter renders, or a `dateLabel` for an evening whose day is genuinely
    // vague. With neither, the hero prints a place and no moment at all — and it prints it
    // cleanly, which is the same silent class of failure the venue rules below refuse.
    if (!concert.date && !concert.dateLabel) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["date"],
        message:
          "A concert needs a `date` to format, or a `dateLabel` where the day is vague (a season," +
          " a bare year) — otherwise its dateline prints a place with no moment.",
      });
    }

    // A returning piece is marked on the work list in one of two places, and `numbered` is the
    // only thing that decides which. Asserted wrongly it fails SILENTLY: `numbered: true` with no
    // matching work marks nothing at all, and `false` on a work that IS in the programme prints
    // the piece twice — once unnumbered at the head, once in its own place.
    if (concert.ritornello) {
      const { composer, work, numbered } = concert.ritornello;
      const inProgramme = concert.program.some((p) => p.composer === composer && p.work === work);
      if (numbered !== inProgramme) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ritornello", "numbered"],
          message: numbered
            ? `\`numbered: true\` says "${composer} — ${work}" is one of the numbered works, but` +
              ` no programme item names it. Correct the spelling, or drop the flag so the piece` +
              ` stands as its own unnumbered row.`
            : `"${composer} — ${work}" IS in the programme, so it would be printed twice. Set` +
              ` \`numbered: true\` to mark the row it already has.`,
        });
      }
    }

    // A row with its own evening AND a dates[] list is a programme sung again: the row is the
    // record of its first night, and lib/cycle tells that night from the repeats by its date. A
    // first item that disagrees with the row would make one evening two, and the itinerary,
    // the JSON-LD and the landing's count would each believe a different one.
    const opening = concert.dates[0];
    if (
      concert.date !== undefined &&
      opening !== undefined &&
      (opening.date !== concert.date || opening.venue !== concert.venue || opening.time !== concert.time)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["dates", 0],
        message:
          `${concert.title}: dates[0] must be the row's own evening (${concert.date}, ` +
          `${concert.time ?? "no hour"}, "${concert.venue ?? ""}") — the row is the record of that` +
          ` night and the items after it are its repeats.`,
      });
    }

    // A repeat's cast speaks in the row's labels (see `dates[].roster`). A role or group the row
    // does not hold has no desk key, so the English and French pages would print it in Polish
    // with nothing on the desk to say so. The row's own evening keeps its cast on the row.
    const rowRoles = new Set(concert.credits.map((cr) => cr.role));
    const rowGroups = new Set((concert.roster?.groups ?? []).map((g) => g.voice));
    for (const [index, item] of concert.dates.entries()) {
      if (item.date === concert.date && (item.credits || item.roster)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["dates", index],
          message: `${concert.title}: the row's own evening keeps its cast in the row's \`credits\` and \`roster\`.`,
        });
      }
      for (const [at, cr] of (item.credits ?? []).entries()) {
        if (!rowRoles.has(cr.role)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["dates", index, "credits", at, "role"],
            message: `"${cr.role}" is not a role in ${concert.title}'s own \`credits\`, so it has no translation.`,
          });
        }
      }
      for (const [at, group] of (item.roster?.groups ?? []).entries()) {
        if (!rowGroups.has(group.voice)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["dates", index, "roster", "groups", at, "voice"],
            message: `"${group.voice}" is not a group in ${concert.title}'s own \`roster\`, so it has no translation.`,
          });
        }
      }
    }

    // A per-date venue is ONE evening in ONE place by definition, so a slash there is a tour
    // written into a single row — it would be counted once and named by its last city alone.
    for (const [index, date] of concert.dates.entries()) {
      if (date.venue.includes("/")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["dates", index, "venue"],
          message:
            `"${date.venue}" names more than one place. A dates[] row is one evening — give each` +
            ` its own row, so the landing counts the evenings it actually stood.`,
        });
        continue;
      }
      const tail = placeTail(date.venue);
      if (!PLACE_TAIL.test(tail)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["dates", index, "venue"],
          message:
            `"${date.venue}" must end with its town — the landing prints everything after the` +
            ` last comma as a place name, and here that is "${tail}".`,
        });
      }
    }

    if (concert.venue === undefined || concert.dates.length > 0) return;
    // With no dates[] the concert-level venue IS the evening, so a slash-joined line collapses a
    // tour into one night: 9 Kart's own "Kraków / Łódź / Rybnik" would count once and name Rybnik.
    if (concert.venue.includes("/")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["venue"],
        message:
          `"${concert.venue}" names more than one place, so this concert needs a dates[] row per` +
          ` evening — without them the landing counts it as a single night in the last city.`,
      });
      return;
    }
    const tail = placeTail(concert.venue);
    if (!PLACE_TAIL.test(tail)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["venue"],
        message:
          `"${concert.venue}" must end with its town — the landing prints everything after the` +
          ` last comma as a place name, and here that is "${tail}".`,
      });
    }
  }),
});

/** The catalogue holds no copy: composers, work titles and datings are names and structure. An
 *  era's heading and span are labels printed by two surfaces (/koncerty and the landing's litany
 *  plate) and live in `i18n/content/repertuar.ts` in all three locales — `eraName(id, locale)`. */
const repertoire = defineCollection({
  loader: file("src/content/repertoire.yaml"),
  schema: z.object({
    order: z.number(),
    entries: z.array(
      z.object({
        composer: z.string(),
        years: z.string().optional(),
        works: z.array(z.object({ title: z.string(), year: z.string().optional() })),
      }),
    ),
  }),
});

export const collections = { concerts, repertoire };
