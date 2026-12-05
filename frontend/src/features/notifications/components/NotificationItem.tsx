/**
 * @file NotificationItem.tsx
 * @description One row of the bell's list, laid on its sheet as a `RecordRow`
 * is: a hairline above it, a tone on hover, no tile, fill or glyph. Its first
 * words are its kind in sentence case ("Odwołanie", "Kanał projektu") with the
 * time at the right; then one sentence (the actor in semibold, the rest in
 * regular weight), what the sentence did not say, and any text a person wrote,
 * quoted. Unread is an ink dot before the kind and the sentence in ink; read,
 * both step back to graphite. The only hue is crimson, on the kind of an URGENT
 * row, which also says so in a word. A folded entry (a singer's sitting of
 * attendance reports and absence requests, a thread's messages) renders as one
 * row over all its members and is read whole. A row decides nothing: an absence
 * is accepted on the list the row opens.
 * @module features/notifications/components
 */

import React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import type {
  BriefingItemMetadata,
  ManagerActionMetadata,
  NotificationDTO,
} from "../types/notifications.dto";
import {
  useMarkNotificationRead,
  useMarkNotificationsOpened,
} from "../api/notifications.queries";
import {
  briefingItemSummary,
  compactMetaLine,
  eventKindContext,
  firstText,
  formatEventDate,
  formatEventMoment,
  formatEventPhrase,
  formatEventSpan,
  formatPlanStart,
  isSoloChange,
  quoted,
  renderChanges,
  voiceLineLabel,
  voiceScopeOf,
  type TFunc,
} from "../lib/notificationFormat";
import { isSittingReport } from "../lib/notificationFold";
import { useAuth } from "@/app/providers/AuthProvider";
// The one phrasing of "which part of the evening is mine": the bell reads the
// window the push and the page read, so one evening cannot be worded three ways.
import { planWindowLabel } from "@/features/rehearsals/lib/planWindow";
import { projectHubPath, rehearsalPagePath } from "@/features/projects/lib/projectHubRoutes";
import { materialsPiecePath } from "@/features/materials/lib/materialsViews";
import { isManager } from "@/shared/auth/rbac";
import { cn } from "@/shared/lib/utils";
import { onActivate } from "@/shared/lib/dom/a11y";
import { formatRelativeTime } from "@/shared/lib/time/intl";
import { Text } from "@/shared/ui/primitives/typography";

interface NotificationItemProps {
  /** The row rendered; for a folded entry, its newest member. */
  notification: NotificationDTO;
  /** Every row the entry speaks for, newest first, `notification` included.
   *  Absent for a row standing alone. See `lib/notificationFold`. */
  members?: readonly NotificationDTO[];
  onClosePanel: () => void;
}

/** The server's ceiling on the rows one opened entry may read. */
const MAX_OPENED_IDS = 100;

/** A rehearsal's topic as the conductor wrote it, labelled the way the push
 *  labels it; undefined when blank. */
const focusQuote = (t: TFunc, focus: unknown): string | undefined => {
  const text = firstText(focus);
  return text ? t("notifications.row.focus", { text }) : undefined;
};

/** The plural section name for an S/A/T/B code, as the sectional form spells
 *  it; an unknown code renders as itself rather than as a hole. */
const SECTION_KEYS: Record<string, string> = {
  S: "projects.rehearsals.voices.sopranos",
  A: "projects.rehearsals.voices.altos",
  T: "projects.rehearsals.voices.tenors",
  B: "projects.rehearsals.voices.basses",
};
const sectionName = (t: TFunc, code: string): string =>
  SECTION_KEYS[code] ? t(SECTION_KEYS[code], code) : code;

/**
 * A sentence carrying the event's moment in `{{when}}`. A legacy row without an
 * ISO moment renders the same sentence without it, the context line then stating
 * the stored date, so the space the empty slot leaves before the full stop is
 * closed here.
 */
const withMoment = (
  t: TFunc,
  key: string,
  when: string | undefined,
  options: { count?: number } = {},
): string => {
  const text = t(key, { ...options, when: when ?? "" });
  return when
    ? text
    : text.replace(/\s+(?=[.,:;!?])/g, "").replace(/\s{2,}/g, " ").trim();
};

/** An RSVP read against the answer it replaces. A withdrawal after confirming
 *  means recasting a seat and a first decline does not, so they never share a
 *  sentence. Mirrors the server's `_participation_phrase`. */
const rsvpAnswer = (
  status?: string,
  previous?: string,
): "confirmed" | "declined" | "withdrew" | "returned" | "changed" => {
  if (status === "CON") return previous === "DEC" ? "returned" : "confirmed";
  if (status === "DEC") return previous === "CON" ? "withdrew" : "declined";
  return "changed";
};

/** How long an announcement queue has been waiting: the hours stored on the
 *  nudge were true only when it went out, so they are counted on to now — or,
 *  once the row is read, to that moment. A read nudge is answered (the queue
 *  sent, dropped or nudged about again), and its wait must not keep growing in
 *  the history. Hours under 48, then days — the server's `_waiting_phrase` rule. */
const queueWaiting = (
  t: TFunc,
  createdAt: string,
  storedHours: number,
  readAt: string | null,
): string => {
  const since = Date.parse(createdAt) - storedHours * 3_600_000;
  const until = readAt ? Date.parse(readAt) : Date.now();
  const live = Math.floor((until - since) / 3_600_000);
  const hours = Math.max(1, Number.isFinite(live) ? live : storedHours);
  return hours < 48
    ? t("notifications.row.waiting_hours", { count: hours })
    : t("notifications.row.waiting_days", { count: Math.floor(hours / 24) });
};

