/**
 * @file project.service.ts
 * @description Pure HTTP service for the Project domain.
 * Keeps transport logic isolated from React state and presentation concerns.
 */

import type { AxiosResponse } from "axios";

import api from "@/shared/api/api";
import {
  BINDER_MARKS_PARAM,
  BINDER_STAMP_PARAM,
} from "@/shared/offline/swProtocol";
import type {
  Artist,
  DayPlanWord,
  Attendance,
  Collaborator,
  CrewAssignment,
  Participation,
  Piece,
  PieceCasting,
  PrintTextChoice,
  PrintTextRecommendation,
  ProgramItem,
  Project,
  ProjectSolos,
  Rehearsal,
  ScoreLicenseType,
  VoiceLineOption,
} from "@/shared/types";
import type {
  AttendanceCreateDTO,
  AttendanceUpdateDTO,
  CastOrderDTO,
  ConvertLegacySoloDTO,
  CrewAssignmentCreateDTO,
  CrewAssignmentUpdateDTO,
  ParticipationCreateDTO,
  ParticipationUpdateDTO,
  PieceCastingBoardDTO,
  PieceCastingBoardsDTO,
  PieceSoloAssignmentsDTO,
  ProgramItemCreateDTO,
  ProgramItemUpdateDTO,
  ProgrammeOrderDTO,
  ProjectCreateDTO,
  ProjectUpdateDTO,
  RehearsalSeriesCreateDTO,
  RehearsalUpdateDTO,
} from "../types/project.dto";

const PROJECTS_BASE_URL = "/api/projects/";
const PARTICIPATIONS_BASE_URL = "/api/participations/";
const REHEARSALS_BASE_URL = "/api/rehearsals/";
const CREW_ASSIGNMENTS_BASE_URL = "/api/crew-assignments/";
const PROGRAM_ITEMS_BASE_URL = "/api/program-items/";
const PIECE_CASTINGS_BASE_URL = "/api/piece-castings/";
const ATTENDANCES_BASE_URL = "/api/attendances/";
const PIECES_BASE_URL = "/api/pieces/";
const ARTISTS_BASE_URL = "/api/artists/";
const COLLABORATORS_BASE_URL = "/api/collaborators/";
const VOICE_LINES_BASE_URL = "/api/options/voice-lines/";

const buildListUrl = (
  baseUrl: string,
  params: Record<string, string | number>,
): string => {
  const searchParams = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    searchParams.set(key, String(value));
  });

  return `${baseUrl}?${searchParams.toString()}`;
};

export type ProjectReportEndpoint =
  | "export_call_sheet"
  | "export_day_sheet"
  | "export_zaiks"
  | "export_dtp";

/**
 * One moment of the Mass, as the server names it. Both `label` and `part_label`
 * arrive resolved in the reader's language: the client picks a slot by `value`
 * and never composes, translates or renumbers a name of its own (a second copy
 * of one moment's name is a singer reading two names for one moment).
 */
export interface LiturgicalSlotOption {
  value: string;
  label: string;
  part: string;
  part_label: string;
  /** `function` slots are the ones whose name also prints before the title. */
  kind: "ordinary" | "proper" | "function";
}

/**
 * The whole vocabulary, in canonical order of the rite — the array order IS the
 * canonical rank, which is the order Program's moments stand in.
 * `templates` lists the moments each kind of event has.
 */
export interface LiturgicalSlotVocabulary {
  slots: LiturgicalSlotOption[];
  templates: Record<string, string[]>;
}

/**
 * Language-neutral gaps the server found in a project about to be published.
 * They are advisory: an incomplete project may still be a deliberate
 * announcement, so the decision stays the conductor's.
 */
export type ProjectPublicationWarning =
  | "no_cast"
  | "no_rehearsals"
  | "no_program"
  | "no_location"
  | "unreachable_artists";

export interface ProjectPublicationRecipient {
  participation_id: string;
  artist_name: string;
  /** False when the artist has no account yet — they are on the roster but no
   *  message can reach them. */
  is_reachable: boolean;
}

export interface ProjectPublicationPreview {
  project_id: string;
  status: string;
  is_publishable: boolean;
  /** People who will actually be written to. */
  recipient_count: number;
  recipients: ProjectPublicationRecipient[];
  /** Cast members deliberately not addressed — they already answered. */
  skipped_count: number;
  warnings: ProjectPublicationWarning[];
}

export type AnnouncementSubject =
  | "PROJECT"
  | "REHEARSAL"
  | "CASTING"
  | "PARTICIPATION";
export type AnnouncementKind = "CREATED" | "CHANGED" | "REMOVED";
export type AnnouncementLevel = "INFO" | "WARNING" | "URGENT";

/**
 * One line of the conductor's review sheet — the unit a checkbox holds back. A
 * project diff is one line per field (the venue can go out while a call time
 * waits); a creation, a removal or a rehearsal's whole diff is one indivisible
 * line. `metadata` is the payload the emitter built, so the sheet renders the
 * line from exactly the facts the artist's own message will carry.
 */
