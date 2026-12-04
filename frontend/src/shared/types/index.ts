/**
 * @file index.ts
 * @description Comprehensive Data Dictionary for the production frontend.
 * Directly maps to Django backend models (roster & archive applications).
 * @module shared/types
 */

import type {
  ProjectEventKind,
  ProjectStatus,
} from "@features/projects/constants/projectDomain";

export interface BaseModel {
  id: string;
  created_at?: string;
  updated_at?: string;
  is_deleted?: boolean;
}

// ==========================================
// STRICT DOMAIN ENUMS
// ==========================================

export type VoiceType =
  | "SOP"
  | "MEZ"
  | "ALT"
  | "CT"
  | "TEN"
  | "BAR"
  | "BAS"
  | "DIR"
  | "INS";

export type ParticipationStatus = "INV" | "CON" | "DEC";
export type AttendanceStatus = "PRESENT" | "LATE" | "ABSENT" | "EXCUSED";
export type CollaboratorSpecialty =
  | "SOUND"
  | "LIGHT"
  | "VISUALS"
  | "INSTRUMENT"
  | "LOGISTICS"
  | "OTHER";
export type CrewAssignmentStatus = "INV" | "CON";
export type Epoch =
  | "MED"
  | "REN"
  | "BAR"
  | "CLA"
  | "ROM"
  | "M20"
  | "CON"
  | "POP"
  | "FOLK"
  | "OTH";

export type VoiceLine =
  | "S1"
  | "S2"
  | "S3"
  // Intermediate parts, one line each and never divided: the "Ms" of a
  // treble-choir S/Ms/A score, the "Bar" of a men's T/Bar/B one. Declared by
  // the arrangement — a mezzo SINGER in an SATB piece still sits on S2 or A1.
  | "MS"
  | "A1"
  | "A2"
  | "A3"
  | "CT"
  | "T1"
  | "T2"
  | "T3"
  | "BAR"
  | "B1"
  | "B2"
  | "B3"
  // Untyped parts, for a canon or a round: equal entries with no tessitura,
  // where naming them "Soprano 1" would invent a voicing the score never wrote.
  | "V1"
  | "V2"
  | "V3"
  | "V4"
  | "SOLO"
  | "VP"
  | "TUTTI"
  | "BACK"
  | "ACC"
  | "PRON";

export interface VoiceLineOption {
  value: VoiceLine;
  label: string;
}

export interface VoiceTypeOption {
  value: string;
  label: string;
}

// ==========================================
// DOMAIN ENTITIES: ROSTER & PROJECTS
// ==========================================

export interface Artist extends BaseModel {
  user?: string | null;
  // True once the invited member has set their password (finished activation).
  // Manager-only (present on the detailed serializer); undefined = unknown.
  account_activated?: boolean;
  // When the activation invite was last dispatched (initial provisioning or a
  // manual resend). ISO string; null if never recorded.
  activation_email_sent_at?: string | null;
  // True when the last-sent invite link has passed its validity window
  // (~3 days) and a resend is required. Manager-only; only meaningful while
  // the account is pending.
  activation_link_expired?: boolean;
  avatar_thumb_url?: string | null;
  first_name: string;
  last_name: string;
  first_name_vocative?: string;
  // Empty string = added deliberately without an address: never invited, and
  // nothing the app sends reaches them.
  email?: string;
  phone_number?: string;
  // The account profile's form of address and message language. Manager-only
  // (detailed serializer); the manager may change them until the member
  // activates, after which they are set in the member's own settings.
  salutation?: "F" | "M" | "N";
  language?: "pl" | "en" | "fr";
  voice_type: VoiceType;
  voice_type_display?: string;
  /** What a player plays ("Organy"); always empty for a singer or conductor. */
  instrument?: string;
  is_active: boolean;
  // Leads at least one open project right now (a live RehearsalDelegate
  // grant). Manager-only (detailed serializer); undefined = unknown.
  is_project_leader?: boolean;
  // At least one of the member's devices currently holds a push subscription.
  // Account-wide: push reaches every such device. Manager-only (detailed
  // serializer); undefined = unknown.
  has_push?: boolean;
  username?: string | null;
  is_manager?: boolean;
  sight_reading_skill?: number | null;
  // The conductor's own assessment, in MIDI numbers, shaped like the proposal
  // below: all four null = not assessed yet, otherwise the tessitura pair is
  // set. Manager-only (detailed serializer), and the only writable range.
  assessed_tessitura_low?: number | null;
  assessed_tessitura_high?: number | null;
  assessed_extreme_low?: number | null;
  assessed_extreme_high?: number | null;
  // The singer's own proposal, in MIDI numbers. Manager-only (detailed
  // serializer); read-only there, so the conductor never rewrites the singer's
  // words. `vocal_range_proposed_at` null = nothing proposed yet.
  proposed_tessitura_low?: number | null;
  proposed_tessitura_high?: number | null;
  proposed_extreme_low?: number | null;
  proposed_extreme_high?: number | null;
  vocal_range_comment?: string;
  vocal_range_proposed_at?: string | null;
}