/** How many bullets a bell row lists before the rest becomes a count. The full
 *  account is elsewhere (the email, the rehearsal page); this row exists to be
 *  scanned. */
const BULLET_LIMIT = 5;

/** Bullet lines, capped so one busy publication or one long burst can't turn a
 *  bell row into a page. */
const cappedBullets = (t: TFunc, lines: readonly (string | undefined)[]): string[] => {
  const present = lines.filter((line): line is string => Boolean(line));
  if (present.length <= BULLET_LIMIT) return present;
  return [
    ...present.slice(0, BULLET_LIMIT),
    t("notifications.briefing.more", { count: present.length - BULLET_LIMIT }),
  ];
};

/** The briefing's items as bullet lines. */
const briefingBullets = (
  t: TFunc,
  lang: string,
  items: readonly BriefingItemMetadata[],
): string[] => cappedBullets(t, items.map((item) => briefingItemSummary(t, lang, item)));

/** What a singer said about one evening of their sitting. */
interface EveningReport {
  /** An absence request rather than an attendance report. */
  readonly absence: boolean;
  readonly metadata: ManagerActionMetadata;
}

/**
 * A folded sitting's reports, one per rehearsal — the latest word on an evening
 * wins, as in the push fold, since "present" then "late" said one thing, and
 * "absent" then "present" withdrew the absence — in the order the evenings fall.
 * Empty for an entry that is not a sitting (a span stands alone).
 */
const latestPerRehearsal = (
  members: readonly NotificationDTO[],
): EveningReport[] => {
  const latest = new Map<string, EveningReport>();
  // Members arrive newest first, so the first report seen per evening is its last.
  for (const member of members) {
    if (!isSittingReport(member)) continue;
    const key = member.metadata.rehearsal_id || member.id;
    if (!latest.has(key)) {
      latest.set(key, {
        absence: member.notification_type === "ABSENCE_REQUESTED",
        metadata: member.metadata,
      });
    }
  }
  const starts = ({ metadata }: EveningReport): number => {
    const value = Date.parse(metadata.starts_at ?? "");
    return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
  };
  return [...latest.values()].sort((a, b) => starts(a) - starts(b) || 0);
};

/**
 * One row for a singer's sitting that holds an absence. The absence leads, as
 * in the push and the e-mail: it is the one thing in the sitting the conductor
 * may have to act on. One absence reads as a lone request does, its note
 * quoted; several are listed one bullet each, with their notes. The evenings
 * the singer will attend are counted under it. Present and future tense only:
 * a name does not tell the grammatical gender a past tense would need.
 */
const describeSittingWithAbsences = (
  t: TFunc,
  lang: string,
  artistName: string,
  absences: readonly ManagerActionMetadata[],
  attending: readonly ManagerActionMetadata[],
): RowContent => {
  const late = attending.filter((m) => m.status === "LATE").length;
  const others =
    attending.length > 0
      ? compactMetaLine(
          t("notifications.row.attendance_fold_others", { count: attending.length }),
          late > 0
            ? t("notifications.row.attendance_fold_others_late", { late })
            : undefined,
        )
      : undefined;
  const projects = compactMetaLine(
    ...new Set([...absences, ...attending].map((m) => m.project_name)),
  );

  if (absences.length === 1) {
    const [m] = absences;
    const when = formatEventPhrase(m, lang, t);
    return {
      actor: artistName,
      sentence: withMoment(t, "notifications.row.absence_absent", when),
      context: compactMetaLine(
        projects,
        when ? undefined : formatEventMoment(m, lang, t, m.rehearsal_date),
      ),
      detail: others,
      quote: quoted(t, m.excuse_note),
    };
  }
  return {
    actor: artistName,
    sentence: t("notifications.row.attendance_fold_absent", { count: absences.length }),
    context: projects,
    detail: others,
    bullets: cappedBullets(
      t,
      absences.map((m) =>
        compactMetaLine(
          formatEventMoment(m, lang, t, m.rehearsal_date),
          quoted(t, m.excuse_note),
        ),
      ),
    ),
  };
};

/** One row for a singer's folded sitting, absences leading when it has any. */
const describeSitting = (
  t: TFunc,
  lang: string,
  artistName: string,
  reports: readonly EveningReport[],
): RowContent => {
  const absences = reports.filter((r) => r.absence).map((r) => r.metadata);
  const attending = reports.filter((r) => !r.absence).map((r) => r.metadata);
  return absences.length > 0
    ? describeSittingWithAbsences(t, lang, artistName, absences, attending)
    : describeAttendanceBurst(t, lang, artistName, attending);
};

/**
 * One row for a singer's burst of attendance reports: how many evenings, how
 * many of them late, then one bullet per evening with its lateness. Only
 * PRESENT and LATE reach this type (an absence is its own), so anything else
 * is a legacy row and the sentence falls back to "updates".
 */
const describeAttendanceBurst = (
  t: TFunc,
  lang: string,
  artistName: string,
  reports: readonly ManagerActionMetadata[],
): RowContent => {
  const count = reports.length;
  const late = reports.filter((m) => m.status === "LATE").length;
  const known = reports.every((m) => m.status === "PRESENT" || m.status === "LATE");
  const key = !known
    ? "attendance_fold_updated"
    : late === 0
      ? "attendance_fold_present"
      : late === count
        ? "attendance_fold_late"
        : "attendance_fold_mixed";
  return {
    actor: artistName,
    sentence: t(`notifications.row.${key}`, { count, late }),
    context: compactMetaLine(...new Set(reports.map((m) => m.project_name))),
    bullets: cappedBullets(
      t,
      reports.map((m) =>
        compactMetaLine(
          formatEventMoment(m, lang, t, m.rehearsal_date),
          m.status !== "LATE"
            ? undefined
            : m.minutes_late
              ? t("notifications.row.attendance_fold_item_late_minutes", {
                  minutes: m.minutes_late,
                })
              : t("notifications.row.attendance_fold_item_late"),
        ),
      ),
    ),
  };
};

