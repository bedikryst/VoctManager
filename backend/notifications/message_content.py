"""
@file message_content.py
@description Channel-agnostic message composition layer. A single per-notification
             -type composer authors the canonical content once — headline, the
             one-sentence "what happened", structured detail rows, deep-link and
             call-to-action — and projects it to every surface:

               • .to_push()          → short-form Web Push payload
               • .to_email_context() → long-form transactional email context
               • .subject            → metadata-bearing inbox subject line

             This is the single source of truth for notification copy. Composers
             consume STRUCTURED, language-neutral metadata (status/field codes,
             names, formatted dates) — never pre-rendered prose — and render it in
             the recipient's language. Voice: warm and ensemble-native, addressing
             the singer directly; alarms (cancellations, declines, URGENT) stay
             sober and direct.

             Pure functions, no I/O. Composers call gettext() at build time, so
             the builder must run inside a translation.override() context.
@module notifications/message_content
"""
from __future__ import annotations

import json
import logging
from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from django.utils.translation import gettext as _
from django.utils.translation import ngettext, pgettext

from core.constants import VoiceLine
from core.voice_labels import (
    section_names_label,
    sectional_call_label,
    voice_line_label,
)
from roster.domain.day_plan import change_label, kind_name

from .dtos import SOLO_CHANGE_FIELD
from .models import (
    AnnouncementKind,
    AnnouncementSubject,
    NotificationLevel,
    NotificationType,
)
from .time_metadata import (
    display_event_end,
    display_event_end_clock,
    display_event_time,
    display_plan_start,
    event_start,
    short_date_span,
    short_event_date,
)

logger = logging.getLogger(__name__)

# Web Push spec ceiling on the encrypted payload is ~4 KB. Stay well below to
# leave headroom for transport-level encryption overhead and structured fields.
_MAX_TITLE_LEN = 65
_MAX_BODY_LEN = 220
_ELLIPSIS = "…"

# Metadata keys of a folded attendance push (see push_fold): the reports it
# gathers, one per rehearsal, the in-app rows it speaks for, and the one row each
# report was read from (on every item, and on a lone report the fold sends).
FOLD_ITEMS_KEY = "fold"
NOTIFICATION_IDS_KEY = "notification_ids"
ITEM_ID_KEY = "notification_id"

# The types a folded push gathers, and rides on.
FOLD_TYPES: frozenset[str] = frozenset({
    NotificationType.ATTENDANCE_SUBMITTED,
    NotificationType.ABSENCE_REQUESTED,
})


# --------------------------------------------------------------------------- #
# Projected payloads                                                          #
# --------------------------------------------------------------------------- #

@dataclass(frozen=True)
class PushAction:
    """Quick-action button rendered alongside the system notification. An optional
    per-action deep-link lets a button route somewhere other than the body click
    (e.g. a casting push offering both 'Open score' and 'Schedule')."""
    action: str
    title: str
    url: str = ""


@dataclass(frozen=True)
class AcceptOffer:
    """What the `accept` button of a push does without opening a window: POST the
    token to the URL, then replace the entry with the title and body that say it
    is done. See absence_accept."""
    token: str
    url: str
    title: str
    body: str


@dataclass(frozen=True)
class PushPayload:
    """Structured, fully-localized payload consumed by the Service Worker."""
    title: str
    body: str
    url: str
    tag: str
    notification_type: str
    level: str
    actions: tuple[PushAction, ...] = field(default_factory=tuple)
    # The in-app rows this push speaks for — several when push_fold folded a
    # burst into it. Delivery data, not copy: the builder sets it from metadata.
    notification_ids: tuple[str, ...] = field(default_factory=tuple)
    # The recipient's unread count when the push left, for the app-icon badge on
    # platforms that have one. Set by the dispatcher; None leaves the badge alone.
    unread: int | None = None
    # Set by the dispatcher alongside an `accept` action; minted per recipient.
    accept: AcceptOffer | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "title": _truncate(self.title, _MAX_TITLE_LEN),
            "body": _truncate(self.body, _MAX_BODY_LEN),
            "url": self.url,
            "tag": self.tag,
            "type": self.notification_type,
            "level": self.level,
            "renotify": True,
            "actions": [
                {"action": a.action, "title": a.title, **({"url": a.url} if a.url else {})}
                for a in self.actions
            ],
            **({"notificationIds": list(self.notification_ids)} if self.notification_ids else {}),
            **({"unread": self.unread} if self.unread is not None else {}),
            **(
                {
                    "accept": {
                        "token": self.accept.token,
                        "url": self.accept.url,
                        "title": self.accept.title,
                        "body": self.accept.body,
                    }
                }
                if self.accept is not None
                else {}
            ),
        }


@dataclass(frozen=True)
class DetailRow:
    """One labelled fact rendered as a row in the email detail card."""
    label: str
    value: str


@dataclass(frozen=True)
class BriefingItem:
    """One change inside a briefing, as three lines of decreasing weight: what it
    is, the fact that identifies it, and what is different about it."""
    primary: str
    secondary: str = ""
    detail: str = ""


@dataclass(frozen=True)
class MessageSection:
    """A titled run of briefing items. Only the briefing email renders these; every
    other type leaves the tuple empty and uses `details` as before."""
    title: str
    items: tuple[BriefingItem, ...]


# --------------------------------------------------------------------------- #
# Canonical content                                                           #
# --------------------------------------------------------------------------- #

@dataclass(frozen=True)
class MessageContent:
    """
    The canonical, fully-localized content for a single notification event.
    Authored once per type; projected to push and email.
    """
    notification_type: str
    level: str
    # Shared
    title: str                                   # push title / email H1
    body: str                                    # push body (the "what happened" line)
    url_path: str                                # deep-link (SPA-relative, or absolute http)
    tag: str
    actions: tuple[PushAction, ...] = field(default_factory=tuple)
    # Email-only enrichment
    subject: str = ""                            # inbox subject (falls back to title)
    preheader: str = ""                          # inbox preview (falls back to email_lead/body)
    eyebrow: str = ""                            # small category kicker above the H1
    email_lead: str = ""                         # email lead paragraph (falls back to body)
    details: tuple[DetailRow, ...] = field(default_factory=tuple)
    # Grouped items for the composite briefing layout; empty for every other type.
    sections: tuple[MessageSection, ...] = field(default_factory=tuple)
    cta_label: str = ""                          # email button label (falls back to "Open VoctManager")
    # "hello" (genderless, the default) or the warmer, gendered "dear" reserved for
    # the ceremonial moments — an invitation, a part, a contract.
    greeting_style: str = "hello"

    # -- projections -------------------------------------------------------- #

    def to_push(self) -> PushPayload:
        return PushPayload(
            title=self.title,
            body=self.body,
            url=self.url_path,
            tag=self.tag,
            notification_type=self.notification_type,
            level=self.level,
            actions=self.actions,
        )

    def to_email_context(self, *, base_url: str) -> dict[str, Any]:
        return {
            "eyebrow": self.eyebrow,
            "headline": self.title,
            "preheader": self.preheader or self.email_lead or self.body,
            # The lead is the one place that says what the event MEANS for the
            # reader and what is expected of them — the facts themselves belong to
            # the detail card below it. Falling back to the push body is a last
            # resort for free-form types, not a pattern to reach for: the push body
            # is written for a lock screen and repeats the headline by design.
            "lead": self.email_lead or self.body,
            "details": [{"label": d.label, "value": d.value} for d in self.details],
            "sections": [
                {
                    "title": s.title,
                    "count": len(s.items),
                    "items": [
                        {"primary": i.primary, "secondary": i.secondary, "detail": i.detail}
                        for i in s.items
                    ],
                }
                for s in self.sections
            ],
            "cta_label": self.cta_label or _("Open VoctManager"),
            "cta_url": _absolute(self.url_path, base_url),
            "level": self.level,
            "greeting_style": self.greeting_style,
        }


@dataclass(frozen=True)
class MessageContext:
    """Inputs handed to every per-type composer. Frozen for safety."""
    notification_type: str
    level: str
    metadata: dict[str, Any]
    is_manager: bool


# --------------------------------------------------------------------------- #
# Helpers                                                                      #
# --------------------------------------------------------------------------- #

def _truncate(value: str, limit: int) -> str:
    if not value:
        return ""
    return value if len(value) <= limit else value[: limit - 1].rstrip() + _ELLIPSIS


def _absolute(url_path: str, base_url: str) -> str:
    """Resolve an SPA-relative deep-link to an absolute URL for email clients."""
    if not url_path:
        return base_url
    if url_path.startswith(("http://", "https://")):
        return url_path
    return f"{base_url.rstrip('/')}{url_path}"


def _row(label: str, value: Any) -> DetailRow:
    return DetailRow(label=label, value=str(value))


def _open_action(url: str = "") -> PushAction:
    return PushAction(action="view", title=_("Open"), url=url)


def _dismiss_action() -> PushAction:
    return PushAction(action="dismiss", title=_("Dismiss"))


# Role-aware deep-link resolution. Mirrors the in-app navigation contract from
# NotificationItem.tsx so the push, the email CTA and the in-app click all route
# to the same destination.

def _projects_url(ctx: MessageContext) -> str:
    return "/panel/projects" if ctx.is_manager else "/panel/schedule"


# The calendar, every reader's: a manager's Kalendarz and a singer's season
# share the address.
_CALENDAR_URL = "/panel/schedule"


def _evening_url(project_id: object, rehearsal_id: object, *, as_manager: bool) -> str:
    """An evening's own page, the address `rehearsalPagePath` builds in the
    frontend (`features/projects/lib/projectHubRoutes.ts`); change both.

    A manager reads it in the project's hub, a leader and a singer at the
    songbook's address, since the hub is a manager's. Without both ids there is
    no page to name, and the calendar answers.
    """
    if not (project_id and rehearsal_id):
        return _CALENDAR_URL
    if as_manager:
        return f"/panel/projects/{project_id}/rehearsals/{rehearsal_id}"
    return f"/panel/materials/{project_id}/rehearsals/{rehearsal_id}"


def _calendar_row_url(rehearsal_id: object) -> str:
    """The calendar opened on one evening's row: it spends `?rehearsal=` on
    arrival and falls back to itself when the id matches nothing, which is
    what a reader dropped from the cast should see."""
    return f"{_CALENDAR_URL}?rehearsal={rehearsal_id}" if rehearsal_id else _CALENDAR_URL


def _rehearsal_page_url(ctx: MessageContext) -> str:
    """Where a notice about ONE evening lands for its reader: that evening's
    page, at the reader's own address.

    For a member it is the only surface that states which part of the plan is
    theirs; for a manager it is where the evening is planned and its roll taken.
    """
    m = ctx.metadata
    return _evening_url(m.get("project_id"), m.get("rehearsal_id"), as_manager=ctx.is_manager)


def _attendance_report_url(
    ctx: MessageContext, report: Mapping[str, Any] | None = None,
) -> str:
    """Where a singer's report about ONE evening lands for the reader.

    A manager on that evening's page, where the roll is; a member, or a report
    carrying no project, on its row of the calendar. `report` names the report
    to open when the notice holds several (a fold opens on its first evening);
    without it the notice's own metadata is the report. A span is opened on its
    first evening.
    """
    source = ctx.metadata if report is None else report
    rehearsal_id = source.get("rehearsal_id")
    project_id = source.get("project_id")
    if ctx.is_manager and rehearsal_id and project_id:
        return _evening_url(project_id, rehearsal_id, as_manager=True)
    return _calendar_row_url(rehearsal_id)


_ABSENCE_LIST_QUERY = "?absences=1"


def _absence_request_url(
    ctx: MessageContext, project_id: object, report: Mapping[str, Any] | None = None,
) -> str:
    """Where a singer's absence request lands for a manager.

    The project's list of absences on its upcoming rehearsals, which the hub
    opens on `?absences=1`: whether one more absence matters is read against the
    others on the same evenings, each evening there opens its page in one tap,
    and an absence is accepted there. A reader without the project hub, or a
    request carrying no project, keeps the evening it names (`report`, as in
    `_attendance_report_url`).
    """
    if ctx.is_manager and project_id:
        return f"/panel/projects/{project_id}{_ABSENCE_LIST_QUERY}"
    return _attendance_report_url(ctx, report)


def _opens_absence_list(url: str) -> bool:
    return url.endswith(_ABSENCE_LIST_QUERY)


def _absences_action(url: str) -> PushAction:
    """The push button of an absence request: named for the list it opens, or
    the plain "Open" where the reader lands on an evening instead."""
    if _opens_absence_list(url):
        return PushAction(action="view", title=_("See absences"), url=url)
    return _open_action(url)


def _schedule_card_url(ctx: MessageContext) -> str:
    """Where a notice about WHEN an evening happens lands for its reader.

    A member: the calendar, opened on that evening's row. A date — a new one,
    or a moved one — means something only read against the other dates, so the
    list is right and the evening's own page is not; but a member told about
    one evening should not then have to find it among twenty. A manager lands
    on the evening's page, where its date and room are changed.
    """
    if ctx.is_manager:
        return _rehearsal_page_url(ctx)
    return _calendar_row_url(ctx.metadata.get("rehearsal_id"))