export interface AnnouncementChange {
  id: string;
  /** The pending rows this line stands for — what `exclude`/`discard` act on. */
  row_ids: string[];
  subject_type: AnnouncementSubject;
  subject_id: string;
  kind: AnnouncementKind;
  notification_type: string;
  level: AnnouncementLevel;
  /** The single field this line reports, when it is one line of a wider diff;
   *  empty for anything indivisible. */
  field: string;
  metadata: Record<string, unknown>;
  /** How many people this line reaches. */
  recipient_count: number;
  /** Whose part this is, for a personal line — above all, who is about to be told
   *  they are off the cast. Empty for a broadcast. */
  recipient_name: string;
  /** Held back by the conductor (or by the rule that holds a whole subject when
   *  its creation is held). The row stays pending; nothing is discarded. */
  is_held: boolean;
}

/** One reader's share of the publication — the fold seen from their side. */
export interface AnnouncementRecipientShare {
  recipient_id: string;
  name: string;
  /** The change ids that reach this person. */
  change_ids: string[];
  /** True when their several changes arrive as one composite briefing. */
  is_briefing: boolean;
}

export interface AnnouncementReview {
  project_id: string;
  /** Raw rows still waiting — higher than `change_count` when a value moved back. */
  pending_count: number;
  /** How many distinct changes the sheet lists. */
  change_count: number;
  /** How many messages the current selection would actually send, counted in
   *  envelopes rather than events — one change broadcast to twelve singers is
   *  twelve. This is the number on the confirm button. */
  message_count: number;
  briefing_count: number;
  recipient_count: number;
  /** True when the queue holds a cast removal — discarding it wholesale would
   *  leave that person removed and never told. */
  has_cast_removal: boolean;
  changes: AnnouncementChange[];
  recipients: AnnouncementRecipientShare[];
}

export interface AnnouncementPublishResult {
  announcements: number;
  messages: number;
  briefings: number;
  recipients: number;
  rows: number;
  held: number;
}

export type ScorePackageStatus = "IDLE" | "QUED" | "BLDG" | "RDY" | "FAIL";

export interface ScorePackageConfig {
  density_mode: "CONCERT" | "MASS";
  include_title_page: boolean;
  include_toc: boolean;
  include_page_numbers: boolean;
  include_bookmarks: boolean;
  normalize_to_a4: boolean;
  duplex_mode: boolean;
  /** Cover the page numbers the editions print themselves, so the book carries
   *  only its own continuous folio. Detected from the PDF's text layer; a
   *  scanned edition without one keeps its numbering. */
  hide_source_page_numbers: boolean;
  include_cards: boolean;
  /** Book-wide default set of card elements. Per-item cards inherit this list
   *  unless they pin their own — global default, per-item override, same
   *  element vocabulary on both surfaces. */
  card_default_elements: CardElement[];
  translation_language: string;
  /** Singers' copies carry the conductor's `shared` markings, composed at
   *  download. Applies to the next download at once; a file already on a
   *  singer's device changes only when they download it again. */
  include_markings: boolean;
}

/** Toggleable element of a per-piece frontispiece card. */
export type CardElement =
  | "eyebrow"
  | "meta"
  | "cast"
  | "movements"
  | "text"
  | "translation"
  | "note"
  | "ipa";

/** Traffic light for a single card element's data. `na` = the element cannot
 * meaningfully exist for this piece (e.g. a translation when the piece is
 * already sung in the book's language) — informational, never a gap. */
export type ElementStatus = "ready" | "low" | "missing" | "na";

/** Roll-up readiness for one program item. */
export type ItemReadinessOverall = "ready" | "low" | "incomplete" | "no_edition";

export interface ScorePackageEditionOption {
  id: string;
  label: string;
  page_count: number | null;
  is_default: boolean;
  ingestion_status: string;
  license_type: ScoreLicenseType;
  copies_owned: number | null;
}

/** Set when a LICENSED_COPIES edition is bound for more singers than owned copies. */
export interface CopiesShortfall {
  copies_owned: number;
  cast_size: number;
}

/** One piece-level translation the conductor can pin to an item's card; the
 * cockpit composes the display label (language + singable/literal) via i18n. */
export interface ScorePackageTranslationOption {
  id: string;
  language: string;
  is_singable: boolean;
  translator: string;
}

export interface ScorePackageItemReadiness {
  overall: ItemReadinessOverall;
  elements: Record<CardElement, ElementStatus>;
}

/**
 * How this piece's choir markings fare in the book, whether or not the singers'
 * copies currently carry them. `wrong_edition` is the one that needs shouting
 * about: the marks exist, but on an edition this item no longer binds, so
 * pinning another one silently discarded every cue. `pending` means a rebuild
 * would bring marks in that the stored book cannot carry yet.
 */
export type MarkingsStatus =
  | "none"
  | "ready"
  | "pending"
  | "partial"
  | "wrong_edition";

