"""
@file tests.py
@description Tests for the notification message layer and transactional email.
             Covers: channel-agnostic MessageContent composition, push projection
             parity, role-aware deep-links, and the EmailDispatcherService path
             (subject from the message layer, absolute CTA, greeting, opt-out,
             bespoke-template branch). Language is pinned to 'en' so assertions
             are deterministic regardless of compiled .mo catalogs.
@module notifications/tests
"""
import json
import re
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any, ClassVar, cast
from unittest.mock import patch
from zoneinfo import ZoneInfo

import requests
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.exceptions import ImproperlyConfigured
from django.core.mail import EmailMultiAlternatives
from django.template.loader import render_to_string
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone, translation
from pydantic import ValidationError
from pywebpush import WebPushException
from rest_framework.test import APITestCase

from core.constants import AppRole
from core.models import UserProfile
from outreach.models import (
    ConcertNoticeSubscription,
    NoticeConsentEventKind,
    NoticeStatus,
)
from outreach.services import NoticeListService

from .delivery import PREFERENCE_GROUPS, default_channel_preferences
from .email_service import EmailDispatcherService, EmailType
from .message_content import (
    _COMPOSERS,
    NOTIFICATION_IDS_KEY,
    MessageContent,
    MessageContentBuilder,
    PushPayload,
)
from .models import (
    DeviceType,
    Notification,
    NotificationLevel,
    NotificationPreference,
    NotificationType,
    PushDevice,
)
from .push_service import PushDispatcherService, PushTransportUnavailable

User = get_user_model()

_RICH_META = {
    "project_name": "Requiem", "piece_title": "Lacrimosa", "artist_name": "Ada",
    "inviter_name": "Krystian", "date_range": "19-21 June", "location": "St Anne's",
    "voice_line": "Soprano I", "rehearsal_date": "Thu 19 Jun, 19:00",
    "starts_at": "Thu 19 Jun, 19:00", "action_details": "confirmed", "changes": ["a", "b"],
    "message": "Hello", "title": "Subject", "sender_name": "Krystian", "snippet": "snip",
    "project_id": "p1", "rehearsal_id": "r1", "piece_id": "pc1", "thread_id": "t1",
    "channel_id": "c1", "artist_id": "x", "sender_id": "s1", "participation_id": "pa1",
}


class MessageContentCompositionTests(SimpleTestCase):
    """No DB: pure composition + projection behaviour."""

    def test_every_type_composes_complete_content(self) -> None:
        with translation.override("en"):
            for ntype in _COMPOSERS:
                for is_manager in (True, False):
                    c = MessageContentBuilder.build(ntype, NotificationLevel.INFO, _RICH_META, is_manager=is_manager)
                    self.assertIsInstance(c, MessageContent)
                    self.assertTrue(c.title.strip(), f"{ntype}: empty title")
                    self.assertTrue(c.body.strip(), f"{ntype}: empty body")
                    self.assertTrue(c.subject.strip(), f"{ntype}: empty subject")
                    self.assertTrue(c.tag, f"{ntype}: empty tag")
                    self.assertTrue(c.url_path, f"{ntype}: empty url_path")

    def test_an_absence_span_states_both_edges_and_its_count(self) -> None:
        """An absence covering several rehearsals names the span, not one evening."""
        span_meta = {
            **_RICH_META,
            "starts_at": "2026-08-04T19:00:00+02:00",
            "ends_at": "2026-08-18T19:00:00+02:00",
            "timezone": "Europe/Warsaw",
            "rehearsal_count": 4,
        }
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.ABSENCE_REQUESTED, NotificationLevel.INFO,
                span_meta, is_manager=True,
            )
            labels = [row.label for row in c.details]
            self.assertIn("From", labels)
            self.assertIn("Until", labels)
            self.assertNotIn("Rehearsal", labels)
            self.assertIn(
                "4", [row.value for row in c.details if row.label == "Rehearsals covered"]
            )
            self.assertIn("run of rehearsals", c.email_lead)

    def test_a_single_absence_still_names_one_rehearsal(self) -> None:
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.ABSENCE_REQUESTED, NotificationLevel.INFO,
                _RICH_META, is_manager=True,
            )
            labels = [row.label for row in c.details]
            self.assertIn("Rehearsal", labels)
            self.assertNotIn("From", labels)

    def test_a_delegation_lists_only_the_scopes_it_granted(self) -> None:
        """The row IS the permission. A withheld scope contributes nothing —
        listing the refusals would bury the two or three things the reader can
        now actually do."""
        meta = {
            "project_id": "3f8f6f2a-0000-4000-8000-000000000001",
            "project_name": "Adwent",
            "granted_by_name": "Tomasz Kuras",
            "can_see_leader_marks": True,
            "can_take_roll_call": False,
            "can_open_materials": True,
            "can_mark_for_choir": True,
        }
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.REHEARSAL_DELEGATED, NotificationLevel.INFO,
                meta, is_manager=False,
            )
            labels = [row.label for row in c.details]
            self.assertIn("Score markings", labels)
            self.assertIn("Materials", labels)
            self.assertIn("Markings for the choir", labels)
            self.assertNotIn("Attendance", labels)
            # An open-ended grant still ends — on the project, not on a date.
            self.assertIn(
                "the project closes",
                next(row.value for row in c.details if row.label == "Until"),
            )
            self.assertIn("Tomasz Kuras", c.body)
            # The boundary, said once: this is not a manager's seat.
            self.assertIn("not a manager", c.email_lead)

    def test_ending_a_delegation_reassures_about_their_own_marks(self) -> None:
        """The one thing a stand-in will worry about when access closes is
        whether their own pencil went with it."""
        meta = {
            "project_id": "3f8f6f2a-0000-4000-8000-000000000001",
            "project_name": "Adwent",
            "revoked_by_name": "Tomasz Kuras",
        }
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.REHEARSAL_DELEGATION_ENDED, NotificationLevel.INFO,
                meta, is_manager=False,
            )
            self.assertIn("pencil marks stay", c.body)
            self.assertIn("untouched", c.email_lead)
            self.assertIn(
                "Tomasz Kuras",
                [row.value for row in c.details if row.label == "Changed by"],
            )

    def test_an_evening_handed_over_names_its_sections_and_lands_on_its_page(self) -> None:
        """The date is the message; a sectional says which sections at the head
        of the body (in the title a lock screen cuts them off), and the one
        action opens THAT evening's page at the leader's address, the
        songbook's."""
        meta = {
            "rehearsal_id": "3f8f6f2a-0000-4000-8000-000000000009",
            "project_id": "3f8f6f2a-0000-4000-8000-000000000001",
            "project_name": "Adwent",
            "starts_at": "2026-10-03T18:00:00+02:00",
            "timezone": "Europe/Warsaw",
            "sections": ["S", "A"],
        }
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.REHEARSAL_LEAD_ASSIGNED, NotificationLevel.INFO,
                meta, is_manager=False,
            )
            self.assertNotIn("sopranos", c.title)
            self.assertTrue(c.body.startswith("Sectional: sopranos, altos"), c.body)
            self.assertIn("Adwent", c.body)
            self.assertEqual(
                c.url_path,
                "/panel/materials/3f8f6f2a-0000-4000-8000-000000000001"
                "/rehearsals/3f8f6f2a-0000-4000-8000-000000000009",
            )
            self.assertEqual(c.tag, "rehearsal-lead:3f8f6f2a-0000-4000-8000-000000000009")
            self.assertIn(
                "sopranos, altos",
                [row.value for row in c.details if row.label == "Sections"],
            )

    def test_a_debrief_names_its_author_and_opens_that_evening(self) -> None:
        """The author is the title, the excerpt is the body, and the link
        lands the manager on the evening's page in the project's hub."""
        meta = {
            "rehearsal_id": "3f8f6f2a-0000-4000-8000-000000000009",
            "project_id": "3f8f6f2a-0000-4000-8000-000000000001",
            "project_name": "Adwent",
            "author_name": "Kasia Nowak",
            "excerpt": "Gloria stands. Kyrie needs another pass.",
            "starts_at": "2026-10-03T18:00:00+02:00",
            "timezone": "Europe/Warsaw",
        }
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.REHEARSAL_DEBRIEF_POSTED, NotificationLevel.INFO,
                meta, is_manager=True,
            )
            self.assertIn("Kasia Nowak", c.title)
            self.assertEqual(c.body, "Gloria stands. Kyrie needs another pass.")
            self.assertEqual(
                c.url_path,
                "/panel/projects/3f8f6f2a-0000-4000-8000-000000000001"
                "/rehearsals/3f8f6f2a-0000-4000-8000-000000000009",
            )
            self.assertEqual(c.tag, "rehearsal-debrief:3f8f6f2a-0000-4000-8000-000000000009")
            self.assertIn("Adwent", c.subject)
            self.assertIn(
                "Gloria stands. Kyrie needs another pass.",
                [row.value for row in c.details if row.label == "Debrief"],
            )

    def test_a_singers_report_opens_the_evening_it_names(self) -> None:
        """An attendance report takes a manager to the evening's page, where
        the roll is; a report or an absence request with no project to open
        lands on the evening's row of the calendar, and a notice without a
        rehearsal on the calendar itself."""
        meta = {
            "rehearsal_id": "3f8f6f2a-0000-4000-8000-000000000009",
            "project_id": "3f8f6f2a-0000-4000-8000-000000000001",
            "project_name": "Adwent",
            "artist_name": "Kasia Nowak",
            "status": "ABSENT",
            "rehearsal_date": "2026-10-03T18:00:00+02:00",
            "timezone": "Europe/Warsaw",
        }
        page = (
            "/panel/projects/3f8f6f2a-0000-4000-8000-000000000001"
            "/rehearsals/3f8f6f2a-0000-4000-8000-000000000009"
        )
        report = MessageContentBuilder.build(
            NotificationType.ATTENDANCE_SUBMITTED, NotificationLevel.INFO, meta, is_manager=True,
        )
        self.assertEqual(report.url_path, page)
        self.assertEqual([action.url for action in report.actions if action.url], [page])

        projectless = {key: value for key, value in meta.items() if key != "project_id"}
        row = "/panel/schedule?rehearsal=3f8f6f2a-0000-4000-8000-000000000009"
        for notification_type in (
            NotificationType.ABSENCE_REQUESTED,
            NotificationType.ATTENDANCE_SUBMITTED,
        ):
            with self.subTest(notification_type=notification_type):
                c = MessageContentBuilder.build(
                    notification_type, NotificationLevel.INFO, projectless, is_manager=True,
                )
                self.assertEqual(c.url_path, row)
                self.assertEqual([action.url for action in c.actions if action.url], [row])

        bare = MessageContentBuilder.build(
            NotificationType.ABSENCE_REQUESTED, NotificationLevel.INFO,
            {key: value for key, value in projectless.items() if key != "rehearsal_id"},
            is_manager=True,
        )
        self.assertEqual(bare.url_path, "/panel/schedule")

    def test_an_absence_request_opens_its_projects_absence_list(self) -> None:
        """A manager lands on the project's absences on upcoming rehearsals;
        a reader without the project hub keeps the schedule."""
        meta = {
            "rehearsal_id": "3f8f6f2a-0000-4000-8000-000000000009",
            "project_id": "3f8f6f2a-0000-4000-8000-000000000001",
            "project_name": "Adwent",
            "artist_name": "Kasia Nowak",
            "status": "ABSENT",
            "rehearsal_date": "2026-10-03T18:00:00+02:00",
            "timezone": "Europe/Warsaw",
        }
        sheet = "/panel/projects/3f8f6f2a-0000-4000-8000-000000000001?absences=1"
        manager = MessageContentBuilder.build(
            NotificationType.ABSENCE_REQUESTED, NotificationLevel.INFO, meta, is_manager=True,
        )
        self.assertEqual(manager.url_path, sheet)
        self.assertEqual([action.url for action in manager.actions if action.url], [sheet])

        member = MessageContentBuilder.build(
            NotificationType.ABSENCE_REQUESTED, NotificationLevel.INFO, meta, is_manager=False,
        )
        self.assertEqual(
            member.url_path, "/panel/schedule?rehearsal=3f8f6f2a-0000-4000-8000-000000000009",
        )

        report = MessageContentBuilder.build(
            NotificationType.ATTENDANCE_SUBMITTED, NotificationLevel.INFO, meta, is_manager=True,
        )
        self.assertEqual(
            report.url_path,
            "/panel/projects/3f8f6f2a-0000-4000-8000-000000000001"
            "/rehearsals/3f8f6f2a-0000-4000-8000-000000000009",
        )

    def test_a_burst_of_reports_opens_its_first_evening(self) -> None:
        """A fold of attendance alone opens on the first evening it lists, as a
        lone report would: the page for a manager, the calendar's row for a
        reader without the hub."""
        def item(rehearsal: str) -> dict[str, object]:
            return {
                "notification_type": NotificationType.ATTENDANCE_SUBMITTED,
                "rehearsal_id": f"3f8f6f2a-0000-4000-8000-00000000000{rehearsal}",
                "project_id": "3f8f6f2a-0000-4000-8000-000000000001",
                "project_name": "Adwent",
                "status": "PRESENT",
            }
        meta = {"artist_id": "a1", "artist_name": "Kasia Nowak", "fold": [item("7"), item("8")]}
        manager = MessageContentBuilder.build(
            NotificationType.ATTENDANCE_SUBMITTED, NotificationLevel.INFO, meta, is_manager=True,
        )
        self.assertEqual(
            manager.url_path,
            "/panel/projects/3f8f6f2a-0000-4000-8000-000000000001"
            "/rehearsals/3f8f6f2a-0000-4000-8000-000000000007",
        )
        member = MessageContentBuilder.build(
            NotificationType.ATTENDANCE_SUBMITTED, NotificationLevel.INFO, meta, is_manager=False,
        )
        self.assertEqual(
            member.url_path, "/panel/schedule?rehearsal=3f8f6f2a-0000-4000-8000-000000000007",
        )

    def test_push_projection_is_faithful(self) -> None:
        """to_push() must mirror the canonical content (push UX unchanged)."""
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.REHEARSAL_CANCELLED, NotificationLevel.WARNING,
                _RICH_META, is_manager=False,
            )
            push = c.to_push()
            self.assertIsInstance(push, PushPayload)
            self.assertEqual(push.title, c.title)
            self.assertEqual(push.body, c.body)
            self.assertEqual(push.url, c.url_path)
            self.assertEqual(push.tag, c.tag)
            self.assertEqual(push.level, c.level)
            self.assertEqual(push.actions, c.actions)

    def test_deep_link_is_role_aware(self) -> None:
        with translation.override("en"):
            mgr = MessageContentBuilder.build(NotificationType.PROJECT_UPDATED, "INFO", _RICH_META, is_manager=True)
            art = MessageContentBuilder.build(NotificationType.PROJECT_UPDATED, "INFO", _RICH_META, is_manager=False)
            self.assertEqual(mgr.url_path, "/panel/projects")
            self.assertEqual(art.url_path, "/panel/schedule")

    def test_email_context_resolves_absolute_url(self) -> None:
        with translation.override("en"):
            c = MessageContentBuilder.build(NotificationType.CONTRACT_ISSUED, "INFO", _RICH_META, is_manager=False)
            ctx = c.to_email_context(base_url="https://example.test")
            self.assertEqual(ctx["cta_url"], "https://example.test/panel/schedule")
            self.assertTrue(ctx["lead"].strip())
            self.assertTrue(ctx["cta_label"].strip())

    def test_subject_carries_metadata(self) -> None:
        with translation.override("en"):
            c = MessageContentBuilder.build(NotificationType.REHEARSAL_CANCELLED, "WARNING", _RICH_META, is_manager=False)
            self.assertIn("Requiem", c.subject)

    def test_contract_is_warning_level(self) -> None:
        with translation.override("en"):
            c = MessageContentBuilder.build(NotificationType.CONTRACT_ISSUED, "INFO", {}, is_manager=False)
            self.assertEqual(c.level, NotificationLevel.WARNING)

    def test_unknown_type_falls_back(self) -> None:
        with translation.override("en"):
            c = MessageContentBuilder.build("SOME_FUTURE_TYPE", "INFO", {}, is_manager=False)
            self.assertTrue(c.title.strip())
            self.assertEqual(c.url_path, "/panel")


class StructuredMetadataTests(SimpleTestCase):
    """Composers render structured codes (status / field changes) — never prose."""

    def test_attendance_status_and_minutes_render(self) -> None:
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.ATTENDANCE_SUBMITTED, "INFO",
                {"artist_name": "Ada", "project_name": "Requiem", "status": "LATE", "minutes_late": 15},
                is_manager=True,
            )
            # The person and their answer are the scanning line; the body carries
            # the context they apply to.
            self.assertIn("Ada", c.title)
            self.assertIn("15", c.title)
            self.assertIn("Requiem", c.body)
            # The old half-English "Status: LATE. Note:" prose must be gone.
            self.assertNotIn("Status:", c.title)

    def test_participation_status_renders_phrase(self) -> None:
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.PARTICIPATION_RESPONSE, "INFO",
                {"artist_name": "Bo", "project_name": "Requiem", "status": "DEC"},
                is_manager=True,
            )
            self.assertIn("declined", c.title.lower())
            self.assertIn("Requiem", c.body)
            self.assertNotIn("Changed status", c.title)

    def test_structured_changes_render_localized_labels(self) -> None:
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.PROJECT_UPDATED, "WARNING",
                {"project_name": "Requiem",
                 "changes": [{"field": "location", "old": "A", "new": "B"},
                             {"field": "date_time", "old": "x", "new": "y"}]},
                is_manager=False,
            )
            self.assertIn("Venue", c.body)
            self.assertIn("A → B", c.body)
            # Detail rows mirror the structured changes.
            self.assertTrue(any(r.label == "Date & time" for r in c.details))

    def test_status_change_renders_a_label_not_a_database_code(self) -> None:
        # A status diff carries language-neutral Project.Status codes; surfacing
        # them raw ("ACTIVE → CANC") leaks the schema to the singer.
        for lang, expected in (("en", "Active / In Prep"), ("pl", "Aktywny")):
            with translation.override(lang):
                c = MessageContentBuilder.build(
                    NotificationType.PROJECT_UPDATED, "WARNING",
                    {"project_name": "Requiem",
                     "changes": [{"field": "status", "old": "DRAFT", "new": "ACTIVE"}]},
                    is_manager=False,
                )
                with self.subTest(lang=lang):
                    self.assertIn(expected, c.body)
                    self.assertNotIn("ACTIVE", c.body)
                    self.assertNotIn("DRAFT", c.body)

    def test_admin_broadcast_without_a_link_lands_on_the_dashboard(self) -> None:
        # Not on the notification-preferences tab: a message from management is
        # not an invitation to reconfigure channels.
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.CUSTOM_ADMIN_MESSAGE, "INFO",
                {"sender_name": "Ada", "title": "Dress code", "message": "Black shoes."},
                is_manager=False,
            )
            self.assertEqual(c.url_path, "/panel")

    def test_rehearsal_scheduled_uses_glance_facts(self) -> None:
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.REHEARSAL_SCHEDULED, "INFO",
                {
                    "project_name": "Requiem",
                    "starts_at": "2026-06-19T17:00:00+00:00",
                    "starts_at_display": "19.06.2026, 19:00",
                    "timezone": "Europe/Warsaw",
                    "location": "St Anne's",
                    "focus": "Lacrimosa",
                },
                is_manager=False,
            )
            # The moment leads the title — it is the one fact a lock screen must
            # never truncate — and it is rendered from the ISO value, so the
            # stored numeric copy never reaches the reader.
            self.assertIn("Friday", c.title)
            self.assertIn("19 June", c.title)
            self.assertIn("19:00", c.title)
            self.assertNotIn("19.06.2026", c.title)
            # The body spends its room on where and what, not on repeating the title.
            self.assertIn("St Anne's", c.body)
            self.assertIn("Lacrimosa", c.body)
            self.assertNotIn("19 June", c.body)
            self.assertTrue(any(r.label == "Focus" for r in c.details))

    def test_event_time_metadata_is_structured_and_display_safe(self) -> None:
        from .time_metadata import build_event_time_metadata, display_event_time

        metadata = build_event_time_metadata(
            datetime(2020, 6, 19, 17, 0, tzinfo=UTC),
            "Europe/Warsaw",
            fallback_timezone="Europe/Warsaw",
        )

        self.assertEqual(metadata["starts_at"], "2020-06-19T17:00:00+00:00")
        # The persisted display copy stays language-neutral: it is frozen at
        # emission time, before the recipient's language is known.
        self.assertEqual(metadata["starts_at_display"], "19.06.2020, 19:00")
        self.assertEqual(metadata["timezone"], "Europe/Warsaw")
        with translation.override("en"):
            self.assertEqual(display_event_time(metadata), "Friday, 19 June 2020 at 19:00")

        fallback_metadata = build_event_time_metadata(
            datetime(2026, 6, 19, 17, 0, tzinfo=UTC),
            "Invalid/Timezone",
            fallback_timezone="Invalid/Fallback",
        )
        self.assertEqual(fallback_metadata["timezone"], "UTC")

    def test_rehearsal_copy_formats_iso_without_exposing_raw_value(self) -> None:
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.REHEARSAL_SCHEDULED, "INFO",
                {
                    "project_name": "Requiem",
                    "starts_at": "2020-06-19T17:00:00+00:00",
                    "timezone": "Europe/Warsaw",
                    "location": "St Anne's",
                },
                is_manager=False,
            )
            self.assertIn("Friday, 19 June 2020 at 19:00", c.title)
            self.assertNotIn("2020-06-19T17:00:00", c.title)
            self.assertNotIn("2020-06-19T17:00:00", c.body)

    def test_message_push_carries_the_text_the_sender_wrote(self) -> None:
        """The reader's system decides what a lock screen shows; the push says
        who wrote, in which thread, and what."""
        meta = {
            "thread_id": "t1",
            "title": "Rehearsal logistics",
            "sender_name": "Ada",
            "message": "Travel details",
            "snippet": "Travel details",
        }
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.MESSAGE_RECEIVED, "INFO", meta, is_manager=False,
            )
            bare = MessageContentBuilder.build(
                NotificationType.MESSAGE_RECEIVED, "INFO",
                {**meta, "message": "", "snippet": ""}, is_manager=False,
            )
        self.assertEqual(c.title, "Ada — Rehearsal logistics")
        self.assertEqual(c.body, "Travel details")
        # A message without text (an attachment) still says what it is about.
        self.assertEqual(bare.body, "Rehearsal logistics")

    def test_channel_push_reads_as_a_chat_line(self) -> None:
        meta = {"project_name": "Requiem", "sender_name": "Ada", "channel_id": "c1"}
        with translation.override("en"):
            post = MessageContentBuilder.build(
                NotificationType.CHANNEL_MESSAGE, "INFO",
                {**meta, "snippet": "Who has the Gloria?"}, is_manager=False,
            )
            empty = MessageContentBuilder.build(
                NotificationType.CHANNEL_MESSAGE, "INFO", meta, is_manager=False,
            )
        self.assertEqual((post.title, post.body), ("Requiem", "Ada: Who has the Gloria?"))
        self.assertEqual(empty.body, "Ada posted in the channel.")

    def test_a_rehearsal_is_moved_only_when_its_hour_moved(self) -> None:
        """A new topic changes the rehearsal; it does not move it."""
        meta = {
            "project_name": "Requiem",
            "rehearsal_id": "r1",
            "starts_at": "2026-06-19T17:00:00+00:00",
            "timezone": "Europe/Warsaw",
        }
        with translation.override("en"):
            focus = MessageContentBuilder.build(
                NotificationType.REHEARSAL_UPDATED, "INFO",
                {**meta, "changes": [{"field": "focus", "old": "Kyrie", "new": "Gloria"}]},
                is_manager=False,
            )
            moved = MessageContentBuilder.build(
                NotificationType.REHEARSAL_UPDATED, "INFO",
                {**meta, "changes": [{"field": "date_time", "old": "a", "new": "b"}]},
                is_manager=False,
            )
        self.assertTrue(focus.title.startswith("Rehearsal changed — "), focus.title)
        self.assertTrue(moved.title.startswith("Rehearsal moved — "), moved.title)
        self.assertNotIn("not where it was", focus.email_lead)

    def test_manager_pushes_name_the_event_their_answer_is_about(self) -> None:
        base = {
            "project_name": "Requiem",
            "artist_name": "Ada Nowak",
            "starts_at": "2026-06-19T17:00:00+00:00",
            "timezone": "Europe/Warsaw",
        }
        with translation.override("en"):
            attendance = MessageContentBuilder.build(
                NotificationType.ATTENDANCE_SUBMITTED, "INFO",
                {**base, "status": "PRESENT"}, is_manager=True,
            )
            rsvp = MessageContentBuilder.build(
                NotificationType.PARTICIPATION_RESPONSE, "INFO",
                {**base, "status": "DEC", "previous_status": "CON", "event_kind": "MASS"},
                is_manager=True,
            )
            absence = MessageContentBuilder.build(
                NotificationType.ABSENCE_REQUESTED, "INFO",
                {**base, "status": "ABSENT", "excuse_note": "Concert in Kraków"},
                is_manager=True,
            )
        self.assertTrue(attendance.body.startswith("Rehearsal — Friday"), attendance.body)
        self.assertTrue(attendance.body.endswith("· Requiem"), attendance.body)
        self.assertEqual(rsvp.title, "Ada Nowak is withdrawing")
        self.assertTrue(rsvp.body.startswith("Mass — Friday"), rsvp.body)
        self.assertTrue(absence.body.endswith("· “Concert in Kraków”"), absence.body)

    def test_both_absence_verdicts_speak_the_bells_verb(self) -> None:
        """Excused from the rehearsal, or not: the push, the inbox and the bell
        answer "I won't be there" with one verb, and Polish always names the
        rehearsal, since "zwolnić" alone reads as dismissal."""
        one = {"project_name": "Requiem"}
        span = {**one, "rehearsal_count": 3}
        with translation.override("pl"):
            granted = MessageContentBuilder.build(
                NotificationType.ABSENCE_APPROVED, "INFO", one, is_manager=False,
            )
            refused = MessageContentBuilder.build(
                NotificationType.ABSENCE_REJECTED, "INFO", one, is_manager=False,
            )
            refused_span = MessageContentBuilder.build(
                NotificationType.ABSENCE_REJECTED, "INFO", span, is_manager=False,
            )
        self.assertEqual(granted.title, "Masz zwolnienie z próby — Requiem")
        self.assertEqual(refused.title, "Nie możemy Cię zwolnić z próby — Requiem")
        self.assertEqual(refused_span.title, "Nie możemy Cię zwolnić z prób — Requiem")
        for content in (granted, refused, refused_span):
            self.assertEqual(content.subject, content.title)

    def test_project_removed_event_distinct_from_update(self) -> None:
        with translation.override("en"):
            removed = MessageContentBuilder.build(
                NotificationType.PROJECT_UPDATED, "WARNING",
                {"project_name": "Requiem", "event": "removed"}, is_manager=False,
            )
            self.assertIn("no longer", removed.body.lower())

    def test_casting_carries_contextual_action_urls(self) -> None:
        with translation.override("en"):
            c = MessageContentBuilder.build(
                NotificationType.PIECE_CASTING_ASSIGNED, "INFO",
                {"piece_title": "Lacrimosa", "voice_line": "Alt"}, is_manager=False,
            )
            urls = {a.action: a.url for a in c.actions}
            self.assertEqual(urls.get("view"), "/panel/materials")
            self.assertEqual(urls.get("schedule"), "/panel/schedule")


