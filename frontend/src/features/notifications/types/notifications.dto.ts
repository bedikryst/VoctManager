// frontend/src/features/notifications/types/notifications.dto.ts

import type { RehearsalPlanWindow } from "@/shared/types";

export type NotificationLevel = "INFO" | "WARNING" | "URGENT";

export type NotificationType =
  | "PROJECT_INVITATION"
  | "PROJECT_UPDATED"
  | "PROJECT_CANCELLED"
  | "PROJECT_REMINDER"
  | "PROJECT_BRIEFING"
  | "REHEARSAL_SCHEDULED"
  | "REHEARSAL_UPDATED"
  | "REHEARSAL_CANCELLED"
  | "REHEARSAL_REMINDER"
  | "REHEARSAL_DELEGATED"
  | "REHEARSAL_DELEGATION_ENDED"
  | "REHEARSAL_LEAD_ASSIGNED"
  | "REHEARSAL_DEBRIEF_POSTED"
  | "PIECE_CASTING_ASSIGNED"
  | "PIECE_CASTING_UPDATED"
  | "MATERIAL_UPLOADED"
  | "SCORE_MARKS_SHARED"
  | "CONTRACT_ISSUED"
  | "ABSENCE_REQUESTED"
  | "ABSENCE_APPROVED"
  | "ABSENCE_REJECTED"
  | "SYSTEM_ALERT"
  | "PARTICIPATION_RESPONSE"
  | "ATTENDANCE_SUBMITTED"
  | "ANNOUNCEMENT_PENDING"
  | "SITE_COPY_PROPOSED"
  | "CUSTOM_ADMIN_MESSAGE"
  | "MESSAGE_RECEIVED"
  | "CHANNEL_MESSAGE"
  | "NOTIFICATION_READ_RECEIPT";

// ==========================================
// STRICT METADATA PAYLOADS
// ==========================================
//
// Metadata carries STRUCTURED, language-neutral data only (stable status/field
// codes, names, ISO datetimes, display fallbacks). The in-app row composes its own copy from
// these codes in the viewer's current UI language — see NotificationItem.tsx.

/** One audited field change; `field` is a stable key localized at render time. */
export interface FieldChange {
  field: string;
  old?: string | null;
  new?: string | null;
}

export interface EventMomentMetadata {
  starts_at?: string | null;
  starts_at_display?: string | null;
  /** The closing moment of a span; absent on a single event. */
  ends_at?: string | null;
  timezone?: string | null;
}

export type ProjectChangeEvent = "updated" | "removed";
export type CastingChangeEvent = "updated" | "removed";

/** Attendance status (PRESENT/LATE/EXCUSED/ABSENT) or participation RSVP (INV/CON/DEC). */
export type RosterStatusCode = string;

/**
 * Where the reader's plan starts when that is before the call: a trip's
 * departure the day before, or a joiner's sound check. Absent on a one-day
 * concert. A point travels as its word (the manager's text, printed as typed)
 * and its kind (a code, named in the reader's language); the word wins where
 * both are set. Mirrors `plan_start_metadata` in
 * `roster/queries/day_plan_queries.py`.
 */
export interface PlanStartMetadata {
  plan_starts_at?: string | null;
  plan_start_title?: string | null;
  plan_start_kind?: string | null;
  plan_start_place?: string | null;
}

/** One rehearsal inside an invitation's schedule block. */
export interface InvitationRehearsalMetadata extends EventMomentMetadata {
  rehearsal_id: string;
  location?: string;
  focus?: string;
  is_mandatory?: boolean;
}

/**
 * An invitation is the only message a singer gets before answering, so it states
 * the real cost of saying yes. Everything below `description` arrives with a
 * project published under the publication model; rows emitted before it — and
 * invitations to an artist joining a live project without a schedule — simply
 * omit them, so every consumer must tolerate their absence.
 */