export interface ScorePackageItemMarkings {
  status: MarkingsStatus;
  /** Marks on this item's pages of the stored book — what a copy carries now. */
  on_book: number;
  /** Marks inside the draft's page range — what the book carries once built. */
  printed: number;
  /** Inside the draft's range but on pages the stored book lacks. */
  pending_rebuild: number;
  /** Marks the page trim drops. */
  outside_range: number;
  /** Marks sitting on a different edition of the same piece. */
  other_edition: number;
}

/** A layer that reads the same for every reader allowed to ask for it. */
export type BookWideMarkLayer = "shared" | "conductor" | "leader";

export interface BookLayerCensus {
  /** Marks that land on the stored book, once per sheet they land on. */
  marks: number;
  /** Pages of the stored book carrying at least one of them. */
  sheets: number;
}

/**
 * What each copy the cockpit can hand out would carry, measured on the stored
 * file. `map_available` is false for a book uploaded by hand: no app mark can
 * be placed on it. `legacy_ink` marks a book whose pages already contain the
 * choir layer from an older builder — no clean copy exists until a rebuild.
 */
export interface ScorePackageBookMarks {
  map_available: boolean;
  legacy_ink: boolean;
  layers: Partial<Record<BookWideMarkLayer, BookLayerCensus>>;
}

/** One program item as rendered in the build cockpit, with its overrides. */
export interface ScorePackageItem {
  id: string;
  order: number;
  piece_id: string;
  title: string;
  composer: string;
  is_encore: boolean;
  editions: ScorePackageEditionOption[];
  explicit_edition_id: string | null;
  selected_edition_id: string | null;
  edition_page_count: number | null;
  /** Licence of the resolved edition; null when no edition binds. */
  selected_license_type: ScoreLicenseType | null;
  /** Present when the bound licensed edition is short of copies for the cast. */
  copies_shortfall: CopiesShortfall | null;
  has_pdf: boolean;
  suggested_start: number | null;
  pdf_page_start: number | null;
  pdf_page_end: number | null;
  translations: ScorePackageTranslationOption[];
  explicit_translation_id: string | null;
  selected_translation_id: string | null;
  performers: string;
  section_label: string;
  role_prefix: string;
  /** Writable slot code; the three fields below are what it resolves to. */
  liturgical_slot: string;
  slot_label: string;
  /** What the card actually prints once the overrides are resolved against the
   *  slot — the cockpit shows these as the placeholders of the two override
   *  fields, so an empty field reads as "inherited", not as "missing". */
  section_effective: string;
  role_prefix_effective: string;
  card_enabled: boolean | null;
  card_enabled_effective: boolean;
  card_elements: CardElement[] | null;
  card_elements_effective: CardElement[];
  /** Elements the book prints but this card leaves out for the piece's text decision. */
  withheld_elements: CardElement[];
  /**
   * Which layer decided the card's elements: this concert's own list, the
   * piece's decision in the library, the analysis's recommendation, or the
   * book's settings.
   */
  card_origin: "item" | "piece" | "suggestion" | "book";
  piece_print_text: {
    choice: PrintTextChoice;
    recommendation: PrintTextRecommendation | null;
  };
  text_override: string;
  note_override: string;
  /** The note starts a page of its own instead of the card being fitted. */
  note_on_new_page: boolean;
  /** Per-item pin; null inherits the package setting. */
  hide_source_page_numbers: boolean | null;
  hide_source_page_numbers_effective: boolean;
  /** Which bound edition pages lose their own number in print; null without
   *  an edition. Reported whether or not the setting is effective. */
  source_folios: ScorePackageSourceFolios | null;
  readiness: ScorePackageItemReadiness;
  markings: ScorePackageItemMarkings;
}

/** The edition-folio summary of one programme item, in edition page numbers. */
export interface ScorePackageSourceFolios {
  /** Pages where a detected number stays covered; null until the edition
   *  preview has run the detector over this file. */
  automatic_pages: number[] | null;
  /** Pages where a manager's cover rectangle prints. */
  manual_pages: number[];
  /** Pages where a keep cancels at least one cover. */
  kept_pages: number[];
}

/** One reviewed rectangle on the edition's visible page, as fractions of it. */
export interface EditionFolioRule {
  first: number;
  last: number;
  parity: "all" | "odd" | "even";
  mode: "cover" | "keep";
  x: number;
  y: number;
  w: number;
  h: number;
  tone?: string;
}