class EmailLeadTests(SimpleTestCase):
    """
    The email lead says what the event means and what is expected; the detail card
    below it owns the facts. A lead that is merely the push body would repeat the
    headline and drag lock-screen idiom ("Tap to…") into an inbox.
    """

    _EVENT_META: ClassVar[dict[str, str]] = {
        "project_name": "Requiem",
        "piece_title": "Lacrimosa",
        "artist_name": "Ada",
        "starts_at": "2020-06-19T17:00:00+00:00",
        "timezone": "Europe/Warsaw",
        "location": "St Anne's",
        "rehearsal_date": "19.06.2020, 19:00",
    }

    def test_every_routed_type_authors_its_own_lead(self) -> None:
        # Free-form types carry the sender's own words, so their lead IS the body.
        free_form = {
            NotificationType.CUSTOM_ADMIN_MESSAGE.value,
            NotificationType.MESSAGE_RECEIVED.value,
            NotificationType.CHANNEL_MESSAGE.value,
            NotificationType.SYSTEM_ALERT.value,
            NotificationType.NOTIFICATION_READ_RECEIPT.value,
        }
        with translation.override("en"):
            for ntype in NotificationType:
                if ntype.value in free_form:
                    continue
                c = MessageContentBuilder.build(
                    ntype.value, "INFO", self._EVENT_META, is_manager=False
                )
                with self.subTest(notification_type=ntype.value):
                    self.assertTrue(c.email_lead, "no lead authored")
                    self.assertNotEqual(c.email_lead, c.body)
                    self.assertNotIn("Tap", c.email_lead)

    def test_ceremonial_types_get_the_warm_greeting(self) -> None:
        with translation.override("en"):
            invitation = MessageContentBuilder.build(
                NotificationType.PROJECT_INVITATION.value, "INFO",
                self._EVENT_META, is_manager=False,
            )
            cancelled = MessageContentBuilder.build(
                NotificationType.REHEARSAL_CANCELLED.value, "WARNING",
                self._EVENT_META, is_manager=False,
            )
        self.assertEqual(invitation.greeting_style, "dear")
        self.assertEqual(invitation.to_email_context(base_url="https://x")["greeting_style"], "dear")
        # An alarm stays sober.
        self.assertEqual(cancelled.greeting_style, "hello")


class LocalizedRenderTests(SimpleTestCase):
    """The compiled .mo catalogs render the warm copy in PL/FR (no English leak)."""

    def test_polish_casting_uses_native_copy(self) -> None:
        with translation.override("pl"):
            c = MessageContentBuilder.build(
                NotificationType.PIECE_CASTING_ASSIGNED, "INFO",
                {"piece_title": "Lacrimosa", "voice_line": "Alt"}, is_manager=False,
            )
            self.assertIn("Śpiewasz", c.title)
            self.assertIn("Nuty", c.body)

    def test_polish_participation_has_no_english_leak(self) -> None:
        with translation.override("pl"):
            c = MessageContentBuilder.build(
                NotificationType.PARTICIPATION_RESPONSE, "INFO",
                {"artist_name": "Ada", "project_name": "Requiem", "status": "DEC"},
                is_manager=True,
            )
            self.assertIn("nie weźmie udziału", c.title)
            self.assertNotIn("declined", c.title.lower())

    def test_polish_withdrawal_after_confirming_is_not_a_first_decline(self) -> None:
        with translation.override("pl"):
            c = MessageContentBuilder.build(
                NotificationType.PARTICIPATION_RESPONSE, "INFO",
                {"artist_name": "Ada", "project_name": "Requiem",
                 "status": "DEC", "previous_status": "CON"},
                is_manager=True,
            )
            self.assertEqual(c.title, "Ada wycofuje się z udziału")


class TemplateCommentSyntaxTests(SimpleTestCase):
    """
    `{# … #}` is a SINGLE-LINE comment. Django's lexer compiles its tag pattern without
    `re.DOTALL`, so a `{#` whose `#}` sits on a later line matches nothing and the whole
    comment is emitted as body text — visible in the reader's mail, and invisible to anyone
    reviewing the template, which is why it has now escaped twice (the call-sheet PDF, then
    every mail built on `emails/base.html`). Multi-line commentary belongs in
    `{% comment %} … {% endcomment %}`.

    The check reads the template SOURCE rather than a render, because a leak inside an
    `{% if %}` branch no fixture happens to take would otherwise pass.
    """

    def test_no_template_carries_a_multiline_short_comment(self) -> None:
        root = Path(settings.BASE_DIR) / "templates"
        offenders = [
            f"{path.relative_to(root).as_posix()}:{number}"
            for path in sorted(root.rglob("*"))
            if path.suffix in {".html", ".txt"}
            for number, line in enumerate(
                path.read_text(encoding="utf-8").splitlines(), start=1,
            )
            if "{#" in line and "#}" not in line.split("{#", 1)[1]
        ]
        self.assertEqual(
            offenders, [],
            "`{# … #}` must open and close on one line; use {% comment %} otherwise.",
        )


class EmailTemplateRedesignTests(SimpleTestCase):
    """The HTML family keeps privacy, semantic layout and action parity guarantees."""

    HTML_TEMPLATES = (
        "account_activation", "account_deleted", "briefing", "custom_admin_message",
        "digest", "feedback_report", "message_received", "notice_confirm",
        "password_changed", "password_reset", "patron_lead_notification", "transactional",
        "welcome_email",
    )

    CONTEXT: ClassVar[dict[str, Any]] = {
        "activation_link": "https://voctensemble.com/activate/token",
        "reset_link": "https://voctensemble.com/reset/token",
        "cta_url": "https://voctensemble.com/panel/schedule",
        "cta_label": "Open schedule",
        "site_url": "https://voctensemble.com/panel",
        "frontend_url": "https://voctensemble.com/panel",
        "admin_url": "https://voctensemble.com/admin/",
        "confirm_url": "https://voctensemble.com/confirm/token",
        "policy_url": "https://voctensemble.com/privacy",
        "copy": {
            "preheader": "Confirm your subscription", "eyebrow": "Concert notices",
            "headline": "One last step", "promise": "Only concert news.",
            "body": "Confirm your address to receive concert notices.", "button": "Confirm",
            "ignore": "Ignore this message if this was not you.", "footer": "You asked for this.",
            "policyLabel": "Privacy policy",
        },
    }

    def _html(self, template: str) -> str:
        return render_to_string(f"emails/{template}.html", self.CONTEXT)

    def test_every_html_template_renders_without_remote_assets(self) -> None:
        rendered = [self._html(template) for template in self.HTML_TEMPLATES]
        self.assertEqual(len(rendered), len(self.HTML_TEMPLATES))
        for html in rendered:
            self.assertNotIn("fonts.googleapis.com", html)
            self.assertNotIn("raw.githubusercontent.com", html)

    def test_all_layout_tables_are_presentational(self) -> None:
        root = Path(settings.BASE_DIR) / "templates" / "emails"
        offenders = []
        for path in sorted(root.rglob("*.html")):
            source = path.read_text(encoding="utf-8")
            if re.search(r"<table\\b(?![^>]*\\brole=[\"']presentation[\"'])", source):
                offenders.append(path.relative_to(root).as_posix())
        self.assertEqual(offenders, [])

    def test_public_mail_keeps_its_own_identity_and_action(self) -> None:
        html = self._html("notice_confirm")
        text = render_to_string("emails/notice_confirm.txt", self.CONTEXT)
        self.assertIn("VoctEnsemble", html)
        self.assertNotIn("artist network", html)
        self.assertIn(self.CONTEXT["confirm_url"], html)
        self.assertIn(self.CONTEXT["confirm_url"], text)

    def test_security_and_transactional_actions_are_in_both_versions(self) -> None:
        for template, url in (
            ("account_activation", self.CONTEXT["activation_link"]),
            ("password_reset", self.CONTEXT["reset_link"]),
            ("transactional", self.CONTEXT["cta_url"]),
        ):
            self.assertIn(url, self._html(template))
            self.assertIn(url, render_to_string(f"emails/{template}.txt", self.CONTEXT))


class EmailTemplateLocalizationTests(SimpleTestCase):
    """
    Every translatable string in the e-mail templates must resolve in the compiled
    catalogs. A key that does not resolve renders as its English msgid, which is how
    a whole paragraph of the activation mail reached Polish members: the template's
    em dash was changed to a literal character while the catalogue kept the `&mdash;`
    entity, so the msgid silently stopped matching. Grepping the .po still found the
    translation. Only asking gettext does not lie — and because it reads the .mo, this
    also fails when a .po was edited without being recompiled.
    """

    #: Musical and Latin-rooted terms whose translation is legitimately the source
    #: word. Extend only when a term really is identical in the target language.
    IDENTITY_TRANSLATIONS: ClassVar[dict[str, set[str]]] = {
        "pl": {"Aria"},
        "fr": {"Aria", "Coda", "Confirmation"},
    }

    TRANSLATE_TAG = re.compile(r'{%\s*(?:translate|trans)\s+"((?:[^"\\]|\\.)*)"')
    BLOCKTRANSLATE_TAG = re.compile(
        r'{%\s*blocktranslate(?P<options>[^%]*)%}(?P<body>.*?){%\s*endblocktranslate\s*%}',
        re.S,
    )
    #: `{{ name }}` is what xgettext would emit as `%(name)s` in the extracted msgid.
    PLACEHOLDER = re.compile(r"{{\s*([\w.]+)\s*}}")

    @staticmethod
    def _as_gettext_placeholder(match: re.Match[str]) -> str:
        name = match.group(1).replace(".", "_")
        return f"%({name})s"

    @classmethod
    def _msgids(cls) -> dict[str, set[str]]:
        """Maps every msgid found in the e-mail templates to the files using it."""
        root = Path(settings.BASE_DIR) / "templates" / "emails"
        found: dict[str, set[str]] = {}
        for path in sorted(root.rglob("*.html")) + sorted(root.rglob("*.txt")):
            source = path.read_text(encoding="utf-8")
            name = path.relative_to(root).as_posix()
            for match in cls.TRANSLATE_TAG.finditer(source):
                found.setdefault(match.group(1), set()).add(name)
            for match in cls.BLOCKTRANSLATE_TAG.finditer(source):
                body = match.group("body")
                if "trimmed" in match.group("options"):
                    body = " ".join(
                        line.strip() for line in body.strip().splitlines() if line.strip()
                    )
                msgid = cls.PLACEHOLDER.sub(cls._as_gettext_placeholder, body)
                found.setdefault(msgid, set()).add(name)
        return found

    def test_every_template_string_resolves_in_every_catalog(self) -> None:
        found = self._msgids()
        self.assertGreater(len(found), 50, "msgid extraction stopped finding strings")
        for language, identities in self.IDENTITY_TRANSLATIONS.items():
            with translation.override(language):
                unresolved = sorted(
                    f"{msgid!r} (used in {', '.join(sorted(files))})"
                    for msgid, files in found.items()
                    if msgid not in identities and translation.gettext(msgid) == msgid
                )
            self.assertEqual(
                unresolved, [],
                f"[{language}] these strings render in English. Either the catalogue "
                f"lacks the entry, or the template's text drifted from the msgid. "
                f"After editing the .po, recompile the .mo — nothing does it for you.",
            )


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    FRONTEND_URL="https://voctensemble.com",
    SITE_URL="https://voctensemble.com/panel",
)
class TransactionalEmailTests(TestCase):
    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username="a1", email="a1@test.pl", password="pw123456", first_name="Jan",
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST, language="en")

    def _dispatch(self, ntype, template="transactional", metadata=None, level="INFO"):
        EmailDispatcherService.dispatch_from_notification(
            recipient_id=str(self.user.id),
            notification_type=ntype,
            template_name=template,
            metadata=metadata or {},
            level=level,
            email_type=EmailType.OPERATIONAL,
        )

    def test_transactional_email_is_sent_with_layer_subject_and_deeplink(self) -> None:
        self._dispatch(NotificationType.REHEARSAL_CANCELLED,
                       metadata={"project_name": "Requiem"}, level="WARNING")
        self.assertEqual(len(mail.outbox), 1)
        msg = cast(EmailMultiAlternatives, mail.outbox[0])
        self.assertIn("Requiem", msg.subject)
        self.assertEqual(msg.to, ["a1@test.pl"])
        html = str(msg.alternatives[0][0])
        # Greeting personalised (the historic blocktranslate-filter bug is fixed)
        self.assertIn("Jan", html)
        # CTA deep-links to an absolute URL, not bare /panel
        self.assertIn("https://voctensemble.com/panel/schedule", html)
        # Plain-text alternative carries the same absolute link
        self.assertIn("https://voctensemble.com/panel/schedule", msg.body)

    def test_the_esp_tag_reaches_the_message(self) -> None:
        """
        Anymail reads `tags` off the message it is handed, and nothing puts that attribute
        there but the dispatcher's own assignment — so a `hasattr` check guarding it can
        only ever be false, and the ESP would have nothing to group deliveries by.
        """
        self._dispatch(NotificationType.REHEARSAL_SCHEDULED, metadata={"project_name": "Requiem"})

        self.assertEqual(
            getattr(mail.outbox[0], "tags", None),
            [EmailType.OPERATIONAL, "transactional"],
        )

    def test_email_language_follows_profile_and_updates_after_change(self) -> None:
        """Notification emails resolve profile.language JIT at send time — so a
        language change is honoured by the very next email, with no re-subscribe."""
        # Profile starts as 'en' (see setUp): an INFO email keeps the warm sign-off.
        self._dispatch(NotificationType.REHEARSAL_SCHEDULED, metadata={"project_name": "Requiem"})
        self.assertEqual(len(mail.outbox), 1)
        html_en = str(cast(EmailMultiAlternatives, mail.outbox[0]).alternatives[0][0])
        self.assertIn("With warmest regards,", html_en)

        # Artist switches language → the next email follows immediately.
        mail.outbox.clear()
        self.user.profile.language = "fr"
        self.user.profile.save(update_fields=["language"])

        self._dispatch(NotificationType.REHEARSAL_SCHEDULED, metadata={"project_name": "Requiem"})
        self.assertEqual(len(mail.outbox), 1)
        html_fr = str(cast(EmailMultiAlternatives, mail.outbox[0]).alternatives[0][0])
        self.assertIn("Avec nos plus cordiales salutations,", html_fr)
        self.assertNotIn("With warmest regards,", html_fr)

    def test_operational_email_respects_opt_out(self) -> None:
        self.user.profile.email_notifications_enabled = False
        self.user.profile.save(update_fields=["email_notifications_enabled"])
        self._dispatch(NotificationType.REHEARSAL_SCHEDULED, metadata={"project_name": "Requiem"})
        self.assertEqual(len(mail.outbox), 0)

    def test_undeliverable_address_is_suppressed(self) -> None:
        self.user.profile.email_undeliverable = True
        self.user.profile.save(update_fields=["email_undeliverable"])
        self._dispatch(NotificationType.REHEARSAL_SCHEDULED, metadata={"project_name": "Requiem"})
        self.assertEqual(len(mail.outbox), 0)

    def test_inactive_account_suppresses_notification_email(self) -> None:
        # An invited-but-not-yet-activated account meets the activation email
        # first, never business notifications pointing at a panel it can't enter.
        self.user.is_active = False
        self.user.save(update_fields=["is_active"])
        self._dispatch(NotificationType.PROJECT_INVITATION, metadata={"project_name": "Requiem"})
        self.assertEqual(len(mail.outbox), 0)

    def test_active_account_still_receives_notification_email(self) -> None:
        # self.user is active by default (create_user) — the gate must not
        # suppress a genuine, activated recipient.
        self._dispatch(NotificationType.PROJECT_INVITATION, metadata={"project_name": "Requiem"})
        self.assertEqual(len(mail.outbox), 1)

    def test_rehearsal_reminder_attaches_ics_and_footer_prefs_link(self) -> None:
        self._dispatch(
            NotificationType.REHEARSAL_REMINDER,
            metadata={
                "project_name": "Requiem",
                "starts_at": "19.06.2026, 19:00",
                "location": "St Anne's",
                "ics": {
                    "kind": "rehearsal", "uid": "rehearsal_x@voctensemble.com",
                    "start": "2026-06-19T17:00:00+00:00", "end": "2026-06-19T20:00:00+00:00",
                    "project_name": "Requiem", "location": "St Anne's", "focus": "Lacrimosa",
                },
            },
        )
        self.assertEqual(len(mail.outbox), 1)
        msg = cast(EmailMultiAlternatives, mail.outbox[0])

        self.assertEqual(len(msg.attachments), 1)
        filename, content, mimetype = msg.attachments[0]
        self.assertEqual(filename, "invite.ics")
        self.assertIn("text/calendar", mimetype)
        self.assertIn("BEGIN:VCALENDAR", str(content))
        self.assertIn("DTSTART:20260619T170000Z", str(content))

        html = str(msg.alternatives[0][0])
        self.assertIn("/panel/settings/notifications", html)

    def test_non_calendar_email_has_no_attachment(self) -> None:
        self._dispatch(NotificationType.PIECE_CASTING_ASSIGNED,
                       metadata={"piece_title": "Lacrimosa", "voice_line": "Soprano I"})
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(len(cast(EmailMultiAlternatives, mail.outbox[0]).attachments), 0)

    def test_bespoke_message_template_uses_layer_subject(self) -> None:
        self._dispatch(
            NotificationType.MESSAGE_RECEIVED,
            template="message_received",
            metadata={"title": "Rehearsal note", "sender_name": "Krystian",
                      "message": "See you Thursday", "thread_id": "t1"},
        )
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("Rehearsal note", mail.outbox[0].subject)