def _materials_url(ctx: MessageContext) -> str:
    return "/panel/archive-management" if ctx.is_manager else "/panel/materials"


def _contracts_url(ctx: MessageContext) -> str:
    """Contracts live in the managers' finance workspace. A performer sees no
    money in the panel at all, so they land on their season instead."""
    return "/panel/finance" if ctx.is_manager else "/panel/schedule"


# -- structured-code → localized label maps --------------------------------- #

def _attendance_status_phrase(status: str | None) -> str:
    """Verb phrase for an attendance status, e.g. 'is present'."""
    return {
        "PRESENT": _("will be there"),
        "LATE": _("will be a little late"),
        "ABSENT": _("can't make it"),
        "EXCUSED": _("asked to be excused"),
    }.get(status or "", _("updated their attendance"))


def _participation_status_phrase(status: str | None) -> str:
    """Verb phrase for a participation RSVP, e.g. 'confirmed their place'."""
    return {
        "CON": _("confirmed their place"),
        "DEC": _("declined the invitation"),
        "INV": _("was invited"),
    }.get(status or "", _("responded to the invitation"))


def _participation_phrase(status: str | None, previous: str | None) -> str:
    """An RSVP read against the answer it replaces. A withdrawal after
    confirming means recasting a seat and a first decline does not, so the two
    never share a phrase; neither does a return after declining."""
    if status == "DEC" and previous == "CON":
        return _("is withdrawing")
    if status == "CON" and previous == "DEC":
        return _("will take part after all")
    return _participation_status_phrase(status)


def _attendance_phrase(m: Mapping[str, Any]) -> str:
    """A singer's attendance answer, with the minutes when a lateness came with
    them: the minutes are what the conductor plans the first piece around."""
    minutes = m.get("minutes_late")
    if m.get("status") == "LATE" and minutes:
        return _("will be about %(minutes)d min late") % {"minutes": int(minutes)}
    return _attendance_status_phrase(m.get("status"))


def _quoted(text: Any) -> str:
    """Text a person wrote, in the reader's own quotation marks; nothing for
    blank text."""
    value = str(text or "").strip()
    return pgettext("quotation", "“%(text)s”") % {"text": value} if value else ""


def _project_status_label(code: str | None) -> str:
    """
    Localized label for a Project.Status CODE. Deliberately the same msgids as the
    model's choices, so a status chip reads exactly as the status does everywhere
    else. Unknown codes pass through so a legacy row never renders blank.
    """
    return {
        "DRAFT": _("Draft / Planned"),
        "ACTIVE": _("Active / In Prep"),
        "DONE": _("Completed"),
        "CANC": _("Cancelled"),
    }.get(code or "", code or "")


def _event_kind_label(code: str | None) -> str:
    """
    Localized label for a Project.EventKind CODE. Same msgids as the model's
    choices, for the reason the status labels share theirs: a change row must
    name the kind exactly as every other surface names it. Unknown codes pass
    through so a legacy row never renders blank.
    """
    return {
        "CONCERT": pgettext("event kind", "Concert"),
        "MASS": pgettext("event kind", "Mass"),
        "WEDDING": pgettext("event kind", "Wedding Mass"),
        "OTHER": pgettext("event kind", "Other event"),
    }.get(code or "", code or "")


def _event_moment_label(code: str | None) -> str:
    """
    The event named as the moment it is — the word that leads a reminder and heads
    the briefing's project section.

    A second table beside `_event_kind_label` rather than a reuse of it: that one
    answers "which kind is this?" and therefore says "Other event", which is an
    answer to a question the recipient never asked. Kept local for the reason the
    status labels are: notifications compose from language-neutral codes and own
    their own vocabulary, so a copy edit in the roster's picker cannot silently
    rewrite a push title. An unknown code reads as a concert — the model default,
    and what every row stored before the kind existed is.
    """
    return {
        "CONCERT": pgettext("event moment", "Concert"),
        "MASS": pgettext("event moment", "Mass"),
        "WEDDING": pgettext("event moment", "Wedding Mass"),
        "OTHER": pgettext("event moment", "Event"),
    }.get(code or "", pgettext("event moment", "Concert"))


def _voice_line_label(code: str | None, scope: Iterable[str] = ()) -> str:
    """Localized label for a VoiceLine CODE (e.g. 'B1' → 'Bas 1').

    `scope` is the arrangement the part is read in, carried on the metadata as
    `voice_scope`: a family with one line there loses its index ('T1' → 'Tenor').
    Tolerant of a legacy pre-rendered value or an unknown code — returns it
    unchanged so an old row never renders blank.
    """
    if not code:
        return ""
    try:
        VoiceLine(code)
    except ValueError:
        return str(code)
    return voice_line_label(code, scope)


def _voice_scope(m: Mapping[str, Any]) -> tuple[str, ...]:
    """The naming scope carried on a metadata payload. Empty on legacy rows,
    which then read exactly as they used to."""
    raw = m.get("voice_scope") or ()
    return tuple(str(code) for code in raw if code)


def _change_field_label(field_key: str) -> str:
    """Localized human label for a structured change key. A day plan point's
    key names its kind and who it is for (`day_plan.change_label`)."""
    day_plan_label = change_label(field_key)
    if day_plan_label is not None:
        return day_plan_label
    return {
        "title": _("Title"),
        "date_time": _("Date & time"),
        "location": _("Venue"),
        "call_time": _("Call time"),
        "status": _("Status"),
        # Same msgid as the model's own verbose name, for the reason the status
        # labels share theirs: one fact, one word, everywhere it is named.
        "event_kind": _("Event kind"),
        "conductor": _("Conductor"),
        "dress_code": _("Dress code"),
        "focus": _("Focus"),
        "duration": _("Duration"),
        "plan": _("Rehearsal plan"),
        "is_mandatory": _("Attendance"),  # legacy rows; new rows use now_mandatory/now_optional
        "now_mandatory": _("Now mandatory"),
        "now_optional": _("Now optional"),
        "voice_line": _("Voice part"),
        SOLO_CHANGE_FIELD: _("Solos"),
        "gives_pitch": _("Starting pitch"),
        "notes": _("Part note"),
        "day_plan": _("Day plan"),
        # The day-of logistics. Same words the printed day card uses, which is
        # deliberate: the singer reads "Wejście" on the card and has to
        # recognise it in the message that says it changed.
        "entrance": _("Entrance"),
        "parking": _("Parking"),
        "dressing_room": _("Dressing room"),
        "onsite_contact": _("On-site contact"),
    }.get(field_key, field_key.replace("_", " ").capitalize())


def _boolean_label(value: str) -> str:
    """Localized Yes/No for a flag stored as Python's `str(bool)`. An unrecognized
    value passes through, so a legacy row never renders as a blank."""
    return {"True": _("Yes"), "False": _("No")}.get(value, value)


def _duration_label(value: str) -> str:
    """A stored minute count spelled out ("2 h 30 min").

    The diff carries the number because it is written once and read in three
    languages; this is where it becomes words. The whole-hour case drops the
    minutes rather than printing "2 h 0 min", and an unparsable value passes
    through so a malformed row never renders blank.
    """
    try:
        minutes = int(value)
    except (TypeError, ValueError):
        return value
    hours, remainder = divmod(minutes, 60)
    if hours and remainder:
        return _("%(hours)d h %(minutes)d min") % {"hours": hours, "minutes": remainder}
    if hours:
        return _("%(hours)d h") % {"hours": hours}
    return _("%(minutes)d min") % {"minutes": remainder}


def _change_value(field_key: str, value: Any, scope: Iterable[str] = ()) -> Any:
    """Localizes a change value where the field carries a language-neutral code
    (voice line, project status, boolean flag); passes pre-formatted display values
    through unchanged. Without this the diff shows the raw database code
    ("ACTIVE → CANC")."""
    if not value:
        return value
    if field_key == "voice_line":
        return _voice_line_label(str(value), scope)
    if field_key == "status":
        return _project_status_label(str(value))
    if field_key == "event_kind":
        return _event_kind_label(str(value))
    if field_key == "gives_pitch":
        return _boolean_label(str(value))
    if field_key == "duration":
        return _duration_label(str(value))
    return value


def _solo_duties(raw: Any) -> list[dict[str, Any]]:
    """One side of a solo change, parsed. Unreadable input is an empty list, so
    a malformed row renders as a bare label and never as raw JSON."""
    if not raw:
        return []
    try:
        parsed = json.loads(str(raw))
    except (TypeError, ValueError):
        return []
    if not isinstance(parsed, list):
        return []
    return [duty for duty in parsed if isinstance(duty, dict)]


def _solo_display(duty: Mapping[str, Any]) -> str:
    """A solo as the reader knows it: the conductor's name for the passage and,
    when given, its place in the score. A legacy solo has no name and reads
    as "Solo" — its passage was never recorded."""
    label = str(duty.get("label") or "").strip() or str(VoiceLine.SOLO.label)
    reference = str(duty.get("score_reference") or "").strip()
    return f"{label} ({reference})" if reference else label


def _solo_change_phrases(old: Any, new: Any) -> list[str]:
    """What moved in the reader's solos, one phrase per passage: given, taken
    away, renamed or re-placed in the score, or with a changed note or pitch
    duty. Identity is the position's id, so a renamed passage is one change."""
    before = {str(duty.get("id")): duty for duty in _solo_duties(old)}
    after = {str(duty.get("id")): duty for duty in _solo_duties(new)}
    phrases: list[str] = []
    for key, duty in after.items():
        previous = before.get(key)
        if previous is None:
            phrases.append(_("new: %(solo)s") % {"solo": _solo_display(duty)})
        elif _solo_display(previous) != _solo_display(duty):
            phrases.append(f"{_solo_display(previous)} → {_solo_display(duty)}")
        elif previous != duty:
            phrases.append(_("updated: %(solo)s") % {"solo": _solo_display(duty)})
    phrases += [
        _("removed: %(solo)s") % {"solo": _solo_display(duty)}
        for key, duty in before.items()
        if key not in after
    ]
    return phrases


def _is_solo_change(changes: Any) -> bool:
    return isinstance(changes, (list, tuple)) and any(
        isinstance(change, dict) and change.get("field") == SOLO_CHANGE_FIELD
        for change in changes
    )


def _render_change(change: dict[str, Any], scope: Iterable[str] = ()) -> str:
    """One change as a compact localized phrase: 'Venue: A → B' / 'Conductor'."""
    field_key = str(change.get("field", ""))
    label = _change_field_label(field_key)
    if field_key == SOLO_CHANGE_FIELD:
        phrases = _solo_change_phrases(change.get("old"), change.get("new"))
        if not phrases:
            return label
        return _("%(label)s: %(new)s") % {"label": label, "new": "; ".join(phrases)}
    old = _change_value(field_key, change.get("old"), scope)
    new = _change_value(field_key, change.get("new"), scope)
    if old and new:
        return _("%(label)s: %(old)s → %(new)s") % {"label": label, "old": old, "new": new}
    if new:
        return _("%(label)s: %(new)s") % {"label": label, "new": new}
    return label


def _summarize_changes(changes: Any, limit: int = 3, scope: Iterable[str] = ()) -> str:
    """A scannable, localized one-liner summarizing structured field changes.

    `scope` names any voice line inside the diff the way the rest of the message
    names it — a move between two lines of an undivided family would otherwise
    read "Tenor 1 → Tenor 2" beside a heading that says plain "Tenor"."""
    if not isinstance(changes, (list, tuple)) or not changes:
        return ""
    rendered = [_render_change(c, scope) for c in changes if isinstance(c, dict)]
    head = "; ".join(rendered[:limit])
    if len(rendered) > limit:
        head += " " + _("(+%(count)d more)") % {"count": len(rendered) - limit}
    return head


def _change_rows(changes: Any, scope: Iterable[str] = ()) -> tuple[DetailRow, ...]:
    """Structured changes as labelled email detail rows."""
    if not isinstance(changes, (list, tuple)):
        return ()
    rows: list[DetailRow] = []
    for c in changes:
        if not isinstance(c, dict):
            continue
        field_key = str(c.get("field", ""))
        label = _change_field_label(field_key)
        if field_key == SOLO_CHANGE_FIELD:
            phrases = _solo_change_phrases(c.get("old"), c.get("new"))
            rows.append(DetailRow(label=label, value="; ".join(phrases) or "—"))
            continue
        old = _change_value(field_key, c.get("old"), scope)
        new = _change_value(field_key, c.get("new"), scope)
        value = f"{old} → {new}" if old and new else (new or old or "—")
        rows.append(DetailRow(label=label, value=str(value)))
    return tuple(rows)