/** A number the detector covers on its own, on the visible page. */
export interface EditionFolioDetection {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The edition preview's review state, bound to the file's hash. */
export interface EditionFolioReview {
  sha256: string;
  pages: number;
  rules: EditionFolioRule[];
  /** Null when the file could not be read for detection. */
  automatic: EditionFolioDetection[] | null;
}

/** Mutable per-item overrides accepted by the cockpit PATCH endpoint. */
export interface ScorePackageItemPatch {
  score_edition_id: string | null;
  pdf_page_start: number | null;
  pdf_page_end: number | null;
  translation_id: string | null;
  performers: string;
  section_label: string;
  role_prefix: string;
  liturgical_slot: string;
  card_enabled: boolean | null;
  card_elements: CardElement[] | null;
  text_override: string;
  note_override: string;
  note_on_new_page: boolean;
  hide_source_page_numbers: boolean | null;
}

/**
 * A layer the server can compose onto a copy of the binder. The stored book
 * carries none of them, because the stand draws every layer live over it.
 * `shared` is the conductor's word to the choir, served only while the book's
 * own `include_markings` is on; `personal` is the asker's own pencil;
 * `conductor` is manager-only; `leader` goes to managers and whoever runs the
 * project.
 */
export type ScoreMarkLayer = "shared" | "personal" | "conductor" | "leader";

/** One layer the reader may ask to have drawn onto their copy. */
export interface ScoreMarkLayerAvailability {
  /** How many of its marks would land on the stored book. */
  count: number;
  /** Whether asking for it changes this reader's copy at all. */
  servable: boolean;
}

/**
 * What the stored book could carry for this reader. `count` answers for the
 * asked-for layers together: marks on pages the book trimmed away must not
 * raise a control that would hand back an identical file. `layers` answers for
 * every layer this reader may download, so the viewer can offer each by name.
 */
export interface ScoreMarksAvailability {
  available: boolean;
  count: number;
  map_available: boolean;
  legacy_ink: boolean;
  include_markings: boolean;
  layers: Partial<Record<ScoreMarkLayer, ScoreMarkLayerAvailability>>;
}

/**
 * One page of the assembled book, told in the terms the screen needs: which
 * edition page it shows, and inside which rectangle of the sheet. `box` is
 * `[left, top, width, height]` as fractions of the whole page, measured from
 * its top-left — so it survives any zoom, and a marking stored normalized
 * against the edition lands exactly where it was drawn.
 */
export interface ScoreBookFrame {
  /** 1-based page of the book PDF. */
  page: number;
  edition: string;
  /** 1-based page within that edition — what `Annotation.page_number` counts. */
  src_page: number;
  box: [number, number, number, number];
}

/** One programme item's stretch of the book, its opening card included. */
export interface ScoreBookItem {
  id: string;
  order: number;
  title: string;
  composer: string;
  is_encore: boolean;
  first_page: number;
  last_page: number;
}

/** A programme item the book binds no page of. */
export type ScoreBookUnboundItem = Omit<ScoreBookItem, "first_page" | "last_page">;

/**
 * One page's printed number, in page order. `kind` names a page that has
 * none: `title` is the title page, the rest are the build's own page kinds.
 */
export interface ScoreBookPageLabel {
  folio: number | null;
  kind: "title" | "front" | "pad" | "spacer" | "card" | "music";
}

/**
 * The binder's map. `available: false` is the ordinary answer for a book that
 * was uploaded by hand rather than assembled — it has no map, so it has no
 * pencil either, and the reader simply gets the book they had before.
 */
export interface ScoreBookMap {
  available: boolean;
  pages: ScoreBookFrame[];
  items: ScoreBookItem[];
  /**
   * Programme items the book holds no pages for, so the stand can list the
   * whole running order. Optional for a map kept on the device from before.
   */
  unbound?: ScoreBookUnboundItem[];
  /**
   * Every page's printed number; empty for a book printed without numbers.
   * Optional because a map kept on the device (query snapshot, service-worker
   * copy) may predate it, and such a map still reads, in file pages.
   */
  labels?: ScoreBookPageLabel[];
  /**
   * Names the stored file's BYTES. Present even when there is no map (a
   * hand-uploaded book is still a book), empty only when there is nothing to
   * read. It is what makes an offline copy findable — see `scoreBookPdfUrl`.
   */
  stamp: string;
}

/**
 * Where the binder's map lives. Named here rather than inlined because the
 * service worker keeps the last answer under this exact path — it is what lets
 * a downloaded book still know which edition page each of its pages shows once
 * the phone is out of signal and the query snapshot has expired.
 */
export const scoreBookMapUrl = (projectId: string | number): string =>
  `${PROJECTS_BASE_URL}${projectId}/score_map/`;

/**
 * Where the binder's bytes live. With a `stamp` the URL names the build it
 * expects, which is the whole basis of keeping the book offline: the device may
 * answer such a request from disk, because a rebuilt book asks under a
 * different name and can never be served in its place. Without one the request
 * is a one-off that always goes to the server (see `BINDER_STAMP_PARAM`).
 */
export const scoreBookPdfUrl = (
  projectId: string | number,
  stamp = "",
): string => {
  const base = `${PROJECTS_BASE_URL}${projectId}/score_pdf/`;
  return stamp
    ? `${base}?${BINDER_STAMP_PARAM}=${encodeURIComponent(stamp)}`
    : base;
};

/** Build state + readiness of a project's auto-assembled concert score book. */
export interface ScorePackageState {
  status: ScorePackageStatus;
  status_display: string;
  /**
   * Queued or building, but past the point where anyone could still be working on
   * it — a worker died, or the job was never picked up. Distinct from `status`
   * alone: the cockpit must stop spinning and hand the conductor his button back.
   */
  build_stalled: boolean;
  is_stale: boolean;
  has_pdf: boolean;
  page_count: number | null;
  generated_at: string | null;
  /** Increments on every successful build — stamps printed/distributed copies. */
  build_version: number;
  /** When a singer first downloaded the current build (null = not yet out). */
  distributed_at: string | null;
  /** The current book has reached the singers — a rebuild silently replaces it. */
  is_distributed: boolean;
  /** The current score_pdf was hand-uploaded, not generated — hide version/staleness. */
  is_manual_upload: boolean;
  error: string;
  book_marks: ScorePackageBookMarks;
  total_pieces: number;
  bindable_pieces: number;
  pieces_without_pdf: string[];
  /**
   * Titles the book leaves out because only players are cast on them — still
   * the programme's, absent from `items` and from `total_pieces`.
   */
  instrumental_pieces: string[];
  /**
   * The bound book still carries an item that has since turned instrumental:
   * singers are refused it until the conductor rebuilds.
   */
  book_withheld_from_choir: boolean;
  /** Active ensemble size — the number a licensed edition's copies is checked against. */
  cast_size: number;
  /** Titles whose bound licensed edition is short of physical copies for the cast. */
  pieces_over_copies: string[];
  card_elements: CardElement[];
  config: ScorePackageConfig;
  items: ScorePackageItem[];
}

/** One rasterised edition page in the build-cockpit page-trim strip. */
export interface ScorePackageThumbnail {
  page: number;
  /** Inline WebP data URI, so the whole strip renders from one gated response. */
  src: string;
}

/** Page thumbnails for a program item's resolved edition (visual page-range trim). */
export interface ScorePackageThumbnailManifest {
  /** False when the host has no rasteriser — the cockpit keeps manual page entry. */
  available: boolean;
  edition_id: string | null;
  width: number;
  page_count: number | null;
  thumbnails: ScorePackageThumbnail[];
}

export const ProjectService = {
  getAll: async (): Promise<Project[]> => {
    const response = await api.get(PROJECTS_BASE_URL);
    return response.data.results ?? response.data ?? [];
  },

  getById: async (id: string | number): Promise<Project> => {
    const response = await api.get<Project>(`${PROJECTS_BASE_URL}${id}/`);
    return response.data;
  },

  getPublicationPreview: async (
    projectId: string | number,
  ): Promise<ProjectPublicationPreview> => {
    const response = await api.get<ProjectPublicationPreview>(
      `${PROJECTS_BASE_URL}${projectId}/publish/`,
    );
    return response.data;
  },

  /** Takes the project live and sends one full invitation per awaiting artist. */
  publish: async (projectId: string | number): Promise<Project> => {
    const response = await api.post<Project>(
      `${PROJECTS_BASE_URL}${projectId}/publish/`,
    );
    return response.data;
  },

  /**
   * The review sheet's preview for a given selection. `exclude` holds those lines
   * back and `hasNote` applies the note's fold, so the counts follow the boxes the
   * conductor has unticked. Only the note's presence changes the arithmetic — its
   * text is sent only when publishing.
   */
  getAnnouncementReview: async (
    projectId: string | number,
    exclude: readonly string[] = [],
    hasNote = false,
  ): Promise<AnnouncementReview> => {
    const response = await api.get<AnnouncementReview>(
      `${PROJECTS_BASE_URL}${projectId}/announcements/`,
      { params: { exclude: exclude.join(","), with_note: hasNote ? 1 : 0 } },
    );
    return response.data;
  },

  /** Publishes the queue, sending everything except the held `exclude` rows and
   *  carrying the conductor's `note` when there is one. */
  publishAnnouncements: async (
    projectId: string | number,
    payload: { note?: string; exclude?: readonly string[] } = {},
  ): Promise<AnnouncementPublishResult> => {
    const response = await api.post<AnnouncementPublishResult>(
      `${PROJECTS_BASE_URL}${projectId}/announcements/`,
      { note: payload.note ?? "", exclude: payload.exclude ?? [] },
    );
    return response.data;
  },

  /** Abandons the whole queue without telling anyone. The saved data stands. */
  discardAnnouncements: async (
    projectId: string | number,
  ): Promise<{ discarded: number }> => {
    const response = await api.delete<{ discarded: number }>(
      `${PROJECTS_BASE_URL}${projectId}/announcements/`,
    );
    return response.data;
  },

  create: async (data: ProjectCreateDTO): Promise<Project> => {
    const response = await api.post<Project>(PROJECTS_BASE_URL, data);
    return response.data;
  },

  update: async (
    id: string | number,
    data: ProjectUpdateDTO,
  ): Promise<Project> => {
    const response = await api.patch<Project>(
      `${PROJECTS_BASE_URL}${id}/`,
      data,
    );
    return response.data;
  },

  remove: async (id: string | number): Promise<void> => {
    await api.delete(`${PROJECTS_BASE_URL}${id}/`);
  },

  /**
   * `params` carries the document's shape, not a filter: `export_day_sheet`
   * resolves the audience from the caller, and a manager passes
   * `{ audience: "production" }` to get the stage manager's day card instead of
   * the personal one they are not entitled to.
   */
  downloadReport: async (
    projectId: string,
    endpoint: ProjectReportEndpoint,
    params?: Record<string, string>,
  ): Promise<AxiosResponse<Blob>> =>
    api.get(`${PROJECTS_BASE_URL}${projectId}/${endpoint}/`, {
      responseType: "blob",
      params,
    }),

  uploadScorePdf: async (projectId: string, file: File): Promise<Project> => {
    const formData = new FormData();
    formData.append("score_pdf", file);
    const response = await api.post<Project>(
      `${PROJECTS_BASE_URL}${projectId}/score_pdf/`,
      formData,
      { headers: { "Content-Type": "multipart/form-data" } },
    );
    return response.data;
  },

  removeScorePdf: async (projectId: string): Promise<void> => {
    await api.delete(`${PROJECTS_BASE_URL}${projectId}/score_pdf/`);
  },

  /**
   * The stage manager's concert-day card. Same endpoint as the personal day
   * sheet, asked for in its production shape — which the server only grants a
   * manager. Assembled per request, so it is never cached.
   */
  fetchDayCardBlob: async (projectId: string | number): Promise<Blob> => {
    const response = await api.get(
      `${PROJECTS_BASE_URL}${projectId}/export_day_sheet/`,
      { responseType: "blob", params: { audience: "production" } },
    );
    return response.data as Blob;
  },

  /**
   * The concert binder. With no `marks` it is the clean stored book, which only
   * a surface that draws the marks live over it may ask for. Every copy that
   * leaves the app names its layers — `BOOK_COPY_LAYERS` at the least — and the
   * server composes them onto that download alone; the stored book is
   * untouched: what differs is the copy, not the file.
   *
   * `stamp` (from `getScoreMap`) makes the request name the bytes it expects,
   * which is the only form the service worker will keep on the device.
   */
  fetchScorePdfBlob: async (
    projectId: string,
    marks: readonly ScoreMarkLayer[] = [],
    stamp = "",
  ): Promise<Blob> => {
    const response = await api.get(scoreBookPdfUrl(projectId, stamp), {
      responseType: "blob",
      params: marks.length ? { [BINDER_MARKS_PARAM]: marks.join(",") } : undefined,
    });
    return response.data;
  },

  /**
   * Whether the caller has marks of their own that this book could carry, and
   * how many would land. Drives whether the download switch is offered at all.
   */
  getScoreMarksAvailability: async (
    projectId: string | number,
    layers?: readonly ScoreMarkLayer[],
  ): Promise<ScoreMarksAvailability> => {
    const response = await api.get<ScoreMarksAvailability>(
      `${PROJECTS_BASE_URL}${projectId}/score_marks/`,
      layers?.length ? { params: { layers: layers.join(",") } } : undefined,
    );
    return response.data;
  },

  /**
   * What each page of the book is. Cheap, cacheable and completely
   * reader-independent — it describes the file, not the person holding it.
   */
  getScoreMap: async (projectId: string | number): Promise<ScoreBookMap> => {
    const response = await api.get<ScoreBookMap>(scoreBookMapUrl(projectId));
    return response.data;
  },

  getScorePackageState: async (
    projectId: string | number,
  ): Promise<ScorePackageState> => {
    const response = await api.get<ScorePackageState>(
      `${PROJECTS_BASE_URL}${projectId}/score_package/`,
    );
    return response.data;
  },

  generateScorePackage: async (
    projectId: string | number,
    config?: Partial<ScorePackageConfig>,
  ): Promise<ScorePackageState> => {
    const response = await api.post<ScorePackageState>(
      `${PROJECTS_BASE_URL}${projectId}/score_package/`,
      config ?? {},
    );
    return response.data;
  },

  /** Persist global score-package layout settings (no build); returns fresh state. */
  updateScorePackageConfig: async (
    projectId: string | number,
    patch: Partial<ScorePackageConfig>,
  ): Promise<ScorePackageState> => {
    const response = await api.patch<ScorePackageState>(
      `${PROJECTS_BASE_URL}${projectId}/score_package/config/`,
      patch,
    );
    return response.data;
  },

  /** Persist one program item's build-cockpit overrides; returns the fresh state. */
  updateScorePackageItem: async (
    projectId: string | number,
    itemId: string,
    patch: Partial<ScorePackageItemPatch>,
  ): Promise<ScorePackageState> => {
    const response = await api.patch<ScorePackageState>(
      `${PROJECTS_BASE_URL}${projectId}/score_package/item/`,
      { item_id: itemId, ...patch },
    );
    return response.data;
  },

  /** Render one program item's card to a PDF for the live cockpit preview. */
  fetchScorePackageCardPreviewBlob: async (
    projectId: string | number,
    itemId: string,
  ): Promise<Blob> => {
    const response = await api.get(
      `${PROJECTS_BASE_URL}${projectId}/score_package/preview/`,
      { params: { item: itemId }, responseType: "blob" },
    );
    return response.data as Blob;
  },

  /** Fetch a score-edition PDF through the gated download, for the page picker. */
  fetchScoreEditionBlob: async (editionId: string): Promise<Blob> => {
    const response = await api.get(`/api/materials/scores/${editionId}/download/`, {
      responseType: "blob",
    });
    return response.data as Blob;
  },

  /** Page thumbnails of an item's resolved edition, for visual page-range trimming. */
  fetchScorePackageThumbnails: async (
    projectId: string | number,
    itemId: string,
  ): Promise<ScorePackageThumbnailManifest> => {
    const response = await api.get<ScorePackageThumbnailManifest>(
      `${PROJECTS_BASE_URL}${projectId}/score_package/thumbnails/`,
      { params: { item: itemId } },
    );
    return response.data;
  },

  getArtistsDictionary: async (): Promise<Artist[]> => {
    const response = await api.get(ARTISTS_BASE_URL);
    return response.data.results ?? response.data ?? [];
  },

  getPiecesDictionary: async (): Promise<Piece[]> => {
    const response = await api.get(PIECES_BASE_URL);
    return response.data.results ?? response.data ?? [];
  },

  getCollaboratorsDictionary: async (): Promise<Collaborator[]> => {
    const response = await api.get(COLLABORATORS_BASE_URL);
    return response.data.results ?? response.data ?? [];
  },

  /** The words used on earlier plans with their kinds, most used first (managers). */
  getDayPlanWords: async (): Promise<DayPlanWord[]> => {
    const response = await api.get<DayPlanWord[]>(`${PROJECTS_BASE_URL}day-plan-words/`);
    return response.data;
  },

  getVoiceLinesDictionary: async (): Promise<VoiceLineOption[]> => {
    const response = await api.get(VOICE_LINES_BASE_URL);
    return response.data.results ?? response.data ?? [];
  },

  getParticipationsByProject: async (
    projectId: string | number,
  ): Promise<Participation[]> => {
    const response = await api.get(
      buildListUrl(PARTICIPATIONS_BASE_URL, { project: projectId }),
    );
    return response.data.results ?? response.data ?? [];
  },

  createParticipation: async (
    data: ParticipationCreateDTO,
  ): Promise<Participation> => {
    const response = await api.post<Participation>(
      PARTICIPATIONS_BASE_URL,
      data,
    );
    return response.data;
  },

  updateParticipation: async (
    id: string | number,
    data: ParticipationUpdateDTO,
  ): Promise<Participation> => {
    const response = await api.patch<Participation>(
      `${PARTICIPATIONS_BASE_URL}${id}/`,
      data,
    );
    return response.data;
  },

  /** Writes one rearranged voice section; resolves with the rows it touched. */
  saveCastOrder: async (data: CastOrderDTO): Promise<Participation[]> => {
    const response = await api.put<Participation[]>(
      `${PARTICIPATIONS_BASE_URL}order/`,
      data,
    );
    return response.data;
  },

  updateParticipationStatus: async (
    id: string,
    status: "CON" | "DEC",
  ): Promise<Participation> => {
    const response = await api.patch<Participation>(
      `${PARTICIPATIONS_BASE_URL}${id}/status/`,
      { status },
    );
    return response.data;
  },

  deleteParticipation: async (id: string | number): Promise<void> => {
    await api.delete(`${PARTICIPATIONS_BASE_URL}${id}/`);
  },

  getRehearsalsByProject: async (
    projectId: string | number,
  ): Promise<Rehearsal[]> => {
    const response = await api.get(
      buildListUrl(REHEARSALS_BASE_URL, { project: projectId }),
    );
    return response.data.results ?? response.data ?? [];
  },

  scheduleRehearsals: async (data: RehearsalSeriesCreateDTO): Promise<Rehearsal[]> => {
    const response = await api.post<Rehearsal[]>(`${REHEARSALS_BASE_URL}series/`, data);
    return response.data;
  },

  updateRehearsal: async (
    id: string | number,
    data: RehearsalUpdateDTO,
  ): Promise<Rehearsal> => {
    const response = await api.patch<Rehearsal>(
      `${REHEARSALS_BASE_URL}${id}/`,
      data,
    );
    return response.data;
  },

  deleteRehearsal: async (id: string | number): Promise<void> => {
    await api.delete(`${REHEARSALS_BASE_URL}${id}/`);
  },

  getCrewAssignmentsByProject: async (
    projectId: string | number,
  ): Promise<CrewAssignment[]> => {
    const response = await api.get(
      buildListUrl(CREW_ASSIGNMENTS_BASE_URL, { project: projectId }),
    );
    return response.data.results ?? response.data ?? [];
  },

  createCrewAssignment: async (
    data: CrewAssignmentCreateDTO,
  ): Promise<CrewAssignment> => {
    const response = await api.post<CrewAssignment>(
      CREW_ASSIGNMENTS_BASE_URL,
      data,
    );
    return response.data;
  },

  updateCrewAssignment: async (
    id: string | number,
    data: CrewAssignmentUpdateDTO,
  ): Promise<CrewAssignment> => {
    const response = await api.patch<CrewAssignment>(
      `${CREW_ASSIGNMENTS_BASE_URL}${id}/`,
      data,
    );
    return response.data;
  },

  deleteCrewAssignment: async (id: string | number): Promise<void> => {
    await api.delete(`${CREW_ASSIGNMENTS_BASE_URL}${id}/`);
  },

  getProgramByProject: async (
    projectId: string | number,
  ): Promise<ProgramItem[]> => {
    const response = await api.get(
      buildListUrl(PROGRAM_ITEMS_BASE_URL, { project: projectId }),
    );
    const data = response.data.results ?? response.data ?? [];
    return [...data].sort(
      (a: ProgramItem, b: ProgramItem) => a.order - b.order,
    );
  },

  /** The liturgical vocabulary in the caller's language. Static per language —
   *  see `SESSION_STATIC_DICTIONARY` and the language-keyed query key. */
  getLiturgicalSlots: async (): Promise<LiturgicalSlotVocabulary> => {
    const response = await api.get<LiturgicalSlotVocabulary>(
      `${PROGRAM_ITEMS_BASE_URL}slots/`,
    );
    return response.data;
  },

  createProgramItem: async (
    data: ProgramItemCreateDTO,
  ): Promise<ProgramItem> => {
    const response = await api.post<ProgramItem>(PROGRAM_ITEMS_BASE_URL, data);
    return response.data;
  },

  updateProgramItem: async (
    id: string | number,
    data: ProgramItemUpdateDTO,
  ): Promise<ProgramItem> => {
    const response = await api.patch<ProgramItem>(
      `${PROGRAM_ITEMS_BASE_URL}${id}/`,
      data,
    );
    return response.data;
  },

  /** Writes a programme's new order; resolves with the programme as stored. */
  saveProgrammeOrder: async (data: ProgrammeOrderDTO): Promise<ProgramItem[]> => {
    const response = await api.post<ProgramItem[]>(
      `${PROGRAM_ITEMS_BASE_URL}reorder/`,
      data,
    );
    return response.data;
  },

  deleteProgramItem: async (id: string | number): Promise<void> => {
    await api.delete(`${PROGRAM_ITEMS_BASE_URL}${id}/`);
  },

  getPieceCastingsByProject: async (
    projectId: string | number,
  ): Promise<PieceCasting[]> => {
    const response = await api.get(
      buildListUrl(PIECE_CASTINGS_BASE_URL, {
        participation__project: projectId,
      }),
    );
    return response.data.results ?? response.data ?? [];
  },

  /** Saves one piece's divisi board whole; resolves with the persisted board. */
  savePieceCastingBoard: async (
    data: PieceCastingBoardDTO,
  ): Promise<PieceCasting[]> => {
    const response = await api.put<PieceCasting[]>(
      `${PIECE_CASTINGS_BASE_URL}board/`,
      data,
    );
    return response.data;
  },

  /**
   * Saves several pieces' boards in one transaction; resolves with every
   * persisted seat across them.
   */
  savePieceCastingBoards: async (
    data: PieceCastingBoardsDTO,
  ): Promise<PieceCasting[]> => {
    const response = await api.put<PieceCasting[]>(
      `${PIECE_CASTINGS_BASE_URL}boards/`,
      data,
    );
    return response.data;
  },

  /** Every named and legacy solo across the project's programme. */
  getSolosByProject: async (projectId: string | number): Promise<ProjectSolos> => {
    const response = await api.get<ProjectSolos>(
      buildListUrl(`${PIECE_CASTINGS_BASE_URL}solos/`, { project: projectId }),
    );
    return response.data;
  },

  /** Saves one piece's named solos whole; resolves with that piece's solos. */
  savePieceSolos: async (data: PieceSoloAssignmentsDTO): Promise<ProjectSolos> => {
    const response = await api.put<ProjectSolos>(
      `${PIECE_CASTINGS_BASE_URL}solos/`,
      data,
    );
    return response.data;
  },

  /** Names one legacy solo; resolves with the converted piece's solos. */
  convertLegacySolo: async (data: ConvertLegacySoloDTO): Promise<ProjectSolos> => {
    const response = await api.post<ProjectSolos>(
      `${PIECE_CASTINGS_BASE_URL}convert-solo/`,
      data,
    );
    return response.data;
  },

  getAttendancesByProject: async (
    projectId: string | number,
  ): Promise<Attendance[]> => {
    const response = await api.get(
      buildListUrl(ATTENDANCES_BASE_URL, { rehearsal__project: projectId }),
    );
    return response.data.results ?? response.data ?? [];
  },

  createAttendance: async (data: AttendanceCreateDTO): Promise<Attendance> => {
    const response = await api.post<Attendance>(ATTENDANCES_BASE_URL, data);
    return response.data;
  },

  updateAttendance: async (
    id: string | number,
    data: AttendanceUpdateDTO,
  ): Promise<Attendance> => {
    const response = await api.patch<Attendance>(
      `${ATTENDANCES_BASE_URL}${id}/`,
      data,
    );
    return response.data;
  },

  deleteAttendance: async (id: string | number): Promise<void> => {
    await api.delete(`${ATTENDANCES_BASE_URL}${id}/`);
  },
};