/**
 * What a point of the concert day is, as the system knows it
 * (`roster/domain/day_plan.DayPlanKind`). A kind prints in each reader's
 * language; the call and the performance are not kinds but the project's own
 * anchors (`call_time`, `date_time`).
 */
export type DayPlanKind =
  | "WARMUP"
  | "SOUNDCHECK"
  | "REHEARSAL"
  | "SESSION"
  | "TRAVEL"
  | "LODGING"
  | "MEAL"
  | "DRESSING"
  | "BREAK"
  | "LOAD_IN"
  | "RECEPTION";

/**
 * Who a point is for (`DayPlanCalled`). `SECTIONS` reads its SATB letters from
 * `called_sections`; `CREW` never reaches a singer's payload at all.
 */
export type DayPlanCalled = "ALL" | "TRAVELLERS" | "SECTIONS" | "SOLOISTS" | "PLAYERS" | "CREW";

/** One point of the day plan as `ProjectSerializer.day_plan` serves it, in its stored order. */
export interface DayPlanPoint {
  id: string;
  position: number;
  /** A kind, or `""` for a point named only by its own word. */
  kind: DayPlanKind | "";
  /** The point's own word, printed as typed for everybody; `""` prints the kind. */
  label: string;
  note: string;
  /** The point's day counted from concert day, `-3..3`; `-1` is the day before. */
  day: number;
  /** A wall-clock `HH:MM:SS` on that day, or null: the point starts where the one above it ends. */
  starts_at: string | null;
  minutes: number | null;
  /** Set only when the point is not at the event's own venue. */
  location_id: string | null;
  called: DayPlanCalled;
  /** SATB letters in canonical order, set exactly when `called` is `SECTIONS`. */
  called_sections: string;
}

/** A word used on an earlier plan, with the kind behind it (`GET projects/day-plan-words/`). */
export interface DayPlanWord {
  kind: DayPlanKind | "";
  label: string;
}

/**
 * Read-only snippet returned by `LocationSnippetSerializer`. Used inline on
 * Project / Rehearsal payloads. For the full Location record (address,
 * coords, notes) use `Location`.
 */
export interface LocationSnippet {
  id: string;
  name: string;
  category: LocationCategory | string;
  timezone: string;
}

/**
 * Snippet shape returned inline on Project.program (built by
 * ProjectSerializer.get_program). Does NOT carry an id / project / piece FK —
 * those are only present on the full `ProgramItem` row from
 * /api/program-items/.
 */
export interface ProjectProgramItem {
  order: number;
  piece_id: string | number;
  title: string;
  is_encore: boolean;
  /** Where in the rite this piece happens; empty for a concert item. */
  liturgical_slot: string;
  /**
   * The slot as the reader sees it, already numbered against the rest of the
   * programme ("Na Komunię 2") and already in their language. Derived
   * server-side and never re-derived here — see `LiturgicalSlotOption`.
   */
  slot_label: string;
  /** The division of the rite this item is grouped under, or a manual override. */
  section: string;
  /**
   * Edition this item binds; `null` = auto-select. It decides which of the
   * piece's divisi layers the concert is actually scored against.
   */
  score_edition?: string | null;
}

/** One leader of a project, as `Project.leaders` names them. */
export interface ProjectLeader {
  artist_id: string;
  name: string;
}