def _facts(*parts: Any) -> str:
    """
    Joins the glance facts of a push body: "Wcielenie · Sala prób, ul. Freta 10".
    Empty parts drop out, so a missing venue leaves no dangling separator.

    The first character is upper-cased: a rendered moment is lowercase in Polish
    and French ("jutro o 19:00"), and a fact line often opens with one.
    """
    line = " · ".join(str(p).strip() for p in parts if p and str(p).strip())
    return line[:1].upper() + line[1:] if line else ""


# A rendered event moment reads "jutro o 19:00" / "piątek, 6 listopada o 19:00" —
# lowercase, because Polish and French write weekdays that way. It must therefore
# never open a sentence: keep it after a noun, a dash, or inside a fact list.


def _rehearsal_detail_rows(
    project: str,
    when: Any = None,
    venue: Any = None,
    focus: Any = None,
    ends: Any = None,
) -> list[DetailRow]:
    """Current rehearsal facts rendered as email detail rows.

    The closing hour gets a row of its own rather than being folded into "When":
    a singer plans the rest of their evening around it, and it is absent on every
    session nobody has timed — a merged range would have to invent one to stay a
    single line.
    """
    rows: list[DetailRow] = [_row(_("Project"), project)]
    if when:
        rows.append(_row(_("When"), when))
    if ends:
        rows.append(_row(_("Ends"), ends))
    if venue:
        rows.append(_row(_("Where"), venue))
    if focus:
        rows.append(_row(_("Focus"), focus))
    return rows


# --------------------------------------------------------------------------- #
# Per-type composers                                                          #
# --------------------------------------------------------------------------- #

# Unspaced en dash: the typographic form for a span of clock time, and the same
# separator the panel sets a rehearsal's hours with.
_CLOCK_RANGE_DASH = "–"  # noqa: RUF001


def _invitation_rehearsal_lines(entries: Any) -> list[str]:
    """One line per rehearsal: its moment, its venue, and — only when it is not
    obligatory — that it is optional. Marking the exception rather than the rule
    keeps a five-rehearsal block readable.

    Joined without `_facts`, whose leading capital is meant for a push body: here
    each line is a value under a label, and the row above it ("When: piątek…")
    renders the same kind of moment lowercase.
    """
    lines: list[str] = []
    for entry in entries or ():
        if not isinstance(entry, dict):
            continue
        # The whole span where the session was timed ("...at 19:00-21:00", set
        # with an en dash). The end is a fact a singer weighs an invitation
        # against, and this block is where they weigh it — but the line stays
        # silent about a session nobody has timed.
        when = display_event_time(entry)
        closing = display_event_end_clock(entry)
        if when and closing:
            when = f"{when}{_CLOCK_RANGE_DASH}{closing}"
        # A sectional says which sections before what it works on: the reader
        # was called to it by section, and that is what tells them why this
        # evening is on their list and not on a colleague's.
        sections = entry.get("sections") or ()
        scope = sectional_call_label(str(code) for code in sections) if sections else ""
        parts = (when, entry.get("location"), scope, entry.get("focus"))
        line = " · ".join(str(part).strip() for part in parts if part and str(part).strip())
        if not line:
            continue
        if entry.get("is_mandatory") is False:
            line = _("%(rehearsal)s (optional)") % {"rehearsal": line}
        lines.append(line)
    return lines


def _plan_start_title(m: Mapping[str, Any]) -> str:
    """What happens when a plan that opens before the call starts: a point's
    own word (the manager's text), or its kind named in the reader's
    language."""
    if m.get("plan_start_title"):
        return str(m["plan_start_title"])
    if m.get("plan_start_kind"):
        return kind_name(str(m["plan_start_kind"]))
    return ""


def _plan_start_glance(m: Mapping[str, Any]) -> str:
    """The plan's start as one short fact ("Wyjazd — sob. 10.10, 14:00"), or
    nothing when the plan opens at the call, which is every one-day concert."""
    when = display_plan_start(m)
    if not when:
        return ""
    title = _plan_start_title(m)
    return _("%(event)s — %(when)s") % {"event": title, "when": when} if title else when


def _plan_start_row(m: Mapping[str, Any]) -> DetailRow:
    """The "Plan starts" detail: when, what, and where when it is not the
    venue. Only called when `_plan_start_glance` found a moment."""
    return _row(
        _("Plan starts"),
        " · ".join(
            part
            for part in (
                display_plan_start(m),
                _plan_start_title(m),
                m.get("plan_start_place"),
            )
            if part
        ),
    )


def _compose_project_invitation(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    project = m.get("project_name") or _("a new project")
    inviter = m.get("inviter_name") or _("the management team")
    dates = display_event_time(m, "date_range")
    venue = m.get("location")

    rehearsal_lines = _invitation_rehearsal_lines(m.get("rehearsals"))
    rehearsal_count = len(rehearsal_lines)
    # The rehearsals are the real price of saying yes, so their number belongs in
    # the glance itself — the singer is deciding, not being kept informed.
    rehearsal_summary = ngettext(
        "%(count)d rehearsal", "%(count)d rehearsals", rehearsal_count
    ) % {"count": rehearsal_count} if rehearsal_count else ""

    invitation_scope = _voice_scope(m)
    voice_lines = ", ".join(
        dict.fromkeys(
            _voice_line_label(str(code), invitation_scope)
            for code in (m.get("voice_lines") or ())
            if code
        )
    )

    # A trip's departure the day before is part of the price of saying yes, like
    # the rehearsals, so it is in the glance too.
    plan_start = _plan_start_glance(m)

    # Push carries the glance facts; the invitation's warmth lives in the email
    # lead, where there is room for it.
    body = _facts(dates, venue, plan_start, rehearsal_summary)
    if m.get("inviter_name"):
        body = _("%(facts)s. Invited by %(inviter)s.") % {"facts": body, "inviter": inviter} if body \
            else _("Invited by %(inviter)s.") % {"inviter": inviter}
    elif body:
        body = f"{body}."

    details: list[DetailRow] = []
    if m.get("inviter_name"):
        details.append(_row(_("Invited by"), inviter))
    if dates:
        details.append(_row(_("When"), dates))
    if venue:
        details.append(_row(_("Where"), venue))
    if plan_start:
        details.append(_plan_start_row(m))
    call_time = display_event_time({
        "starts_at": m.get("call_time_at"),
        "starts_at_display": m.get("call_time_display"),
        "timezone": m.get("timezone"),
    })
    if call_time:
        details.append(_row(_("Call time"), call_time))
    if voice_lines:
        details.append(_row(_("Your part"), voice_lines))
    # Multi-value rows are newline-separated; the email detail card renders them
    # as separate lines, and nothing else consumes `details`.
    if rehearsal_lines:
        details.append(_row(_("Rehearsals"), "\n".join(rehearsal_lines)))
    program = [str(title) for title in (m.get("program") or ()) if title]
    if program:
        details.append(_row(_("Programme"), "\n".join(program)))
    if m.get("dress_code"):
        details.append(_row(_("Dress code"), m["dress_code"]))

    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=_("You're invited: %(project)s") % {"project": project},
        body=body or _("Open the invitation to see the details."),
        url_path=_projects_url(ctx),
        tag=f"project-invitation:{m.get('participation_id') or m.get('project_id') or ''}",
        actions=(_open_action(),),
        subject=_("An invitation to sing — %(project)s") % {"project": project},
        eyebrow=_("Invitation"),
        email_lead=_(
            "%(inviter)s has invited you to join %(project)s. Everything you need is"
            " below — let us know whether you can be part of it."
        ) % {"inviter": inviter, "project": project},
        details=tuple(details),
        cta_label=_("See the invitation"),
        greeting_style="dear",
    )


def _compose_project_updated(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    project = m.get("project_name") or _("your project")

    if m.get("event") == "removed":
        return MessageContent(
            notification_type=ctx.notification_type,
            level=ctx.level or NotificationLevel.WARNING,
            title=_("Change of plans: %(project)s") % {"project": project},
            body=_("You're no longer on this roster. Reach out if that's unexpected."),
            url_path=_projects_url(ctx),
            tag=f"project-removed:{m.get('project_id') or project}",
            actions=(_open_action(),),
            subject=_("You've been removed from %(project)s") % {"project": project},
            eyebrow=_("Project"),
            email_lead=_(
                "You're no longer part of %(project)s, so nothing is expected of you"
                " for it. If that seems wrong, please get in touch with the office."
            ) % {"project": project},
            cta_label=_("Open dashboard"),
        )

    summary = _summarize_changes(m.get("changes"))
    body = summary or _("Open the schedule to see what's new.")

    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=_("Updated: %(project)s") % {"project": project},
        body=body,
        url_path=_projects_url(ctx),
        tag=f"project-updated:{m.get('project_id') or project}",
        actions=(_open_action(),),
        subject=_("What changed in %(project)s") % {"project": project},
        eyebrow=_("Project update"),
        email_lead=_(
            "Some details of %(project)s have changed. Here is what is different now"
            " — check that the new plan still works for you."
        ) % {"project": project},
        details=_change_rows(m.get("changes")),
        cta_label=_("See the changes"),
    )


# --------------------------------------------------------------------------- #
# The composite briefing                                                       #
# --------------------------------------------------------------------------- #
# Sections in the order a singer reads them: what is theirs alone, then the dates
# they have to keep, then the concert itself. The same order drives the push
# glance, so the lock screen leads with the personal news too.
_BRIEFING_SECTION_ORDER: tuple[str, ...] = (
    AnnouncementSubject.CASTING,
    AnnouncementSubject.REHEARSAL,
    AnnouncementSubject.PROJECT,
)

# How many item headlines fit a push body before the rest becomes a count.
_BRIEFING_GLANCE_LIMIT = 3


def _briefing_section_title(subject_type: str, event_kind: str | None = None) -> str:
    titles: dict[str, str] = {
        AnnouncementSubject.CASTING: _("Your part"),
        AnnouncementSubject.REHEARSAL: _("Rehearsals"),
        # The event itself, headed by its own name: the two sections above it are
        # named for what they contain, and this one has to be too.
        AnnouncementSubject.PROJECT: _event_moment_label(event_kind),
    }
    return titles.get(subject_type, _("Other changes"))


def _briefing_casting_items(kind: str, m: dict[str, Any]) -> list[BriefingItem]:
    """A seat on one piece. The piece names the item; the voice line and what moved
    sit underneath it."""
    piece = str(m.get("piece_title") or _("a piece"))
    if kind == AnnouncementKind.REMOVED:
        return [BriefingItem(primary=piece, detail=_("You're no longer singing this one."))]

    scope = _voice_scope(m)
    voice = _voice_line_label(m.get("voice_line"), scope)
    if kind == AnnouncementKind.CREATED:
        return [BriefingItem(primary=piece, secondary=voice, detail=_("A new part for you."))]
    # A solo change carries no voice line of its own: it sits beside the part,
    # so the item is headed "Solos" rather than borrowing the part's name.
    if not voice and _is_solo_change(m.get("changes")):
        voice = _("Solos")
    return [
        BriefingItem(
            primary=piece,
            secondary=voice,
            detail=_summarize_changes(m.get("changes"), limit=4, scope=scope),
        )
    ]


def _briefing_rehearsal_items(kind: str, m: dict[str, Any]) -> list[BriefingItem]:
    """A rehearsal names itself by its moment — that is what the reader has to put
    in a diary. The moment follows a dash so it never opens the line, which Polish
    and French both render lowercase."""
    when = display_event_time(m, "starts_at", "rehearsal_date")
    venue = str(m.get("location") or "")

    if kind == AnnouncementKind.CREATED:
        primary = (
            _("New rehearsal — %(when)s") % {"when": when}
            if when
            else _("A new rehearsal has been added")
        )
        return [BriefingItem(primary=primary, secondary=venue, detail=str(m.get("focus") or ""))]

    primary = (
        _("Rehearsal — %(when)s") % {"when": when} if when else _("A rehearsal has changed")
    )
    return [
        BriefingItem(
            primary=primary,
            secondary=venue,
            detail=_summarize_changes(m.get("changes"), limit=4),
        )
    ]


def _briefing_project_items(m: dict[str, Any]) -> list[BriefingItem]:
    """One item per field. A briefing lists "Venue — A → B" the way the conductor's
    review sheet does, rather than folding four changes into one dense line."""
    return [
        BriefingItem(primary=row.label, detail=row.value)
        for row in _change_rows(m.get("changes"))
    ]