interface RowContent {
  /** Who acted. Leads the sentence in semibold; the key's text continues it. */
  actor?: string;
  /**
   * Line 1 — one full sentence with its full stop. After an actor it continues
   * the name and starts lowercase; without one it stands alone in semibold.
   */
  sentence?: string;
  /** Line 1 on a row not written as a sentence — the subject (bold, ink). Only
   *  the channel post and the system alert, which the bell never words. */
  title?: string;
  /** Line 2 — muted context: what the sentence did not say (project, place,
   *  the event's own date). */
  context?: string;
  /** Where the reader's plan starts when that precedes the call — a trip's
   *  departure — so the row never names only the concert hour. */
  planStart?: string;
  /** Tertiary detail, up to three lines (the reader's part of the evening, a
   *  count, a whole admin message). */
  detail?: string;
  /** Text a person wrote — an excuse note, an excerpt — already in the
   *  locale's quotation marks. */
  quote?: string;
  /** Under the quote, what a folded thread holds beyond it ("i jeszcze
   *  2 wiadomości"). */
  more?: string;
  /** What changed, field by field, or what was granted: one line each. */
  changes?: string[];
  /** A briefing's items, one scannable line each. */
  bullets?: string[];
}

/**
 * Composes the in-app row's display parts from STRUCTURED metadata, localized to
 * the viewer's current UI language. Mirrors the backend message_content composer
 * so the bell, push and email all read consistently — without ever surfacing the
 * language-neutral codes stored on the row.
 */
