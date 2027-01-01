// @ts-check
/**
 * @file contract.mjs
 * @description The key contract: which text in `concerts.yaml` is COPY, what its stable key is,
 *  what an editor sees it called, and in what order it is read. This table is the real output of
 *  the extractor stage — `extract.mjs` is a walk over it — and it is the thing §4 of the copy-desk
 *  spec means by "the key must be derivable in BOTH directions": the extractor builds the key from
 *  a path here, and `apply-copy` finds the path from the key.
 *
 *  THREE RULES THIS FILE HOLDS.
 *
 *  1. **Declaration order IS reading order.** `order` is a counter over this list, so the desk
 *     renders a concert in the sequence /koncerty/[id] prints it — hero, próg, słowo, refleksja,
 *     program, cytat, głosy, zapis, obrazy, koda — and the two fields that appear on OTHER pages
 *     (the /o-nas milestone) sit at the end and say so in their label. Re-ordering this list
 *     re-orders the desk; it never changes a key.
 *  2. **`scope` is never written here.** It is `scope_from_key` on the backend and the first two
 *     parts of the key everywhere else. A scope this file could set would be a second, quietly
 *     divergent answer to "which page is this on".
 *  3. **Every field in the file is accounted for, in one of the two tables.** `NOT_COPY` is not
 *     documentation — `extract.test.mjs` walks the YAML and fails if a path appears that neither
 *     table names. A field added to a concert without a decision about whether it is copy is
 *     exactly the trap §7 records (`movements[].pl` was a locale wearing a nested key), and this
 *     is the only place that trap can be caught mechanically.
 *
 *  WHERE A TRANSLATION LIVES. Polish is the only locale `concerts.yaml` holds (spec §8, option b):
 *  `en` and `fr` are read from and written to the per-locale overlay files (`concerts.en.yaml`,
 *  `concerts.fr.yaml`) under these same dotted keys, so the Polish source file is never
 *  restructured again and `apply-copy`'s line-level path — the one operation that can destroy the
 *  corpus — only ever REPLACES a Polish scalar in place. `shape` therefore says how the extractor
 *  READS a Polish value, not where its translation goes: `map` is one of the `*Gloss` locale maps
 *  stage A introduced, whose `en`/`fr` slots are now empty by rule and whose Polish sits at `.pl`.
 *  Stage C3 emptied the last exception, the `about.en`/`about.fr` block, into the overlays.
 * @module copydesk/contract
 */

/**
 * @typedef {object} Field
 * @property {string|null} path Path to the value inside the list entry; `null` means the entry
 *  itself is the scalar (`facts[]`).
 * @property {string} key Key part appended after the entry's own part; `""` for a bare scalar.
 * @property {string} label What the editor sees, appended to the list's label.
 * @property {"plain"|"map"} [shape] `map` = the path ends at `.pl` of a `LocalizedText`.
 * @property {string} [note] A constraint the translator has to know about this field.
 */

/**
 * @typedef {object} Entry
 * @property {"field"|"list"} kind
 * @property {string} path Dotted path from the concert root (`verbum.quote`, `program`).
 * @property {string} [key] Key part; defaults to `path`.
 * @property {string} label
 * @property {"plain"|"map"} [shape]
 * @property {string} [note]
 * @property {string|null} [keyBy] For a list: the entry field carrying a stable id, or `null` to
 *  key by position.
 * @property {Field[]} [fields] For a list.
 */

/**
 * KEYING A LIST. Where the data already carries a stable identifier that is NOT itself copy, the
 * key uses it — `gallery[].img` and `movements[].id` — so inserting a frame or an act re-keys
 * nothing. Everywhere else the key is the position, which is stable only under APPEND: inserting a
 * work in the middle of a programme silently re-keys every work below it, and the desk loses their
 * proposals and their first-seen date. That is a real cost, accepted here because a past concert's
 * programme does not gain a work, and guarded in stage C2 rather than prevented: a run that
 * retires many keys at once has the signature of a shifted list and must say so loudly instead of
 * pruning quietly. `roster.groups[].voice` and `credits[].role` look like natural keys and are
 * not — they are the very values an editor is about to translate.
 *
 * @type {readonly Entry[]}
 */