def _briefing_sections(items: Any, event_kind: str | None = None) -> tuple[MessageSection, ...]:
    """Group the briefing's items into rendered sections.

    Each item carries the payload its own emitter built, so the line a briefing
    shows is composed from the same facts the standalone message would have used.
    An item of an unknown subject is dropped rather than guessed at — a briefing
    that half-renders is worse than one that is merely shorter.
    """
    builders: dict[str, Any] = {
        AnnouncementSubject.CASTING: _briefing_casting_items,
        AnnouncementSubject.REHEARSAL: _briefing_rehearsal_items,
    }
    grouped: dict[str, list[BriefingItem]] = {}

    for item in items or ():
        if not isinstance(item, dict):
            continue
        subject = str(item.get("subject_type") or "")
        payload = item.get("metadata")
        payload = payload if isinstance(payload, dict) else {}

        if subject == AnnouncementSubject.PROJECT:
            built = _briefing_project_items(payload)
        elif subject in builders:
            built = builders[subject](str(item.get("kind") or AnnouncementKind.CHANGED), payload)
        else:
            continue
        grouped.setdefault(subject, []).extend(entry for entry in built if entry.primary)

    return tuple(
        MessageSection(
            title=_briefing_section_title(subject, event_kind),
            items=tuple(grouped[subject]),
        )
        for subject in _BRIEFING_SECTION_ORDER
        if grouped.get(subject)
    )


def _compose_project_briefing(ctx: MessageContext) -> MessageContent:
    """Everything one singer has not been told about one project, in one message.

    This is what the announcement queue publishes when a recipient has more than
    one piece of news waiting — five rehearsal changes and a part reach them as a
    single briefing instead of six separate alarms. A recipient with exactly one
    item never sees this type: they get that item's own message, which says more
    precisely what happened.
    """
    m = ctx.metadata
    project = m.get("project_name") or _("your project")
    sections = _briefing_sections(m.get("items"), str(m.get("event_kind") or ""))
    headlines = [item.primary for section in sections for item in section.items]
    note = str(m.get("note") or "").strip()

    glance = "; ".join(headlines[:_BRIEFING_GLANCE_LIMIT])
    if len(headlines) > _BRIEFING_GLANCE_LIMIT:
        glance += " " + _("(+%(count)d more)") % {
            "count": len(headlines) - _BRIEFING_GLANCE_LIMIT
        }

    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        # The count leads so a long concert name can never push it off a lock
        # screen — the same reasoning as the reminder titles.
        title=ngettext(
            "%(count)d update — %(project)s",
            "%(count)d updates — %(project)s",
            len(headlines),
        ) % {"count": len(headlines), "project": project},
        # The conductor's own words come first when there are any; the facts follow
        # and are truncated from the tail, so the note is never the part that is cut.
        body=_facts(note, glance) or _("Open the schedule to see what's new."),
        url_path=_projects_url(ctx),
        tag=f"project-briefing:{m.get('project_id') or project}",
        actions=(_open_action(),),
        subject=_("What changed — %(project)s") % {"project": project},
        preheader=glance,
        eyebrow=_("Project update"),
        email_lead=_(
            "Here is everything that has changed since we last wrote to you about"
            " %(project)s. Anything to do with your own part comes first."
        ) % {"project": project},
        sections=sections,
        cta_label=_("See the changes"),
    )


def _compose_project_cancelled(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    project = m.get("project_name") or _("a project")
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level or NotificationLevel.WARNING,
        title=_("Cancelled: %(project)s") % {"project": project},
        body=_("This one won't be going ahead. Your other dates are unaffected."),
        url_path=_projects_url(ctx),
        tag=f"project-cancelled:{m.get('project_id') or project}",
        actions=(_open_action(),),
        subject=_("%(project)s has been cancelled") % {"project": project},
        eyebrow=_("Project cancelled"),
        email_lead=_(
            "%(project)s has been cancelled — you can free up the date. Everything"
            " else in your schedule stands."
        ) % {"project": project},
        cta_label=_("Open dashboard"),
    )


def _compose_project_reminder(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    # The event's own name, which is also the only thing left to call it when the
    # project has no title on the row.
    moment = _event_moment_label(m.get("event_kind"))
    project = m.get("project_name") or moment
    when = display_event_time(m, "date_range", "starts_at")
    venue = m.get("location")
    # The moment leads the title, so a long project name can never push it off a
    # lock screen; the name and venue follow in the body. Both forms keep the
    # event's name in the nominative — Polish declines it after a preposition and
    # French needs its article, and neither survives a shared slot.
    title = (
        _("%(event)s — %(when)s") % {"event": moment, "when": when}
        if when
        else _("Coming up: %(event)s") % {"event": moment}
    )
    # A plan that opens before the call (a trip's departure, or the acoustic
    # rehearsal the evening before) is the one fact a reader who knows only the
    # concert's hour would get wrong, so it leads the details and replaces the
    # venue on the lock screen.
    plan_start = _plan_start_glance(m)
    details: list[DetailRow] = []
    if plan_start:
        details.append(_plan_start_row(m))
    if when:
        details.append(_row(_("When"), when))
    if venue:
        details.append(_row(_("Where"), venue))
    body = _facts(plan_start, project) if plan_start else _facts(project, venue)
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=title,
        body=body or project,
        url_path=_projects_url(ctx),
        tag=f"project-reminder:{m.get('project_id') or project}",
        actions=(_open_action(),),
        subject=(
            _("Coming up: %(project)s — %(when)s") % {"project": project, "when": when}
            if when
            else _("Coming up: %(project)s") % {"project": project}
        ),
        eyebrow=_("Reminder"),
        email_lead=_(
            "%(project)s is almost here. Below is everything you need for the day —"
            " give it a look before you set off."
        ) % {"project": project},
        details=tuple(details),
        cta_label=_("View schedule"),
    )


def _compose_rehearsal_scheduled(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    project = m.get("project_name") or _("your project")
    when = display_event_time(m, "starts_at", "rehearsal_date")
    venue = m.get("location")
    focus = m.get("focus")
    body = _facts(project, venue)
    if focus:
        body = _("%(facts)s. Focus: %(focus)s.") % {"facts": body, "focus": focus} if body \
            else _("Focus: %(focus)s.") % {"focus": focus}
    details = _rehearsal_detail_rows(project, when, venue, focus, display_event_end(m))
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=(
            _("New rehearsal — %(when)s") % {"when": when}
            if when
            else _("A new rehearsal has been added")
        ),
        body=body or project,
        url_path=_schedule_card_url(ctx),
        tag=f"rehearsal-scheduled:{m.get('rehearsal_id') or ''}",
        actions=(_open_action(),),
        subject=(
            _("New rehearsal — %(project)s, %(when)s") % {"project": project, "when": when}
            if when
            else _("New rehearsal — %(project)s") % {"project": project}
        ),
        eyebrow=_("Rehearsal"),
        email_lead=_(
            "A rehearsal has been added to %(project)s. If you can't make this one,"
            " mark it in the panel so we know who to count on."
        ) % {"project": project},
        details=tuple(details),
        cta_label=_("Open the rehearsal") if ctx.is_manager else _("View schedule"),
    )


def _is_plan_announcement(changes: Any) -> bool:
    """A diff that says only "plan" is the conductor sending the plan, not
    the evening moving — the copy must not announce a changed rehearsal."""
    return (
        isinstance(changes, (list, tuple))
        and len(changes) == 1
        and isinstance(changes[0], dict)
        and changes[0].get("field") == "plan"
    )


def _compose_rehearsal_plan_announced(ctx: MessageContext) -> MessageContent:
    """The plan arriving, or — `plan_revised` — the plan the cast already has
    changing. Both keep one tag per evening, so on a device the changed plan
    replaces the notice of the first one instead of stacking under it."""
    m = ctx.metadata
    project = m.get("project_name") or _("your project")
    when = display_event_time(m, "starts_at", "rehearsal_date")
    venue = m.get("location")
    focus = m.get("focus")
    if m.get("plan_revised"):
        title = (
            _("Rehearsal plan changed — %(when)s") % {"when": when}
            if when
            else _("The rehearsal plan has changed")
        )
        subject = _("Rehearsal plan changed — %(project)s") % {"project": project}
        email_lead = _(
            "The conductor has changed the plan for the %(project)s rehearsal."
            " Open it to see what is rehearsed now and which part of the evening"
            " is yours."
        ) % {"project": project}
    else:
        title = (
            _("Rehearsal plan — %(when)s") % {"when": when}
            if when
            else _("Rehearsal plan is up")
        )
        subject = _("Rehearsal plan — %(project)s") % {"project": project}
        email_lead = _(
            "The conductor has sent the plan for the %(project)s rehearsal: what"
            " is rehearsed, in what order, and from when. Open it to see which"
            " part of the evening is yours."
        ) % {"project": project}
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level or NotificationLevel.WARNING,
        title=title,
        body=_facts(project, focus or venue),
        url_path=_rehearsal_page_url(ctx),
        tag=f"rehearsal-plan:{m.get('rehearsal_id') or ''}",
        actions=(_open_action(),),
        subject=subject,
        eyebrow=_("Rehearsal plan"),
        email_lead=email_lead,
        details=tuple(
            _rehearsal_detail_rows(project, when, venue, focus, display_event_end(m))
        ),
        cta_label=_("Open the plan"),
    )


def _compose_rehearsal_updated(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    if _is_plan_announcement(m.get("changes")):
        return _compose_rehearsal_plan_announced(ctx)
    project = m.get("project_name") or _("your project")
    when = display_event_time(m, "starts_at", "rehearsal_date")
    venue = m.get("location")
    focus = m.get("focus")
    summary = _summarize_changes(m.get("changes"))
    body = _facts(project, summary) if summary else _facts(project, venue)
    details = list(_change_rows(m.get("changes")))
    details.extend(
        _rehearsal_detail_rows(project, when, venue, focus, display_event_end(m))
    )
    # "Moved" only when the hour moved, as the bell reads it: a new topic or a
    # longer evening is a change to the rehearsal, not a move.
    changes = m.get("changes")
    moved = isinstance(changes, (list, tuple)) and any(
        isinstance(change, dict) and change.get("field") == "date_time"
        for change in changes
    )
    if when:
        title = (
            _("Rehearsal moved — %(when)s") if moved else _("Rehearsal changed — %(when)s")
        ) % {"when": when}
    else:
        title = _("A rehearsal has changed")
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level or NotificationLevel.WARNING,
        title=title,
        body=body or project,
        url_path=_schedule_card_url(ctx),
        tag=f"rehearsal-updated:{m.get('rehearsal_id') or ''}",
        actions=(_open_action(),),
        subject=_("Rehearsal changed — %(project)s") % {"project": project},
        eyebrow=_("Rehearsal change"),
        email_lead=_(
            "A rehearsal for %(project)s has changed. Check that the new"
            " arrangement still works for you."
        ) % {"project": project},
        details=tuple(details),
        cta_label=_("Open the rehearsal") if ctx.is_manager else _("View schedule"),
    )


def _compose_rehearsal_cancelled(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    project = m.get("project_name") or _("your project")
    when = display_event_time(m, "starts_at", "rehearsal_date")
    venue = m.get("location")
    focus = m.get("focus")
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level or NotificationLevel.WARNING,
        title=(
            _("Rehearsal cancelled — %(when)s") % {"when": when}
            if when
            else _("Rehearsal cancelled")
        ),
        body=_("%(project)s — don't set off.") % {"project": project},
        url_path=_CALENDAR_URL,
        tag=f"rehearsal-cancelled:{m.get('rehearsal_id') or ''}",
        actions=(_open_action(),),
        subject=(
            _("Rehearsal cancelled — %(project)s, %(when)s")
            % {"project": project, "when": when}
            if when
            else _("Rehearsal cancelled — %(project)s") % {"project": project}
        ),
        eyebrow=_("Rehearsal cancelled"),
        email_lead=_(
            "This %(project)s rehearsal will not take place — please don't travel"
            " for it. Any new date will appear in your schedule."
        ) % {"project": project},
        details=tuple(_rehearsal_detail_rows(project, when, venue, focus)),
        cta_label=_("View schedule"),
    )


def _plan_window_phrase(window: Any) -> str:
    """One reader's part of the evening as a clock span ("19:00" to "21:00",
    set with the same dash the panel uses), or "from 19:00" where nobody timed
    the end. Empty when the plan has nothing to say: an evening that calls this
    seat throughout says so by saying nothing, and a line repeating the
    rehearsal's own hours is noise."""
    if not isinstance(window, dict) or not window.get("calls_me"):
        return ""
    start, end = window.get("start"), window.get("end")
    if not start:
        return ""
    if not end:
        return _("from %(start)s") % {"start": start}
    return f"{start}{_CLOCK_RANGE_DASH}{end}"


def _plan_lines(entries: Any) -> list[str]:
    """The plan as an email reads it: one line per row, "18:15 · Orff · od t. 40".
    A row without a clock flows under the one above it and simply has no hour —
    the same reading the plan itself has. The reserve rows, which close the
    plan, sit under one "If time allows" line, the divider every panel
    surface draws."""
    lines: list[str] = []
    in_reserve = False
    for entry in entries or ():
        if not isinstance(entry, dict):
            continue
        parts = (entry.get("time"), entry.get("title"), entry.get("note"))
        line = " · ".join(str(part).strip() for part in parts if part and str(part).strip())
        if not line:
            continue
        if entry.get("reserve") and not in_reserve:
            lines.append(_("If time allows:"))
            in_reserve = True
        lines.append(line)
    return lines