export interface Project extends BaseModel {
  title: string;
  date_time: string;
  timezone: string;
  call_time?: string | null;
  dress_code_male?: string | null;
  dress_code_female?: string | null;
  location?: LocationSnippet | null;
  // Read shape from API is the FK id (or null). Some frontend hooks enrich
  // this into the full Artist after joining against the artists dictionary.
  conductor?: string | Artist | null;
  conductor_name?: string | null;
  /** Who leads the project (runs its rehearsals in the conductor's place):
   *  the live `RehearsalDelegate` rows, as a fact beside the conductor. Empty
   *  when the conductor and the managers run everything themselves. */
  leaders?: ProjectLeader[];
  description?: string | null;
  spotify_playlist_url?: string | null;
  score_pdf?: string | null;
  status: ProjectStatus;
  /** What the ensemble is singing at. Decides whether the programme is an order
   *  of service or a running order. */
  event_kind?: ProjectEventKind;
  /** The concert day's plan as this reader may read it: production and the
   *  project's conductor get every point, anyone else the plan without the
   *  crew's. */
  day_plan?: DayPlanPoint[];
  // Day-of logistics. Per concert, not per venue: the same church lends a
  // different door and a different room to different events.
  entrance_note?: string | null;
  parking_note?: string | null;
  dressing_room_note?: string | null;
  onsite_contact_name?: string | null;
  onsite_contact_phone?: string | null;
  program?: ProjectProgramItem[];
  cast?: Array<{
    id: string;
    first_name: string;
    last_name: string;
    voice_type: VoiceType;
    voice_type_display: string;
  }>;
  rehearsals_total?: number;
  rehearsals_upcoming?: number;
  cast_total?: number;
  cast_confirmed?: number;
  cast_pending?: number;
  cast_declined?: number;
  crew_total?: number;
  pieces_total?: number;
  /** Manager-only: the announcement queue is holding changes the cast has not
   *  been told about yet. Always false for artists — the app already shows them
   *  the current data. */
  has_unannounced_changes?: boolean;
}

export interface Participation extends BaseModel {
  artist: string;
  project: string;
  status: ParticipationStatus;
  /**
   * Where this singer sits in THIS concert's line-up — the seat an automatic
   * fill gives them on a piece that declares the line. `""` = none recorded,
   * which means "derive it from their voice type". It is an input to casting,
   * never a record of it: `PieceCasting` stays the only truth about who sings
   * what.
   */
  default_voice_line?: VoiceLine | "";
  /**
   * Leads their voice section in this project, which puts them at the head of
   * it wherever the cast is listed. Per project, like the seat above: leading is
   * a job taken for one programme, not a rank carried between them.
   */
  is_section_leader?: boolean;
  /**
   * Where the conductor put this singer inside their voice section for this
   * project. Missing or null = the section has never been arranged, and the list
   * falls back to seat and surname. Written only through the cast-order
   * endpoint, which sends a whole section at once.
   */
  section_rank?: number | null;
  /**
   * Skips the group's travel and comes straight to the venue — a singer who
   * lives in the concert city. The exception, set by the manager: every
   * travellers-only point of the plan stays visible to them, muted. Has no
   * effect while the plan has no such point.
   */
  joins_on_site?: boolean;
  artist_name?: string;
  project_name?: string;
  /** Raw code, for rules; the display beside it is for reading. */
  artist_voice_type?: VoiceType;
  artist_voice_type_display?: string;
}

export interface Rehearsal extends BaseModel {
  project: string;
  /**
   * The programme's name, so an evening read on its own — the rehearsal page,
   * opened from a push — can say what it is a rehearsal for.
   */
  project_title?: string;
  date_time: string;
  /** How long the session runs. Null = nobody timed it; no surface states an end. */
  duration_minutes?: number | null;
  /**
   * When it ends, derived server-side from the duration. Read this rather than
   * adding minutes locally — the panel and the calendar export must never be
   * able to disagree about the same evening.
   */
  end_date_time?: string | null;
  timezone: string;
  location?: LocationSnippet | null;
  focus?: string;
  is_mandatory: boolean;
  /**
   * Whether a whole-cast call (empty `invited_participations`) also reaches the
   * project's instrumentalists. Off by default: the choir rehearses alone and
   * the players join for the dress rehearsal. Ignored when people are named.
   */
  calls_instrumentalists?: boolean;
  /**
   * A sectional's rule: the SATB letters of the sections it calls, in that
   * order ("SA", "TB"). "" = the whole cast. Resolved against the cast on
   * every read, so a singer who joins later is called without a re-save.
   * Ignored when people are named in `invited_participations`.
   */
  called_sections?: string;
  invited_participations?: string[];
  /**
   * Who stands in front of the choir this evening — explicit only. Null on
   * both fields means the project's conductor, the resting case no surface
   * spells out. A name, not a permission: the powers sit on the project's
   * leader grant.
   */
  led_by_artist_id?: string | null;
  led_by_name?: string | null;
  /**
   * The evening handed back in writing, by whoever stood in front of the
   * choir. Read-only on this contract — the only write is the lead sheet's
   * PATCH, which stamps the author and the time itself.
   */
  debrief?: string;
  debrief_by_name?: string | null;
  debrief_at?: string | null;
  absent_count?: number;
  /**
   * The evening's place among all its project's, the same for every reader
   * ("Próba 4 z 5"); null where the server's read does not count it.
   */
  project_ordinal?: number | null;
  project_evenings?: number | null;
  /**
   * The evening's plan, in order — read-only here, written whole through
   * `PUT rehearsals/<id>/plan/`. Present on every read of a rehearsal; the
   * per-reader answers (`calls_me`, `my_plan_window`) are filled only where
   * the server computed them for this reader (the rehearsal page and the
   * schedule dashboard), null elsewhere.
   */
  plan?: RehearsalPlanItem[];
  /**
   * When the plan was last sent; null = never, and the plan is a draft the
   * choir does not see until the evening starts. The server gates it: a
   * member (or a manager in preview) reads `plan: []` while it is a draft.
   */
  plan_announced_at?: string | null;
  /** When the rows last changed — any row created, edited, moved or deleted. */
  plan_changed_at?: string | null;
  my_plan_window?: RehearsalPlanWindow | null;
}