const describe = (
  notification: NotificationDTO,
  members: readonly NotificationDTO[],
  t: TFunc,
  lang: string,
): RowContent => {
  switch (notification.notification_type) {
    case "PROJECT_INVITATION": {
      // Who is asking is half of what an invitation means, and the push and the
      // email both say it. The event is named by its kind, never as a "project".
      const m = notification.metadata;
      const values = { project: m.project_name, context: eventKindContext(m.event_kind) };
      return {
        actor: m.inviter_name || undefined,
        sentence: m.inviter_name
          ? t("notifications.row.invitation", values)
          : t("notifications.row.invitation_anonymous", values),
        context: compactMetaLine(formatEventMoment(m, lang, t, m.date_range), m.location),
        planStart: formatPlanStart(m, lang, t),
      };
    }
    case "PROJECT_UPDATED": {
      const m = notification.metadata;
      const values = { project: m.project_name, context: eventKindContext(m.event_kind) };
      if (m.event === "removed") {
        return { sentence: t("notifications.row.project_removed", values) };
      }
      return {
        sentence: t("notifications.row.project_updated", values),
        changes:renderChanges(t, m.changes),
      };
    }
    case "PROJECT_BRIEFING": {
      // Everything one singer has not been told about one project. The row lists
      // the items rather than only counting them: "3 changes" tells nobody
      // whether one of them is their own part.
      const m = notification.metadata;
      const items = m.items ?? [];
      return {
        sentence: t("notifications.row.briefing", {
          count: items.length,
          project: m.project_name,
          context: eventKindContext(m.event_kind),
        }),
        // The conductor's own words, if they wrote any — authored text, verbatim.
        quote: quoted(t, m.note),
        bullets: briefingBullets(t, lang, items),
      };
    }
    case "PROJECT_CANCELLED": {
      // The date under the sentence is the one to free.
      const m = notification.metadata;
      return {
        sentence: t("notifications.row.project_cancelled", {
          project: m.project_name,
          context: eventKindContext(m.event_kind),
        }),
        context: formatEventMoment(m, lang, t),
      };
    }
    case "REHEARSAL_SCHEDULED": {
      const m = notification.metadata;
      const when = formatEventPhrase(m, lang, t);
      return {
        sentence: withMoment(t, "notifications.row.rehearsal_scheduled", when),
        context: compactMetaLine(
          m.project_name,
          when ? undefined : formatEventMoment(m, lang, t),
          m.location,
        ),
        quote: focusQuote(t, m.focus),
      };
    }
    case "REHEARSAL_UPDATED": {
      // Three different pieces of news share this type: the evening moved, its
      // plan went out, or something else about it changed. Each is its own
      // sentence, and the lines under it say what exactly.
      const m = notification.metadata;
      const when = formatEventPhrase(m, lang, t);
      const fields = (m.changes ?? []).map((change) => change.field);
      const planOnly = fields.length === 1 && fields[0] === "plan";
      const context = compactMetaLine(
        m.project_name,
        when ? undefined : formatEventMoment(m, lang, t),
        planOnly ? undefined : m.location,
      );
      if (planOnly) {
        // The sentence names the plan, so no line under it repeats it.
        return {
          sentence: withMoment(
            t,
            m.plan_revised
              ? "notifications.row.rehearsal_plan_revised"
              : "notifications.row.rehearsal_plan",
            when,
          ),
          context,
        };
      }
      return {
        sentence: !fields.includes("date_time")
          ? withMoment(t, "notifications.row.rehearsal_updated", when)
          : when
            ? t("notifications.row.rehearsal_moved", { when })
            : t("notifications.row.rehearsal_moved_undated"),
        context,
        // A changed topic is already a line; the quote states the one standing.
        quote: fields.includes("focus") ? undefined : focusQuote(t, m.focus),
        // A resend of the plan names itself as a change, not as the plan
        // arriving again.
        changes:renderChanges(
          t,
          m.plan_revised
            ? m.changes.map((change) =>
                change.field === "plan" ? { ...change, field: "plan_revised" } : change,
              )
            : m.changes,
        ),
      };
    }
    case "REHEARSAL_CANCELLED": {
      // Where it would have been no longer matters; which evening is now free does.
      const m = notification.metadata;
      const when = formatEventPhrase(m, lang, t);
      return {
        sentence: withMoment(t, "notifications.row.rehearsal_cancelled", when),
        context: compactMetaLine(
          m.project_name,
          when ? undefined : formatEventMoment(m, lang, t),
        ),
      };
    }
    case "REHEARSAL_REMINDER": {
      // The reader's own part of the evening, beside the evening's own hours:
      // the reminder is the one message that knows it, and this row is where
      // most people read the reminder.
      const m = notification.metadata;
      const window = m.my_window;
      const windowLabel = planWindowLabel(window, t);
      const part = !windowLabel
        ? undefined
        : window?.calls_me === false
          ? windowLabel
          : t("schedule.rehearsal.plan.my_part_inline", "Twoja część {{window}}", {
              window: windowLabel,
            });
      const when = formatEventPhrase(m, lang, t);
      return {
        sentence: when
          ? t("notifications.row.rehearsal_reminder", { when })
          : t("notifications.row.rehearsal_reminder_undated"),
        context: compactMetaLine(
          m.project_name,
          when ? undefined : formatEventMoment(m, lang, t, m.rehearsal_date),
          m.location,
        ),
        detail: part,
        quote: focusQuote(t, m.focus),
      };
    }
    case "REHEARSAL_DELEGATED": {
      // The scopes are the whole point, so the row lists the ones that were
      // actually granted. A scope withheld contributes nothing: the line IS
      // the power, and there is no greyed-out version of a locked door.
      const scopes = [
        notification.metadata.can_see_leader_marks
          ? t("notifications.delegation.scope_marks", "Oznaczenia dyrygenta")
          : null,
        notification.metadata.can_take_roll_call
          ? t("notifications.delegation.scope_roll_call", "Obecność")
          : null,
        notification.metadata.can_open_materials
          ? t("notifications.delegation.scope_materials", "Materiały")
          : null,
        notification.metadata.can_mark_for_choir
          ? t("notifications.delegation.scope_choir_marks", "Uwagi dla chóru")
          : null,
        notification.metadata.can_manage_led_rehearsals
          ? t("notifications.delegation.scope_planning", "Plan prób")
          : null,
      ].filter((scope): scope is string => scope !== null);
      const m = notification.metadata;
      const values = { project: m.project_name, context: eventKindContext(m.event_kind) };
      return {
        actor: m.granted_by_name || undefined,
        sentence: m.granted_by_name
          ? t("notifications.row.delegated", values)
          : t("notifications.row.delegated_anonymous", values),
        quote: quoted(t, m.note),
        changes:scopes,
      };
    }
    case "REHEARSAL_DELEGATION_ENDED":
      return {
        sentence: t("notifications.row.delegation_ended", {
          project: notification.metadata.project_name,
          context: eventKindContext(notification.metadata.event_kind),
        }),
      };
    case "REHEARSAL_LEAD_ASSIGNED": {
      // The date is the message. A sectional names its sections, a line each —
      // the one fact that changes what the reader prepares; a tutti has none.
      const m = notification.metadata;
      const sections = (m.sections ?? []).map((code) => sectionName(t, code));
      const when = formatEventPhrase(m, lang, t);
      return {
        sentence: withMoment(t, "notifications.row.lead_assigned", when),
        context: compactMetaLine(
          m.project_name,
          when ? undefined : formatEventMoment(m, lang, t),
          m.location,
        ),
        quote: focusQuote(t, m.focus),
        changes:sections.length > 0 ? sections : undefined,
      };
    }
    case "REHEARSAL_DEBRIEF_POSTED": {
      // Whose account of which evening, then the excerpt: enough to decide
      // whether to open the card, where the whole text lives.
      const date = formatEventDate(notification.metadata, lang);
      return {
        actor: notification.metadata.author_name || undefined,
        sentence: date
          ? t("notifications.row.debrief_posted", { date })
          : t("notifications.row.debrief_posted_undated"),
        context: compactMetaLine(
          notification.metadata.project_name,
          date ? undefined : formatEventMoment(notification.metadata, lang, t),
        ),
        quote: quoted(t, notification.metadata.excerpt),
      };
    }
    case "PROJECT_REMINDER": {
      // A trip reminder names the departure too: the concert hour alone would
      // send a traveller to the venue a day late. No "już" before the moment —
      // the row is re-read after the evening, and "already yesterday" is wrong.
      const m = notification.metadata;
      const when = formatEventPhrase(m, lang, t);
      const values = { project: m.project_name, context: eventKindContext(m.event_kind) };
      return {
        sentence: when
          ? t("notifications.row.project_reminder", { ...values, when })
          : t("notifications.row.project_reminder_undated", values),
        context: compactMetaLine(
          when ? undefined : formatEventMoment(m, lang, t, m.date_range),
          m.location,
        ),
        planStart: formatPlanStart(m, lang, t),
      };
    }
    case "PIECE_CASTING_ASSIGNED": {
      // The part is stated after a colon rather than after "you sing": a player
      // is cast too, and "Akompaniament" is not something anyone sings. The
      // concert (name · date) says which programme the part is for.
      const m = notification.metadata;
      const voice = voiceLineLabel(t, m.voice_line, voiceScopeOf(m));
      return {
        sentence: voice
          ? t("notifications.row.casting_assigned", { piece: m.piece_title, voice })
          : t("notifications.row.casting_assigned_plain", { piece: m.piece_title }),
        context: compactMetaLine(m.project_name, formatEventMoment(m, lang, t)),
      };
    }
    case "PIECE_CASTING_UPDATED": {
      const m = notification.metadata;
      if (m.event === "removed") {
        return {
          sentence: t("notifications.row.casting_removed", { piece: m.piece_title }),
          context: m.project_name,
        };
      }
      // A solo notice carries no voice line, and its sentence says "solos" so
      // the news cannot read as a move of the reader's choir part; the lines
      // name each passage that was given, renamed or taken away.
      if (isSoloChange(m.changes)) {
        return {
          sentence: t("notifications.row.casting_solos", { piece: m.piece_title }),
          context: m.project_name,
          changes:renderChanges(t, m.changes),
        };
      }
      return {
        sentence: t("notifications.row.casting_updated", { piece: m.piece_title }),
        context: m.project_name,
        changes:renderChanges(t, m.changes, voiceScopeOf(m)),
      };
    }
    case "MATERIAL_UPLOADED": {
      // Piece-scoped (fans out across every concert programming it), so there's
      // no single project — the composer is the context.
      const m = notification.metadata;
      const kind =
        m.material_kind === "score" || m.material_kind === "recording"
          ? m.material_kind
          : "other";
      return {
        sentence: m.piece_title
          ? t(`notifications.row.material_${kind}`, { piece: m.piece_title })
          : t("notifications.row.material_untitled"),
        context: m.composer_name || undefined,
      };
    }
    case "SCORE_MARKS_SHARED": {
      // One piece is named in the sentence; several are counted there and
      // named in the detail line, which the row clamps.
      const m = notification.metadata;
      const pieces = m.pieces ?? [];
      const only = pieces.length === 1 ? pieces[0] : undefined;
      return {
        sentence: only
          ? t("notifications.row.score_marks_single", { piece: only.title })
          : t("notifications.row.score_marks_many", { count: pieces.length }),
        context: m.project_name,
        detail: only ? undefined : pieces.map((piece) => piece.title).join(", "),
      };
    }
    case "ABSENCE_APPROVED":
    case "ABSENCE_REJECTED": {
      // The verdict is the sentence, so the kind is only the category. The
      // singer pressed "I won't be there" rather than asking, so a refusal says
      // "we can't excuse you", never "your request was declined".
      const m = notification.metadata;
      const verdict = notification.notification_type === "ABSENCE_APPROVED" ? "approved" : "rejected";
      const range = (m.rehearsal_count ?? 0) > 1 ? formatEventSpan(m, lang) : undefined;
      const when = range ? undefined : formatEventPhrase(m, lang, t);
      return {
        sentence: range
          ? t(`notifications.row.absence_${verdict}_span`, {
              count: m.rehearsal_count ?? 0,
              range,
            })
          : withMoment(t, `notifications.row.absence_${verdict}`, when),
        context: compactMetaLine(
          m.project_name,
          range || when ? undefined : formatEventMoment(m, lang, t, m.rehearsal_date),
        ),
      };
    }
    case "ABSENCE_REQUESTED": {
      // Worded as the button the singer pressed: "Nie będę obecny" is a
      // statement, not a request, and only a legacy row carries EXCUSED. A span
      // names its edges and how many rehearsals it reaches, the number the
      // manager decides on. The note is what they decide it by. A request
      // folded into the singer's sitting reads as part of it.
      const m = notification.metadata;
      const reports = latestPerRehearsal(members);
      if (reports.length > 1) {
        return describeSitting(t, lang, m.artist_name, reports);
      }
      const answer = m.status === "EXCUSED" ? "excused" : "absent";
      const range = (m.rehearsal_count ?? 0) > 1 ? formatEventSpan(m, lang) : undefined;
      const when = range ? undefined : formatEventPhrase(m, lang, t);
      return {
        actor: m.artist_name,
        sentence: range
          ? t(`notifications.row.absence_${answer}_span`, {
              count: m.rehearsal_count ?? 0,
              range,
            })
          : withMoment(t, `notifications.row.absence_${answer}`, when),
        context: compactMetaLine(
          m.project_name,
          range || when ? undefined : formatEventMoment(m, lang, t, m.rehearsal_date),
        ),
        quote: quoted(t, m.excuse_note),
      };
    }
    case "PARTICIPATION_RESPONSE": {
      // The answer names the event by its kind; the date under it says which
      // evening, since a manager holds several productions at once.
      const m = notification.metadata;
      return {
        actor: m.artist_name,
        sentence: t(`notifications.row.rsvp_${rsvpAnswer(m.status, m.previous_status)}`, {
          project: m.project_name,
          context: eventKindContext(m.event_kind),
        }),
        context: formatEventMoment(m, lang, t),
      };
    }
    case "ATTENDANCE_SUBMITTED": {
      // Which rehearsal, and by how much: a manager triaging the bell plans
      // tonight's first piece around fifteen minutes, not around "late". A
      // burst over several evenings is one piece of news, and one row.
      const m = notification.metadata;
      const reports = latestPerRehearsal(members);
      if (reports.length > 1) {
        return describeSitting(t, lang, m.artist_name, reports);
      }
      const when = formatEventPhrase(m, lang, t);
      const minutes = m.status === "LATE" && m.minutes_late ? m.minutes_late : undefined;
      const key =
        m.status === "PRESENT"
          ? "notifications.row.attendance_present"
          : m.status !== "LATE"
            ? "notifications.row.attendance_updated"
            : minutes
              ? "notifications.row.attendance_late_minutes"
              : "notifications.row.attendance_late";
      return {
        actor: m.artist_name,
        sentence: withMoment(t, key, when, minutes ? { count: minutes } : {}),
        context: compactMetaLine(
          m.project_name,
          when ? undefined : formatEventMoment(m, lang, t, m.rehearsal_date),
        ),
      };
    }
    case "ANNOUNCEMENT_PENDING":
      // The queue's safety net: what is waiting, where, and for how long. The
      // people not yet notified are the reason to bother; the changes themselves
      // are already in their app.
      return {
        sentence: t("notifications.row.announcement_pending", {
          count: notification.metadata.change_count ?? 0,
          project: notification.metadata.project_name,
          duration: queueWaiting(
            t,
            notification.created_at,
            notification.metadata.waiting_hours ?? 0,
            notification.read_at,
          ),
          context: eventKindContext(notification.metadata.event_kind),
        }),
        detail: notification.metadata.recipient_count
          ? t("notifications.row.announcement_unaware", {
              count: notification.metadata.recipient_count,
            })
          : undefined,
      };
    case "SITE_COPY_PROPOSED": {
      // Whose judgement the reader is about to read, and how much of it.
      const scopes = notification.metadata.scopes ?? [];
      const named = scopes
        .map((entry) => entry.label || entry.scope)
        .filter(Boolean);
      const proposed = notification.metadata.proposal_count ?? 0;
      // A trusted translator's changes, accepted on save: nothing to review,
      // only to publish, so a sitting of them alone is not called proposals.
      const accepted = notification.metadata.accepted_count ?? 0;
      const details = [
        ...(proposed > 0 && accepted > 0
          ? [t("notifications.row.site_copy_accepted_also", { count: accepted })]
          : []),
        // Beyond the first two the list stops being scannable, and the count
        // above already says how many there are.
        ...(named.length > 1 ? [named.slice(0, 2).join(" · ")] : []),
      ];
      return {
        actor: notification.metadata.author_name,
        sentence:
          proposed === 0 && accepted > 0
            ? t("notifications.row.site_copy_accepted", { count: accepted })
            : t("notifications.row.site_copy_proposed", { count: proposed }),
        context:
          named.length === 1
            ? named[0]
            : t("notifications.inapp.site_copy_pages", { count: named.length }),
        detail: details.length > 0 ? details.join(" · ") : undefined,
      };
    }
    case "MESSAGE_RECEIVED": {
      // Subject + snippet are user-authored content — passed through verbatim.
      // A thread is one row: its newest message speaks, the rest are counted.
      const m = notification.metadata;
      return {
        actor: m.sender_name || undefined,
        sentence: m.title
          ? t("notifications.row.message_received", { subject: m.title })
          : t("notifications.row.message_received_untitled"),
        quote: quoted(t, m.snippet),
        more:
          members.length > 1
            ? t("notifications.row.message_more", { count: members.length - 1 })
            : undefined,
      };
    }
    case "CHANNEL_MESSAGE":
      return {
        title: notification.metadata.project_name,
        context: notification.metadata.sender_name,
        detail: notification.metadata.snippet || undefined,
      };
    case "CUSTOM_ADMIN_MESSAGE": {
      const m = notification.metadata;
      return {
        actor: m.sender_name || undefined,
        sentence: m.sender_name
          ? t("notifications.row.admin_message", { title: m.title })
          : t("notifications.row.admin_message_anonymous", { title: m.title }),
        // The message is the whole point of the row, so it takes the detail
        // line's third line rather than the quote's two.
        detail: quoted(t, m.message),
      };
    }
    case "NOTIFICATION_READ_RECEIPT":
      return {
        actor: notification.metadata.artist_name,
        sentence: t("notifications.row.read_receipt", {
          title: notification.metadata.original_title,
        }),
      };
    case "CONTRACT_ISSUED":
      return {
        sentence: t("notifications.row.contract_issued", {
          project: notification.metadata.project_name,
          context: eventKindContext(notification.metadata.event_kind),
        }),
      };
    case "SYSTEM_ALERT":
      return {
        title: notification.metadata.title as string | undefined,
        detail: notification.metadata.message as string | undefined,
      };
    default:
      return {};
  }
};