def _compose_rehearsal_reminder(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    project = m.get("project_name") or _("your project")
    when = display_event_time(m, "starts_at", "rehearsal_date")
    venue = m.get("location")
    focus = m.get("focus")
    window = m.get("my_window")
    window_phrase = _plan_window_phrase(window)
    body = _facts(project, venue)
    if focus:
        body = _("%(facts)s. Focus: %(focus)s.") % {"facts": body, "focus": focus} if body \
            else _("Focus: %(focus)s.") % {"focus": focus}
    # The one line that is this reader's alone, and the reason the reminder is
    # the only rehearsal message carrying a window at all: it is addressed to
    # one person, where an announcement is addressed to a cast.
    if window_phrase:
        own = _("Your part: %(window)s.") % {"window": window_phrase}
        body = f"{body.rstrip('.')}. {own}" if body else own
    details = _rehearsal_detail_rows(project, when, venue, focus, display_event_end(m))
    # A row label of its own, never the invitation's "Your part": that one names
    # the voice somebody sings, and this one names the hours they are needed.
    if window_phrase:
        details.append(_row(pgettext("rehearsal plan", "Your part"), window_phrase))
    elif isinstance(window, dict) and window.get("calls_me") is False:
        # Decision 8: the plan leaving a voice out does not release it. Silence
        # here would read as "you are not needed", which is the one thing it
        # does not mean.
        details.append(_row(
            pgettext("rehearsal plan", "Your part"),
            _("The plan doesn't call your voice — you're still expected."),
        ))
    plan_lines = _plan_lines(m.get("plan"))
    if plan_lines:
        details.append(_row(_("Plan"), "\n".join(plan_lines)))
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=(
            _("Rehearsal %(when)s") % {"when": when}
            if when
            else _("Your rehearsal is coming up")
        ),
        body=body or project,
        # Decision 10: the reminder deep-links to the evening's own page. It is
        # the only surface that states which part of the plan is this reader's,
        # and the reminder is the message that made them ask.
        url_path=_rehearsal_page_url(ctx),
        tag=f"rehearsal-reminder:{m.get('rehearsal_id') or ''}",
        actions=(_open_action(),),
        subject=(
            _("Rehearsal reminder — %(project)s, %(when)s")
            % {"project": project, "when": when}
            if when
            else _("Rehearsal reminder — %(project)s") % {"project": project}
        ),
        eyebrow=_("Reminder"),
        email_lead=_(
            "A quick reminder about your next %(project)s rehearsal. The details are"
            " below — see you at the stands."
        ) % {"project": project},
        details=tuple(details),
        cta_label=_("Open the rehearsal"),
    )


def _delegation_scope_rows(m: Mapping[str, Any]) -> list[DetailRow]:
    """What the delegation actually opens, one row per granted scope.

    A scope that was NOT granted contributes nothing. The row IS the power —
    there is no greyed-out version of a door that is locked, and listing the
    refusals would bury the two or three things this person can now do.
    """
    rows: list[DetailRow] = []
    if m.get("can_see_leader_marks"):
        rows.append(_row(
            _("Score markings"),
            _("The cues the conductor wrote for whoever runs the rehearsal"),
        ))
    if m.get("can_take_roll_call"):
        rows.append(_row(
            _("Attendance"),
            _("You can take the roll call at this project's rehearsals"),
        ))
    if m.get("can_open_materials"):
        rows.append(_row(
            _("Materials"),
            _("The scores and programme, even if you are not singing in it"),
        ))
    if m.get("can_mark_for_choir"):
        rows.append(_row(
            _("Markings for the choir"),
            _("What you write on the choir's layer, every singer sees"),
        ))
    if m.get("can_manage_led_rehearsals"):
        rows.append(_row(
            _("Rehearsal plan"),
            _("You plan the rehearsals you lead and send the plan to the singers. "
              "The plan editor shows you the project's programme."),
        ))
    return rows


def _compose_rehearsal_delegated(ctx: MessageContext) -> MessageContent:
    """Somebody has been made the leader of a project.

    Composed as an APPOINTMENT rather than a status change, because that is
    what it is: the reader has to know which of the three doors was opened,
    until when, and who decided. The in-app briefing modal states the same
    three facts — this is the copy that has to survive reaching them by e-mail
    on a train.
    """
    m = ctx.metadata
    project = m.get("project_name") or _("a project")
    granted_by = m.get("granted_by_name")
    until = m.get("expires_at_display")

    details: list[DetailRow] = [_row(_("Project"), project)]
    if granted_by:
        details.append(_row(_("Appointed by"), granted_by))
    details.extend(_delegation_scope_rows(m))
    details.append(_row(
        _("Until"),
        until if until else _("the project closes"),
    ))
    if m.get("note"):
        details.append(_row(_("Note"), m["note"]))

    sentence = (
        _("%(who)s has made you the assistant conductor on %(project)s.")
        % {"who": granted_by, "project": project}
        if granted_by
        else _("You are now the assistant conductor on %(project)s.")
        % {"project": project}
    )
    # The push carries the note after the sentence: it is what the conductor
    # wrote to this reader. The e-mail keeps it as a detail row.
    note = _quoted(m.get("note"))
    # The next evening this leader runs, at the leader's address, when there is
    # one yet; a grant made weeks ahead has none, and the calendar answers.
    next_rehearsal = m.get("next_rehearsal")
    next_id = next_rehearsal.get("rehearsal_id") if isinstance(next_rehearsal, dict) else None
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=_("You assist the conductor — %(project)s") % {"project": project},
        body=f"{sentence} {note}" if note else sentence,
        url_path=_evening_url(m.get("project_id"), next_id, as_manager=False),
        tag=f"rehearsal-delegated:{m.get('project_id') or ''}",
        actions=(_open_action(),),
        subject=_("You are the assistant conductor on %(project)s") % {"project": project},
        eyebrow=_("Assistant conductor"),
        email_lead=_(
            "%(body)s Here is what that opens for you — and what it does not: you"
            " are not a manager of this project, so the cast and the excusal"
            " requests stay with them."
        ) % {"body": sentence},
        details=tuple(details),
        cta_label=_("Open the evening") if next_id else _("Open the schedule"),
    )


def _compose_rehearsal_delegation_ended(ctx: MessageContext) -> MessageContent:
    """The appointment has been taken back.

    Deliberately plain and deliberately not an alarm: somebody's plans changed,
    which is ordinary. The one thing it must do is arrive, because the failure
    it prevents is an assistant turning up to run an evening they no longer can.
    """
    m = ctx.metadata
    project = m.get("project_name") or _("a project")
    revoked_by = m.get("revoked_by_name")

    details: list[DetailRow] = [_row(_("Project"), project)]
    if revoked_by:
        details.append(_row(_("Changed by"), revoked_by))

    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=_("No longer assisting — %(project)s") % {"project": project},
        body=_(
            "You are no longer the assistant conductor on %(project)s. Your own"
            " pencil marks stay where they are."
        ) % {"project": project},
        url_path=_CALENDAR_URL,
        tag=f"rehearsal-delegation-ended:{m.get('project_id') or ''}",
        actions=(_open_action(),),
        subject=_("Your appointment on %(project)s has ended") % {"project": project},
        eyebrow=_("Assistant conductor"),
        # A revocation, not a handover: nobody else need be assisting, and the
        # role may have opened only some of its doors.
        email_lead=_(
            "What the role opened for you on %(project)s has closed again; your"
            " own markings on the music are untouched."
        ) % {"project": project},
        details=tuple(details),
        cta_label=_("Open the schedule"),
    )


def _section_list(codes: Iterable[Any]) -> str:
    """'sopranos, altos' from ('S', 'A') — `core.voice_labels.section_names_label`,
    composed here in the reader's language, never frozen in the writer's."""
    return section_names_label(str(code) for code in codes)


def _compose_rehearsal_lead_assigned(ctx: MessageContext) -> MessageContent:
    """One evening has been handed to the reader to run.

    The date is the message: the reader already assists on the project and was
    told what that opens when they were appointed, so nothing about scopes is
    repeated here. For a sectional the sections open the body — "Sekcyjna:
    soprany, alty" — because that is the one fact that changes what they
    prepare; in the title they would be the part a lock screen cuts off.
    """
    m = ctx.metadata
    project = m.get("project_name") or _("a project")
    when = display_event_time(m, "starts_at")
    venue = m.get("location")
    focus = m.get("focus")
    codes = [str(code) for code in m.get("sections") or ()]
    sections = _section_list(codes)

    if when:
        title = _("You lead the rehearsal on %(when)s") % {"when": when}
    else:
        title = _("A rehearsal has been handed to you")

    details = _rehearsal_detail_rows(project, when, venue, focus, display_event_end(m))
    if sections:
        details.insert(1, _row(_("Sections"), sections))

    rehearsal_id = m.get("rehearsal_id")
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=title,
        body=_facts(sectional_call_label(codes) if codes else "", project, venue) or project,
        url_path=_evening_url(m.get("project_id"), rehearsal_id, as_manager=False),
        # Keyed on the evening, not the project: a reassignment of the same
        # rehearsal replaces the earlier push instead of stacking beside it.
        tag=f"rehearsal-lead:{rehearsal_id or ''}",
        actions=(_open_action(),),
        subject=(
            _("You lead the rehearsal — %(project)s, %(when)s")
            % {"project": project, "when": when}
            if when
            else _("You lead a rehearsal — %(project)s") % {"project": project}
        ),
        eyebrow=_("Assistant conductor"),
        email_lead=_(
            "The conductor has put you in front of the choir for this rehearsal of"
            " %(project)s. The roll call and everything your appointment on the"
            " project opens are on the evening's card."
        ) % {"project": project},
        details=tuple(details),
        cta_label=_("Open the evening"),
    )


def _compose_rehearsal_debrief_posted(ctx: MessageContext) -> MessageContent:
    """The evening has been handed back in writing, for the managers.

    The author is the title — a manager triaging the bell decides by whose
    account this is — and the excerpt is the body: enough of the text to know
    whether to open the evening's page, at whose foot the whole of it is read.
    """
    m = ctx.metadata
    author = m.get("author_name") or _("The assistant")
    project = m.get("project_name") or _("a project")
    when = display_event_time(m, "starts_at")
    excerpt = str(m.get("excerpt") or "").strip()
    rehearsal_id = m.get("rehearsal_id")

    title = _("%(author)s wrote up the rehearsal") % {"author": author}
    details: list[DetailRow] = [_row(_("Project"), project)]
    if when:
        details.append(_row(_("Rehearsal"), when))
    details.append(_row(_("Written by"), author))
    if excerpt:
        details.append(_row(_("Debrief"), excerpt))

    url_path = _rehearsal_page_url(ctx)
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=title,
        body=excerpt or _facts(project, when) or project,
        url_path=url_path,
        # Keyed on the evening: a rewrite replaces the earlier push rather
        # than stacking a second report of the same rehearsal.
        tag=f"rehearsal-debrief:{rehearsal_id or ''}",
        actions=(_open_action(url_path),),
        subject=(
            _("Debrief — %(project)s, %(when)s") % {"project": project, "when": when}
            if when
            else _("Debrief — %(project)s") % {"project": project}
        ),
        eyebrow=_("After the rehearsal"),
        email_lead=_(
            "%(author)s has written up the rehearsal of %(project)s. The whole"
            " text is on the evening's card."
        ) % {"author": author, "project": project},
        details=tuple(details),
        cta_label=_("Open the evening"),
    )


def _compose_piece_casting_assigned(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    piece = m.get("piece_title") or _("a new piece")
    voice = _voice_line_label(m.get("voice_line"), _voice_scope(m))
    project = m.get("project_name")
    when = display_event_time(m, "starts_at")
    score_url = _materials_url(ctx)
    actions = (
        _open_action(score_url),
        PushAction(action="schedule", title=_("Schedule"), url=_CALENDAR_URL),
    )
    title = (
        _("You're singing %(voice)s — %(piece)s") % {"voice": voice, "piece": piece}
        if voice
        else _("New part for you — %(piece)s") % {"piece": piece}
    )
    # The title already names the part; the body adds the programme it belongs to
    # and what to do next.
    body = (
        _("%(facts)s. The score and recordings are waiting.") % {"facts": _facts(project, when)}
        if project or when
        else _("The score and recordings are waiting.")
    )
    details: list[DetailRow] = [_row(_("Piece"), piece)]
    if project:
        details.append(_row(_("Project"), project))
    if voice:
        details.append(_row(_("Voice part"), voice))
    if when:
        details.append(_row(_("When"), when))
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=title,
        body=body,
        url_path=score_url,
        tag=f"casting-assigned:{m.get('piece_id') or piece}",
        actions=actions,
        subject=(
            _("You're singing %(voice)s — %(piece)s") % {"voice": voice, "piece": piece}
            if voice
            else _("A new part for you — %(piece)s") % {"piece": piece}
        ),
        eyebrow=_("Casting"),
        email_lead=_(
            "You have a part in this one. The score and the recordings are already in"
            " your materials — the earlier you look at them, the calmer the first"
            " rehearsal will be."
        ),
        details=tuple(details),
        cta_label=_("Open the score"),
        greeting_style="dear",
    )