export interface ProjectInvitationMetadata
  extends EventMomentMetadata,
    PlanStartMetadata {
  project_id: string;
  project_name: string;
  participation_id: string;
  /** Project.EventKind CODE; empty on legacy rows, which read as a concert. */
  event_kind?: string;
  inviter_name?: string;
  /** Legacy display fallback for rows emitted before the canonical event moment. */
  date_range?: string;
  location?: string;
  description?: string;
  call_time_at?: string;
  call_time_display?: string;
  dress_code?: string;
  rehearsals?: InvitationRehearsalMetadata[];
  /** Ordered programme, as piece titles. */
  program?: string[];
  /** This artist's own voice lines, as language-neutral VoiceLine codes. */
  voice_lines?: string[];
  /** Every line the programme divides into — the scope those codes are NAMED
   *  in. Empty on rows written before it existed; those keep their index. */
  voice_scope?: string[];
}

export interface ProjectUpdatedMetadata {
  project_id?: string;
  project_name: string;
  /** Project.EventKind CODE after the save; empty on legacy rows. */
  event_kind?: string;
  event?: ProjectChangeEvent;
  changes?: FieldChange[];
}

/** A cancellation names the event and the date it no longer holds. */
export interface ProjectCancelledMetadata extends EventMomentMetadata {
  project_id?: string;
  project_name: string;
  /** Project.EventKind CODE; empty on legacy rows. */
  event_kind?: string;
}

export interface ContractIssuedMetadata {
  contract_id?: string;
  project_id?: string;
  project_name: string;
  /** Project.EventKind CODE the contract pays for; empty on legacy rows. */
  event_kind?: string;
}

/** What a briefing item is about, and which lifecycle step it records. Mirrors
 *  the backend AnnouncementSubject / AnnouncementKind. */
export type BriefingSubject = "PROJECT" | "REHEARSAL" | "CASTING";
export type BriefingKind = "CREATED" | "CHANGED" | "REMOVED";

/**
 * One change inside a briefing. `metadata` is the payload the emitting service
 * built, untouched — so a briefing line renders from exactly the same facts as
 * the standalone notification it would otherwise have been, and the row needs no
 * second vocabulary for a rehearsal or a part.
 */
export interface BriefingItemMetadata {
  subject_type: BriefingSubject;
  kind: BriefingKind;
  notification_type: NotificationType;
  level: NotificationLevel;
  metadata: DefaultMetadata;
}

/**
 * Everything one artist has not been told about one project, published as a
 * single message. A recipient with only one piece of news never receives this —
 * they get that event's own notification, which names it more precisely.
 */
export interface ProjectBriefingMetadata {
  project_id?: string;
  project_name: string;
  /** Project.EventKind CODE; empty on legacy rows. */
  event_kind?: string;
  /** The conductor's own words, written when publishing the queue. */
  note?: string;
  items?: BriefingItemMetadata[];
}

/**
 * A live project whose announcement queue has been sitting unpublished, raised by
 * the clock rather than by an edit. Manager-only: it is a prompt to act, and only
 * a manager may publish.
 *
 * `change_count` is the same number the project hub's pill shows and
 * `recipient_count` is how many people have not been notified. How many messages
 * publication would actually send belongs to the review sheet's confirm button —
 * a third number here would only be one more thing to reconcile.
 */
export interface AnnouncementPendingMetadata {
  project_id: string;
  project_name: string;
  /** Project.EventKind CODE; empty on legacy rows, which read as a concert. */
  event_kind?: string;
  change_count?: number;
  recipient_count?: number;
  /** A count, not a rendered duration — the viewer's language decides whether it
   *  reads as hours or days. */
  waiting_hours?: number;
}

/** One page an editor touched during a sitting at the copy desk. `label` is the
 *  page's own name as the site prints it — a name, not copy to translate. */
export interface CopyScopeMetadata {
  scope: string;
  label?: string;
  count?: number;
}

/**
 * An editor's sitting at the copy desk, gathered into one message once they have
 * stopped. Staff-only: the reader is whoever applies an accepted proposal to the
 * repository and commits it.
 *
 * `locales` carries bare codes, never language names — whether "en" reads as
 * "English", "angielski" or "anglais" is answered in the viewer's language here.
 */