_BRIEFING_META: dict = {
    "project_id": "p1",
    "project_name": "Requiem",
    # The briefing heads its project section with the event's own name.
    "event_kind": "MASS",
    "note": "",
    "items": [
        {
            "subject_type": "CASTING", "kind": "CHANGED",
            "notification_type": NotificationType.PIECE_CASTING_UPDATED,
            "level": "INFO",
            "metadata": {
                "piece_title": "Lacrimosa", "voice_line": "S2",
                "changes": [{"field": "voice_line", "old": "S1", "new": "S2"}],
            },
        },
        {
            "subject_type": "REHEARSAL", "kind": "CREATED",
            "notification_type": NotificationType.REHEARSAL_SCHEDULED,
            "level": "INFO",
            "metadata": {
                "project_name": "Requiem", "starts_at": "2026-06-19T17:00:00+00:00",
                "timezone": "Europe/Warsaw", "location": "St Anne's", "focus": "Intro",
            },
        },
        {
            "subject_type": "PROJECT", "kind": "CHANGED",
            "notification_type": NotificationType.PROJECT_UPDATED,
            "level": "WARNING",
            "metadata": {
                "project_name": "Requiem",
                "changes": [{"field": "location", "old": "St Anne's", "new": "St John's"}],
            },
        },
    ],
    "ics": [
        {
            "kind": "rehearsal", "uid": "rehearsal_a@voctensemble.com",
            "start": "2026-06-19T17:00:00+00:00", "end": "2026-06-19T20:00:00+00:00",
            "project_name": "Requiem", "location": "St Anne's",
        },
        {
            "kind": "rehearsal", "uid": "rehearsal_b@voctensemble.com",
            "start": "2026-06-20T17:00:00+00:00", "end": "2026-06-20T20:00:00+00:00",
            "project_name": "Requiem", "location": "St Anne's",
        },
    ],
}


class BriefingCompositionTests(SimpleTestCase):
    """A briefing is several pieces of news in one message, so its composition has
    one job the single-event composers do not: keeping them apart and in an order
    that puts the reader's own part first."""

    def _build(self, metadata=None, level=NotificationLevel.INFO) -> MessageContent:
        return MessageContentBuilder.build(
            NotificationType.PROJECT_BRIEFING, level,
            _BRIEFING_META if metadata is None else metadata, is_manager=False,
        )

    def test_sections_lead_with_what_is_the_readers_own(self) -> None:
        with translation.override("en"):
            content = self._build()

        # The third section is headed by what the ensemble is actually singing
        # at — the two above it are named for what they contain, and this one has
        # to be too.
        self.assertEqual(
            [section.title for section in content.sections],
            ["Your part", "Rehearsals", "Mass"],
        )
        # The casting item names the piece and the line it moved to.
        casting = content.sections[0].items[0]
        self.assertEqual(casting.primary, "Lacrimosa")
        self.assertEqual(casting.secondary, "Soprano 2")
        self.assertIn("Soprano 1", casting.detail)

    def test_a_row_stored_before_the_event_kind_existed_reads_as_a_concert(self) -> None:
        legacy = {k: v for k, v in _BRIEFING_META.items() if k != "event_kind"}
        with translation.override("en"):
            content = self._build(legacy)

        self.assertEqual(content.sections[-1].title, "Concert")

    def test_a_rehearsal_is_named_by_its_moment(self) -> None:
        with translation.override("en"):
            content = self._build()

        rehearsal = content.sections[1].items[0]
        # The moment follows a dash so it never opens the line — Polish and French
        # both render weekdays lowercase.
        self.assertTrue(rehearsal.primary.startswith("New rehearsal — "))
        self.assertIn("19:00", rehearsal.primary)
        self.assertEqual(rehearsal.secondary, "St Anne's")

    def test_the_title_counts_what_is_inside_and_the_body_previews_it(self) -> None:
        with translation.override("en"):
            content = self._build()

        self.assertEqual(content.title, "3 updates — Requiem")
        self.assertIn("Lacrimosa", content.body)
        self.assertIn("Requiem", content.subject)

    def test_a_note_leads_the_push_body(self) -> None:
        with translation.override("en"):
            content = self._build({**_BRIEFING_META, "note": "Please be punctual."})

        # Truncation trims the tail, so the conductor's words are never the part
        # that gets cut.
        self.assertTrue(content.body.startswith("Please be punctual."))

    def test_polish_reads_natively_and_pluralizes(self) -> None:
        with translation.override("pl"):
            one = self._build({**_BRIEFING_META, "items": _BRIEFING_META["items"][:1]})
            few = self._build()
            sections = [section.title for section in few.sections]

        self.assertEqual(one.title, "1 zmiana — Requiem")
        self.assertEqual(few.title, "3 zmiany — Requiem")
        self.assertEqual(sections, ["Twoja partia", "Próby", "Msza"])

    def test_an_unknown_subject_is_dropped_rather_than_guessed_at(self) -> None:
        with translation.override("en"):
            content = self._build({
                **_BRIEFING_META,
                "items": [
                    *_BRIEFING_META["items"],
                    {"subject_type": "SOMETHING_NEW", "kind": "CHANGED",
                     "notification_type": "X", "level": "INFO", "metadata": {}},
                ],
            })

        # A briefing that half-renders an item it does not understand is worse than
        # one that is merely shorter.
        self.assertEqual(len(content.sections), 3)
        self.assertEqual(content.title, "3 updates — Requiem")


class BriefingEmailTests(TestCase):
    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username="br1", email="br1@test.pl", password="pw123456", first_name="Jan",
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST, language="en")

    def test_the_briefing_email_lays_out_its_sections_and_one_calendar(self) -> None:
        EmailDispatcherService.dispatch_from_notification(
            recipient_id=str(self.user.id),
            notification_type=NotificationType.PROJECT_BRIEFING,
            template_name="briefing",
            metadata={**_BRIEFING_META, "note": "Please be punctual."},
            level=NotificationLevel.WARNING,
            email_type=EmailType.OPERATIONAL,
        )

        self.assertEqual(len(mail.outbox), 1)
        msg = cast(EmailMultiAlternatives, mail.outbox[0])
        html = str(msg.alternatives[0][0])

        # The apostrophe in "St John's" arrives HTML-escaped, which is the point —
        # assert on the part that is not entity-encoded.
        for expected in ("Your part", "Rehearsals", "Mass",
                         "Lacrimosa", "St John", "Please be punctual."):
            self.assertIn(expected, html)
        # The plain-text alternative carries the same account.
        self.assertIn("Lacrimosa", msg.body)

        # Two rehearsals, ONE attachment: several invites would read as several
        # pieces of news, which is what the briefing exists to prevent.
        self.assertEqual(len(msg.attachments), 1)
        filename, content, _mimetype = msg.attachments[0]
        self.assertEqual(filename, "schedule.ics")
        self.assertEqual(str(content).count("BEGIN:VEVENT"), 2)

    def test_an_authored_note_cannot_smuggle_markup(self) -> None:
        EmailDispatcherService.dispatch_from_notification(
            recipient_id=str(self.user.id),
            notification_type=NotificationType.PROJECT_BRIEFING,
            template_name="briefing",
            metadata={**_BRIEFING_META, "note": "<script>alert(1)</script>"},
            level=NotificationLevel.INFO,
            email_type=EmailType.OPERATIONAL,
        )

        html = str(cast(EmailMultiAlternatives, mail.outbox[0]).alternatives[0][0])
        self.assertNotIn("<script>", html)
        self.assertIn("&lt;script&gt;", html)


class AnnouncementNudgeEmailTests(TestCase):
    """The nudge's inbox copy — the channel that carries it when the reason it is
    needed at all is that the conductor stopped opening the app."""

    def setUp(self) -> None:
        self.manager = User.objects.create_user(
            username="an-mail", email="an-mail@test.pl", password="pw123456",
            first_name="Jan",
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER, language="en")

    def test_the_email_renders_through_the_transactional_layout(self) -> None:
        project_id = "8d79e557-2d1d-4c03-8454-cdc1b8da960d"
        EmailDispatcherService.dispatch_from_notification(
            recipient_id=str(self.manager.id),
            notification_type=NotificationType.ANNOUNCEMENT_PENDING,
            template_name="transactional",
            metadata={
                "project_id": project_id,
                "project_name": "Requiem",
                "change_count": 3,
                "recipient_count": 12,
                "waiting_hours": 26,
            },
            level=NotificationLevel.WARNING,
            email_type=EmailType.OPERATIONAL,
        )

        self.assertEqual(len(mail.outbox), 1)
        msg = cast(EmailMultiAlternatives, mail.outbox[0])
        html = str(msg.alternatives[0][0])

        self.assertIn("Requiem", msg.subject)
        for expected in ("Requiem", "3 changes", "12 people", "Announcement queue"):
            self.assertIn(expected, html)
        # The button has to land on the sheet itself — an email that returns the
        # reader to the hub is the nudge asking them to go and find it.
        self.assertIn(f"/panel/projects/{project_id}?announce=1", html)
        # Nothing to put in a diary: this is a prompt to act, not an event.
        self.assertEqual(len(msg.attachments), 0)

    def test_it_is_sent_by_default_and_stays_out_of_the_daily_digest(self) -> None:
        """Every other manager alert reports something that happened; this one
        reports that something has *not*. Deferring it by up to a day is exactly
        how a safety net fails."""
        from .delivery import default_channel_preferences, is_digestible

        defaults = default_channel_preferences(NotificationType.ANNOUNCEMENT_PENDING)
        self.assertTrue(defaults["email_enabled"])
        self.assertTrue(defaults["push_enabled"])
        self.assertFalse(
            is_digestible(NotificationType.ANNOUNCEMENT_PENDING, NotificationLevel.INFO)
        )


class RouterDigestGatingTests(TestCase):
    """The digest holds the e-mail of routine INFO manager alerts, never their push."""

    EMAIL = "notifications.router.send_notification_email_task.delay"
    PUSH = "notifications.router.send_push_notification_task.delay"

    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(
            username="m1", email="m1@test.pl", password="pw123456"
        )
        self.profile = UserProfile.objects.create(
            user=self.user, role=AppRole.MANAGER, digest_enabled=True
        )

    def _route(self, ntype: str, level: str):
        from notifications.router import NotificationRouter
        with patch(self.EMAIL) as email, patch(self.PUSH) as push:
            NotificationRouter.route(
                recipient_id=str(self.user.id), notification_type=ntype,
                metadata={}, level=level,
            )
        return email, push

    def test_the_digest_holds_the_email_and_never_the_push(self) -> None:
        # The conductor who enabled push for attendance hears it when it happens;
        # the digest only batches the inbox.
        email, push = self._route(NotificationType.ATTENDANCE_SUBMITTED, NotificationLevel.INFO)
        email.assert_not_called()
        push.assert_called_once()

    def test_digestible_warning_breaks_through(self) -> None:
        # A WARNING escalation is not routine, so its e-mail does not wait for the
        # digest: team e-mail defaults ON and goes out at once, beside the push.
        email, push = self._route(NotificationType.PARTICIPATION_RESPONSE, NotificationLevel.WARNING)
        push.assert_called_once()
        email.assert_called_once()

    def test_an_urgent_absence_request_is_emailed_past_the_digest(self) -> None:
        email, push = self._route(NotificationType.ABSENCE_REQUESTED, NotificationLevel.WARNING)
        email.assert_called_once()
        push.assert_called_once()

    def test_non_digestible_is_delivered_immediately(self) -> None:
        email, push = self._route(NotificationType.REHEARSAL_SCHEDULED, NotificationLevel.INFO)
        email.assert_called_once()
        push.assert_called_once()

    def test_with_the_digest_off_each_report_is_emailed_at_once(self) -> None:
        self.profile.digest_enabled = False
        self.profile.save(update_fields=["digest_enabled"])
        email, push = self._route(NotificationType.ATTENDANCE_SUBMITTED, NotificationLevel.INFO)
        email.assert_called_once()
        push.assert_called_once()

    def test_a_stored_email_off_holds_with_the_digest_off(self) -> None:
        # The row 0024 keeps for a digest-off manager: switching the digest off
        # never meant one e-mail per singer for them.
        self.profile.digest_enabled = False
        self.profile.save(update_fields=["digest_enabled"])
        NotificationPreference.objects.create(
            user=self.user, notification_type=NotificationType.ATTENDANCE_SUBMITTED,
            email_enabled=False, push_enabled=True,
        )
        email, push = self._route(NotificationType.ATTENDANCE_SUBMITTED, NotificationLevel.INFO)
        email.assert_not_called()
        push.assert_called_once()

    def test_router_uses_shared_defaults_when_creating_preference(self) -> None:
        # Materials are preparation, not a commitment: push-on (subscribers only),
        # email-off. The lazily created row must reflect that contract, not the
        # model's blanket True.
        self.profile.digest_enabled = False
        self.profile.save(update_fields=["digest_enabled"])
        email, push = self._route(NotificationType.MATERIAL_UPLOADED, NotificationLevel.INFO)
        email.assert_not_called()
        push.assert_called_once()

        pref = NotificationPreference.objects.get(
            user=self.user,
            notification_type=NotificationType.MATERIAL_UPLOADED,
        )
        self.assertFalse(pref.email_enabled)
        self.assertTrue(pref.push_enabled)