def _compose_piece_casting_updated(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    piece = m.get("piece_title") or _("a piece")
    score_url = _materials_url(ctx)

    if m.get("event") == "removed":
        return MessageContent(
            notification_type=ctx.notification_type,
            level=ctx.level or NotificationLevel.WARNING,
            title=_("Casting change — %(piece)s") % {"piece": piece},
            body=_("You're no longer singing this one."),
            url_path=_projects_url(ctx),
            tag=f"casting-removed:{m.get('piece_id') or piece}",
            actions=(_open_action(),),
            subject=_("Casting change — %(piece)s") % {"piece": piece},
            eyebrow=_("Casting"),
            email_lead=_(
                "You're no longer cast in %(piece)s, so there is nothing left to"
                " prepare for it. The rest of your repertoire is unchanged."
            ) % {"piece": piece},
            cta_label=_("Open dashboard"),
        )

    if _is_solo_change(m.get("changes")):
        return _compose_solo_update(ctx, piece, score_url)

    project = m.get("project_name")
    scope = _voice_scope(m)
    summary = _summarize_changes(m.get("changes"), scope=scope)
    body = summary or _("Open the score to see your part.")
    details = list(_change_rows(m.get("changes"), scope))
    if project:
        details.append(_row(_("Project"), project))
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=_("Casting update — %(piece)s") % {"piece": piece},
        body=body,
        url_path=score_url,
        tag=f"casting-updated:{m.get('piece_id') or piece}",
        actions=(_open_action(score_url),),
        subject=_("Casting update — %(piece)s") % {"piece": piece},
        eyebrow=_("Casting"),
        email_lead=_(
            "Your part in %(piece)s is not what it was. Open the score and check the"
            " new line before the next rehearsal."
        ) % {"piece": piece},
        details=tuple(details),
        cta_label=_("Open the score"),
    )


def _compose_solo_update(ctx: MessageContext, piece: str, score_url: str) -> MessageContent:
    """The reader's solos on one piece changed. What moved leads; the solos they
    hold now follow, beside their choir part — a solo is added to that part and
    the message must not read as if the part itself had moved."""
    m = ctx.metadata
    project = m.get("project_name")
    summary = _summarize_changes(m.get("changes"))
    solos = [
        _solo_display(duty)
        for duty in (m.get("solo_assignments") or ())
        if isinstance(duty, Mapping)
    ]
    details = list(_change_rows(m.get("changes")))
    details.append(_row(_("Your solos"), ", ".join(solos) if solos else _("none")))
    choir_line = _voice_line_label(m.get("choir_voice_line"), _voice_scope(m))
    if choir_line:
        details.append(_row(_("Your part"), choir_line))
    if project:
        details.append(_row(_("Project"), project))
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=_("Solo update — %(piece)s") % {"piece": piece},
        body=summary or _("Open the score to see your solos."),
        url_path=score_url,
        tag=f"casting-solos:{m.get('piece_id') or piece}",
        actions=(_open_action(score_url),),
        subject=_("Solo update — %(piece)s") % {"piece": piece},
        eyebrow=_("Casting"),
        email_lead=(
            _(
                "The solos you sing in %(piece)s have changed. Open the score and find"
                " the passages before the next rehearsal."
            ) % {"piece": piece}
            if solos
            else _(
                "You no longer have a solo in %(piece)s. Anything else you sing in it"
                " stays as it was."
            ) % {"piece": piece}
        ),
        details=tuple(details),
        cta_label=_("Open the score"),
    )


def _compose_material_uploaded(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    piece = m.get("piece_title") or m.get("project_name") or _("your repertoire")
    composer = m.get("composer_name")
    kind = m.get("material_kind")
    score_url = _materials_url(ctx)

    if kind == "recording":
        title = _("New recording — %(piece)s") % {"piece": piece}
        lead = _(
            "A new recording for %(piece)s is in your materials — a good way to get"
            " the piece into your ear before the next rehearsal."
        ) % {"piece": piece}
    elif kind == "score":
        title = _("New sheet music — %(piece)s") % {"piece": piece}
        lead = _(
            "Fresh sheet music for %(piece)s is in your materials. Do have a look"
            " before you next sing it."
        ) % {"piece": piece}
    else:
        title = _("Fresh material — %(piece)s") % {"piece": piece}
        lead = _(
            "New material for %(piece)s has landed in your library."
        ) % {"piece": piece}

    details: list[DetailRow] = [_row(_("Piece"), piece)]
    if composer:
        details.append(_row(_("Composer"), composer))

    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=title,
        body=(
            _("%(composer)s — open it in your materials.") % {"composer": composer}
            if composer
            else _("Open it in your materials.")
        ),
        url_path=score_url,
        tag=f"material-uploaded:{m.get('piece_id') or m.get('material_id') or piece}",
        actions=(_open_action(score_url),),
        subject=_("New material — %(piece)s") % {"piece": piece},
        eyebrow=_("Library"),
        email_lead=lead,
        details=tuple(details),
        cta_label=_("Open the library"),
    )


# More pieces than this are summed up in one "and N more" row: the e-mail is a
# pointer to the scores, not a second table of contents.
_MARKED_PIECES_LISTED = 8


def _one_line(value: str) -> str:
    """Free text made safe for a mail header: a line break there kills the send."""
    return " ".join(value.split())


def _compose_score_marks_shared(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    project = m.get("project_name") or _("your concert")
    pieces = [p for p in (m.get("pieces") or []) if isinstance(p, dict) and p.get("title")]
    project_id = m.get("project_id")
    only = pieces[0] if len(pieces) == 1 else None

    if only is not None:
        title = _("New marks in the score: %(piece)s") % {"piece": only["title"]}
        body = _("Read them before the next rehearsal.")
        lead = _(
            "There are new marks for the choir in %(piece)s. Read them before the"
            " next rehearsal."
        ) % {"piece": only["title"]}
        url = (
            f"/panel/materials/{project_id}/{only['piece_id']}"
            if project_id and only.get("piece_id")
            else "/panel/materials"
        )
        cta = _("Open the score")
    else:
        count = len(pieces)
        title = (
            ngettext(
                "New marks in %(count)d piece",
                "New marks in %(count)d pieces",
                count,
            ) % {"count": count}
            if count
            else _("New marks in the scores")
        )
        body = (
            _truncate(", ".join(str(p["title"]) for p in pieces), 120)
            or _("Read them before the next rehearsal.")
        )
        lead = _(
            "There are new marks for the choir in the pieces below. Read them"
            " before the next rehearsal."
        )
        url = "/panel/materials"
        cta = _("Open the library")

    details: list[DetailRow] = [
        _row(_event_moment_label(m.get("event_kind")), project),
    ]
    for piece in pieces[:_MARKED_PIECES_LISTED]:
        composer = piece.get("composer_name")
        details.append(
            _row(_("Piece"), f"{piece['title']} — {composer}" if composer else piece["title"]),
        )
    if len(pieces) > _MARKED_PIECES_LISTED:
        rest = len(pieces) - _MARKED_PIECES_LISTED
        details.append(_row(
            _("Piece"),
            ngettext("and %(count)d more", "and %(count)d more", rest) % {"count": rest},
        ))

    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=title,
        body=body,
        url_path=url,
        # One per project on the lock screen: a second press replaces the first.
        tag=f"score-marks:{project_id or project}",
        actions=(_open_action(url),),
        subject=_("New marks in the scores — %(project)s") % {"project": _one_line(project)},
        eyebrow=_("Scores"),
        email_lead=lead,
        details=tuple(details),
        cta_label=cta,
    )