/**
 * One row of a rehearsal's plan: a piece of the programme or a free label,
 * an optional wall clock, a one-line note, and the voice lines the row does
 * without. `starts_at` is the conductor's anchor, "HH:MM" in the rehearsal's
 * own zone; `clock` is the effective clock the server derives from anchors
 * and minutes. Reserve rows ("Jeśli starczy czasu") are a suffix of the plan;
 * a break is a labelled row that calls nobody.
 */
export interface RehearsalPlanItem {
  id: string;
  position: number;
  piece: string | null;
  piece_title: string | null;
  /** The piece's stored starting pitches, top voice first; empty for a free row. */
  piece_starting_pitches: StartingPitch[];
  label: string;
  /** The piece's title or the label — whichever the row is. */
  title: string;
  note: string;
  /** The anchor the conductor typed — the editor's raw input. */
  starts_at: string | null;
  /** The conductor's estimate. Staff-side: the choir is shown clocks, never the budget. */
  minutes: number | null;
  /**
   * When the row starts: the anchor, else derived from the minutes above it;
   * null when the row flows under the last clock. A chorister surface shows a
   * subset of these (anchors and the reader's own flips) — the window is
   * computed server-side from all of them, never from what is shown.
   */
  clock: string | null;
  /** True when `clock` follows from minutes (or is the rehearsal's start), not an anchor. */
  clock_derived: boolean;
  excluded_voice_lines: VoiceLine[];
  excludes_instrumentalists: boolean;
  is_reserve: boolean;
  is_break: boolean;
  /**
   * Whether the row was worked on — the one answer every surface reads. An
   * explicit tick wins; otherwise, once the evening is over, a main row is
   * done and a reserve row is not; before that, null. Always null on a break.
   */
  done: boolean | null;
  /** The debrief's explicit verdicts, mutually exclusive. Read `done` instead. */
  done_at: string | null;
  skipped_at: string | null;
  updated_at: string;
  /** Whether this row needs the reader; null when not computed for them. */
  calls_me?: boolean | null;
  /**
   * Whether the row's music opens for the reader at the materials address —
   * false for an instrumental item read through a singer's seat, which the
   * songbook withholds. Null when not computed; nothing is withheld from the
   * readers who get no reading (a manager), so null links as before.
   */
  piece_open?: boolean | null;
}

/**
 * What the plan says about one reader's evening. `calls_me` false = no row
 * needs this seat (the CALL stands — attendance and reminder still count it).
 * `end` null = until the rehearsal ends, whenever that is.
 */
export interface RehearsalPlanWindow {
  calls_me: boolean;
  start: string | null;
  end: string | null;
}

// Backend Attendance is a plain models.Model (no soft-delete), and status
// always has a default — so it's never null.
export interface Attendance {
  id: string;
  rehearsal: string;
  participation: string;
  status: AttendanceStatus;
  minutes_late?: number | null;
  excuse_note?: string | null;
  /** Written by "Wszyscy obecni" and not set by hand since: the register's
   *  mark reads as presence, its tooltip "wpisane zbiorczo <recorded_at>". */
  filled_in_bulk?: boolean;
  /** When the row was last written; null on rows older than the stamp. */
  recorded_at?: string | null;
}