class BriefingRoutingTests(TestCase):
    """A briefing is a delivery shape, not a category.

    Which events it gathers is an accident of how many things the conductor
    changed that week, so honouring the envelope's preference would let the fold
    overrule every per-type choice the reader made. Each item is answered by its
    own type instead.
    """

    EMAIL = "notifications.router.send_notification_email_task.delay"
    PUSH = "notifications.router.send_push_notification_task.delay"

    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(
            username="br-route", email="br-route@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)

    def _briefing(self, *, with_calendar: bool = True) -> dict:
        return {
            "project_id": "8d79e557-2d1d-4c03-8454-cdc1b8da960d",
            "project_name": "Requiem",
            "note": "",
            "items": [
                {
                    "subject_type": "REHEARSAL",
                    "kind": "CHANGED",
                    "notification_type": NotificationType.REHEARSAL_UPDATED,
                    "level": NotificationLevel.WARNING,
                    "metadata": {"project_name": "Requiem"},
                },
                {
                    "subject_type": "CASTING",
                    "kind": "CREATED",
                    "notification_type": NotificationType.PIECE_CASTING_ASSIGNED,
                    "level": NotificationLevel.INFO,
                    "metadata": {"piece_title": "Pie Jesu", "voice_line": "S1"},
                },
            ],
            "ics": (
                [{"kind": "rehearsal", "uid": "r1@voct", "start": "x", "end": "y"}]
                if with_calendar else []
            ),
        }

    def _route(self, metadata: dict):
        from notifications.router import NotificationRouter

        with patch(self.EMAIL) as email, patch(self.PUSH) as push:
            NotificationRouter.route(
                recipient_id=str(self.user.id),
                notification_type=NotificationType.PROJECT_BRIEFING,
                metadata=metadata,
                level=NotificationLevel.WARNING,
            )
        return email, push

    def _types(self, mock) -> list[str]:
        return [
            item["notification_type"]
            for item in mock.call_args.kwargs["metadata"]["items"]
        ]

    def test_each_channel_carries_only_the_items_enabled_on_it(self) -> None:
        # Casting and rehearsals now share one group, so a divergence has to be
        # asked for — which is the case that matters anyway: a reader who
        # deliberately silenced one member of a group expects that to hold however
        # the news happens to travel.
        NotificationPreference.objects.create(
            user=self.user,
            notification_type=NotificationType.PIECE_CASTING_ASSIGNED,
            email_enabled=False,
            push_enabled=True,
        )

        email, push = self._route(self._briefing())

        self.assertEqual(self._types(email), [NotificationType.REHEARSAL_UPDATED])
        self.assertEqual(
            self._types(push),
            [NotificationType.REHEARSAL_UPDATED, NotificationType.PIECE_CASTING_ASSIGNED],
        )

    def test_a_channel_with_nothing_enabled_is_not_written_to(self) -> None:
        for notification_type in (
            NotificationType.REHEARSAL_UPDATED,
            NotificationType.PIECE_CASTING_ASSIGNED,
        ):
            NotificationPreference.objects.create(
                user=self.user, notification_type=notification_type,
                email_enabled=False, push_enabled=True,
            )

        email, push = self._route(self._briefing())

        # Turning both off must not be overridden by the envelope's own tier — the
        # bypass this routing exists to close.
        email.assert_not_called()
        push.assert_called_once()

    def test_the_calendar_is_dropped_when_a_rehearsal_is_filtered_out(self) -> None:
        NotificationPreference.objects.create(
            user=self.user, notification_type=NotificationType.REHEARSAL_UPDATED,
            email_enabled=False, push_enabled=False,
        )
        # Stated explicitly so the e-mail channel still has something to carry and
        # the dropped rehearsal is what the assertion is about.
        NotificationPreference.objects.create(
            user=self.user, notification_type=NotificationType.PIECE_CASTING_ASSIGNED,
            email_enabled=True, push_enabled=True,
        )

        email, push = self._route(self._briefing())

        # The events were lifted out of their items at publication, so they cannot
        # be matched back one by one. An attachment naming a rehearsal this copy
        # never mentions would put a phantom date in the reader's diary.
        self.assertEqual(self._types(email), [NotificationType.PIECE_CASTING_ASSIGNED])
        self.assertEqual(email.call_args.kwargs["metadata"]["ics"], [])
        # Push carries no attachment at all, so nothing to strip there.
        self.assertEqual(self._types(push), [NotificationType.PIECE_CASTING_ASSIGNED])

    def test_the_calendar_survives_when_every_rehearsal_survives(self) -> None:
        email, _push = self._route(self._briefing())
        self.assertEqual(len(email.call_args.kwargs["metadata"]["ics"]), 1)

    def test_the_briefing_mints_no_preference_rows(self) -> None:
        self._route(self._briefing())

        # A briefing merely *mentioning* a type must not create a row for it —
        # that would freeze today's default as the reader's stated choice.
        self.assertFalse(
            NotificationPreference.objects.filter(user=self.user).exists()
        )

    def test_the_briefing_is_not_offered_as_a_preference(self) -> None:
        self.client.force_login(self.user)
        response = self.client.get("/api/notifications/preferences/")

        self.assertEqual(response.status_code, 200)
        offered = {row["notification_type"] for row in response.json()["preferences"]}
        self.assertNotIn(NotificationType.PROJECT_BRIEFING.value, offered)
        # The events it gathers are still individually addressable — that is the
        # whole point of routing per item.
        self.assertIn(NotificationType.REHEARSAL_UPDATED.value, offered)
        self.assertIn(NotificationType.PIECE_CASTING_ASSIGNED.value, offered)


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    FRONTEND_URL="https://voctensemble.com",
    SITE_URL="https://voctensemble.com/panel",
)
class DigestSweepTests(TestCase):
    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(
            username="maestro", email="maestro@test.pl", password="pw123456", first_name="Maestro"
        )
        self.profile = UserProfile.objects.create(
            user=self.user, role=AppRole.MANAGER, digest_enabled=True,
            language="en", timezone="Europe/Warsaw",
        )
        # Pin digest_hour to "now" so the sweep fires this run.
        self._tz = ZoneInfo("Europe/Warsaw")
        self.profile.digest_hour = timezone.now().astimezone(self._tz).hour
        self.profile.save(update_fields=["digest_hour"])

    def _notif(self, ntype: str, meta: dict, level: str = NotificationLevel.INFO) -> Notification:
        return Notification.objects.create(
            recipient=self.user, notification_type=ntype, level=level, metadata=meta
        )

    def _sweep(self):
        from notifications.tasks import send_notification_digests
        return send_notification_digests()

    def test_digest_groups_items_and_sends_once(self) -> None:
        self._notif(NotificationType.ATTENDANCE_SUBMITTED,
                    {"artist_name": "Ada", "project_name": "Requiem", "action_details": "Present"})
        self._notif(NotificationType.ABSENCE_REQUESTED,
                    {"artist_name": "Bo", "project_name": "Requiem", "rehearsal_date": "19.06"})

        result = self._sweep()
        self.assertEqual(result["sent"], 1)
        self.assertEqual(len(mail.outbox), 1)
        msg = cast(EmailMultiAlternatives, mail.outbox[0])
        self.assertIn("2", msg.subject)
        html = str(msg.alternatives[0][0])
        self.assertIn("Ada", html)
        self.assertIn("Bo", html)
        self.assertIn("/panel/settings/notifications", html)  # footer prefs link

        self.profile.refresh_from_db()
        self.assertIsNotNone(self.profile.last_digest_sent_at)

    def test_a_row_reads_as_the_push_headline_with_the_evening_and_the_note(self) -> None:
        moment = {"starts_at": "2031-06-19T18:15:00+02:00", "timezone": "Europe/Warsaw"}
        self._notif(NotificationType.ATTENDANCE_SUBMITTED, {
            "artist_name": "Ada Nowak", "project_name": "Requiem",
            "status": "LATE", "minutes_late": 15, **moment,
        })
        self._notif(NotificationType.ABSENCE_REQUESTED, {
            "artist_name": "Bo Lis", "project_name": "Requiem",
            "status": "ABSENT", "excuse_note": "Flu", **moment,
        })
        self._notif(NotificationType.PARTICIPATION_RESPONSE, {
            "artist_name": "Cy Wolf", "project_name": "Requiem",
            "status": "DEC", "previous_status": "CON", "event_kind": "MASS", **moment,
        })

        self._sweep()
        text = str(cast(EmailMultiAlternatives, mail.outbox[0]).body)
        self.assertIn("Ada Nowak will be about 15 min late", text)
        self.assertIn("Rehearsal — Thursday, 19 June 2031 at 18:15", text)
        # The note sits beside the evening rather than replacing it.
        self.assertIn("Rehearsal — Thursday, 19 June 2031 at 18:15 · “Flu”", text)
        self.assertIn("Cy Wolf is withdrawing", text)
        self.assertIn("Mass — Thursday, 19 June 2031 at 18:15", text)

    def test_no_items_sends_nothing(self) -> None:
        self.assertEqual(self._sweep()["sent"], 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_idempotent_within_the_day(self) -> None:
        self._notif(NotificationType.ATTENDANCE_SUBMITTED,
                    {"artist_name": "Ada", "project_name": "Requiem"})
        self._sweep()
        self._sweep()
        self.assertEqual(len(mail.outbox), 1)

    def test_warning_items_are_not_in_digest(self) -> None:
        # A WARNING participation decline is delivered in real time, not digested.
        self._notif(NotificationType.PARTICIPATION_RESPONSE,
                    {"artist_name": "Cy", "project_name": "Requiem"}, level=NotificationLevel.WARNING)
        self.assertEqual(self._sweep()["sent"], 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_hour_mismatch_skips(self) -> None:
        self.profile.digest_hour = (timezone.now().astimezone(self._tz).hour + 1) % 24
        self.profile.save(update_fields=["digest_hour"])
        self._notif(NotificationType.ATTENDANCE_SUBMITTED, {"artist_name": "Ada"})
        self.assertEqual(self._sweep()["sent"], 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_inactive_account_is_skipped_by_digest(self) -> None:
        # A not-yet-activated account is excluded from the digest sweep, matching
        # the real-time notification-email gate.
        self.user.is_active = False
        self.user.save(update_fields=["is_active"])
        self._notif(NotificationType.ATTENDANCE_SUBMITTED,
                    {"artist_name": "Ada", "project_name": "Requiem"})
        self.assertEqual(self._sweep()["sent"], 0)
        self.assertEqual(len(mail.outbox), 0)


class PreferenceDtoTests(SimpleTestCase):
    """SMS channel is fully removed from the preference contract."""

    def test_sms_field_is_rejected(self) -> None:
        from notifications.dtos import NotificationPreferenceUpdateDTO
        with self.assertRaises(ValidationError):
            NotificationPreferenceUpdateDTO(  # type: ignore[call-arg]
                user_id=1, notification_type="MESSAGE_RECEIVED", sms_enabled=True,
            )

    def test_email_only_toggle_is_valid(self) -> None:
        from notifications.dtos import NotificationPreferenceUpdateDTO
        dto = NotificationPreferenceUpdateDTO(
            user_id=1, notification_type="MESSAGE_RECEIVED", email_enabled=False,
        )
        self.assertFalse(dto.email_enabled)

    def test_requires_at_least_one_channel(self) -> None:
        from notifications.dtos import NotificationPreferenceUpdateDTO
        with self.assertRaises(ValidationError):
            NotificationPreferenceUpdateDTO(user_id=1, notification_type="MESSAGE_RECEIVED")


class ESPTrackingTests(TestCase):
    """Anymail bounce/complaint webhook → address suppression."""

    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(
            username="b1", email="bounce@test.pl", password="pw123456"
        )
        self.profile = UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)

    def _fire(self, **kw) -> None:
        from notifications.signals import handle_esp_tracking
        base = {"recipient": self.user.email, "event_type": "", "reject_reason": None}
        base.update(kw)
        handle_esp_tracking(sender=None, event=SimpleNamespace(**base), esp_name="resend")
        self.profile.refresh_from_db()

    def test_hard_bounce_marks_undeliverable(self) -> None:
        self._fire(event_type="bounced", reject_reason="invalid")
        self.assertTrue(self.profile.email_undeliverable)

    def test_spam_complaint_marks_undeliverable(self) -> None:
        self._fire(event_type="complained")
        self.assertTrue(self.profile.email_undeliverable)

    def test_soft_bounce_does_not_suppress(self) -> None:
        self._fire(event_type="bounced", reject_reason="timed_out")
        self.assertFalse(self.profile.email_undeliverable)

    def test_unsubscribe_opts_out_of_operational(self) -> None:
        self._fire(event_type="unsubscribed")
        self.assertFalse(self.profile.email_notifications_enabled)
        self.assertFalse(self.profile.email_undeliverable)


class ESPTrackingNoticeListTests(TestCase):
    """
    The same webhook for an address that has no user row at all: a concert notice
    subscriber. A member's bounce sets a flag and leaves the account standing, because the
    relationship survives a dead mailbox. Here the mailbox IS the relationship, so the only
    honest answer is to end the consent — and to be able to show that we did.
    """

    ADDRESS = "reader@example.com"

    def setUp(self) -> None:
        NoticeListService.subscribe(email=self.ADDRESS, locale="pl", surface="web:koncerty")
        NoticeListService.confirm(self._row().confirm_token or "")

    def _row(self) -> ConcertNoticeSubscription:
        return ConcertNoticeSubscription.all_objects.get(email=self.ADDRESS)

    def _fire(self, **kw) -> None:
        from notifications.signals import handle_esp_tracking
        base = {"recipient": self.ADDRESS, "event_type": "", "reject_reason": None}
        base.update(kw)
        handle_esp_tracking(sender=None, event=SimpleNamespace(**base), esp_name="resend")

    def _assert_withdrawn(self) -> None:
        row = self._row()
        self.assertEqual(row.status, NoticeStatus.UNSUBSCRIBED)
        self.assertIsNotNone(row.unsubscribed_at)
        self.assertEqual(
            list(row.consent_events.order_by("at").values_list("kind", flat=True)),
            [NoticeConsentEventKind.GRANTED, NoticeConsentEventKind.WITHDRAWN],
        )

    def test_spam_complaint_ends_the_public_consent(self) -> None:
        self._fire(event_type="complained")
        self._assert_withdrawn()

    def test_hard_bounce_ends_the_public_consent(self) -> None:
        self._fire(event_type="bounced", reject_reason="invalid")
        self._assert_withdrawn()

    def test_esp_side_unsubscribe_ends_the_public_consent(self) -> None:
        self._fire(event_type="unsubscribed")
        self._assert_withdrawn()

    def test_a_soft_bounce_leaves_the_consent_standing(self) -> None:
        """A deferral is the mail system being busy, not the reader saying anything."""
        self._fire(event_type="bounced", reject_reason="timed_out")
        self.assertEqual(self._row().status, NoticeStatus.CONFIRMED)

    def test_an_event_for_a_stranger_writes_nothing(self) -> None:
        self._fire(recipient="nobody@example.com", event_type="complained")
        self.assertEqual(self._row().status, NoticeStatus.CONFIRMED)

    def test_a_second_complaint_does_not_log_a_second_withdrawal(self) -> None:
        """The webhook may deliver twice; the consent log is evidence, not a counter."""
        self._fire(event_type="complained")
        self._fire(event_type="complained")

        self.assertEqual(
            self._row().consent_events.filter(
                kind=NoticeConsentEventKind.WITHDRAWN,
            ).count(),
            1,
        )


class NotificationBadgeSeenTests(APITestCase):
    """The bell badge tracks 'new since seen': opening the centre (mark-seen)
    clears `new_count` without touching per-item read state (`unread_count`)."""

    UNREAD_COUNT_URL = "/api/notifications/unread-count/"
    MARK_SEEN_URL = "/api/notifications/mark-seen/"

    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username="seer", email="seer@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.client.force_authenticate(self.user)

    def _notify(self) -> Notification:
        return Notification.objects.create(
            recipient=self.user,
            notification_type=NotificationType.REHEARSAL_REMINDER,
            level=NotificationLevel.INFO,
            metadata={},
        )

    def test_unread_count_reports_unread_and_new(self) -> None:
        self._notify()
        self._notify()
        resp = self.client.get(self.UNREAD_COUNT_URL)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["unread_count"], 2)
        self.assertEqual(resp.data["new_count"], 2)

    def test_mark_seen_clears_new_but_keeps_unread(self) -> None:
        self._notify()
        self.client.post(self.MARK_SEEN_URL)
        self.user.profile.refresh_from_db()
        self.assertIsNotNone(self.user.profile.notifications_seen_at)
        resp = self.client.get(self.UNREAD_COUNT_URL)
        self.assertEqual(resp.data["unread_count"], 1)  # still unread per-item
        self.assertEqual(resp.data["new_count"], 0)  # but seen → badge cleared

    def test_notification_after_seen_counts_as_new_again(self) -> None:
        self.client.post(self.MARK_SEEN_URL)
        self._notify()
        resp = self.client.get(self.UNREAD_COUNT_URL)
        self.assertEqual(resp.data["new_count"], 1)


class EventTimeMetadataTests(SimpleTestCase):
    """The canonical event-moment contract: structured ISO in, localized display
    out, with legacy and malformed inputs degrading gracefully and never leaking
    a raw ISO timestamp into channel copy."""

    def test_normalize_timezone_name_walks_the_fallback_chain(self) -> None:
        from .time_metadata import normalize_timezone_name

        self.assertEqual(normalize_timezone_name("Europe/Warsaw", "UTC"), "Europe/Warsaw")
        self.assertEqual(normalize_timezone_name(None, "Europe/Warsaw"), "Europe/Warsaw")
        self.assertEqual(normalize_timezone_name("", "Europe/Warsaw"), "Europe/Warsaw")
        # Both the requested and the domain fallback are invalid → safe UTC.
        self.assertEqual(normalize_timezone_name("Invalid/Zone", "Also/Invalid"), "UTC")

    def test_format_event_time_renders_in_venue_timezone(self) -> None:
        from .time_metadata import format_event_time

        value = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)
        self.assertEqual(format_event_time(value, "Europe/Warsaw", "UTC"), "19.06.2026, 19:00")

    def test_format_event_time_tolerates_naive_datetime(self) -> None:
        from .time_metadata import format_event_time

        # A naive value must not raise; it is rendered as-is in the canonical format.
        rendered = format_event_time(datetime(2026, 6, 19, 17, 0), "Europe/Warsaw", "UTC")
        self.assertEqual(rendered, "19.06.2026, 17:00")

    def test_display_event_time_prefers_the_iso_moment_over_stored_copy(self) -> None:
        from .time_metadata import display_event_time

        # A past date keeps the assertion deterministic: the relative wording and
        # the year are both resolved against "now" at render time.
        meta = {
            "starts_at": "2020-06-19T17:00:00+00:00",
            "starts_at_display": "19.06.2020, 19:00",
            "timezone": "Europe/Warsaw",
        }
        # The stored display string is frozen at emission time and shared by every
        # recipient, so the ISO moment outranks it — that is what lets the copy
        # render in the reader's own language.
        with translation.override("en"):
            self.assertEqual(
                display_event_time(meta, "starts_at"), "Friday, 19 June 2020 at 19:00"
            )
        with translation.override("pl"):
            self.assertEqual(
                display_event_time(meta, "starts_at"), "piątek, 19 czerwca 2020 o 19:00"
            )
        # A multi-day range has no single moment to render, so its copy stands.
        self.assertEqual(display_event_time({"date_range_display": "19-21 June"}), "19-21 June")

    def test_display_event_time_formats_iso_in_timezone_without_leaking_raw(self) -> None:
        from .time_metadata import display_event_time

        with translation.override("en"):
            meta = {"starts_at": "2020-06-19T17:00:00+00:00", "timezone": "Europe/Warsaw"}
            rendered = display_event_time(meta)
            self.assertEqual(rendered, "Friday, 19 June 2020 at 19:00")
            self.assertNotIn("T", rendered)
            # A trailing-Z ISO value is normalized the same way.
            self.assertEqual(
                display_event_time(
                    {"starts_at": "2020-06-19T17:00:00Z", "timezone": "Europe/Warsaw"}
                ),
                "Friday, 19 June 2020 at 19:00",
            )

    def test_display_event_time_survives_bad_timezone(self) -> None:
        from .time_metadata import display_event_time

        meta = {"starts_at": "2020-06-19T17:00:00+00:00", "timezone": "Invalid/Zone"}
        # Falls back to the value's own offset (UTC) rather than raising.
        with translation.override("en"):
            self.assertEqual(display_event_time(meta), "Friday, 19 June 2020 at 17:00")

    def test_humanize_event_time_speaks_relative_days(self) -> None:
        from .time_metadata import humanize_event_time

        tomorrow = (timezone.localtime(timezone.now()) + timedelta(days=1)).replace(
            hour=19, minute=0
        )
        with translation.override("en"):
            self.assertEqual(humanize_event_time(tomorrow), "tomorrow at 19:00")
        with translation.override("pl"):
            self.assertEqual(humanize_event_time(tomorrow), "jutro o 19:00")

    def test_display_event_time_falls_back_to_legacy_keys(self) -> None:
        from .time_metadata import display_event_time

        # A legacy display string lives under starts_at (no "T") — treated as copy.
        self.assertEqual(
            display_event_time({"starts_at": "Thu 19 Jun, 19:00"}, "starts_at", "rehearsal_date"),
            "Thu 19 Jun, 19:00",
        )
        self.assertEqual(
            display_event_time({"rehearsal_date": "Thu 19 Jun"}, "starts_at", "rehearsal_date"),
            "Thu 19 Jun",
        )

    def test_display_event_time_returns_empty_when_nothing_is_known(self) -> None:
        from .time_metadata import display_event_time

        self.assertEqual(display_event_time({}, "starts_at", "rehearsal_date"), "")