export const CONCERT_CONTRACT = [
  // ── Hero ────────────────────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "title",
    label: "Tytuł koncertu",
    // The ONE fact this corpus used to hold in two homes: `about.en.title` was the English of
    // this exact string. This key owns it now, in the overlay, and the /o-nas milestone reads it
    // from there. Nothing else in `about` duplicated a concert field — `about.place` ("Bazylika
    // NSPJ · Kraków") and `metaPlace` ("Bazylika NSPJ, Kraków") are different lines for different
    // surfaces, and `about.blurb` is a shorter register than `essence`.
  },
  {
    kind: "field",
    path: "subtitle.pl",
    key: "subtitle",
    label: "Podtytuł (dorobek na /fundacja)",
    shape: "map",
    note: "What the programme was about, printed after the title and a dash in the foundation's record.",
  },
  { kind: "field", path: "metaPlace.pl", key: "metaPlace", label: "Nagłówek · miejsce", shape: "map" },
  {
    kind: "field",
    path: "dateLabel.pl",
    key: "dateLabel",
    label: "Nagłówek · określenie czasu",
    shape: "map",
    note: "Copy, not a date — used only where the day is genuinely vague (\"jesień 2025\").",
  },
  {
    kind: "field",
    path: "inscriptioGloss.pl",
    key: "inscriptioGloss",
    label: "Inskrypcja · przekład",
    shape: "map",
    note:
      "Two jobs in one slot (§6a): the vernacular of the Latin above it where there IS an " +
      "`inscriptio`, and a standalone editorial note where there is not. Render the second per " +
      "locale rather than translating it back against a Latin that is not there.",
  },
  {
    kind: "field",
    path: "inscriptioRef.source.pl",
    key: "inscriptioRef.source",
    label: "Inskrypcja · źródło",
    shape: "map",
    note:
      "A named source, not a verse: \"Salve Regina\" stays itself, \"Introit Requiem\" is " +
      "\"Requiem Introit\" in English. Knowing which is which is part of the job.",
  },
  { kind: "field", path: "essence", label: "Esencja (hero i karta na /koncerty)" },
  {
    kind: "field",
    path: "invitation",
    label: "Zaproszenie (pasmo „Najbliższy wieczór” na landingu)",
    note:
      "A SECOND text about the same evening, and the only one addressed to a reader who has not " +
      "decided to come. `essence` is the programme note the station speaks on /koncerty; this is " +
      "the invitation the landing speaks under the poster. Translate it as an invitation — the " +
      "two must not converge into one paraphrase. It never restates the title, place, date, hour " +
      "or admission, which the band prints beside it from the structured fields.",
  },
  { kind: "list", path: "facts", keyBy: null, label: "Fakt", fields: [{ path: null, key: "", label: "" }] },

  // ── Wejście ─────────────────────────────────────────────────────────────────────────────────
  // The door band of an evening still ahead. Everything else it prints — day, hour, place,
  // address, admission, the festival's name — is a structured field and not on this desk.
  {
    kind: "field",
    path: "venueNote",
    label: "Wejście · która sala",
    note:
      "The practical fact a reader standing at the address still needs (\"Kościół górny\"), so " +
      "render it as a sign would, not as prose. Names of rooms follow local usage rather than the " +
      "Polish word order.",
  },
  {
    kind: "field",
    path: "festivalNote",
    label: "Wejście · o festiwalu",
    note:
      "Somebody else's event, described in our voice: what the edition is about and how it rhymes " +
      "with this programme, then a full stop. Carry NO appeal on the organiser's behalf in any " +
      "locale, and keep the festival's own name as written — it is a proper name (see NOT_COPY).",
  },
  {
    kind: "field",
    path: "funding",
    label: "Wejście · finansowanie",
    note:
      "The public body's credit as the organiser prints it (\"Partner: Miasto Poznań\"), under the " +
      "festival block. Keep its label word; translate plainly.",
  },

  // ── Kolejne wykonanie ───────────────────────────────────────────────────────────────────────
  // A programme sung again announces its next evening with that evening's own words (lib/cycle
  // lays them over the row while it is ahead). Keyed by the evening's ISO date, which is identity
  // and never copy, so a performance added later re-keys nothing.
  {
    kind: "list",
    path: "dates",
    keyBy: "date",
    label: "Wykonanie",
    fields: [
      { path: "metaPlace.pl", key: "metaPlace", label: "miejsce w nagłówku", shape: "map" },
      {
        path: "venueNote",
        key: "venueNote",
        label: "wejście · która sala",
        note: "The practical fact a reader at the address still needs; render it as a sign would.",
      },
      {
        path: "invitation",
        key: "invitation",
        label: "zaproszenie",
        note:
          "The invitation for THIS evening of the programme, on the landing and the door band while " +
          "it is ahead. Same rules as the concert's own `invitation`: an invitation, never a " +
          "restatement of the place, date, hour or admission the band prints beside it.",
      },
      {
        path: "festivalNote",
        key: "festivalNote",
        label: "wejście · o cyklu lub festiwalu",
        note:
          "Somebody else's event in our voice: what it is, then a full stop. No appeal on the " +
          "organiser's behalf; the frame's own name stays as written (NOT_COPY).",
      },
      {
        path: "funding",
        key: "funding",
        label: "wejście · finansowanie",
        note:
          "The public body's credit, label and name (\"Partner: Miasto Poznań\"). Keep the label " +
          "word; the city's name follows local usage (Poznań stays Poznań).",
      },
      { path: "posterAlt", key: "posterAlt", label: "plakat · opis alternatywny" },
      {
        path: "roster.note",
        key: "roster.note",
        label: "skład · nota",
        note: "Which evening the line-up is, as the concert's own `roster.note` says it for its night.",
      },
    ],
  },

  // ── Próg wieczoru ───────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "prologue", label: "Próg wieczoru" },

  // ── Słowo wprowadzające ─────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "verbum.speaker.pl",
    key: "verbum.speaker",
    label: "Słowo · mówca",
    shape: "map",
    note: "The name and title alone — \"o.\" is \"Fr\" in English and \"P.\" in French. The date is appended at render.",
  },
  { kind: "field", path: "verbum.quote", label: "Słowo · cytat" },
  { kind: "field", path: "verbum.text", label: "Słowo · transkrypcja" },
  { kind: "field", path: "verbum.bridge", label: "Słowo · przejście" },

  // ── Refleksja ───────────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "reflection", label: "Refleksja" },
  {
    kind: "field",
    path: "reflectionAttribution",
    label: "Refleksja · podpis",
    note:
      "CARRIES A POLISH DATE (\"· 20 stycznia 2024\"), which §6a's sweep missed. Until it is " +
      "split the way `verbum.speaker` was, a translator must render the month — and it will " +
      "drift from the concert's own `date`.",
  },
  { kind: "field", path: "reflectionNote", label: "Refleksja · nota redakcji" },

  // ── Program ─────────────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "programLede", label: "Program · nazwa wieczoru" },
  { kind: "field", path: "programArc", label: "Program · lede" },
  {
    kind: "field",
    path: "ritornello.work",
    key: "ritornello.workHtml",
    label: "Program · utwór powracający",
    note: "Read the note on `program.<i>.workHtml`: the same rules, for the piece the evening returns to.",
  },
  {
    kind: "list",
    path: "movements",
    keyBy: "id",
    label: "Akt",
    fields: [
      { path: "gloss.pl", key: "gloss", label: "nazwa", shape: "map" },
      { path: "line", key: "line", label: "wers prowadzący" },
      { path: "interlude.gloss.pl", key: "interlude.gloss", label: "interludium · przekład", shape: "map" },
      {
        path: "interlude.ref.source.pl",
        key: "interlude.ref.source",
        label: "interludium · źródło",
        shape: "map",
      },
    ],
  },
  {
    kind: "list",
    path: "program",
    keyBy: null,
    label: "Program",
    fields: [
      {
        path: "work",
        key: "workHtml",
        label: "utwór",
        note:
          "The work as the programme prints it. An original title stays exactly as written in " +
          "every locale (Latin, German, English and Polish originals alike), and so do catalogue " +
          "numbers (BWV, WAB, SWV). Translate only what the house wrote around it: a description " +
          "(\"z opery\", \"z cyklu\", \"hymn z Finlandii\"), a Polish rendering of a foreign title " +
          "(\"Fantazja i fuga g-moll\"), \"oprac.\" (arr.) and \"op. 38 nr 3\" (Op. 38 No. 3, " +
          "op. 38 nº 3). Keep `<em>` around a title standing inside such a phrase. The composer, " +
          "the dates and the scoring beside it are not on the desk: lib/programmeTerms prints them.",
      },
      { path: "inscriptioGloss.pl", key: "inscriptioGloss", label: "incipit · przekład", shape: "map" },
      { path: "inscriptioRef.source.pl", key: "inscriptioRef.source", label: "incipit · źródło", shape: "map" },
      {
        path: "locus",
        key: "locus",
        label: "miejsce w programie",
        note:
          "Where the work stands in THIS evening, and the one field that is written afresh when a " +
          "work returns in another programme — so translate it as a reading, not as a label. It " +
          "sits beside the work on the page while the `note` under it opens; keep it as short in " +
          "the target language. Present tense, and true of the sung evening too: the page turns " +
          "from invitation to record on its own.",
      },
      {
        path: "note",
        key: "note",
        label: "nota",
        note:
          "What the work IS, not what it does here — so two evenings singing one work may carry " +
          "this word for word, and a translation already accepted for the other evening is the " +
          "right answer here rather than a fresh paraphrase of it.",
      },
      {
        path: "rubric",
        key: "rubric",
        label: "rubryka",
        note: "A stage direction, printed as a missal prints one: short, past tense, attestable.",
      },
      {
        path: "textGloss.pl",
        key: "textGloss",
        label: "tekst · przekład",
        shape: "map",
        note:
          "Where a canonical published translation of the hymn exists, use it and credit it " +
          "rather than inventing one; where its author died under 70 years ago, flag the rights " +
          "question instead of pasting.",
      },
      { path: "clasp", key: "clasp", label: "klamra" },
      { path: "claspTextGloss.pl", key: "claspTextGloss", label: "klamra · przekład", shape: "map" },
    ],
  },
  { kind: "field", path: "programNote", label: "Program · nota do całości" },
  { kind: "field", path: "textNote", label: "Program · nota o tekstach" },
  {
    kind: "list",
    path: "credits",
    keyBy: null,
    label: "Obsada",
    fields: [{ path: "role", key: "role", label: "rola" }],
  },
  {
    kind: "field",
    path: "forces.pl",
    key: "forces",
    label: "Obsada · liczebnie (metryka na /fundacja)",
    shape: "map",
    note: "A count and the instruments, no names (\"12 głosów · skrzypce · organy\"). Keep the figure and the order.",
  },

  // ── Cytat ───────────────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "pullQuote.text", label: "Cytat · treść" },
  { kind: "field", path: "pullQuote.attribution", label: "Cytat · podpis" },
  { kind: "field", path: "pullQuote.about", label: "Cytat · o czym" },

  // ── Głosy wieczoru ──────────────────────────────────────────────────────────────────────────
  {
    kind: "list",
    path: "roster.groups",
    keyBy: null,
    label: "Głosy",
    fields: [
      { path: "voice", key: "voice", label: "grupa" },
      { path: "detail", key: "detail", label: "dopisek" },
    ],
  },
  { kind: "field", path: "roster.note", label: "Głosy · nota" },

  // ── Zapis wieczoru ──────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "video.caption", label: "Zapis · podpis" },
  { kind: "field", path: "video.note", label: "Zapis · proweniencja" },

  // ── Obrazy wieczoru ─────────────────────────────────────────────────────────────────────────
  {
    kind: "list",
    path: "gallery",
    keyBy: "img",
    label: "Obraz",
    fields: [
      {
        path: "alt",
        key: "alt",
        label: "opis alternatywny",
        note: "621 words of it across the corpus. Leaving it Polish on the English page is an accessibility regression, not a cosmetic one.",
      },
      { path: "caption", key: "caption", label: "podpis" },
    ],
  },

  // ── Koda ────────────────────────────────────────────────────────────────────────────────────
  { kind: "field", path: "posterAlt", label: "Plakat · opis alternatywny" },
  {
    kind: "field",
    path: "realizacja",
    label: "Koda · realizacja",
    note: "A label and a name in one string (\"Skrzypce: Radu Ropotan\"). The label translates; the name never does.",
  },
  {
    kind: "list",
    path: "links",
    keyBy: null,
    label: "Odnośnik",
    fields: [{ path: "label", key: "label", label: "etykieta" }],
  },

  // ── Poza stroną koncertu ────────────────────────────────────────────────────────────────────
  {
    kind: "field",
    path: "occasion",
    label: "/fundacja · co to była za Msza",
    note: "Under a sung Mass's place on the foundation's page: what the ensemble sang for the first time, for whose jubilee, who presided and who preached. Facts only, in plain sentences.",
  },
  { kind: "field", path: "about.place", label: "/o-nas · miejsce kamienia milowego" },
  { kind: "field", path: "about.blurb", label: "/o-nas · nota kamienia milowego" },
];