export interface SiteCopyProposedMetadata {
  author_id?: number | null;
  author_name: string;
  /** Waiting for a verdict. */
  proposal_count?: number;
  /** Accepted when their author, a trusted translator, saved them; waiting only for publication. */
  accepted_count?: number;
  scopes?: CopyScopeMetadata[];
  locales?: string[];
}

export interface ProjectReminderMetadata
  extends EventMomentMetadata,
    PlanStartMetadata {
  project_id?: string;
  project_name: string;
  /** Project.EventKind CODE; empty on legacy rows. */
  event_kind?: string;
  date_range?: string | null;
  location?: string | null;
}

export interface RehearsalScheduledMetadata extends EventMomentMetadata {
  rehearsal_id: string;
  project_id: string;
  project_name: string;
  location?: string;
  focus?: string;
}

/** The next evening a stand-in is due to run, when one is on the calendar. */
export interface DelegatedRehearsalMetadata extends EventMomentMetadata {
  rehearsal_id: string;
  location?: string;
  focus?: string;
}

/**
 * Somebody has been asked to run a project's rehearsals in the conductor's
 * place. The scope flags travel because they ARE the message: a delegation is
 * five permissions that leak differently, and "you are running rehearsals" on
 * its own leaves the reader guessing which doors opened.
 */
export interface RehearsalDelegationMetadata {
  project_id: string;
  project_name: string;
  /** Project.EventKind CODE; empty on legacy rows. */
  event_kind?: string;
  granted_by_name?: string;
  can_see_leader_marks?: boolean;
  can_take_roll_call?: boolean;
  can_open_materials?: boolean;
  can_mark_for_choir?: boolean;
  can_manage_led_rehearsals?: boolean;
  expires_at?: string | null;
  expires_at_display?: string;
  timezone?: string;
  note?: string;
  next_rehearsal?: DelegatedRehearsalMetadata | null;
}

/** The delegation has been taken back. Nothing to explain, only to withdraw. */
export interface RehearsalDelegationEndedMetadata {
  project_id: string;
  project_name: string;
  /** Project.EventKind CODE; empty on legacy rows. */
  event_kind?: string;
  revoked_by_name?: string;
}

/**
 * One evening announced as the reader's to run (`Rehearsal.led_by`). The
 * sections are S/A/T/B codes for a sectional and empty for a tutti; the row
 * names them in the viewer's language.
 */
export interface RehearsalLeadAssignedMetadata extends EventMomentMetadata {
  rehearsal_id: string;
  project_id: string;
  project_name: string;
  location?: string;
  focus?: string;
  sections?: string[];
}

/**
 * The evening's report is in, for the managers. `excerpt` is the opening of
 * the text, cut server-side; the whole of it is read on the rehearsal.
 */
export interface RehearsalDebriefPostedMetadata extends EventMomentMetadata {
  rehearsal_id: string;
  project_id: string;
  project_name: string;
  author_name?: string;
  excerpt?: string;
  location?: string;
  focus?: string;
}

export interface RehearsalUpdatedMetadata extends EventMomentMetadata {
  rehearsal_id: string;
  project_id: string;
  project_name: string;
  location?: string;
  focus?: string;
  changes: FieldChange[];
  /** A send of a plan the cast already received — the copy says it changed. */
  plan_revised?: boolean;
}

export interface RehearsalCancelledMetadata extends EventMomentMetadata {
  rehearsal_id?: string;
  project_id?: string;
  project_name: string;
  location?: string;
  focus?: string;
}

export interface RehearsalReminderMetadata extends EventMomentMetadata {
  rehearsal_id: string;
  project_id: string;
  project_name: string;
  rehearsal_date?: string | null;
  location?: string | null;
  focus?: string | null;
  /** The plan as it stood when the reminder went out — one entry per row, in
   *  order. The live plan is on the rehearsal page; this is the glance. */
  plan?: RehearsalPlanLine[];
  /**
   * This reader's own part of the evening, in the rehearsal's wall clock. The
   * reminder is the only rehearsal message addressed to one person, so it is
   * the only one that carries it. `null` = the plan has nothing to say (no
   * plan, or the whole evening); `calls_me: false` = no row calls this voice,
   * and the call still stands.
   */
  my_window?: RehearsalPlanWindow | null;
}