class NotificationPreferenceSettingsAPITests(APITestCase):
    """The settings matrix (`/api/notifications/preferences/`) advertises the shared
    default contract, hides channel-scoped and role-scoped rows, never leaks one
    user's saved choice, and persists a single-channel toggle without disturbing the
    other channel's default."""

    URL = "/api/notifications/preferences/"

    def _detail_url(self, ntype: str) -> str:
        return f"{self.URL}{ntype}/"

    def setUp(self) -> None:
        self.manager = User.objects.create_user(
            username="pref-mgr", email="pref-mgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        self.artist = User.objects.create_user(
            username="pref-artist", email="pref-artist@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.artist, role=AppRole.ARTIST)

    def _matrix(self, user) -> dict:
        self.client.force_authenticate(user)
        resp = self.client.get(self.URL)
        self.assertEqual(resp.status_code, 200)
        return resp.data

    def _rows(self, user) -> dict[str, dict]:
        return {
            row["notification_type"]: row
            for row in self._matrix(user)["preferences"]
        }

    def test_unpersisted_rows_mirror_the_shared_default_contract(self) -> None:
        rows = self._rows(self.manager)
        for ntype, row in rows.items():
            expected = default_channel_preferences(ntype)
            self.assertEqual(
                (row["email_enabled"], row["push_enabled"]),
                (expected["email_enabled"], expected["push_enabled"]),
                f"{ntype}: settings default diverged from the shared contract",
            )

    def test_inert_and_offplatform_types_are_hidden_from_the_matrix(self) -> None:
        # No per-channel preference to express, so they never appear:
        #  CHANNEL_MESSAGE (per-channel push), NOTIFICATION_READ_RECEIPT (in-app
        #  only — never routed), CONTRACT_ISSUED (issued off-platform for now),
        #  SYSTEM_ALERT (no emitter yet, so the toggle would govern nothing).
        rows = self._rows(self.manager)
        for hidden in (
            NotificationType.CHANNEL_MESSAGE.value,
            NotificationType.NOTIFICATION_READ_RECEIPT.value,
            NotificationType.CONTRACT_ISSUED.value,
            NotificationType.SYSTEM_ALERT.value,
        ):
            self.assertNotIn(hidden, rows)

    def test_rows_carry_recommended_baseline_matching_the_contract(self) -> None:
        # The client needs the recommended baseline to flag "at default" rows and
        # offer Restore-recommended without re-deriving the backend policy.
        for ntype, row in self._rows(self.manager).items():
            expected = default_channel_preferences(ntype)
            self.assertEqual(
                (row["recommended_email"], row["recommended_push"]),
                (expected["email_enabled"], expected["push_enabled"]),
                f"{ntype}: recommended baseline diverged from the shared contract",
            )

    def test_manager_only_rows_are_hidden_from_artists(self) -> None:
        manager_only = {
            NotificationType.PARTICIPATION_RESPONSE.value,
            NotificationType.ATTENDANCE_SUBMITTED.value,
            NotificationType.ABSENCE_REQUESTED.value,
            # Only someone who may publish can answer an unpublished queue, and a
            # singer shown the row would read it as news about their own concert.
            NotificationType.ANNOUNCEMENT_PENDING.value,
        }
        artist_rows = self._rows(self.artist)
        self.assertTrue(manager_only.isdisjoint(artist_rows))
        self.assertTrue(manager_only.issubset(self._rows(self.manager)))

    def test_persisted_choice_overrides_the_default(self) -> None:
        # Casting email defaults ON since it joined the commitments group; a saved
        # opt-out must win over the default.
        NotificationPreference.objects.create(
            user=self.manager,
            notification_type=NotificationType.PIECE_CASTING_ASSIGNED,
            email_enabled=False,
            push_enabled=True,
        )
        row = self._rows(self.manager)[NotificationType.PIECE_CASTING_ASSIGNED.value]
        self.assertFalse(row["email_enabled"])
        self.assertTrue(row["push_enabled"])
        # …and it still reports the baseline it diverges from, so the ledger can
        # mark the row below-recommended rather than looking merely different.
        self.assertTrue(row["recommended_email"])

    def test_single_channel_toggle_seeds_untouched_channel_from_contract(self) -> None:
        # Materials email defaults OFF (≠ model default True). Toggling only push
        # must create the row with email seeded from the SSOT (False), not the
        # model's blanket True — proving the untouched channel follows the contract.
        self.client.force_authenticate(self.manager)
        resp = self.client.patch(
            self._detail_url(NotificationType.MATERIAL_UPLOADED.value),
            {"push_enabled": False},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)

        pref = NotificationPreference.objects.get(
            user=self.manager, notification_type=NotificationType.MATERIAL_UPLOADED
        )
        self.assertFalse(pref.email_enabled)  # untouched channel keeps the SSOT default
        self.assertFalse(pref.push_enabled)

        row = self._rows(self.manager)[NotificationType.MATERIAL_UPLOADED.value]
        self.assertEqual((row["email_enabled"], row["push_enabled"]), (False, False))

    def test_single_channel_toggle_preserves_existing_other_channel(self) -> None:
        # An existing conscious choice on the other channel is never reset by a
        # later single-channel toggle.
        NotificationPreference.objects.create(
            user=self.manager,
            notification_type=NotificationType.REHEARSAL_SCHEDULED,
            email_enabled=True,
            push_enabled=False,  # user deliberately silenced push
        )
        self.client.force_authenticate(self.manager)
        resp = self.client.patch(
            self._detail_url(NotificationType.REHEARSAL_SCHEDULED.value),
            {"email_enabled": False},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)

        pref = NotificationPreference.objects.get(
            user=self.manager, notification_type=NotificationType.REHEARSAL_SCHEDULED
        )
        self.assertFalse(pref.email_enabled)
        self.assertFalse(pref.push_enabled)  # preserved, not reset to the True default

    def test_bulk_put_applies_a_whole_section_in_one_request(self) -> None:
        # Restore-recommended sends the section's target state as one atomic PUT.
        self.client.force_authenticate(self.manager)
        resp = self.client.put(
            self.URL,
            {"preferences": [
                {"notification_type": NotificationType.REHEARSAL_SCHEDULED.value,
                 "email_enabled": False, "push_enabled": False},
                {"notification_type": NotificationType.PIECE_CASTING_ASSIGNED.value,
                 "email_enabled": True, "push_enabled": True},
            ]},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)

        scheduled = NotificationPreference.objects.get(
            user=self.manager, notification_type=NotificationType.REHEARSAL_SCHEDULED
        )
        casting = NotificationPreference.objects.get(
            user=self.manager, notification_type=NotificationType.PIECE_CASTING_ASSIGNED
        )
        self.assertEqual((scheduled.email_enabled, scheduled.push_enabled), (False, False))
        self.assertEqual((casting.email_enabled, casting.push_enabled), (True, True))

    def test_bulk_put_rejects_an_empty_payload(self) -> None:
        self.client.force_authenticate(self.manager)
        resp = self.client.put(self.URL, {"preferences": []}, format="json")
        self.assertEqual(resp.status_code, 400)


class PreferenceGroupPolicyTests(SimpleTestCase):
    """The group map is the SSOT the ledger and the router both read.

    These cover the invariants that make a *group* control honest: it governs
    every type it claims to, it promises only what its members share, and no type
    is left outside the map where it would render its raw English Django label.
    """

    def test_every_notification_type_is_placed_exactly_once(self) -> None:
        from .delivery import assert_preference_policy_is_coherent
        assert_preference_policy_is_coherent()

    def test_a_group_governs_what_it_promises(self) -> None:
        # The whole premise of one switch over several types: every member must
        # already answer the way the group's control says it does, or the reader
        # is shown a position their events do not hold. No group is exempt — a
        # type that disagrees with its neighbours gets its own group, not an
        # override.
        from .delivery import PREFERENCE_GROUPS, default_channel_preferences

        for group in PREFERENCE_GROUPS:
            for ntype in group.types:
                defaults = default_channel_preferences(ntype)
                self.assertEqual(
                    (defaults["email_enabled"], defaults["push_enabled"]),
                    (group.email, group.push),
                    f"{ntype} does not follow its own group '{group.id}'",
                )

    def test_the_safety_net_is_a_group_of_its_own(self) -> None:
        # Splitting it out is what let every group carry a switch. Two things
        # have to survive the split: the net keeps the inbox it needs, and what is
        # left in `team` is exactly what the daily digest batches — which is the
        # reason `team` is declared last, directly above the digest control.
        from .delivery import (
            DIGESTIBLE_TYPES,
            GROUP_OF_TYPE,
            PREFERENCE_GROUPS,
            default_channel_preferences,
        )

        self.assertEqual(GROUP_OF_TYPE[NotificationType.ANNOUNCEMENT_PENDING], "safety_net")
        self.assertTrue(
            default_channel_preferences(NotificationType.ANNOUNCEMENT_PENDING)["email_enabled"]
        )

        team = next(group for group in PREFERENCE_GROUPS if group.id == "team")
        self.assertEqual(set(team.types), set(DIGESTIBLE_TYPES))
        self.assertIs(PREFERENCE_GROUPS[-1], team)

    def test_a_debrief_is_not_batched_with_the_routine_reports(self) -> None:
        """The second split off team ops, for the same reason as the first.

        A debrief is written once, only for an evening somebody other than the
        conductor ran, and it is the one manager-facing thing worth reaching him
        the same night. Held in the digest it would arrive at breakfast, folded
        between attendance rows — so it gets a group that can say `True`.
        """
        from .delivery import (
            DIGESTIBLE_TYPES,
            GROUP_OF_TYPE,
            default_channel_preferences,
            is_digestible,
        )

        self.assertEqual(
            GROUP_OF_TYPE[NotificationType.REHEARSAL_DEBRIEF_POSTED], "debriefs",
        )
        self.assertNotIn(NotificationType.REHEARSAL_DEBRIEF_POSTED, DIGESTIBLE_TYPES)
        self.assertFalse(
            is_digestible(
                NotificationType.REHEARSAL_DEBRIEF_POSTED, NotificationLevel.INFO,
            )
        )
        self.assertEqual(
            default_channel_preferences(NotificationType.REHEARSAL_DEBRIEF_POSTED),
            {"email_enabled": True, "push_enabled": True},
        )

    def test_casting_is_a_commitment(self) -> None:
        # The load-bearing move of the group rewrite. "You now sing S2 instead of
        # S1" changes what the reader has to prepare, so it travels with the moved
        # rehearsal rather than with the new sheet music.
        from .delivery import GROUP_OF_TYPE, default_channel_preferences

        for ntype in (
            NotificationType.PIECE_CASTING_ASSIGNED,
            NotificationType.PIECE_CASTING_UPDATED,
        ):
            self.assertEqual(GROUP_OF_TYPE[ntype], "commitments")
            self.assertTrue(default_channel_preferences(ntype)["email_enabled"])

    def test_an_absence_verdict_is_a_request_and_stays_out_of_the_inbox(self) -> None:
        # The one commitment whose reader is guaranteed to come back and look:
        # they filed the request in the app. Both directions share the group, so
        # the arrival of an e-mail can never itself be the verdict.
        from .delivery import GROUP_OF_TYPE, default_channel_preferences

        for ntype in (
            NotificationType.ABSENCE_APPROVED,
            NotificationType.ABSENCE_REJECTED,
        ):
            self.assertEqual(GROUP_OF_TYPE[ntype], "requests")
            self.assertFalse(default_channel_preferences(ntype)["email_enabled"])
            self.assertTrue(default_channel_preferences(ntype)["push_enabled"])

    def test_everything_a_briefing_can_carry_shares_one_group(self) -> None:
        # The invariant that retires the fold's bypass in practice. The router
        # still filters a briefing per item — that stays as the enforcement — but
        # while every briefable type shares one control, a reader cannot end up
        # with a preference the fold has to work around.
        #
        # Read from QUEUEABLE_TYPES rather than from a list written out here: a
        # list would pass unchanged the day a new emitter starts queueing a type
        # nobody added to it, which is the one case this test exists for.
        from .announcements import QUEUEABLE_TYPES
        from .delivery import GROUP_OF_TYPE

        self.assertEqual(
            {GROUP_OF_TYPE[ntype] for ntype in QUEUEABLE_TYPES},
            {"commitments"},
        )

    def test_queueing_an_undeclared_type_is_refused(self) -> None:
        # The other half of the same invariant: the declaration is only worth
        # something if a type outside it cannot reach the queue.
        from .announcements import queue_broadcast
        from .models import AnnouncementKind, AnnouncementSubject

        with self.assertRaises(ValueError):
            queue_broadcast(
                project=None,  # type: ignore[arg-type]
                subject_type=AnnouncementSubject.PROJECT,
                subject_id="x",
                kind=AnnouncementKind.CHANGED,
                notification_type=NotificationType.MATERIAL_UPLOADED,
            )

    def test_a_type_with_no_control_has_no_group(self) -> None:
        # A group *is* a control, so the types kept out of the ledger are exactly
        # the types outside the group map — one rule, not two lists to keep in step.
        from .delivery import GROUP_OF_TYPE, HIDDEN_FROM_PREFS

        self.assertTrue(HIDDEN_FROM_PREFS.isdisjoint(GROUP_OF_TYPE))
        self.assertIn(NotificationType.PROJECT_BRIEFING.value, HIDDEN_FROM_PREFS)


class PreferenceLedgerShapeTests(APITestCase):
    """What the settings ledger hands the client: groups in render order, and the
    rows behind each one tagged with the group that speaks for them."""

    URL = "/api/notifications/preferences/"

    def setUp(self) -> None:
        self.manager = User.objects.create_user(
            username="ledger-mgr", email="ledger-mgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        self.artist = User.objects.create_user(
            username="ledger-artist", email="ledger-artist@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.artist, role=AppRole.ARTIST)

    def _matrix(self, user) -> dict:
        self.client.force_authenticate(user)
        resp = self.client.get(self.URL)
        self.assertEqual(resp.status_code, 200)
        return resp.data

    def test_groups_arrive_in_render_order_with_the_reader_first(self) -> None:
        matrix = self._matrix(self.manager)
        self.assertEqual(
            [group["id"] for group in matrix["groups"]],
            [
                "commitments", "requests", "messages", "materials",
                "safety_net", "debriefs", "team",
            ],
        )

    def test_every_row_names_a_group_the_response_declares(self) -> None:
        matrix = self._matrix(self.manager)
        declared = {group["id"] for group in matrix["groups"]}
        for row in matrix["preferences"]:
            self.assertIn(row["group"], declared)
        # …and no group arrives empty, which would render as a control over nothing.
        self.assertEqual(declared, {row["group"] for row in matrix["preferences"]})

    def test_every_group_states_the_recommendation_its_control_targets(self) -> None:
        # Every group carries one, because every group has a switch. Team ops says
        # `True` because its e-mail does arrive — as the daily digest, or one per
        # event with the digest off; the ledger must not show it as silent.
        groups = {g["id"]: g for g in self._matrix(self.manager)["groups"]}
        self.assertEqual(
            {gid: group["recommended_email"] for gid, group in groups.items()},
            {
                "commitments": True,
                "requests": False,
                "messages": True,
                "materials": False,
                "safety_net": True,
                "debriefs": True,
                "team": True,
            },
        )

    def test_each_row_agrees_with_the_group_that_speaks_for_it(self) -> None:
        # What the split bought, stated as an invariant rather than as a list of
        # exceptions: a group control can now promise the same thing every row
        # under it promises, on both channels.
        matrix = self._matrix(self.manager)
        groups = {g["id"]: g for g in matrix["groups"]}
        for row in matrix["preferences"]:
            group = groups[row["group"]]
            self.assertEqual(
                (row["recommended_email"], row["recommended_push"]),
                (group["recommended_email"], group["recommended_push"]),
                f"{row['notification_type']} diverges from group '{row['group']}'",
            )

    def test_the_manager_groups_are_absent_entirely_for_an_artist(self) -> None:
        matrix = self._matrix(self.artist)
        declared = {group["id"] for group in matrix["groups"]}
        self.assertTrue(declared.isdisjoint({"team", "safety_net", "debriefs"}))
        self.assertNotIn(
            NotificationType.ANNOUNCEMENT_PENDING.value,
            {row["notification_type"] for row in matrix["preferences"]},
        )


class CastingDefaultReleaseMigrationTests(TestCase):
    """The casting rows the router minted on the reader's behalf.

    Flipping casting e-mail ON is only a default change for someone with no stored
    row — and the router creates one on first delivery. The migration releases
    exactly the rows that hold the old default on both channels, and nothing else.
    """

    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username="casting-default", email="casting-default@test.pl", password="pw123456"
        )

    def _run(self) -> None:
        from importlib import import_module

        from django.apps import apps as global_apps

        # The migration module name is not an identifier, so it is imported rather
        # than `from`-imported. Running the real function keeps this a test of the
        # rule that ships, not of a copy of it.
        migration = import_module(
            "notifications.migrations.0014_release_casting_email_default"
        )
        migration.release_system_seeded_casting_rows(global_apps, None)

    def _pref(self, ntype: str, *, email: bool, push: bool) -> NotificationPreference:
        return NotificationPreference.objects.create(
            user=self.user, notification_type=ntype, email_enabled=email, push_enabled=push,
        )

    def test_a_row_at_the_old_default_is_released(self) -> None:
        self._pref(NotificationType.PIECE_CASTING_ASSIGNED, email=False, push=True)
        self._run()
        # Gone, so the reader floats up to the new default instead of being pinned
        # to a choice the system made for them.
        self.assertFalse(
            NotificationPreference.objects.filter(
                user=self.user, notification_type=NotificationType.PIECE_CASTING_ASSIGNED
            ).exists()
        )

    def test_a_row_expressing_a_real_choice_survives(self) -> None:
        # Push off is an opinion nobody else could have written; the row stays, and
        # with it the e-mail value beside it.
        self._pref(NotificationType.PIECE_CASTING_UPDATED, email=False, push=False)
        self._run()
        pref = NotificationPreference.objects.get(
            user=self.user, notification_type=NotificationType.PIECE_CASTING_UPDATED
        )
        self.assertEqual((pref.email_enabled, pref.push_enabled), (False, False))

    def test_no_other_type_is_touched(self) -> None:
        self._pref(NotificationType.MATERIAL_UPLOADED, email=False, push=True)
        self._run()
        self.assertTrue(
            NotificationPreference.objects.filter(
                user=self.user, notification_type=NotificationType.MATERIAL_UPLOADED
            ).exists()
        )


class AnnouncementNudgeCopyTests(SimpleTestCase):
    """How the queue's safety net reads.

    The nudge exists to be answered, so most of what matters here is that it lands
    the reader on the review sheet in one tap and states honest numbers on the way.
    """

    META: ClassVar[dict[str, object]] = {
        "project_id": "8d79e557-2d1d-4c03-8454-cdc1b8da960d",
        "project_name": "Requiem",
        "change_count": 3,
        "recipient_count": 12,
        "waiting_hours": 26,
    }

    def _build(self, **overrides):
        return MessageContentBuilder.build(
            NotificationType.ANNOUNCEMENT_PENDING,
            NotificationLevel.WARNING,
            {**self.META, **overrides},
            is_manager=True,
        )

    def test_the_link_opens_the_review_sheet_not_just_the_project(self) -> None:
        """A nudge that lands the reader somewhere they still have to go looking is
        the same silence with extra steps."""
        with translation.override("en"):
            content = self._build()
        self.assertEqual(
            content.url_path,
            f"/panel/projects/{self.META['project_id']}?announce=1",
        )
        self.assertEqual(content.actions[0].url, content.url_path)

    def test_the_tag_is_per_project_so_a_second_nudge_replaces_the_first(self) -> None:
        with translation.override("en"):
            first = self._build()
            again = self._build(change_count=5, waiting_hours=50)
            other = self._build(project_id="0f2b1c64-1111-4c03-8454-cdc1b8da960d")
        self.assertEqual(first.tag, again.tag)
        self.assertNotEqual(first.tag, other.tag)

    def test_waiting_reads_in_hours_below_two_days_and_days_beyond(self) -> None:
        with translation.override("en"):
            self.assertIn("26 hours", self._build(waiting_hours=26).body)
            self.assertIn("3 days", self._build(waiting_hours=74).body)

    def test_a_queue_just_over_the_fuse_never_reads_as_zero(self) -> None:
        """Integer hours floor to 0 inside the first hour, and "waiting 0 hours"
        would read as a bug in the very message meant to restore trust."""
        with translation.override("en"):
            self.assertIn("1 hour", self._build(waiting_hours=0).body)

    def test_polish_gets_all_three_plural_forms(self) -> None:
        """The count is the title's subject, so the verb agrees with it too."""
        with translation.override("pl"):
            one = self._build(change_count=1).title
            few = self._build(change_count=3).title
            many = self._build(change_count=5).title
        self.assertIn("1 zmiana czeka", one)
        self.assertIn("3 zmiany czekają", few)
        self.assertIn("5 zmian czeka", many)

    def test_the_project_is_named_on_every_surface(self) -> None:
        with translation.override("en"):
            content = self._build()
        self.assertIn("Requiem", content.title)
        self.assertIn("Requiem", content.subject)
        self.assertIn("Requiem", content.email_lead)
        self.assertIn("Requiem", next(row.value for row in content.details))

    def test_a_cast_of_nobody_leaves_the_row_out_rather_than_saying_zero(self) -> None:
        with translation.override("en"):
            labels = [row.label for row in self._build(recipient_count=0).details]
        self.assertNotIn("Not yet notified", labels)

    def test_what_waits_is_the_notification_not_the_change(self) -> None:
        """The changes are already in the app; only the message about them waits.
        Saying the cast "doesn't know" turns a pending notification into an
        emergency, and makes discarding it sound like hiding the change."""
        with translation.override("pl"):
            content = self._build()
        self.assertIn("Obsada nie dostała jeszcze powiadomienia", content.body)
        self.assertIn("widzi już w aplikacji", content.email_lead)
        self.assertIn("zmiany zostaną w aplikacji", content.email_lead)


class TestPushHonestyTests(APITestCase):
    """The diagnostic push may only report what actually arrived.

    This is the one call whose entire purpose is to answer "does push work for
    me?", and the settings tab offers to drop the member's e-mail on the strength
    of that answer. Counting attempts would make a subscription the browser has
    already discarded look like proof of reachability — the exact failure the
    offer exists to avoid.
    """

    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username="push-honest", email="push-honest@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST, language="en")
        PushDevice.objects.create(
            user=self.user,
            registration_token="https://push.example/endpoint-1",
            p256dh_key="key",
            auth_key="auth",
            device_type=DeviceType.WEB,
        )

    def test_a_delivered_push_is_counted(self) -> None:
        with patch("notifications.push_service.webpush", return_value=None):
            outcome = PushDispatcherService.send_test_push(self.user)
        self.assertEqual((outcome.devices, outcome.delivered), (1, 1))

    def test_a_stale_subscription_reports_zero_rather_than_one(self) -> None:
        # 410 Gone: the browser dropped this subscription. Before the count was
        # honest this returned 1 while quietly deactivating the device, so the
        # tab would have offered to mute e-mail for a member push cannot reach.
        gone = WebPushException("gone", response=SimpleNamespace(status_code=410))
        with patch("notifications.push_service.webpush", side_effect=gone):
            self.assertEqual(PushDispatcherService.send_test_push(self.user).delivered, 0)
        self.assertFalse(
            PushDevice.objects.get(user=self.user).is_active,
            "a 410 must still invalidate the device, count or no count",
        )

    def test_a_transport_error_that_is_not_staleness_also_reports_zero(self) -> None:
        # A 500 from the push service leaves the subscription valid, so the device
        # stays active — but nothing arrived, and "delivered" must say so.
        boom = WebPushException("boom", response=SimpleNamespace(status_code=500))
        with patch("notifications.push_service.webpush", side_effect=boom):
            outcome = PushDispatcherService.send_test_push(self.user)
        # A device that was offered the push and refused it is not the same story
        # as no device at all — the endpoint answers the two apart.
        self.assertEqual((outcome.devices, outcome.delivered), (1, 0))
        self.assertTrue(PushDevice.objects.get(user=self.user).is_active)

    def test_a_member_with_no_device_reports_zero(self) -> None:
        PushDevice.objects.filter(user=self.user).delete()
        outcome = PushDispatcherService.send_test_push(self.user)
        self.assertEqual((outcome.devices, outcome.delivered), (0, 0))

    def test_the_endpoint_names_which_zero_it_hit(self) -> None:
        self.client.force_authenticate(user=self.user)

        boom = WebPushException("boom", response=SimpleNamespace(status_code=500))
        with patch("notifications.push_service.webpush", side_effect=boom):
            refused = self.client.post("/api/notifications/devices/test/")
        self.assertEqual(refused.status_code, 502)
        self.assertEqual(refused.data["reason"], "undeliverable")

        PushDevice.objects.filter(user=self.user).delete()
        missing = self.client.post("/api/notifications/devices/test/")
        self.assertEqual(missing.status_code, 409)
        self.assertEqual(missing.data["reason"], "no_devices")

    def test_a_network_outage_answers_undeliverable_rather_than_500(self) -> None:
        self.client.force_authenticate(user=self.user)

        with patch(
            "notifications.push_service.webpush",
            side_effect=requests.ConnectionError("connection reset"),
        ):
            resp = self.client.post("/api/notifications/devices/test/")

        self.assertEqual(resp.status_code, 502)
        self.assertEqual(resp.data["reason"], "undeliverable")


class PushDeviceHealthTests(TestCase):
    """`is_active` is what the device count, `has_push` and the e-mail fallback
    read, so it has to mean "push reaches this". A refusal that never ends must
    eventually say so; a network error, which says nothing about the
    subscription, must neither count nor let a retry push the same notice twice."""

    WEBPUSH = "notifications.push_service.webpush"
    FALLBACK_EMAIL = "notifications.email_tasks.send_notification_email_task.delay"
    PHONE = "https://push.example/phone"
    LAPTOP = "https://push.example/laptop"

    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username="push-health", email="push-health@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST, language="en")
        for token in (self.PHONE, self.LAPTOP):
            PushDevice.objects.create(
                user=self.user, registration_token=token,
                p256dh_key="key", auth_key="auth", device_type=DeviceType.WEB,
            )

    def _device(self, token: str) -> PushDevice:
        return PushDevice.objects.get(registration_token=token)

    def _dispatch(self) -> int:
        return PushDispatcherService.dispatch_to_user(
            recipient_id=str(self.user.id),
            notification_type=NotificationType.REHEARSAL_REMINDER,
            metadata={"project_name": "Requiem"},
        )

    def _run_task(self, *, retries: int = 0):
        from notifications.tasks import send_push_notification_task
        return send_push_notification_task.apply(
            kwargs={
                "recipient_id": str(self.user.id),
                "notification_type": NotificationType.REHEARSAL_REMINDER,
                "metadata": {"project_name": "Requiem"},
                "email_fallback": {"template_name": "transactional", "metadata": {}},
            },
            retries=retries,
        )

    @staticmethod
    def _failing_for(token: str, exc: Exception):
        def send(*, subscription_info: dict[str, Any], **_kwargs: Any) -> None:
            if subscription_info["endpoint"] == token:
                raise exc
        return send

    def test_partial_network_failure_neither_raises_nor_retries(self) -> None:
        # The phone already has the notice; a retry would push it a second time.
        outage = self._failing_for(self.LAPTOP, requests.ConnectionError("reset"))
        with patch(self.WEBPUSH, side_effect=outage) as send, \
                patch(self.FALLBACK_EMAIL) as email:
            result = self._run_task()

        self.assertTrue(result.successful())
        self.assertEqual(send.call_count, 2)
        email.assert_not_called()
        self.assertIsNotNone(self._device(self.PHONE).last_delivered_at)
        laptop = self._device(self.LAPTOP)
        self.assertEqual((laptop.consecutive_failures, laptop.is_active), (0, True))

    def test_all_network_failure_raises_so_the_task_retries(self) -> None:
        from celery.exceptions import Retry

        with patch(self.WEBPUSH, side_effect=requests.ConnectionError("down")):
            with self.assertRaises(PushTransportUnavailable):
                self._dispatch()
            with patch(self.FALLBACK_EMAIL) as email, self.assertRaises(Retry):
                self._run_task()
        email.assert_not_called()

    def test_network_errors_never_count_towards_deactivation(self) -> None:
        # One outage is retried four times; counting each attempt would switch
        # off every device of every recipient within two notices.
        PushDevice.objects.update(consecutive_failures=4)
        with patch(self.WEBPUSH, side_effect=requests.Timeout("slow")), \
                self.assertRaises(PushTransportUnavailable):
            self._dispatch()

        for token in (self.PHONE, self.LAPTOP):
            device = self._device(token)
            self.assertEqual((device.consecutive_failures, device.is_active), (4, True))

    def test_a_local_send_error_is_a_refusal_not_an_abandoned_batch(self) -> None:
        # A key the encryption step rejects must not escape the loop: the task
        # would retry and push the notice to the phone again.
        unusable_key = self._failing_for(self.LAPTOP, ValueError("bad p256dh"))
        with patch(self.WEBPUSH, side_effect=unusable_key) as send, \
                patch(self.FALLBACK_EMAIL) as email:
            result = self._run_task()

        self.assertTrue(result.successful())
        self.assertEqual(send.call_count, 2)
        email.assert_not_called()
        self.assertEqual(self._device(self.LAPTOP).consecutive_failures, 1)

    def test_five_refusals_in_a_row_deactivate_the_device(self) -> None:
        forbidden = WebPushException("forbidden", response=SimpleNamespace(status_code=403))
        refusing_laptop = self._failing_for(self.LAPTOP, forbidden)

        with patch(self.WEBPUSH, side_effect=refusing_laptop):
            for _ in range(4):
                self.assertEqual(self._dispatch(), 1)
            self.assertTrue(self._device(self.LAPTOP).is_active)
            self._dispatch()

        laptop = self._device(self.LAPTOP)
        self.assertEqual((laptop.consecutive_failures, laptop.is_active), (5, False))
        self.assertTrue(self._device(self.PHONE).is_active)

        with patch(self.WEBPUSH, return_value=None) as send:
            self._dispatch()
        self.assertEqual(send.call_count, 1, "a deactivated device is not offered the push")

    def test_an_accepted_push_resets_the_count(self) -> None:
        PushDevice.objects.update(consecutive_failures=4)

        with patch(self.WEBPUSH, return_value=None):
            self.assertEqual(self._dispatch(), 2)

        laptop = self._device(self.LAPTOP)
        self.assertEqual(laptop.consecutive_failures, 0)
        self.assertIsNotNone(laptop.last_delivered_at)

    def test_resubscribing_starts_the_count_afresh(self) -> None:
        from .dtos import WebPushSubscribeDTO

        PushDevice.objects.filter(registration_token=self.LAPTOP).update(
            consecutive_failures=5, is_active=False,
        )
        PushDispatcherService.register_web_push(WebPushSubscribeDTO(
            user_id=self.user.id, endpoint=self.LAPTOP,
            p256dh_key="p256dh-key-material", auth_key="auth-secret-value",
        ))

        laptop = self._device(self.LAPTOP)
        self.assertEqual((laptop.consecutive_failures, laptop.is_active), (0, True))

    def test_a_device_without_keys_stops_counting_as_reachable(self) -> None:
        PushDevice.objects.filter(registration_token=self.LAPTOP).update(auth_key=None)

        with patch(self.WEBPUSH, return_value=None):
            self.assertEqual(self._dispatch(), 1)

        self.assertFalse(self._device(self.LAPTOP).is_active)

    def test_an_exhausted_network_retry_spends_the_reserve_once(self) -> None:
        from notifications.tasks import send_push_notification_task

        with patch(self.WEBPUSH, side_effect=requests.ConnectionError("down")), \
                patch(self.FALLBACK_EMAIL) as email, \
                self.assertRaises(PushTransportUnavailable):
            self._run_task(retries=send_push_notification_task.max_retries)

        email.assert_called_once()


class PushEmailOfferStampTests(APITestCase):
    """The offer is a question asked once per account, and the mute is a separate
    fact from having answered."""

    URL = "/api/users/me/seen-push-email-offer/"
    ME = "/api/users/me/"

    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username="offer", email="offer@test.pl", password="pw123456",
            # The profile PATCH validates the whole identity, not the patched
            # field alone, so a nameless fixture 400s for reasons of its own.
            first_name="Jan", last_name="Kowalski",
        )
        self.profile = UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.client.force_authenticate(self.user)

    def test_answering_stamps_the_offer(self) -> None:
        self.assertIsNone(self.profile.push_email_offer_seen_at)
        response = self.client.post(self.URL)
        self.assertEqual(response.status_code, 200)
        self.profile.refresh_from_db()
        self.assertIsNotNone(self.profile.push_email_offer_seen_at)

    def test_the_stamp_is_idempotent(self) -> None:
        self.client.post(self.URL)
        self.profile.refresh_from_db()
        first = self.profile.push_email_offer_seen_at
        self.client.post(self.URL)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.push_email_offer_seen_at, first)

    def test_declining_settles_the_question_without_muting_anything(self) -> None:
        # "Keep e-mail" is a real answer: it must stop the offer returning while
        # leaving delivery exactly as it was.
        self.client.post(self.URL)
        self.profile.refresh_from_db()
        self.assertIsNotNone(self.profile.push_email_offer_seen_at)
        self.assertTrue(self.profile.email_notifications_enabled)

    def test_the_master_switch_travels_both_ways_over_the_profile(self) -> None:
        # The way back matters more than the way out: before this field was
        # exposed, an ESP unsubscribe left a member opted out with no route back
        # inside the app.
        muted = self.client.patch(
            self.ME, {"profile": {"email_notifications_enabled": False}}, format="json"
        )
        self.assertEqual(muted.status_code, 200)
        self.profile.refresh_from_db()
        self.assertFalse(self.profile.email_notifications_enabled)

        restored = self.client.patch(
            self.ME, {"profile": {"email_notifications_enabled": True}}, format="json"
        )
        self.assertEqual(restored.status_code, 200)
        self.profile.refresh_from_db()
        self.assertTrue(self.profile.email_notifications_enabled)

    def test_every_delivery_switch_survives_the_profile_patch(self) -> None:
        # Regression, and it was live: the update DTO forbids unknown keys, and
        # the digest fields were missing from it — so every toggle of the daily
        # digest 400'd and the optimistic UI rolled back, making a setting that
        # had never once saved look merely stubborn. One field is all it takes.
        response = self.client.patch(
            self.ME,
            {"profile": {"digest_enabled": False, "digest_hour": 21}},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.profile.refresh_from_db()
        self.assertFalse(self.profile.digest_enabled)
        self.assertEqual(self.profile.digest_hour, 21)

    def test_patching_one_switch_leaves_its_neighbours_alone(self) -> None:
        # The other half: the view seeds the payload from the stored profile, so
        # a tab that sends a single switch cannot silently reset the rest.
        self.profile.digest_hour = 21
        self.profile.digest_enabled = False
        self.profile.save(update_fields=["digest_hour", "digest_enabled"])

        self.client.patch(
            self.ME, {"profile": {"email_notifications_enabled": False}}, format="json"
        )
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.digest_hour, 21)
        self.assertFalse(self.profile.digest_enabled)
        self.assertFalse(self.profile.email_notifications_enabled)

    def test_the_stamp_cannot_be_set_by_the_client(self) -> None:
        # Server-authoritative, like welcome_seen_at: a client that could write it
        # could also un-ask the question, and the point of the stamp is that the
        # answer is final.
        self.client.patch(
            self.ME,
            {"profile": {"push_email_offer_seen_at": "2020-01-01T00:00:00Z"}},
            format="json",
        )
        self.profile.refresh_from_db()
        self.assertIsNone(self.profile.push_email_offer_seen_at)