/** Full, localized date+time — surfaced on hover/long-press so the relative
 *  label ("2 days ago") never costs the reader the actual moment. */
const getAbsoluteTime = (dateString: string, lang: string): string => {
  try {
    return new Intl.DateTimeFormat(lang || "pl", {
      dateStyle: "full",
      timeStyle: "short",
    }).format(new Date(dateString));
  } catch {
    return "";
  }
};

export const NotificationItem: React.FC<NotificationItemProps> = ({
  notification,
  members: foldedMembers,
  onClosePanel,
}) => {
  const { i18n, t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { mutate: markAsRead } = useMarkNotificationRead();
  const { mutate: markOpened } = useMarkNotificationsOpened();
  const members = foldedMembers ?? [notification];

  const isAdmin = isManager(user);
  const isRead = notification.is_read;

  // A sitting that holds an absence is named for the absence whichever report
  // came last: its sentence leads with it, and "Obecność" would read as all clear.
  const leadsWithAbsence = latestPerRehearsal(members).some((report) => report.absence);
  const kindType = leadsWithAbsence ? "ABSENCE_REQUESTED" : notification.notification_type;
  const timeAgo = formatRelativeTime(notification.created_at, i18n.language);
  const absoluteTime = getAbsoluteTime(notification.created_at, i18n.language);
  // URGENT is the one alarm the bell raises. It says so in a word as well as in
  // crimson, since a hue alone is never the only signal.
  const isUrgent = String(notification.level || "INFO").toUpperCase() === "URGENT";

  const navigateToContext = () => {
    const type = notification.notification_type;

    if (notification.notification_type === "MESSAGE_RECEIVED") {
      const threadId = notification.metadata.thread_id;
      return navigate(threadId ? `/panel/messages/${threadId}` : "/panel/messages");
    }
    if (notification.notification_type === "CHANNEL_MESSAGE") {
      const channelId = notification.metadata.channel_id;
      return navigate(channelId ? `/panel/messages/channel/${channelId}` : "/panel/messages");
    }
    if (notification.notification_type === "ANNOUNCEMENT_PENDING") {
      // Straight to the review sheet, not to the project: a nudge that lands the
      // reader somewhere they still have to go looking is the same silence with
      // extra steps. `?announce=1` is the hub's contract for opening it.
      const projectId = notification.metadata.project_id;
      return navigate(
        projectId ? `${projectHubPath(projectId)}?announce=1` : "/panel/projects",
      );
    }
    if (notification.notification_type === "SITE_COPY_PROPOSED") {
      // Needs its own branch ahead of the substring chain below: the type names
      // nothing in that vocabulary, so it would type-check, render, and then
      // dead-end at /panel. The desk takes over the shell, so this leaves the
      // panel's route tree entirely.
      return navigate("/panel/redakcja/przeglad");
    }
    if (notification.notification_type === "REHEARSAL_DELEGATED") {
      // Needs its own branch ahead of the substring chain: the type contains
      // "REHEARSAL" and would land on the calendar, which is not wrong but
      // discards the evening the metadata is already carrying. Straight to
      // that evening's page when there is one.
      const rehearsalId = notification.metadata.next_rehearsal?.rehearsal_id;
      return navigate(
        rehearsalId
          ? rehearsalPagePath({
              projectId: notification.metadata.project_id,
              rehearsalId,
              as: "leader",
            })
          : "/panel/schedule",
      );
    }
    if (
      notification.notification_type === "REHEARSAL_UPDATED" ||
      notification.notification_type === "REHEARSAL_SCHEDULED"
    ) {
      // A diff that says only "plan" is the conductor sending the plan, and
      // the plan is read on the evening's own page — the only surface stating
      // which part of it is this reader's. Everything else here is about WHEN
      // an evening happens, and a date means something only against the other
      // dates, so the calendar keeps it — opened on that evening's row, so the
      // reader is not left hunting the list. A manager lands on the evening's
      // page, where its facts are changed. Mirrors the push and the e-mail.
      const isPlanAnnouncement =
        notification.notification_type === "REHEARSAL_UPDATED" &&
        notification.metadata.changes?.length === 1 &&
        notification.metadata.changes[0]?.field === "plan";
      const { rehearsal_id: rehearsalId, project_id: projectId } = notification.metadata;
      if (isAdmin || isPlanAnnouncement) {
        return navigate(rehearsalPagePath({ projectId, rehearsalId, as: isAdmin ? "manager" : "singer" }));
      }
      return navigate(`/panel/schedule?rehearsal=${rehearsalId}`);
    }
    if (notification.notification_type === "REHEARSAL_REMINDER") {
      // The reminder is the one message addressed to a single person, so it is
      // the one carrying "your part of the evening" — and that sentence is
      // only stated in full on the evening's own page. Mirrors the push, which
      // deep-links to the same place.
      return navigate(
        rehearsalPagePath({
          projectId: notification.metadata.project_id,
          rehearsalId: notification.metadata.rehearsal_id,
          as: isAdmin ? "manager" : "singer",
        }),
      );
    }
    if (notification.notification_type === "REHEARSAL_LEAD_ASSIGNED") {
      // Same reason as above: the evening is the message, so land on its page
      // rather than on the calendar the substring chain would pick.
      return navigate(
        rehearsalPagePath({
          projectId: notification.metadata.project_id,
          rehearsalId: notification.metadata.rehearsal_id,
          as: "leader",
        }),
      );
    }
    if (notification.notification_type === "REHEARSAL_DEBRIEF_POSTED") {
      // The debrief stands at the foot of the evening's page, which a manager
      // and a leader open at their own addresses.
      const rehearsalId = notification.metadata.rehearsal_id;
      return navigate(
        rehearsalPagePath({
          projectId: notification.metadata.project_id,
          rehearsalId,
          as: isAdmin ? "manager" : "leader",
        }),
      );
    }
    if (type === "MATERIAL_UPLOADED") {
      return navigate(isAdmin ? "/panel/archive-management" : "/panel/materials");
    }
    if (notification.notification_type === "SCORE_MARKS_SHARED") {
      // One piece opens that piece; several open the songbook. Mirrors the push
      // and the e-mail, for a manager in the cast as for anyone else.
      const { project_id: projectId, pieces = [] } = notification.metadata;
      const only = pieces.length === 1 ? pieces[0] : undefined;
      return navigate(
        only && projectId ? materialsPiecePath(projectId, only.piece_id) : "/panel/materials",
      );
    }
    if (
      isAdmin &&
      (notification.notification_type === "ABSENCE_REQUESTED" ||
        notification.notification_type === "ATTENDANCE_SUBMITTED")
    ) {
      // Whether one more absence matters is read against the others on the same
      // evenings, so a manager lands on the project's list of them — `?absences=1`
      // is the overview's contract for opening it, and the absence is accepted
      // there. A sitting holding an absence lands there too, on its first
      // absence's project. Mirrors the push and the e-mail. Without a project the
      // evening below still answers.
      const absence =
        latestPerRehearsal(members).find((report) => report.absence)?.metadata ??
        (notification.notification_type === "ABSENCE_REQUESTED"
          ? notification.metadata
          : undefined);
      const projectId = absence?.project_id;
      if (projectId) return navigate(`${projectHubPath(projectId)}?absences=1`);
    }
    if (type === "ATTENDANCE_SUBMITTED" || type === "ABSENCE_REQUESTED") {
      // A singer's report names one evening, so it opens on that evening: a
      // manager on its page, where the roll is, a singer on its row of the
      // calendar, which spends `?rehearsal=` on arrival. Mirrors the push and
      // the e-mail. Ahead of the substring chain, which would drop the id. A
      // burst opens on its first evening, the one its list starts with.
      const first = latestPerRehearsal(members)[0]?.metadata ?? notification.metadata;
      const rehearsalId = first.rehearsal_id;
      if (!rehearsalId) return navigate("/panel/schedule");
      if (isAdmin && first.project_id) {
        return navigate(rehearsalPagePath({ projectId: first.project_id, rehearsalId, as: "manager" }));
      }
      return navigate(`/panel/schedule?rehearsal=${rehearsalId}`);
    }
    if (type === "PARTICIPATION_RESPONSE") {
      return navigate(isAdmin ? "/panel/projects" : "/panel/schedule");
    }
    if (type.includes("REHEARSAL") || type.includes("ABSENCE")) {
      return navigate("/panel/schedule");
    }
    if (type.includes("PROJECT") || type.includes("CASTING")) {
      return navigate(isAdmin ? "/panel/projects" : "/panel/schedule");
    }
    return navigate("/panel");
  };

  const handleClick = () => {
    // A folded row is read whole: it spoke for every member, and a member left
    // unread would resurface as a row of its own.
    const unreadIds = members.filter((member) => !member.is_read).map((member) => member.id);
    if (members.length > 1) {
      if (unreadIds.length > 0) markOpened(unreadIds.slice(0, MAX_OPENED_IDS));
    } else if (!notification.is_read) {
      markAsRead(notification.id);
    }
    navigateToContext();
    onClosePanel();
  };

  const {
    actor, sentence, title, context, planStart, detail, quote, more, changes, bullets,
  } = describe(notification, members, t, i18n.language);
  // A sentence written to continue a name opens lowercase; should the name be
  // missing, it has to stand as a sentence of its own.
  const standalone =
    sentence && !actor ? sentence.charAt(0).toUpperCase() + sentence.slice(1) : sentence;
  // The fallback covers a type the client doesn't know yet (a backend deploy
  // ahead of the app); it has to be localized like everything else.
  const kind = t(`notifications.types.${kindType}`, {
    defaultValue: t("notifications.types.fallback"),
  });
  const lines = [...(bullets ?? []), ...(changes ?? [])];

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={onActivate(handleClick)}
      className={cn(
        "relative isolate flex cursor-pointer gap-2.5 border-t border-hairline py-3 outline-none focus-ring-inset",
        // The tone reaches past the column into the slip's margin, as a
        // `RecordRow`'s does, so the text keeps its edge.
        "before:pointer-events-none before:absolute before:inset-y-0 before:-inset-x-3 before:-z-10 before:transition-colors hover:before:bg-ethereal-ink/3",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "mt-1.25 size-1.5 shrink-0 rounded-full",
          isRead ? "bg-transparent" : "bg-ethereal-ink",
        )}
      />

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <Text
            as="span"
            size="sm"
            weight="medium"
            color={isUrgent ? "crimson" : isRead ? "muted" : "graphite"}
            className="truncate"
          >
            {isUrgent ? t("notifications.row.urgent_kind", { kind }) : kind}
          </Text>
          {/* A flex box takes its text's line, not the body's taller one,
              which would push the kind off the dot's line. */}
          <time dateTime={notification.created_at} title={absoluteTime} className="flex shrink-0">
            <Text as="span" size="sm" color="muted">
              {timeAgo}
            </Text>
          </time>
        </div>

        {(standalone || title) && (
          <Text
            color={isRead ? "graphite" : "default"}
            className="mt-1 leading-snug"
          >
            {standalone && actor ? (
              <>
                <Text as="span" color="inherit" weight="semibold">
                  {actor}
                </Text>{" "}
                {standalone}
              </>
            ) : (
              <Text as="span" color="inherit" weight="medium">
                {standalone || title}
              </Text>
            )}
          </Text>
        )}

        {context && (
          <Text size="sm" color="graphite" className="mt-1 line-clamp-2 leading-snug">
            {context}
          </Text>
        )}

        {planStart && (
          <Text size="sm" color="graphite" className="mt-1 line-clamp-2 leading-snug">
            {planStart}
          </Text>
        )}

        {detail && (
          <Text size="sm" color="graphite" className="mt-1 line-clamp-3 leading-snug">
            {detail}
          </Text>
        )}

        {quote && (
          <Text size="sm" color="graphite" className="mt-1 line-clamp-2 leading-snug">
            {quote}
          </Text>
        )}

        {more && (
          <Text size="sm" color="muted" className="mt-0.5 leading-snug">
            {more}
          </Text>
        )}

        {lines.length > 0 && (
          <ul className="mt-1.5 space-y-0.5">
            {lines.map((line, index) => (
              <Text
                as="li"
                key={index}
                size="sm"
                color="graphite"
                className="flex gap-2 leading-snug"
              >
                <span
                  className="mt-1.75 size-1 shrink-0 rounded-full bg-ethereal-graphite/50"
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">{line}</span>
              </Text>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