/** One row of a rehearsal plan as a notification carries it. */
export interface RehearsalPlanLine {
  time: string;
  title: string;
  note: string;
  /** Under "Jeśli starczy czasu". Absent on rows written before the reserve existed. */
  reserve?: boolean;
}

export interface PieceCastingMetadata extends EventMomentMetadata {
  piece_id?: string;
  piece_title: string;
  /** Language-neutral VoiceLine CODE (e.g. "B1"), localized at render time.
   *  Legacy rows may carry a pre-rendered label; the renderer falls back to it. */
  voice_line?: string;
  /** The bound arrangement's lines — the scope `voice_line` is named in, so a
   *  piece with one tenor line reads "Tenor". Empty on legacy rows. */
  voice_scope?: string[];
  /** The concert this part belongs to (name + `starts_at` moment). */
  project_id?: string;
  project_name?: string;
  event?: CastingChangeEvent;
  /**
   * A solo save records one change under the field `solo_assignments`, whose
   * `old`/`new` are JSON lists of the reader's solo duties — read through
   * `soloChangePhrases`, never shown as they are.
   */
  changes?: FieldChange[];
  /** After a solo save: every solo the reader holds on the piece, in order. */
  solo_assignments?: SoloDutyMetadata[];
  /** After a solo save: the reader's choir line (a CODE), absent for a soloist. */
  choir_voice_line?: string | null;
}

/** One named solo as a notification names it — a label, never a code. */
export interface SoloDutyMetadata {
  id: string;
  label: string;
  score_reference?: string;
}

export interface MaterialUploadedMetadata {
  piece_id?: string;
  piece_title?: string;
  /** What landed: "score" | "recording" — rendered as an accent pill. */
  material_kind?: string;
  composer_name?: string;
}

/** One piece named by "Powiadom chór". */
export interface MarkedPieceMetadata {
  piece_id: string;
  title: string;
  composer_name?: string;
}

/**
 * The conductor's "Powiadom chór": the pieces of one project whose choir marks
 * are new to this reader. Never sent on its own — only when he presses it.
 */
export interface ScoreMarksSharedMetadata {
  project_id: string;
  project_name: string;
  event_kind?: string;
  pieces: MarkedPieceMetadata[];
}

export interface AbsenceStatusMetadata extends EventMomentMetadata {
  rehearsal_id: string;
  project_name?: string;
  /** Legacy display fallback for rows emitted before the canonical event moment. */
  rehearsal_date?: string;
  /** A decision over a span: how many rehearsals it reached (`ends_at` closes
   *  it). Absent on a single evening. */
  rehearsal_count?: number | null;
}

export interface ManagerActionMetadata extends EventMomentMetadata {
  project_name: string;
  artist_name: string;
  artist_id?: string;
  project_id?: string;
  rehearsal_id?: string;
  /** Legacy display fallback for rows emitted before the canonical event moment. */
  rehearsal_date?: string;
  status?: RosterStatusCode;
  /** The RSVP this one replaces: CON→DEC is a withdrawal, INV→DEC a decline. */
  previous_status?: RosterStatusCode;
  /** RSVP only: Project.EventKind CODE; the event moment is the project's own.
   *  Empty on attendance rows and legacy RSVP rows. */
  event_kind?: string;
  minutes_late?: number | null;
  excuse_note?: string | null;
  /** An absence over a span: how many rehearsals it reached (`ends_at` closes
   *  it). Absent on a single evening. */
  rehearsal_count?: number | null;
}

export interface CustomAdminMessageMetadata {
  title: string;
  message: string;
  sender_id: string;
  sender_name: string;
  level: NotificationLevel;
  cta_url?: string | null;
  cta_label?: string | null;
}

export interface NotificationReadReceiptMetadata {
  artist_name: string;
  artist_id: string;
  original_title: string;
  read_at: string;
}

export interface MessageReceivedMetadata {
  thread_id?: string | null;
  title: string;
  sender_name: string;
  message: string;
  snippet: string;
  cta_url?: string;
}