class ESPConfigurationGuardTests(SimpleTestCase):
    """
    The boot-time refusal that turns a missing variable back into its own name.

    An empty credential is not caught anywhere downstream: Anymail sends it, and the
    provider answers 401 "App Key is invalid" — pointing at the key rather than at the
    variable that never arrived.
    """

    EMAILLABS = "notifications.emaillabs_backend.EmailBackend"

    def test_a_selected_provider_missing_its_keys_refuses_to_boot(self) -> None:
        from .email_service import assert_esp_is_configured

        with (
            override_settings(EMAIL_BACKEND=self.EMAILLABS, ANYMAIL={}),
            self.assertRaises(ImproperlyConfigured) as caught,
        ):
            assert_esp_is_configured()

        # The message has to name every missing variable, since that name is the answer.
        for variable in ("EMAILLABS_APP_KEY", "EMAILLABS_SECRET_KEY", "EMAILLABS_SMTP_ACCOUNT"):
            self.assertIn(variable, str(caught.exception))

    def test_whitespace_is_not_a_credential(self) -> None:
        """A key pasted out of a web panel with a trailing newline fails the same 401 way."""
        from .email_service import assert_esp_is_configured

        with override_settings(
            EMAIL_BACKEND=self.EMAILLABS,
            ANYMAIL={
                "EMAILLABS_APP_KEY": "  \n",
                "EMAILLABS_SECRET_KEY": "secret",
                "EMAILLABS_SMTP_ACCOUNT": "1.voct.smtp",
            },
        ), self.assertRaises(ImproperlyConfigured) as caught:
            assert_esp_is_configured()

        self.assertIn("EMAILLABS_APP_KEY", str(caught.exception))
        self.assertNotIn("EMAILLABS_SECRET_KEY", str(caught.exception))

    def test_a_fully_configured_provider_passes(self) -> None:
        from .email_service import assert_esp_is_configured

        with override_settings(
            EMAIL_BACKEND=self.EMAILLABS,
            ANYMAIL={
                "EMAILLABS_APP_KEY": "app-key",
                "EMAILLABS_SECRET_KEY": "secret-key",
                "EMAILLABS_SMTP_ACCOUNT": "1.voct.smtp",
            },
        ):
            assert_esp_is_configured()

    def test_a_backend_that_sends_nothing_is_asked_for_nothing(self) -> None:
        """Console and locmem need no keys, and the test suite must not be made to invent them."""
        from .email_service import assert_esp_is_configured

        with override_settings(
            EMAIL_BACKEND="django.core.mail.backends.console.EmailBackend", ANYMAIL={},
        ):
            assert_esp_is_configured()


class EmailLabsPayloadTests(SimpleTestCase):
    """
    What actually goes on the wire to EmailLabs.

    A hand-written ESP integration fails in one direction: quietly, by dropping a
    field the API spells differently. Every assertion here guards a field whose
    loss would raise nothing — the mail would send, missing its unsubscribe
    header, its reply address or its attachment.
    """

    def _payload(self, message: EmailMultiAlternatives):
        from .emaillabs_backend import EmailBackend

        backend = EmailBackend(
            app_key="app-key", secret_key="secret-key", smtp_account="1.voct.smtp",
        )
        return backend.build_message_payload(message, backend.send_defaults)

    def _serialize(self, message: EmailMultiAlternatives) -> dict[str, Any]:
        body = self._payload(message).serialize_data()
        return json.loads(body)

    def _message(self) -> EmailMultiAlternatives:
        message = EmailMultiAlternatives(
            subject="Proba generalna",
            body="Wersja tekstowa",
            from_email="VoctEnsemble <noreply@voctensemble.com>",
            to=["Jan Kowalski <jan@example.com>"],
            reply_to=["rodo@voctensemble.com"],
            headers={
                "List-Unsubscribe": "<https://voctensemble.com/u/abc>",
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
        )
        message.attach_alternative("<p>Wersja HTML</p>", "text/html")
        message.tags = ["OPERATIONAL", "notice_confirm"]  # type: ignore[attr-defined]
        return message

    def test_authentication_travels_as_two_headers_not_basic_auth(self) -> None:
        """
        The distinction that cost two days: the panel's "Application-Key" and
        "Authorization" are HEADER NAMES. Sent as a username/password pair — which is
        what the older API wanted — this account's keys come back 401 "App Key is
        invalid", a message that indicts the key rather than the scheme.
        """
        payload = self._payload(self._message())
        self.assertEqual(payload.headers["Application-Key"], "app-key")
        self.assertEqual(payload.headers["Authorization"], "secret-key")
        self.assertIsNone(payload.auth)

    def test_it_posts_to_the_v2_1_endpoint(self) -> None:
        self.assertEqual(self._payload(self._message()).get_api_endpoint(), "v2.1/email")

    def test_core_fields(self) -> None:
        data = self._serialize(self._message())
        self.assertEqual(data["from"], {"email": "noreply@voctensemble.com", "name": "VoctEnsemble"})
        self.assertEqual(data["subject"], "Proba generalna")
        self.assertEqual(data["content"]["text"], "Wersja tekstowa")
        self.assertEqual(data["content"]["html"], "<p>Wersja HTML</p>")
        self.assertEqual(data["smtpAccount"], "1.voct.smtp")

    def test_recipients_are_objects_carrying_their_display_name(self) -> None:
        data = self._serialize(self._message())
        self.assertEqual(data["to"], [{"email": "jan@example.com", "name": "Jan Kowalski"}])

    def test_a_name_their_schema_would_reject_is_dropped_rather_than_sent(self) -> None:
        """Their `name` is 2-64 characters, and a one-letter name fails the WHOLE send."""
        message = self._message()
        message.to = ["X <jan@example.com>"]
        self.assertEqual(self._serialize(message)["to"], [{"email": "jan@example.com"}])

    def test_unsubscribe_headers_survive(self) -> None:
        # The notice list's one-click withdrawal (RFC 8058) IS these two headers.
        data = self._serialize(self._message())
        self.assertEqual(data["headers"], {
            "List-Unsubscribe": "<https://voctensemble.com/u/abc>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        })

    def test_reply_to_and_tags(self) -> None:
        data = self._serialize(self._message())
        self.assertEqual(data["replyTo"], {"email": "rodo@voctensemble.com"})
        self.assertEqual(data["tags"], ["OPERATIONAL", "notice_confirm"])

    def test_attachment_is_base64_with_its_media_type_intact(self) -> None:
        import base64

        message = self._message()
        message.attach("schedule.ics", "BEGIN:VCALENDAR", "text/calendar; method=PUBLISH")
        attachment = self._serialize(message)["attachments"][0]
        self.assertEqual(attachment["fileName"], "schedule.ics")
        self.assertEqual(attachment["fileMime"], "text/calendar; method=PUBLISH")
        self.assertEqual(
            attachment["fileContent"], base64.b64encode(b"BEGIN:VCALENDAR").decode(),
        )
        self.assertFalse(attachment["inline"])

    def test_the_body_is_bytes_so_content_length_counts_what_is_actually_sent(self) -> None:
        """
        The defect this guards produced a 400 "Empty request" from a request that had a
        body. `requests` takes Content-Length from `len()` of the serialized payload; on
        a `str` that counts characters, while the wire carries UTF-8 — so every Polish
        diacritic made the header under-count and the server read a truncated JSON.
        """
        message = self._message()
        message.subject = "Próba generalna — Zażółć"
        body = self._payload(message).serialize_data()

        self.assertIsInstance(body, bytes)
        # The gap IS the bug: more bytes than characters, so a str would have lied.
        self.assertGreater(len(body), len(body.decode("utf-8")))
        # Not escaped into \uXXXX: inflating a Polish body benefits no reader.
        self.assertIn("Zażółć", body.decode("utf-8"))
        self.assertEqual(json.loads(body)["subject"], "Próba generalna — Zażółć")

    def test_esp_extra_can_move_the_message_to_another_sending_identity(self) -> None:
        message = self._message()
        message.esp_extra = {"smtpAccount": "2.voct-bulk.smtp"}  # type: ignore[attr-defined]
        self.assertEqual(self._serialize(message)["smtpAccount"], "2.voct-bulk.smtp")


class EmailLabsWebhookTests(TestCase):
    """
    The half of the vendor contract that keeps the suppression ledger honest.

    Backed by a database rather than SimpleTestCase because the real receiver in
    `signals.py` is connected here — these events travel the whole path an actual
    delivery report travels, suppression included.

    The load-bearing case is `test_spambounce_does_not_suppress`: it looks like a
    permanent failure and is not, and treating it as one would silently unreach a
    member — the failure the whole notification stack exists to avoid, arriving
    from the side that looks like diligence.
    """

    AUTH = "voct:secret"

    def _post(self, body, auth=AUTH):
        import base64 as _b64
        import json as _json

        from django.test import RequestFactory

        from .emaillabs_webhook import EmailLabsTrackingWebhookView

        headers = (
            {"Authorization": "Basic " + _b64.b64encode(auth.encode()).decode()}
            if auth is not None
            else None
        )
        request = RequestFactory().post(
            "/api/webhooks/email/emaillabs/tracking/",
            data=_json.dumps(body),
            content_type="application/json",
            headers=headers,
        )
        view = EmailLabsTrackingWebhookView.as_view(basic_auth=[self.AUTH])
        return view(request)

    def _events(self, body) -> list:
        from anymail.signals import tracking  # type: ignore[import-untyped]

        received: list = []

        def receiver(sender, event, esp_name, **kwargs):
            received.append(event)

        tracking.connect(receiver, dispatch_uid="test.emaillabs")
        try:
            response = self._post(body)
        finally:
            tracking.disconnect(dispatch_uid="test.emaillabs")
        self.assertEqual(response.status_code, 200)
        return received

    def test_rejects_missing_basic_auth(self) -> None:
        from django.core.exceptions import SuspiciousOperation

        with self.assertRaises(SuspiciousOperation):
            self._post([{"email": "a@b.pl", "status": "ok"}], auth=None)

    def test_hard_bounce_is_a_suppressing_event(self) -> None:
        event = self._events([{"email": "A@B.pl", "status": "hardbounce"}])[0]
        self.assertEqual(event.event_type, "bounced")
        self.assertEqual(event.reject_reason, "bounced")
        # Lower-cased so the suppression lookup does not depend on the ESP's casing.
        self.assertEqual(event.recipient, "a@b.pl")

    def test_feedback_is_a_complaint(self) -> None:
        event = self._events([{"email": "a@b.pl", "status": "feedback"}])[0]
        self.assertEqual(event.event_type, "complained")

    def test_spambounce_does_not_suppress(self) -> None:
        # A receiving filter's verdict, which false-positives. `_HARD_BOUNCE_REASONS`
        # in signals.py must not match it, or one spam filter costs us a member.
        event = self._events([{"email": "a@b.pl", "status": "spambounce"}])[0]
        self.assertEqual(event.event_type, "bounced")
        self.assertNotIn(event.reject_reason, {"invalid", "bounced", "blocked", "spam"})

    def test_dropped_does_not_suppress(self) -> None:
        # "Dropped" also covers our own account limits — our fault, not the reader's.
        event = self._events([{"email": "a@b.pl", "status": "dropped"}])[0]
        self.assertNotIn(event.reject_reason, {"invalid", "bounced", "blocked", "spam"})

    def test_soft_bounce_is_transient(self) -> None:
        event = self._events([{"email": "a@b.pl", "status": "softbounce"}])[0]
        self.assertEqual(event.event_type, "deferred")

    def test_accepts_a_batch_and_a_bare_object(self) -> None:
        batch = self._events([
            {"email": "a@b.pl", "status": "ok"},
            {"email": "c@d.pl", "status": "hardbounce"},
        ])
        self.assertEqual([event.recipient for event in batch], ["a@b.pl", "c@d.pl"])
        self.assertEqual(len(self._events({"email": "a@b.pl", "status": "ok"})), 1)

    def test_unknown_and_unreadable_events_do_not_break_the_endpoint(self) -> None:
        # EmailLabs retries anything that is not 200, so an event we cannot read has
        # to be logged and dropped rather than raised — otherwise one malformed
        # report re-delivers for 24 hours.
        events = self._events([
            {"email": "a@b.pl", "status": "something_new"},
            {"nothing": "recognizable"},
        ])
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0].event_type, "unknown")


class SoloChangeRenderingTests(SimpleTestCase):
    """A solo save records the reader's solo list before and after as JSON. Every
    surface must read those lists as passages — never print them, and never
    name a solo as if it were a voice-line code."""

    @staticmethod
    def _duties(*rows: tuple[str, str, str]) -> str:
        return json.dumps([
            {"id": key, "label": label, "score_reference": reference,
             "notes": "", "gives_pitch": False}
            for key, label, reference in rows
        ])

    def _build(self, old: str, new: str, solos: list[dict[str, str]], language: str):
        metadata = {
            "piece_title": "The Lark Ascending",
            "project_name": "Lark evening",
            "changes": [{"field": "solo_assignments", "old": old, "new": new}],
            "solo_assignments": solos,
            "choir_voice_line": "T1",
        }
        with translation.override(language):
            return MessageContentBuilder.build(
                NotificationType.PIECE_CASTING_UPDATED, NotificationLevel.INFO,
                metadata, is_manager=False,
            )

    def test_each_passage_that_moved_is_named_and_no_json_leaks(self) -> None:
        content = self._build(
            self._duties(("a", "", ""), ("b", "Tenor at 20", "")),
            self._duties(("a", "Soprano at 7", "fig. 7"), ("c", "Tenor at 22", "")),
            [{"id": "a", "label": "Soprano at 7", "score_reference": "fig. 7"},
             {"id": "c", "label": "Tenor at 22", "score_reference": ""}],
            "en",
        )

        self.assertEqual(content.title, "Solo update — The Lark Ascending")
        self.assertIn("Solo → Soprano at 7 (fig. 7)", content.body)
        self.assertIn("new: Tenor at 22", content.body)
        self.assertIn("removed: Tenor at 20", content.body)
        rendered = " ".join([content.body, *(row.value for row in content.details)])
        self.assertNotIn("{", rendered)
        self.assertNotIn('"id"', rendered)
        details = {row.label: row.value for row in content.details}
        self.assertEqual(details["Your solos"], "Soprano at 7 (fig. 7), Tenor at 22")
        self.assertEqual(details["Your part"], "Tenor 1")

    def test_losing_the_last_solo_reads_as_such_in_polish(self) -> None:
        content = self._build(
            self._duties(("a", "Sopran solo", "lit. 7")), "[]", [], "pl",
        )

        self.assertEqual(content.title, "Zmiana solówek — The Lark Ascending")
        self.assertIn("odwołana: Sopran solo (lit. 7)", content.body)
        self.assertIn("Nie masz już solówki w utworze „The Lark Ascending”.", content.email_lead)
        self.assertIn(("Twoje solówki", "brak"), {(r.label, r.value) for r in content.details})

    def test_a_malformed_side_renders_a_label_rather_than_raw_text(self) -> None:
        content = self._build("not json", "[{", [], "en")

        self.assertEqual(content.title, "Solo update — The Lark Ascending")
        self.assertNotIn("not json", content.body)
        self.assertNotIn("[{", content.body)


class PushEmailFallbackTests(TestCase):
    """Push ON means "tell me outside the app". A type whose e-mail is off by
    default must not fall silent for a member no device can reach, so the push
    carries the e-mail in reserve and spends it only on zero deliveries."""

    EMAIL = "notifications.router.send_notification_email_task.delay"
    PUSH = "notifications.router.send_push_notification_task.delay"
    DISPATCH = "notifications.push_service.PushDispatcherService.dispatch_to_user"
    FALLBACK_EMAIL = "notifications.email_tasks.send_notification_email_task.delay"

    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username="fallback", email="fallback@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)

    def _route(self, ntype: str):
        from notifications.router import NotificationRouter
        with patch(self.EMAIL) as email, patch(self.PUSH) as push:
            NotificationRouter.route(
                recipient_id=str(self.user.id), notification_type=ntype,
                metadata={"project_name": "Requiem"}, level=NotificationLevel.INFO,
            )
        return email, push

    def _run_push_task(self, *, delivered: int, email_fallback: dict | None):
        from notifications.tasks import send_push_notification_task
        with patch(self.DISPATCH, return_value=delivered), patch(self.FALLBACK_EMAIL) as email:
            send_push_notification_task.apply(kwargs={
                "recipient_id": str(self.user.id),
                "notification_type": NotificationType.REHEARSAL_REMINDER,
                "metadata": {"project_name": "Requiem"},
                "email_fallback": email_fallback,
            })
        return email

    def test_push_only_type_carries_its_email_in_reserve(self) -> None:
        email, push = self._route(NotificationType.REHEARSAL_REMINDER)

        email.assert_not_called()
        self.assertEqual(
            push.call_args.kwargs["email_fallback"],
            {"template_name": "transactional", "metadata": {"project_name": "Requiem"}},
        )

    def test_type_already_on_email_carries_no_reserve(self) -> None:
        email, push = self._route(NotificationType.REHEARSAL_SCHEDULED)

        email.assert_called_once()
        self.assertIsNone(push.call_args.kwargs["email_fallback"])

    def test_material_upload_carries_no_reserve(self) -> None:
        # Even folded to one notice per piece, a season's preparation touches
        # many pieces: that must not become a stream of e-mails for every
        # member without a device.
        email, push = self._route(NotificationType.MATERIAL_UPLOADED)

        email.assert_not_called()
        self.assertIsNone(push.call_args.kwargs["email_fallback"])

    def test_routine_team_report_carries_no_reserve(self) -> None:
        # Team e-mail is ON by default, so it is a channel of its own rather than
        # a reserve: with the digest off it goes out at once, beside the push.
        UserProfile.objects.filter(user=self.user).update(digest_enabled=False)

        email, push = self._route(NotificationType.ATTENDANCE_SUBMITTED)

        email.assert_called_once()
        self.assertIsNone(push.call_args.kwargs["email_fallback"])

    def test_failing_push_spends_the_reserve_only_on_its_last_attempt(self) -> None:
        from celery.exceptions import Retry

        from notifications.tasks import send_push_notification_task

        kwargs = {
            "recipient_id": str(self.user.id),
            "notification_type": NotificationType.REHEARSAL_REMINDER,
            "metadata": {"project_name": "Requiem"},
            "email_fallback": {"template_name": "transactional", "metadata": {}},
        }
        with patch(self.DISPATCH, side_effect=RuntimeError("push service down")), \
                patch(self.FALLBACK_EMAIL) as email:
            with self.assertRaises(Retry):
                send_push_notification_task.apply(kwargs=kwargs)
            email.assert_not_called()

            with self.assertRaises(RuntimeError):
                send_push_notification_task.apply(
                    kwargs=kwargs, retries=send_push_notification_task.max_retries,
                )
            email.assert_called_once()

    def test_push_off_keeps_the_type_in_app_only(self) -> None:
        NotificationPreference.objects.create(
            user=self.user,
            notification_type=NotificationType.REHEARSAL_REMINDER,
            email_enabled=False,
            push_enabled=False,
        )
        email, push = self._route(NotificationType.REHEARSAL_REMINDER)

        email.assert_not_called()
        push.assert_not_called()

    def test_unreached_member_gets_the_reserve_email(self) -> None:
        fallback = {"template_name": "transactional", "metadata": {"project_name": "Requiem"}}
        email = self._run_push_task(delivered=0, email_fallback=fallback)

        email.assert_called_once()
        self.assertEqual(email.call_args.kwargs["template_name"], "transactional")
        self.assertEqual(email.call_args.kwargs["metadata"], {"project_name": "Requiem"})

    def test_reached_member_gets_no_email(self) -> None:
        fallback = {"template_name": "transactional", "metadata": {}}
        email = self._run_push_task(delivered=1, email_fallback=fallback)

        email.assert_not_called()

    def test_no_reserve_means_no_email_even_when_unreached(self) -> None:
        email = self._run_push_task(delivered=0, email_fallback=None)

        email.assert_not_called()

    def test_email_switched_off_by_the_member_is_never_overruled(self) -> None:
        # Rehearsal changes e-mail by default, so OFF here is the member's own
        # choice — and it holds even when no device can take the push.
        NotificationPreference.objects.create(
            user=self.user,
            notification_type=NotificationType.REHEARSAL_SCHEDULED,
            email_enabled=False,
            push_enabled=True,
        )
        email, push = self._route(NotificationType.REHEARSAL_SCHEDULED)

        email.assert_not_called()
        self.assertIsNone(push.call_args.kwargs["email_fallback"])

    def test_briefing_never_reserves_an_email_the_member_switched_off(self) -> None:
        from notifications.router import NotificationRouter

        NotificationPreference.objects.create(
            user=self.user,
            notification_type=NotificationType.PIECE_CASTING_ASSIGNED,
            email_enabled=False,
            push_enabled=True,
        )
        metadata = {
            "project_id": "8d79e557-2d1d-4c03-8454-cdc1b8da960d",
            "project_name": "Requiem",
            "note": "",
            "items": [
                {
                    "subject_type": "REHEARSAL",
                    "kind": "CHANGED",
                    "notification_type": NotificationType.REHEARSAL_UPDATED,
                    "level": NotificationLevel.WARNING,
                    "metadata": {},
                },
                {
                    "subject_type": "CASTING",
                    "kind": "CREATED",
                    "notification_type": NotificationType.PIECE_CASTING_ASSIGNED,
                    "level": NotificationLevel.INFO,
                    "metadata": {},
                },
            ],
            "ics": [],
        }
        with patch(self.EMAIL), patch(self.PUSH) as push:
            NotificationRouter.route(
                recipient_id=str(self.user.id),
                notification_type=NotificationType.PROJECT_BRIEFING,
                metadata=metadata,
                level=NotificationLevel.WARNING,
            )

        # Every briefing item is a commitment, whose e-mail is ON by default — so
        # the casting line's OFF is a choice, and the rehearsal line went by e-mail.
        self.assertIsNone(push.call_args.kwargs["email_fallback"])


class PushDeviceSummaryTests(APITestCase):
    """The device count lets a browser without a subscription tell its member
    that push already works elsewhere — a count, never the endpoints."""

    URL = "/api/notifications/devices/"

    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username="devices", email="devices@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.client.force_authenticate(self.user)

    def _device(self, token: str, *, active: bool = True, user=None) -> None:
        PushDevice.objects.create(
            user=user or self.user,
            registration_token=token,
            p256dh_key="p",
            auth_key="a",
            is_active=active,
        )

    def test_counts_only_this_members_active_devices(self) -> None:
        other = User.objects.create_user(
            username="other-dev", email="other-dev@test.pl", password="pw123456"
        )
        self._device("https://push.example/1")
        self._device("https://push.example/2", active=False)
        self._device("https://push.example/3", user=other)

        resp = self.client.get(self.URL)

        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data, {"active_devices": 1})