def _compose_contract_issued(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    project = m.get("project_name") or _("your engagement")
    contracts_url = _contracts_url(ctx)
    return MessageContent(
        notification_type=ctx.notification_type,
        level=NotificationLevel.WARNING,
        title=_("Your contract is ready — %(project)s") % {"project": project},
        body=_("Read it through and sign it in the panel."),
        url_path=contracts_url,
        tag=f"contract-issued:{m.get('contract_id') or m.get('project_id') or ''}",
        actions=(_open_action(contracts_url),),
        subject=_("Contract ready to sign — %(project)s") % {"project": project},
        eyebrow=_("Contract"),
        email_lead=_(
            "Your contract for %(project)s is ready. Please read it through and sign"
            " it in the panel — your place is confirmed once it is signed."
        ) % {"project": project},
        details=(_row(_("Project"), project),),
        cta_label=_("Review the contract"),
        greeting_style="dear",
    )


def _span_rows(metadata: Mapping[str, Any], when: str) -> list[DetailRow]:
    """
    How an absence states the ground it covers.

    One evening names the rehearsal. A span names both edges and how many
    rehearsals fell between them — the count is what the reader acts on, and it
    is never the number of days, because most days hold no rehearsal at all.
    """
    count = metadata.get("rehearsal_count")
    if not isinstance(count, int) or count < 2:
        return [_row(_("Rehearsal"), when)] if when else []

    until = display_event_end(metadata)
    rows = [_row(_("From"), when)] if when else []
    if until:
        rows.append(_row(_("Until"), until))
    rows.append(_row(_("Rehearsals covered"), count))
    return rows


def _is_span(metadata: Mapping[str, Any]) -> bool:
    count = metadata.get("rehearsal_count")
    return isinstance(count, int) and count > 1


def _excusal_verdict(metadata: Mapping[str, Any], project: Any, *, granted: bool) -> str:
    """The manager's answer to "I won't be there", as the push title and the
    subject alike.

    One verb for both answers, the bell's: the singer is excused from the
    rehearsal, or cannot be. The singer reported an absence rather than asking,
    so "approved" answers a request nobody made, and "unexcused" would judge an
    absence that has not happened and that the answer is asking them to avoid.
    Polish names the rehearsal in the title because "zwolnić" alone reads as
    dismissal.
    """
    span = _is_span(metadata)
    if granted:
        template = (
            _("You're excused from the rehearsals — %(project)s")
            if span
            else _("You're excused from the rehearsal — %(project)s")
        )
    else:
        template = (
            _("We can't excuse you from the rehearsals — %(project)s")
            if span
            else _("We can't excuse you from the rehearsal — %(project)s")
        )
    return template % {"project": project}


def _compose_absence_requested(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    artist = m.get("artist_name") or _("A singer")
    project = m.get("project_name") or _("a project")
    when = display_event_time(m, "rehearsal_date")
    note = m.get("excuse_note")
    absences_url = _absence_request_url(ctx, m.get("project_id"))
    details: list[DetailRow] = [_row(_("Singer"), artist), _row(_("Project"), project)]
    details.extend(_span_rows(m, when))
    if note:
        details.append(_row(_("Note"), note))
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=_("Absence request — %(artist)s") % {"artist": artist},
        # The singer's own note closes the line: it is what the manager decides on.
        body=_facts(project, when, _quoted(note)) or project,
        url_path=absences_url,
        # Per singer as well as per evening: a second singer's request for the
        # same rehearsal must not replace the first one in the tray.
        tag=f"absence-requested:{m.get('rehearsal_id') or ''}:{m.get('artist_id') or artist}",
        actions=(_absences_action(absences_url),),
        subject=_("Absence request — %(artist)s") % {"artist": artist},
        eyebrow=_("Attendance"),
        # Worded as the fold's e-mail is: an absence is accepted on the list, and
        # there is nothing to decline it with.
        email_lead=(
            _(
                "%(artist)s is asking to be excused from a run of rehearsals. The"
                " dates are below; you can accept the request on the absence list."
            )
            if _is_span(m)
            else _(
                "%(artist)s is asking to be excused from a rehearsal. The request is"
                " below; you can accept it on the absence list."
            )
        ) % {"artist": artist},
        details=tuple(details),
        cta_label=(
            _("See absences") if _opens_absence_list(absences_url) else _("Open the rehearsal")
        ),
    )


def _compose_absence_approved(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    project = m.get("project_name") or _("your project")
    when = display_event_time(m, "rehearsal_date")
    details: list[DetailRow] = [_row(_("Project"), project)]
    details.extend(_span_rows(m, when))
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=_excusal_verdict(m, project, granted=True),
        body=(
            _("Rehearsal %(when)s — you're not expected.") % {"when": when}
            if when and not _is_span(m)
            else _("You're not expected at these rehearsals.")
            if _is_span(m)
            else _("You're not expected at this rehearsal.")
        ),
        url_path=_CALENDAR_URL,
        tag=f"absence-approved:{m.get('rehearsal_id') or ''}",
        actions=(_open_action(),),
        subject=_excusal_verdict(m, project, granted=True),
        eyebrow=_("Attendance"),
        email_lead=_(
            "Your absence is recorded and there is nothing else you need to do."
            " Thank you for the early warning — it makes planning the rehearsal"
            " much easier."
        ),
        details=tuple(details),
        cta_label=_("View schedule"),
    )


def _compose_absence_rejected(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    project = m.get("project_name") or _("your project")
    when = display_event_time(m, "rehearsal_date")
    details: list[DetailRow] = [_row(_("Project"), project)]
    details.extend(_span_rows(m, when))
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level or NotificationLevel.WARNING,
        title=_excusal_verdict(m, project, granted=False),
        body=(
            _("We're counting on you at the rehearsal %(when)s.") % {"when": when}
            if when and not _is_span(m)
            else _("We're counting on you at these rehearsals.")
            if _is_span(m)
            else _("We're counting on you at this rehearsal.")
        ),
        url_path=_CALENDAR_URL,
        tag=f"absence-rejected:{m.get('rehearsal_id') or ''}",
        actions=(_open_action(),),
        subject=_excusal_verdict(m, project, granted=False),
        eyebrow=_("Attendance"),
        email_lead=_(
            "We weren't able to excuse you this time, so you are still expected at"
            " the rehearsal below. If that is genuinely impossible, write to us."
        ),
        details=tuple(details),
        cta_label=_("View schedule"),
    )


def _compose_participation_response(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    artist = m.get("artist_name") or _("A singer")
    project = m.get("project_name") or _("a project")
    phrase = _participation_phrase(m.get("status"), m.get("previous_status"))
    when = display_event_time(m)
    # The person and their answer are the scanning line; the body says which
    # event it is about: its kind and date first, then the project.
    headline = _("%(artist)s %(phrase)s") % {"artist": artist, "phrase": phrase}
    event = (
        _("%(event)s — %(when)s") % {"event": _event_moment_label(m.get("event_kind")), "when": when}
        if when
        else ""
    )
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=headline,
        body=_facts(event, project) or str(project),
        url_path=_projects_url(ctx),
        tag=f"participation:{m.get('project_id') or ''}:{m.get('artist_id') or artist}",
        actions=(_open_action(),),
        subject=_("%(headline)s — %(project)s") % {"headline": headline, "project": project},
        eyebrow=_("RSVP"),
        email_lead=_("%(headline)s.") % {"headline": headline},
        details=(_row(_("Singer"), artist), _row(_("Project"), project)),
        cta_label=_("Review the roster"),
    )


def _compose_attendance_submitted(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    artist = m.get("artist_name") or _("A singer")
    project = m.get("project_name") or _("a project")
    when = display_event_time(m, "rehearsal_date")
    headline = _("%(artist)s %(phrase)s") % {"artist": artist, "phrase": _attendance_phrase(m)}
    rehearsals_url = _attendance_report_url(ctx)
    details: list[DetailRow] = [_row(_("Singer"), artist), _row(_("Project"), project)]
    if when:
        details.append(_row(_("Rehearsal"), when))
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=headline,
        # Named as the rehearsal it is, so the date does not read as the project's.
        body=_facts(_("Rehearsal — %(when)s") % {"when": when} if when else "", project)
        or project,
        url_path=rehearsals_url,
        tag=f"attendance:{m.get('rehearsal_id') or ''}:{m.get('artist_id') or artist}",
        actions=(_open_action(rehearsals_url),),
        subject=_("%(headline)s — %(project)s") % {"headline": headline, "project": project},
        eyebrow=_("Attendance"),
        email_lead=_("%(headline)s.") % {"headline": headline},
        details=tuple(details),
        cta_label=_("Open the rehearsal"),
    )


def _fold_evening_row(item: Mapping[str, Any], *, with_project: bool) -> DetailRow:
    """One evening of a folded report in the e-mail: its moment as the label, then
    what the singer said about it and the note they wrote.

    Nouns, not the push's verb phrases: a row stands without the name in front of
    it, and a Polish noun carries no grammatical gender either.
    """
    if item.get("notification_type") == NotificationType.ABSENCE_REQUESTED:
        status = _("Absence request")
    elif item.get("status") == "LATE":
        minutes = item.get("minutes_late")
        status = (
            pgettext("attendance report", "Late by about %(minutes)d min")
            % {"minutes": int(minutes)}
            if minutes
            else pgettext("attendance report", "Late")
        )
    else:
        status = pgettext("attendance report", "Attending")
    project = item.get("project_name") if with_project else ""
    return _row(
        display_event_time(item, "rehearsal_date") or _("Rehearsal"),
        _facts(status, project, _quoted(item.get("excuse_note"))),
    )


def _compose_attendance_fold(ctx: MessageContext) -> MessageContent:
    """One push and one e-mail for a singer's burst of attendance reports (see
    push_fold).

    The items arrive one per rehearsal, each at its latest status, in rehearsal
    order. An absence leads, because it is the one thing in the burst the
    conductor may have to act on. The push counts the reports around it; the
    e-mail lists every evening, since it is read at a desk rather than glanced at.

    The Polish copy keeps to the present and future tense ("będzie", "spóźni
    się"): a name does not tell the grammatical gender a past tense would need.
    """
    m = ctx.metadata
    items = [item for item in m.get(FOLD_ITEMS_KEY) or () if isinstance(item, dict)]
    artist = m.get("artist_name") or _("A singer")
    absences = [
        item for item in items
        if item.get("notification_type") == NotificationType.ABSENCE_REQUESTED
    ]
    attending = [
        item for item in items
        if item.get("notification_type") != NotificationType.ABSENCE_REQUESTED
    ]
    late_count = sum(1 for item in attending if item.get("status") == "LATE")
    late = (
        ngettext(
            "late for %(count)d of them", "late for %(count)d of them", late_count,
        ) % {"count": late_count}
        if late_count else ""
    )
    projects = list(dict.fromkeys(
        str(item["project_name"]) for item in items if item.get("project_name")
    ))

    if absences:
        title = (
            _("Absence request — %(artist)s") % {"artist": artist}
            if len(absences) == 1
            else ngettext(
                "%(count)d absence request — %(artist)s",
                "%(count)d absence requests — %(artist)s",
                len(absences),
            ) % {"count": len(absences), "artist": artist}
        )
        when = (
            display_event_time(absences[0], "rehearsal_date")
            if len(absences) == 1
            else ", ".join(
                short_event_date(moment)
                for moment in (event_start(item) for item in absences)
                if moment is not None
            )
        )
        others = (
            ngettext(
                "will be at %(count)d other rehearsal",
                "will be at %(count)d other rehearsals",
                len(attending),
            ) % {"count": len(attending)}
            if attending else ""
        )
        body = _facts(when, others, late)
    else:
        title = ngettext(
            "%(artist)s will be at %(count)d rehearsal",
            "%(artist)s will be at %(count)d rehearsals",
            len(attending),
        ) % {"artist": artist, "count": len(attending)}
        moments =[moment for moment in (event_start(item) for item in items) if moment]
        span = short_date_span(moments[0], moments[-1]) if moments else ""
        body = _facts(", ".join(projects), span, late)

    ids = [str(nid) for nid in m.get(NOTIFICATION_IDS_KEY) or ()]
    # A burst holding an absence lands where a lone absence request does, on its
    # first absence's project; a burst of attendance alone, or a reader without
    # the hub, opens on the first evening it lists, as a lone report would.
    first = items[0] if items else m
    target_url = (
        _absence_request_url(ctx, absences[0].get("project_id"), first)
        if absences
        else _attendance_report_url(ctx, first)
    )

    details: list[DetailRow] = [_row(_("Singer"), artist)]
    if len(projects) == 1:
        details.append(_row(_("Project"), projects[0]))
    details.extend(_fold_evening_row(item, with_project=len(projects) > 1) for item in items)

    if absences:
        subject = title
        lead = ngettext(
            "%(artist)s is asking to be excused from %(count)d rehearsal. The"
            " report is below; you can accept it on the absence list.",
            "%(artist)s is asking to be excused from %(count)d rehearsals. The"
            " reports are below; you can accept each on the absence list.",
            len(absences),
        ) % {"artist": artist, "count": len(absences)}
    else:
        subject = (
            _("%(headline)s — %(project)s") % {"headline": title, "project": projects[0]}
            if len(projects) == 1
            else title
        )
        lead = _("Each evening is listed below with the answer given for it.")

    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=title,
        body=body,
        url_path=target_url,
        # One tray entry per window: a later burst from the same singer is news
        # of its own and must not silently replace this one.
        tag=f"attendance-fold:{m.get('artist_id') or artist}:{ids[0] if ids else ''}",
        actions=(_absences_action(target_url) if absences else _open_action(target_url),),
        subject=subject,
        eyebrow=_("Attendance"),
        email_lead=lead,
        details=tuple(details),
        cta_label=(
            _("See absences") if _opens_absence_list(target_url) else _("Open the rehearsal")
        ),
    )


def _waiting_phrase(hours: int) -> str:
    """How long the queue has been sitting, in the unit a reader would use.

    Under two days a conductor thinks in hours ("since this morning"); past that
    only the number of days carries any meaning, and "51 hours" reads as a machine
    talking. Both forms are plural-correct — Polish alone needs three.
    """
    if hours < 48:
        return ngettext(
            "waiting %(count)d hour", "waiting %(count)d hours", max(hours, 1)
        ) % {"count": max(hours, 1)}
    days = hours // 24
    return ngettext("waiting %(count)d day", "waiting %(count)d days", days) % {
        "count": days
    }


def _compose_announcement_pending(ctx: MessageContext) -> MessageContent:
    """The announcement queue has been sitting; the cast has not been notified.

    The changes themselves are already live: on an active project a write reaches
    the app at once, and only the message about it waits. The copy says exactly
    that and never that the cast "doesn't know": that reads as an emergency,
    and makes discarding the queue sound like hiding the change.

    Addressed to the managers, and the only project notification raised by the
    clock rather than by an edit. Its whole job is to be answerable in one tap, so
    the deep-link opens the review sheet itself rather than the project — a nudge
    that lands the reader somewhere they still have to go looking is the same
    silence with extra steps.
    """
    m = ctx.metadata
    project = m.get("project_name") or _("a project")
    changes = int(m.get("change_count") or 0)
    listeners = int(m.get("recipient_count") or 0)
    waiting = _waiting_phrase(int(m.get("waiting_hours") or 0))
    # Straight to the sheet. `?announce=1` is the hub's own contract for opening it.
    review_url = f"/panel/projects/{m.get('project_id') or ''}?announce=1"

    changes_phrase = ngettext(
        "%(count)d change", "%(count)d changes", changes
    ) % {"count": changes}
    details: list[DetailRow] = [
        _row(_("Project"), project),
        _row(_("Waiting to be sent"), changes_phrase),
    ]
    if listeners:
        details.append(_row(
            _("Not yet notified"),  # paired with a count: "Not yet notified: 12 people"
            ngettext("%(count)d person", "%(count)d people", listeners)
            % {"count": listeners},
        ))

    # The situation leads, the project follows: a manager scanning a lock screen
    # needs to know it is the queue speaking before they read which concert it
    # is about. The count is the subject, so the body's "them" has something to
    # point at.
    title = (
        ngettext(
            "%(count)d change waiting to be sent — %(project)s",
            "%(count)d changes waiting to be sent — %(project)s",
            changes,
        ) % {"count": changes, "project": project}
        if changes
        else _("Changes waiting to be announced — %(project)s") % {"project": project}
    )
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=title,
        body=_facts(_("The cast hasn't been notified yet"), waiting),
        url_path=review_url,
        # Per project, so a second nudge about the same queue replaces the first
        # rather than stacking beside it.
        tag=f"announcement-pending:{m.get('project_id') or project}",
        actions=(_open_action(review_url),),
        subject=_("Changes waiting to be announced — %(project)s") % {"project": project},
        eyebrow=_("Announcement queue"),
        email_lead=_(
            "%(project)s has changes the cast can already see in the app but has"
            " not been notified about. Nothing goes out until you send it — review"
            " what is waiting, add a word of your own if it helps, and press send."
            " If it is not worth announcing, discard it: the changes stay in the"
            " app, only the notification is dropped, and these reminders stop."
        ) % {"project": project},
        details=tuple(details),
        cta_label=_("Review what's waiting"),
    )


#: The desk's reviewer entrance. Stage D owns the route tree (`/panel/redakcja/*`);
#: this is the address the nudge promises, so the two must agree.
_COPY_DESK_REVIEW_URL = "/panel/redakcja/przeglad"

def _locale_names(codes: Iterable[str]) -> str:
    """Bare locale codes rendered in the reader's language, in the site's order.

    The map is built per call, not at module scope: `_` here is eager gettext,
    so a dict literal beside it would be translated once at import into whatever
    language happened to be active and then handed to every reader.
    """
    names = {"pl": _("Polish"), "en": _("English"), "fr": _("French")}
    present = set(codes)
    return ", ".join(
        str(names.get(code, code)) for code in ("pl", "en", "fr") if code in present
    )