export interface Collaborator extends BaseModel {
  first_name: string;
  last_name: string;
  email?: string | null;
  phone_number?: string;
  company_name?: string;
  specialty: CollaboratorSpecialty;
}

// Backend CrewAssignment is a plain models.Model — no soft-delete fields.
export interface CrewAssignment {
  id: string;
  collaborator: string;
  project: string;
  role_description?: string;
  status: CrewAssignmentStatus;
  collaborator_name?: string;
  collaborator_specialty_display?: string;
}

// ==========================================
// DOMAIN ENTITIES: LOGISTICS
// ==========================================

/**
 * What a place permanently IS — never the part it plays on one given day. The
 * same car park is a meeting point in June and plain parking in September, and
 * the run-sheet row pointing at it is what names that role, which is why there
 * is no MEETING_POINT here.
 */
export type LocationCategory =
  | "CONCERT_HALL"
  | "CHURCH"
  | "REHEARSAL_ROOM"
  | "HOTEL"
  | "AIRPORT"
  | "TRANSIT_STATION"
  | "RESTAURANT"
  | "PARKING"
  | "WORKSPACE"
  | "OTHER";

export interface Location extends BaseModel {
  name: string;
  category: LocationCategory;
  google_place_id?: string | null;
  formatted_address: string;
  latitude?: string | number | null;
  longitude?: string | number | null;
  timezone: string;
  internal_notes?: string;
  is_active: boolean;
}

// ==========================================
// DOMAIN ENTITIES: ARCHIVE
// ==========================================

export interface Composer extends BaseModel {
  first_name?: string;
  last_name: string;
  birth_year?: string;
  death_year?: string;
  // AI enrichments (canonical identity + biography). All optional —
  // composers entered manually pre-pipeline won't have them.
  full_name?: string;
  mbid?: string | null;
  wikidata_qid?: string;
  nationality?: string;
  period?: Epoch | "";
  bio?: string;
  portrait_url?: string;
  portrait_license?: string;
  aliases?: string[];
  // Server-annotated fields exposed by the composer list endpoint.
  pieces_count?: number;
  is_orphan?: boolean;
}

// Backend PieceVoiceRequirement model extends SoftDeleteModel but the
// serializer only exposes the fields below.
export interface VoiceRequirement {
  id?: string;
  piece?: string;
  /** Arrangement this line belongs to; `null` = the whole piece. */
  edition?: string | null;
  voice_line: VoiceLine;
  /**
   * Server-rendered name, already read inside its own arrangement — an
   * undivided family arrives without its index ("Tenor", not "Tenor 1").
   */
  voice_line_display?: string;
  quantity: number;
}

/**
 * What a take is for. PRACTICE takes (the voices and their Tutti mix) share
 * one length and play together in the practice mixer; TEMPO_GIUSTO is the
 * conductor's target-tempo recording of the whole piece, heard on its own and
 * always stored on the Tutti line.
 */
export type TrackKind = "PRACTICE" | "TEMPO_GIUSTO";

// Backend Track model extends SoftDeleteModel but TrackSerializer only
// exposes the fields below.
export interface Track {
  id: string;
  piece: string;
  /** Arrangement this take was recorded for; `null` = the whole piece. */
  edition?: string | null;
  voice_part: VoiceLine;
  voice_part_display?: string;
  kind: TrackKind;
  audio_file: string;
  /**
   * Name of the uploaded file. Manager-only verification aid — storage renames
   * collisions, so the served path is no evidence of which take was picked.
   */
  original_filename?: string;
  /** Practice note shown with the track ("od taktu 34, tempo 90"). */
  description?: string;
}

// ---- Score Compiler nested entities ----------------------------------------

// Backend Movement / Translation / Recording / ProgramNote models extend
// SoftDeleteModel, but their respective read serializers only expose the
// explicit fields listed below (no created_at / updated_at / is_deleted in
// the API response).

export interface Movement {
  id: string;
  order_index: number;
  title: string;
  tempo_marking?: string;
  duration_seconds?: number | null;
  voicing_override?: string;
  starts_on_page?: number | null;
  starts_on_edition?: string | null;
}

export interface Translation {
  id: string;
  movement?: string | null;
  target_language: string;
  text: string;
  is_singable: boolean;
  translator: string;
}