class PlanDeliveryTests(SimpleTestCase):
    """`plan_delivery` is the one decision the router acts on."""

    def _plan(
        self,
        ntype: str,
        level: str = NotificationLevel.INFO,
        *,
        email: bool = True,
        push: bool = True,
        digest: bool = True,
    ):
        from .delivery import plan_delivery
        return plan_delivery(
            ntype, level,
            preference={"email_enabled": email, "push_enabled": push},
            digest_enabled=digest,
        )

    def test_the_digest_holds_the_email_and_leaves_the_push(self) -> None:
        from .delivery import EmailOutcome, PushOutcome

        plan = self._plan(NotificationType.ATTENDANCE_SUBMITTED)
        self.assertEqual((plan.email, plan.push), (EmailOutcome.DIGEST, PushOutcome.NOW))

    def test_a_warning_report_is_not_held_for_the_digest(self) -> None:
        from .delivery import EmailOutcome

        plan = self._plan(NotificationType.ABSENCE_REQUESTED, NotificationLevel.WARNING)
        self.assertEqual(plan.email, EmailOutcome.NOW)

    def test_with_the_digest_off_the_email_goes_at_once(self) -> None:
        from .delivery import EmailOutcome

        plan = self._plan(NotificationType.ATTENDANCE_SUBMITTED, digest=False)
        self.assertEqual(plan.email, EmailOutcome.NOW)

    def test_the_digest_only_touches_the_types_it_batches(self) -> None:
        from .delivery import EmailOutcome

        plan = self._plan(NotificationType.REHEARSAL_UPDATED)
        self.assertEqual(plan.email, EmailOutcome.NOW)

    def test_switched_off_channels_read_off(self) -> None:
        from .delivery import EmailOutcome, PushOutcome

        plan = self._plan(NotificationType.ATTENDANCE_SUBMITTED, email=False, push=False)
        self.assertEqual((plan.email, plan.push), (EmailOutcome.OFF, PushOutcome.OFF))

    def test_an_in_app_only_type_never_leaves_the_bell(self) -> None:
        from .delivery import EmailOutcome, PushOutcome

        plan = self._plan(NotificationType.NOTIFICATION_READ_RECEIPT)
        self.assertEqual((plan.email, plan.push), (EmailOutcome.NEVER, PushOutcome.NEVER))

    def test_two_singers_absent_from_one_evening_keep_two_tray_entries(self) -> None:
        with translation.override("en"):
            tags = {
                MessageContentBuilder.build(
                    NotificationType.ABSENCE_REQUESTED, NotificationLevel.INFO,
                    {**_RICH_META, "artist_id": artist_id}, is_manager=True,
                ).tag
                for artist_id in ("a1", "a2")
            }
        self.assertEqual(len(tags), 2)


class TeamEmailDefaultMigrationTests(TestCase):
    """0024 moves the team e-mail default to ON without changing anyone's inbox."""

    def setUp(self) -> None:
        self.digest_on = User.objects.create_user(
            username="team-on", email="team-on@test.pl", password="pw123456"
        )
        UserProfile.objects.create(
            user=self.digest_on, role=AppRole.MANAGER, digest_enabled=True
        )
        self.digest_off = User.objects.create_user(
            username="team-off", email="team-off@test.pl", password="pw123456"
        )
        UserProfile.objects.create(
            user=self.digest_off, role=AppRole.MANAGER, digest_enabled=False
        )

    def _run(self) -> None:
        from importlib import import_module

        from django.apps import apps as global_apps

        migration = import_module("notifications.migrations.0024_team_email_default_on")
        migration.release_and_pin_team_rows(global_apps, None)

    def _pref(self, user: Any, ntype: str, *, email: bool, push: bool) -> None:
        NotificationPreference.objects.create(
            user=user, notification_type=ntype, email_enabled=email, push_enabled=push,
        )

    def _rows(self, user: Any) -> dict[str, tuple[bool, bool]]:
        return {
            pref.notification_type: (pref.email_enabled, pref.push_enabled)
            for pref in NotificationPreference.objects.filter(user=user)
        }

    def test_a_digest_on_row_at_the_old_default_is_released(self) -> None:
        self._pref(self.digest_on, NotificationType.ATTENDANCE_SUBMITTED, email=False, push=True)
        self._run()
        # Released, so the type is back in the digest and not marked "customized".
        self.assertNotIn(NotificationType.ATTENDANCE_SUBMITTED, self._rows(self.digest_on))

    def test_a_digest_on_row_with_a_push_choice_survives(self) -> None:
        self._pref(self.digest_on, NotificationType.ABSENCE_REQUESTED, email=False, push=False)
        self._run()
        self.assertEqual(
            self._rows(self.digest_on)[NotificationType.ABSENCE_REQUESTED], (False, False)
        )

    def test_a_digest_off_manager_keeps_every_team_type_off_email(self) -> None:
        self._pref(self.digest_off, NotificationType.ATTENDANCE_SUBMITTED, email=False, push=True)
        self._run()
        # The stored row stays, and the types they never received are pinned
        # beside it: with the digest off, e-mail ON would be one per singer.
        self.assertEqual(
            self._rows(self.digest_off),
            {
                NotificationType.ATTENDANCE_SUBMITTED: (False, True),
                NotificationType.PARTICIPATION_RESPONSE: (False, True),
                NotificationType.ABSENCE_REQUESTED: (False, True),
            },
        )

    def test_a_digest_off_artist_gets_no_rows(self) -> None:
        artist = User.objects.create_user(
            username="team-artist", email="team-artist@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=artist, role=AppRole.ARTIST, digest_enabled=False)
        self._run()
        self.assertEqual(self._rows(artist), {})


@override_settings(ATTENDANCE_PUSH_QUIET_SECONDS=10, ATTENDANCE_PUSH_CEILING_SECONDS=60)
class PushFoldTests(TestCase):
    """A singer's burst of reports reaches a manager as one push and one e-mail."""

    SCHEDULE = "notifications.push_fold.flush_push_fold_task.apply_async"
    PUSH = "notifications.push_fold.send_push_notification_task.delay"
    EMAIL = "notifications.push_fold.send_notification_email_task.delay"
    ARTIST = "artist-fold-1"

    def setUp(self) -> None:
        from django.core.cache import cache
        cache.clear()
        self.manager = User.objects.create_user(
            username="fold-manager", email="fold-manager@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        self.recipient = str(self.manager.id)

    def _report(
        self,
        rehearsal_id: str,
        status: str,
        *,
        days: int,
        ntype: str = NotificationType.ATTENDANCE_SUBMITTED,
        level: str = NotificationLevel.INFO,
        push: bool = True,
        email: bool = False,
        note: str = "",
    ) -> Notification:
        from . import push_fold

        starts = (timezone.now() + timedelta(days=days)).replace(microsecond=0)
        row = Notification.objects.create(
            recipient=self.manager, notification_type=ntype, level=level,
            metadata={
                "artist_id": self.ARTIST, "artist_name": "Anna Kowalska",
                "project_name": "Requiem", "project_id": "project-1",
                "rehearsal_id": rehearsal_id, "status": status,
                "starts_at": starts.isoformat(), "timezone": "Europe/Warsaw",
                **({"excuse_note": note} if note else {}),
            },
        )
        with patch(self.SCHEDULE) as schedule:
            push_fold.hold(
                recipient_id=self.recipient, artist_id=self.ARTIST,
                notification_id=str(row.id), push=push, email=email,
            )
        self.assertEqual(schedule.call_args.kwargs["countdown"], 10)
        return row

    def _flush(self, stamp: Notification) -> tuple[int, Any]:
        """Flushes the window; the push mock is returned, the e-mail one kept on
        `self.email`."""
        from . import push_fold

        with patch(self.PUSH) as push, patch(self.EMAIL) as email:
            taken = push_fold.flush(
                recipient_id=self.recipient, artist_id=self.ARTIST, stamp=str(stamp.id),
            )
        self.email = email
        return taken, push

    def _compose(self, push: Any) -> MessageContent:
        kwargs = push.call_args.kwargs
        with translation.override("en"):
            return MessageContentBuilder.build(
                kwargs["notification_type"], kwargs["level"], kwargs["metadata"],
                is_manager=True,
            )

    def test_two_reports_in_one_window_become_one_push_naming_both(self) -> None:
        first = self._report("r1", "PRESENT", days=3)
        second = self._report("r2", "LATE", days=5)

        taken, push = self._flush(second)

        self.assertEqual(taken, 2)
        push.assert_called_once()
        kwargs = push.call_args.kwargs
        self.assertEqual(kwargs["notification_type"], NotificationType.ATTENDANCE_SUBMITTED)
        self.assertEqual(
            kwargs["metadata"]["notification_ids"], [str(first.id), str(second.id)]
        )
        self.assertIsNone(kwargs["email_fallback"])
        content = self._compose(push)
        self.assertEqual(content.title, "Anna Kowalska will be at 2 rehearsals")
        self.assertIn("Requiem", content.body)
        self.assertIn("late for 1", content.body)
        self.assertEqual(content.tag, f"attendance-fold:{self.ARTIST}:{first.id}")

    def test_a_flush_whose_report_is_no_longer_the_latest_does_nothing(self) -> None:
        first = self._report("r1", "PRESENT", days=3)
        self._report("r2", "PRESENT", days=5)

        taken, push = self._flush(first)

        self.assertEqual(taken, 0)
        push.assert_not_called()

    def test_the_ceiling_closes_a_window_that_never_goes_quiet(self) -> None:
        import time

        from django.core.cache import cache

        from . import push_fold

        first = self._report("r1", "PRESENT", days=3)
        self._report("r2", "PRESENT", days=5)
        cache.set(
            push_fold._gate_key(self.recipient, self.ARTIST), time.time() - 61, timeout=300,
        )

        taken, push = self._flush(first)

        self.assertEqual(taken, 2)
        push.assert_called_once()

    def test_the_same_rehearsal_changed_in_the_window_pushes_its_final_status(self) -> None:
        first = self._report("r1", "PRESENT", days=3)
        second = self._report("r1", "LATE", days=3)

        _taken, push = self._flush(second)

        kwargs = push.call_args.kwargs
        self.assertEqual(kwargs["notification_type"], NotificationType.ATTENDANCE_SUBMITTED)
        self.assertEqual(kwargs["metadata"]["status"], "LATE")
        self.assertNotIn("fold", kwargs["metadata"])
        # Both rows are answered by the push, so both can be marked read from it.
        self.assertEqual(
            kwargs["metadata"]["notification_ids"], [str(first.id), str(second.id)]
        )

    def test_an_absence_leads_the_push(self) -> None:
        self._report("r1", "PRESENT", days=3)
        self._report(
            "r2", "EXCUSED", days=1,
            ntype=NotificationType.ABSENCE_REQUESTED, level=NotificationLevel.WARNING,
        )
        last = self._report("r3", "PRESENT", days=6)

        _taken, push = self._flush(last)

        kwargs = push.call_args.kwargs
        self.assertEqual(kwargs["notification_type"], NotificationType.ABSENCE_REQUESTED)
        self.assertEqual(kwargs["level"], NotificationLevel.WARNING)
        content = self._compose(push)
        self.assertEqual(content.title, "Absence request — Anna Kowalska")
        self.assertIn("will be at 2 other rehearsals", content.body)

    def test_one_report_is_pushed_as_it_would_have_been_alone(self) -> None:
        only = self._report("r1", "PRESENT", days=3)

        _taken, push = self._flush(only)

        kwargs = push.call_args.kwargs
        self.assertEqual(
            kwargs["metadata"],
            {
                **only.metadata,
                "notification_id": str(only.id),
                "notification_ids": [str(only.id)],
            },
        )
        with translation.override("en"):
            alone = MessageContentBuilder.build(
                only.notification_type, only.level, only.metadata, is_manager=True,
            )
        folded = self._compose(push)
        self.assertEqual(
            (folded.title, folded.body, folded.tag), (alone.title, alone.body, alone.tag)
        )

    def test_no_report_is_pushed_twice(self) -> None:
        first = self._report("r1", "PRESENT", days=3)
        second = self._report("r2", "PRESENT", days=5)

        self.assertEqual(self._flush(second)[0], 2)
        # A duplicate delivery of the due flush and the stale one both find their
        # reports already claimed.
        self.assertEqual(self._flush(second)[0], 0)
        self.assertEqual(self._flush(first)[0], 0)

        # A report after the push opens a window of its own.
        third = self._report("r3", "PRESENT", days=7)
        taken, push = self._flush(third)
        self.assertEqual(taken, 1)
        self.assertEqual(push.call_args.kwargs["metadata"]["notification_ids"], [str(third.id)])

    def test_under_eager_celery_the_flush_runs_inline_once(self) -> None:
        from . import push_fold

        row = Notification.objects.create(
            recipient=self.manager, notification_type=NotificationType.ATTENDANCE_SUBMITTED,
            metadata={"artist_id": self.ARTIST, "artist_name": "Anna", "rehearsal_id": "r1"},
        )
        with patch(self.PUSH) as push:
            push_fold.hold(
                recipient_id=self.recipient, artist_id=self.ARTIST, notification_id=str(row.id),
                push=True, email=False,
            )
        push.assert_called_once()

    def test_two_urgent_absences_in_one_window_are_one_push_and_one_email(self) -> None:
        self._report(
            "r1", "ABSENT", days=1, ntype=NotificationType.ABSENCE_REQUESTED,
            level=NotificationLevel.WARNING, email=True, note="Chora",
        )
        last = self._report(
            "r2", "ABSENT", days=2, ntype=NotificationType.ABSENCE_REQUESTED,
            level=NotificationLevel.WARNING, email=True,
        )

        taken, push = self._flush(last)

        self.assertEqual(taken, 2)
        push.assert_called_once()
        self.email.assert_called_once()
        kwargs = self.email.call_args.kwargs
        self.assertEqual(kwargs["notification_type"], NotificationType.ABSENCE_REQUESTED)
        self.assertEqual(kwargs["level"], NotificationLevel.WARNING)
        self.assertEqual(kwargs["template_name"], "transactional")
        with translation.override("en"):
            content = MessageContentBuilder.build(
                kwargs["notification_type"], kwargs["level"], kwargs["metadata"],
                is_manager=True,
            )
        self.assertEqual(content.subject, "2 absence requests — Anna Kowalska")
        self.assertIn("excused from 2 rehearsals", content.email_lead)
        values = [row.value for row in content.details]
        self.assertIn("Absence request · “Chora”", values)
        self.assertEqual(content.url_path, "/panel/projects/project-1?absences=1")
        self.assertEqual(content.cta_label, "See absences")

    def test_one_report_owing_email_is_emailed_as_it_would_have_been_alone(self) -> None:
        only = self._report(
            "r1", "ABSENT", days=1, ntype=NotificationType.ABSENCE_REQUESTED,
            level=NotificationLevel.WARNING, email=True,
        )

        self._flush(only)

        kwargs = self.email.call_args.kwargs
        self.assertEqual(kwargs["metadata"], {**only.metadata, "notification_id": str(only.id)})
        self.assertEqual(kwargs["notification_type"], NotificationType.ABSENCE_REQUESTED)

    def test_reports_waiting_for_the_digest_are_never_emailed_by_the_fold(self) -> None:
        self._report("r1", "PRESENT", days=3)
        last = self._report("r2", "LATE", days=5)

        taken, push = self._flush(last)

        self.assertEqual(taken, 2)
        push.assert_called_once()
        self.email.assert_not_called()

    def test_an_urgent_absence_beside_digest_reports_emails_only_the_absence(self) -> None:
        self._report("r1", "PRESENT", days=3)
        absence = self._report(
            "r2", "ABSENT", days=1, ntype=NotificationType.ABSENCE_REQUESTED,
            level=NotificationLevel.WARNING, email=True,
        )
        last = self._report("r3", "PRESENT", days=6)

        _taken, push = self._flush(last)

        self.assertEqual(len(push.call_args.kwargs["metadata"]["fold"]), 3)
        self.assertEqual(
            self.email.call_args.kwargs["metadata"],
            {**absence.metadata, "notification_id": str(absence.id)},
        )

    def test_with_push_off_the_email_still_folds(self) -> None:
        self._report("r1", "PRESENT", days=3, push=False, email=True)
        last = self._report("r2", "PRESENT", days=5, push=False, email=True)

        taken, push = self._flush(last)

        self.assertEqual(taken, 2)
        push.assert_not_called()
        self.email.assert_called_once()
        self.assertEqual(len(self.email.call_args.kwargs["metadata"]["fold"]), 2)

    def test_an_absence_withdrawn_in_the_window_is_not_emailed(self) -> None:
        # The absence owed an e-mail; the evening's last word is "present", which
        # the digest carries. Nothing urgent is left to send.
        self._report(
            "r1", "ABSENT", days=1, ntype=NotificationType.ABSENCE_REQUESTED,
            level=NotificationLevel.WARNING, email=True,
        )
        last = self._report("r1", "PRESENT", days=1)

        _taken, push = self._flush(last)

        self.email.assert_not_called()
        self.assertEqual(
            push.call_args.kwargs["notification_type"], NotificationType.ATTENDANCE_SUBMITTED
        )


class RouterPushFoldTests(TestCase):
    """Which pushes the router hands to the fold."""

    HOLD = "notifications.push_fold.hold"
    PUSH = "notifications.router.send_push_notification_task.delay"
    EMAIL = "notifications.router.send_notification_email_task.delay"

    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username="fold-router", email="fold-router@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.MANAGER)

    def _route(
        self,
        ntype: str,
        metadata: dict[str, Any],
        notification_id: str | None = "n1",
        level: str = NotificationLevel.INFO,
    ) -> tuple[Any, Any]:
        """Routes one report; returns the hold and push mocks and keeps the
        e-mail one on `self.email`."""
        from notifications.router import NotificationRouter

        with patch(self.HOLD) as hold, patch(self.PUSH) as push, patch(self.EMAIL) as email:
            NotificationRouter.route(
                recipient_id=str(self.user.id), notification_type=ntype,
                metadata=metadata, level=level,
                notification_id=notification_id,
            )
        self.email = email
        return hold, push

    def test_a_singers_report_waits_in_the_fold(self) -> None:
        hold, push = self._route(NotificationType.ATTENDANCE_SUBMITTED, {"artist_id": "a1"})
        # Digest on by default: the routine report owes the fold its push alone.
        hold.assert_called_once_with(
            recipient_id=str(self.user.id), artist_id="a1", notification_id="n1",
            push=True, email=False,
        )
        push.assert_not_called()
        self.email.assert_not_called()

    def test_an_urgent_absence_waits_in_the_fold_with_its_email(self) -> None:
        hold, push = self._route(
            NotificationType.ABSENCE_REQUESTED, {"artist_id": "a1"},
            level=NotificationLevel.WARNING,
        )
        self.assertEqual(hold.call_args.kwargs["push"], True)
        self.assertEqual(hold.call_args.kwargs["email"], True)
        push.assert_not_called()
        self.email.assert_not_called()

    def test_with_push_off_the_email_still_waits_in_the_fold(self) -> None:
        UserProfile.objects.filter(user=self.user).update(digest_enabled=False)
        NotificationPreference.objects.create(
            user=self.user, notification_type=NotificationType.ATTENDANCE_SUBMITTED,
            email_enabled=True, push_enabled=False,
        )
        hold, _push = self._route(NotificationType.ATTENDANCE_SUBMITTED, {"artist_id": "a1"})
        self.assertEqual(hold.call_args.kwargs["push"], False)
        self.assertEqual(hold.call_args.kwargs["email"], True)
        self.email.assert_not_called()

    def test_with_both_channels_off_nothing_is_held(self) -> None:
        NotificationPreference.objects.create(
            user=self.user, notification_type=NotificationType.ATTENDANCE_SUBMITTED,
            email_enabled=False, push_enabled=False,
        )
        hold, push = self._route(NotificationType.ATTENDANCE_SUBMITTED, {"artist_id": "a1"})
        hold.assert_not_called()
        push.assert_not_called()
        self.email.assert_not_called()

    def test_an_absence_span_pushes_on_its_own(self) -> None:
        hold, push = self._route(
            NotificationType.ABSENCE_REQUESTED, {"artist_id": "a1", "rehearsal_count": 3},
        )
        hold.assert_not_called()
        push.assert_called_once()

    def test_a_participation_response_is_not_folded(self) -> None:
        hold, push = self._route(NotificationType.PARTICIPATION_RESPONSE, {"artist_id": "a1"})
        hold.assert_not_called()
        push.assert_called_once()

    def test_without_a_notification_id_the_push_goes_on_its_own(self) -> None:
        hold, push = self._route(
            NotificationType.ATTENDANCE_SUBMITTED, {"artist_id": "a1"}, notification_id=None,
        )
        hold.assert_not_called()
        push.assert_called_once()


class AbsenceAcceptTests(APITestCase):
    """"Accept" on an absence request's push: offered for one request only, and
    honoured by token alone, once."""

    URL = "/api/notifications/absence-accept/"
    VERDICT = "roster.services.send_notification_task.delay"

    def setUp(self) -> None:
        from django.core.cache import cache

        from roster.models import (
            Artist,
            Attendance,
            Participation,
            Project,
            Rehearsal,
            VoiceType,
        )

        cache.clear()
        self.manager = User.objects.create_user(
            username="accept-mgr", email="accept-mgr@test.pl", password="pw123456"
        )
        self.manager_profile = UserProfile.objects.create(
            user=self.manager, role=AppRole.MANAGER
        )
        singer = User.objects.create_user(
            username="accept-singer", email="accept-singer@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=singer, role=AppRole.ARTIST)
        artist = Artist.objects.create(
            user=singer, first_name="Anna", last_name="Kowalska",
            email="accept-singer@test.pl", voice_type=VoiceType.SOPRANO,
        )
        project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=20),
            status=Project.Status.ACTIVE,
        )
        participation = Participation.objects.create(
            artist=artist, project=project, status=Participation.Status.CONFIRMED,
        )
        self.starts = (timezone.now() + timedelta(days=2)).replace(microsecond=0)
        self.rehearsal = Rehearsal.objects.create(project=project, date_time=self.starts)
        self.row = Attendance.objects.create(
            rehearsal=self.rehearsal, participation=participation,
            status=Attendance.Status.ABSENT, excuse_note="Chora",
        )
        self.request_row = self._request_row_for(self.manager)

    def _request_row_for(self, reader: Any) -> Notification:
        """The reader's in-app row of the request, which names what to excuse."""
        return Notification.objects.create(
            recipient=reader,
            notification_type=NotificationType.ABSENCE_REQUESTED,
            level=NotificationLevel.WARNING,
            metadata={"artist_name": "Anna Kowalska", "attendance_ids": [str(self.row.id)]},
        )

    def _request(self, **overrides: Any) -> dict[str, Any]:
        return {
            "artist_id": "artist-1", "artist_name": "Anna Kowalska",
            "project_id": "project-1", "project_name": "Requiem",
            "rehearsal_id": "r1", "status": "ABSENT",
            "starts_at": self.starts.isoformat(), "timezone": "Europe/Warsaw",
            "attendance_ids": [str(self.row.id)],
            "notification_id": str(self.request_row.id),
            **overrides,
        }

    def _offer(
        self, metadata: dict[str, Any], *, is_manager: bool = True, reader: Any = None,
    ) -> PushPayload:
        from .absence_accept import offer

        with translation.override("pl"):
            payload = MessageContentBuilder.build(
                NotificationType.ABSENCE_REQUESTED, NotificationLevel.WARNING, metadata,
                is_manager=is_manager,
            ).to_push()
            return offer(
                payload, recipient_id=str((reader or self.manager).id),
                notification_type=NotificationType.ABSENCE_REQUESTED,
                metadata=metadata, is_manager=is_manager,
            )

    def _token(self, reader: Any = None) -> str:
        row = self._request_row_for(reader) if reader else self.request_row
        payload = self._offer(self._request(notification_id=str(row.id)), reader=reader)
        assert payload.accept is not None
        return payload.accept.token

    def _post(self, token: str, notification_ids: tuple[str, ...] = ()) -> Any:
        with patch(self.VERDICT) as verdict, self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                self.URL,
                {"token": token, "notification_ids": list(notification_ids)},
                format="json",
            )
        self.verdict = verdict
        return response

    def test_a_single_request_offers_accept_before_its_list(self) -> None:
        payload = self._offer(self._request())

        self.assertEqual(
            [(action.action, action.title) for action in payload.actions],
            [("accept", "Przyjmij"), ("view", "Zobacz nieobecności")],
        )
        assert payload.accept is not None
        self.assertEqual(payload.accept.title, "Przyjęto")
        self.assertEqual(payload.accept.body, "Wysłano zwolnienie z próby: Anna Kowalska")
        self.assertIn("accept", payload.to_dict())

    def test_a_burst_holding_two_absences_keeps_only_its_list(self) -> None:
        folded = {
            "artist_id": "artist-1", "artist_name": "Anna Kowalska",
            "fold": [
                {**self._request(), "notification_type": NotificationType.ABSENCE_REQUESTED},
                {
                    **self._request(rehearsal_id="r2"),
                    "notification_type": NotificationType.ABSENCE_REQUESTED,
                },
            ],
        }
        payload = self._offer(folded)

        self.assertIsNone(payload.accept)
        self.assertEqual([action.action for action in payload.actions], ["view"])

    def test_one_absence_among_attendance_reports_is_offered(self) -> None:
        folded = {
            "artist_id": "artist-1", "artist_name": "Anna Kowalska",
            "fold": [
                {**self._request(), "notification_type": NotificationType.ABSENCE_REQUESTED},
                {
                    **self._request(rehearsal_id="r2", status="PRESENT"),
                    "notification_type": NotificationType.ATTENDANCE_SUBMITTED,
                },
            ],
        }
        self.assertIsNotNone(self._offer(folded).accept)

    def test_a_lone_push_is_minted_for_the_one_row_it_speaks_for(self) -> None:
        lone = {**self._request(), NOTIFICATION_IDS_KEY: [str(self.request_row.id)]}
        del lone["notification_id"]
        self.assertIsNotNone(self._offer(lone).accept)

        lone[NOTIFICATION_IDS_KEY] = [str(self.request_row.id), str(uuid.uuid4())]
        self.assertIsNone(self._offer(lone).accept)

    def test_the_token_does_not_grow_with_the_span(self) -> None:
        one = self._offer(self._request()).accept
        span = self._offer(self._request(
            attendance_ids=[str(uuid.uuid4()) for _ in range(80)],
            rehearsal_count=80, ends_at=self.starts.isoformat(),
        )).accept
        assert one is not None and span is not None
        self.assertEqual(len(one.token), len(span.token))

    def test_nothing_is_offered_without_a_decision_to_make(self) -> None:
        past = (timezone.now() - timedelta(hours=1)).isoformat()
        self.assertIsNone(self._offer(self._request(status="EXCUSED")).accept)
        self.assertIsNone(self._offer(self._request(starts_at=past)).accept)
        self.assertIsNone(self._offer(self._request(attendance_ids=None)).accept)
        self.assertIsNone(self._offer(self._request(), is_manager=False).accept)

    def test_the_token_excuses_the_absence_and_tells_the_singer_once(self) -> None:
        from roster.models import Attendance

        token = self._token()

        response = self._post(token)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["accepted"], 1)
        self.row.refresh_from_db()
        self.assertEqual(
            (self.row.status, self.row.excuse_note), (Attendance.Status.EXCUSED, "Chora")
        )
        self.verdict.assert_called_once()

        replay = self._post(token)
        self.assertEqual(replay.status_code, 200)
        self.assertEqual(replay.data["accepted"], 0)
        self.verdict.assert_not_called()

    def test_accepting_reads_the_request_and_the_rows_its_entry_spoke_for(self) -> None:
        sitting = Notification.objects.create(
            recipient=self.manager, notification_type=NotificationType.ATTENDANCE_SUBMITTED,
            level=NotificationLevel.INFO, metadata={},
        )
        unrelated = Notification.objects.create(
            recipient=self.manager, notification_type=NotificationType.REHEARSAL_REMINDER,
            level=NotificationLevel.INFO, metadata={},
        )

        response = self._post(self._token(), notification_ids=(str(sitting.id),))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["unread"], 1)
        self.assertEqual(
            set(Notification.objects.filter(is_read=True).values_list("id", flat=True)),
            {self.request_row.id, sitting.id},
        )
        unrelated.refresh_from_db()
        self.assertFalse(unrelated.is_read)

    def test_a_refused_tap_never_turns_into_success_on_the_next(self) -> None:
        from roster.models import Attendance

        token = self._token()
        Attendance.objects.filter(pk=self.row.pk).update(status=Attendance.Status.PRESENT)

        self.assertEqual(self._post(token).status_code, 409)
        self.assertEqual(self._post(token).status_code, 409)

    def test_a_cancelled_rehearsal_is_not_excused(self) -> None:
        token = self._token()
        self.rehearsal.is_deleted = True
        self.rehearsal.save(update_fields=["is_deleted"])

        self.assertEqual(self._post(token).status_code, 409)
        self.verdict.assert_not_called()
        self.row.refresh_from_db()
        self.assertEqual(self.row.status, "ABSENT")

    def test_a_second_managers_token_after_the_first_is_a_no_op(self) -> None:
        other = User.objects.create_user(
            username="accept-mgr-2", email="accept-mgr-2@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=other, role=AppRole.MANAGER)

        self._post(self._token())
        response = self._post(self._token(other))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["accepted"], 0)
        self.verdict.assert_not_called()

    def test_an_altered_token_is_refused(self) -> None:
        response = self._post(self._token()[:-2] + "xx")
        self.assertEqual(response.status_code, 403)

    def test_an_expired_token_is_refused(self) -> None:
        from django.core import signing

        token = signing.dumps(
            {"m": self.manager.id, "n": str(self.request_row.id),
             "e": int(timezone.now().timestamp()) - 1},
            salt="notifications.absence-accept",
        )
        self.assertEqual(self._post(token).status_code, 403)

    def test_a_reader_who_is_no_longer_a_manager_is_refused(self) -> None:
        token = self._token()
        self.manager_profile.role = AppRole.ARTIST
        self.manager_profile.save(update_fields=["role"])

        self.assertEqual(self._post(token).status_code, 403)
        self.row.refresh_from_db()
        self.assertEqual(self.row.status, "ABSENT")

    def test_a_withdrawn_absence_sends_the_manager_to_the_list(self) -> None:
        from roster.models import Attendance

        token = self._token()
        Attendance.objects.filter(pk=self.row.pk).update(status=Attendance.Status.PRESENT)

        response = self._post(token)

        self.assertEqual(response.status_code, 409)
        self.verdict.assert_not_called()