export interface ChannelMessageMetadata {
  channel_id?: string | null;
  project_name: string;
  sender_name: string;
  snippet?: string | null;
}

export type DefaultMetadata = Record<string, unknown>;

// ==========================================
// DISCRIMINATED UNION DATA TRANSFER OBJECT
// ==========================================

export interface BaseNotification {
  id: string;
  level: NotificationLevel;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export type NotificationDTO = BaseNotification &
  (
    | {
        notification_type: "PROJECT_INVITATION";
        metadata: ProjectInvitationMetadata;
      }
    | { notification_type: "PROJECT_UPDATED"; metadata: ProjectUpdatedMetadata }
    | {
        notification_type: "PROJECT_BRIEFING";
        metadata: ProjectBriefingMetadata;
      }
    | {
        notification_type: "REHEARSAL_SCHEDULED";
        metadata: RehearsalScheduledMetadata;
      }
    | {
        notification_type: "REHEARSAL_UPDATED";
        metadata: RehearsalUpdatedMetadata;
      }
    | {
        notification_type: "REHEARSAL_DELEGATED";
        metadata: RehearsalDelegationMetadata;
      }
    | {
        notification_type: "REHEARSAL_DELEGATION_ENDED";
        metadata: RehearsalDelegationEndedMetadata;
      }
    | {
        notification_type: "REHEARSAL_LEAD_ASSIGNED";
        metadata: RehearsalLeadAssignedMetadata;
      }
    | {
        notification_type: "REHEARSAL_DEBRIEF_POSTED";
        metadata: RehearsalDebriefPostedMetadata;
      }
    | {
        notification_type: "REHEARSAL_CANCELLED";
        metadata: RehearsalCancelledMetadata;
      }
    | {
        notification_type: "REHEARSAL_REMINDER";
        metadata: RehearsalReminderMetadata;
      }
    | {
        notification_type: "PIECE_CASTING_ASSIGNED" | "PIECE_CASTING_UPDATED";
        metadata: PieceCastingMetadata;
      }
    | { notification_type: "MATERIAL_UPLOADED"; metadata: MaterialUploadedMetadata }
    | { notification_type: "SCORE_MARKS_SHARED"; metadata: ScoreMarksSharedMetadata }
    | {
        notification_type: "ABSENCE_APPROVED" | "ABSENCE_REJECTED";
        metadata: AbsenceStatusMetadata;
      }
    | {
        notification_type:
          | "PARTICIPATION_RESPONSE"
          | "ATTENDANCE_SUBMITTED"
          | "ABSENCE_REQUESTED";
        metadata: ManagerActionMetadata;
      }
    | {
        notification_type: "ANNOUNCEMENT_PENDING";
        metadata: AnnouncementPendingMetadata;
      }
    | {
        notification_type: "SITE_COPY_PROPOSED";
        metadata: SiteCopyProposedMetadata;
      }
    | {
        notification_type: "PROJECT_CANCELLED";
        metadata: ProjectCancelledMetadata;
      }
    | {
        notification_type: "CONTRACT_ISSUED";
        metadata: ContractIssuedMetadata;
      }
    | { notification_type: "SYSTEM_ALERT"; metadata: DefaultMetadata }
    | { notification_type: "PROJECT_REMINDER"; metadata: ProjectReminderMetadata }
    | {
        notification_type: "CUSTOM_ADMIN_MESSAGE";
        metadata: CustomAdminMessageMetadata;
      }
    | {
        notification_type: "NOTIFICATION_READ_RECEIPT";
        metadata: NotificationReadReceiptMetadata;
      }
    | {
        notification_type: "MESSAGE_RECEIVED";
        metadata: MessageReceivedMetadata;
      }
    | {
        notification_type: "CHANNEL_MESSAGE";
        metadata: ChannelMessageMetadata;
      }
  );

export interface UnreadCountResponse {
  /** True per-item unread total — drives the panel header + "mark all read". */
  unread_count: number;
  /** Unread items that arrived since the user last opened the centre — drives
   *  the bell badge, and clears on open without changing read state. */
  new_count: number;
}

/**
 * The consequence a reader is actually answering for. Not a topic: "something I
 * committed to has changed" is a decision a chorister can make; "PROJECT_UPDATED
 * but not REHEARSAL_UPDATED" is not. Server-owned — see notifications/delivery.py.
 */
export type NotificationGroupId =
  | "commitments"
  | "requests"
  | "messages"
  | "materials"
  | "safety_net"
  | "site_copy"
  | "debriefs"
  | "team";

export interface NotificationPreferenceGroupDTO {
  id: NotificationGroupId;
  manager_only: boolean;
  /** What the group's control targets. Never null: a type that disagrees with its
   *  neighbours gets its own group, so every group can state one answer. */
  recommended_email: boolean;
  recommended_push: boolean;
}

export interface NotificationPreferenceDTO {
  notification_type: NotificationType;
  /** Which group speaks for this row. Assigned by the backend, never inferred
   *  here — the ledger and the router must not hold two different maps. */
  group: NotificationGroupId;
  email_enabled: boolean;
  push_enabled: boolean;
  label?: string;
  /** The shared default contract for this type — drives the "recommended" badge
   *  and Restore-recommended without re-deriving the backend policy. */
  recommended_email?: boolean;
  recommended_push?: boolean;
}

/**
 * The settings ledger: the groups a reader decides in, and the per-type rows
 * behind each one. Rows stay flat and keyed by type because that is still the
 * storage grain — a group control writes all of its members at once, and the
 * details disclosure writes exactly one.
 */
export interface NotificationPreferenceMatrixDTO {
  groups: NotificationPreferenceGroupDTO[];
  preferences: NotificationPreferenceDTO[];
}

export type NotificationPreferenceUpdateDTO =
  Partial<
    Pick<
      NotificationPreferenceDTO,
      "email_enabled" | "push_enabled"
    >
  > & {
    notification_type: NotificationType;
  };

export interface WebPushSubscribeDTO {
  endpoint: string;
  p256dh_key: string;
  auth_key: string;
}

/** `GET /api/notifications/devices/` — a count, never the endpoints. */
export interface PushDeviceSummaryDTO {
  active_devices: number;
}

/** What push does with one example event for this reader. Only `now` reaches a
 *  device; `no_device_email` means the e-mail goes in its place. */
export type DeliveryPushStatus = "now" | "off" | "no_device" | "no_device_email" | "never";

/** What e-mail does with one example event for this reader. `now` and
 *  `stand_in` (the e-mail a push carries in reserve) reach the inbox; the
 *  last three are account-level blocks that silence every e-mail. */
export type DeliveryEmailStatus =
  | "now"
  | "stand_in"
  | "digest"
  | "off"
  | "never"
  | "undeliverable"
  | "opted_out"
  | "not_activated";

/** The shape of a type, where one type arrives in several the router treats
 *  differently; empty for a type with one. */
export type DeliveryPreviewCase =
  | ""
  | "accepted"
  | "declined"
  | "single"
  | "fold"
  | "soon"
  | "later";

export interface DeliveryPushExampleDTO {
  status: DeliveryPushStatus;
  delivered: boolean;
  title: string;
  body: string;
}

export interface DeliveryEmailExampleDTO {
  status: DeliveryEmailStatus;
  delivered: boolean;
  subject: string;
  lead: string;
}

export interface DeliveryPreviewExampleDTO {
  notification_type: NotificationType;
  case: DeliveryPreviewCase;
  push: DeliveryPushExampleDTO;
  email: DeliveryEmailExampleDTO;
}

export interface DeliveryPreviewGroupDTO {
  id: NotificationGroupId;
  examples: DeliveryPreviewExampleDTO[];
}

/** "What will I get?" — composed and decided on the server; rendered as is. */
export interface DeliveryPreviewDTO {
  devices: number;
  digest_hour: number;
  groups: DeliveryPreviewGroupDTO[];
}

export interface SendToArtistPayload {
  artist_id: string;
  title: string;
  message: string;
  level: NotificationLevel;
  cta_url?: string | null;
  cta_label?: string | null;
}

export interface SendToArtistResponse {
  status: "dispatched";
}