export type RecordingSource = "SPF" | "YTB" | "APL" | "OTH";

export interface Recording {
  id: string;
  source: RecordingSource;
  source_display?: string;
  external_id: string;
  url: string;
  performer?: string;
  year?: number | null;
  duration_seconds?: number | null;
  is_featured: boolean;
}

/**
 * The languages audience material is written and printed in: the score book's
 * card languages, and the only ones the archive writes programme notes and
 * prose translations in (backend `archive.services.language.AUDIENCE_LANGUAGES`).
 */
export const AUDIENCE_LANGUAGES = ["pl", "en", "fr"] as const;

export type AudienceLanguage = (typeof AUDIENCE_LANGUAGES)[number];

/** The register a programme note is written in — backend `ProgramNoteTone`. */
export type ProgramNoteToneCode = "accessible" | "scholarly" | "devotional";

/**
 * The review cockpit's view of a programme note or translation running in
 * Celery (`archive.services.audience_jobs.AudienceJob`). Cleared on success; a
 * failure lingers a few minutes with its `reason`.
 */
export interface AudienceMaterialJob {
  state: "running" | "failed";
  language: string;
  reason: "" | "overloaded" | "budget" | "failed";
}

export interface ProgramNote {
  id: string;
  project?: string | null;
  language: string;
  /** A `ProgramNoteToneCode` for every AI note; free text on a legacy row. */
  target_tone: string;
  word_count_target: number;
  content: string;
  is_approved: boolean;
}

/** Where a single field's value came from — mirrors backend ProvenanceSource. */
export type ProvenanceSourceCode =
  | "MAN" // manual / human-verified
  | "AIH" // AI — Haiku
  | "AIS" // AI — Sonnet
  | "AIO" // AI — Opus
  | "MBZ" // MusicBrainz
  | "WKD" // Wikidata
  | "SPF" // Spotify
  | "YTB" // YouTube
  | "IMS"; // IMSLP

export interface ProvenanceEntry {
  source: ProvenanceSourceCode;
  source_display: string;
  /** AI self-rated confidence 0..1 (1 for canonical/manual sources). */
  confidence: number;
  model_version: string;
  retrieved_at: string | null;
}

/**
 * Per-field provenance for a piece + its children, keyed `"<objectId>:<field>"`.
 * Only populated on the piece-detail endpoint (the AI Review cockpit). Lets the
 * UI show, per field, whether a value is AI-suggested (and how confident),
 * canonical (MusicBrainz/Wikidata), or human-verified.
 */
export type ProvenanceMap = Record<string, ProvenanceEntry>;

export type IngestionStatusCode =
  | "PEND"
  | "EXTR"
  | "ENRI"
  | "GENR"
  | "AWAI"
  | "RDY "
  | "FAIL";

/**
 * Fine-grained "what is the AI doing right now" step, set by the backend at the
 * start of each pipeline task. Empty string = no step active (queued or done).
 * Distinct from {@link IngestionStatusCode}: one coarse status (e.g. GENR) spans
 * several of these steps. Backend source of truth: `archive.models.IngestionProgress`.
 */
export type IngestionProgressCode =
  | ""
  | "preparing"
  | "analyzing"
  | "resolving"
  | "persisting"
  | "program_note"
  | "recordings"
  | "waiting_overload";

/**
 * Live partial-analysis preview, published (throttled, ~1.2s) by the backend
 * while Claude streams its reading of the score — the record materialising in
 * real time. Present only during the `analyzing` step; null/absent otherwise.
 * Backend source of truth: `archive.tasks._LiveAnalysisProgress`.
 */
export interface LiveAnalysisPreview {
  /** Which part of the record the model is writing right now. */
  section: "identity" | "movements" | "sung_text" | "ipa" | "translations";
  /** Work title, the moment it appears in the stream. */
  title?: string | null;
  /** Composer, the moment it appears in the stream. */
  composer?: string | null;
  /** Movements detected so far. */
  movements?: number;
  /** Raw streamed characters — a cheap liveness signal. */
  chars?: number;
}

/**
 * Status codes as named constants. Always prefer these over string literals —
 * the backend stores 'RDY ' (with trailing space, max_length=4) and getting
 * the spacing wrong silently breaks comparisons.
 */
export const INGESTION_STATUS = {
  PENDING: "PEND",
  EXTRACTING: "EXTR",
  ENRICHING: "ENRI",
  GENERATING: "GENR",
  AWAITING: "AWAI",
  READY: "RDY ",
  FAILED: "FAIL",
} as const satisfies Record<string, IngestionStatusCode>;