def _compose_site_copy_proposed(ctx: MessageContext) -> MessageContent:
    """One editor has finished a sitting at the copy desk.

    Addressed to whoever reviews and commits, and composed as a digest rather
    than one message per segment: the corpus is ~500 segments and a single
    concert page is dozens of them, while the reader's unit of action is one
    trip to the reviewer — so a message per segment would be an alert per thing
    nobody acts on individually.

    The editor's name leads. What the reader decides on opening this is whose
    judgement they are reading, and how much of it; which page comes second and
    only when there is one, because a sitting that crossed three pages is
    honestly described by the count, not by whichever page happened to be first.

    A trusted translator's changes are accepted when saved (`accepted_count`)
    and wait for nothing but `copy:apply`. They get their own line, and a
    sitting made only of them is not described as proposals to review.
    """
    m = ctx.metadata
    author = m.get("author_name") or _("an editor")
    count = int(m.get("proposal_count") or 0)
    accepted = int(m.get("accepted_count") or 0)
    raw_scopes = [s for s in (m.get("scopes") or ()) if isinstance(s, dict)]
    locales = [str(code) for code in (m.get("locales") or ())]

    changes_phrase = ngettext(
        "%(count)d change", "%(count)d changes", count
    ) % {"count": count}
    accepted_phrase = ngettext(
        "%(count)d change", "%(count)d changes", accepted
    ) % {"count": accepted}

    scope_labels = [str(s.get("label") or s.get("scope") or "") for s in raw_scopes]
    scope_labels = [label for label in scope_labels if label]
    if len(scope_labels) == 1:
        where = scope_labels[0]
    else:
        where = ngettext(
            "%(count)d page", "%(count)d pages", len(scope_labels)
        ) % {"count": len(scope_labels)}

    details: list[DetailRow] = [_row(_("Editor"), author)]
    if count or not accepted:
        details.append(_row(_("Proposed"), changes_phrase))
    if accepted:
        details.append(_row(_("Accepted on save"), accepted_phrase))
    if scope_labels:
        details.append(_row(
            ngettext("Page", "Pages", len(scope_labels)),
            # Each page with its own count, so the reader can tell one adjusted
            # word on six pages from a rewritten evening.
            " · ".join(
                f"{s.get('label') or s.get('scope')!s} ({int(s.get('count') or 0)})"
                for s in raw_scopes
                if (s.get("label") or s.get("scope"))
            ),
        ))
    if locales:
        details.append(_row(_("Languages"), _locale_names(locales)))

    accepted_only = accepted > 0 and count == 0
    if accepted_only:
        title = _("%(editor)s made %(changes)s") % {
            "editor": author, "changes": accepted_phrase,
        }
        subject = _("Copy desk: %(changes)s to publish from %(editor)s") % {
            "changes": accepted_phrase, "editor": author,
        }
        email_lead = _(
            "%(editor)s is trusted with translations, so these changes were"
            " accepted when saved and need no review: %(changes)s. Nothing has"
            " reached the site: they wait for copy:apply, and arrive as an"
            " ordinary diff for you to read before it is committed."
        ) % {"editor": author, "changes": accepted_phrase}
        cta_label = _("See what waits for publication")
    else:
        title = _("%(editor)s proposed %(changes)s") % {
            "editor": author, "changes": changes_phrase,
        }
        subject = _("Copy desk: %(changes)s from %(editor)s") % {
            "changes": changes_phrase, "editor": author,
        }
        email_lead = _(
            "%(editor)s has been through the copy desk and left %(changes)s"
            " waiting. Nothing has reached the site: proposals stay in the panel"
            " until you accept them, and an accepted one still arrives as an"
            " ordinary diff for you to read before it is committed."
        ) % {"editor": author, "changes": changes_phrase}
        if accepted:
            email_lead = f"{email_lead} " + _(
                "Accepted when saved, as translations by a trusted translator,"
                " and waiting only for copy:apply: %(changes)s."
            ) % {"changes": accepted_phrase}
        cta_label = _("Review the proposals")

    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=title,
        body=where,
        url_path=_COPY_DESK_REVIEW_URL,
        # Per editor, so a second sitting replaces the first nudge on the lock
        # screen rather than stacking beside it — there is one queue to review.
        tag=f"site-copy:{m.get('author_id') or author}",
        actions=(_open_action(_COPY_DESK_REVIEW_URL),),
        subject=subject,
        eyebrow=_("Copy desk"),
        email_lead=email_lead,
        details=tuple(details),
        cta_label=cta_label,
    )


def _compose_custom_admin_message(ctx: MessageContext) -> MessageContent:
    """Direct manager → singer message. The title names the sender and the
    subject; the push body is the message itself. What a lock screen shows is
    the reader's own system setting, not this composer's call."""
    m = ctx.metadata
    sender = m.get("sender_name") or _("the management team")
    subject = m.get("title") or _("A message for you")
    message = m.get("message") or ""

    body = str(message or subject)
    # A broadcast with no link of its own belongs on the dashboard — sending the
    # reader to their notification preferences answers a question nobody asked.
    cta_url = m.get("cta_url") or "/panel"

    actions: tuple[PushAction, ...] = (_open_action(cta_url),)
    if m.get("cta_label"):
        actions = (PushAction(action="cta", title=str(m["cta_label"]), url=cta_url), _dismiss_action())

    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level or m.get("level") or NotificationLevel.INFO,
        title=_("%(sender)s — %(subject)s") % {"sender": sender, "subject": subject},
        body=body,
        url_path=cta_url,
        tag=f"admin-message:{m.get('sender_id') or sender}",
        actions=actions,
        subject=str(subject),
        eyebrow=_("Message"),
        email_lead=str(message) or str(subject),
        cta_label=str(m.get("cta_label") or _("Open VoctManager")),
    )


def _compose_message_received(ctx: MessageContext) -> MessageContent:
    """New message in a conversation thread. The title names the sender and the
    thread; the push body is the message text (the snippet), falling back to the
    subject for a message without text. What a lock screen shows is the reader's
    own system setting, not this composer's call."""
    m = ctx.metadata
    sender = m.get("sender_name") or _("the management team")
    subject = m.get("title") or _("New message")
    snippet = m.get("snippet") or m.get("message") or ""
    thread_id = m.get("thread_id") or ""
    thread_url = f"/panel/messages/{thread_id}" if thread_id else "/panel/messages"

    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=_("%(sender)s — %(subject)s") % {"sender": sender, "subject": subject},
        body=str(snippet) or str(subject),
        url_path=thread_url,
        tag=f"message:{thread_id}",
        actions=(PushAction(action="reply", title=_("Reply"), url=thread_url),),
        subject=_("New message: %(subject)s") % {"subject": subject},
        eyebrow=_("Message"),
        email_lead=str(snippet) or str(subject),
        cta_label=_("Open the conversation"),
    )


def _compose_channel_message(ctx: MessageContext) -> MessageContent:
    """New message in a project group channel. The title is the channel (its
    project); the body is the post as a chat line, "{sender}: {text}", or only
    who posted when the post has no text."""
    m = ctx.metadata
    project = m.get("project_name") or _("your project")
    sender = m.get("sender_name") or _("someone")
    snippet = str(m.get("snippet") or "").strip()
    channel_id = m.get("channel_id") or ""
    channel_url = f"/panel/messages/channel/{channel_id}" if channel_id else "/panel/messages"

    body = (
        _("%(sender)s: %(snippet)s") % {"sender": sender, "snippet": snippet}
        if snippet
        else _("%(sender)s posted in the channel.") % {"sender": sender}
    )
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=str(project),
        body=body,
        url_path=channel_url,
        tag=f"channel:{channel_id}",
        actions=(PushAction(action="reply", title=_("Reply"), url=channel_url),),
        subject=_("New message in %(project)s") % {"project": project},
        eyebrow=_("Channel"),
        email_lead=body,
        cta_label=_("Open the channel"),
    )


def _compose_system_alert(ctx: MessageContext) -> MessageContent:
    m = ctx.metadata
    title = m.get("title") or _("A quick note")
    body = m.get("message") or _("There's something that needs your attention. Tap to learn more.")
    cta_url = m.get("cta_url") or "/panel"
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level or NotificationLevel.WARNING,
        title=str(title),
        body=str(body),
        url_path=cta_url,
        tag="system-alert",
        actions=(_open_action(cta_url),),
        subject=str(title),
        eyebrow=_("Notice"),
        email_lead=str(body),
        cta_label=str(m.get("cta_label") or _("Open VoctManager")),
    )


def _compose_default(ctx: MessageContext) -> MessageContent:
    """Fallback for any unmapped or future notification types."""
    m = ctx.metadata
    project = m.get("project_name")
    title = (
        _("Update — %(project)s") % {"project": project}
        if project
        else _("Something new for you")
    )
    body = m.get("message") or _("You have a new update in VoctManager. Tap to take a look.")
    return MessageContent(
        notification_type=ctx.notification_type,
        level=ctx.level,
        title=title,
        body=body,
        url_path="/panel",
        tag=f"voct:{ctx.notification_type}",
        actions=(_open_action(),),
        subject=title,
        eyebrow=_("Notification"),
        email_lead=body,
        cta_label=_("Open VoctManager"),
    )


_Composer = Callable[[MessageContext], MessageContent]

_COMPOSERS: dict[str, _Composer] = {
    NotificationType.PROJECT_INVITATION: _compose_project_invitation,
    NotificationType.PROJECT_UPDATED: _compose_project_updated,
    NotificationType.PROJECT_BRIEFING: _compose_project_briefing,
    NotificationType.PROJECT_CANCELLED: _compose_project_cancelled,
    NotificationType.PROJECT_REMINDER: _compose_project_reminder,
    NotificationType.REHEARSAL_SCHEDULED: _compose_rehearsal_scheduled,
    NotificationType.REHEARSAL_UPDATED: _compose_rehearsal_updated,
    NotificationType.REHEARSAL_CANCELLED: _compose_rehearsal_cancelled,
    NotificationType.REHEARSAL_REMINDER: _compose_rehearsal_reminder,
    NotificationType.REHEARSAL_DELEGATED: _compose_rehearsal_delegated,
    NotificationType.REHEARSAL_DELEGATION_ENDED: _compose_rehearsal_delegation_ended,
    NotificationType.REHEARSAL_LEAD_ASSIGNED: _compose_rehearsal_lead_assigned,
    NotificationType.REHEARSAL_DEBRIEF_POSTED: _compose_rehearsal_debrief_posted,
    NotificationType.PIECE_CASTING_ASSIGNED: _compose_piece_casting_assigned,
    NotificationType.PIECE_CASTING_UPDATED: _compose_piece_casting_updated,
    NotificationType.MATERIAL_UPLOADED: _compose_material_uploaded,
    NotificationType.SCORE_MARKS_SHARED: _compose_score_marks_shared,
    NotificationType.CONTRACT_ISSUED: _compose_contract_issued,
    NotificationType.ABSENCE_REQUESTED: _compose_absence_requested,
    NotificationType.ABSENCE_APPROVED: _compose_absence_approved,
    NotificationType.ABSENCE_REJECTED: _compose_absence_rejected,
    NotificationType.PARTICIPATION_RESPONSE: _compose_participation_response,
    NotificationType.ATTENDANCE_SUBMITTED: _compose_attendance_submitted,
    NotificationType.ANNOUNCEMENT_PENDING: _compose_announcement_pending,
    NotificationType.SITE_COPY_PROPOSED: _compose_site_copy_proposed,
    NotificationType.CUSTOM_ADMIN_MESSAGE: _compose_custom_admin_message,
    NotificationType.MESSAGE_RECEIVED: _compose_message_received,
    NotificationType.CHANNEL_MESSAGE: _compose_channel_message,
    NotificationType.SYSTEM_ALERT: _compose_system_alert,
}


class MessageContentBuilder:
    """
    Resolves the appropriate composer for a given notification type and produces
    a localized MessageContent. Must be invoked inside a translation.override()
    context — composers call gettext() at build time.
    """

    @classmethod
    def build(
        cls,
        notification_type: str,
        level: str,
        metadata: dict[str, Any],
        *,
        is_manager: bool,
    ) -> MessageContent:
        ctx = MessageContext(
            notification_type=notification_type,
            level=level or NotificationLevel.INFO,
            metadata=metadata or {},
            is_manager=is_manager,
        )
        # A folded attendance push rides on the type of the reports it gathers,
        # so it is recognised by its payload rather than by a type of its own.
        composer = (
            _compose_attendance_fold
            if notification_type in FOLD_TYPES and ctx.metadata.get(FOLD_ITEMS_KEY)
            else _COMPOSERS.get(notification_type, _compose_default)
        )
        try:
            return composer(ctx)
        except Exception as exc:
            logger.warning(
                "[MessageContentBuilder] Composer for %s failed (%s); using default.",
                notification_type, exc,
            )
            return _compose_default(ctx)