class DeliveryPreviewTests(APITestCase):
    """"What will I get?" — every example the preview composes, and the outcome it
    reports for each channel, answered by the router's own rules."""

    URL = "/api/notifications/preferences/preview/"

    def setUp(self) -> None:
        self.manager = User.objects.create_user(
            username="preview-mgr", email="preview-mgr@test.pl", password="pw123456"
        )
        self.profile = UserProfile.objects.create(
            user=self.manager, role=AppRole.MANAGER, language="en", digest_enabled=True,
        )
        self.artist = User.objects.create_user(
            username="preview-artist", email="preview-artist@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.artist, role=AppRole.ARTIST, language="en")

    def _add_device(self, user: Any) -> None:
        PushDevice.objects.create(
            user=user,
            registration_token=f"https://push.example/{user.pk}",
            p256dh_key="key",
            auth_key="auth",
            device_type=DeviceType.WEB,
        )

    def _preview(self, user: Any) -> dict[str, Any]:
        self.client.force_authenticate(user)
        with self.assertNoLogs("notifications.message_content", level="WARNING"):
            resp = self.client.get(self.URL)
        self.assertEqual(resp.status_code, 200)
        return cast(dict[str, Any], resp.data)

    @staticmethod
    def _example(preview: dict[str, Any], ntype: str, case: str = "") -> dict[str, Any]:
        for group in preview["groups"]:
            for example in group["examples"]:
                if example["notification_type"] == ntype and example["case"] == case:
                    return cast(dict[str, Any], example)
        raise AssertionError(f"no example for {ntype}:{case}")

    def test_groups_mirror_the_ledger_the_reader_is_shown(self) -> None:
        for user in (self.manager, self.artist):
            self.client.force_authenticate(user)
            ledger = self.client.get("/api/notifications/preferences/").data
            preview = self._preview(user)
            self.assertEqual(
                [group["id"] for group in preview["groups"]],
                [group["id"] for group in ledger["groups"]],
            )

    def test_a_decline_is_e_mailed_at_once_while_a_confirmation_waits_for_the_digest(self) -> None:
        self._add_device(self.manager)
        preview = self._preview(self.manager)
        declined = self._example(preview, NotificationType.PARTICIPATION_RESPONSE, "declined")
        accepted = self._example(preview, NotificationType.PARTICIPATION_RESPONSE, "accepted")
        self.assertEqual(declined["email"]["status"], "now")
        self.assertTrue(declined["email"]["delivered"])
        self.assertEqual(accepted["email"]["status"], "digest")
        self.assertFalse(accepted["email"]["delivered"])
        # The digest shapes e-mail only; both push at once.
        self.assertEqual(declined["push"]["status"], "now")
        self.assertEqual(accepted["push"]["status"], "now")

    def test_an_absence_inside_48_hours_skips_the_digest(self) -> None:
        preview = self._preview(self.manager)
        self.assertEqual(
            self._example(preview, NotificationType.ABSENCE_REQUESTED, "soon")["email"]["status"],
            "now",
        )
        self.assertEqual(
            self._example(preview, NotificationType.ABSENCE_REQUESTED, "later")["email"]["status"],
            "digest",
        )

    def test_with_the_digest_off_every_team_e_mail_goes_at_once(self) -> None:
        self.profile.digest_enabled = False
        self.profile.save(update_fields=["digest_enabled"])
        preview = self._preview(self.manager)
        team = next(group for group in preview["groups"] if group["id"] == "team")
        self.assertEqual(
            {example["email"]["status"] for example in team["examples"] if example["email"]},
            {"now"},
        )

    def test_the_folded_burst_is_its_own_example_on_both_channels(self) -> None:
        self._add_device(self.manager)
        fold = self._example(self._preview(self.manager), NotificationType.ATTENDANCE_SUBMITTED, "fold")
        self.assertEqual(fold["push"]["status"], "now")
        self.assertIn("4", fold["push"]["title"])
        # Routine reports wait for this manager's digest, folded or not.
        self.assertEqual(fold["email"]["status"], "digest")

        self.profile.digest_enabled = False
        self.profile.save(update_fields=["digest_enabled"])
        fold = self._example(self._preview(self.manager), NotificationType.ATTENDANCE_SUBMITTED, "fold")
        self.assertEqual(fold["email"]["status"], "now")
        self.assertIn("4", fold["email"]["subject"])

    def test_without_a_device_a_push_first_type_is_e_mailed_instead(self) -> None:
        preview = self._preview(self.artist)
        approved = self._example(preview, NotificationType.ABSENCE_APPROVED)
        self.assertEqual(approved["push"]["status"], "no_device_email")
        self.assertEqual(approved["email"]["status"], "stand_in")
        self.assertTrue(approved["email"]["delivered"])
        # Material notices never carry a reserve e-mail.
        material = self._example(preview, NotificationType.MATERIAL_UPLOADED)
        self.assertEqual(material["push"]["status"], "no_device")
        self.assertEqual(material["email"]["status"], "off")
        # A type e-mailed anyway is simply unreached by push.
        invitation = self._example(preview, NotificationType.PROJECT_INVITATION)
        self.assertEqual(invitation["push"]["status"], "no_device")
        self.assertEqual(invitation["email"]["status"], "now")
        self.assertEqual(preview["devices"], 0)

    def test_a_switched_off_push_says_so_even_with_a_device(self) -> None:
        self._add_device(self.artist)
        NotificationPreference.objects.create(
            user=self.artist, notification_type=NotificationType.REHEARSAL_REMINDER,
            email_enabled=False, push_enabled=False,
        )
        preview = self._preview(self.artist)
        reminder = self._example(preview, NotificationType.REHEARSAL_REMINDER)
        self.assertEqual(reminder["push"]["status"], "off")
        self.assertEqual(reminder["email"]["status"], "off")
        self.assertEqual(preview["devices"], 1)

    def test_the_account_block_names_itself_only_where_an_e_mail_would_go(self) -> None:
        # The instance the authenticated user carries, not a fresh read of it.
        artist_profile = self.artist.profile
        artist_profile.email_notifications_enabled = False
        artist_profile.save(update_fields=["email_notifications_enabled"])
        preview = self._preview(self.artist)
        self.assertEqual(
            self._example(preview, NotificationType.PROJECT_INVITATION)["email"]["status"],
            "opted_out",
        )
        # No stand-in without an inbox: the push-first type is simply unreached.
        approved = self._example(preview, NotificationType.ABSENCE_APPROVED)
        self.assertEqual(approved["push"]["status"], "no_device")
        self.assertEqual(approved["email"]["status"], "off")

    def test_reading_the_preview_mints_no_preference_rows(self) -> None:
        self._preview(self.manager)
        self.assertFalse(NotificationPreference.objects.filter(user=self.manager).exists())

    def test_examples_are_composed_in_the_readers_language(self) -> None:
        self.profile.language = "pl"
        self.profile.save(update_fields=["language"])
        declined = self._example(
            self._preview(self.manager), NotificationType.PARTICIPATION_RESPONSE, "declined",
        )
        self.assertIn("Nieszpory adwentowe", declined["email"]["subject"])

    def test_every_type_a_reader_can_be_shown_has_a_composed_example(self) -> None:
        # A staff manager is shown every group. A grouped type without a sample
        # would fail the whole preview for everyone who sees its group.
        self.manager.is_staff = True
        self.manager.save(update_fields=["is_staff"])
        preview = self._preview(self.manager)
        shown = {
            example["notification_type"]
            for group in preview["groups"]
            for example in group["examples"]
        }
        self.assertEqual(shown, {ntype for group in PREFERENCE_GROUPS for ntype in group.types})
        for group in preview["groups"]:
            for example in group["examples"]:
                self.assertTrue(example["push"]["title"], example["notification_type"])


class TrayAndBellTests(APITestCase):
    """A push names the in-app rows it speaks for and the unread count it left
    with; opening it reads those rows, unless a panel surface does the reading."""

    PUSH = "notifications.router.send_push_notification_task.delay"
    EMAIL = "notifications.router.send_notification_email_task.delay"
    WEBPUSH = "notifications.push_service.webpush"
    OPENED_URL = "/api/notifications/opened/"

    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username="tray", email="tray@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST, language="en")

    def _notify(self, ntype: str = NotificationType.REHEARSAL_REMINDER, **kwargs: Any) -> Notification:
        return Notification.objects.create(
            recipient=kwargs.pop("recipient", self.user), notification_type=ntype,
            level=NotificationLevel.INFO, metadata={}, **kwargs,
        )

    def test_a_routed_push_names_its_row(self) -> None:
        from notifications.router import NotificationRouter

        with patch(self.PUSH) as push, patch(self.EMAIL):
            NotificationRouter.route(
                recipient_id=str(self.user.id),
                notification_type=NotificationType.REHEARSAL_REMINDER,
                metadata={"project_name": "Requiem"},
                notification_id="n1",
            )
        self.assertEqual(push.call_args.kwargs["metadata"]["notification_ids"], ["n1"])

    def test_the_payload_carries_ids_and_the_unread_count(self) -> None:
        self._notify()
        self._notify(is_read=True)
        PushDevice.objects.create(
            user=self.user, registration_token="https://push.example/tray",
            p256dh_key="key", auth_key="auth", device_type=DeviceType.WEB,
        )
        with patch(self.WEBPUSH) as send:
            PushDispatcherService.dispatch_to_user(
                recipient_id=str(self.user.id),
                notification_type=NotificationType.REHEARSAL_REMINDER,
                metadata={"project_name": "Requiem", "notification_ids": ["n1", "n2"]},
            )
        payload = json.loads(send.call_args.kwargs["data"])
        self.assertEqual(payload["notificationIds"], ["n1", "n2"])
        self.assertEqual(payload["unread"], 1)

    def test_the_test_push_leaves_the_badge_alone(self) -> None:
        payload = PushPayload(
            title="t", body="b", url="/panel", tag="x", notification_type="SYSTEM_TEST",
            level=NotificationLevel.INFO,
        ).to_dict()
        self.assertNotIn("unread", payload)
        self.assertNotIn("notificationIds", payload)

    def test_opening_a_push_reads_the_rows_it_spoke_for(self) -> None:
        first, second, untouched = self._notify(), self._notify(), self._notify()
        self.client.force_authenticate(self.user)
        resp = self.client.post(
            self.OPENED_URL, {"ids": [str(first.id), str(second.id)]}, format="json",
        )
        self.assertEqual((resp.status_code, resp.data["marked"]), (200, 2))
        first.refresh_from_db()
        untouched.refresh_from_db()
        self.assertTrue(first.is_read)
        self.assertIsNotNone(first.read_at)
        self.assertFalse(untouched.is_read)

    def test_a_row_read_by_its_own_surface_stays_unread(self) -> None:
        invitation = self._notify(NotificationType.PROJECT_INVITATION)
        message = self._notify(NotificationType.CUSTOM_ADMIN_MESSAGE)
        self.client.force_authenticate(self.user)
        self.client.post(
            self.OPENED_URL, {"ids": [str(invitation.id), str(message.id)]}, format="json",
        )
        self.assertFalse(Notification.objects.filter(is_read=True).exists())

    def test_another_readers_rows_are_ignored(self) -> None:
        other = User.objects.create_user(
            username="tray-other", email="tray-other@test.pl", password="pw123456"
        )
        theirs = self._notify(recipient=other)
        self.client.force_authenticate(self.user)
        resp = self.client.post(self.OPENED_URL, {"ids": [str(theirs.id)]}, format="json")
        self.assertEqual(resp.data["marked"], 0)
        theirs.refresh_from_db()
        self.assertFalse(theirs.is_read)

    def test_ids_must_be_uuids(self) -> None:
        self.client.force_authenticate(self.user)
        resp = self.client.post(self.OPENED_URL, {"ids": ["n1"]}, format="json")
        self.assertEqual(resp.status_code, 400)

    def test_the_tray_check_names_only_this_readers_unread_rows(self) -> None:
        unread, read = self._notify(), self._notify(is_read=True)
        other = User.objects.create_user(
            username="tray-check", email="tray-check@test.pl", password="pw123456"
        )
        theirs = self._notify(recipient=other)
        self.client.force_authenticate(self.user)
        among = ",".join([str(unread.id), str(read.id), str(theirs.id), "not-an-id"])
        resp = self.client.get("/api/notifications/unread-ids/", {"among": among})
        self.assertEqual((resp.status_code, resp.data["unread"]), (200, [str(unread.id)]))