export const INGESTION_TERMINAL_STATUSES: ReadonlySet<IngestionStatusCode> =
  new Set([
    INGESTION_STATUS.AWAITING,
    INGESTION_STATUS.READY,
    INGESTION_STATUS.FAILED,
  ]);

export const isIngestionInProgress = (status: IngestionStatusCode): boolean =>
  !INGESTION_TERMINAL_STATUSES.has(status);

/**
 * ScoreEdition summary embedded in Piece read responses. Carries enough to
 * render PDF download links, status chips, and the per-edition cost report.
 * The full review payload (annotations, sha256) is fetched separately by the
 * AI Review tab when a specific edition is opened.
 */
/**
 * Copyright status of an edition. Mirrors `archive.models.ScoreLicenseType`.
 * Anything but PUBLIC_DOMAIN is protected (UNKNOWN included) — in-app-only for
 * choristers, watermarked on serve, access-logged.
 */
export type ScoreLicenseType = "PD" | "LC" | "PDG" | "UNK";

export interface ScoreEditionSummary extends BaseModel {
  pdf_file?: string;
  /** Server-computed: may this edition leave the app as a raw file? */
  can_export?: boolean;
  /**
   * The top of the first page, as the library row shows it: a manager-only,
   * versioned image URL; null until the pipeline has drawn it.
   */
  page_one?: string | null;
  original_filename: string;
  publisher?: string;
  edition_year?: number | null;
  editor_name?: string;
  page_count?: number | null;
  is_default: boolean;
  license_type?: ScoreLicenseType;
  /** Physical copies owned (LICENSED_COPIES only). */
  copies_owned?: number | null;
  /** The score sets one system per page: performance mode opens it whole. */
  stand_whole_page?: boolean;
  /**
   * The ingestion analysis's read of the same question — a suggestion the
   * librarian confirms by setting `stand_whole_page`. Null: no answer.
   */
  stand_whole_page_suggested?: boolean | null;
  ingestion_status: IngestionStatusCode;
  ingestion_status_display?: string;
  ingestion_progress?: IngestionProgressCode;
  ingestion_cost_cents?: number;
  ingestion_cost_cents_lifetime?: number;
  ingestion_error?: string;
}

/**
 * One rehearsal starting pitch: `note` is a chromatic index (0=C … 11=B/H),
 * `octave` follows scientific pitch notation. Mirrors the server-side
 * sanitizer in `archive.serializers.PieceSerializer`.
 */
export interface StartingPitch {
  voice: string;
  note: number;
  octave: number;
}

/** Mirrors `archive.models.LatinPronunciation`. */
export type LatinPronunciationCode = "germanic" | "italianate" | "classical";

/**
 * The piece card's view of a pronunciation recompute running in Celery
 * (`archive.services.ipa.IpaJob`). Cleared on success; a failure lingers a few
 * minutes with its `reason`.
 */
export interface IpaRecomputeJob {
  state: "running" | "failed";
  system: LatinPronunciationCode;
  reason: "" | "overloaded" | "budget" | "failed";
}

/**
 * Whether a score book's card prints the piece's sung text, its translation and
 * its IPA: `keep` and `omit` are the manager's word, `""` leaves it to the
 * current recommendation, and without one to the book's own settings.
 */
export type PrintTextChoice = "" | "keep" | "omit";

/**
 * The analysis's word on the same question (`archive.services.print_text`).
 * `verdict` null means it was unsure; `is_current` is false once the lyrics
 * changed after it was made, and such a recommendation no longer applies.
 */
export interface PrintTextRecommendation {
  verdict: "keep" | "omit" | null;
  reason: string;
  is_current: boolean;
}

export interface Piece extends BaseModel {
  title: string;
  // Read shape: nested composer object. Write payloads use `composer_id`
  // (see PieceWriteDTO in features/archive).
  composer?: Composer | null;

  arranger?: string;
  language?: string;
  estimated_duration?: number | null; // seconds
  voicing?: string;
  description?: string;
  lyrics_original?: string;

  composition_year?: number | null;
  epoch?: Epoch | "";
  epoch_display?: string;