/**
 * Everything else in `concerts.yaml`, with the reason it is not copy. Paths use `[]` for an array.
 *
 * The point of writing them down is the test: a path in the file that is in NEITHER table fails
 * the extractor's suite, so a new field cannot enter the corpus without somebody deciding which of
 * §5's two meanings its name carries. Three groups recur — a foreign original (printed unchanged
 * in every locale), a proper name, and a structured fact the page FORMATS rather than prints.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const NOT_COPY = {
  id: "identity — it is the first half of every key on this page",
  order: "sequence of the cycle",
  cycle: "flag — is this evening one of the numbered stations (lib/cycle)",
  latin: "the station's Latin name — content, printed unchanged in every locale",
  hasPage: "flag",
  variant: "layout enum",
  reverse: "layout flag",
  accent: "colour token",
  bg: "asset name",
  heroImg: "asset name",
  heroFoot: "veil depth, 0–1",
  heroFloor: "line in the phone crop, 0–1",
  heroPosition: "CSS object-position",
  heroZoom: "photograph height against the hero",
  heroLight: "CSS position of the subject",
  poster: "asset name",
  share: "asset name — the Open Graph frame",
  posterCredit:
    "the hands that drew the poster — names, separated by \" · \". The LABEL in front of them is" +
    " chrome and is supplied per locale (lib/photoCredit `designCredit`), which is why the field" +
    " itself carries none and is not on the desk.",
  "festival.name": "a proper name — the festival is somebody else's entity and keeps its own name",
  "festival.url": "URL",
  "festival.kind": "enum — festival or concert series; the words around the name are chrome",
  "festival.role": "enum — the evening's confirmed place in the festival; its wording is /fundacja's copy",
  organizer: "a proper name — the outside organiser, JSON-LD only",
  "ritornello.composer": "a person's name — the attributions and exonyms in it are lib/programmeTerms'",
  "ritornello.years": "life dates — \"ur.\" and \"ok.\" are rendered per locale by lib/programmeTerms",
  "ritornello.year": "a dating — rendered per locale by lib/programmeTerms, never copy",
  "ritornello.times": "a count — how many times the piece sounds across the evening",
  "ritornello.numbered": "flag — is the returning piece one of the numbered works",
  spotify: "URL",
  venue: "venue name — schema.org Place.name, and the landing reads its tail as a town",
  date: "ISO date; every visible form of it is FORMATTED per locale (lib/dates)",
  time: "clock time",
  endTime:
    "clock time — the end of the slot as somebody else published it. The page prints the pair as a" +
    " window and never as a duration, so there is no wording here to translate.",
  address: "street address — JSON-LD, and printed on the door band of an evening still ahead",
  mapUrl: "URL",
  facebookEvent: "URL — the label in front of it is chrome (KONCERTY_CHROME.facebookEvent)",
  admission: "enum — JSON-LD, and the door band's open-door line, whose wording is chrome",
  // `roman` stood here and is GONE from the file too: the numeral is derived from an entry's
  // position among the cycle's own stations (`lib/cycle`), so inserting an evening cannot leave
  // the ones after it numbered wrongly. Nothing about it was ever copy; it left for the same
  // reason as the line below — a fact the page can compute has no business being typed twice.
  // `viaDate` stood here and is GONE from the file (stage F, §6o): it was a Polish month written
  // into data, and it would have printed "sty 2024" in the chrome of every English page. It is
  // derived now — `viaMoment` in `src/lib/dates.ts`, from `date` or, where the day is vague, from
  // the `dateLabel` above, which IS copy and is on the desk.
  inscriptio: "Latin original — content, not a locale (§5)",
  "inscriptioRef.scripture[].book": "structural citation — lib/scriptureRef formats it per locale",
  "inscriptioRef.scripture[].chapter": "structural citation",
  "inscriptioRef.scripture[].chapterAlt": "structural citation (Septuagint numbering)",
  "inscriptioRef.scripture[].verses[]": "structural citation",
  "about.img": "asset name",
  "video.asset": "asset id",
  "video.poster": "asset name",
  "video.portrait": "player flag",
  "excerpts.asset": "asset id",
  "excerpts.duration": "length of the recording, in seconds",
  "excerpts.chapters[].at": "offset into the recording, in seconds",
  "excerpts.chapters[].program":
    "index into `program` — the chapter's name is that work's line, already on the desk",
  "credits[].name": "a person's name",
  "roster.groups[].names[]": "the performers' names — consent scope is this page only (§ schema)",
  "roster.groups[].instrument": "layout flag — the group prints on the instrumentalists' line",
  "dates[].date": "ISO date per evening",
  "dates[].venue": "venue name per evening",
  "dates[].time": "clock time",
  "dates[].address": "street address — JSON-LD, and the door band of an evening still ahead",
  "dates[].admission": "enum — JSON-LD, and the door band's open-door line",
  "dates[].endTime": "clock time — the end of the slot as somebody else published it",
  "dates[].mapUrl": "URL",
  "dates[].facebookEvent": "URL",
  "dates[].festival.name": "a proper name — somebody else's event keeps its own name",
  "dates[].festival.url": "URL",
  "dates[].festival.kind": "enum — festival or concert series",
  "dates[].festival.role": "enum — the evening's confirmed place in the festival",
  "dates[].organizer": "a proper name — the outside organiser, JSON-LD only",
  "dates[].poster": "asset name",
  "dates[].posterCredit": "the hands that drew the poster — names (see `posterCredit`)",
  "dates[].share": "asset name — the Open Graph frame",
  "dates[].credits[].role":
    "a role the concert's own `credits` holds (content.config refuses any other) — printed from that key",
  "dates[].credits[].name": "a person's name",
  "dates[].roster.groups[].voice":
    "a group the concert's own `roster` holds (content.config refuses any other) — printed from that key",
  "dates[].roster.groups[].names[]": "the performers' names — consent scope is this page only (§ schema)",
  "dates[].roster.groups[].instrument": "layout flag — the group prints on the instrumentalists' line",
  "links[].href": "URL",
  "links[].outlet": "the masthead or channel a piece of coverage comes from — a name, not prose",
  "links[].on": "ISO date of the evening the coverage is about",
  "gallery[].img": "asset name",
  "gallery[].credit": "the photographer's name",
  "gallery[].source": "the outlet a frame comes from — a masthead, not prose",
  "gallery[].moment": "enum (rehearsal / concert)",
  "gallery[].venue": "venue name for one frame",
  "gallery[].date": "ISO date for one frame",
  "gallery[].plate": "layout flag",
  "movements[].id": "identity — it is this act's key part",
  "movements[].lat": "Latin original",
  "movements[].interlude.lat": "Latin original",
  "movements[].interlude.ref.scripture[].book": "structural citation",
  "movements[].interlude.ref.scripture[].chapter": "structural citation",
  "movements[].interlude.ref.scripture[].chapterAlt": "structural citation",
  "movements[].interlude.ref.scripture[].verses[]": "structural citation",
  "program[].composer": "a person's name — the attributions and exonyms in it are lib/programmeTerms'",
  "program[].years": "life dates — \"ur.\" and \"ok.\" are rendered per locale by lib/programmeTerms",
  "program[].year": "a dating — rendered per locale by lib/programmeTerms, never copy",
  "program[].movement": "the act id this work belongs to",
  "program[].voicing":
    "scoring as printed in the score (\"a 8\", \"SAATBB\"); its instruments are words that " +
    "lib/programmeTerms renders per locale",
  "program[].duration": "duration as printed",
  "program[].bis": "flag",
  "program[].text": "foreign original — sung text, verbatim (§5)",
  "program[].claspText": "foreign original — the clasp's sung words",
  "program[].inscriptio": "Latin original",
  "program[].inscriptioRef.scripture[].book": "structural citation",
  "program[].inscriptioRef.scripture[].chapter": "structural citation",
  "program[].inscriptioRef.scripture[].chapterAlt": "structural citation",
  "program[].inscriptioRef.scripture[].verses[]": "structural citation",
};