  // AI/external-source identifiers.
  opus_catalog?: string;
  musical_key?: string;
  /**
   * Ordered rehearsal pitches (top voice first) the conductor gives before
   * the piece: `{voice, note, octave}` with `note` a chromatic index
   * (0=C … 11=B/H) and `octave` in scientific pitch notation.
   */
  starting_pitches?: StartingPitch[];
  text_source?: string;
  lyrics_ipa?: string;
  /** Latin pronunciation the guide is written in; "" when unknown or not Latin. */
  lyrics_ipa_system?: LatinPronunciationCode | "";
  /** The server's verdict on offering "recompute pronunciation" for the saved record. */
  lyrics_ipa_recomputable?: boolean;
  /** A running or just-failed recompute; detail endpoint only, null when idle. */
  lyrics_ipa_job?: IpaRecomputeJob | null;
  /** The same for a programme note and a translation the cockpit asked for. */
  program_note_job?: AudienceMaterialJob | null;
  translation_job?: AudienceMaterialJob | null;
  mbid_work?: string | null;
  /** The manager's decision on the book card's sung text; `""` leaves it to the recommendation. */
  print_text_choice?: PrintTextChoice;
  /** The stored recommendation, detail endpoint; null when none was made. */
  print_text_recommendation?: PrintTextRecommendation | null;

  // Derived from editions[] by the backend serializer — never stored on Piece.
  ingestion_status?: IngestionStatusCode;
  ingestion_status_display?: string;

  // Per-field source attribution + confidence. Only present on the piece-detail
  // (review) endpoint; empty/undefined on the list. See {@link ProvenanceMap}.
  provenance?: ProvenanceMap;

  // Nested relations — read-only on this serializer; each has its own write endpoint.
  tracks: Track[];
  voice_requirements_read?: VoiceRequirement[];
  movements: Movement[];
  translations: Translation[];
  recordings: Recording[];
  program_notes: ProgramNote[];
  editions: ScoreEditionSummary[];
}

/**
 * Full ProgramItem row returned by /api/program-items/. The lite shape
 * embedded inline on Project.program lives under `ProjectProgramItem`.
 * Backend ProgramItem is a plain models.Model so there are no soft-delete
 * or timestamp fields in the API response.
 */
export interface ProgramItem {
  id: string;
  project: string | number;
  piece: string | number;
  piece_title?: string;
  order: number;
  is_encore: boolean;
  /** The only writable half of the liturgical identity: a slot code from
   *  `GET /api/program-items/slots/`, empty for a concert item. */
  liturgical_slot?: string;
  /** Read-only, resolved against the whole programme (repeats numbered) and
   *  already in the reader's language. */
  slot_label?: string;
  section?: string;
  /** What the score-book card prints before the title — set only for the slots
   *  where a reader cannot otherwise know when the piece happens. */
  role_prefix_effective?: string;
  /**
   * Edition the conductor pinned for this item. `null` = auto-select (the
   * piece's default, then the most recent). It decides which arrangement's
   * divisi and practice tracks this concert works from.
   */
  score_edition?: string | null;
}

// Backend ProjectPieceCasting is a plain models.Model — no soft-delete fields.
export interface PieceCasting {
  id: string;
  participation: string;
  piece: string;
  voice_line: VoiceLine;
  gives_pitch: boolean;
  notes?: string;

  voice_line_display?: string;
  artist_name?: string;
  project_id?: string;
  artist_id?: string;
  /**
   * A `SOLO` row from before named solo positions existed. It carries no
   * passage, so it is shown as a solo of unknown extent until the conductor
   * converts it into a named position; the divisi board never saves it.
   */
  is_legacy_solo?: boolean;
}

/**
 * One named solo duty in a project's casting of a programmed piece. Additive to
 * the performer's choral seat: the same person can hold a voice line and any
 * number of these, and positions may overlap musically. `participation` null
 * is an open position still to be filled.
 */
export interface ProjectSoloAssignment {
  id: string;
  project: string;
  piece: string;
  position: number;
  label: string;
  /** Free text for the score used in this project ("rehearsal mark 7"). */
  score_reference: string;
  participation: string | null;
  notes: string;
  gives_pitch: boolean;
  /** Edition bound when `score_reference` was last written; provenance only. */
  reference_edition: string | null;
  artist_name: string | null;
  /** The programme now binds a different edition than the reference was written for. */
  reference_needs_review: boolean;
}

/** Every solo duty of a project's programme, named and legacy. */
export interface ProjectSolos {
  solo_assignments: ProjectSoloAssignment[];
  legacy_solos: PieceCasting[];
}
