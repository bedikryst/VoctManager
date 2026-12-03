import json
import tempfile
import uuid
from datetime import UTC, datetime, time, timedelta
from typing import Any
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AbstractBaseUser
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone, translation
from rest_framework.test import APITestCase

from core.constants import AppRole
from core.exceptions import AccountAlreadyActiveException
from core.models import UserProfile
from finance.models import BudgetStatus, CostItem, FinanceAction, FinanceEvent, ProjectBudget
from finance.tests.factories import price
from notifications.models import NotificationLevel, NotificationType

from .dtos import ArtistCreateDTO, AttendanceRecordDTO, ProjectCreateDTO
from .duplicates import DuplicateSignal, find_duplicate_groups
from .exceptions import (
    ActivatedArtistMergeException,
    ActivationResendException,
    ArtistDeletionBlockedException,
    ArtistMergeException,
    CastingValidationException,
)
from .infrastructure.document_generator import (
    Audience,
    DocumentGenerator,
    DocumentKind,
    DocumentRenderDependencyError,
)
from .models import (
    Artist,
    Participation,
    ProgramItem,
    Project,
    ProjectPieceCasting,
    ProjectSoloAssignment,
    Rehearsal,
    VoiceType,
)
from .serializers import ArtistDetailedSerializer
from .services import (
    ArtistHRService,
    CastingAndCrewService,
    ProjectManagementService,
    RehearsalOperationsService,
)

# Provisioning delegates the email to core.services, so the task is patched there.
EMAIL_TASK = "core.services.send_transactional_email_task.delay"


class RosterDtoTests(SimpleTestCase):
    def test_attendance_dto_accepts_api_aliases_and_internal_field_names(self):
        participation_id = "00000000-0000-0000-0000-000000000001"
        rehearsal_id = "00000000-0000-0000-0000-000000000002"

        # Constructed via pydantic field aliases on purpose (the whole point of this
        # test); the mypy pydantic plugin only sees the field names, so silence it.
        api_dto = AttendanceRecordDTO(  # type: ignore[call-arg]
            requesting_user_id=1,
            participation=participation_id,
            rehearsal=rehearsal_id,
            status="PRESENT",
        )
        internal_dto = AttendanceRecordDTO(
            requesting_user_id=1,
            participation_id=participation_id,
            rehearsal_id=rehearsal_id,
            status="PRESENT",
        )

        self.assertEqual(api_dto.participation_id, internal_dto.participation_id)
        self.assertEqual(api_dto.rehearsal_id, internal_dto.rehearsal_id)

    def test_project_dto_normalizes_title_and_uses_immutable_run_sheet(self):
        dto = ProjectCreateDTO(
            title="  Spring Concert  ",
            date_time="2026-06-01T19:00:00+02:00",
            run_sheet=[{"label": "Doors"}],
        )

        self.assertEqual(dto.title, "Spring Concert")
        self.assertEqual(dto.run_sheet, ({"label": "Doors"},))
        self.assertFalse(hasattr(dto.run_sheet, "append"))


class ArtistProvisioningTests(TestCase):
    @patch(EMAIL_TASK)
    def test_provision_artist_creates_inactive_user_and_queues_activation(self, enqueue_mock):
        dto = ArtistCreateDTO(
            first_name="Ada",
            last_name="Lovelace",
            email="ada@example.com",
            voice_type="ALT",
        )

        with self.captureOnCommitCallbacks(execute=True):
            artist = ArtistHRService.provision_artist(dto)

        self.assertEqual(artist.email, "ada@example.com")
        assert artist.user is not None  # provisioning always links a user; narrows for the type checker
        self.assertFalse(artist.user.is_active)

        enqueue_mock.assert_called_once()
        self.assertEqual(enqueue_mock.call_args.kwargs["template_name"], "account_activation")


class ArtistActivationResendTests(TestCase):
    """Covers re-sending the activation invite to an artist who never activated."""

    def _provision(self, enqueue_mock) -> Artist:
        dto = ArtistCreateDTO(
            first_name="Grace",
            last_name="Hopper",
            email="grace@example.com",
            voice_type="ALT",
        )
        with self.captureOnCommitCallbacks(execute=True):
            artist = ArtistHRService.provision_artist(dto)
        enqueue_mock.reset_mock()
        return artist

    @patch(EMAIL_TASK)
    def test_resend_requeues_activation_email_for_pending_account(self, enqueue_mock):
        artist = self._provision(enqueue_mock)
        original_sent_at = artist.activation_email_sent_at
        assert original_sent_at is not None  # stamped at provisioning; narrows for mypy

        ArtistHRService.resend_activation(artist)

        enqueue_mock.assert_called_once()
        self.assertEqual(enqueue_mock.call_args.kwargs["template_name"], "account_activation")
        self.assertEqual(enqueue_mock.call_args.kwargs["recipient_email"], "grace@example.com")
        # The resend advances the recorded send time so the roster reflects it.
        artist.refresh_from_db()
        new_sent_at = artist.activation_email_sent_at
        assert new_sent_at is not None
        self.assertGreaterEqual(new_sent_at, original_sent_at)

    @patch(EMAIL_TASK)
    def test_resend_rejects_already_activated_account(self, enqueue_mock):
        artist = self._provision(enqueue_mock)
        assert artist.user is not None
        # A usable password is the marker of a completed activation.
        artist.user.set_password("already-activated-pw")
        artist.user.is_active = True
        artist.user.save(update_fields=["password", "is_active"])

        with self.assertRaises(AccountAlreadyActiveException):
            ArtistHRService.resend_activation(artist)
        enqueue_mock.assert_not_called()

    @patch(EMAIL_TASK)
    def test_resend_rejects_artist_without_linked_account(self, enqueue_mock):
        artist = self._provision(enqueue_mock)
        artist.user = None
        artist.save(update_fields=["user"])

        with self.assertRaises(ActivationResendException):
            ArtistHRService.resend_activation(artist)
        enqueue_mock.assert_not_called()

    @patch(EMAIL_TASK)
    def test_activation_link_expired_flag_tracks_the_validity_window(self, enqueue_mock):
        artist = self._provision(enqueue_mock)
        serializer = ArtistDetailedSerializer()

        # Freshly invited → link still valid.
        self.assertFalse(serializer.get_activation_link_expired(artist))

        # Sent longer ago than PASSWORD_RESET_TIMEOUT (default 3 days) → expired.
        timeout = getattr(settings, "PASSWORD_RESET_TIMEOUT", 60 * 60 * 24 * 3)
        artist.activation_email_sent_at = timezone.now() - timedelta(seconds=timeout + 3600)
        artist.save(update_fields=["activation_email_sent_at"])
        self.assertTrue(serializer.get_activation_link_expired(artist))

        # Once activated, expiry is irrelevant → False even for an old send.
        assert artist.user is not None
        artist.user.set_password("activated-now")
        artist.user.save(update_fields=["password"])
        self.assertFalse(serializer.get_activation_link_expired(artist))


class ArtistResendActivationEndpointTests(APITestCase):
    """API cover for POST /api/artists/{id}/resend-activation/: the manager-only
    gate, the 204 success contract, and the already-activated rejection surfaced
    as a stable ``account_already_active`` code the client maps to copy."""

    @patch(EMAIL_TASK)
    def setUp(self, enqueue_mock) -> None:
        # The throttle bucket lives in the process cache, not the DB — clear it so
        # a rate hit from a previous test never leaks into this one.
        from django.core.cache import cache
        cache.clear()

        User = get_user_model()
        self.manager = User.objects.create_user(
            username="mgr-resend", email="mgr-resend@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)

        self.non_manager = User.objects.create_user(
            username="singer-resend", email="singer-resend@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.non_manager, role=AppRole.ARTIST)

        dto = ArtistCreateDTO(
            first_name="Grace",
            last_name="Hopper",
            email="grace-endpoint@example.com",
            voice_type="ALT",
        )
        with self.captureOnCommitCallbacks(execute=True):
            self.artist = ArtistHRService.provision_artist(dto)

    def _url(self, artist: Artist) -> str:
        return f"/api/artists/{artist.id}/resend-activation/"

    @patch(EMAIL_TASK)
    def test_manager_resend_returns_204_and_dispatches(self, enqueue_mock):
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post(self._url(self.artist))
        self.assertEqual(resp.status_code, 204)
        enqueue_mock.assert_called_once()

    @patch(EMAIL_TASK)
    def test_non_manager_is_forbidden(self, enqueue_mock):
        self.client.force_authenticate(user=self.non_manager)
        resp = self.client.post(self._url(self.artist))
        self.assertEqual(resp.status_code, 403)
        enqueue_mock.assert_not_called()

    @patch(EMAIL_TASK)
    def test_already_activated_rejected_with_stable_code(self, enqueue_mock):
        assert self.artist.user is not None
        self.artist.user.set_password("already-activated-pw")
        self.artist.user.save(update_fields=["password"])

        self.client.force_authenticate(user=self.manager)
        resp = self.client.post(self._url(self.artist))

        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.data["error_code"], "account_already_active")
        enqueue_mock.assert_not_called()


class ProjectUpdateServiceTests(TestCase):
    """Regression cover for the location FK being dropped on project update."""

    def _make_project(self):
        from django.utils import timezone

        from .models import Project

        return Project.objects.create(
            title="Spring Gala",
            date_time=timezone.now(),
            timezone="UTC",
        )

    def _make_location(self, name="National Philharmonic", tz="Europe/Warsaw"):
        from logistics.models import Location

        return Location.objects.create(
            name=name,
            category="CONCERT_HALL",
            formatted_address="Jasna 5, Warsaw",
            timezone=tz,
        )

    def test_update_persists_location_and_overrides_timezone(self):
        from .dtos import ProjectUpdateDTO
        from .services import ProjectManagementService

        project = self._make_project()
        location = self._make_location()

        ProjectManagementService.update_project(
            project, ProjectUpdateDTO(location_id=location.id)
        )
        project.refresh_from_db()

        self.assertEqual(project.location_id, location.id)
        # Timezone is the single source of truth from the resolved location.
        self.assertEqual(project.timezone, "Europe/Warsaw")

    def test_update_of_unrelated_field_keeps_existing_location(self):
        from .dtos import ProjectUpdateDTO
        from .services import ProjectManagementService

        project = self._make_project()
        location = self._make_location()

        ProjectManagementService.update_project(
            project, ProjectUpdateDTO(location_id=location.id)
        )
        ProjectManagementService.update_project(
            project, ProjectUpdateDTO(title="Renamed Gala")
        )
        project.refresh_from_db()

        self.assertEqual(project.title, "Renamed Gala")
        self.assertEqual(project.location_id, location.id)

    def test_update_can_clear_location(self):
        from .dtos import ProjectUpdateDTO
        from .services import ProjectManagementService

        project = self._make_project()
        location = self._make_location()

        ProjectManagementService.update_project(
            project, ProjectUpdateDTO(location_id=location.id)
        )
        ProjectManagementService.update_project(
            project, ProjectUpdateDTO(location_id=None)
        )
        project.refresh_from_db()

        self.assertIsNone(project.location_id)


class ArtistDossierQueryTests(TestCase):
    def test_dossier_aggregates_participation_casting_and_attendance(self):
        from datetime import timedelta

        from django.utils import timezone

        from archive.models import Piece

        from .models import (
            Artist,
            Attendance,
            Participation,
            Project,
            ProjectPieceCasting,
            Rehearsal,
        )
        from .queries import get_artist_dossier

        artist = Artist.objects.create(
            first_name="Jan", last_name="Kowalski", email="jan@example.com", voice_type="TEN"
        )

        future = Project.objects.create(
            title="Future Gala",
            date_time=timezone.now() + timedelta(days=10),
            status=Project.Status.ACTIVE,
        )
        past = Project.objects.create(
            title="Past Concert",
            date_time=timezone.now() - timedelta(days=10),
            status=Project.Status.COMPLETED,
        )
        skipped = Project.objects.create(
            title="Skipped",
            date_time=timezone.now() + timedelta(days=5),
            status=Project.Status.ACTIVE,
        )

        p_future = Participation.objects.create(
            artist=artist, project=future, status=Participation.Status.CONFIRMED
        )
        p_past = Participation.objects.create(
            artist=artist, project=past, status=Participation.Status.CONFIRMED
        )
        Participation.objects.create(
            artist=artist, project=skipped, status=Participation.Status.DECLINED
        )

        piece = Piece.objects.create(title="Lacrimosa")
        ProjectPieceCasting.objects.create(participation=p_past, piece=piece, voice_line="T1")
        ProjectPieceCasting.objects.create(participation=p_future, piece=piece, voice_line="T1")

        rehearsal = Rehearsal.objects.create(
            project=past, date_time=timezone.now() - timedelta(days=12)
        )
        rehearsal.invited_participations.add(p_past)
        Attendance.objects.create(
            rehearsal=rehearsal, participation=p_past, status=Attendance.Status.PRESENT
        )

        dossier = get_artist_dossier(artist)
        stats = dossier["stats"]

        self.assertEqual(stats["projects_total"], 3)
        self.assertEqual(stats["projects_confirmed"], 2)
        self.assertEqual(stats["projects_upcoming"], 1)
        self.assertEqual(stats["projects_completed"], 1)
        self.assertEqual(stats["invitations_declined"], 1)
        self.assertAlmostEqual(stats["acceptance_rate"], 2 / 3)
        self.assertEqual(stats["attendance_present"], 1)
        self.assertEqual(stats["attendance_rate"], 1.0)
        self.assertEqual(stats["rehearsals_invited"], 1)
        self.assertEqual(stats["top_voice_lines"][0]["voice_line"], "T1")
        self.assertEqual(stats["top_voice_lines"][0]["count"], 2)
        # Nobody else sings tenor on this piece, so the family is undivided and
        # the index goes — the record must not promise a "Tenor 2".
        self.assertEqual(stats["top_voice_lines"][0]["label"], "Tenor")
        self.assertEqual(len(dossier["projects"]), 3)
        # History is ordered newest-first by project date; each carries its castings.
        self.assertEqual(dossier["projects"][0]["title"], "Future Gala")
        past_entry = next(p for p in dossier["projects"] if p["title"] == "Past Concert")
        self.assertEqual(past_entry["castings"][0]["voice_line_label"], "Tenor")

    def test_dossier_rate_keeps_an_excused_evening_in_the_denominator(self):
        from datetime import timedelta

        from django.utils import timezone

        from .models import Artist, Attendance, Participation, Project, Rehearsal
        from .queries import get_artist_dossier

        artist = Artist.objects.create(
            first_name="Ewa", last_name="Nowak", email="ewa@example.com", voice_type="SOP"
        )
        project = Project.objects.create(
            title="Season", date_time=timezone.now() - timedelta(days=2),
            status=Project.Status.COMPLETED,
        )
        seat = Participation.objects.create(
            artist=artist, project=project, status=Participation.Status.CONFIRMED
        )
        for days, status in ((20, Attendance.Status.PRESENT), (13, Attendance.Status.EXCUSED)):
            evening = Rehearsal.objects.create(
                project=project, date_time=timezone.now() - timedelta(days=days)
            )
            Attendance.objects.create(rehearsal=evening, participation=seat, status=status)

        stats = get_artist_dossier(artist)["stats"]

        self.assertEqual(stats["attendance_rate"], 0.5)

    def test_dossier_keeps_index_where_the_piece_is_actually_divided(self):
        """A second tenor line on the same piece makes "Tenor 1" true again."""
        from datetime import timedelta

        from django.utils import timezone

        from archive.models import Piece, PieceVoiceRequirement

        from .models import Artist, Participation, Project, ProjectPieceCasting
        from .queries import get_artist_dossier

        artist = Artist.objects.create(
            first_name="Adam", last_name="Tenorowy", email="adam@example.com", voice_type="TEN"
        )
        project = Project.objects.create(
            title="Divided", date_time=timezone.now() - timedelta(days=3),
            status=Project.Status.COMPLETED,
        )
        participation = Participation.objects.create(
            artist=artist, project=project, status=Participation.Status.CONFIRMED
        )
        piece = Piece.objects.create(title="Miserere")
        PieceVoiceRequirement.objects.create(piece=piece, voice_line="T1", quantity=2)
        PieceVoiceRequirement.objects.create(piece=piece, voice_line="T2", quantity=2)
        ProjectPieceCasting.objects.create(
            participation=participation, piece=piece, voice_line="T1"
        )

        dossier = get_artist_dossier(artist)

        self.assertEqual(
            dossier["projects"][0]["castings"][0]["voice_line_label"], "Tenor 1"
        )
        self.assertEqual(dossier["stats"]["top_voice_lines"][0]["label"], "Tenor 1")

    def test_dossier_reads_earnings_from_the_ledger_excluding_declined(self):
        from datetime import timedelta

        from django.utils import timezone

        from finance.dtos import PayFeesDTO
        from finance.services.ledger import LedgerService

        from .models import Artist, Participation, Project
        from .queries import get_artist_dossier

        artist = Artist.objects.create(
            first_name="Eve", last_name="Earner", email="eve@example.com", voice_type="SOP"
        )
        p1 = Project.objects.create(title="Gala A", date_time=timezone.now() - timedelta(days=5))
        p2 = Project.objects.create(title="Gala B", date_time=timezone.now() - timedelta(days=2))
        p3 = Project.objects.create(title="Gala C", date_time=timezone.now() + timedelta(days=5))
        seats = [
            Participation.objects.create(artist=artist, project=project, status=Participation.Status.CONFIRMED)
            for project in (p1, p2, p3)
        ]

        # Paid 500, owed 300, and 999 priced before the singer declined, which
        # is no longer owed and must be ignored entirely.
        paid = price(p1, participation=seats[0], amount="500")
        LedgerService.pay(p1, PayFeesDTO(ids=(paid.pk,), paid_on=timezone.localdate()), actor=None)
        price(p2, participation=seats[1], amount="300")
        price(p3, participation=seats[2], amount="999")
        Participation.objects.filter(pk=seats[2].pk).update(status=Participation.Status.DECLINED)

        stats = get_artist_dossier(artist)["stats"]
        self.assertEqual(stats["earnings_paid"], "500.00")
        self.assertEqual(stats["earnings_outstanding"], "300.00")
        self.assertEqual(stats["projects_paid"], 1)

    def test_dossier_reports_leadership_from_grants_and_led_by(self):
        """Projects led come from every delegation row (revoked included); the
        evenings led come from `Rehearsal.led_by`, never from the grant. A led
        project without a seat lives only in the leadership list."""
        from .models import Artist, Participation, Project, Rehearsal, RehearsalDelegate
        from .queries import get_artist_dossier

        leader = Artist.objects.create(
            first_name="Lea", last_name="Liderka", email="lea@example.com", voice_type="SOP"
        )
        sung_and_led = Project.objects.create(
            title="Sung and led", date_time=timezone.now() + timedelta(days=20),
            status=Project.Status.ACTIVE,
        )
        led_without_seat = Project.objects.create(
            title="Led only", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.ACTIVE,
        )
        closed = Project.objects.create(
            title="Closed", date_time=timezone.now() - timedelta(days=40),
            status=Project.Status.COMPLETED,
        )
        sung_only = Project.objects.create(
            title="Sung only", date_time=timezone.now() + timedelta(days=5),
            status=Project.Status.ACTIVE,
        )
        Participation.objects.create(
            artist=leader, project=sung_and_led, status=Participation.Status.CONFIRMED
        )
        Participation.objects.create(
            artist=leader, project=sung_only, status=Participation.Status.CONFIRMED
        )
        RehearsalDelegate.objects.create(
            project=sung_and_led, artist=leader, can_open_materials=False
        )
        RehearsalDelegate.objects.create(project=led_without_seat, artist=leader)
        revoked = RehearsalDelegate.objects.create(project=closed, artist=leader)
        revoked.is_deleted = True
        revoked.save(update_fields=["is_deleted"])

        # Two evenings behind her, one ahead, one behind on a project she was
        # merely granted: the count is of past `led_by` rows and nothing else.
        for days in (-3, -1):
            Rehearsal.objects.create(
                project=sung_and_led, led_by=leader,
                date_time=timezone.now() + timedelta(days=days),
            )
        Rehearsal.objects.create(
            project=sung_and_led, led_by=leader,
            date_time=timezone.now() + timedelta(days=2),
        )
        Rehearsal.objects.create(
            project=led_without_seat, date_time=timezone.now() - timedelta(days=1)
        )

        dossier = get_artist_dossier(leader)
        leadership = dossier["leadership"]

        self.assertEqual(leadership["projects_led"], 3)
        self.assertEqual(leadership["rehearsals_led"], 2)
        self.assertEqual(leadership["debriefs_written"], 0)

        by_title = {row["title"]: row for row in leadership["projects"]}
        self.assertEqual(set(by_title), {"Sung and led", "Led only", "Closed"})
        self.assertTrue(by_title["Led only"]["is_live"])
        self.assertFalse(by_title["Closed"]["is_live"])
        self.assertEqual(
            by_title["Sung and led"]["scopes"],
            {
                "marks": True, "roll_call": True, "materials": False,
                "choir_marks": False, "manage_rehearsals": False,
            },
        )

        history = {row["title"]: row for row in dossier["projects"]}
        self.assertEqual(set(history), {"Sung and led", "Sung only"})
        self.assertTrue(history["Sung and led"]["led"])
        self.assertFalse(history["Sung only"]["led"])


class ArtistListLeaderFlagTests(APITestCase):
    """`is_project_leader` on the manager's roster list: a live grant on an open
    project and nothing else — a closed project or a revoked row leaves the
    badge off."""

    def setUp(self) -> None:
        from .models import RehearsalDelegate

        User = get_user_model()
        self.manager = User.objects.create_user(
            username="mgr-leader-flag", email="mgr-leader-flag@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)

        self.leader = Artist.objects.create(
            first_name="Lea", last_name="Live", email="lea-live@example.com", voice_type="SOP"
        )
        self.former = Artist.objects.create(
            first_name="Fay", last_name="Former", email="fay@example.com", voice_type="ALT"
        )
        self.singer = Artist.objects.create(
            first_name="Sam", last_name="Singer", email="sam@example.com", voice_type="TEN"
        )
        open_project = Project.objects.create(
            title="Open", date_time=timezone.now() + timedelta(days=10),
            status=Project.Status.ACTIVE,
        )
        closed_project = Project.objects.create(
            title="Closed", date_time=timezone.now() - timedelta(days=10),
            status=Project.Status.COMPLETED,
        )
        RehearsalDelegate.objects.create(project=open_project, artist=self.leader)
        RehearsalDelegate.objects.create(project=closed_project, artist=self.former)

    def test_list_flags_only_the_live_leader(self) -> None:
        self.client.force_authenticate(user=self.manager)
        response = self.client.get("/api/artists/")
        self.assertEqual(response.status_code, 200)
        rows = response.json()
        rows = rows["results"] if isinstance(rows, dict) else rows
        flags = {row["id"]: row["is_project_leader"] for row in rows}
        self.assertTrue(flags[str(self.leader.id)])
        self.assertFalse(flags[str(self.former.id)])
        self.assertFalse(flags[str(self.singer.id)])

    def test_patch_response_keeps_the_flag(self) -> None:
        self.client.force_authenticate(user=self.manager)
        response = self.client.patch(
            f"/api/artists/{self.leader.id}/", {"last_name": "Renamed"}, format="json"
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["is_project_leader"])


class RosterPayloadMoneyTests(APITestCase):
    """
    A cast seat and a crew booking read the same for a manager and for a
    member: who is on the project, never what they are paid. Fees live in the
    finance ledger alone, and the ledger is never embedded in roster payloads.
    """

    MONEY_KEYS = frozenset({"fee", "is_paid", "paid_at", "contract_amount", "cost_amount", "paid_on"})

    def setUp(self) -> None:
        from django.utils import timezone

        from core.constants import AppRole
        from core.models import UserProfile

        from .models import Artist, Collaborator, CrewAssignment, Participation, Project, VoiceType

        User = get_user_model()

        self.manager = User.objects.create_user(
            username="mgr", email="mgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)

        self.artist_user = User.objects.create_user(
            username="singer", email="singer@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.artist_user, role=AppRole.ARTIST)

        # Announced, not the model default: what a chorister may read here is
        # gated on holding a seat in a project they have been told about.
        self.project = Project.objects.create(
            title="Spring Gala", date_time=timezone.now(), timezone="UTC",
            status=Project.Status.ACTIVE,
        )
        self.artist = Artist.objects.create(
            user=self.artist_user, first_name="Ada", last_name="Lovelace",
            email="singer@test.pl", voice_type=VoiceType.ALTO,
        )
        self.participation = Participation.objects.create(
            artist=self.artist, project=self.project,
            status=Participation.Status.CONFIRMED,
        )
        self.collaborator = Collaborator.objects.create(
            first_name="Sound", last_name="Engineer",
            specialty=Collaborator.Specialty.SOUND,
        )
        self.crew = CrewAssignment.objects.create(
            collaborator=self.collaborator, project=self.project,
            role_description="FOH mix",
        )

    def test_roster_payloads_carry_no_money_for_anybody(self) -> None:
        price(self.project, participation=self.participation, amount="500")
        price(self.project, crew=self.crew, amount="800")
        urls = (
            f"/api/participations/{self.participation.id}/",
            f"/api/crew-assignments/{self.crew.id}/",
        )
        for user in (self.manager, self.artist_user):
            for url in urls:
                with self.subTest(user=user.username, url=url):
                    self.client.force_authenticate(user=user)
                    resp = self.client.get(url)
                    self.assertEqual(resp.status_code, 200)
                    self.assertFalse(self.MONEY_KEYS & set(resp.data))

    def test_crew_serializer_exposes_name_and_specialty(self) -> None:
        self.client.force_authenticate(user=self.manager)
        # Pin the language so the translated choice display is deterministic.
        # LocaleMiddleware IS active, so it activates the request's Accept-Language
        # mid-request — a bare translation.override() gets overridden. Send the
        # header to render the choice display under English.
        #
        # And put it back: the middleware activates for the whole thread and
        # never deactivates, so without this every later test in the process
        # runs under English — which is invisible until some other suite asserts
        # on translated copy, as the call sheet's now does.
        self.addCleanup(translation.deactivate)
        resp = self.client.get(
            f"/api/crew-assignments/{self.crew.id}/",
            HTTP_ACCEPT_LANGUAGE="en",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["collaborator_name"], "Sound Engineer")
        self.assertEqual(resp.data["collaborator_specialty_display"], "Sound Engineering")


class CollaboratorPiiExposureTests(APITestCase):
    """
    A non-manager must never be able to read an external collaborator's contact
    PII (email / phone) through the roster endpoints, while managers still see
    the full record. Guards against regressing the role-based serializer split
    on `CollaboratorViewSet`.
    """

    def setUp(self) -> None:
        from core.constants import AppRole
        from core.models import UserProfile

        from .models import Collaborator

        User = get_user_model()

        self.manager = User.objects.create_user(
            username="mgr-collab", email="mgr-collab@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)

        self.artist_user = User.objects.create_user(
            username="singer-collab", email="singer-collab@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.artist_user, role=AppRole.ARTIST)

        self.collaborator = Collaborator.objects.create(
            first_name="Sound", last_name="Engineer",
            email="foh@external.example", phone_number="+48123456789",
            company_name="Acme Audio", specialty=Collaborator.Specialty.SOUND,
        )

    def test_non_manager_list_hides_contact_pii(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        # Pin language so the translated specialty display is deterministic.
        # LocaleMiddleware renders the response under the request's Accept-Language
        # — and leaves it active for the thread, so it has to be put back.
        self.addCleanup(translation.deactivate)
        resp = self.client.get("/api/collaborators/", HTTP_ACCEPT_LANGUAGE="en")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.data), 1)
        row = resp.data[0]
        self.assertNotIn("email", row)
        self.assertNotIn("phone_number", row)
        # Professional identity stays visible (it is not personal contact data).
        self.assertEqual(row["last_name"], "Engineer")
        self.assertEqual(row["company_name"], "Acme Audio")
        self.assertEqual(row["specialty_display"], "Sound Engineering")

    def test_non_manager_detail_hides_contact_pii(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        resp = self.client.get(f"/api/collaborators/{self.collaborator.id}/")
        self.assertEqual(resp.status_code, 200)
        self.assertNotIn("email", resp.data)
        self.assertNotIn("phone_number", resp.data)

    def test_manager_sees_full_contact_pii(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.get(f"/api/collaborators/{self.collaborator.id}/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["email"], "foh@external.example")
        self.assertEqual(resp.data["phone_number"], "+48123456789")

    def test_non_manager_cannot_create_collaborator(self) -> None:
        # Write access is still manager-only (IsManagerOrReadOnly).
        self.client.force_authenticate(user=self.artist_user)
        resp = self.client.post(
            "/api/collaborators/",
            {"first_name": "New", "last_name": "Crew", "specialty": "OTHER"},
            format="json",
        )
        self.assertEqual(resp.status_code, 403)


class CollaboratorBlankEmailTests(APITestCase):
    """
    Most external crew are reachable by phone only, so "no e-mail" has to be
    storable any number of times — while two people sharing a real address stays
    a duplicate worth rejecting. The form sends '' for an untouched field, which
    the database and DRF's constraint-derived UniqueValidator both read as a
    value; these pin the whole path from that '' down to the index.
    """

    def setUp(self) -> None:
        from core.constants import AppRole
        from core.models import UserProfile

        User = get_user_model()
        self.manager = User.objects.create_user(
            username="mgr-blank-mail", email="mgr-blank-mail@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        self.client.force_authenticate(user=self.manager)

    def _create(self, **overrides: object):
        payload: dict[str, object] = {
            "first_name": "Crew",
            "last_name": "Member",
            "email": "",
            "phone_number": "",
            "company_name": "",
            "specialty": "OTHER",
        }
        payload.update(overrides)
        return self.client.post("/api/collaborators/", payload, format="json")

    def test_two_collaborators_without_email_can_coexist(self) -> None:
        from .models import Collaborator

        first = self._create(last_name="Driver")
        second = self._create(last_name="Stagehand")
        self.assertEqual(first.status_code, 201)
        self.assertEqual(second.status_code, 201, second.data)
        # Blank is folded into NULL, so the column holds one spelling of "absent".
        self.assertEqual(Collaborator.objects.filter(email__isnull=True).count(), 2)

    def test_duplicate_real_email_is_still_rejected(self) -> None:
        self.assertEqual(self._create(email="foh@external.example").status_code, 201)
        clash = self._create(last_name="Impostor", email="foh@external.example")
        self.assertEqual(clash.status_code, 400)
        self.assertIn("email", clash.data["errors"])

    def test_clearing_an_email_does_not_collide_with_a_contactless_row(self) -> None:
        from .models import Collaborator

        self._create(last_name="Driver")
        addressed = self._create(last_name="Engineer", email="foh@external.example")
        resp = self.client.patch(
            f"/api/collaborators/{addressed.data['id']}/", {"email": ""}, format="json"
        )
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertIsNone(Collaborator.objects.get(last_name="Engineer").email)

    def test_index_tolerates_blank_written_outside_the_serializer(self) -> None:
        # Admin and management commands write '' straight through; the partial
        # index must not turn that into an IntegrityError.
        from .models import Collaborator

        Collaborator.objects.create(first_name="A", last_name="Roadie", email="")
        Collaborator.objects.create(first_name="B", last_name="Roadie", email="")
        self.assertEqual(Collaborator.objects.filter(email="").count(), 2)


def _pdf_upload(name: str = "score.pdf") -> SimpleUploadedFile:
    return SimpleUploadedFile(name, b"%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF", content_type="application/pdf")


def _audio_upload(name: str = "track.mp3") -> SimpleUploadedFile:
    return SimpleUploadedFile(name, b"ID3\x03\x00\x00\x00track", content_type="audio/mpeg")


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class MaterialsAccessControlTests(APITestCase):
    """
    The chorister materials boundary: setlists / castings / crew are visible only
    for projects the singer is cast in; the raw repertoire archive is manager-only;
    and scores are delivered through a status-aware gate that revokes access the
    moment the singer's projects featuring the piece close.
    """

    def setUp(self) -> None:
        from django.utils import timezone

        from archive.models import Composer, Piece, ScoreEdition, Track
        from core.constants import AppRole, VoiceLine
        from core.models import UserProfile

        from .models import (
            Artist,
            Collaborator,
            CrewAssignment,
            Participation,
            ProgramItem,
            Project,
            ProjectPieceCasting,
            VoiceType,
        )

        User = get_user_model()
        now = timezone.now()

        self.manager = User.objects.create_user(username="mat-mgr", email="mat-mgr@test.pl", password="pw123456")
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)

        self.singer_user = User.objects.create_user(username="mat-singer", email="mat-singer@test.pl", password="pw123456")
        UserProfile.objects.create(user=self.singer_user, role=AppRole.ARTIST)
        self.singer = Artist.objects.create(
            user=self.singer_user, first_name="Mia", last_name="Singer",
            email="mat-singer@test.pl", voice_type=VoiceType.SOPRANO,
        )

        self.outsider_user = User.objects.create_user(username="mat-out", email="mat-out@test.pl", password="pw123456")
        UserProfile.objects.create(user=self.outsider_user, role=AppRole.ARTIST)
        self.outsider = Artist.objects.create(
            user=self.outsider_user, first_name="Otto", last_name="Outsider",
            email="mat-out@test.pl", voice_type=VoiceType.BASS,
        )

        composer = Composer.objects.create(first_name="Johann", last_name="Bach")
        self.piece_live = Piece.objects.create(title="Live Motet", composer=composer)
        self.piece_closed = Piece.objects.create(title="Past Anthem", composer=composer)
        self.piece_foreign = Piece.objects.create(title="Foreign Cantata", composer=composer)

        # Project the singer is actively cast in.
        self.project_live = Project.objects.create(title="Spring Concert", date_time=now, status=Project.Status.ACTIVE)
        self.part_live = Participation.objects.create(
            artist=self.singer, project=self.project_live, status=Participation.Status.CONFIRMED,
        )
        ProgramItem.objects.create(project=self.project_live, piece=self.piece_live, order=1)
        self.casting_live = ProjectPieceCasting.objects.create(
            participation=self.part_live, piece=self.piece_live, voice_line=VoiceLine.SOPRANO_1,
            notes="Lead the descant",
        )
        self.edition_live = ScoreEdition.objects.create(
            piece=self.piece_live, pdf_file=_pdf_upload(), original_filename="live.pdf", sha256="", page_count=1,
        )
        Track.objects.create(piece=self.piece_live, voice_part=VoiceLine.SOPRANO_1, audio_file=_audio_upload())

        # Project the singer was cast in, now completed.
        self.project_closed = Project.objects.create(title="Winter Gala", date_time=now, status=Project.Status.COMPLETED)
        self.part_closed = Participation.objects.create(
            artist=self.singer, project=self.project_closed, status=Participation.Status.CONFIRMED,
        )
        ProgramItem.objects.create(project=self.project_closed, piece=self.piece_closed, order=1)
        self.edition_closed = ScoreEdition.objects.create(
            piece=self.piece_closed, pdf_file=_pdf_upload(), original_filename="closed.pdf", sha256="", page_count=1,
        )
        Track.objects.create(piece=self.piece_closed, voice_part=VoiceLine.ALTO_1, audio_file=_audio_upload())

        # A project the singer has nothing to do with.
        self.project_foreign = Project.objects.create(title="Other Choir Night", date_time=now, status=Project.Status.ACTIVE)
        part_foreign = Participation.objects.create(
            artist=self.outsider, project=self.project_foreign, status=Participation.Status.CONFIRMED,
        )
        ProgramItem.objects.create(project=self.project_foreign, piece=self.piece_foreign, order=1)
        ProjectPieceCasting.objects.create(
            participation=part_foreign, piece=self.piece_foreign, voice_line=VoiceLine.BASS_1,
        )
        self.edition_foreign = ScoreEdition.objects.create(
            piece=self.piece_foreign, pdf_file=_pdf_upload(), original_filename="foreign.pdf", sha256="", page_count=1,
        )
        collaborator = Collaborator.objects.create(
            first_name="Sound", last_name="Guy", specialty=Collaborator.Specialty.SOUND,
        )
        CrewAssignment.objects.create(collaborator=collaborator, project=self.project_foreign)
        self.crew_live = CrewAssignment.objects.create(
            collaborator=collaborator, project=self.project_live, role_description="FOH",
        )

    # --- cross-project partitioning ------------------------------------- #

    def test_singer_program_items_scoped_to_their_projects(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get("/api/program-items/")
        self.assertEqual(resp.status_code, 200)
        piece_ids = {str(row["piece"]) for row in resp.data}
        self.assertIn(str(self.piece_live.id), piece_ids)
        self.assertIn(str(self.piece_closed.id), piece_ids)
        self.assertNotIn(str(self.piece_foreign.id), piece_ids)  # foreign project hidden

    def test_singer_piece_castings_scoped_to_their_projects(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get("/api/piece-castings/")
        self.assertEqual(resp.status_code, 200)
        project_ids = {row["project_id"] for row in resp.data}
        self.assertIn(str(self.project_live.id), project_ids)
        self.assertNotIn(str(self.project_foreign.id), project_ids)

    def test_singer_crew_scoped_to_their_projects(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get("/api/crew-assignments/")
        self.assertEqual(resp.status_code, 200)
        project_ids = {str(row["project"]) for row in resp.data}
        self.assertIn(str(self.project_live.id), project_ids)
        self.assertNotIn(str(self.project_foreign.id), project_ids)

    def test_manager_sees_all_program_items(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.get("/api/program-items/")
        piece_ids = {str(row["piece"]) for row in resp.data}
        self.assertIn(str(self.piece_foreign.id), piece_ids)

    # --- raw archive endpoints are manager-only ------------------------- #

    def test_archive_endpoints_are_manager_only_for_singers(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        for path in ("/api/pieces/", "/api/tracks/", "/api/archive/editions/",
                     "/api/composers/", "/api/piece-voice-requirements/"):
            self.assertEqual(self.client.get(path).status_code, 403, msg=path)

    def test_archive_editions_readable_by_manager(self) -> None:
        self.client.force_authenticate(user=self.manager)
        self.assertEqual(self.client.get("/api/archive/editions/").status_code, 200)

    # --- score download gate -------------------------------------------- #

    def _score_url(self, edition) -> str:
        return f"/api/materials/scores/{edition.id}/download/"

    def test_singer_can_download_score_of_live_project(self) -> None:
        # Editions default to a protected licence, so a chorister's copy is
        # watermarked on the way out (rendering is stubbed here — the host has no
        # WeasyPrint; the watermark itself is covered in test_score_protection).
        # This test only asserts the access gate still yields the score.
        self.client.force_authenticate(user=self.singer_user)
        with patch("roster.views.stamp_pdf", return_value=b"%PDF-stamped"):
            resp = self.client.get(self._score_url(self.edition_live))
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp["Content-Type"], "application/pdf")

    def test_singer_cannot_download_score_of_closed_project(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(self._score_url(self.edition_closed))
        # 404 (not 403): a revoked score is indistinguishable from a missing one.
        self.assertEqual(resp.status_code, 404)

    def test_singer_cannot_download_score_of_foreign_project(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(self._score_url(self.edition_foreign))
        self.assertEqual(resp.status_code, 404)

    def test_manager_can_download_any_score(self) -> None:
        self.client.force_authenticate(user=self.manager)
        for edition in (self.edition_live, self.edition_closed, self.edition_foreign):
            self.assertEqual(self.client.get(self._score_url(edition)).status_code, 200)

    # --- materials dashboard reflects the gate -------------------------- #

    def test_materials_dashboard_locks_closed_project_scores_and_tracks(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get("/api/participations/materials-dashboard/")
        self.assertEqual(resp.status_code, 200)
        by_status = {entry["project"]["status"]: entry for entry in resp.data}

        live_piece = by_status[self.project_live.status]["program"][0]["piece"]
        self.assertEqual(len(live_piece["editions"]), 1)
        self.assertEqual(len(live_piece["tracks"]), 1)
        # The score URL is the gated endpoint, never a bare /media/ link.
        self.assertIn("/api/materials/scores/", live_piece["editions"][0]["pdf_file"])
        self.assertNotIn("/media/", live_piece["editions"][0]["pdf_file"])

        closed_piece = by_status[self.project_closed.status]["program"][0]["piece"]
        self.assertEqual(closed_piece["editions"], [])  # scores withheld after close
        self.assertEqual(closed_piece["tracks"], [])

    # --- project score_pdf endpoint ------------------------------------- #

    def test_project_score_pdf_blocked_for_singer_after_close(self) -> None:
        self.project_closed.score_pdf = _pdf_upload("concert.pdf")
        self.project_closed.save(update_fields=["score_pdf"])

        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(f"/api/projects/{self.project_closed.id}/score_pdf/")
        self.assertEqual(resp.status_code, 403)

    def test_project_score_pdf_available_to_manager_after_close(self) -> None:
        self.project_closed.score_pdf = _pdf_upload("concert.pdf")
        self.project_closed.save(update_fields=["score_pdf"])

        self.client.force_authenticate(user=self.manager)
        resp = self.client.get(f"/api/projects/{self.project_closed.id}/score_pdf/")
        self.assertEqual(resp.status_code, 200)

    # --- serializers never leak a bare /media/ score link --------------- #

    def test_project_serializer_score_pdf_is_gated_and_hidden_after_close(self) -> None:
        self.project_live.score_pdf = _pdf_upload("live.pdf")
        self.project_live.save(update_fields=["score_pdf"])
        self.project_closed.score_pdf = _pdf_upload("past.pdf")
        self.project_closed.save(update_fields=["score_pdf"])

        self.client.force_authenticate(user=self.singer_user)
        live = self.client.get(f"/api/projects/{self.project_live.id}/")
        self.assertEqual(live.status_code, 200)
        self.assertIsNotNone(live.data["score_pdf"])
        self.assertIn("/score_pdf/", live.data["score_pdf"])
        self.assertNotIn("/media/", live.data["score_pdf"])

        closed = self.client.get(f"/api/projects/{self.project_closed.id}/")
        self.assertIsNone(closed.data["score_pdf"])  # withheld from singer after close

    def test_project_serializer_score_pdf_visible_to_manager_after_close(self) -> None:
        self.project_closed.score_pdf = _pdf_upload("past.pdf")
        self.project_closed.save(update_fields=["score_pdf"])

        self.client.force_authenticate(user=self.manager)
        resp = self.client.get(f"/api/projects/{self.project_closed.id}/")
        self.assertIsNotNone(resp.data["score_pdf"])

    def test_archive_edition_pdf_is_served_through_the_gate_for_managers(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.get(f"/api/archive/editions/{self.edition_live.id}/")
        self.assertEqual(resp.status_code, 200)
        self.assertIn("/api/materials/scores/", resp.data["pdf_file"])
        self.assertNotIn("/media/", resp.data["pdf_file"])

    # --- score annotations: same gate as the score itself --------------- #

    def _make_annotation(self, edition, layer="shared"):
        from archive.models import Annotation
        return Annotation.objects.create(
            edition=edition, page_number=1, annotation_type="FH",
            payload={"paths": [[[0.1, 0.1], [0.2, 0.2]]], "width": 0.004},
            layer_name=layer, created_by=self.manager,
        )

    def test_manager_can_create_annotation_and_created_by_is_stamped(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post("/api/archive/annotations/", {
            "edition": str(self.edition_live.id), "page_number": 1,
            "annotation_type": "CM", "payload": {"x": 0.5, "y": 0.5, "text": "Watch me here"},
            "layer_name": "shared",
        }, format="json")
        self.assertEqual(resp.status_code, 201, msg=resp.data)
        self.assertEqual(str(resp.data["created_by"]), str(self.manager.id))

    def test_singer_cannot_create_annotation(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.post("/api/archive/annotations/", {
            "edition": str(self.edition_live.id), "page_number": 1,
            "annotation_type": "CM", "payload": {"x": 0.5, "y": 0.5, "text": "no"},
            "layer_name": "shared",
        }, format="json")
        self.assertEqual(resp.status_code, 403)

    def test_singer_sees_only_shared_layer_on_live_edition(self) -> None:
        shared = self._make_annotation(self.edition_live, layer="shared")
        self._make_annotation(self.edition_live, layer="conductor")  # private
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(f"/api/archive/annotations/?edition={self.edition_live.id}")
        self.assertEqual(resp.status_code, 200)
        ids = {row["id"] for row in resp.data}
        self.assertEqual(ids, {str(shared.id)})

    def test_manager_sees_all_layers_on_live_edition(self) -> None:
        self._make_annotation(self.edition_live, layer="shared")
        self._make_annotation(self.edition_live, layer="conductor")
        self.client.force_authenticate(user=self.manager)
        resp = self.client.get(f"/api/archive/annotations/?edition={self.edition_live.id}")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.data), 2)

    def test_singer_cannot_see_annotations_on_closed_edition(self) -> None:
        self._make_annotation(self.edition_closed, layer="shared")
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(f"/api/archive/annotations/?edition={self.edition_closed.id}")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data, [])

    def test_singer_cannot_see_annotations_on_foreign_edition(self) -> None:
        self._make_annotation(self.edition_foreign, layer="shared")
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(f"/api/archive/annotations/?edition={self.edition_foreign.id}")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data, [])

    def test_singer_cannot_delete_annotation(self) -> None:
        ann = self._make_annotation(self.edition_live, layer="shared")
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.delete(f"/api/archive/annotations/{ann.id}/")
        self.assertEqual(resp.status_code, 403)

    def test_manager_can_clear_all_annotations_on_edition(self) -> None:
        from archive.models import Annotation
        self._make_annotation(self.edition_live, layer="shared")
        self._make_annotation(self.edition_live, layer="conductor")
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post(
            "/api/archive/annotations/clear/",
            {"edition": str(self.edition_live.id)}, format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["deleted"], 2)
        self.assertEqual(
            Annotation.objects.filter(edition=self.edition_live, is_deleted=False).count(), 0,
        )

    def test_singer_clear_never_touches_shared_layer(self) -> None:
        from archive.models import Annotation
        shared = self._make_annotation(self.edition_live, layer="shared")
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.post(
            "/api/archive/annotations/clear/",
            {"edition": str(self.edition_live.id)}, format="json",
        )
        # Clear is allowed for singers but scoped to their OWN personal layer —
        # the conductor's shared markup must survive untouched.
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["deleted"], 0)
        self.assertTrue(
            Annotation.objects.filter(pk=shared.pk, is_deleted=False).exists(),
        )

    # --- personal layer: the chorister's own pencil marks ---------------- #

    def _personal_payload(self, edition, text="my cue"):
        return {
            "edition": str(edition.id), "page_number": 1,
            "annotation_type": "CM", "payload": {"x": 0.5, "y": 0.5, "text": text},
            "layer_name": "personal",
        }

    def test_singer_can_create_personal_annotation_on_live_edition(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.post(
            "/api/archive/annotations/",
            self._personal_payload(self.edition_live), format="json",
        )
        self.assertEqual(resp.status_code, 201, msg=resp.data)
        self.assertEqual(str(resp.data["created_by"]), str(self.singer_user.id))
        self.assertEqual(resp.data["layer_name"], "personal")

    def test_singer_cannot_create_personal_annotation_without_live_access(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        for edition in (self.edition_closed, self.edition_foreign):
            resp = self.client.post(
                "/api/archive/annotations/",
                self._personal_payload(edition), format="json",
            )
            self.assertEqual(resp.status_code, 403, msg=resp.data)

    def test_singer_can_create_stamp_on_personal_layer(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.post("/api/archive/annotations/", {
            "edition": str(self.edition_live.id), "page_number": 1,
            "annotation_type": "ST", "payload": {"x": 0.3, "y": 0.4, "symbol": "breath"},
            "layer_name": "personal",
        }, format="json")
        self.assertEqual(resp.status_code, 201, msg=resp.data)
        self.assertEqual(resp.data["payload"]["symbol"], "breath")

    def test_singer_can_update_and_delete_own_personal_annotation(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        created = self.client.post(
            "/api/archive/annotations/",
            self._personal_payload(self.edition_live), format="json",
        ).data
        patched = self.client.patch(
            f"/api/archive/annotations/{created['id']}/",
            {"payload": {"x": 0.5, "y": 0.5, "text": "edited"}}, format="json",
        )
        self.assertEqual(patched.status_code, 200, msg=patched.data)
        self.assertEqual(patched.data["payload"]["text"], "edited")
        deleted = self.client.delete(f"/api/archive/annotations/{created['id']}/")
        self.assertEqual(deleted.status_code, 204)

    def test_singer_cannot_promote_personal_annotation_to_shared(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        created = self.client.post(
            "/api/archive/annotations/",
            self._personal_payload(self.edition_live), format="json",
        ).data
        resp = self.client.patch(
            f"/api/archive/annotations/{created['id']}/",
            {"layer_name": "shared"}, format="json",
        )
        self.assertEqual(resp.status_code, 403)

    def test_personal_annotations_are_private_even_from_the_manager(self) -> None:
        # Singer leaves a personal mark…
        self.client.force_authenticate(user=self.singer_user)
        self.client.post(
            "/api/archive/annotations/",
            self._personal_payload(self.edition_live, text="secret"), format="json",
        )
        # …the manager's list must not contain it (their own personal is fine).
        self._make_annotation(self.edition_live, layer="personal")  # manager-owned
        self.client.force_authenticate(user=self.manager)
        resp = self.client.get(f"/api/archive/annotations/?edition={self.edition_live.id}")
        self.assertEqual(resp.status_code, 200)
        personal_rows = [r for r in resp.data if r["layer_name"] == "personal"]
        self.assertEqual(len(personal_rows), 1)
        self.assertEqual(str(personal_rows[0]["created_by"]), str(self.manager.id))

    def test_singer_list_includes_shared_and_own_personal_only(self) -> None:
        shared = self._make_annotation(self.edition_live, layer="shared")
        self._make_annotation(self.edition_live, layer="conductor")
        self._make_annotation(self.edition_live, layer="personal")  # manager's own
        self.client.force_authenticate(user=self.singer_user)
        mine = self.client.post(
            "/api/archive/annotations/",
            self._personal_payload(self.edition_live), format="json",
        ).data
        resp = self.client.get(f"/api/archive/annotations/?edition={self.edition_live.id}")
        self.assertEqual(resp.status_code, 200)
        ids = {row["id"] for row in resp.data}
        self.assertEqual(ids, {str(shared.id), str(mine["id"])})

    def test_manager_clear_leaves_personal_layers_alone(self) -> None:
        from archive.models import Annotation
        self._make_annotation(self.edition_live, layer="shared")
        self._make_annotation(self.edition_live, layer="conductor")
        self.client.force_authenticate(user=self.singer_user)
        self.client.post(
            "/api/archive/annotations/",
            self._personal_payload(self.edition_live), format="json",
        )
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post(
            "/api/archive/annotations/clear/",
            {"edition": str(self.edition_live.id)}, format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["deleted"], 2)
        self.assertEqual(
            Annotation.objects.filter(
                edition=self.edition_live, is_deleted=False, layer_name="personal",
            ).count(),
            1,
        )

    def test_singer_clear_deletes_only_own_personal_marks(self) -> None:
        from archive.models import Annotation
        shared = self._make_annotation(self.edition_live, layer="shared")
        self.client.force_authenticate(user=self.singer_user)
        self.client.post(
            "/api/archive/annotations/",
            self._personal_payload(self.edition_live), format="json",
        )
        resp = self.client.post(
            "/api/archive/annotations/clear/",
            {"edition": str(self.edition_live.id)}, format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["deleted"], 1)
        self.assertTrue(
            Annotation.objects.filter(pk=shared.pk, is_deleted=False).exists(),
        )

    def test_edition_detail_never_embeds_personal_annotations(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        self.client.post(
            "/api/archive/annotations/",
            self._personal_payload(self.edition_live, text="secret"), format="json",
        )
        self.client.force_authenticate(user=self.manager)
        resp = self.client.get(f"/api/archive/editions/{self.edition_live.id}/")
        self.assertEqual(resp.status_code, 200)
        layers = {a["layer_name"] for a in resp.data["annotations"]}
        self.assertNotIn("personal", layers)

    # --- starting pitches: the conductor's rehearsal pitch list ----------- #

    def test_manager_can_set_starting_pitches_and_they_are_sanitized(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.patch(f"/api/pieces/{self.piece_live.id}/", {
            "starting_pitches": [
                {"voice": "  S  ", "note": 6, "octave": 4},
                {"voice": "A", "note": "2", "octave": 4},
                {"voice": "T", "note": 9, "octave": 3},
                {"voice": "B", "note": 2, "octave": 3},
            ],
        }, format="json")
        self.assertEqual(resp.status_code, 200, msg=resp.data)
        self.assertEqual(resp.data["starting_pitches"][0], {"voice": "S", "note": 6, "octave": 4})
        self.assertEqual(resp.data["starting_pitches"][1]["note"], 2)

    def test_starting_pitches_reject_out_of_range_entries(self) -> None:
        self.client.force_authenticate(user=self.manager)
        for bad in (
            [{"voice": "S", "note": 12, "octave": 4}],
            [{"voice": "S", "note": 5, "octave": 9}],
            [{"voice": "", "note": 5, "octave": 4}],
            [{"note": 5, "octave": 4}],
            "not-a-list",
        ):
            resp = self.client.patch(
                f"/api/pieces/{self.piece_live.id}/",
                {"starting_pitches": bad}, format="json",
            )
            self.assertEqual(resp.status_code, 400, msg=resp.data)

    def test_singer_cannot_set_starting_pitches(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.patch(f"/api/pieces/{self.piece_live.id}/", {
            "starting_pitches": [{"voice": "S", "note": 0, "octave": 4}],
        }, format="json")
        self.assertEqual(resp.status_code, 403)

    # --- payload validation + sanitization ------------------------------- #

    def test_freehand_without_paths_is_rejected(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post("/api/archive/annotations/", {
            "edition": str(self.edition_live.id), "page_number": 1,
            "annotation_type": "FH", "payload": {"width": 0.004},
            "layer_name": "shared",
        }, format="json")
        self.assertEqual(resp.status_code, 400)
        # Validation errors are nested under `errors` by the RFC 7807 handler.
        self.assertIn("payload", resp.data.get("errors", resp.data))

    def test_comment_without_text_is_rejected(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post("/api/archive/annotations/", {
            "edition": str(self.edition_live.id), "page_number": 1,
            "annotation_type": "CM", "payload": {"x": 0.5, "y": 0.5, "text": "   "},
            "layer_name": "shared",
        }, format="json")
        self.assertEqual(resp.status_code, 400)

    def test_out_of_range_coordinates_are_clamped_on_write(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post("/api/archive/annotations/", {
            "edition": str(self.edition_live.id), "page_number": 1,
            "annotation_type": "FH",
            "payload": {"paths": [[[1.8, -0.4], [0.5, 0.5]]], "width": 99},
            "layer_name": "shared",
        }, format="json")
        self.assertEqual(resp.status_code, 201, msg=resp.data)
        self.assertEqual(resp.data["payload"]["paths"][0][0], [1.0, 0.0])
        self.assertLessEqual(resp.data["payload"]["width"], 0.2)

    def test_manager_can_create_highlighter_marking(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post("/api/archive/annotations/", {
            "edition": str(self.edition_live.id), "page_number": 1,
            "annotation_type": "HL",
            "payload": {"paths": [[[0.1, 0.1], [0.4, 0.1]]], "width": 0.02},
            "layer_name": "shared",
        }, format="json")
        self.assertEqual(resp.status_code, 201, msg=resp.data)
        self.assertEqual(resp.data["annotation_type"], "HL")

    def test_inline_comment_display_persists(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post("/api/archive/annotations/", {
            "edition": str(self.edition_live.id), "page_number": 1,
            "annotation_type": "CM",
            "payload": {"x": 0.5, "y": 0.5, "text": "Oddech", "display": "inline"},
            "layer_name": "shared",
        }, format="json")
        self.assertEqual(resp.status_code, 201, msg=resp.data)
        self.assertEqual(resp.data["payload"]["display"], "inline")

    def test_manager_can_patch_comment_text(self) -> None:
        ann = self._make_annotation(self.edition_live, layer="shared")
        ann.annotation_type = "CM"
        ann.payload = {"x": 0.5, "y": 0.5, "text": "old", "display": "pin"}
        ann.save(update_fields=["annotation_type", "payload"])
        self.client.force_authenticate(user=self.manager)
        resp = self.client.patch(
            f"/api/archive/annotations/{ann.id}/",
            {"payload": {"x": 0.5, "y": 0.5, "text": "new", "display": "pin"}},
            format="json",
        )
        self.assertEqual(resp.status_code, 200, msg=resp.data)
        self.assertEqual(resp.data["payload"]["text"], "new")

    def test_singer_cannot_patch_annotation(self) -> None:
        ann = self._make_annotation(self.edition_live, layer="shared")
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.patch(
            f"/api/archive/annotations/{ann.id}/",
            {"layer_name": "conductor"}, format="json",
        )
        self.assertEqual(resp.status_code, 403)

    def test_clear_on_missing_edition_returns_404(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post(
            "/api/archive/annotations/clear/",
            {"edition": "00000000-0000-0000-0000-000000000000"}, format="json",
        )
        self.assertEqual(resp.status_code, 404)

    def test_clear_with_malformed_edition_id_returns_400(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post(
            "/api/archive/annotations/clear/",
            {"edition": "not-a-uuid"}, format="json",
        )
        self.assertEqual(resp.status_code, 400)


class ReminderDispatchTests(TestCase):
    """Beat sweep: idempotent, windowed upcoming-event reminders."""

    BULK = "roster.tasks.send_bulk_notifications_task.delay"

    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(
            username="r1", email="r1@test.pl", password="pw123456", first_name="Ada"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.artist = Artist.objects.create(
            user=self.user, first_name="Ada", last_name="L", email="r1@test.pl",
            voice_type=VoiceType.SOPRANO,
        )
        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=10),
            status=Project.Status.ACTIVE,
        )
        self.participation = Participation.objects.create(
            artist=self.artist, project=self.project, status=Participation.Status.CONFIRMED,
        )

    def _rehearsal(self, *, hours_ahead: float) -> Rehearsal:
        return Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(hours=hours_ahead)
        )

    def test_rehearsal_in_window_is_reminded_once_with_ics(self) -> None:
        from .tasks import dispatch_due_reminders
        reh = self._rehearsal(hours_ahead=12)

        with patch(self.BULK) as bulk:
            result = dispatch_due_reminders()
            self.assertEqual(result["rehearsals"], 1)
            bulk.assert_called_once()
            kwargs = bulk.call_args.kwargs
            self.assertEqual(kwargs["notification_type"], NotificationType.REHEARSAL_REMINDER)
            self.assertIn("T", kwargs["metadata"]["starts_at"])
            self.assertIn("starts_at_display", kwargs["metadata"])
            self.assertEqual(kwargs["metadata"]["timezone"], "Europe/Warsaw")
            self.assertEqual(kwargs["metadata"]["ics"]["kind"], "rehearsal")
            self.assertIn(str(reh.id), kwargs["metadata"]["ics"]["uid"])

        reh.refresh_from_db()
        self.assertIsNotNone(reh.reminder_sent_at)

        # Idempotent: a second sweep does nothing.
        with patch(self.BULK) as bulk2:
            dispatch_due_reminders()
            bulk2.assert_not_called()

    def test_rehearsal_outside_window_is_not_reminded(self) -> None:
        from .tasks import dispatch_due_reminders
        self._rehearsal(hours_ahead=72)  # default lead is 24h
        with patch(self.BULK) as bulk:
            dispatch_due_reminders()
            bulk.assert_not_called()

    def test_cancelled_project_rehearsal_is_skipped(self) -> None:
        from .tasks import dispatch_due_reminders
        self.project.status = Project.Status.CANCELLED
        self.project.save(update_fields=["status"])
        self._rehearsal(hours_ahead=6)
        with patch(self.BULK) as bulk:
            dispatch_due_reminders()
            bulk.assert_not_called()

    def test_project_in_window_is_reminded(self) -> None:
        from .tasks import dispatch_due_reminders
        near = Project.objects.create(
            title="Gala", date_time=timezone.now() + timedelta(hours=24),
            status=Project.Status.ACTIVE,
        )
        Participation.objects.create(
            artist=self.artist, project=near, status=Participation.Status.CONFIRMED
        )
        with patch(self.BULK) as bulk:
            dispatch_due_reminders()
            types = {c.kwargs["notification_type"] for c in bulk.call_args_list}
            self.assertIn(NotificationType.PROJECT_REMINDER, types)
        near.refresh_from_db()
        self.assertIsNotNone(near.reminder_sent_at)

    def test_draft_project_and_its_rehearsals_are_not_reminded(self) -> None:
        """A reminder would be the first the cast hears of an unpublished concert."""
        from .tasks import dispatch_due_reminders
        draft = Project.objects.create(
            title="Szkic", date_time=timezone.now() + timedelta(hours=24),
            status=Project.Status.DRAFT,
        )
        Participation.objects.create(
            artist=self.artist, project=draft, status=Participation.Status.CONFIRMED
        )
        reh = Rehearsal.objects.create(
            project=draft, date_time=timezone.now() + timedelta(hours=6)
        )

        with patch(self.BULK) as bulk:
            dispatch_due_reminders()
            bulk.assert_not_called()

        # Crucially, the one-shot claim is untouched: publishing the project later
        # leaves both reminders still available to fire.
        draft.refresh_from_db()
        reh.refresh_from_db()
        self.assertIsNone(draft.reminder_sent_at)
        self.assertIsNone(reh.reminder_sent_at)

    # --- a trip: the reminder follows the plan, not the downbeat ---------- #

    # Concert Sunday 11.10.2026 13:30 Warsaw (11:30Z); departure Saturday 14:00
    # (12:00Z), 47.5 h before the downbeat plus the 48 h lead.
    TRIP_CONCERT = datetime(2026, 10, 11, 11, 30, tzinfo=UTC)

    def _trip(self, *, departure_travellers_only: bool = True) -> Project:
        # The fixture's own concert would otherwise fall inside these fixed
        # sweeps and add a send of its own.
        Project.objects.filter(pk=self.project.pk).update(status=Project.Status.CANCELLED)
        trip = Project.objects.create(
            title="Pochwała Stworzenia", date_time=self.TRIP_CONCERT,
            call_time=self.TRIP_CONCERT - timedelta(hours=1),
            timezone="Europe/Warsaw", status=Project.Status.ACTIVE,
            soundcheck_start=time(19, 20), soundcheck_day=-1,
            run_sheet=[
                {
                    "time": "14:00", "title": "Wyjazd", "day": -1,
                    "travellers_only": departure_travellers_only,
                },
            ],
        )
        Participation.objects.create(
            artist=self.artist, project=trip, status=Participation.Status.CONFIRMED,
        )
        return trip

    def _joiner_on(self, trip: Project) -> None:
        user = get_user_model().objects.create_user(
            username="r-joiner", email="r-joiner@test.pl", password="pw123456",
        )
        UserProfile.objects.create(user=user, role=AppRole.ARTIST)
        joiner = Artist.objects.create(
            user=user, first_name="Ola", last_name="W", email="r-joiner@test.pl",
            voice_type=VoiceType.ALTO,
        )
        Participation.objects.create(
            artist=joiner, project=trip, status=Participation.Status.CONFIRMED,
            joins_on_site=True,
        )

    def test_a_trip_is_reminded_before_its_departure(self) -> None:
        """Timed from the downbeat, the reminder would reach the traveller an
        hour after the coach left. A concert whose plan has not yet entered the
        window is not claimed, so a later beat still reminds it."""
        from .tasks import _dispatch_project_reminders

        trip = self._trip()
        departure = datetime(2026, 10, 10, 12, 0, tzinfo=UTC)

        with patch(self.BULK) as bulk:
            self.assertEqual(
                _dispatch_project_reminders(departure - timedelta(hours=49)), 0
            )
            bulk.assert_not_called()
        trip.refresh_from_db()
        self.assertIsNone(trip.reminder_sent_at)

        with patch(self.BULK) as bulk:
            self.assertEqual(
                _dispatch_project_reminders(departure - timedelta(hours=47)), 1
            )
        metadata = bulk.call_args.kwargs["metadata"]
        self.assertEqual(metadata["ics"]["start"], "2026-10-10T14:00:00+02:00")
        self.assertEqual(metadata["plan_starts_at"], "2026-10-10T14:00:00+02:00")
        self.assertEqual(metadata["plan_start_title"], "Wyjazd")
        trip.refresh_from_db()
        self.assertIsNotNone(trip.reminder_sent_at)

    def test_a_joiner_gets_their_own_plan_in_a_second_send(self) -> None:
        from .tasks import _dispatch_project_reminders

        trip = self._trip()
        self._joiner_on(trip)

        with patch(self.BULK) as bulk:
            _dispatch_project_reminders(datetime(2026, 10, 8, 13, 0, tzinfo=UTC))

        self.assertEqual(bulk.call_count, 2)
        by_start = {
            call.kwargs["metadata"]["ics"]["start"]: call.kwargs for call in bulk.call_args_list
        }
        traveller = by_start["2026-10-10T14:00:00+02:00"]
        joiner = by_start["2026-10-10T19:20:00+02:00"]
        self.assertEqual(traveller["recipient_ids"], [str(self.user.id)])
        self.assertEqual(joiner["metadata"]["plan_start_window"], "soundcheck")
        self.assertNotIn("plan_start_title", joiner["metadata"])
        self.assertNotIn(str(self.user.id), joiner["recipient_ids"])

    def test_one_send_when_both_groups_share_the_plan(self) -> None:
        """Nothing on the plan is for the travelling party alone, so the flag
        changes nothing and the cast hears it once, together."""
        from .tasks import _dispatch_project_reminders

        trip = self._trip(departure_travellers_only=False)
        self._joiner_on(trip)

        with patch(self.BULK) as bulk:
            _dispatch_project_reminders(datetime(2026, 10, 8, 13, 0, tzinfo=UTC))

        bulk.assert_called_once()
        self.assertEqual(len(bulk.call_args.kwargs["recipient_ids"]), 2)

    def test_the_reminder_leads_with_where_the_plan_starts(self) -> None:
        """The concert's hour alone is what a traveller would get wrong. A
        window is named in the reader's language from its key."""
        from notifications.message_content import MessageContentBuilder

        metadata = {
            "project_name": "Pochwała Stworzenia",
            "event_kind": "CONCERT",
            "starts_at": "2026-10-11T13:30:00+02:00",
            "timezone": "Europe/Warsaw",
            "location": "Filharmonia Narodowa",
            "plan_starts_at": "2026-10-10T14:00:00+02:00",
            "plan_start_title": "Wyjazd",
            "plan_start_place": "Dworzec Główny",
        }
        with translation.override("pl"):
            content = MessageContentBuilder.build(
                NotificationType.PROJECT_REMINDER, NotificationLevel.INFO, metadata,
                is_manager=False,
            )
            window = MessageContentBuilder.build(
                NotificationType.PROJECT_REMINDER, NotificationLevel.INFO,
                {
                    **{k: v for k, v in metadata.items() if k != "plan_start_title"},
                    "plan_start_window": "soundcheck",
                    "plan_start_place": "",
                },
                is_manager=False,
            )
        first = content.details[0]
        self.assertEqual(first.label, "Początek planu")
        self.assertIn("14:00 · Wyjazd · Dworzec Główny", first.value)
        self.assertTrue(content.body.startswith("Wyjazd — "), content.body)
        self.assertIn("Próba akustyczna", window.details[0].value)

        # A plan that opens at the call reads exactly as it always has.
        plain = {k: v for k, v in metadata.items() if not k.startswith("plan_")}
        with translation.override("pl"):
            content = MessageContentBuilder.build(
                NotificationType.PROJECT_REMINDER, NotificationLevel.INFO, plain,
                is_manager=False,
            )
        self.assertNotIn("Początek planu", [row.label for row in content.details])

    def test_the_invitation_states_a_trips_departure(self) -> None:
        """The invitation is the whole decision, and a concert that means a
        night away is a different yes from an evening one. A singer who joins
        on site is told where they are first due instead; a one-day concert's
        invitation reads as it always has."""
        from notifications.message_content import MessageContentBuilder

        from .invitations import build_invitation_context, build_invitation_metadata

        one_day = build_invitation_metadata(self.participation)
        self.assertEqual(one_day["plan_starts_at"], "")

        trip = self._trip()
        self._joiner_on(trip)
        context = build_invitation_context(trip)
        seats = {
            seat.joins_on_site: seat
            for seat in Participation.objects.filter(project=trip).select_related(
                "project", "artist"
            )
        }
        traveller = build_invitation_metadata(seats[False], context)
        joiner = build_invitation_metadata(seats[True], context)

        self.assertEqual(traveller["plan_starts_at"], "2026-10-10T14:00:00+02:00")
        self.assertEqual(traveller["plan_start_title"], "Wyjazd")
        self.assertEqual(joiner["plan_starts_at"], "2026-10-10T19:20:00+02:00")
        self.assertEqual(joiner["plan_start_window"], "soundcheck")
        # A seat added to a live trip is invited without a publication context
        # and is deciding on the same night away.
        self.assertEqual(
            build_invitation_metadata(seats[False])["plan_starts_at"],
            traveller["plan_starts_at"],
        )

        with translation.override("pl"):
            content = MessageContentBuilder.build(
                NotificationType.PROJECT_INVITATION, NotificationLevel.INFO, traveller,
                is_manager=False,
            )
        labels = [row.label for row in content.details]
        self.assertIn("Początek planu", labels)
        self.assertLess(labels.index("Początek planu"), labels.index("Zbiórka"))
        self.assertIn("Wyjazd — ", content.body)


class AbsenceRequestNotificationTests(TestCase):
    """An artist self-marking EXCUSED/ABSENT pings managers as ABSENCE_REQUESTED."""

    NOTIFY = "roster.services.ManagerNotificationHelper.notify_managers"

    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(
            username="s1", email="s1@test.pl", password="pw123456", first_name="Bo"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.artist = Artist.objects.create(
            user=self.user, first_name="Bo", last_name="M", email="s1@test.pl",
            voice_type=VoiceType.BASS,
        )
        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=5),
            status=Project.Status.ACTIVE,
        )
        self.participation = Participation.objects.create(
            artist=self.artist, project=self.project, status=Participation.Status.CONFIRMED,
        )
        self.rehearsal = Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=2)
        )

    def _record(self, status: str):
        dto = AttendanceRecordDTO(
            requesting_user_id=self.user.id,
            is_manager=False,
            participation_id=self.participation.id,
            rehearsal_id=self.rehearsal.id,
            status=status,
            excuse_note="Out of town",
        )
        with patch(self.NOTIFY) as notify, self.captureOnCommitCallbacks(execute=True):
            RehearsalOperationsService.record_attendance(dto)
        return notify

    def test_self_excused_emits_absence_requested(self) -> None:
        notify = self._record("EXCUSED")
        notify.assert_called_once()
        self.assertEqual(notify.call_args.kwargs["notification_type"], NotificationType.ABSENCE_REQUESTED)
        meta = notify.call_args.kwargs["metadata"]
        self.assertEqual(meta["artist_name"], "Bo M")
        self.assertIn("rehearsal_id", meta)

    def test_self_present_stays_attendance_submitted(self) -> None:
        notify = self._record("PRESENT")
        notify.assert_called_once()
        self.assertEqual(notify.call_args.kwargs["notification_type"], NotificationType.ATTENDANCE_SUBMITTED)

    def test_an_absence_within_48_hours_is_a_warning(self) -> None:
        # WARNING is what no digest holds back: an absence for tomorrow cannot
        # wait for tomorrow's 08:00 e-mail.
        self.rehearsal.date_time = timezone.now() + timedelta(hours=20)
        self.rehearsal.save(update_fields=["date_time"])
        notify = self._record("EXCUSED")
        self.assertEqual(notify.call_args.kwargs["level"], NotificationLevel.WARNING)

    def test_a_distant_absence_stays_routine(self) -> None:
        self.rehearsal.date_time = timezone.now() + timedelta(days=5)
        self.rehearsal.save(update_fields=["date_time"])
        notify = self._record("ABSENT")
        self.assertEqual(notify.call_args.kwargs["level"], NotificationLevel.INFO)

    def test_an_absence_request_names_its_attendance_row(self) -> None:
        from .models import Attendance

        notify = self._record("ABSENT")
        row = Attendance.objects.get(rehearsal=self.rehearsal, participation=self.participation)
        self.assertEqual(notify.call_args.kwargs["metadata"]["attendance_ids"], [str(row.id)])


class AbsenceVerdictTests(TestCase):
    """A manager's excuse reaches the singer once, from the sheet or the push."""

    VERDICT = "roster.services.send_notification_task.delay"

    def setUp(self) -> None:
        from .models import Attendance

        User = get_user_model()
        self.singer = User.objects.create_user(
            username="verdict-singer", email="verdict-singer@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.singer, role=AppRole.ARTIST)
        self.manager = User.objects.create_user(
            username="verdict-mgr", email="verdict-mgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        artist = Artist.objects.create(
            user=self.singer, first_name="Ola", last_name="K", email="verdict-singer@test.pl",
            voice_type=VoiceType.ALTO,
        )
        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=20),
            status=Project.Status.ACTIVE,
        )
        self.participation = Participation.objects.create(
            artist=artist, project=self.project, status=Participation.Status.CONFIRMED,
        )
        self.rehearsals = [
            Rehearsal.objects.create(
                project=self.project, date_time=timezone.now() + timedelta(days=days)
            )
            for days in (3, 5, 7)
        ]
        self.rows = [
            Attendance.objects.create(
                rehearsal=rehearsal, participation=self.participation,
                status=Attendance.Status.ABSENT, excuse_note="Wyjazd",
            )
            for rehearsal in self.rehearsals
        ]

    def _manager_writes(self, rehearsal: Rehearsal, status: str) -> Any:
        dto = AttendanceRecordDTO(
            requesting_user_id=self.manager.id,
            can_take_roll_call=True,
            is_manager=True,
            participation_id=self.participation.id,
            rehearsal_id=rehearsal.id,
            status=status,
            excuse_note="Wyjazd",
        )
        with patch(self.VERDICT) as verdict, self.captureOnCommitCallbacks(execute=True):
            RehearsalOperationsService.record_attendance(dto)
        return verdict

    def _excuse_from_sheet(self) -> Any:
        return self._manager_writes(self.rehearsals[0], "EXCUSED")

    def test_absent_over_a_reported_absence_refuses_nothing(self) -> None:
        self.assertFalse(self._manager_writes(self.rehearsals[0], "ABSENT").called)

    def test_a_roll_call_marking_an_unreported_singer_absent_sends_nothing(self) -> None:
        from .models import Attendance

        Attendance.objects.filter(pk=self.rows[0].pk).delete()
        self.assertFalse(self._manager_writes(self.rehearsals[0], "ABSENT").called)

    def test_withdrawing_an_excuse_tells_the_singer(self) -> None:
        self._excuse_from_sheet()
        verdict = self._manager_writes(self.rehearsals[0], "ABSENT")
        verdict.assert_called_once()
        self.assertEqual(
            verdict.call_args.kwargs["notification_type"], NotificationType.ABSENCE_REJECTED
        )

    def test_an_evening_already_held_gets_no_verdict(self) -> None:
        held = Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() - timedelta(hours=3)
        )
        self.assertFalse(self._manager_writes(held, "EXCUSED").called)

    def test_a_cancelled_rehearsal_is_not_accepted(self) -> None:
        from .exceptions import AttendanceValidationException

        self.rehearsals[0].is_deleted = True
        self.rehearsals[0].save(update_fields=["is_deleted"])
        with patch(self.VERDICT) as verdict, self.assertRaises(AttendanceValidationException):
            RehearsalOperationsService.accept_absences([str(self.rows[0].id)])
        verdict.assert_not_called()

    def test_a_second_manager_accepting_the_same_absence_sends_nothing(self) -> None:
        first = self._excuse_from_sheet()
        first.assert_called_once()
        self.assertEqual(
            first.call_args.kwargs["notification_type"], NotificationType.ABSENCE_APPROVED
        )

        self.assertFalse(self._excuse_from_sheet().called)

    def test_accepting_a_span_excuses_every_evening_with_one_message(self) -> None:
        from .models import Attendance

        with patch(self.VERDICT) as verdict, self.captureOnCommitCallbacks(execute=True):
            accepted = RehearsalOperationsService.accept_absences(
                [str(row.id) for row in self.rows]
            )

        self.assertEqual(accepted, 3)
        self.assertEqual(
            set(Attendance.objects.values_list("status", "excuse_note")),
            {("EXCUSED", "Wyjazd")},
        )
        verdict.assert_called_once()
        metadata = verdict.call_args.kwargs["metadata"]
        self.assertEqual(metadata["rehearsal_count"], 3)
        self.assertEqual(verdict.call_args.kwargs["recipient_id"], str(self.singer.id))

    def test_accepting_an_absence_already_excused_is_a_no_op(self) -> None:
        self._excuse_from_sheet()
        with patch(self.VERDICT) as verdict, self.captureOnCommitCallbacks(execute=True):
            accepted = RehearsalOperationsService.accept_absences([str(self.rows[0].id)])
        self.assertEqual(accepted, 0)
        verdict.assert_not_called()

    def test_a_withdrawn_absence_is_not_accepted(self) -> None:
        from .exceptions import AttendanceValidationException
        from .models import Attendance

        Attendance.objects.filter(pk=self.rows[0].pk).update(status=Attendance.Status.PRESENT)
        with patch(self.VERDICT) as verdict, self.assertRaises(AttendanceValidationException):
            RehearsalOperationsService.accept_absences([str(self.rows[0].id)])
        verdict.assert_not_called()
        self.assertEqual(
            Attendance.objects.get(pk=self.rows[0].pk).status, Attendance.Status.PRESENT
        )


class ScheduleDashboardTests(APITestCase):
    """
    The artist schedule read-model (`/api/participations/schedule-dashboard/`):
    only the singer's own active projects and invited rehearsals, each pre-joined
    with their participation and attendance, with no cross-artist leakage.
    """

    URL = "/api/participations/schedule-dashboard/"

    def setUp(self) -> None:
        from .models import Attendance

        User = get_user_model()
        now = timezone.now()

        self.singer_user = User.objects.create_user(
            username="sch-singer", email="sch-singer@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.singer_user, role=AppRole.ARTIST)
        self.singer = Artist.objects.create(
            user=self.singer_user, first_name="Sara", last_name="Schedule",
            email="sch-singer@test.pl", voice_type=VoiceType.ALTO,
        )

        self.outsider_user = User.objects.create_user(
            username="sch-out", email="sch-out@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.outsider_user, role=AppRole.ARTIST)
        self.outsider = Artist.objects.create(
            user=self.outsider_user, first_name="Otto", last_name="Outsider",
            email="sch-out@test.pl", voice_type=VoiceType.BASS,
        )

        # Active project the singer is cast in.
        self.project_live = Project.objects.create(
            title="Spring Concert", date_time=now, status=Project.Status.ACTIVE
        )
        self.part_live = Participation.objects.create(
            artist=self.singer, project=self.project_live,
            status=Participation.Status.CONFIRMED,
        )
        # A second confirmed singer, so we can target a rehearsal at them only.
        self.part_other = Participation.objects.create(
            artist=self.outsider, project=self.project_live,
            status=Participation.Status.CONFIRMED,
        )

        # Cancelled project — cast but must drop off the schedule, and it takes
        # its rehearsals with it: an evening that leads to a concert nobody is
        # giving is not an evening.
        self.project_cancelled = Project.objects.create(
            title="Scrapped Gala", date_time=now, status=Project.Status.CANCELLED
        )
        Participation.objects.create(
            artist=self.singer, project=self.project_cancelled,
            status=Participation.Status.CONFIRMED,
        )
        self.reh_cancelled = Rehearsal.objects.create(
            project=self.project_cancelled, date_time=now + timedelta(days=1),
        )

        # Declined project — must drop off the schedule.
        self.project_declined = Project.objects.create(
            title="Passed Up", date_time=now, status=Project.Status.ACTIVE
        )
        Participation.objects.create(
            artist=self.singer, project=self.project_declined,
            status=Participation.Status.DECLINED,
        )

        # Foreign project — the singer has nothing to do with it.
        self.project_foreign = Project.objects.create(
            title="Other Choir Night", date_time=now, status=Project.Status.ACTIVE
        )
        Participation.objects.create(
            artist=self.outsider, project=self.project_foreign,
            status=Participation.Status.CONFIRMED,
        )

        # Rehearsals on the live project.
        self.reh_all = Rehearsal.objects.create(
            project=self.project_live, date_time=now + timedelta(days=1),
        )  # no invite list → everyone in the project
        self.reh_invited = Rehearsal.objects.create(
            project=self.project_live, date_time=now + timedelta(days=2),
        )
        self.reh_invited.invited_participations.add(self.part_live)
        self.reh_other = Rehearsal.objects.create(
            project=self.project_live, date_time=now + timedelta(days=3),
        )
        self.reh_other.invited_participations.add(self.part_other)  # not the singer
        self.reh_foreign = Rehearsal.objects.create(
            project=self.project_foreign, date_time=now + timedelta(days=1),
        )

        # The singer's own attendance on the all-invited rehearsal.
        Attendance.objects.create(
            rehearsal=self.reh_all, participation=self.part_live,
            status=Attendance.Status.PRESENT,
        )

    def _fetch(self):
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(self.URL)
        self.assertEqual(resp.status_code, 200)
        return resp.data

    def test_projects_scoped_excluding_cancelled_declined_foreign(self) -> None:
        data = self._fetch()
        project_ids = {
            item["project"]["id"] for item in data if item["type"] == "PROJECT"
        }
        self.assertIn(str(self.project_live.id), project_ids)
        self.assertNotIn(str(self.project_cancelled.id), project_ids)
        self.assertNotIn(str(self.project_declined.id), project_ids)
        self.assertNotIn(str(self.project_foreign.id), project_ids)

    def test_joins_on_site_is_read_from_the_readers_own_seat(self) -> None:
        """A singer who joins the trip on site reads the flag off their own
        seat; a manager previewing them sees the same, and a manager's own
        timeline — no seat anywhere — never claims it."""
        self.part_live.joins_on_site = True
        self.part_live.save(update_fields=["joins_on_site"])

        def flags(data) -> dict[str, bool]:
            return {
                item["project"]["id"]: item["joins_on_site"]
                for item in data
                if item["type"] == "PROJECT"
            }

        self.assertEqual(flags(self._fetch()), {str(self.project_live.id): True})

        manager = get_user_model().objects.create_user(
            username="sch-mgr", email="sch-mgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=manager, role=AppRole.MANAGER)
        self.client.force_authenticate(user=manager)

        preview = self.client.get(f"{self.URL}?artist={self.singer.id}")
        self.assertEqual(preview.status_code, 200)
        self.assertEqual(flags(preview.data), {str(self.project_live.id): True})

        own = self.client.get(self.URL)
        self.assertEqual(own.status_code, 200)
        own_flags = flags(own.data)
        self.assertIn(str(self.project_live.id), own_flags)
        self.assertFalse(any(own_flags.values()))

    def _live_item(self) -> dict:
        return next(
            item for item in self._fetch()
            if item["type"] == "PROJECT"
            and item["project"]["id"] == str(self.project_live.id)
        )

    def test_the_card_states_where_the_readers_plan_starts(self) -> None:
        """Concert Sunday 13:30 Warsaw, call 12:30; the sound check on Saturday
        19:20 for everyone; the departure Saturday 14:00 and the return Monday
        09:00 for the travelling party. The card's calendar entry is the one
        the subscribed feed reserves for the same reader."""
        from logistics.models import Location

        self.project_live.date_time = datetime(2026, 10, 11, 11, 30, tzinfo=UTC)
        self.project_live.call_time = datetime(2026, 10, 11, 10, 30, tzinfo=UTC)
        self.project_live.timezone = "Europe/Warsaw"
        self.project_live.soundcheck_start = time(19, 20)
        self.project_live.soundcheck_day = -1
        station = Location.objects.create(name="Dworzec Główny")
        self.project_live.run_sheet = [
            {"time": "14:00", "title": "Wyjazd", "day": -1, "travellers_only": True,
             "location_id": str(station.id)},
            {"time": "09:00", "title": "Powrót", "day": 1, "travellers_only": True},
        ]
        self.project_live.save()

        traveller = self._live_item()
        self.assertEqual(
            traveller["plan_start"],
            {"at": "2026-10-10T14:00:00+02:00", "day_offset": -1,
             "title": "Wyjazd", "window": "", "place": "Dworzec Główny"},
        )
        self.assertEqual(
            traveller["calendar_entry"],
            {"starts_at": "2026-10-10T14:00:00+02:00",
             "ends_at": "2026-10-12T09:00:00+02:00"},
        )

        self.part_live.joins_on_site = True
        self.part_live.save(update_fields=["joins_on_site"])
        joiner = self._live_item()
        self.assertEqual(
            joiner["plan_start"],
            {"at": "2026-10-10T19:20:00+02:00", "day_offset": -1,
             "title": "", "window": "soundcheck", "place": ""},
        )
        # The return is not theirs: the entry closes on the concert's
        # reservation, as their feed's does.
        start, end = self.project_live.calendar_span(
            self.project_live.plan_bounds(include_travellers_only=False)
        )
        self.assertEqual(
            joiner["calendar_entry"],
            {"starts_at": start.isoformat(), "ends_at": end.isoformat()},
        )

    def test_a_one_day_card_states_the_call_alone(self) -> None:
        """A plan that opens at the call adds nothing to the card, but its
        calendar entry still opens at the call, as the feed's does."""
        self.project_live.call_time = self.project_live.date_time - timedelta(hours=1)
        self.project_live.save(update_fields=["call_time"])

        item = self._live_item()

        self.assertIsNone(item["plan_start"])
        self.assertEqual(
            datetime.fromisoformat(item["calendar_entry"]["starts_at"]),
            self.project_live.call_time,
        )

    def test_a_seat_added_back_starts_as_a_traveller(self) -> None:
        """Joining on site is an exception granted for one stay in the cast; a
        seat removed and added back must not carry it unseen. The request's own
        values land on the restored seat too."""
        self.part_live.joins_on_site = True
        self.part_live.status = Participation.Status.DECLINED
        self.part_live.save(update_fields=["joins_on_site", "status"])
        self.part_live.delete()

        restored = ProjectManagementService.create_or_restore_participation({
            "artist": self.singer,
            "project": self.project_live,
            "status": Participation.Status.CONFIRMED,
        })

        self.assertEqual(restored.pk, self.part_live.pk)
        restored.refresh_from_db()
        self.assertFalse(restored.is_deleted)
        self.assertFalse(restored.joins_on_site)
        self.assertEqual(restored.status, Participation.Status.CONFIRMED)

    def test_rehearsal_invitation_scope(self) -> None:
        data = self._fetch()
        rehearsal_ids = {
            item["rehearsal"]["id"] for item in data if item["type"] == "REHEARSAL"
        }
        self.assertIn(str(self.reh_all.id), rehearsal_ids)  # all-invited
        self.assertIn(str(self.reh_invited.id), rehearsal_ids)  # explicitly invited
        self.assertNotIn(str(self.reh_other.id), rehearsal_ids)  # invites someone else
        self.assertNotIn(str(self.reh_foreign.id), rehearsal_ids)  # foreign project

    def test_a_cancelled_project_takes_its_rehearsals_with_it(self) -> None:
        # The concert row and its rehearsals leave together. They used to part
        # company: the project dropped, its evenings stayed on the timeline as
        # orphans of a concert nobody could find.
        data = self._fetch()
        rehearsal_ids = {
            item["rehearsal"]["id"] for item in data if item["type"] == "REHEARSAL"
        }
        self.assertNotIn(str(self.reh_cancelled.id), rehearsal_ids)

    def test_rehearsal_carries_attendance_and_participation(self) -> None:
        data = self._fetch()
        by_id = {
            item["rehearsal"]["id"]: item
            for item in data
            if item["type"] == "REHEARSAL"
        }
        attended = by_id[str(self.reh_all.id)]
        self.assertEqual(attended["participation_id"], str(self.part_live.id))
        self.assertEqual(attended["project_title"], self.project_live.title)
        self.assertIsNotNone(attended["my_attendance"])
        self.assertEqual(attended["my_attendance"]["status"], "PRESENT")

        # A rehearsal the singer hasn't marked carries a null attendance.
        unmarked = by_id[str(self.reh_invited.id)]
        self.assertIsNone(unmarked["my_attendance"])

    def test_outsider_does_not_see_singers_schedule(self) -> None:
        self.client.force_authenticate(user=self.outsider_user)
        resp = self.client.get(self.URL)
        self.assertEqual(resp.status_code, 200)
        project_ids = {
            item["project"]["id"] for item in resp.data if item["type"] == "PROJECT"
        }
        # The outsider is cast in the live + foreign projects, never in the
        # cancelled/declined ones, and never inherits the singer's attendance.
        self.assertIn(str(self.project_foreign.id), project_ids)
        self.assertNotIn(str(self.project_cancelled.id), project_ids)


class RehearsalNotificationEmitterTests(TestCase):
    """Schedule / update / cancel emit the canonical event-moment metadata
    (structured ISO `starts_at`, localized display fallback, IANA timezone) plus the
    rehearsal identity, so every downstream surface renders timezone-correct copy."""

    # Patching the task's own `delay` catches both routes out of the gate — the
    # queue's publication and the immediate dispatch a cancellation still uses.
    BULK = "notifications.announcements.send_bulk_notifications_task.delay"
    # 17:00 UTC == 19:00 in Warsaw — a fixed instant keeps display assertions stable.
    WHEN = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)

    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(
            username="emit1", email="emit1@test.pl", password="pw123456", first_name="Ada"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.artist = Artist.objects.create(
            user=self.user, first_name="Ada", last_name="L", email="emit1@test.pl",
            voice_type=VoiceType.SOPRANO,
        )
        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=10),
            status=Project.Status.ACTIVE,
        )
        self.participation = Participation.objects.create(
            artist=self.artist, project=self.project, status=Participation.Status.CONFIRMED,
        )

    def _location(self, tz: str = "Europe/Warsaw"):
        from logistics.models import Location

        return Location.objects.create(
            name="St Anne's", category="CHURCH",
            formatted_address="Grodzka 1, Kraków", timezone=tz,
        )

    def _emit(self, fn) -> dict:
        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            fn()
        bulk.assert_called_once()
        return dict(bulk.call_args.kwargs)

    def _emit_queued(self, fn) -> dict:
        """Schedule and update accrue in the queue on a live project, so the
        payload is what publication puts on the wire."""
        from notifications.announcement_queue import AnnouncementQueue

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            fn()
            AnnouncementQueue.publish(self.project)
        bulk.assert_called_once()
        return dict(bulk.call_args.kwargs)

    def test_schedule_emits_canonical_event_time_and_identity(self) -> None:
        from .dtos import RehearsalCreateDTO

        location = self._location()
        # Deliberately pass a different DTO timezone to prove the location's IANA
        # zone is the single source of truth that lands in the metadata.
        kwargs = self._emit_queued(lambda: RehearsalOperationsService.schedule_rehearsal(
            RehearsalCreateDTO(
                project_id=self.project.id, date_time=self.WHEN, timezone="UTC",
                location_id=location.id, focus="Lacrimosa",
            )
        ))
        self.assertEqual(kwargs["notification_type"], NotificationType.REHEARSAL_SCHEDULED)
        meta = kwargs["metadata"]
        self.assertEqual(meta["starts_at"], "2026-06-19T17:00:00+00:00")
        self.assertEqual(meta["starts_at_display"], "19.06.2026, 19:00")
        self.assertEqual(meta["timezone"], "Europe/Warsaw")
        self.assertEqual(meta["location"], "St Anne's")
        self.assertEqual(meta["focus"], "Lacrimosa")
        self.assertTrue(meta["rehearsal_id"])
        self.assertEqual(meta["project_id"], str(self.project.id))

    def test_update_emits_changes_with_current_event_facts(self) -> None:
        from .dtos import RehearsalUpdateDTO

        rehearsal = Rehearsal.objects.create(
            project=self.project, date_time=self.WHEN, timezone="Europe/Warsaw",
            focus="Intro",
        )
        kwargs = self._emit_queued(lambda: RehearsalOperationsService.update_rehearsal(
            rehearsal, RehearsalUpdateDTO(focus="Lacrimosa")
        ))
        self.assertEqual(kwargs["notification_type"], NotificationType.REHEARSAL_UPDATED)
        meta = kwargs["metadata"]
        # Structured change is carried…
        focus_changes = [c for c in meta["changes"] if c["field"] == "focus"]
        self.assertEqual(len(focus_changes), 1)
        self.assertEqual(focus_changes[0]["new"], "Lacrimosa")
        # …alongside the current event facts for an at-a-glance read.
        self.assertEqual(meta["starts_at_display"], "19.06.2026, 19:00")
        self.assertEqual(meta["focus"], "Lacrimosa")

    def test_a_moved_rehearsal_reads_on_the_clock_of_its_venue(self) -> None:
        from .dtos import RehearsalUpdateDTO

        rehearsal = Rehearsal.objects.create(
            project=self.project, date_time=self.WHEN, timezone="Europe/Warsaw",
        )
        rehearsal.refresh_from_db()
        venue = self._location()
        kwargs = self._emit_queued(lambda: RehearsalOperationsService.update_rehearsal(
            rehearsal,
            RehearsalUpdateDTO(date_time=self.WHEN + timedelta(hours=1), location_id=venue.id),
        ))
        changes = {c["field"]: c for c in kwargs["metadata"]["changes"]}
        self.assertEqual(
            changes["date_time"],
            {"field": "date_time", "old": "19.06.2026 19:00", "new": "19.06.2026 20:00"},
        )
        rehearsal.refresh_from_db()
        self.assertEqual(rehearsal.location_id, venue.id)

    def test_cancel_emits_identity_and_event_facts_after_soft_delete(self) -> None:
        rehearsal = Rehearsal.objects.create(
            project=self.project, date_time=self.WHEN, timezone="Europe/Warsaw",
            focus="Lacrimosa",
        )
        rehearsal_id = str(rehearsal.id)
        kwargs = self._emit(lambda: RehearsalOperationsService.delete_rehearsal(rehearsal))
        self.assertEqual(kwargs["notification_type"], NotificationType.REHEARSAL_CANCELLED)
        meta = kwargs["metadata"]
        # The soft-deleted row still carries a resolvable identity (guards against
        # reading the id after a hard delete would have nulled it).
        self.assertEqual(meta["rehearsal_id"], rehearsal_id)
        self.assertEqual(meta["project_id"], str(self.project.id))
        self.assertEqual(meta["starts_at"], "2026-06-19T17:00:00+00:00")
        self.assertEqual(meta["starts_at_display"], "19.06.2026, 19:00")


class TuttiRehearsalIsAStandingCallTests(APITestCase):
    """A rehearsal that names nobody calls the whole ensemble, for as long as it
    exists.

    Both halves of that sentence are load-bearing. "Names nobody" is what lets a
    conductor lay out a concert's rehearsals before a single singer has been
    invited — the roster the session would have been frozen against does not
    exist yet. "For as long as it exists" is what makes a singer who accepts
    their invitation next month walk into a calendar that already expects them,
    with no session to go back and amend.

    A hand-picked call is the opposite by design: it IS its list of names, so
    it stays exactly as written and a newcomer is not swept into it. A
    sectional sits between the two — it calls SECTIONS (`called_sections`),
    a rule like the tutti's, so a newcomer of a called section walks in and
    one of another does not; `test_sectional_call.py` owns that rule.
    """

    def setUp(self) -> None:
        User = get_user_model()
        self.maestro_user = User.objects.create_user(
            username="tutti-cond", email="tutticond@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.maestro_user, role=AppRole.MANAGER)
        self.maestro = Artist.objects.create(
            user=self.maestro_user, first_name="Wanda", last_name="Baton",
            email="tutticond@test.pl", voice_type=VoiceType.CONDUCTOR,
        )
        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=60),
            status=Project.Status.ACTIVE, conductor=self.maestro,
        )
        self.client.force_authenticate(user=self.maestro_user)

    def _latecomer(self) -> tuple[AbstractBaseUser, Participation]:
        """A singer added to the project after its calendar was already built."""
        User = get_user_model()
        user = User.objects.create_user(
            username="tutti-late", email="tuttilate@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=user, role=AppRole.ARTIST)
        artist = Artist.objects.create(
            user=user, first_name="Sam", last_name="Singer",
            email="tuttilate@test.pl", voice_type=VoiceType.TENOR,
        )
        participation = Participation.objects.create(
            artist=artist, project=self.project, status=Participation.Status.CONFIRMED
        )
        return user, participation

    def test_a_rehearsal_can_be_booked_before_anyone_is_cast(self) -> None:
        self.assertEqual(
            Participation.objects.filter(project=self.project).count(), 0
        )
        response = self.client.post(
            "/api/rehearsals/",
            {
                "project_id": str(self.project.id),
                "date_time": (timezone.now() + timedelta(days=30)).isoformat(),
                "timezone": "Europe/Warsaw",
                "focus": "Lacrimosa",
                "is_mandatory": True,
                "invited_participations": [],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["invited_participations"], [])

    def test_a_latecomer_walks_into_the_tutti_sessions_already_booked(self) -> None:
        rehearsal = Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=30)
        )
        user, _participation = self._latecomer()

        self.client.force_authenticate(user=user)
        response = self.client.get("/api/rehearsals/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row["id"] for row in response.data], [str(rehearsal.id)]
        )

    def test_a_sections_call_is_written_and_read_back_through_the_api(self) -> None:
        """Both hand-built DTO payloads in the view have to name the column, or
        the form's sectional silently books a tutti."""
        response = self.client.post(
            "/api/rehearsals/",
            {
                "project_id": str(self.project.id),
                "date_time": (timezone.now() + timedelta(days=30)).isoformat(),
                "timezone": "Europe/Warsaw",
                "called_sections": "SA",
                "invited_participations": [],
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["called_sections"], "SA")

        response = self.client.patch(
            f"/api/rehearsals/{response.data['id']}/",
            {"called_sections": "TB"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["called_sections"], "TB")

        response = self.client.patch(
            f"/api/rehearsals/{response.data['id']}/",
            {"called_sections": "AS"},
            format="json",
        )
        self.assertEqual(response.status_code, 400, response.data)

    def test_a_latecomer_of_a_called_section_walks_into_the_sectional(self) -> None:
        sectional = Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=31),
            called_sections="TB",
        )
        Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=32),
            called_sections="SA",
        )
        latecomer_user, _ = self._latecomer()
        self.client.force_authenticate(user=latecomer_user)
        self.assertEqual(
            [row["id"] for row in self.client.get("/api/rehearsals/").data],
            [str(sectional.id)],
        )

    def test_a_hand_picked_call_stays_the_list_it_was_written_as(self) -> None:
        sectional = Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=31)
        )
        named_user = get_user_model().objects.create_user(
            username="tutti-named", email="tuttinamed@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=named_user, role=AppRole.ARTIST)
        named_artist = Artist.objects.create(
            user=named_user, first_name="Ada", last_name="Alto",
            email="tuttinamed@test.pl", voice_type=VoiceType.ALTO,
        )
        sectional.invited_participations.add(
            Participation.objects.create(
                artist=named_artist, project=self.project,
                status=Participation.Status.CONFIRMED,
            )
        )

        latecomer_user, _ = self._latecomer()
        self.client.force_authenticate(user=latecomer_user)
        self.assertEqual(self.client.get("/api/rehearsals/").data, [])

    def test_clearing_the_guest_list_hands_a_sectional_back_to_the_ensemble(self) -> None:
        # The edit path is how a session booked as a frozen roster is converted
        # to the standing rule; an empty list has to mean "everyone", not "skip".
        rehearsal = Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=30)
        )
        _user, participation = self._latecomer()
        rehearsal.invited_participations.add(participation)

        response = self.client.patch(
            f"/api/rehearsals/{rehearsal.id}/",
            {"invited_participations": []},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(rehearsal.invited_participations.count(), 0)

    def test_the_dossier_counts_tutti_sessions_as_rehearsals_invited(self) -> None:
        from .queries import get_artist_dossier

        Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=30)
        )
        _user, participation = self._latecomer()

        dossier = get_artist_dossier(participation.artist)
        self.assertEqual(dossier["stats"]["rehearsals_invited"], 1)


class RehearsalEndTimeSurvivesTheWritePathTests(APITestCase):
    """The closing hour a conductor enters has to come back out of the API.

    The view builds its DTO payload by hand, field by field, so the write path
    is where a column can exist end-to-end — model, service, notification diff,
    calendar export — and still never be written: the editor sent
    ``duration_minutes``, the serializer accepted it, and the hand-built dict
    dropped it on the floor. Every surface then correctly said nothing, because
    ``end_date_time`` really was null. These tests pin the three cases the
    editor produces: an end entered, an end withdrawn, and a patch about
    something else entirely, which must leave the length alone.
    """

    def setUp(self) -> None:
        User = get_user_model()
        self.maestro_user = User.objects.create_user(
            username="dur-cond", email="durcond@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.maestro_user, role=AppRole.MANAGER)
        self.project = Project.objects.create(
            title="Vespers", date_time=timezone.now() + timedelta(days=60),
            status=Project.Status.ACTIVE,
        )
        self.client.force_authenticate(user=self.maestro_user)

    def test_a_rehearsal_booked_with_a_length_reports_its_end(self) -> None:
        response = self.client.post(
            "/api/rehearsals/",
            {
                "project_id": str(self.project.id),
                "date_time": "2026-09-10T18:00:00+02:00",
                "duration_minutes": 180,
                "timezone": "Europe/Warsaw",
                "invited_participations": [],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["duration_minutes"], 180)
        self.assertIsNotNone(response.data["end_date_time"])
        rehearsal = Rehearsal.objects.get(id=response.data["id"])
        self.assertEqual(rehearsal.duration_minutes, 180)

    def test_a_length_added_later_is_stored(self) -> None:
        rehearsal = Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=30)
        )

        response = self.client.patch(
            f"/api/rehearsals/{rehearsal.id}/",
            {"duration_minutes": 150},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        rehearsal.refresh_from_db()
        self.assertEqual(rehearsal.duration_minutes, 150)
        self.assertEqual(
            rehearsal.end_date_time, rehearsal.date_time + timedelta(minutes=150)
        )

    def test_an_end_can_be_withdrawn(self) -> None:
        rehearsal = Rehearsal.objects.create(
            project=self.project,
            date_time=timezone.now() + timedelta(days=30),
            duration_minutes=120,
        )

        response = self.client.patch(
            f"/api/rehearsals/{rehearsal.id}/",
            {"duration_minutes": None},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        rehearsal.refresh_from_db()
        self.assertIsNone(rehearsal.duration_minutes)
        self.assertIsNone(rehearsal.end_date_time)

    def test_a_patch_about_something_else_keeps_the_length(self) -> None:
        rehearsal = Rehearsal.objects.create(
            project=self.project,
            date_time=timezone.now() + timedelta(days=30),
            duration_minutes=120,
        )

        response = self.client.patch(
            f"/api/rehearsals/{rehearsal.id}/",
            {"focus": "Kyrie"},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        rehearsal.refresh_from_db()
        self.assertEqual(rehearsal.duration_minutes, 120)


class ProjectUpdateNotificationEmitterTests(TestCase):
    """A project update surfaces only human-readable field changes to the cast.
    The run-sheet is a structured JSON list, so its diff must arrive as a
    self-describing 'day schedule' change — never the raw payload — and edits to
    non-surfaceable fields (description) must not ping the cast at all."""

    # Patching the task's own `delay` catches both routes out of the gate — the
    # queue's publication and the immediate dispatch a cancellation still uses.
    BULK = "notifications.announcements.send_bulk_notifications_task.delay"

    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(
            username="pue1", email="pue1@test.pl", password="pw123456", first_name="Ada",
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.artist = Artist.objects.create(
            user=self.user, first_name="Ada", last_name="L", email="pue1@test.pl",
            voice_type=VoiceType.SOPRANO,
        )
        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=10),
            status=Project.Status.ACTIVE,
        )
        self.participation = Participation.objects.create(
            artist=self.artist, project=self.project, status=Participation.Status.CONFIRMED,
        )

    def test_run_sheet_change_emits_label_only_not_json_payload(self) -> None:
        from notifications.announcement_queue import AnnouncementQueue

        from .dtos import ProjectUpdateDTO

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project,
                ProjectUpdateDTO(run_sheet=[{"time": "18:00", "label": "Zbiórka"}]),
            )
            AnnouncementQueue.publish(self.project)

        bulk.assert_called_once()
        meta = bulk.call_args.kwargs["metadata"]
        run_sheet_changes = [c for c in meta["changes"] if c["field"] == "run_sheet"]
        self.assertEqual(len(run_sheet_changes), 1)
        # Label-only: no raw JSON payload leaks into old/new (the reported bug).
        self.assertIsNone(run_sheet_changes[0]["old"])
        self.assertIsNone(run_sheet_changes[0]["new"])
        self.assertNotIn("Zbiórka", str(meta["changes"]))
        # The edit still persists.
        self.project.refresh_from_db()
        self.assertEqual(self.project.run_sheet, [{"time": "18:00", "label": "Zbiórka"}])

    def test_a_moved_concert_reads_on_the_clock_of_its_venue(self) -> None:
        """The database hands a datetime back in UTC, and the panel sends one in
        UTC too; the diff states both ends on the concert's own clock, since that
        is the hour on the poster."""
        import zoneinfo

        from notifications.announcement_queue import AnnouncementQueue

        from .dtos import ProjectUpdateDTO

        warsaw = zoneinfo.ZoneInfo("Europe/Warsaw")
        self.project.date_time = datetime(2026, 10, 7, 19, 0, tzinfo=warsaw)
        self.project.call_time = datetime(2026, 10, 7, 18, 0, tzinfo=warsaw)
        self.project.timezone = "Europe/Warsaw"
        self.project.save(update_fields=["date_time", "call_time", "timezone"])
        self.project.refresh_from_db()

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project,
                ProjectUpdateDTO(
                    date_time=datetime(2026, 10, 7, 18, 0, tzinfo=UTC),
                    call_time=datetime(2026, 10, 7, 17, 15, tzinfo=UTC),
                ),
            )
            AnnouncementQueue.publish(self.project)

        changes = {c["field"]: c for c in bulk.call_args.kwargs["metadata"]["changes"]}
        self.assertEqual(
            changes["date_time"],
            {"field": "date_time", "old": "07.10.2026 19:00", "new": "07.10.2026 20:00"},
        )
        self.assertEqual(
            changes["call_time"],
            {"field": "call_time", "old": "07.10.2026 18:00", "new": "07.10.2026 19:15"},
        )

    def test_a_moved_window_reaches_the_cast_as_one_row_with_both_ends(self) -> None:
        """The four window columns are two facts, and the diff says which moved.

        A sound check pulled forward the day before the concert used to be a
        silent save: the singer who read the card yesterday had no way of
        learning it, because the columns were added to the model and never to
        the surfaceable set.
        """
        from notifications.announcement_queue import AnnouncementQueue

        from .dtos import ProjectUpdateDTO

        self.project.soundcheck_start = time(17, 0)
        self.project.soundcheck_end = time(17, 40)
        self.project.save(update_fields=["soundcheck_start", "soundcheck_end"])

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project,
                ProjectUpdateDTO(soundcheck_start=time(15, 30), soundcheck_end=time(16, 10)),
            )
            AnnouncementQueue.publish(self.project)

        meta = bulk.call_args.kwargs["metadata"]
        self.assertEqual(
            [c for c in meta["changes"] if c["field"] == "soundcheck"],
            [{"field": "soundcheck", "old": "17:00-17:40", "new": "15:30-16:10"}],
        )
        # The window that did not move says nothing.
        self.assertNotIn("warmup", [c["field"] for c in meta["changes"]])
        # News, not an alarm: the call time is the hour the cast is held to, and
        # it has not moved.
        self.assertEqual(bulk.call_args.kwargs["level"], NotificationLevel.WARNING)

    def test_an_open_window_states_only_the_hour_it_opens(self) -> None:
        from notifications.announcement_queue import AnnouncementQueue

        from .dtos import ProjectUpdateDTO

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(warmup_start=time(18, 40)),
            )
            AnnouncementQueue.publish(self.project)

        meta = bulk.call_args.kwargs["metadata"]
        self.assertEqual(
            [c for c in meta["changes"] if c["field"] == "warmup"],
            [{"field": "warmup", "old": None, "new": "18:40"}],
        )

    def test_a_window_moved_to_the_day_before_is_a_change_that_names_the_date(
        self,
    ) -> None:
        """Same hours, different evening: the singer who read "19:15" on concert
        day must learn that the acoustic rehearsal is now the night before."""
        from notifications.announcement_queue import AnnouncementQueue

        from .domain.day_timeline import localize
        from .dtos import ProjectUpdateDTO

        self.project.soundcheck_start = time(19, 15)
        self.project.soundcheck_end = time(22, 0)
        self.project.save(update_fields=["soundcheck_start", "soundcheck_end"])

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(soundcheck_day=-1),
            )
            AnnouncementQueue.publish(self.project)

        concert = localize(self.project.date_time, self.project.timezone)
        assert concert is not None
        day_before = (concert.date() - timedelta(days=1)).strftime("%d.%m.%Y")
        meta = bulk.call_args.kwargs["metadata"]
        self.assertEqual(
            [c for c in meta["changes"] if c["field"] == "soundcheck"],
            [{
                "field": "soundcheck",
                "old": "19:15-22:00",
                "new": f"{day_before} 19:15-22:00",
            }],
        )
        self.project.refresh_from_db()
        self.assertEqual(self.project.soundcheck_day, -1)
        # Off concert day the call no longer brackets the window, so the move
        # is an alarm, like moving the call itself.
        self.assertEqual(bulk.call_args.kwargs["level"], NotificationLevel.URGENT)

    def test_moving_the_concert_re_dates_a_window_the_day_before(self) -> None:
        """A row queued with the window's date must not publish a date the
        window no longer has: the concert moving a week moves the evening
        before with it, and that is a row of its own."""
        from notifications.announcement_queue import AnnouncementQueue

        from .domain.day_timeline import localize
        from .dtos import ProjectUpdateDTO

        self.project.soundcheck_start = time(19, 15)
        self.project.save(update_fields=["soundcheck_start"])
        old_concert = self.project.date_time

        # Two saves before one publication: the window moves to the evening
        # before, then the concert moves a week under it.
        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(soundcheck_day=-1),
            )
            ProjectManagementService.update_project(
                self.project,
                ProjectUpdateDTO(date_time=old_concert + timedelta(days=7)),
            )
            AnnouncementQueue.publish(self.project)

        def evening_before(concert):
            local = localize(concert, self.project.timezone)
            return (local.date() - timedelta(days=1)).strftime("%d.%m.%Y")

        meta = bulk.call_args.kwargs["metadata"]
        self.assertEqual(
            [c for c in meta["changes"] if c["field"] == "soundcheck"],
            [{
                "field": "soundcheck",
                "old": "19:15",
                "new": f"{evening_before(self.project.date_time)} 19:15",
            }],
        )
        self.assertNotEqual(
            evening_before(old_concert), evening_before(self.project.date_time)
        )

    def test_a_save_that_only_drops_stored_seconds_is_not_news(self) -> None:
        from notifications.announcement_queue import AnnouncementQueue

        from .dtos import ProjectUpdateDTO

        self.project.soundcheck_start = time(19, 15, 30)
        self.project.save(update_fields=["soundcheck_start"])

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(soundcheck_start=time(19, 15)),
            )
            AnnouncementQueue.publish(self.project)

        bulk.assert_not_called()

    def test_a_run_sheet_row_day_is_refused_where_it_is_written(self) -> None:
        """The reader turns a bad ``day`` into concert day without a word, so
        the write is where a wrong value has to fail."""
        from pydantic import ValidationError as PydanticValidationError

        from .dtos import ProjectCreateDTO, ProjectUpdateDTO

        accepted = ProjectUpdateDTO(run_sheet=[
            {"time": "14:00", "title": "Wyjazd", "day": -1, "travellers_only": True},
            {"time": "18:00", "title": "Kolacja"},
        ])
        assert accepted.run_sheet is not None
        self.assertEqual(accepted.run_sheet[0]["day"], -1)

        for row in (
            {"day": "-1"},
            {"day": True},
            {"day": -1.0},
            {"day": 4},
            {"day": None},
            {"travellers_only": "true"},
            {"travellers_only": 1},
        ):
            with self.subTest(row=row), self.assertRaises(PydanticValidationError):
                ProjectUpdateDTO(run_sheet=[{"time": "14:00", "title": "Wyjazd", **row}])
        with self.assertRaises(PydanticValidationError):
            ProjectCreateDTO(
                title="Wyjazd",
                date_time=self.project.date_time,
                run_sheet=[{"time": "14:00", "title": "Wyjazd", "day": "-1"}],
            )

    def test_a_day_without_a_window_is_not_news(self) -> None:
        """A day column under an empty window plans nothing, so it moves nothing
        a singer acts on."""
        from notifications.announcement_queue import AnnouncementQueue

        from .dtos import ProjectUpdateDTO

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(warmup_day=-1),
            )
            AnnouncementQueue.publish(self.project)

        bulk.assert_not_called()

    def test_a_window_day_is_an_integer_in_range_and_never_a_boolean(self) -> None:
        from pydantic import ValidationError as PydanticValidationError

        from .domain.day_timeline import MAX_DAY_OFFSET, MIN_DAY_OFFSET
        from .dtos import ProjectCreateDTO, ProjectUpdateDTO

        self.assertEqual(ProjectUpdateDTO(soundcheck_day=-1).soundcheck_day, -1)
        for bad in (True, False, "-1", MIN_DAY_OFFSET - 1, MAX_DAY_OFFSET + 1, None):
            with self.subTest(value=bad), self.assertRaises(PydanticValidationError):
                ProjectUpdateDTO(warmup_day=bad)
        with self.assertRaises(PydanticValidationError):
            ProjectCreateDTO(
                title="Wyjazd", date_time=self.project.date_time, soundcheck_day=True,
            )

    def test_a_door_that_moves_is_named_by_its_own_field(self) -> None:
        from notifications.announcement_queue import AnnouncementQueue

        from .dtos import ProjectUpdateDTO

        self.project.entrance_note = "Wejście główne"
        self.project.save(update_fields=["entrance_note"])

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project,
                ProjectUpdateDTO(entrance_note="Wejście boczne od Rakowieckiej, brama 2"),
            )
            AnnouncementQueue.publish(self.project)

        meta = bulk.call_args.kwargs["metadata"]
        self.assertEqual(
            [c for c in meta["changes"] if c["field"] == "entrance"],
            [
                {
                    "field": "entrance",
                    "old": "Wejście główne",
                    "new": "Wejście boczne od Rakowieckiej, brama 2",
                }
            ],
        )
        # Each note is its own fact: the parking and the dressing room, untouched,
        # do not ride along on the door's row.
        self.assertEqual(len(meta["changes"]), 1)

    def test_description_only_change_does_not_notify_the_cast(self) -> None:
        from .dtos import ProjectUpdateDTO

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(description="Nowy opis programu."),
            )

        bulk.assert_not_called()
        self.project.refresh_from_db()
        self.assertEqual(self.project.description, "Nowy opis programu.")

    def test_cancelling_a_project_emits_its_own_alarm_not_a_status_diff(self) -> None:
        from .dtos import ProjectUpdateDTO

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(status=Project.Status.CANCELLED),
            )

        bulk.assert_called_once()
        kwargs = bulk.call_args.kwargs
        self.assertEqual(kwargs["notification_type"], NotificationType.PROJECT_CANCELLED)
        self.assertEqual(kwargs["level"], NotificationLevel.URGENT)
        # No status diff to decode — the type itself is the message.
        self.assertNotIn("changes", kwargs["metadata"])
        self.assertEqual(kwargs["metadata"]["project_name"], "Requiem")

    def test_cancellation_supersedes_other_edits_in_the_same_save(self) -> None:
        from .dtos import ProjectUpdateDTO

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project,
                ProjectUpdateDTO(status=Project.Status.CANCELLED, title="Requiem II"),
            )

        # One alarm, not an alarm plus a "title changed" ping about a dead concert.
        bulk.assert_called_once()
        self.assertEqual(
            bulk.call_args.kwargs["notification_type"], NotificationType.PROJECT_CANCELLED
        )
        self.project.refresh_from_db()
        self.assertEqual(self.project.title, "Requiem II")


class AnnouncementAudienceTests(TestCase):
    """One rule for who hears about a live project: confirmed *and* still
    deciding, never declined.

    The queue and the alarms that bypass it (cancellations) must resolve the same
    audience. They did not: cancellations addressed CON only, and since publication
    leaves the whole cast INVITED by mechanism, a concert called off the day after
    it went live reached nobody at all.
    """

    BULK = "notifications.announcements.send_bulk_notifications_task.delay"
    SINGLE = "notifications.announcements.send_notification_task.delay"
    WHEN = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)

    def setUp(self) -> None:
        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.ACTIVE,
        )
        self.waiting, self.waiting_user = self._singer(
            "waiting", Participation.Status.INVITED
        )
        self.declined, self.declined_user = self._singer(
            "declined", Participation.Status.DECLINED
        )

    def _singer(self, slug: str, status: str):
        user = get_user_model().objects.create_user(
            username=f"aud-{slug}", email=f"aud-{slug}@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=user, role=AppRole.ARTIST)
        artist = Artist.objects.create(
            user=user, first_name=slug.title(), last_name="Singer",
            email=f"aud-{slug}@test.pl", voice_type=VoiceType.SOPRANO,
        )
        participation = Participation.objects.create(
            artist=artist, project=self.project, status=status,
        )
        return participation, user

    def _rehearsal(self) -> Rehearsal:
        return Rehearsal.objects.create(
            project=self.project, date_time=self.WHEN, timezone="Europe/Warsaw",
        )

    def test_cancelling_a_project_reaches_those_still_deciding(self) -> None:
        from .dtos import ProjectUpdateDTO

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(status=Project.Status.CANCELLED),
            )

        kwargs = bulk.call_args.kwargs
        self.assertEqual(kwargs["notification_type"], NotificationType.PROJECT_CANCELLED)
        # The person weighing the invitation is exactly who this answers; the one
        # who already said no has ended the conversation.
        self.assertEqual(kwargs["recipient_ids"], [str(self.waiting_user.id)])

    def test_cancelling_a_rehearsal_reaches_those_still_deciding(self) -> None:
        rehearsal = self._rehearsal()

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            RehearsalOperationsService.delete_rehearsal(rehearsal)

        kwargs = bulk.call_args.kwargs
        self.assertEqual(
            kwargs["notification_type"], NotificationType.REHEARSAL_CANCELLED
        )
        # Anything else would leave them holding a date that no longer exists —
        # they were told about the rehearsal by the queue, which reaches INVITED.
        self.assertEqual(kwargs["recipient_ids"], [str(self.waiting_user.id)])

    def test_a_queued_personal_row_is_dropped_when_its_singer_declines(self) -> None:
        from archive.models import Composer, Piece
        from notifications.announcement_queue import AnnouncementQueue

        piece = Piece.objects.create(
            title="Pie Jesu",
            composer=Composer.objects.create(first_name="Gabriel", last_name="Fauré"),
        )
        CastingAndCrewService.assign_piece_casting(
            {"participation": self.waiting, "piece": piece, "voice_line": "S1"}
        )
        self.waiting.status = Participation.Status.DECLINED
        self.waiting.save(update_fields=["status"])

        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            result = AnnouncementQueue.publish(self.project)

        # Sending them the voice line they have since turned down would read as the
        # app not having heard the answer.
        single.assert_not_called()
        self.assertEqual(result["messages"], 0)

    def test_a_removal_still_reaches_someone_with_no_participation_left(self) -> None:
        """Guard on the rule above: the DECLINED filter must not silence the one
        message that has no live participation behind it by definition."""
        from notifications.announcement_queue import AnnouncementQueue

        ProjectManagementService.delete_participation(self.waiting)

        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            AnnouncementQueue.publish(self.project)

        single.assert_called_once()
        self.assertEqual(
            single.call_args.kwargs["recipient_id"], str(self.waiting_user.id)
        )
        self.assertEqual(
            single.call_args.kwargs["metadata"]["event"], "removed"
        )


class ReinvitationTests(TestCase):
    """Moving a seat back to INVITED asks the singer again.

    The cast tab does exactly this when someone who declined is re-added. Without
    an invitation behind it the project simply reappears in their schedule with
    nobody ever having put the question — and publication cannot rescue them,
    since it runs once.
    """

    SINGLE = "notifications.announcements.send_notification_task.delay"

    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(
            username="reinv", email="reinv@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.artist = Artist.objects.create(
            user=self.user, first_name="Ada", last_name="Singer",
            email="reinv@test.pl", voice_type=VoiceType.SOPRANO,
        )

    def _project(self, status: str) -> Project:
        return Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=30),
            status=status,
        )

    def _participation(self, project: Project) -> Participation:
        return Participation.objects.create(
            artist=self.artist, project=project,
            status=Participation.Status.DECLINED,
        )

    def test_declined_to_invited_re_invites_on_a_live_project(self) -> None:
        from .services import ParticipationService

        participation = self._participation(self._project(Project.Status.ACTIVE))

        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            ParticipationService.update_by_manager(
                participation, {"status": Participation.Status.INVITED}
            )

        single.assert_called_once()
        self.assertEqual(
            single.call_args.kwargs["notification_type"],
            NotificationType.PROJECT_INVITATION,
        )
        self.assertEqual(single.call_args.kwargs["recipient_id"], str(self.user.id))

    def test_declined_to_invited_is_silent_on_a_draft(self) -> None:
        from .services import ParticipationService

        participation = self._participation(self._project(Project.Status.DRAFT))

        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            ParticipationService.update_by_manager(
                participation, {"status": Participation.Status.INVITED}
            )

        # The whole cast is invited together at publication; a draft says nothing.
        single.assert_not_called()

    def test_an_administrative_status_change_says_nothing(self) -> None:
        from .services import ParticipationService

        participation = self._participation(self._project(Project.Status.ACTIVE))

        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            ParticipationService.update_by_manager(
                participation, {"status": Participation.Status.CONFIRMED, "is_section_leader": True}
            )

        # Answering CONFIRMED *for* someone is bookkeeping, not a message to them.
        single.assert_not_called()
        participation.refresh_from_db()
        self.assertTrue(participation.is_section_leader)


class DraftProjectSilenceTests(TestCase):
    """A project still in DRAFT is invisible to its cast: the conductor assembles the
    people, schedule and divisi without a single message leaving the app. Publishing
    it (DRAFT → ACTIVE) is the one act that speaks, and it speaks as an invitation."""

    BULK = "notifications.announcements.send_bulk_notifications_task.delay"
    SINGLE = "notifications.announcements.send_notification_task.delay"

    def setUp(self) -> None:
        self.user = get_user_model().objects.create_user(
            username="draft1", email="draft1@test.pl", password="pw123456", first_name="Ada",
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.artist = Artist.objects.create(
            user=self.user, first_name="Ada", last_name="L", email="draft1@test.pl",
            voice_type=VoiceType.SOPRANO,
        )
        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.DRAFT,
        )

    def _confirmed(self) -> Participation:
        return Participation.objects.create(
            artist=self.artist, project=self.project,
            status=Participation.Status.CONFIRMED,
        )

    def test_inviting_to_a_draft_stays_silent(self) -> None:
        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.create_or_restore_participation({
                "artist": self.artist, "project": self.project,
                "status": Participation.Status.INVITED,
            })

        single.assert_not_called()
        # The participation itself is persisted — only the announcement is withheld.
        self.assertTrue(
            Participation.objects.filter(artist=self.artist, project=self.project).exists()
        )

    def test_scheduling_rehearsals_on_a_draft_stays_silent(self) -> None:
        from .dtos import RehearsalCreateDTO

        self._confirmed()
        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            RehearsalOperationsService.schedule_rehearsal(
                RehearsalCreateDTO(
                    project_id=self.project.id,
                    date_time=timezone.now() + timedelta(days=20),
                    timezone="Europe/Warsaw",
                    focus="Lacrimosa",
                )
            )

        bulk.assert_not_called()
        self.assertEqual(Rehearsal.objects.filter(project=self.project).count(), 1)

    def test_editing_a_draft_stays_silent(self) -> None:
        from .dtos import ProjectUpdateDTO

        self._confirmed()
        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(title="Requiem — wersja druga"),
            )

        bulk.assert_not_called()

    def test_cancelling_a_draft_never_announced_stays_silent(self) -> None:
        from .dtos import ProjectUpdateDTO

        self._confirmed()
        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(status=Project.Status.CANCELLED),
            )

        # Nobody was told the concert existed, so nobody is told it is off.
        bulk.assert_not_called()

    def test_publishing_invites_everyone_still_awaiting_an_answer(self) -> None:
        from .dtos import ProjectUpdateDTO

        pending = Participation.objects.create(
            artist=self.artist, project=self.project,
            status=Participation.Status.INVITED,
        )

        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(status=Project.Status.ACTIVE),
            )

        single.assert_called_once()
        kwargs = single.call_args.kwargs
        self.assertEqual(kwargs["notification_type"], NotificationType.PROJECT_INVITATION)
        self.assertEqual(kwargs["recipient_id"], str(self.user.id))
        meta = kwargs["metadata"]
        self.assertEqual(meta["project_name"], "Requiem")
        self.assertEqual(meta["participation_id"], str(pending.id))

    def test_publishing_does_not_re_invite_those_who_already_answered(self) -> None:
        from .dtos import ProjectUpdateDTO

        self._confirmed()
        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(status=Project.Status.ACTIVE),
            )

        # A confirmed singer accepted already; re-inviting them would read as a bug.
        single.assert_not_called()

    def test_publishing_does_not_emit_a_status_field_diff(self) -> None:
        from .dtos import ProjectUpdateDTO

        self._confirmed()
        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project,
                ProjectUpdateDTO(status=Project.Status.ACTIVE, title="Requiem II"),
            )

        # "Status: Szkic → Aktywny" is an implementation detail, not news for a singer.
        bulk.assert_not_called()
        self.project.refresh_from_db()
        self.assertEqual(self.project.title, "Requiem II")

    def test_a_published_project_announces_again(self) -> None:
        from notifications.announcement_queue import AnnouncementQueue

        from .dtos import ProjectUpdateDTO

        self.project.status = Project.Status.ACTIVE
        self.project.save(update_fields=["status"])
        self._confirmed()

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(title="Requiem II"),
            )
            # Past publication the silence ends, but the change waits for review
            # rather than going out on the keystroke that made it.
            self.assertEqual(len(AnnouncementQueue.pending_for(self.project)), 1)
            AnnouncementQueue.publish(self.project)

        bulk.assert_called_once()
        self.assertEqual(
            bulk.call_args.kwargs["notification_type"], NotificationType.PROJECT_UPDATED
        )


class DraftInvisibleToCastTests(APITestCase):
    """Silence is not only about notifications. A draft the cast was never told about
    must not surface in their schedule or materials either — otherwise the conductor
    plans in private while the singers watch it happen. The conductor keeps seeing
    their own draft: they are the one assembling it."""

    SCHEDULE_URL = "/api/participations/schedule-dashboard/"
    MATERIALS_URL = "/api/participations/materials-dashboard/"

    def setUp(self) -> None:
        User = get_user_model()
        self.singer_user = User.objects.create_user(
            username="dinv-singer", email="dinv@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.singer_user, role=AppRole.ARTIST)
        self.singer = Artist.objects.create(
            user=self.singer_user, first_name="Sam", last_name="Singer",
            email="dinv@test.pl", voice_type=VoiceType.TENOR,
        )

        self.maestro_user = User.objects.create_user(
            username="dinv-cond", email="dinvc@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.maestro_user, role=AppRole.MANAGER)
        self.maestro = Artist.objects.create(
            user=self.maestro_user, first_name="Wanda", last_name="Baton",
            email="dinvc@test.pl", voice_type=VoiceType.CONDUCTOR,
        )

        self.draft = Project.objects.create(
            title="Szkic", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.DRAFT, conductor=self.maestro,
        )
        Participation.objects.create(
            artist=self.singer, project=self.draft,
            status=Participation.Status.CONFIRMED,
        )
        Rehearsal.objects.create(
            project=self.draft, date_time=timezone.now() + timedelta(days=20),
        )

    def _titles(self, url: str, user) -> set[str]:
        self.client.force_authenticate(user=user)
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, 200)
        return {str(row).lower() for row in [resp.content.decode()]}

    def test_draft_is_absent_from_the_singers_schedule(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(self.SCHEDULE_URL)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data, [])

    def test_draft_is_absent_from_the_singers_materials(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(self.MATERIALS_URL)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data, [])

    def test_conductor_still_sees_the_draft_they_are_building(self) -> None:
        self.client.force_authenticate(user=self.maestro_user)
        resp = self.client.get(self.SCHEDULE_URL)
        self.assertEqual(resp.status_code, 200)
        project_ids = {
            item["project"]["id"] for item in resp.data if item["type"] == "PROJECT"
        }
        self.assertIn(str(self.draft.id), project_ids)

    def test_the_draft_is_not_served_on_the_plain_endpoints_either(self) -> None:
        # The read-models are what a singer is shown; these are what a stale
        # client or a curious one can ask for. Publishing is the control inside
        # the test — the same request has to start answering.
        self.client.force_authenticate(user=self.singer_user)
        self.assertEqual(self.client.get("/api/projects/").data, [])
        self.assertEqual(self.client.get("/api/rehearsals/").data, [])

        self.draft.status = Project.Status.ACTIVE
        self.draft.save(update_fields=["status"])

        self.assertEqual(len(self.client.get("/api/projects/").data), 1)
        self.assertEqual(len(self.client.get("/api/rehearsals/").data), 1)

    def test_the_conductors_own_seat_is_not_counted_in_the_cast(self) -> None:
        # A podium that also holds a Participation is not a singer awaiting an
        # answer, so the list's cast figures leave it out, as the hub does.
        Participation.objects.create(
            artist=self.maestro, project=self.draft,
            status=Participation.Status.INVITED,
        )
        self.client.force_authenticate(user=self.maestro_user)
        (row,) = self.client.get("/api/projects/").data
        self.assertEqual(row["cast_total"], 1)
        self.assertEqual(row["cast_confirmed"], 1)
        self.assertEqual(row["cast_pending"], 0)

    def test_a_declined_seat_is_not_counted_in_the_cast(self) -> None:
        # The list's figure is the ensemble on stage, the hub index's number.
        alto = Artist.objects.create(
            first_name="Ola", last_name="Alt", email="dinva@test.pl",
            voice_type=VoiceType.ALTO,
        )
        Participation.objects.create(
            artist=alto, project=self.draft,
            status=Participation.Status.DECLINED,
        )
        self.client.force_authenticate(user=self.maestro_user)
        (row,) = self.client.get("/api/projects/").data
        self.assertEqual(row["cast_total"], 1)
        self.assertEqual(row["cast_declined"], 1)

    def test_publishing_reveals_the_project_to_the_singer(self) -> None:
        self.draft.status = Project.Status.ACTIVE
        self.draft.save(update_fields=["status"])

        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(self.SCHEDULE_URL)
        project_ids = {
            item["project"]["id"] for item in resp.data if item["type"] == "PROJECT"
        }
        self.assertIn(str(self.draft.id), project_ids)


class DeclinedSeatKeepsNothingTests(APITestCase):
    """Turning a project down gives back everything that came with the seat.

    The schedule understood this from the start — a seat you declined is not one
    you can be marked absent from. Nothing else did: the songbook went on offering
    the programme and the recordings, and the score gate never looked at the seat's
    status at all, so declining a concert left its music open indefinitely. The
    colleague who kept their seat is the control on every assertion: this is a rule
    about one seat, not about the project.
    """

    MATERIALS_URL = "/api/participations/materials-dashboard/"

    def setUp(self) -> None:
        from archive.models import Composer, Piece

        User = get_user_model()
        self.project = Project.objects.create(
            title="Pasja", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.ACTIVE,
        )
        composer = Composer.objects.create(first_name="Jan", last_name="Bach")
        piece = Piece.objects.create(title="Erbarme dich", composer=composer)
        ProgramItem.objects.create(project=self.project, piece=piece, order=1)
        Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=10)
        )

        def _member(handle: str, seat_status: str):
            user = User.objects.create_user(
                username=handle, email=f"{handle}@test.pl", password="pw123456"
            )
            UserProfile.objects.create(user=user, role=AppRole.ARTIST)
            artist = Artist.objects.create(
                user=user, first_name=handle.title(), last_name="Testowy",
                email=f"{handle}@test.pl", voice_type=VoiceType.BASS,
            )
            Participation.objects.create(
                artist=artist, project=self.project, status=seat_status
            )
            return user

        self.refuser = _member("dec-refuser", Participation.Status.DECLINED)
        self.singer = _member("dec-singer", Participation.Status.CONFIRMED)

    def _project_ids(self, user, url: str) -> set[str]:
        self.client.force_authenticate(user=user)
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        return {str(row.get("id", "")) for row in response.data}

    def test_the_songbook_closes_with_the_seat(self) -> None:
        self.client.force_authenticate(user=self.refuser)
        self.assertEqual(self.client.get(self.MATERIALS_URL).data, [])

        self.client.force_authenticate(user=self.singer)
        kept = self.client.get(self.MATERIALS_URL).data
        self.assertEqual(
            {str(row["project"]["id"]) for row in kept}, {str(self.project.id)}
        )

    def test_the_plain_endpoints_agree_with_it(self) -> None:
        self.assertEqual(self._project_ids(self.refuser, "/api/projects/"), set())
        self.assertEqual(
            self._project_ids(self.singer, "/api/projects/"), {str(self.project.id)}
        )

        self.client.force_authenticate(user=self.refuser)
        self.assertEqual(self.client.get("/api/rehearsals/").data, [])
        self.assertEqual(self.client.get("/api/program-items/").data, [])


class CancelledInvisibleToCastTests(APITestCase):
    """A called-off concert leaves the singer's world whole, not in pieces.

    Cancellation used to be enforced surface by surface, and the surfaces
    disagreed: the concert row dropped off the schedule while its rehearsals
    stayed on the timeline, and its programme sat in the songbook with the scores
    behind it already refused. It is now withdrawn at every door — the two
    read-models and the plain endpoints alike — which is the difference between a
    concert a singer is not shown and one they cannot reach.

    The live project alongside is the control: without it these assertions would
    also pass on a query that had simply stopped returning anything.
    """

    SCHEDULE_URL = "/api/participations/schedule-dashboard/"
    MATERIALS_URL = "/api/participations/materials-dashboard/"

    def setUp(self) -> None:
        from archive.models import Composer, Piece

        User = get_user_model()
        self.singer_user = User.objects.create_user(
            username="canc-singer", email="canc@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.singer_user, role=AppRole.ARTIST)
        self.singer = Artist.objects.create(
            user=self.singer_user, first_name="Cyprian", last_name="Cichy",
            email="canc@test.pl", voice_type=VoiceType.BASS,
        )

        composer = Composer.objects.create(first_name="Henryk", last_name="Górecki")
        piece = Piece.objects.create(title="Totus Tuus", composer=composer)

        def _concert(title: str, status: str) -> Project:
            project = Project.objects.create(
                title=title, date_time=timezone.now() + timedelta(days=30),
                status=status,
            )
            Participation.objects.create(
                artist=self.singer, project=project,
                status=Participation.Status.CONFIRMED,
            )
            ProgramItem.objects.create(project=project, piece=piece, order=1)
            Rehearsal.objects.create(
                project=project, date_time=timezone.now() + timedelta(days=10)
            )
            return project

        self.cancelled = _concert("Odwołane Nieszpory", Project.Status.CANCELLED)
        self.live = _concert("Kolędy", Project.Status.ACTIVE)
        self.piece = piece

        # A conductor who is not cast: their slice of the materials dashboard is
        # a different query with a different draft rule, so it needs its own case.
        self.maestro_user = User.objects.create_user(
            username="canc-cond", email="cancc@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.maestro_user, role=AppRole.MANAGER)
        self.maestro = Artist.objects.create(
            user=self.maestro_user, first_name="Marta", last_name="Batuta",
            email="cancc@test.pl", voice_type=VoiceType.CONDUCTOR,
        )
        self.podium_draft = Project.objects.create(
            title="Szkic z pulpitu", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.DRAFT, conductor=self.maestro,
        )
        self.podium_cancelled = Project.objects.create(
            title="Odwołane z pulpitu", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.CANCELLED, conductor=self.maestro,
        )

    def _get(self, url: str):
        self.client.force_authenticate(user=self.singer_user)
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200)
        return response.data

    def _ids(self, url: str) -> set[str]:
        return {str(row["id"]) for row in self._get(url)}

    def test_the_concert_is_off_the_schedule_with_its_rehearsals(self) -> None:
        data = self._get(self.SCHEDULE_URL)
        project_ids = {
            item["project"]["id"] for item in data if item["type"] == "PROJECT"
        }
        rehearsal_projects = {
            str(item["rehearsal"]["project"])
            for item in data
            if item["type"] == "REHEARSAL"
        }

        self.assertNotIn(str(self.cancelled.id), project_ids)
        self.assertNotIn(str(self.cancelled.id), rehearsal_projects)
        self.assertIn(str(self.live.id), project_ids)
        self.assertIn(str(self.live.id), rehearsal_projects)

    def test_the_music_goes_with_it(self) -> None:
        # The score gate (`CLOSED_PROJECT_STATUSES`) already refused the PDF; what
        # was left was the card around it, which is what a singer actually reads.
        project_ids = {row["project"]["id"] for row in self._get(self.MATERIALS_URL)}

        self.assertNotIn(str(self.cancelled.id), project_ids)
        self.assertIn(str(self.live.id), project_ids)

    def test_it_is_not_served_on_the_plain_endpoints_either(self) -> None:
        # Dropping it from the read-models is what the singer sees; dropping it
        # here is what a bookmark or a stale client gets.
        self.assertNotIn(str(self.cancelled.id), self._ids("/api/projects/"))
        self.assertIn(str(self.live.id), self._ids("/api/projects/"))

        rehearsal_projects = {
            str(row["project"]) for row in self._get("/api/rehearsals/")
        }
        self.assertNotIn(str(self.cancelled.id), rehearsal_projects)
        self.assertIn(str(self.live.id), rehearsal_projects)

        programme = self._get(f"/api/program-items/?project={self.cancelled.id}")
        self.assertEqual(list(programme), [])

    def test_the_conductor_keeps_their_draft_and_loses_the_cancellation(self) -> None:
        # The two halves of the exception, in one assertion: a draft is the desk
        # they are assembling on, a cancellation is a concert nobody is giving.
        self.client.force_authenticate(user=self.maestro_user)
        response = self.client.get(self.MATERIALS_URL)
        self.assertEqual(response.status_code, 200)
        project_ids = {str(row["project"]["id"]) for row in response.data}

        self.assertIn(str(self.podium_draft.id), project_ids)
        self.assertNotIn(str(self.podium_cancelled.id), project_ids)

    def test_the_piece_itself_survives_in_the_archive(self) -> None:
        # A cancellation withdraws one project, never the choir's repertoire.
        from archive.models import Piece

        self.assertTrue(
            Piece.objects.filter(id=self.piece.id, is_deleted=False).exists()
        )


class CastingBeforeConfirmationTests(TestCase):
    """Casting states an intention ('you sing B2'), not a fact about consent. The
    conductor must be able to build divisi on a draft, where by definition nobody has
    answered yet. Only a decline blocks: that seat is known to be empty."""

    def setUp(self) -> None:
        from archive.models import Composer, Piece

        self.user = get_user_model().objects.create_user(
            username="cast1", email="cast1@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.artist = Artist.objects.create(
            user=self.user, first_name="Ada", last_name="L", email="cast1@test.pl",
            voice_type=VoiceType.SOPRANO,
        )
        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.DRAFT,
        )
        composer = Composer.objects.create(first_name="Gabriel", last_name="Fauré")
        self.piece = Piece.objects.create(title="Pie Jesu", composer=composer)

    def _cast(self, status: str):
        participation = Participation.objects.create(
            artist=self.artist, project=self.project, status=status,
        )
        return CastingAndCrewService.assign_piece_casting({
            "participation": participation,
            "piece": self.piece,
            "voice_line": "S1",
        })

    def test_an_invited_singer_can_be_cast(self) -> None:
        with self.captureOnCommitCallbacks(execute=True):
            casting = self._cast(Participation.Status.INVITED)
        self.assertEqual(casting.voice_line, "S1")

    def test_a_confirmed_singer_can_be_cast(self) -> None:
        with self.captureOnCommitCallbacks(execute=True):
            casting = self._cast(Participation.Status.CONFIRMED)
        self.assertEqual(casting.voice_line, "S1")

    def test_a_declined_singer_cannot_be_cast(self) -> None:
        with self.assertRaises(CastingValidationException):
            self._cast(Participation.Status.DECLINED)


class PieceCastingBoardTests(APITestCase):
    """One Save is one write. The board endpoint takes the divisi grid as the
    conductor sees it and reconciles it server-side, so an editing session costs one
    request and at most one message per affected singer — instead of one of each per
    drag, which is what made casting the loudest surface in the app."""

    URL = "/api/piece-castings/board/"
    # Patching the task's own `delay` catches whichever route the seam takes.
    SINGLE = "notifications.announcements.send_notification_task.delay"

    def setUp(self) -> None:
        from archive.models import Composer, Piece

        User = get_user_model()
        self.manager_user = User.objects.create_user(
            username="board-mgr", email="boardmgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager_user, role=AppRole.MANAGER)

        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.ACTIVE,
        )
        composer = Composer.objects.create(first_name="Gabriel", last_name="Fauré")
        self.piece = Piece.objects.create(title="Pie Jesu", composer=composer)
        self.other_piece = Piece.objects.create(title="Libera me", composer=composer)
        ProgramItem.objects.create(project=self.project, piece=self.piece, order=1)

        self.ada, self.ada_user = self._singer("ada", VoiceType.SOPRANO)
        self.bo, self.bo_user = self._singer("bo", VoiceType.ALTO)
        self.cyd, self.cyd_user = self._singer("cyd", VoiceType.TENOR)

        self.client.force_authenticate(user=self.manager_user)

    def _singer(self, slug: str, voice_type: str):
        user = get_user_model().objects.create_user(
            username=f"board-{slug}", email=f"board-{slug}@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=user, role=AppRole.ARTIST)
        artist = Artist.objects.create(
            user=user, first_name=slug.title(), last_name="Singer",
            email=f"board-{slug}@test.pl", voice_type=voice_type,
        )
        participation = Participation.objects.create(
            artist=artist, project=self.project, status=Participation.Status.CONFIRMED,
        )
        return participation, user

    def _row(self, participation: Participation, voice_line: str, **extra) -> dict:
        return {"participation": str(participation.id), "voice_line": voice_line, **extra}

    def _save(self, rows: list[dict], piece=None):
        """One save, then the publication that would follow it — so the count of
        messages below is what the singers actually receive, not what the queue
        happens to hold."""
        from notifications.announcement_queue import AnnouncementQueue

        payload = {
            "project": str(self.project.id),
            "piece": str((piece or self.piece).id),
            "castings": rows,
        }
        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            response = self.client.put(self.URL, payload, format="json")
            AnnouncementQueue.publish(self.project)
        return response, single

    def _lines(self) -> dict[str, str]:
        return {
            str(casting.participation_id): casting.voice_line
            for casting in ProjectPieceCasting.objects.filter(piece=self.piece)
        }

    def test_one_save_creates_updates_and_deletes_in_a_single_request(self) -> None:
        ProjectPieceCasting.objects.create(
            participation=self.ada, piece=self.piece, voice_line="S1"
        )
        ProjectPieceCasting.objects.create(
            participation=self.cyd, piece=self.piece, voice_line="T1"
        )

        # Ada moves, Bo joins, Cyd leaves the piece — one editing session, one save.
        response, single = self._save([
            self._row(self.ada, "S2"),
            self._row(self.bo, "A1"),
        ])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self._lines(), {str(self.ada.id): "S2", str(self.bo.id): "A1"}
        )

        # Exactly one message per affected singer — never one per drag.
        by_recipient = {
            call.kwargs["recipient_id"]: call.kwargs for call in single.call_args_list
        }
        self.assertEqual(len(single.call_args_list), 3)
        self.assertEqual(len(by_recipient), 3)
        self.assertEqual(
            by_recipient[str(self.bo_user.id)]["notification_type"],
            NotificationType.PIECE_CASTING_ASSIGNED,
        )
        moved = by_recipient[str(self.ada_user.id)]
        self.assertEqual(moved["notification_type"], NotificationType.PIECE_CASTING_UPDATED)
        self.assertEqual(
            moved["metadata"]["changes"],
            [{"field": "voice_line", "old": "S1", "new": "S2"}],
        )
        dropped = by_recipient[str(self.cyd_user.id)]
        self.assertEqual(dropped["level"], NotificationLevel.WARNING)
        self.assertEqual(dropped["metadata"]["event"], "removed")

    def test_resaving_an_unchanged_board_says_nothing(self) -> None:
        casting = ProjectPieceCasting.objects.create(
            participation=self.ada, piece=self.piece, voice_line="S1", notes="solo t. 24"
        )

        _, single = self._save([self._row(self.ada, "S1", notes="solo t. 24")])

        # Nothing moved, so nobody is written to — and the row is not rewritten.
        single.assert_not_called()
        self.assertEqual(
            ProjectPieceCasting.objects.get(pk=casting.pk).voice_line, "S1"
        )

    def test_the_board_is_the_truth_for_its_own_piece_only(self) -> None:
        ProjectPieceCasting.objects.create(
            participation=self.ada, piece=self.piece, voice_line="S1"
        )
        elsewhere = ProjectPieceCasting.objects.create(
            participation=self.ada, piece=self.other_piece, voice_line="S3"
        )

        response, _ = self._save([])

        # Clearing a piece is a legitimate save; the rest of the programme stands.
        self.assertEqual(response.data, [])
        self.assertEqual(self._lines(), {})
        self.assertTrue(ProjectPieceCasting.objects.filter(pk=elsewhere.pk).exists())

    def test_the_response_is_the_persisted_board(self) -> None:
        response, _ = self._save([
            self._row(self.bo, "A1", gives_pitch=True, notes="ton"),
        ])

        self.assertEqual(len(response.data), 1)
        row = response.data[0]
        self.assertEqual(row["voice_line"], "A1")
        self.assertTrue(row["gives_pitch"])
        self.assertEqual(row["notes"], "ton")
        self.assertEqual(row["artist_name"], "Bo Singer")

    def test_a_draft_board_stays_silent(self) -> None:
        self.project.status = Project.Status.DRAFT
        self.project.save(update_fields=["status"])

        response, single = self._save([self._row(self.ada, "S1")])

        self.assertEqual(response.status_code, 200)
        single.assert_not_called()
        self.assertEqual(self._lines(), {str(self.ada.id): "S1"})

    def test_a_declined_singer_cannot_be_put_on_the_board(self) -> None:
        self.ada.status = Participation.Status.DECLINED
        self.ada.save(update_fields=["status"])
        ProjectPieceCasting.objects.create(
            participation=self.bo, piece=self.piece, voice_line="A1"
        )

        response, single = self._save([
            self._row(self.ada, "S1"),
            self._row(self.bo, "A2"),
        ])

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error_code"], "casting_validation")
        single.assert_not_called()
        # The refusal takes the whole save with it — no half-written board.
        self.assertEqual(self._lines(), {str(self.bo.id): "A1"})

    def test_a_singer_who_declined_after_being_cast_keeps_their_hole(self) -> None:
        ProjectPieceCasting.objects.create(
            participation=self.ada, piece=self.piece, voice_line="S1"
        )
        self.ada.status = Participation.Status.DECLINED
        self.ada.save(update_fields=["status"])

        response, _ = self._save([
            self._row(self.ada, "S1"),
            self._row(self.bo, "A1"),
        ])

        # Untouched, the declined seat survives the save: the conductor has to keep
        # seeing the gap rather than have it quietly read as filled.
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self._lines(), {str(self.ada.id): "S1", str(self.bo.id): "A1"}
        )

    def test_an_artist_from_another_project_is_refused(self) -> None:
        other_project = Project.objects.create(
            title="Nieszpory", date_time=timezone.now() + timedelta(days=60),
            status=Project.Status.ACTIVE,
        )
        outsider = Participation.objects.create(
            artist=self.bo.artist, project=other_project,
            status=Participation.Status.CONFIRMED,
        )

        response, single = self._save([self._row(outsider, "A1")])

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error_code"], "casting_validation")
        single.assert_not_called()
        self.assertEqual(ProjectPieceCasting.objects.count(), 0)

    def test_one_singer_cannot_hold_two_voice_lines_on_one_piece(self) -> None:
        response, _ = self._save([
            self._row(self.ada, "S1"),
            self._row(self.ada, "S2"),
        ])

        # The board renders one card per singer; two lines would make the deficit
        # maths count one person as two filled seats.
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error_code"], "validation_error")
        self.assertEqual(ProjectPieceCasting.objects.count(), 0)

    def test_duplicate_rows_collapse_without_telling_anyone(self) -> None:
        ProjectPieceCasting.objects.create(
            participation=self.ada, piece=self.piece, voice_line="S1"
        )
        ProjectPieceCasting.objects.create(
            participation=self.ada, piece=self.piece, voice_line="S2"
        )

        _, single = self._save([self._row(self.ada, "S1")])

        # Ada keeps her seat, so nothing about it is news to her.
        self.assertEqual(
            ProjectPieceCasting.objects.filter(piece=self.piece).count(), 1
        )
        single.assert_not_called()

    def test_an_artist_without_an_account_is_cast_without_a_message(self) -> None:
        offline_artist = Artist.objects.create(
            first_name="Bez", last_name="Konta", email="boardoffline@test.pl",
            voice_type=VoiceType.BASS,
        )
        offline = Participation.objects.create(
            artist=offline_artist, project=self.project,
            status=Participation.Status.INVITED,
        )

        response, single = self._save([self._row(offline, "B1")])

        self.assertEqual(response.status_code, 200)
        single.assert_not_called()
        self.assertEqual(self._lines(), {str(offline.id): "B1"})

    def test_a_singer_cannot_save_the_board(self) -> None:
        self.client.force_authenticate(user=self.ada_user)
        response = self.client.put(
            self.URL,
            {
                "project": str(self.project.id),
                "piece": str(self.piece.id),
                "castings": [self._row(self.ada, "S1")],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(ProjectPieceCasting.objects.count(), 0)


class NamedSoloAssignmentTests(APITestCase):
    URL = '/api/piece-castings/solos/'

    def setUp(self) -> None:
        from archive.models import Composer, Piece

        manager = get_user_model().objects.create_user(
            username='solo-manager', email='solo-manager@test.pl', password='pw123456'
        )
        UserProfile.objects.create(user=manager, role=AppRole.MANAGER)
        self.client.force_authenticate(user=manager)
        self.project = Project.objects.create(
            title='Solo project', date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.DRAFT,
        )
        composer = Composer.objects.create(first_name='Solo', last_name='Composer')
        self.piece = Piece.objects.create(title='Solo piece', composer=composer)
        ProgramItem.objects.create(project=self.project, piece=self.piece, order=1)
        self.artist = Artist.objects.create(
            first_name='Ada', last_name='Singer', email='solo-ada@test.pl',
            voice_type=VoiceType.TENOR,
        )
        self.participation = Participation.objects.create(
            artist=self.artist, project=self.project,
            status=Participation.Status.CONFIRMED,
        )

    def _put(self, rows: list[dict]):
        return self.client.put(self.URL, {
            'project': str(self.project.id), 'piece': str(self.piece.id),
            'solo_assignments': rows,
        }, format='json')

    def _row(self, position: int, **extra) -> dict:
        return {
            'position': position, 'label': f'Solo {position}',
            'participation': str(self.participation.id), **extra,
        }

    def test_multiple_solos_do_not_change_choir_casting_or_identity(self) -> None:
        choir = ProjectPieceCasting.objects.create(
            participation=self.participation, piece=self.piece,
            voice_line='T1', notes='Choir note',
        )
        response = self._put([self._row(0), self._row(1), self._row(2)])
        self.assertEqual(response.status_code, 200)
        ids = [row['id'] for row in response.data['solo_assignments']]
        self.assertEqual(len(set(ids)), 3)
        reordered = [
            {**self._row(index), 'id': assignment_id}
            for index, assignment_id in enumerate(reversed(ids))
        ]
        response = self._put(reordered)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row['id'] for row in response.data['solo_assignments']], list(reversed(ids))
        )
        choir.refresh_from_db()
        self.assertEqual((choir.voice_line, choir.notes), ('T1', 'Choir note'))
        self.assertEqual(Participation.objects.filter(project=self.project).count(), 1)

    def test_board_save_preserves_legacy_solo_and_named_positions(self) -> None:
        legacy = ProjectPieceCasting.objects.create(
            participation=self.participation, piece=self.piece,
            voice_line='SOLO', notes='Legacy note', gives_pitch=True,
        )
        self._put([self._row(0)])
        response = self.client.put('/api/piece-castings/board/', {
            'project': str(self.project.id), 'piece': str(self.piece.id),
            'castings': [{'participation': str(self.participation.id), 'voice_line': 'T1'}],
        }, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        legacy.refresh_from_db()
        self.assertEqual((legacy.notes, legacy.gives_pitch), ('Legacy note', True))
        self.assertEqual(ProjectSoloAssignment.objects.count(), 1)
        self.assertEqual(len(self.client.get(self.URL, {
            'project': str(self.project.id), 'piece': str(self.piece.id),
        }).data['legacy_solos']), 1)

    def test_conversion_preserves_metadata_and_rejects_non_solo(self) -> None:
        legacy = ProjectPieceCasting.objects.create(
            participation=self.participation, piece=self.piece,
            voice_line='SOLO', notes='Pitch A', gives_pitch=True,
        )
        invalid = self.client.post('/api/piece-castings/convert-solo/', {
            'casting': str(legacy.id), 'label': '   ', 'position': 0,
        }, format='json')
        self.assertEqual(invalid.status_code, 400)
        self.assertTrue(ProjectPieceCasting.objects.filter(pk=legacy.pk).exists())
        unknown = self.client.post('/api/piece-castings/convert-solo/', {
            'casting': str(uuid.uuid4()), 'label': 'Soprano at mark 7', 'position': 0,
        }, format='json')
        self.assertEqual(unknown.status_code, 404)
        response = self.client.post('/api/piece-castings/convert-solo/', {
            'casting': str(legacy.id), 'label': 'Soprano at mark 7', 'position': 0,
        }, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertFalse(ProjectPieceCasting.objects.filter(pk=legacy.pk).exists())
        solo = ProjectSoloAssignment.objects.get()
        self.assertEqual((solo.notes, solo.gives_pitch, solo.participation_id),
                         ('Pitch A', True, self.participation.id))

    def test_rejects_foreign_declined_and_duplicate_ids(self) -> None:
        other_project = Project.objects.create(
            title='Other', date_time=timezone.now() + timedelta(days=31)
        )
        foreign = Participation.objects.create(
            artist=self.artist, project=other_project, status=Participation.Status.CONFIRMED
        )
        response = self._put([self._row(0, participation=str(foreign.id))])
        self.assertEqual(response.status_code, 400)
        self.participation.status = Participation.Status.DECLINED
        self.participation.save(update_fields=['status'])
        self.assertEqual(self._put([self._row(0)]).status_code, 400)
        self.participation.status = Participation.Status.CONFIRMED
        self.participation.save(update_fields=['status'])
        saved = self._put([self._row(0)]).data['solo_assignments'][0]
        self.assertEqual(self._put([
            {**self._row(0), 'id': saved['id']},
            {**self._row(1), 'id': saved['id']},
        ]).status_code, 400)
        self.assertEqual(ProjectSoloAssignment.objects.count(), 1)

    def test_chorister_cannot_write_or_read_manager_solos(self) -> None:
        singer = get_user_model().objects.create_user(
            username='solo-singer', email='solo-singer@test.pl', password='pw123456'
        )
        UserProfile.objects.create(user=singer, role=AppRole.ARTIST)
        self.client.force_authenticate(user=singer)
        self.assertEqual(self._put([self._row(0)]).status_code, 403)
        self.assertEqual(self.client.get(self.URL, {
            'project': str(self.project.id), 'piece': str(self.piece.id),
        }).status_code, 403)

    def test_direct_casting_endpoints_protect_legacy_solo(self) -> None:
        legacy = ProjectPieceCasting.objects.create(
            participation=self.participation, piece=self.piece,
            voice_line='SOLO', notes='Original', gives_pitch=True,
        )
        self.assertEqual(self.client.post('/api/piece-castings/', {
            'participation': str(self.participation.id),
            'piece': str(self.piece.id), 'voice_line': 'SOLO',
        }, format='json').status_code, 422)
        detail = f'/api/piece-castings/{legacy.id}/'
        self.assertEqual(self.client.patch(detail, {
            'voice_line': 'T1',
        }, format='json').status_code, 400)
        self.assertEqual(self.client.delete(detail).status_code, 400)
        self.assertEqual(self.client.patch(detail, {
            'notes': 'Revised', 'gives_pitch': False,
        }, format='json').status_code, 200)
        legacy.refresh_from_db()
        self.assertEqual((legacy.voice_line, legacy.notes, legacy.gives_pitch),
                         ('SOLO', 'Revised', False))

    def test_piece_scope_and_edition_review(self) -> None:
        from archive.models import ScoreEdition

        first = ScoreEdition.objects.create(
            piece=self.piece, pdf_file='scores/first.pdf',
            original_filename='first.pdf', sha256='a' * 64, is_default=True,
        )
        second = ScoreEdition.objects.create(
            piece=self.piece, pdf_file='scores/second.pdf',
            original_filename='second.pdf', sha256='b' * 64,
        )
        saved = self._put([self._row(0, score_reference='mark 7')])
        self.assertEqual(saved.status_code, 200)
        solo = ProjectSoloAssignment.objects.get()
        self.assertEqual(solo.reference_edition_id, first.id)
        item = ProgramItem.objects.get(project=self.project, piece=self.piece)
        item.score_edition = second
        item.save(update_fields=['score_edition'])
        response = self.client.get(self.URL, {
            'project': str(self.project.id), 'piece': str(self.piece.id),
        })
        self.assertTrue(response.data['solo_assignments'][0]['reference_needs_review'])
        solo.refresh_from_db()
        self.assertEqual((solo.score_reference, solo.reference_edition_id), ('mark 7', first.id))
        other_project = Project.objects.create(
            title='Other concert', date_time=timezone.now() + timedelta(days=31)
        )
        ProgramItem.objects.create(project=other_project, piece=self.piece, order=1)
        self.assertEqual(self.client.get(self.URL, {
            'project': str(other_project.id), 'piece': str(self.piece.id),
        }).data['solo_assignments'], [])

    def test_non_programme_piece_and_missing_array_are_refused(self) -> None:
        from archive.models import Piece

        other_piece = Piece.objects.create(title='Another piece', composer=self.piece.composer)
        response = self.client.put(self.URL, {
            'project': str(self.project.id), 'piece': str(other_piece.id),
            'solo_assignments': [self._row(0)],
        }, format='json')
        self.assertEqual(response.status_code, 400)
        response = self.client.put(self.URL, {
            'project': str(self.project.id), 'piece': str(self.piece.id),
        }, format='json')
        self.assertEqual(response.status_code, 400)

    def test_one_announcement_carries_all_changed_solos(self) -> None:
        from notifications.models import PendingAnnouncement

        singer = get_user_model().objects.create_user(
            username='solo-recipient', email='solo-recipient@test.pl', password='pw123456'
        )
        self.artist.user = singer
        self.artist.save(update_fields=['user'])
        self.project.status = Project.Status.ACTIVE
        self.project.save(update_fields=['status'])
        with self.captureOnCommitCallbacks(execute=True):
            response = self._put([
                self._row(0, score_reference='mark 7'),
                self._row(1, score_reference='mark 20'),
            ])
        self.assertEqual(response.status_code, 200)
        announcements = list(PendingAnnouncement.objects.filter(project=self.project))
        self.assertEqual(len(announcements), 1)
        self.assertEqual(announcements[0].subject_id, f'{self.piece.id}:solos')
        self.assertEqual(announcements[0].change_field, 'solo_assignments')
        self.assertEqual(len(json.loads(announcements[0].change_new or '[]')), 2)
        self.assertEqual(len(announcements[0].metadata['solo_assignments']), 2)


class SoloDutyConsumerTests(APITestCase):
    """Named solos as every reader meets them: the songbook, the day sheet, the
    book's credit line, the dossier, the invitation and the notice a save
    queues. One singer on T1 with three passages and a soprano who sings only a
    solo are the two shapes every surface has to get right."""

    SOLOS_URL = '/api/piece-castings/solos/'

    def setUp(self) -> None:
        from archive.models import Composer, Piece

        self.manager = get_user_model().objects.create_user(
            username='sd-manager', email='sd-manager@test.pl', password='pw123456'
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        self.project = Project.objects.create(
            title='Lark evening', date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.ACTIVE,
        )
        composer = Composer.objects.create(first_name='Ralph', last_name='Vaughan Williams')
        self.piece = Piece.objects.create(title='The Lark Ascending', composer=composer)
        self.item = ProgramItem.objects.create(project=self.project, piece=self.piece, order=1)
        self.tenor_user, self.tenor = self._seat('tenor', VoiceType.TENOR)
        self.soloist_user, self.soloist = self._seat('soloist', VoiceType.SOPRANO)
        self.choir_seat = ProjectPieceCasting.objects.create(
            participation=self.tenor, piece=self.piece, voice_line='T1', notes='Breathe at 12',
        )

    def _seat(self, name: str, voice_type: str):
        user = get_user_model().objects.create_user(
            username=f'sd-{name}', email=f'sd-{name}@test.pl', password='pw123456'
        )
        UserProfile.objects.create(user=user, role=AppRole.ARTIST)
        artist = Artist.objects.create(
            user=user, first_name=name.title(), last_name='Singer',
            email=f'sd-{name}@test.pl', voice_type=voice_type,
        )
        seat = Participation.objects.create(
            artist=artist, project=self.project, status=Participation.Status.CONFIRMED,
        )
        return user, seat

    def _save(self, rows: list[dict]) -> list[dict]:
        self.client.force_authenticate(user=self.manager)
        response = self.client.put(self.SOLOS_URL, {
            'project': str(self.project.id), 'piece': str(self.piece.id),
            'solo_assignments': rows,
        }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        return response.data['solo_assignments']

    def _lark(self) -> list[dict]:
        """Three passages for the tenor, one for the soprano, one still open."""
        return self._save([
            {'position': 0, 'label': 'Tenor at 7', 'score_reference': 'fig. 7',
             'participation': str(self.tenor.id)},
            {'position': 1, 'label': 'Tenor at 20', 'participation': str(self.tenor.id)},
            {'position': 2, 'label': 'Tenor at 22', 'participation': str(self.tenor.id)},
            {'position': 3, 'label': 'Soprano at 21', 'participation': str(self.soloist.id)},
            {'position': 4, 'label': 'Alto at 21', 'participation': None},
        ])

    def _songbook_piece(self, user) -> dict:
        self.client.force_authenticate(user=user)
        response = self.client.get('/api/participations/materials-dashboard/')
        entry = next(e for e in response.data if e['project']['id'] == str(self.project.id))
        return entry['program'][0]['piece']

    def _notices(self):
        from notifications.announcement_queue import AnnouncementQueue

        return AnnouncementQueue.collapse(AnnouncementQueue.pending_for(self.project))

    def _render(self, announcement):
        from notifications.message_content import MessageContentBuilder

        with translation.override('en'):
            return MessageContentBuilder.build(
                announcement.notification_type, announcement.level,
                announcement.metadata, is_manager=False,
            )

    def test_the_songbook_keeps_the_choir_part_and_lists_every_solo(self) -> None:
        self._lark()

        tenor_piece = self._songbook_piece(self.tenor_user)
        self.assertEqual(
            (tenor_piece['my_casting']['voice_line'], tenor_piece['my_casting']['notes']),
            ('T1', 'Breathe at 12'),
        )
        self.assertEqual(
            [solo['label'] for solo in tenor_piece['my_solos']],
            ['Tenor at 7', 'Tenor at 20', 'Tenor at 22'],
        )
        self.assertEqual(len(tenor_piece['solos']), 5)
        self.assertIsNone(tenor_piece['solos'][4]['artist_id'])

        soloist_piece = self._songbook_piece(self.soloist_user)
        self.assertIsNone(soloist_piece['my_casting'])
        self.assertEqual([s['label'] for s in soloist_piece['my_solos']], ['Soprano at 21'])
        self.assertEqual(Participation.objects.filter(project=self.project).count(), 2)

    def test_a_legacy_solo_beside_a_choir_part_never_becomes_the_part(self) -> None:
        ProjectPieceCasting.objects.create(
            participation=self.tenor, piece=self.piece, voice_line='SOLO',
            notes='Pitch A', gives_pitch=True,
        )

        piece = self._songbook_piece(self.tenor_user)

        self.assertEqual(piece['my_casting']['voice_line'], 'T1')
        self.assertEqual(
            [(s['is_legacy'], s['label'], s['notes']) for s in piece['my_solos']],
            [(True, '', 'Pitch A')],
        )
        self.assertNotIn('SOLO', {casting['voice_line'] for casting in piece['castings']})

    def test_one_notice_per_save_names_the_passages_and_reordering_is_silent(self) -> None:
        saved = self._lark()
        tenor_notices = [n for n in self._notices() if n.recipient_id == str(self.tenor_user.id)]
        self.assertEqual(len(tenor_notices), 1)
        self.assertEqual(tenor_notices[0].subject_id, f'{self.piece.id}:solos')

        content = self._render(tenor_notices[0])
        self.assertEqual(content.title, 'Solo update — The Lark Ascending')
        self.assertIn('new: Tenor at 7 (fig. 7)', content.body)
        self.assertNotIn('[', content.body)
        self.assertIn(
            ('Your solos', 'Tenor at 7 (fig. 7), Tenor at 20, Tenor at 22'),
            {(row.label, row.value) for row in content.details},
        )

        from notifications.models import PendingAnnouncement

        rows_before = PendingAnnouncement.objects.count()
        self._save([
            {**{k: row[k] for k in ('id', 'label', 'score_reference', 'notes', 'gives_pitch')},
             'participation': row['participation'], 'position': 4 - index}
            for index, row in enumerate(saved)
        ])
        self.assertEqual(PendingAnnouncement.objects.count(), rows_before)

    def test_a_board_save_and_a_solo_save_stay_two_notices(self) -> None:
        self._lark()
        self.client.force_authenticate(user=self.manager)
        response = self.client.put('/api/piece-castings/board/', {
            'project': str(self.project.id), 'piece': str(self.piece.id),
            'castings': [{'participation': str(self.tenor.id), 'voice_line': 'T2'}],
        }, format='json')
        self.assertEqual(response.status_code, 200)

        subjects = {
            n.subject_id for n in self._notices() if n.recipient_id == str(self.tenor_user.id)
        }
        self.assertEqual(subjects, {str(self.piece.id), f'{self.piece.id}:solos'})
        self.assertEqual(ProjectSoloAssignment.objects.filter(participation=self.tenor).count(), 3)

    def test_conversion_keeps_the_id_and_reads_as_naming_the_solo(self) -> None:
        legacy = ProjectPieceCasting.objects.create(
            participation=self.soloist, piece=self.piece, voice_line='SOLO', gives_pitch=True,
        )
        self.client.force_authenticate(user=self.manager)
        response = self.client.post('/api/piece-castings/convert-solo/', {
            'casting': str(legacy.id), 'label': 'Soprano at 7', 'position': 0,
        }, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['solo_assignments'][0]['id'], str(legacy.id))
        self.assertEqual(response.data['legacy_solos'], [])

        notices = [n for n in self._notices() if n.recipient_id == str(self.soloist_user.id)]
        self.assertEqual(len(notices), 1)
        self.assertIn('Solo → Soprano at 7', self._render(notices[0]).body)

    def _resend(self, saved: list[dict]) -> list[dict]:
        """The editor's payload for the positions as saved: every row, its
        performer included, in the order shown."""
        return [
            {'id': str(row['id']), 'position': index, 'label': row['label'],
             'score_reference': row['score_reference'],
             'participation': str(row['participation']) if row['participation'] else None}
            for index, row in enumerate(saved)
        ]

    def test_a_performer_who_declined_or_left_never_blocks_the_rest_of_the_piece(self) -> None:
        saved = self._lark()
        Participation.objects.filter(pk=self.soloist.pk).update(
            status=Participation.Status.DECLINED
        )
        Participation.objects.filter(pk=self.tenor.pk).update(is_deleted=True)

        rows = self._resend(saved)
        rows[4]['label'] = 'Alto at 21, bars 3-8'
        renamed = self._save(rows)
        self.assertEqual(
            [row['participation'] for row in renamed], [row['participation'] for row in saved]
        )
        self.assertEqual(renamed[4]['label'], 'Alto at 21, bars 3-8')

        # Handing either of them a passage they do not already hold is refused.
        for gone in (self.soloist, self.tenor):
            rows = self._resend(saved)
            rows[4]['participation'] = str(gone.id)
            response = self.client.put(self.SOLOS_URL, {
                'project': str(self.project.id), 'piece': str(self.piece.id),
                'solo_assignments': rows,
            }, format='json')
            self.assertEqual(response.status_code, 400)
        self.assertIsNone(ProjectSoloAssignment.objects.get(pk=saved[4]['id']).participation_id)

    def test_naming_a_declined_singers_legacy_solo_opens_the_position_quietly(self) -> None:
        legacy = ProjectPieceCasting.objects.create(
            participation=self.soloist, piece=self.piece, voice_line='SOLO',
            notes='From bar 12', gives_pitch=True,
        )
        Participation.objects.filter(pk=self.soloist.pk).update(
            status=Participation.Status.DECLINED
        )
        self.client.force_authenticate(user=self.manager)
        response = self.client.post('/api/piece-castings/convert-solo/', {
            'casting': str(legacy.id), 'label': 'Soprano at 7', 'position': 0,
        }, format='json')

        self.assertEqual(response.status_code, 200)
        self.assertFalse(ProjectPieceCasting.objects.filter(pk=legacy.pk).exists())
        solo = ProjectSoloAssignment.objects.get(pk=legacy.pk)
        self.assertEqual(
            (solo.participation_id, solo.label, solo.notes, solo.gives_pitch),
            (None, 'Soprano at 7', 'From bar 12', True),
        )
        self.assertEqual(
            [n for n in self._notices() if n.recipient_id == str(self.soloist_user.id)], []
        )

    def test_the_book_credits_in_one_read_and_ages_only_where_it_prints_the_line(self) -> None:
        from .score_package_config import book_program_items, resolve_item_performers
        from .score_package_service import ScorePackageService

        saved = self._lark()
        items = list(book_program_items(self.project))
        with self.assertNumQueries(0):
            self.assertIn('Soprano at 21: S. Singer', resolve_item_performers(items[0]))

        package = ScorePackageService.get_or_create(self.project)

        def book_hash() -> str:
            return ScorePackageService.compute_source_hash(self.project, package)

        def recast_the_soprano_passage(performer: Participation) -> None:
            rows = self._resend(saved)
            rows[3]['participation'] = str(performer.id)
            self._save(rows)

        ProgramItem.objects.filter(pk=self.item.pk).update(card_enabled=False)
        hidden = book_hash()
        recast_the_soprano_passage(self.tenor)
        self.assertEqual(book_hash(), hidden)

        ProgramItem.objects.filter(pk=self.item.pk).update(
            card_enabled=True, card_elements=['cast'],
        )
        printed = book_hash()
        recast_the_soprano_passage(self.soloist)
        self.assertNotEqual(book_hash(), printed)

    def test_the_day_sheet_prints_every_duty_including_a_solo_only_singer(self) -> None:
        from .views import ProjectViewSet

        self._lark()
        parts, crew, program, reh, cast = ProjectViewSet._call_sheet_querysets(self.project)
        context = DocumentGenerator._build_call_sheet_context(
            project=self.project, participations=parts, crew=crew, program=program,
            rehearsals=reh, castings=cast, audience=Audience.CHORISTER,
            recipient=self.soloist, base_url='http://testserver/', kind=DocumentKind.DAY_CARD,
        )

        self.assertEqual(
            [entry['voice_line'] for entry in context['personal']['assignments']],
            ['Soprano at 21'],
        )
        card = context['program_cards'][0]
        self.assertIsNone(card['you'])
        self.assertEqual([solo['label'] for solo in card['you_solos']], ['Soprano at 21'])
        singers = [row['singers'] for row in context['casting_sections'][0]['rows']]
        self.assertIn('Soprano at 21 — Soloist Singer', singers)
        # The open passage is printed too, with no performer (in the reader's
        # language, so only its shape is asserted here).
        open_rows = [row for row in singers if row.startswith('Alto at 21 — ')]
        self.assertEqual(len(open_rows), 1)
        self.assertNotIn('Singer', open_rows[0])

    def test_the_book_credit_falls_back_to_filled_solos_and_yields_to_a_typed_line(self) -> None:
        from .score_package_config import resolve_item_performers

        self._lark()
        self.assertEqual(
            resolve_item_performers(self.item),
            'Tenor at 7: T. Singer · Tenor at 20: T. Singer · Tenor at 22: T. Singer'
            ' · Soprano at 21: S. Singer',
        )
        self.item.performers = 'Sopran solo: J. Kowalska'
        self.assertEqual(resolve_item_performers(self.item), 'Sopran solo: J. Kowalska')
        self.item.refresh_from_db()
        self.assertEqual(self.item.performers, '')

    def test_the_dossier_and_the_invitation_count_a_soloist_once_per_piece(self) -> None:
        from .invitations import build_invitation_context
        from .queries import get_artist_dossier

        self._lark()
        stats = get_artist_dossier(self.tenor.artist)['stats']
        solo_lines = [line for line in stats['top_voice_lines'] if line['voice_line'] == 'SOLO']
        self.assertEqual([line['count'] for line in solo_lines], [1])

        voice_lines = build_invitation_context(self.project).voice_lines_by_participation
        self.assertEqual(voice_lines[self.tenor.id], ('T1', 'SOLO'))
        self.assertEqual(voice_lines[self.soloist.id], ('SOLO',))

    def test_a_sung_solo_keeps_an_organ_piece_with_the_choir(self) -> None:
        from archive.models import Piece

        from .models import instrumental_item_exists

        _, organist = self._seat('organist', VoiceType.INSTRUMENTALIST)
        voluntary = Piece.objects.create(title='Voluntary', composer=self.piece.composer)
        ProgramItem.objects.create(project=self.project, piece=voluntary, order=2)
        ProjectPieceCasting.objects.create(participation=organist, piece=voluntary, voice_line='ACC')

        def instrumental() -> bool:
            return ProgramItem.objects.annotate(
                instrumental=instrumental_item_exists()
            ).get(project=self.project, piece=voluntary).instrumental

        self.assertTrue(instrumental())
        ProjectSoloAssignment.objects.create(
            project=self.project, piece=voluntary, position=0,
            label='Soprano over the organ', participation=self.soloist,
        )
        self.assertFalse(instrumental())

    def test_the_whole_programme_reads_for_the_manager_and_one_piece_for_the_cast(self) -> None:
        self._lark()
        self.client.force_authenticate(user=self.manager)
        whole = self.client.get(self.SOLOS_URL, {'project': str(self.project.id)})
        self.assertEqual(whole.status_code, 200)
        self.assertEqual(len(whole.data['solo_assignments']), 5)

        cast_url = '/api/piece-castings/cast-solos/'
        query = {'project': str(self.project.id), 'piece': str(self.piece.id)}
        self.client.force_authenticate(user=self.soloist_user)
        self.assertEqual(self.client.get(self.SOLOS_URL, {'project': str(self.project.id)}).status_code, 403)
        cast = self.client.get(cast_url, query)
        self.assertEqual(cast.status_code, 200)
        self.assertEqual([solo['label'] for solo in cast.data][3], 'Soprano at 21')

        outsider = get_user_model().objects.create_user(
            username='sd-outsider', email='sd-outsider@test.pl', password='pw123456'
        )
        UserProfile.objects.create(user=outsider, role=AppRole.ARTIST)
        self.client.force_authenticate(user=outsider)
        self.assertEqual(self.client.get(cast_url, query).status_code, 403)

class ProgrammeCastingBoardsTests(APITestCase):
    """Casting the whole programme from the line-up is one decision, so it is one
    write. The multi-board endpoint reconciles each piece exactly as the
    single-board one does, inside a single transaction — half a programme written
    is worse than none of it, because nothing on screen says which half."""

    URL = "/api/piece-castings/boards/"

    def setUp(self) -> None:
        from archive.models import Composer, Piece

        User = get_user_model()
        self.manager_user = User.objects.create_user(
            username="boards-mgr", email="boardsmgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager_user, role=AppRole.MANAGER)

        self.project = Project.objects.create(
            title="Nieszpory", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.DRAFT,
        )
        composer = Composer.objects.create(first_name="Claudio", last_name="Monteverdi")
        self.first = Piece.objects.create(title="Dixit Dominus", composer=composer)
        self.second = Piece.objects.create(title="Laudate pueri", composer=composer)
        ProgramItem.objects.create(project=self.project, piece=self.first, order=1)
        ProgramItem.objects.create(project=self.project, piece=self.second, order=2)

        self.ada = self._singer("ada", VoiceType.SOPRANO)
        self.bo = self._singer("bo", VoiceType.ALTO)

        self.client.force_authenticate(user=self.manager_user)

    def _singer(self, slug: str, voice_type: str) -> Participation:
        artist = Artist.objects.create(
            first_name=slug.title(), last_name="Singer",
            email=f"boards-{slug}@test.pl", voice_type=voice_type,
        )
        return Participation.objects.create(
            artist=artist, project=self.project, status=Participation.Status.CONFIRMED,
        )

    def _row(self, participation: Participation, voice_line: str) -> dict:
        return {"participation": str(participation.id), "voice_line": voice_line}

    def _put(self, boards: list[dict]):
        return self.client.put(
            self.URL,
            {"project": str(self.project.id), "boards": boards},
            format="json",
        )

    def _lines(self, piece) -> dict[str, str]:
        return {
            str(casting.participation_id): casting.voice_line
            for casting in ProjectPieceCasting.objects.filter(piece=piece)
        }

    def test_several_boards_land_in_one_request(self) -> None:
        response = self._put([
            {"piece": str(self.first.id), "castings": [self._row(self.ada, "S1")]},
            {
                "piece": str(self.second.id),
                "castings": [self._row(self.ada, "S2"), self._row(self.bo, "A1")],
            },
        ])

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._lines(self.first), {str(self.ada.id): "S1"})
        self.assertEqual(
            self._lines(self.second),
            {str(self.ada.id): "S2", str(self.bo.id): "A1"},
        )
        # The response is every persisted seat across the boards it was given.
        self.assertEqual(len(response.data), 3)

    def test_a_refusal_on_one_board_rolls_the_others_back(self) -> None:
        self.bo.status = Participation.Status.DECLINED
        self.bo.save(update_fields=["status"])

        response = self._put([
            {"piece": str(self.first.id), "castings": [self._row(self.ada, "S1")]},
            {"piece": str(self.second.id), "castings": [self._row(self.bo, "A1")]},
        ])

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error_code"], "casting_validation")
        self.assertEqual(ProjectPieceCasting.objects.count(), 0)

    def test_an_unknown_piece_writes_nothing(self) -> None:
        response = self._put([
            {"piece": str(self.first.id), "castings": [self._row(self.ada, "S1")]},
            {"piece": str(uuid.uuid4()), "castings": []},
        ])

        self.assertEqual(response.status_code, 404)
        self.assertEqual(ProjectPieceCasting.objects.count(), 0)

    def test_a_singer_cannot_cast_the_programme(self) -> None:
        singer_user = get_user_model().objects.create_user(
            username="boards-singer", email="boardssinger@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=singer_user, role=AppRole.ARTIST)
        self.ada.artist.user = singer_user
        self.ada.artist.save(update_fields=["user"])
        self.client.force_authenticate(user=singer_user)

        response = self._put([
            {"piece": str(self.first.id), "castings": [self._row(self.ada, "S1")]},
        ])

        self.assertEqual(response.status_code, 403)
        self.assertEqual(ProjectPieceCasting.objects.count(), 0)

    def test_a_partial_update_of_a_seat_survives_the_uniqueness_rule(self) -> None:
        """Editing one field of a seat — re-inviting someone who declined, setting
        their line-up place — is a PATCH. DRF derives the seat's uniqueness rule
        from a CONDITIONAL constraint and reads the condition's `is_deleted` out
        of the payload, which no client sends: every such edit died before it
        reached the view until the rule was stated as a filtered queryset."""
        self.bo.status = Participation.Status.DECLINED
        self.bo.save(update_fields=["status"])

        response = self.client.patch(
            f"/api/participations/{self.bo.id}/",
            {"status": Participation.Status.INVITED},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.bo.refresh_from_db()
        self.assertEqual(self.bo.status, Participation.Status.INVITED)

    def test_a_second_live_seat_for_the_same_artist_is_still_refused(self) -> None:
        response = self.client.post(
            "/api/participations/",
            {
                "artist": str(self.ada.artist_id),
                "project": str(self.project.id),
                "status": Participation.Status.INVITED,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            Participation.objects.filter(
                artist=self.ada.artist, project=self.project
            ).count(),
            1,
        )

    def test_the_line_up_seat_is_a_manager_field_on_the_participation(self) -> None:
        """The seat feeds the fill and nothing else — writing it casts nobody."""
        response = self.client.patch(
            f"/api/participations/{self.ada.id}/",
            {"default_voice_line": "S2"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["default_voice_line"], "S2")
        self.ada.refresh_from_db()
        self.assertEqual(self.ada.default_voice_line, "S2")
        self.assertEqual(ProjectPieceCasting.objects.count(), 0)


class AnnouncementQueueTests(APITestCase):
    """On a live project the save and the announcement are separate acts. The write
    lands at once — a singer opening the app always sees current data — while what
    the cast would be *told* waits for the conductor to publish it. That is what
    turns an afternoon of edits into one piece of news, and what makes a typo
    corrected a minute later reach nobody at all."""

    # Patching the task's own `delay` catches both routes: the queue's publication
    # and the events that still go out the moment they happen.
    BULK = "notifications.announcements.send_bulk_notifications_task.delay"
    SINGLE = "notifications.announcements.send_notification_task.delay"
    # 17:00 UTC == 19:00 in Warsaw — a fixed instant keeps display assertions stable.
    WHEN = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)

    def setUp(self) -> None:
        User = get_user_model()
        self.manager_user = User.objects.create_user(
            username="aq-mgr", email="aqmgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager_user, role=AppRole.MANAGER)

        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.ACTIVE,
        )
        self.ada, self.ada_user = self._singer("ada", VoiceType.SOPRANO)
        self.bo, self.bo_user = self._singer("bo", VoiceType.ALTO)
        self.client.force_authenticate(user=self.manager_user)

    def _singer(self, slug: str, voice_type: str, status: str = Participation.Status.CONFIRMED):
        user = get_user_model().objects.create_user(
            username=f"aq-{slug}", email=f"aq-{slug}@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=user, role=AppRole.ARTIST)
        artist = Artist.objects.create(
            user=user, first_name=slug.title(), last_name="Singer",
            email=f"aq-{slug}@test.pl", voice_type=voice_type,
        )
        participation = Participation.objects.create(
            artist=artist, project=self.project, status=status,
        )
        return participation, user

    def _rehearsal(self, **overrides) -> Rehearsal:
        return Rehearsal.objects.create(**{
            "project": self.project, "date_time": self.WHEN,
            "timezone": "Europe/Warsaw", "focus": "Intro", **overrides,
        })

    def _pending(self) -> list:
        from notifications.announcement_queue import AnnouncementQueue

        return AnnouncementQueue.pending_for(self.project)

    def _publish(self):
        """Publish the queue and hand back both dispatch mocks."""
        from notifications.announcement_queue import AnnouncementQueue

        with patch(self.BULK) as bulk, patch(self.SINGLE) as single, \
                self.captureOnCommitCallbacks(execute=True):
            AnnouncementQueue.publish(self.project)
        return bulk, single

    # --- the queue holds, publication releases ---------------------------------

    def test_an_edit_saves_immediately_and_says_nothing(self) -> None:
        from .dtos import ProjectUpdateDTO

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(title="Requiem — wersja druga"),
            )

        bulk.assert_not_called()
        # The database is the truth; the announcement is the courtesy.
        self.project.refresh_from_db()
        self.assertEqual(self.project.title, "Requiem — wersja druga")
        self.assertEqual(len(self._pending()), 1)

    def test_publishing_sends_the_queue_and_consumes_it(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )
        bulk, _ = self._publish()

        bulk.assert_called_once()
        kwargs = bulk.call_args.kwargs
        self.assertEqual(kwargs["notification_type"], NotificationType.PROJECT_UPDATED)
        self.assertEqual(
            kwargs["metadata"]["changes"],
            [{"field": "title", "old": "Requiem", "new": "Requiem II"}],
        )
        # Consumed exactly once — a second publication has nothing left to send.
        self.assertEqual(self._pending(), [])
        bulk_again, _ = self._publish()
        bulk_again.assert_not_called()

    def test_a_change_made_and_reverted_reaches_nobody(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Reqiuem"),
        )
        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem"),
        )
        bulk, _ = self._publish()

        # The typo and its fix cancel out. Shipping them would spend the cast's
        # attention on the conductor correcting himself.
        bulk.assert_not_called()
        self.assertEqual(self._pending(), [])

    def test_a_reverted_reschedule_takes_its_alarm_with_it(self) -> None:
        from .dtos import RehearsalUpdateDTO

        rehearsal = self._rehearsal()
        moved = self.WHEN + timedelta(minutes=30)
        RehearsalOperationsService.update_rehearsal(
            rehearsal, RehearsalUpdateDTO(date_time=moved, focus="Lacrimosa"),
        )
        RehearsalOperationsService.update_rehearsal(
            rehearsal, RehearsalUpdateDTO(date_time=self.WHEN),
        )
        bulk, _ = self._publish()

        # The rehearsal never moved, so what is left is a focus change — and with
        # the time row gone, so is the urgency it carried.
        bulk.assert_called_once()
        kwargs = bulk.call_args.kwargs
        self.assertEqual(kwargs["level"], NotificationLevel.WARNING)
        self.assertEqual(
            [c["field"] for c in kwargs["metadata"]["changes"]], ["focus"],
        )

    def test_a_move_that_stands_keeps_the_alarm(self) -> None:
        from .dtos import RehearsalUpdateDTO

        rehearsal = self._rehearsal()
        RehearsalOperationsService.update_rehearsal(
            rehearsal, RehearsalUpdateDTO(date_time=self.WHEN + timedelta(minutes=30)),
        )
        bulk, _ = self._publish()

        bulk.assert_called_once()
        self.assertEqual(bulk.call_args.kwargs["level"], NotificationLevel.URGENT)

    def test_a_label_only_change_survives_collapsing(self) -> None:
        from .dtos import ProjectUpdateDTO

        # The run sheet carries no old/new by design, so it must not be mistaken
        # for a value that ended where it started.
        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(run_sheet=[{"time": "18:00", "label": "Zbiórka"}]),
        )
        bulk, _ = self._publish()

        bulk.assert_called_once()
        self.assertEqual(
            [c["field"] for c in bulk.call_args.kwargs["metadata"]["changes"]],
            ["run_sheet"],
        )

    def test_a_rehearsal_scheduled_then_moved_is_announced_once_at_its_final_time(self) -> None:
        from .dtos import RehearsalCreateDTO, RehearsalUpdateDTO

        rehearsal = RehearsalOperationsService.schedule_rehearsal(
            RehearsalCreateDTO(
                project_id=self.project.id, date_time=self.WHEN,
                timezone="Europe/Warsaw", focus="Intro",
            )
        )
        RehearsalOperationsService.update_rehearsal(
            rehearsal, RehearsalUpdateDTO(date_time=self.WHEN + timedelta(hours=1)),
        )
        bulk, _ = self._publish()

        # One new rehearsal, at the time it will actually happen — never an
        # invitation to 19:00 followed by a correction to 20:00.
        bulk.assert_called_once()
        kwargs = bulk.call_args.kwargs
        self.assertEqual(kwargs["notification_type"], NotificationType.REHEARSAL_SCHEDULED)
        self.assertEqual(kwargs["metadata"]["starts_at_display"], "19.06.2026, 20:00")
        self.assertNotIn("changes", kwargs["metadata"])
        # The calendar attachment travels in the same payload — a stale one would
        # put the wrong hour into people's calendars, which no later correction
        # reliably undoes.
        self.assertEqual(
            kwargs["metadata"]["ics"]["start"], "2026-06-19T18:00:00+00:00"
        )

    def test_a_rehearsal_cancelled_before_it_was_announced_is_silent(self) -> None:
        from .dtos import RehearsalCreateDTO

        rehearsal = RehearsalOperationsService.schedule_rehearsal(
            RehearsalCreateDTO(
                project_id=self.project.id, date_time=self.WHEN,
                timezone="Europe/Warsaw", focus="Intro",
            )
        )
        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            RehearsalOperationsService.delete_rehearsal(rehearsal)

        # Nobody was told it existed, so nobody is told it is off — and nothing is
        # left in the queue to announce about a rehearsal that never was.
        bulk.assert_not_called()
        self.assertEqual(self._pending(), [])

    def test_cancelling_an_announced_rehearsal_still_reaches_everyone_at_once(self) -> None:
        from .dtos import RehearsalUpdateDTO

        rehearsal = self._rehearsal()
        RehearsalOperationsService.update_rehearsal(
            rehearsal, RehearsalUpdateDTO(focus="Lacrimosa"),
        )
        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            RehearsalOperationsService.delete_rehearsal(rehearsal)

        # The alarm never waits for review, and it supersedes the edits made to the
        # rehearsal it cancels.
        bulk.assert_called_once()
        self.assertEqual(
            bulk.call_args.kwargs["notification_type"], NotificationType.REHEARSAL_CANCELLED
        )
        self.assertEqual(self._pending(), [])

    def test_cancelling_the_project_flushes_everything_pending(self) -> None:
        from .dtos import ProjectUpdateDTO, RehearsalUpdateDTO

        RehearsalOperationsService.update_rehearsal(
            self._rehearsal(), RehearsalUpdateDTO(focus="Lacrimosa"),
        )
        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )
        self.assertTrue(self._pending())

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.update_project(
                self.project, ProjectUpdateDTO(status=Project.Status.CANCELLED),
            )

        bulk.assert_called_once()
        self.assertEqual(
            bulk.call_args.kwargs["notification_type"], NotificationType.PROJECT_CANCELLED
        )
        # Nothing held back about a concert that is off is worth publishing after it.
        self.assertEqual(self._pending(), [])

    def test_leaving_the_cast_waits_for_the_conductor_and_drops_their_queue(self) -> None:
        from archive.models import Composer, Piece

        composer = Composer.objects.create(first_name="Gabriel", last_name="Fauré")
        piece = Piece.objects.create(title="Pie Jesu", composer=composer)
        CastingAndCrewService.assign_piece_casting(
            {"participation": self.ada, "piece": piece, "voice_line": "S1"}
        )
        self.assertEqual(len(self._pending()), 1)

        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.delete_participation(self.ada)

        # "You're off the roster" is the one announcement that cannot be taken
        # back, so it waits for the conductor like every other edit.
        single.assert_not_called()
        # Their pending part goes: it would arrive as news about a project they can
        # no longer open. The removal itself is what is left to say.
        pending = self._pending()
        self.assertEqual(len(pending), 1)
        self.assertEqual(pending[0].subject_type, "PARTICIPATION")

        _, published = self._publish()
        published.assert_called_once()
        kwargs = published.call_args.kwargs
        self.assertEqual(kwargs["recipient_id"], str(self.ada_user.id))
        self.assertEqual(kwargs["metadata"]["event"], "removed")

    def test_a_removal_undone_before_publication_is_never_told(self) -> None:
        ProjectManagementService.delete_participation(self.ada)
        self.assertEqual(len(self._pending()), 1)

        with patch(self.SINGLE) as invitation, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.create_or_restore_participation({
                "artist": self.ada.artist,
                "project": self.project,
                "status": Participation.Status.INVITED,
            })

        # The whole point of holding it: a mis-click put back a minute later leaves
        # no trace. They are re-invited — which is honest, since the restore did
        # reset them to INVITED — but never told they had left.
        self.assertEqual(self._pending(), [])
        self.assertEqual(
            invitation.call_args.kwargs["notification_type"],
            NotificationType.PROJECT_INVITATION,
        )

    def test_a_removal_is_never_a_bullet_in_a_briefing(self) -> None:
        from .dtos import ProjectUpdateDTO

        # Give the rest of the cast something to hear, so the queue holds both a
        # broadcast and one person's removal.
        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II", dress_code_male="Frak"),
        )
        ProjectManagementService.delete_participation(self.ada)

        bulk, single = self._publish()

        # Being taken off a cast is a message about leaving, not a line under
        # "what's new in Requiem" — a project the reader can no longer open.
        removals = [
            call for call in single.call_args_list
            if call.kwargs["metadata"].get("event") == "removed"
        ]
        self.assertEqual(len(removals), 1)
        self.assertEqual(removals[0].kwargs["recipient_id"], str(self.ada_user.id))
        # And she is out of the audience for the rest of it.
        self.assertNotIn(str(self.ada_user.id), bulk.call_args.kwargs["recipient_ids"])

    # --- who hears it, decided at publication ----------------------------------

    def test_someone_who_confirms_after_the_edit_is_still_reached(self) -> None:
        from .dtos import ProjectUpdateDTO

        late, late_user = self._singer("cyd", VoiceType.TENOR, Participation.Status.INVITED)
        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )
        late.status = Participation.Status.CONFIRMED
        late.save(update_fields=["status"])

        bulk, _ = self._publish()

        self.assertIn(str(late_user.id), bulk.call_args.kwargs["recipient_ids"])

    def test_a_singer_still_deciding_hears_what_changed_since_the_invitation(self) -> None:
        from .dtos import ProjectUpdateDTO

        _undecided, undecided_user = self._singer(
            "dee", VoiceType.BASS, Participation.Status.INVITED
        )
        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )
        bulk, _ = self._publish()

        # They are weighing the invitation; a project that has moved since is
        # exactly what that decision rests on.
        self.assertIn(str(undecided_user.id), bulk.call_args.kwargs["recipient_ids"])

    def test_someone_who_declined_hears_nothing_more(self) -> None:
        from .dtos import ProjectUpdateDTO

        _gone, gone_user = self._singer("eve", VoiceType.TENOR, Participation.Status.DECLINED)
        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )
        bulk, _ = self._publish()

        self.assertNotIn(str(gone_user.id), bulk.call_args.kwargs["recipient_ids"])

    def test_a_sectional_change_reaches_only_the_singers_called_to_it(self) -> None:
        from .dtos import RehearsalUpdateDTO

        rehearsal = self._rehearsal()
        rehearsal.invited_participations.set([self.ada])
        RehearsalOperationsService.update_rehearsal(
            rehearsal, RehearsalUpdateDTO(focus="Soprany"),
        )
        bulk, _ = self._publish()

        self.assertEqual(
            bulk.call_args.kwargs["recipient_ids"], [str(self.ada_user.id)]
        )

    def test_each_singer_hears_only_about_their_own_part(self) -> None:
        from archive.models import Composer, Piece

        composer = Composer.objects.create(first_name="Gabriel", last_name="Fauré")
        piece = Piece.objects.create(title="Pie Jesu", composer=composer)
        for participation, line in ((self.ada, "S1"), (self.bo, "A1")):
            CastingAndCrewService.assign_piece_casting(
                {"participation": participation, "piece": piece, "voice_line": line}
            )
        _, single = self._publish()

        by_recipient = {
            call.kwargs["recipient_id"]: call.kwargs for call in single.call_args_list
        }
        self.assertEqual(
            set(by_recipient), {str(self.ada_user.id), str(self.bo_user.id)}
        )
        self.assertEqual(by_recipient[str(self.ada_user.id)]["metadata"]["voice_line"], "S1")

    def test_a_seat_given_and_taken_back_before_publication_is_silent(self) -> None:
        from archive.models import Composer, Piece

        composer = Composer.objects.create(first_name="Gabriel", last_name="Fauré")
        piece = Piece.objects.create(title="Pie Jesu", composer=composer)
        casting = CastingAndCrewService.assign_piece_casting(
            {"participation": self.ada, "piece": piece, "voice_line": "S1"}
        )
        CastingAndCrewService.delete_piece_casting(casting)

        _, single = self._publish()

        # She was never told she had the part, so she is not told she lost it.
        single.assert_not_called()

    # --- the conductor's door --------------------------------------------------

    def test_preview_reports_what_would_go_out_without_sending_it(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II", description="nowy opis"),
        )
        with patch(self.BULK) as bulk:
            response = self.client.get(f"/api/projects/{self.project.id}/announcements/")

        self.assertEqual(response.status_code, 200)
        bulk.assert_not_called()
        self.assertEqual(response.data["change_count"], 1)
        self.assertEqual(response.data["recipient_count"], 2)
        line = response.data["changes"][0]
        # The description is not surfaceable, so it never became a row at all.
        self.assertEqual(line["field"], "title")
        self.assertEqual([c["field"] for c in line["metadata"]["changes"]], ["title"])
        # The line carries the payload its emitter built, so the review sheet renders
        # it from the same facts the artist's own message will.
        self.assertEqual(line["metadata"]["project_name"], "Requiem II")
        self.assertEqual(line["recipient_count"], 2)

    def test_the_queue_can_be_published_from_its_endpoint(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )
        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(f"/api/projects/{self.project.id}/announcements/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["announcements"], 1)
        bulk.assert_called_once()
        self.assertEqual(self._pending(), [])

    def test_the_queue_can_be_abandoned_without_telling_anyone(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )
        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            response = self.client.delete(f"/api/projects/{self.project.id}/announcements/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["discarded"], 1)
        bulk.assert_not_called()
        self.assertEqual(self._pending(), [])
        # The edit itself stands — only its announcement was dropped.
        self.project.refresh_from_db()
        self.assertEqual(self.project.title, "Requiem II")

    def test_a_singer_cannot_read_or_publish_the_queue(self) -> None:
        self.client.force_authenticate(user=self.ada_user)
        url = f"/api/projects/{self.project.id}/announcements/"

        self.assertEqual(self.client.get(url).status_code, 403)
        self.assertEqual(self.client.post(url).status_code, 403)

    # --- publication is one-way ------------------------------------------------

    def test_a_live_project_cannot_be_turned_back_into_a_draft(self) -> None:
        response = self.client.patch(
            f"/api/projects/{self.project.id}/",
            {"status": Project.Status.DRAFT},
            format="json",
        )

        # The cast has read the invitation; re-drafting would silence a concert
        # they are already preparing and strand whatever is queued about it.
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error_code"], "project_cannot_unpublish")
        self.project.refresh_from_db()
        self.assertEqual(self.project.status, Project.Status.ACTIVE)


class AnnouncementReviewTests(APITestCase):
    """The conductor's surface over the queue: what the review sheet is shown, and
    what happens to a line they untick.

    Holding is not discarding. An unticked line stays pending and turns up next
    time — which is what lets the sheet get away with a single per-line control,
    since publishing the rest leaves exactly the held rows behind for one explicit
    discard to drop."""

    BULK = "notifications.announcements.send_bulk_notifications_task.delay"
    SINGLE = "notifications.announcements.send_notification_task.delay"
    WHEN = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)

    def setUp(self) -> None:
        User = get_user_model()
        self.manager_user = User.objects.create_user(
            username="ar-mgr", email="armgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager_user, role=AppRole.MANAGER)

        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.ACTIVE,
        )
        self.ada, self.ada_user = self._singer("ada")
        self.bo, self.bo_user = self._singer("bo")
        self.client.force_authenticate(user=self.manager_user)
        self.url = f"/api/projects/{self.project.id}/announcements/"

    def _singer(self, slug: str):
        user = get_user_model().objects.create_user(
            username=f"ar-{slug}", email=f"ar-{slug}@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=user, role=AppRole.ARTIST)
        artist = Artist.objects.create(
            user=user, first_name=slug.title(), last_name="Singer",
            email=f"ar-{slug}@test.pl", voice_type=VoiceType.SOPRANO,
        )
        participation = Participation.objects.create(
            artist=artist, project=self.project,
            status=Participation.Status.CONFIRMED,
        )
        return participation, user

    def _pending(self) -> list:
        from notifications.announcement_queue import AnnouncementQueue

        return AnnouncementQueue.pending_for(self.project)

    def _preview(self, **params) -> dict:
        response = self.client.get(self.url, params)
        self.assertEqual(response.status_code, 200)
        return response.data

    # --- the sheet's lines -----------------------------------------------------

    def test_a_project_diff_is_offered_one_field_at_a_time(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project,
            ProjectUpdateDTO(title="Requiem II", dress_code_male="Frak"),
        )
        data = self._preview()

        # A venue and a dress code have nothing to do with each other, so the sheet
        # can send one and hold the other.
        self.assertEqual(data["change_count"], 2)
        self.assertEqual(
            sorted(line["field"] for line in data["changes"]),
            ["dress_code", "title"],
        )
        # Each line carries only its own diff, so it renders as one fact.
        for line in data["changes"]:
            self.assertEqual(
                [c["field"] for c in line["metadata"]["changes"]], [line["field"]],
            )

    def test_a_rehearsals_whole_diff_stays_one_line(self) -> None:
        from .dtos import RehearsalUpdateDTO

        rehearsal = Rehearsal.objects.create(
            project=self.project, date_time=self.WHEN, timezone="Europe/Warsaw",
            focus="Intro",
        )
        from notifications.announcement_queue import AnnouncementQueue
        AnnouncementQueue.discard(self.project)

        RehearsalOperationsService.update_rehearsal(
            rehearsal,
            RehearsalUpdateDTO(
                date_time=self.WHEN + timedelta(hours=1), focus="Lacrimosa",
            ),
        )
        data = self._preview()

        # "It moved, and the focus moved with it" is one fact about one evening —
        # splitting it would offer the conductor half an announcement.
        self.assertEqual(data["change_count"], 1)
        line = data["changes"][0]
        self.assertEqual(line["field"], "")
        self.assertEqual(
            sorted(c["field"] for c in line["metadata"]["changes"]),
            ["date_time", "focus"],
        )
        # The move earns the alarm, and the line has to show it.
        self.assertEqual(line["level"], NotificationLevel.URGENT)

    def test_the_alarm_is_shown_per_line_not_per_announcement(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project,
            ProjectUpdateDTO(call_time=self.WHEN, title="Requiem II"),
        )
        levels = {
            line["field"]: line["level"] for line in self._preview()["changes"]
        }

        # Holding the call time visibly calms the rest of the diff, which it could
        # not do if every line wore the announcement's loudest level.
        self.assertEqual(levels["call_time"], NotificationLevel.URGENT)
        self.assertEqual(levels["title"], NotificationLevel.WARNING)

    def test_a_pending_cast_removal_is_named_and_flagged(self) -> None:
        ProjectManagementService.delete_participation(self.bo)
        data = self._preview()

        # Discard must be able to warn about this one by name: dropping the queue
        # would leave her removed and never told.
        self.assertTrue(data["has_cast_removal"])
        line = next(
            item for item in data["changes"] if item["subject_type"] == "PARTICIPATION"
        )
        self.assertEqual(line["recipient_name"], "Bo Singer")
        self.assertEqual(line["kind"], "REMOVED")

    def test_the_preview_says_who_receives_which_lines(self) -> None:
        from archive.models import Piece

        from .dtos import ProjectUpdateDTO

        piece = Piece.objects.create(title="Lacrimosa")
        CastingAndCrewService.assign_piece_casting(
            {"participation": self.ada, "piece": piece, "voice_line": "S1"}
        )
        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )
        data = self._preview()

        by_recipient = {row["name"]: row for row in data["recipients"]}
        # Ada has her part and the title change, so the fold earns its keep for her;
        # Bo has only the title change and gets that change's own message.
        self.assertEqual(len(by_recipient["Ada Singer"]["change_ids"]), 2)
        self.assertTrue(by_recipient["Ada Singer"]["is_briefing"])
        self.assertEqual(len(by_recipient["Bo Singer"]["change_ids"]), 1)
        self.assertFalse(by_recipient["Bo Singer"]["is_briefing"])
        self.assertEqual(data["message_count"], 2)

    def test_the_preview_reflects_a_note_before_it_is_written(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )

        # A note does not add messages — two people are written to either way. What
        # it changes is what arrives: each of them now reads a briefing addressed to
        # them rather than a bare field diff. The sheet has to show that the moment
        # the conductor starts typing, which is why the flag travels without the text.
        plain, noted = self._preview(), self._preview(with_note=1)
        self.assertEqual((plain["message_count"], plain["briefing_count"]), (2, 0))
        self.assertEqual((noted["message_count"], noted["briefing_count"]), (2, 2))

    # --- holding a line back ---------------------------------------------------

    def test_an_unticked_line_is_left_pending_rather_than_sent(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project,
            ProjectUpdateDTO(title="Requiem II", dress_code_male="Frak"),
        )
        held = next(
            line for line in self._preview()["changes"] if line["field"] == "dress_code"
        )

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                self.url, {"exclude": held["row_ids"]}, format="json",
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["held"], 1)
        # Only the title change went out.
        self.assertEqual(
            [c["field"] for c in bulk.call_args.kwargs["metadata"]["changes"]],
            ["title"],
        )
        # The dress code is still waiting, not discarded — the conductor said "not
        # yet", and the next review has to show it again.
        remaining = self._pending()
        self.assertEqual([row.change_field for row in remaining], ["dress_code"])
        self.assertEqual(self._preview()["change_count"], 1)

    def test_the_preview_counts_the_selection_but_still_shows_what_is_held(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project,
            ProjectUpdateDTO(title="Requiem II", dress_code_male="Frak"),
        )
        rows = self._preview()["changes"]
        held = next(line for line in rows if line["field"] == "dress_code")

        data = self._preview(exclude=",".join(held["row_ids"]))

        # Both lines are listed — the conductor has to see what they are holding —
        # while the counts describe only what would actually leave.
        self.assertEqual(data["change_count"], 2)
        self.assertEqual(
            {line["field"]: line["is_held"] for line in data["changes"]},
            {"title": False, "dress_code": True},
        )
        # One surviving change, written to both singers.
        self.assertEqual(data["message_count"], 2)

    def test_holding_a_creation_holds_everything_about_it(self) -> None:
        from .dtos import RehearsalCreateDTO, RehearsalUpdateDTO

        rehearsal = RehearsalOperationsService.schedule_rehearsal(
            RehearsalCreateDTO(
                project_id=self.project.id, date_time=self.WHEN,
                timezone="Europe/Warsaw", focus="Intro",
            )
        )
        RehearsalOperationsService.update_rehearsal(
            rehearsal, RehearsalUpdateDTO(date_time=self.WHEN + timedelta(hours=1)),
        )
        creation = next(
            row for row in self._pending() if row.kind == "CREATED"
        )

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                self.url, {"exclude": [str(creation.id)]}, format="json",
            )

        # Sending the move on its own would announce a change to a rehearsal the
        # cast has never been told exists. The sheet cannot express this selection,
        # but the endpoint accepts row ids from a client and must refuse the hole.
        bulk.assert_not_called()
        self.assertEqual(response.data["messages"], 0)
        self.assertEqual(len(self._pending()), 2)

    def test_publishing_the_rest_leaves_the_held_rows_for_one_discard(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project,
            ProjectUpdateDTO(title="Requiem II", dress_code_male="Frak"),
        )
        held = next(
            line for line in self._preview()["changes"] if line["field"] == "dress_code"
        )
        with patch(self.BULK), self.captureOnCommitCallbacks(execute=True):
            self.client.post(self.url, {"exclude": held["row_ids"]}, format="json")

        with patch(self.BULK) as bulk, self.captureOnCommitCallbacks(execute=True):
            response = self.client.delete(self.url)

        # This is why one per-line control is enough: what is left after publishing
        # is exactly what the conductor never wanted to announce.
        self.assertEqual(response.data["discarded"], 1)
        bulk.assert_not_called()
        self.assertEqual(self._pending(), [])
        self.project.refresh_from_db()
        self.assertEqual(self.project.dress_code_male, "Frak")

    # --- the dashboard badge ---------------------------------------------------

    def test_a_waiting_queue_is_visible_from_the_project_list(self) -> None:
        from .dtos import ProjectUpdateDTO

        response = self.client.get(f"/api/projects/{self.project.id}/")
        self.assertFalse(response.data["has_unannounced_changes"])

        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )
        response = self.client.get(f"/api/projects/{self.project.id}/")
        self.assertTrue(response.data["has_unannounced_changes"])

        # It is the conductor's business, not the cast's: the app already shows the
        # singer the new venue, and a "not official yet" badge would only teach them
        # to distrust it.
        self.client.force_authenticate(user=self.ada_user)
        response = self.client.get(f"/api/projects/{self.project.id}/")
        self.assertFalse(response.data["has_unannounced_changes"])


class ProjectBriefingTests(APITestCase):
    """Collapsing answers "what changed"; the briefing answers "how many envelopes
    leave". Five rehearsals across twelve singers is sixty e-mails if each change
    travels on its own, and twelve if each *person* does — that second number is
    the whole point of the queue, and this is where it is bought.

    A singer with a single piece of news is deliberately left out of the fold:
    "Rehearsal moved — Friday at 19:00" names what happened far better than a
    briefing wrapping one line."""

    BULK = "notifications.announcements.send_bulk_notifications_task.delay"
    SINGLE = "notifications.announcements.send_notification_task.delay"
    WHEN = datetime(2026, 6, 19, 17, 0, tzinfo=UTC)

    def setUp(self) -> None:
        from archive.models import Composer, Piece

        User = get_user_model()
        self.manager_user = User.objects.create_user(
            username="br-mgr", email="brmgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager_user, role=AppRole.MANAGER)

        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.ACTIVE,
        )
        self.ada, self.ada_user = self._singer("ada", VoiceType.SOPRANO)
        self.bo, self.bo_user = self._singer("bo", VoiceType.ALTO)
        self.piece = Piece.objects.create(
            title="Pie Jesu",
            composer=Composer.objects.create(first_name="Gabriel", last_name="Fauré"),
        )
        self.client.force_authenticate(user=self.manager_user)

    def _singer(self, slug: str, voice_type: str):
        user = get_user_model().objects.create_user(
            username=f"br-{slug}", email=f"br-{slug}@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=user, role=AppRole.ARTIST)
        artist = Artist.objects.create(
            user=user, first_name=slug.title(), last_name="Singer",
            email=f"br-{slug}@test.pl", voice_type=voice_type,
        )
        participation = Participation.objects.create(
            artist=artist, project=self.project, status=Participation.Status.CONFIRMED,
        )
        return participation, user

    def _rehearsal(self, **overrides) -> Rehearsal:
        from .dtos import RehearsalCreateDTO

        return RehearsalOperationsService.schedule_rehearsal(RehearsalCreateDTO(**{
            "project_id": self.project.id, "date_time": self.WHEN,
            "timezone": "Europe/Warsaw", "focus": "Intro", **overrides,
        }))

    def _publish(self, **kwargs):
        from notifications.announcement_queue import AnnouncementQueue

        with patch(self.BULK) as bulk, patch(self.SINGLE) as single, \
                self.captureOnCommitCallbacks(execute=True):
            result = AnnouncementQueue.publish(self.project, **kwargs)
        return bulk, single, result

    @staticmethod
    def _briefings(single) -> dict:
        return {
            call.kwargs["recipient_id"]: call.kwargs
            for call in single.call_args_list
            if call.kwargs["notification_type"] == NotificationType.PROJECT_BRIEFING
        }

    # --- the headline arithmetic ------------------------------------------------

    def test_a_schedule_full_of_rehearsals_is_one_message_per_singer(self) -> None:
        for hour in range(5):
            self._rehearsal(date_time=self.WHEN + timedelta(days=hour))

        bulk, single, result = self._publish()

        # Five pieces of news, two singers: two messages, not ten. Nothing goes out
        # per change any more, so the bulk path is not used at all.
        bulk.assert_not_called()
        briefings = self._briefings(single)
        self.assertEqual(
            set(briefings), {str(self.ada_user.id), str(self.bo_user.id)}
        )
        self.assertEqual(result["messages"], 2)
        self.assertEqual(result["announcements"], 5)
        self.assertEqual(len(briefings[str(self.ada_user.id)]["metadata"]["items"]), 5)

    def test_a_lone_change_still_arrives_as_itself(self) -> None:
        from .dtos import RehearsalUpdateDTO

        rehearsal = self._rehearsal()
        self._publish()
        RehearsalOperationsService.update_rehearsal(
            rehearsal, RehearsalUpdateDTO(focus="Lacrimosa"),
        )

        bulk, single, result = self._publish()

        # One thing happened, so it is announced as that thing — "Rehearsal moved"
        # says more than a briefing wrapping a single line ever could.
        self._briefings(single)
        self.assertEqual(self._briefings(single), {})
        bulk.assert_called_once()
        self.assertEqual(
            bulk.call_args.kwargs["notification_type"], NotificationType.REHEARSAL_UPDATED
        )
        # One announcement, one dispatch — and two messages, because two people are
        # written to. Envelopes are what the conductor is promising when they press
        # send, so that is what this number counts.
        self.assertEqual(result["messages"], 2)

    # --- what each person's copy contains ---------------------------------------

    def test_a_briefing_carries_the_readers_own_part_and_nobody_elses(self) -> None:
        from .dtos import ProjectUpdateDTO

        for participation, line in ((self.ada, "S1"), (self.bo, "A1")):
            CastingAndCrewService.assign_piece_casting(
                {"participation": participation, "piece": self.piece, "voice_line": line}
            )
        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )

        _bulk, single, _result = self._publish()
        briefings = self._briefings(single)

        for user, line in ((self.ada_user, "S1"), (self.bo_user, "A1")):
            items = briefings[str(user.id)]["metadata"]["items"]
            castings = [i for i in items if i["subject_type"] == "CASTING"]
            self.assertEqual(len(castings), 1)
            self.assertEqual(castings[0]["metadata"]["voice_line"], line)
            # The shared change is in both copies; the personal one is in neither
            # of the other's.
            self.assertTrue(any(i["subject_type"] == "PROJECT" for i in items))

    def test_a_briefing_is_as_loud_as_the_loudest_thing_in_it(self) -> None:
        from .dtos import RehearsalUpdateDTO

        rehearsal = self._rehearsal()
        self._publish()
        CastingAndCrewService.assign_piece_casting(
            {"participation": self.ada, "piece": self.piece, "voice_line": "S1"}
        )
        RehearsalOperationsService.update_rehearsal(
            rehearsal, RehearsalUpdateDTO(date_time=self.WHEN + timedelta(hours=1)),
        )

        _bulk, single, _result = self._publish()
        briefing = self._briefings(single)[str(self.ada_user.id)]

        # A briefing containing a reschedule is an alarm, however calm the rest of
        # it reads — otherwise batching would be a way of muting one.
        self.assertEqual(briefing["level"], NotificationLevel.URGENT)

    def test_every_rehearsal_in_a_briefing_travels_in_one_calendar(self) -> None:
        for day in range(3):
            self._rehearsal(date_time=self.WHEN + timedelta(days=day))

        _bulk, single, _result = self._publish()
        metadata = self._briefings(single)[str(self.ada_user.id)]["metadata"]

        # Three attachments would read as three pieces of news, which is precisely
        # what the fold exists to prevent.
        self.assertEqual(len(metadata["ics"]), 3)
        self.assertTrue(all("ics" not in item["metadata"] for item in metadata["items"]))

    # --- the conductor's own words ----------------------------------------------

    def test_a_note_folds_even_a_single_change(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )

        bulk, single, result = self._publish(note="Prosimy o punktualność.")

        # A note is addressed to the reader rather than describing a field, so it
        # needs the surface a briefing gives it.
        bulk.assert_not_called()
        briefings = self._briefings(single)
        self.assertEqual(result["briefings"], 2)
        self.assertEqual(
            briefings[str(self.ada_user.id)]["metadata"]["note"],
            "Prosimy o punktualność.",
        )

    def test_the_preview_counts_messages_not_just_changes(self) -> None:
        for day in range(4):
            self._rehearsal(date_time=self.WHEN + timedelta(days=day))

        response = self.client.get(f"/api/projects/{self.project.id}/announcements/")

        # Four things changed; two people hear about them. The second number is the
        # one that belongs on a confirm button.
        self.assertEqual(response.data["change_count"], 4)
        self.assertEqual(response.data["message_count"], 2)
        self.assertEqual(response.data["briefing_count"], 2)

    def test_the_endpoint_carries_the_note_through(self) -> None:
        from .dtos import ProjectUpdateDTO

        ProjectManagementService.update_project(
            self.project, ProjectUpdateDTO(title="Requiem II"),
        )
        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                f"/api/projects/{self.project.id}/announcements/",
                {"note": "Zmiana sali na stałe."}, format="json",
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["briefings"], 2)
        self.assertEqual(
            self._briefings(single)[str(self.bo_user.id)]["metadata"]["note"],
            "Zmiana sali na stałe.",
        )


class ProjectPublicationTests(APITestCase):
    """Publication is the one message a singer gets before deciding, so it has to
    carry the whole cost of saying yes — the rehearsals they are called to and the
    part they would be singing, not just a concert date. It runs through its own
    endpoint because it has a side effect the conductor must see first."""

    SINGLE = "notifications.announcements.send_notification_task.delay"

    def setUp(self) -> None:
        from archive.models import Composer, Piece
        from logistics.models import Location

        User = get_user_model()
        self.manager_user = User.objects.create_user(
            username="pub-mgr", email="pubmgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager_user, role=AppRole.MANAGER)

        self.singer_user = User.objects.create_user(
            username="pub-singer", email="pubsinger@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.singer_user, role=AppRole.ARTIST)
        self.singer = Artist.objects.create(
            user=self.singer_user, first_name="Ada", last_name="Lorenz",
            email="pubsinger@test.pl", voice_type=VoiceType.SOPRANO,
        )
        # No linked account: reachable in the roster, unreachable by notification.
        self.offline = Artist.objects.create(
            first_name="Bez", last_name="Konta", email="offline@test.pl",
            voice_type=VoiceType.ALTO,
        )

        self.venue = Location.objects.create(name="Bazylika św. Krzyża")
        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=30),
            call_time=timezone.now() + timedelta(days=30, hours=-2),
            status=Project.Status.DRAFT, location=self.venue,
            dress_code_male="Frak",
        )

        composer = Composer.objects.create(first_name="Gabriel", last_name="Fauré")
        self.piece = Piece.objects.create(title="Pie Jesu", composer=composer)
        ProgramItem.objects.create(project=self.project, piece=self.piece, order=1)

        self.participation = Participation.objects.create(
            artist=self.singer, project=self.project,
            status=Participation.Status.INVITED,
        )
        ProjectPieceCasting.objects.create(
            participation=self.participation, piece=self.piece, voice_line="S2",
        )
        self.shared_rehearsal = Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=10),
            location=self.venue, focus="Lacrimosa",
        )

    def _publish(self):
        self.client.force_authenticate(user=self.manager_user)
        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(f"/api/projects/{self.project.id}/publish/")
        return response, single

    def test_preview_reports_recipients_without_sending_anything(self) -> None:
        self.client.force_authenticate(user=self.manager_user)
        with patch(self.SINGLE) as single:
            response = self.client.get(f"/api/projects/{self.project.id}/publish/")

        single.assert_not_called()
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["is_publishable"])
        self.assertEqual(response.data["recipient_count"], 1)
        self.assertEqual(len(response.data["recipients"]), 1)
        self.project.refresh_from_db()
        self.assertEqual(self.project.status, Project.Status.DRAFT)

    def test_preview_names_the_gaps_without_blocking(self) -> None:
        bare = Project.objects.create(
            title="Nagi szkic", date_time=timezone.now() + timedelta(days=5),
            status=Project.Status.DRAFT,
        )
        self.client.force_authenticate(user=self.manager_user)
        response = self.client.get(f"/api/projects/{bare.id}/publish/")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["is_publishable"])
        self.assertEqual(
            set(response.data["warnings"]),
            {"no_cast", "no_rehearsals", "no_program", "no_location"},
        )

    def test_preview_flags_artists_no_message_can_reach(self) -> None:
        Participation.objects.create(
            artist=self.offline, project=self.project,
            status=Participation.Status.INVITED,
        )
        self.client.force_authenticate(user=self.manager_user)
        response = self.client.get(f"/api/projects/{self.project.id}/publish/")

        self.assertIn("unreachable_artists", response.data["warnings"])
        # Two people on the list, one of whom will never receive it.
        self.assertEqual(len(response.data["recipients"]), 2)
        self.assertEqual(response.data["recipient_count"], 1)

    def test_publishing_takes_the_project_live_and_invites_the_cast(self) -> None:
        response, single = self._publish()

        self.assertEqual(response.status_code, 200)
        self.project.refresh_from_db()
        self.assertEqual(self.project.status, Project.Status.ACTIVE)
        single.assert_called_once()
        self.assertEqual(
            single.call_args.kwargs["notification_type"],
            NotificationType.PROJECT_INVITATION,
        )

    def test_the_invitation_states_the_cost_of_saying_yes(self) -> None:
        _, single = self._publish()
        metadata = single.call_args.kwargs["metadata"]

        # The rehearsal they are called to, the part they would sing, the
        # programme — the facts the decision actually turns on.
        self.assertEqual(len(metadata["rehearsals"]), 1)
        self.assertEqual(
            metadata["rehearsals"][0]["rehearsal_id"], str(self.shared_rehearsal.id)
        )
        self.assertEqual(metadata["voice_lines"], ["S2"])
        self.assertEqual(metadata["program"], ["Pie Jesu"])
        self.assertEqual(metadata["location"], "Bazylika św. Krzyża")
        self.assertEqual(metadata["dress_code"], "Frak")
        self.assertTrue(metadata["call_time_at"])

    def test_a_sectional_reaches_only_the_singers_called_to_it(self) -> None:
        other_user = get_user_model().objects.create_user(
            username="pub-other", email="pubother@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=other_user, role=AppRole.ARTIST)
        other_artist = Artist.objects.create(
            user=other_user, first_name="Bo", last_name="Tenor",
            email="pubother@test.pl", voice_type=VoiceType.TENOR,
        )
        other = Participation.objects.create(
            artist=other_artist, project=self.project,
            status=Participation.Status.INVITED,
        )
        sectional = Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=12),
        )
        sectional.invited_participations.set([self.participation])

        _, single = self._publish()

        by_recipient = {
            call.kwargs["recipient_id"]: call.kwargs["metadata"]
            for call in single.call_args_list
        }
        called = {
            entry["rehearsal_id"]
            for entry in by_recipient[str(self.singer_user.id)]["rehearsals"]
        }
        not_called = {
            entry["rehearsal_id"]
            for entry in by_recipient[str(other_user.id)]["rehearsals"]
        }
        self.assertEqual(called, {str(self.shared_rehearsal.id), str(sectional.id)})
        self.assertEqual(not_called, {str(self.shared_rehearsal.id)})
        self.assertEqual(other.status, Participation.Status.INVITED)

    def test_publishing_twice_is_refused(self) -> None:
        self._publish()
        self.client.force_authenticate(user=self.manager_user)
        with patch(self.SINGLE) as single:
            response = self.client.post(f"/api/projects/{self.project.id}/publish/")

        # Publication happens once; a second run would re-invite people who
        # already answered.
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error_code"], "project_already_published")
        single.assert_not_called()

    def test_a_singer_cannot_publish(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        response = self.client.post(f"/api/projects/{self.project.id}/publish/")

        self.assertEqual(response.status_code, 403)
        self.project.refresh_from_db()
        self.assertEqual(self.project.status, Project.Status.DRAFT)

    def test_joining_a_live_project_brings_the_whole_picture(self) -> None:
        self._publish()
        latecomer = Artist.objects.create(
            user=get_user_model().objects.create_user(
                username="pub-late", email="publate@test.pl", password="pw123456"
            ),
            first_name="Late", last_name="Comer", email="publate@test.pl",
            voice_type=VoiceType.BASS,
        )
        self.project.refresh_from_db()

        with patch(self.SINGLE) as single, self.captureOnCommitCallbacks(execute=True):
            ProjectManagementService.create_or_restore_participation({
                "artist": latecomer, "project": self.project,
                "status": Participation.Status.INVITED,
            })

        # For them the whole project is news, so they get the same full invitation
        # the cast received at publication — not a bare concert date.
        single.assert_called_once()
        metadata = single.call_args.kwargs["metadata"]
        self.assertEqual(len(metadata["rehearsals"]), 1)
        self.assertEqual(metadata["program"], ["Pie Jesu"])


class ConductorScheduleAndMaterialsTests(APITestCase):
    """
    A conductor (Project.conductor → Artist → user) who is not cast in a project
    still sees it — and *every* rehearsal within — in the personal schedule and
    materials dashboards, carrying no participation (no self-RSVP / self-report)
    but the full cast on each piece.
    """

    SCHEDULE_URL = "/api/participations/schedule-dashboard/"
    MATERIALS_URL = "/api/participations/materials-dashboard/"

    def setUp(self) -> None:
        from archive.models import Composer, Piece, ScoreEdition, Track
        from core.constants import VoiceLine

        from .models import ProgramItem, ProjectPieceCasting

        User = get_user_model()
        now = timezone.now()

        # The conductor: a User linked to a CONDUCTOR-voiced Artist.
        self.maestro_user = User.objects.create_user(
            username="cond-maestro", email="cond@test.pl", password="pw123456"
        )
        # ARTIST, not MANAGER: conducting and administering the choir are two
        # different standings and they open the season through two different
        # doors. A maestro who was also a manager would be handed every project
        # on the roster, and this class would stop testing the podium.
        UserProfile.objects.create(user=self.maestro_user, role=AppRole.ARTIST)
        self.maestro = Artist.objects.create(
            user=self.maestro_user, first_name="Wanda", last_name="Baton",
            email="cond@test.pl", voice_type=VoiceType.CONDUCTOR,
        )

        # A singer cast in the project, so a rehearsal can invite them only.
        self.singer_user = User.objects.create_user(
            username="cond-singer", email="cs@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.singer_user, role=AppRole.ARTIST)
        self.singer = Artist.objects.create(
            user=self.singer_user, first_name="Sam", last_name="Singer",
            email="cs@test.pl", voice_type=VoiceType.TENOR,
        )

        composer = Composer.objects.create(first_name="Gustav", last_name="Holst")
        self.piece = Piece.objects.create(title="The Planets", composer=composer)

        # Project the maestro conducts but is NOT cast in.
        self.project = Project.objects.create(
            title="Podium Night", date_time=now, status=Project.Status.ACTIVE,
            conductor=self.maestro,
        )
        self.singer_part = Participation.objects.create(
            artist=self.singer, project=self.project,
            status=Participation.Status.CONFIRMED,
        )
        ProgramItem.objects.create(project=self.project, piece=self.piece, order=1)
        ProjectPieceCasting.objects.create(
            participation=self.singer_part, piece=self.piece,
            voice_line=VoiceLine.TENOR_1,
        )
        ScoreEdition.objects.create(
            piece=self.piece, pdf_file=_pdf_upload(), original_filename="planets.pdf",
            sha256="", page_count=1,
        )
        Track.objects.create(
            piece=self.piece, voice_part=VoiceLine.TENOR_1, audio_file=_audio_upload()
        )

        # Two rehearsals: one open to everyone, one that invites the singer only
        # (never the maestro — a conductor is never on an invite list).
        self.reh_open = Rehearsal.objects.create(
            project=self.project, date_time=now + timedelta(days=1),
        )
        self.reh_singer_only = Rehearsal.objects.create(
            project=self.project, date_time=now + timedelta(days=2),
        )
        self.reh_singer_only.invited_participations.add(self.singer_part)

        # A foreign project the maestro has nothing to do with.
        self.foreign = Project.objects.create(
            title="Someone Else's Concert", date_time=now, status=Project.Status.ACTIVE,
        )
        self.reh_foreign = Rehearsal.objects.create(
            project=self.foreign, date_time=now + timedelta(days=1),
        )

    # --- schedule ------------------------------------------------------- #

    def test_conductor_sees_conducted_project_without_participation(self) -> None:
        self.client.force_authenticate(user=self.maestro_user)
        resp = self.client.get(self.SCHEDULE_URL)
        self.assertEqual(resp.status_code, 200)
        projects = [i for i in resp.data if i["type"] == "PROJECT"]
        project_ids = {p["project"]["id"] for p in projects}
        self.assertIn(str(self.project.id), project_ids)
        self.assertNotIn(str(self.foreign.id), project_ids)
        podium = next(p for p in projects if p["project"]["id"] == str(self.project.id))
        self.assertIsNone(podium["participation_id"])  # nothing to RSVP against

    def test_conductor_sees_every_rehearsal_of_conducted_project(self) -> None:
        self.client.force_authenticate(user=self.maestro_user)
        resp = self.client.get(self.SCHEDULE_URL)
        by_id = {
            i["rehearsal"]["id"]: i for i in resp.data if i["type"] == "REHEARSAL"
        }
        # The open rehearsal AND the one that invites only the singer — the
        # invite list never filters rehearsals for the conductor who runs them.
        self.assertIn(str(self.reh_open.id), by_id)
        self.assertIn(str(self.reh_singer_only.id), by_id)
        self.assertNotIn(str(self.reh_foreign.id), by_id)  # foreign project stays out
        self.assertIsNone(by_id[str(self.reh_open.id)]["participation_id"])
        self.assertIsNone(by_id[str(self.reh_open.id)]["my_attendance"])

    # --- materials ------------------------------------------------------ #

    def test_conductor_materials_row_is_marked_and_shows_full_cast(self) -> None:
        self.client.force_authenticate(user=self.maestro_user)
        resp = self.client.get(self.MATERIALS_URL)
        self.assertEqual(resp.status_code, 200)
        by_project = {e["project"]["id"]: e for e in resp.data}
        self.assertIn(str(self.project.id), by_project)
        entry = by_project[str(self.project.id)]
        self.assertTrue(entry["is_conducting"])
        self.assertIsNone(entry["participation_id"])

        piece = entry["program"][0]["piece"]
        self.assertIsNone(piece["my_casting"])  # the conductor has no part
        cast_ids = {c["artist_id"] for c in piece["castings"]}
        self.assertIn(str(self.singer.id), cast_ids)  # the full cast is surfaced
        # Live project → scores + tracks delivered through the gated endpoints.
        self.assertEqual(len(piece["editions"]), 1)
        self.assertEqual(len(piece["tracks"]), 1)

    def test_singer_materials_row_is_not_conducting(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(self.MATERIALS_URL)
        entry = next(
            e for e in resp.data if e["project"]["id"] == str(self.project.id)
        )
        self.assertFalse(entry["is_conducting"])
        self.assertEqual(entry["participation_id"], str(self.singer_part.id))

    def test_conductor_who_also_sings_gets_a_single_singer_row(self) -> None:
        # Cast the maestro as well: the project must appear once (the singer row,
        # with their personalised data), never duplicated by the conductor read
        # model.
        maestro_part = Participation.objects.create(
            artist=self.maestro, project=self.project,
            status=Participation.Status.CONFIRMED,
        )
        self.client.force_authenticate(user=self.maestro_user)
        resp = self.client.get(self.MATERIALS_URL)
        rows = [e for e in resp.data if e["project"]["id"] == str(self.project.id)]
        self.assertEqual(len(rows), 1)
        self.assertFalse(rows[0]["is_conducting"])
        self.assertEqual(rows[0]["participation_id"], str(maestro_part.id))


class ManagerSeasonDashboardTests(APITestCase):
    """
    A manager with no Artist row at all — the administrator who runs the choir
    from the office — reads the season through the same two personal dashboards
    the singers use, and reads it seatless: every live project and rehearsal,
    no participation anywhere, and nobody's part marked as theirs.
    """

    SCHEDULE_URL = "/api/participations/schedule-dashboard/"
    MATERIALS_URL = "/api/participations/materials-dashboard/"

    def setUp(self) -> None:
        from archive.models import Composer, Piece
        from core.constants import VoiceLine

        from .models import ProgramItem, ProjectPieceCasting

        User = get_user_model()
        now = timezone.now()

        # No Artist row: this account cannot be cast in anything, which is the
        # whole reason the seat-driven read models used to answer it with silence.
        self.admin_user = User.objects.create_user(
            username="season-admin", email="admin@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.admin_user, role=AppRole.MANAGER)

        self.singer_user = User.objects.create_user(
            username="season-singer", email="ss@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.singer_user, role=AppRole.ARTIST)
        self.singer = Artist.objects.create(
            user=self.singer_user, first_name="Sam", last_name="Singer",
            email="ss@test.pl", voice_type=VoiceType.TENOR,
        )

        composer = Composer.objects.create(first_name="Henryk", last_name="Górecki")
        self.piece = Piece.objects.create(title="Totus Tuus", composer=composer)

        self.project = Project.objects.create(
            title="Adwent", date_time=now, status=Project.Status.ACTIVE,
        )
        self.singer_part = Participation.objects.create(
            artist=self.singer, project=self.project,
            status=Participation.Status.CONFIRMED,
        )
        ProgramItem.objects.create(project=self.project, piece=self.piece, order=1)
        ProjectPieceCasting.objects.create(
            participation=self.singer_part, piece=self.piece,
            voice_line=VoiceLine.TENOR_1,
        )

        # Invites the singer only — an invite list is a fact about the cast and
        # must not hide the evening from whoever runs the choir.
        self.reh_singer_only = Rehearsal.objects.create(
            project=self.project, date_time=now + timedelta(days=1),
        )
        self.reh_singer_only.invited_participations.add(self.singer_part)

        self.cancelled = Project.objects.create(
            title="Odwołany", date_time=now, status=Project.Status.CANCELLED,
        )
        self.reh_cancelled = Rehearsal.objects.create(
            project=self.cancelled, date_time=now + timedelta(days=2),
        )

    def test_the_whole_live_season_reaches_the_manager_without_a_seat(self) -> None:
        self.client.force_authenticate(user=self.admin_user)
        resp = self.client.get(self.SCHEDULE_URL)

        self.assertEqual(resp.status_code, 200)
        project_ids = {
            item["project"]["id"] for item in resp.data if item["type"] == "PROJECT"
        }
        self.assertIn(str(self.project.id), project_ids)
        self.assertNotIn(str(self.cancelled.id), project_ids)

        rehearsal_ids = {
            item["rehearsal"]["id"] for item in resp.data if item["type"] == "REHEARSAL"
        }
        self.assertIn(str(self.reh_singer_only.id), rehearsal_ids)
        self.assertNotIn(str(self.reh_cancelled.id), rehearsal_ids)

        self.assertEqual({item["participation_id"] for item in resp.data}, {None})

    def test_reading_the_season_never_writes_the_manager_into_a_cast(self) -> None:
        self.client.force_authenticate(user=self.admin_user)
        self.client.get(self.SCHEDULE_URL)
        self.client.get(self.MATERIALS_URL)

        self.assertFalse(
            Participation.objects.filter(artist__user=self.admin_user).exists()
        )
        resp = self.client.get(self.MATERIALS_URL)
        cast_ids = {
            casting["artist_id"]
            for entry in resp.data
            for item in entry["program"]
            for casting in item["piece"]["castings"]
        }
        self.assertEqual(cast_ids, {str(self.singer.id)})

    def test_the_songbook_row_is_administrative_and_marks_nobodys_part_as_mine(self) -> None:
        self.client.force_authenticate(user=self.admin_user)
        resp = self.client.get(self.MATERIALS_URL)

        self.assertEqual(resp.status_code, 200)
        by_project = {entry["project"]["id"]: entry for entry in resp.data}
        self.assertNotIn(str(self.cancelled.id), by_project)
        entry = by_project[str(self.project.id)]
        self.assertTrue(entry["is_managing"])
        self.assertFalse(entry["is_conducting"])
        self.assertFalse(entry["is_leading"])
        self.assertIsNone(entry["participation_id"])

        piece = entry["program"][0]["piece"]
        self.assertIsNone(piece["my_casting"])
        self.assertFalse(any(casting["is_me"] for casting in piece["castings"]))

    def test_a_manager_cast_in_the_programme_keeps_their_singer_row(self) -> None:
        # A seat outranks the office: the row is theirs as a singer, with their
        # own part, and must not be relabelled as administration.
        artist = Artist.objects.create(
            user=self.admin_user, first_name="Ola", last_name="Zarząd",
            email="admin@test.pl", voice_type=VoiceType.ALTO,
        )
        seat = Participation.objects.create(
            artist=artist, project=self.project,
            status=Participation.Status.CONFIRMED,
        )

        self.client.force_authenticate(user=self.admin_user)
        resp = self.client.get(self.MATERIALS_URL)
        rows = [e for e in resp.data if e["project"]["id"] == str(self.project.id)]

        self.assertEqual(len(rows), 1)
        self.assertFalse(rows[0]["is_managing"])
        self.assertEqual(rows[0]["participation_id"], str(seat.id))

    def test_a_draft_programme_reaches_the_manager_without_a_seat(self) -> None:
        # The shelf holds a manager's drafts, and every piece in a draft's index
        # opens its page, so the songbook row exists before the cast is told
        # the project does.
        from .models import ProgramItem

        draft = Project.objects.create(
            title="Szkic", date_time=timezone.now(), status=Project.Status.DRAFT,
        )
        ProgramItem.objects.create(project=draft, piece=self.piece, order=1)
        Participation.objects.create(
            artist=self.singer, project=draft, status=Participation.Status.CONFIRMED,
        )

        self.client.force_authenticate(user=self.admin_user)
        resp = self.client.get(self.MATERIALS_URL)

        entry = {e["project"]["id"]: e for e in resp.data}[str(draft.id)]
        self.assertTrue(entry["is_managing"])
        self.assertEqual(
            [item["piece"]["id"] for item in entry["program"]], [str(self.piece.id)],
        )

        self.client.force_authenticate(user=self.singer_user)
        singer_ids = {e["project"]["id"] for e in self.client.get(self.MATERIALS_URL).data}
        self.assertNotIn(str(draft.id), singer_ids)


class ConcertDaySheetTests(APITestCase):
    """
    The concert-day sheet is audience-shaped. This covers the access model
    (the production export is manager-only; the personalized day sheet is scoped
    to the cast singer or the conductor), the per-singer personalization, the
    chronological run sheet, and — critically — that a singer's sheet never
    carries the crew's private phone/email.
    """

    def setUp(self) -> None:
        import zoneinfo

        from archive.models import Composer, Piece
        from core.constants import AppRole, VoiceLine
        from core.models import UserProfile

        from .models import (
            Artist,
            Collaborator,
            CrewAssignment,
            ProgramItem,
            ProjectPieceCasting,
        )

        User = get_user_model()
        # Midday in Warsaw, so the call an hour before the downbeat falls on the
        # same local day whenever the suite runs; at "now" a run just before
        # midnight split the sheet into two days.
        now = timezone.now().astimezone(zoneinfo.ZoneInfo("Europe/Warsaw")).replace(
            hour=12, minute=0, second=0, microsecond=0
        )

        # Manager without an artist profile — production export only.
        self.manager = User.objects.create_user(
            username="ds-mgr", email="ds-mgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)

        # Conductor: a User linked to a CONDUCTOR-voiced Artist; conducts, not cast.
        self.maestro_user = User.objects.create_user(
            username="ds-cond", email="ds-cond@test.pl", password="pw123456"
        )
        UserProfile.objects.create(
            user=self.maestro_user, role=AppRole.ARTIST, first_name_vocative="Wando"
        )
        self.maestro = Artist.objects.create(
            user=self.maestro_user, first_name="Wanda", last_name="Baton",
            email="ds-cond@test.pl", voice_type=VoiceType.CONDUCTOR,
            phone_number="600100100",
        )

        # Cast singer — the recipient of a personalized sheet.
        self.singer_user = User.objects.create_user(
            username="ds-singer", email="ds-singer@test.pl", password="pw123456"
        )
        UserProfile.objects.create(
            user=self.singer_user, role=AppRole.ARTIST, first_name_vocative="Ado"
        )
        self.singer = Artist.objects.create(
            user=self.singer_user, first_name="Ada", last_name="Lovelace",
            email="ds-singer@test.pl", voice_type=VoiceType.ALTO,
        )

        # A section-mate (same voice) so "Twoja sekcja" is non-empty.
        self.mate = Artist.objects.create(
            first_name="Bea", last_name="Second", email="ds-mate@test.pl",
            voice_type=VoiceType.ALTO,
        )

        # Outsider — neither cast nor conducting.
        self.outsider_user = User.objects.create_user(
            username="ds-out", email="ds-out@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.outsider_user, role=AppRole.ARTIST)

        self.project = Project.objects.create(
            title="Vespers of Light", date_time=now, timezone="Europe/Warsaw",
            # Published, like every concert whose day sheet somebody fetches. The
            # fixture used to take the model's DRAFT default and so asserted the
            # access model against a project the cast is not shown at all.
            status=Project.Status.ACTIVE,
            call_time=now - timedelta(hours=1), conductor=self.maestro,
            run_sheet=[
                {"time": "20:00", "title": "Downbeat"},
                {"time": "18:30", "title": "Call & warm-up"},
                {"time": "19:15", "title": "Sound check"},
            ],
        )

        self.singer_part = Participation.objects.create(
            artist=self.singer, project=self.project,
            status=Participation.Status.CONFIRMED,
        )
        Participation.objects.create(
            artist=self.mate, project=self.project,
            status=Participation.Status.CONFIRMED,
        )

        composer = Composer.objects.create(first_name="Claudio", last_name="Monteverdi")
        self.piece1 = Piece.objects.create(title="Dixit Dominus", composer=composer)
        self.piece2 = Piece.objects.create(title="Magnificat", composer=composer)
        ProgramItem.objects.create(project=self.project, piece=self.piece1, order=1)
        ProgramItem.objects.create(project=self.project, piece=self.piece2, order=2)

        # Singer sings both; gives the pitch on piece 1 only.
        ProjectPieceCasting.objects.create(
            participation=self.singer_part, piece=self.piece1,
            voice_line=VoiceLine.ALTO_1, gives_pitch=True, notes="Wejście po organach",
        )
        ProjectPieceCasting.objects.create(
            participation=self.singer_part, piece=self.piece2, voice_line=VoiceLine.ALTO_1,
        )

        # Crew with real PII that must NEVER reach a singer's sheet.
        collaborator = Collaborator.objects.create(
            first_name="Sound", last_name="Engineer",
            specialty=Collaborator.Specialty.SOUND,
            phone_number="555999555", email="crew-secret@test.pl",
        )
        CrewAssignment.objects.create(
            project=self.project, collaborator=collaborator,
            status=CrewAssignment.Status.CONFIRMED,
        )

        # Two rehearsals: one whole-ensemble, one that invites the singer only.
        self.reh_open = Rehearsal.objects.create(
            project=self.project, date_time=now + timedelta(days=1)
        )
        self.reh_singer_only = Rehearsal.objects.create(
            project=self.project, date_time=now + timedelta(days=2)
        )
        self.reh_singer_only.invited_participations.add(self.singer_part)

    def _build_context(
        self,
        audience: Audience,
        recipient: Participation | None,
        kind: DocumentKind | None = None,
    ) -> dict:
        """Context for one sheet. ``kind`` defaults to what the endpoints ship:
        management asks for the report, performers for the day card."""
        from .views import ProjectViewSet

        if kind is None:
            kind = (
                DocumentKind.PRODUCTION_REPORT
                if audience == Audience.PRODUCTION
                else DocumentKind.DAY_CARD
            )
        parts, crew, program, reh, cast = ProjectViewSet._call_sheet_querysets(self.project)
        return DocumentGenerator._build_call_sheet_context(
            project=self.project, participations=parts, crew=crew, program=program,
            rehearsals=reh, castings=cast, audience=audience, recipient=recipient,
            base_url="http://testserver/", kind=kind,
        )

    # --- access model -------------------------------------------------- #

    def test_production_export_forbidden_for_singer(self) -> None:
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(f"/api/projects/{self.project.id}/export_call_sheet/")
        self.assertEqual(resp.status_code, 403)

    @patch("roster.views.DocumentGenerator.generate_call_sheet_pdf")
    def test_production_export_ok_for_manager(self, render_mock) -> None:
        render_mock.return_value = b"%PDF-1.4 prod"
        self.client.force_authenticate(user=self.manager)
        resp = self.client.get(f"/api/projects/{self.project.id}/export_call_sheet/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp["Content-Type"], "application/pdf")
        _, kwargs = render_mock.call_args
        self.assertEqual(kwargs["audience"], Audience.PRODUCTION)
        self.assertIsNone(kwargs["recipient"])

    @patch("roster.views.DocumentGenerator.generate_call_sheet_pdf")
    def test_day_sheet_personalizes_for_singer(self, render_mock) -> None:
        render_mock.return_value = b"%PDF-1.4 singer"
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(f"/api/projects/{self.project.id}/export_day_sheet/")
        self.assertEqual(resp.status_code, 200)
        _, kwargs = render_mock.call_args
        self.assertEqual(kwargs["audience"], Audience.CHORISTER)
        self.assertEqual(kwargs["recipient"].id, self.singer_part.id)

    @patch("roster.views.DocumentGenerator.generate_call_sheet_pdf")
    def test_day_sheet_conductor_audience_for_maestro(self, render_mock) -> None:
        render_mock.return_value = b"%PDF-1.4 cond"
        self.client.force_authenticate(user=self.maestro_user)
        resp = self.client.get(f"/api/projects/{self.project.id}/export_day_sheet/")
        self.assertEqual(resp.status_code, 200)
        _, kwargs = render_mock.call_args
        self.assertEqual(kwargs["audience"], Audience.CONDUCTOR)
        self.assertIsNone(kwargs["recipient"])

    def test_day_sheet_forbidden_for_outsider(self) -> None:
        self.client.force_authenticate(user=self.outsider_user)
        resp = self.client.get(f"/api/projects/{self.project.id}/export_day_sheet/")
        self.assertEqual(resp.status_code, 403)

    def test_day_sheet_refuses_a_project_the_cast_cannot_see(self) -> None:
        """Being cast in a draft is a plan the conductor is still making.

        Every other chorister-facing door reads `live_seats`; this one hand-rolled
        two of its three conditions and left out the one about the project.
        """
        self.project.status = Project.Status.DRAFT
        self.project.save(update_fields=["status"])
        self.client.force_authenticate(user=self.singer_user)

        resp = self.client.get(f"/api/projects/{self.project.id}/export_day_sheet/")

        self.assertEqual(resp.status_code, 403)

    @patch("roster.views.DocumentGenerator.generate_call_sheet_pdf")
    def test_day_sheet_returns_503_when_renderer_missing(self, render_mock) -> None:
        render_mock.side_effect = DocumentRenderDependencyError("no native libs")
        self.client.force_authenticate(user=self.singer_user)
        resp = self.client.get(f"/api/projects/{self.project.id}/export_day_sheet/")
        self.assertEqual(resp.status_code, 503)

    # --- data shape / personalization / privacy ------------------------ #

    def test_run_sheet_is_chronological(self) -> None:
        ctx = self._build_context(Audience.PRODUCTION, None)
        times = [row["time"] for row in ctx["day_timeline"] if not row["is_anchor"]]
        self.assertEqual(times, ["18:30", "19:15", "20:00"])

    def test_score_links_are_gated_never_raw_media(self) -> None:
        """The score/edition hyperlinks in the sheet must target the access-gated
        endpoints, never a bare /media/ file URL. nginx serves the score media
        prefixes `internal;`, so a raw link 404s and would also bypass watermarking
        + access logging. Mirrors the serializer convention asserted in
        MaterialsAccessControlTests."""
        from archive.models import ScoreEdition

        self.project.score_pdf = _pdf_upload()
        self.project.save(update_fields=["score_pdf"])
        ScoreEdition.objects.create(
            piece=self.piece1, pdf_file=_pdf_upload("dixit.pdf"),
            original_filename="dixit.pdf", sha256="", page_count=1, is_default=True,
        )

        ctx = self._build_context(Audience.PRODUCTION, None)

        self.assertIn(f"/api/projects/{self.project.pk}/score_pdf/", ctx["project_score_url"])
        self.assertNotIn("/media/", ctx["project_score_url"])

        card = next(c for c in ctx["program_cards"] if c["piece_id"] == self.piece1.id)
        self.assertIn("/api/materials/scores/", card["sheet_music_url"])
        self.assertNotIn("/media/", card["sheet_music_url"])

    def test_generation_stamp_present_in_rendered_sheet(self) -> None:
        """The 'as of' stamp must reach the page body (not just file metadata),
        so a reprinted sheet can be told apart from a stale copy."""
        from django.template.loader import render_to_string

        ctx = self._build_context(Audience.PRODUCTION, None)
        self.assertTrue(ctx["generation_label"])
        html = render_to_string("projects/call_sheet_pdf.html", ctx)
        self.assertIn(ctx["generation_label"], html)
        self.assertIn("Stan na", html)

    def test_singer_sheet_personalizes_and_marks_pitch(self) -> None:
        ctx = self._build_context(Audience.CHORISTER, self.singer_part)
        personal = ctx["personal"]
        self.assertIsNotNone(personal)
        self.assertEqual(personal["full_name"], "Ada Lovelace")
        self.assertTrue(personal["gives_pitch_anywhere"])
        self.assertEqual(
            [a["title"] for a in personal["assignments"]],
            ["Dixit Dominus", "Magnificat"],
        )
        self.assertIn("Bea Second", personal["section_mates"])
        card1 = next(c for c in ctx["program_cards"] if c["order"] == 1)
        self.assertIsNotNone(card1["you"])
        self.assertTrue(card1["you"]["gives_pitch"])

    def test_your_own_part_is_named_once_across_the_whole_sheet(self) -> None:
        """The assignment table and the programme card are pages apart in the
        same document; nothing but the arrangement may decide what they call a
        part. Nobody divides the altos here, so neither prints "Alt 1"."""
        ctx = self._build_context(Audience.CHORISTER, self.singer_part)

        self.assertEqual(
            [a["voice_line"] for a in ctx["personal"]["assignments"]],
            ["Alt", "Alt"],
        )
        card1 = next(c for c in ctx["program_cards"] if c["order"] == 1)
        self.assertEqual(card1["you"]["voice_line"], "Alt")

    def test_your_own_part_keeps_its_index_on_the_divided_piece_only(self) -> None:
        """Naming is per piece, so one sheet can legitimately say both."""
        from archive.models import PieceVoiceRequirement
        from core.constants import VoiceLine

        for line in (VoiceLine.ALTO_1, VoiceLine.ALTO_2):
            PieceVoiceRequirement.objects.create(
                piece=self.piece1, voice_line=line, quantity=2
            )

        ctx = self._build_context(Audience.CHORISTER, self.singer_part)
        by_title = {
            a["title"]: a["voice_line"] for a in ctx["personal"]["assignments"]
        }
        self.assertEqual(by_title["Dixit Dominus"], "Alt 1")
        self.assertEqual(by_title["Magnificat"], "Alt")

    def test_singer_sheet_never_leaks_crew_pii(self) -> None:
        ctx = self._build_context(Audience.CHORISTER, self.singer_part)
        blob = repr(ctx["contact_directory"])
        self.assertNotIn("555999555", blob)
        self.assertNotIn("crew-secret@test.pl", blob)
        # Only the conductor's name is surfaced — and with no private number.
        self.assertEqual(len(ctx["contact_directory"]), 1)
        self.assertEqual(ctx["contact_directory"][0]["phone"], "")

    def test_production_sheet_includes_crew_contacts(self) -> None:
        ctx = self._build_context(Audience.PRODUCTION, None)
        self.assertIn("555999555", repr(ctx["contact_directory"]))

    def test_singer_only_sees_relevant_rehearsals(self) -> None:
        ctx = self._build_context(Audience.CHORISTER, self.singer_part)
        # The whole-ensemble call and the singer-targeted one — both relevant.
        self.assertEqual(len(ctx["rehearsal_items"]), 2)

    def test_sections_reorder_per_audience(self) -> None:
        self.assertEqual(
            self._build_context(Audience.CHORISTER, self.singer_part)["sections"][0],
            "personal",
        )
        # A day card leads with the day: the masthead states the anchors, and
        # the maestro's card used to answer them four pages later, behind the
        # casting matrix.
        self.assertEqual(
            self._build_context(Audience.CONDUCTOR, None)["sections"][0], "runsheet"
        )
        # The coverage band has no heading, so it is not a section: it used to
        # sit first here and silently consume section number 1.
        production_sections = self._build_context(Audience.PRODUCTION, None)["sections"]
        self.assertEqual(production_sections[0], "event")
        self.assertNotIn("metrics", production_sections)

    def test_template_renders_for_every_audience(self) -> None:
        # Exercises the real Django template (WeasyPrint is mocked elsewhere, so
        # a template syntax error would otherwise only surface at runtime).
        from django.template.loader import render_to_string

        cases = [
            (Audience.CHORISTER, self.singer_part, "Twoja rola dzisiaj"),
            (Audience.CONDUCTOR, None, "Karta dyrygenta"),
            (Audience.PRODUCTION, None, "Raport produkcji"),
        ]
        for audience, recipient, marker in cases:
            ctx = self._build_context(audience, recipient)
            html = render_to_string("projects/call_sheet_pdf.html", ctx)
            self.assertIn(marker, html)
            self.assertIn(self.project.title, html)

        # The privacy guarantee holds in the *rendered* singer document, too.
        singer_html = render_to_string(
            "projects/call_sheet_pdf.html",
            self._build_context(Audience.CHORISTER, self.singer_part),
        )
        self.assertNotIn("555999555", singer_html)
        self.assertNotIn("crew-secret@test.pl", singer_html)
        self.assertIn("podajesz", singer_html)

    # --- the sheet may not state things that are not true ---------------- #

    def _render(
        self,
        audience: Audience,
        recipient: Participation | None,
        kind: DocumentKind | None = None,
    ) -> str:
        from django.template.loader import render_to_string

        return render_to_string(
            "projects/call_sheet_pdf.html",
            self._build_context(audience, recipient, kind),
        )

    def _move_call_off_the_concert_day(self) -> None:
        self.project.call_time = self.project.date_time - timedelta(days=20)
        self.project.save(update_fields=["call_time"])

    def test_section_numbering_starts_at_one_for_every_audience(self) -> None:
        """The printed numbers come from the loop counter, so a listed-but-unrendered
        section leaves a gap. The production sheet used to open at '2'."""
        import re

        for audience, recipient in [
            (Audience.PRODUCTION, None),
            (Audience.CONDUCTOR, None),
            (Audience.CHORISTER, self.singer_part),
        ]:
            numbers = re.findall(
                r'<span class="num">(\d+)</span>', self._render(audience, recipient)
            )
            self.assertEqual(
                numbers,
                [str(n) for n in range(1, len(numbers) + 1)],
                f"{audience} numbering is not 1..n",
            )

    def test_call_time_on_another_day_carries_its_date(self) -> None:
        """A bare hour reads as concert-day; acting on it means arriving on the
        wrong date."""
        import zoneinfo

        self._move_call_off_the_concert_day()
        ctx = self._build_context(Audience.PRODUCTION, None)

        call_time = self.project.call_time
        assert call_time is not None
        call_cell = next(
            fact for fact in ctx["masthead_facts"] if fact["label"] == "Zbiórka"
        )
        self.assertEqual(call_cell["note"], "inny dzień")
        self.assertIn(
            call_time.astimezone(zoneinfo.ZoneInfo("Europe/Warsaw")).strftime("%d.%m"),
            call_cell["value"],
        )

    def test_implausible_call_window_is_reported_not_stated(self) -> None:
        """A call entered on the wrong date used to print as '481 h 00 min
        między zbiórką a startem' — arithmetic presented as a plan."""
        self._move_call_off_the_concert_day()

        production = self._build_context(Audience.PRODUCTION, None)
        self.assertEqual(production["call_buffer_label"], "")
        self.assertIn("dobę", production["call_window_warning"])
        self.assertNotIn("480 h", self._render(Audience.PRODUCTION, None))

        # The singer can do nothing about a data-entry fault and is not alarmed
        # by one; they simply never see a derived figure that would be wrong.
        singer = self._build_context(Audience.CHORISTER, self.singer_part)
        self.assertEqual(singer["call_buffer_label"], "")
        self.assertEqual(singer["call_window_warning"], "")

    def test_plausible_call_window_is_still_stated(self) -> None:
        ctx = self._build_context(Audience.PRODUCTION, None)
        self.assertEqual(ctx["call_buffer_label"], "1 h 00 min")
        self.assertEqual(ctx["call_window_warning"], "")

    def test_conductor_is_never_counted_as_cast(self) -> None:
        """The podium is `Project.conductor`; a maestro who also holds a
        Participation used to appear on his own sheet under 'oczekujące
        potwierdzenia' and to inflate the cast census."""
        Participation.objects.create(
            artist=self.maestro,
            project=self.project,
            status=Participation.Status.INVITED,
        )
        ctx = self._build_context(Audience.CONDUCTOR, None)

        self.assertEqual(ctx["metrics"]["cast_pending"], 0)
        self.assertEqual(ctx["metrics"]["cast_confirmed"], 2)
        labels = [
            section["label"]
            for section in ctx["ensemble_sections"] + ctx["pending_sections"]
        ]
        self.assertNotIn("Dyrygent", labels)

    def test_reference_links_name_the_performer_and_are_capped(self) -> None:
        """Five recordings from one platform used to print as five identical
        'Spotify' buttons."""
        from archive.models import Recording, RecordingSource

        for index in range(5):
            Recording.objects.create(
                piece=self.piece1,
                source=RecordingSource.SPOTIFY,
                external_id=f"ext-{index}",
                url=f"https://open.spotify.com/track/{index}",
                performer=f"Ensemble {index}",
                year=2000 + index,
            )

        card = next(
            c
            for c in self._build_context(Audience.PRODUCTION, None)["program_cards"]
            if c["piece_id"] == self.piece1.id
        )
        labels = [link["label"] for link in card["reference_links"]]

        self.assertLessEqual(len(labels), 2)
        self.assertEqual(len(labels), len(set(labels)))
        self.assertNotIn("Spotify", labels)
        # The badge row no longer repeats what the links below it already say.
        self.assertNotIn("Nagranie referencyjne", card["material_badges"])
        self.assertNotIn("Nuty PDF", card["material_badges"])

    def _requirements_summary(self) -> str:
        card = next(
            c
            for c in self._build_context(Audience.PRODUCTION, None)["program_cards"]
            if c["piece_id"] == self.piece1.id
        )
        return card["voice_requirements_summary"]

    def test_voice_requirements_read_in_satb_order(self) -> None:
        """Voice lines are stored as codes, so ordering them in the database
        sorts Alt before Bas before Sopran.

        Undivided families also drop their index: a plain SATB setting has no
        "Sopran 2" anywhere, so calling its top line "Sopran 1" promises a
        division the score never wrote."""
        from archive.models import PieceVoiceRequirement
        from core.constants import VoiceLine

        for line in (
            VoiceLine.BASS_1,
            VoiceLine.SOPRANO_1,
            VoiceLine.TENOR_1,
            VoiceLine.ALTO_1,
        ):
            PieceVoiceRequirement.objects.create(
                piece=self.piece1, voice_line=line, quantity=2
            )

        self.assertEqual(
            self._requirements_summary(),
            "2x Sopran, 2x Alt, 2x Tenor, 2x Bas",
        )

    def test_a_divided_family_keeps_its_index(self) -> None:
        """The moment a family really is divided, every one of its lines is
        numbered again — including the siblings that stay undivided."""
        from archive.models import PieceVoiceRequirement
        from core.constants import VoiceLine

        for line in (
            VoiceLine.SOPRANO_1,
            VoiceLine.SOPRANO_2,
            VoiceLine.TENOR_1,
        ):
            PieceVoiceRequirement.objects.create(
                piece=self.piece1, voice_line=line, quantity=2
            )

        self.assertEqual(
            self._requirements_summary(),
            "2x Sopran 1, 2x Sopran 2, 2x Tenor",
        )

    def test_program_metaline_never_opens_on_a_separator(self) -> None:
        self.piece1.language = "la-pl"
        self.piece1.save(update_fields=["language"])

        card = next(
            c
            for c in self._build_context(Audience.PRODUCTION, None)["program_cards"]
            if c["piece_id"] == self.piece1.id
        )
        self.assertFalse(card["meta_line"].startswith("·"))
        self.assertEqual(card["meta_line"], "łacina / polski")

    def test_run_sheet_sorts_on_the_clock_and_reads_legacy_rows(self) -> None:
        """`run_sheet` is an unvalidated JSON field: lexically '9:00' follows
        '12:00', and rows written with the original `label` key printed as the
        fallback placeholder. The stored hour is canonicalised on the way out so
        the printed time gutter lines up with the anchors beside it."""
        self.project.run_sheet = [
            {"time": "12:00", "title": "Próba akustyczna"},
            {"time": "9:00", "label": "Otwarcie kościoła"},
        ]
        self.project.save(update_fields=["run_sheet"])

        rows = [
            row
            for row in self._build_context(Audience.PRODUCTION, None)["day_timeline"]
            if not row["is_anchor"]
        ]
        self.assertEqual([row["time"] for row in rows], ["09:00", "12:00"])
        self.assertEqual(rows[0]["title"], "Otwarcie kościoła")

    # --- the day as one axis (Etap 3) ---------------------------------- #

    def _pin_concert_day(self, call_hour: int = 18, call_minute: int = 30) -> None:
        """A fixed 13.07.2026 concert at 20:00 Warsaw, so the run sheet's own
        hours (18:30 / 19:15 / 20:00) sit in a known relation to the anchors."""
        import zoneinfo

        warsaw = zoneinfo.ZoneInfo("Europe/Warsaw")
        self.project.date_time = datetime(2026, 7, 13, 20, 0, tzinfo=warsaw)
        self.project.call_time = datetime(
            2026, 7, 13, call_hour, call_minute, tzinfo=warsaw
        )
        self.project.save(update_fields=["date_time", "call_time"])

    def test_printed_day_merges_the_anchors_into_the_run_sheet(self) -> None:
        """The sheet used to print the raw run sheet under a masthead built from
        the project's datetimes, so the two could disagree — and did. One axis
        cannot: the call and the downbeat are placed among the points."""
        self._pin_concert_day()
        rows = self._build_context(Audience.PRODUCTION, None)["day_timeline"]

        self.assertEqual(
            [(row["time"], row["title"]) for row in rows],
            [
                ("18:30", "Zbiórka"),
                ("18:30", "Call & warm-up"),
                ("19:15", "Sound check"),
                ("20:00", "Downbeat"),
                ("20:00", "Początek koncertu"),
            ],
        )
        # A point sharing an anchor's minute belongs inside the day the anchors
        # bracket — after the call, before the downbeat.
        self.assertEqual([row["is_anchor"] for row in rows], [True, False, False, False, True])
        self.assertIn("Początek koncertu", self._render(Audience.PRODUCTION, None))

    def _run_sheet_row(self, title: str) -> dict:
        rows = self._build_context(Audience.PRODUCTION, None)["day_timeline"]
        return next(row for row in rows if row.get("title") == title)

    def test_a_point_elsewhere_prints_its_own_venue(self) -> None:
        """The whole reason the field exists: the coach leaves from a car park
        nobody can find from the concert address."""
        from logistics.models import Location

        car_park = Location.objects.create(
            name="Parking pod Wawelem", category="PARKING",
            formatted_address="Powiśle 6, Kraków", timezone="Europe/Warsaw",
        )
        self._pin_concert_day()
        self.project.run_sheet = [
            *self.project.run_sheet,
            {"time": "07:00", "title": "Wyjazd autokaru", "location_id": str(car_park.id)},
        ]
        self.project.save(update_fields=["run_sheet"])

        row = self._run_sheet_row("Wyjazd autokaru")
        self.assertEqual(row["venue_name"], "Parking pod Wawelem")
        self.assertIn("Powiśle 6", row["venue_address"])
        self.assertTrue(row["venue_map_url"])

    def test_a_point_at_the_event_venue_says_nothing_about_place(self) -> None:
        """A run-sheet point has always meant the event's venue. Naming it on
        every row would repeat one church twenty times and bury the one row that
        sends the reader somewhere else."""
        from logistics.models import Location

        venue = Location.objects.create(
            name="Kościół św. Anny", category="CHURCH",
            formatted_address="Grodzka 1, Kraków", timezone="Europe/Warsaw",
        )
        self.project.location = venue
        self._pin_concert_day()
        self.project.run_sheet = [
            *self.project.run_sheet,
            {"time": "17:00", "title": "Otwarcie kościoła", "location_id": str(venue.id)},
        ]
        self.project.save(update_fields=["run_sheet", "location"])

        self.assertEqual(self._run_sheet_row("Otwarcie kościoła")["venue_name"], "")

    def test_an_unresolvable_place_leaves_the_row_standing(self) -> None:
        """`location_id` lives in unvalidated JSON and carries no referential
        integrity. A venue archived after the day was planned — or a value that
        was never a UUID — must cost the row its chip, never the document."""
        self._pin_concert_day()
        self.project.run_sheet = [
            *self.project.run_sheet,
            {"time": "07:00", "title": "Zbiórka pod szkołą", "location_id": "not-a-uuid"},
            {"time": "07:30", "title": "Postój", "location_id": str(uuid.uuid4())},
        ]
        self.project.save(update_fields=["run_sheet"])

        self.assertEqual(self._run_sheet_row("Zbiórka pod szkołą")["venue_name"], "")
        self.assertEqual(self._run_sheet_row("Postój")["venue_name"], "")

    def test_day_card_masthead_closes_the_day_from_the_timeline(self) -> None:
        """The fourth cell is the last planned moment, taken from the merged
        axis; the report keeps the venue there, because its reader is at a desk
        with the address in front of them."""
        self._pin_concert_day()
        self.project.run_sheet = [
            *self.project.run_sheet,
            {"time": "22:15", "title": "Wyjście z kościoła"},
        ]
        self.project.save(update_fields=["run_sheet"])

        day = self._build_context(Audience.CHORISTER, self.singer_part)
        labels = [fact["label"] for fact in day["masthead_facts"]]
        self.assertEqual(labels, ["Data", "Zbiórka", "Początek koncertu", "Koniec planu"])
        self.assertEqual(day["masthead_facts"][-1]["value"], "22:15")
        # The venue leaves the band and becomes the line under it, in full.
        self.assertTrue(day["venue_line"])

        report = self._build_context(Audience.PRODUCTION, None)
        self.assertEqual(report["masthead_facts"][-1]["label"], "Miejsce")
        self.assertEqual(report["venue_line"], "")

    def test_a_plan_that_ends_the_next_morning_says_which_day(self) -> None:
        """A return at 08:00 the day after, printed as a bare hour beside a
        20:00 downbeat, reads as a concert-day hour before the concert."""
        self._pin_concert_day()
        self.project.run_sheet = [
            *self.project.run_sheet,
            {"time": "08:00", "title": "Powrót", "day": 1},
        ]
        self.project.save(update_fields=["run_sheet"])

        day = self._build_context(Audience.CHORISTER, self.singer_part)
        end_cell = day["masthead_facts"][-1]
        self.assertEqual(end_cell["label"], "Koniec planu")
        self.assertEqual(end_cell["value"], "08:00")
        with translation.override("pl"):
            next_day = DocumentGenerator._day_offset_note(1)
        self.assertTrue(next_day)
        self.assertEqual(end_cell["note"], f"{next_day} · Powrót")

    def test_day_card_states_no_end_it_cannot_derive(self) -> None:
        """Nothing is planned after the downbeat, and the end of a concert is
        stored nowhere — a cell derived from summed piece durations would be a
        fabricated hour printed as a fact."""
        self._pin_concert_day()
        day = self._build_context(Audience.CHORISTER, self.singer_part)
        self.assertEqual(
            [fact["label"] for fact in day["masthead_facts"]],
            ["Data", "Zbiórka", "Początek koncertu"],
        )

    def test_call_on_another_day_is_marked_inside_the_printed_day(self) -> None:
        """The anchor moves to where it actually falls, under the heading of
        its own date — an hour on its own reads as concert-day wherever it
        appears."""
        self._pin_concert_day()
        self._move_call_off_the_concert_day()
        rows = self._build_context(Audience.PRODUCTION, None)["day_timeline"]

        self.assertTrue(rows[0]["is_day_heading"])
        self.assertEqual(rows[0]["date_label"], "23.06.2026")
        self.assertEqual(rows[1]["title"], "Zbiórka")

    def test_report_asks_to_confirm_a_call_on_another_calendar_day(self) -> None:
        """Inside the plausible window a different day is legitimate (the tour
        case the ceiling exists to permit) and is also what an off-by-one date
        looks like from below the threshold. The report asks; the day card just
        prints the date."""
        import zoneinfo

        warsaw = zoneinfo.ZoneInfo("Europe/Warsaw")
        self.project.date_time = datetime(2026, 7, 13, 11, 0, tzinfo=warsaw)
        self.project.call_time = datetime(2026, 7, 12, 19, 0, tzinfo=warsaw)
        self.project.save(update_fields=["date_time", "call_time"])

        report = self._build_context(Audience.PRODUCTION, None)
        self.assertEqual(report["call_window_warning"], "")
        self.assertIn(
            "Zbiórka wypada w innym dniu niż koncert",
            [blocker["text"] for blocker in report["blockers"]],
        )

    def test_singer_sheet_carries_someone_to_call(self) -> None:
        """The chorister branch of the contact directory was built and never
        rendered — the sheet had nobody to call on it."""
        ctx = self._build_context(Audience.CHORISTER, self.singer_part)
        self.assertIn("contacts", ctx["sections"])

        html = self._render(Audience.CHORISTER, self.singer_part)
        self.assertIn("Wanda Baton", html)
        # ...without reopening the privacy hole the directory exists to avoid.
        self.assertNotIn("555999555", html)
        self.assertNotIn("crew-secret@test.pl", html)
        self.assertNotIn("600100100", html)

    def test_typed_day_moments_join_the_one_axis(self) -> None:
        """Warm-up and sound check are moments of the same day, so they are
        placed among the run-sheet points rather than opening a second list of
        hours — and they carry no wording of their own, which is why they can
        print in the reader's language where a typed title cannot."""
        self._pin_concert_day()
        self.project.warmup_start = time(18, 40)
        self.project.warmup_end = time(19, 0)
        self.project.soundcheck_start = time(19, 20)
        self.project.save(
            update_fields=["warmup_start", "warmup_end", "soundcheck_start"]
        )

        rows = self._build_context(Audience.CHORISTER, self.singer_part)["day_timeline"]
        self.assertEqual(
            [(row["time"], row["title"]) for row in rows],
            [
                ("18:30", "Zbiórka"),
                ("18:30", "Call & warm-up"),
                ("18:40", "Rozśpiewanie"),
                ("19:15", "Sound check"),
                ("19:20", "Próba akustyczna"),
                ("20:00", "Downbeat"),
                ("20:00", "Początek koncertu"),
            ],
        )
        # An open window is normal — the sound check ends when it ends — so the
        # closing hour qualifies the moment instead of becoming a second row.
        self.assertEqual(rows[2]["description"], "do 19:00")
        self.assertEqual(rows[4]["description"], "")
        # The free-text "Sound check" someone typed is NOT deduplicated against
        # the typed moment: when they agree the repetition costs nothing, and
        # when they disagree the repetition is the finding.
        self.assertEqual(sum(1 for row in rows if "check" in row["title"].lower()), 1)

    def test_a_window_on_the_day_before_opens_the_plan(self) -> None:
        """On a trip the acoustic rehearsal is the evening before, and a window
        sits on the day its own day column names — never on concert day by
        default of its hour."""
        self._pin_concert_day()
        self.project.warmup_start = time(18, 40)
        self.project.soundcheck_start = time(19, 20)
        self.project.soundcheck_day = -1
        self.project.save(
            update_fields=["warmup_start", "soundcheck_start", "soundcheck_day"]
        )

        context = self._build_context(Audience.CHORISTER, self.singer_part)
        rows = context["day_timeline"]
        self.assertEqual(
            [
                row["date_label"] if row["is_day_heading"] else (row["time"], row["title"])
                for row in rows
            ],
            [
                "12.07.2026",
                ("19:20", "Próba akustyczna"),
                "13.07.2026",
                ("18:30", "Zbiórka"),
                ("18:30", "Call & warm-up"),
                ("18:40", "Rozśpiewanie"),
                ("19:15", "Sound check"),
                ("20:00", "Downbeat"),
                ("20:00", "Początek koncertu"),
            ],
        )
        # A plan that reaches past concert day is a trip, and is titled so.
        self.assertTrue(context["is_multi_day_plan"])
        self.assertIn("Plan wyjazdu", self._render(Audience.CHORISTER, self.singer_part))

    def _plan_a_trip(self) -> None:
        """Departure and return for the travelling party, the acoustic
        rehearsal the evening before for everyone."""
        self._pin_concert_day()
        self.project.run_sheet = [
            *self.project.run_sheet,
            {"time": "14:00", "title": "Wyjazd", "day": -1, "travellers_only": True},
            {"time": "09:00", "title": "Powrót", "day": 1, "travellers_only": True},
        ]
        self.project.soundcheck_start = time(19, 20)
        self.project.soundcheck_day = -1
        self.project.save(update_fields=["run_sheet", "soundcheck_start", "soundcheck_day"])

    def test_a_traveller_sheet_opens_at_the_departure(self) -> None:
        """"Zbiórka 18:30" alone lets a traveller conclude they may arrive on
        concert day; the masthead states where their plan starts, and on which
        day, before the call."""
        self._plan_a_trip()
        with translation.override("pl"):
            day_before = DocumentGenerator._day_offset_note(-1)
            day_after = DocumentGenerator._day_offset_note(1)

        facts = self._build_context(Audience.CHORISTER, self.singer_part)["masthead_facts"]
        self.assertEqual(
            [fact["label"] for fact in facts],
            ["Data", "Początek planu", "Zbiórka", "Początek koncertu", "Koniec planu"],
        )
        self.assertEqual((facts[1]["value"], facts[1]["note"]), ("14:00", f"{day_before} · Wyjazd"))
        self.assertEqual((facts[-1]["value"], facts[-1]["note"]), ("09:00", f"{day_after} · Powrót"))

        # The report and the maestro follow the whole plan too.
        report = self._build_context(Audience.PRODUCTION, None)["masthead_facts"]
        self.assertEqual(
            [fact["label"] for fact in report],
            ["Data", "Początek planu", "Zbiórka", "Początek koncertu", "Miejsce"],
        )
        conductor = self._build_context(Audience.CONDUCTOR, None)["masthead_facts"]
        self.assertEqual(conductor[1]["value"], "14:00")

    def test_a_joiner_sheet_starts_where_they_are_due_and_mutes_the_rest(self) -> None:
        """A singer who joins on site is due at the acoustic rehearsal, not at
        the departure, and not on the way back. The travelling party's points
        stay on their sheet, labelled and muted: knowing where the group is
        has value."""
        self._plan_a_trip()
        self.singer_part.joins_on_site = True
        self.singer_part.save(update_fields=["joins_on_site"])
        with translation.override("pl"):
            day_before = DocumentGenerator._day_offset_note(-1)

        context = self._build_context(Audience.CHORISTER, self.singer_part)
        facts = context["masthead_facts"]
        self.assertEqual(
            [fact["label"] for fact in facts],
            ["Data", "Początek planu", "Zbiórka", "Początek koncertu"],
        )
        self.assertEqual(
            (facts[1]["value"], facts[1]["note"]),
            ("19:20", f"{day_before} · Próba akustyczna"),
        )

        points = {
            row["title"]: row for row in context["day_timeline"] if not row["is_day_heading"]
        }
        self.assertTrue(points["Wyjazd"]["travellers_only"])
        self.assertTrue(points["Wyjazd"]["is_muted"])
        self.assertFalse(points["Próba akustyczna"]["is_muted"])
        self.assertIn("dla jadących", self._render(Audience.CHORISTER, self.singer_part))

        # A traveller sees the same label, without the muting.
        traveller_rows = self._build_context(Audience.PRODUCTION, None)["day_timeline"]
        departure = next(row for row in traveller_rows if row.get("title") == "Wyjazd")
        self.assertTrue(departure["travellers_only"])
        self.assertFalse(departure["is_muted"])

    def test_typed_moments_alone_are_a_planned_day(self) -> None:
        """A producer who set only the two windows has planned a day; the
        section must not fall back to "nothing here, go by the masthead"."""
        self._pin_concert_day()
        self.project.run_sheet = []
        self.project.soundcheck_start = time(19, 20)
        self.project.save(update_fields=["run_sheet", "soundcheck_start"])

        self.assertTrue(
            self._build_context(Audience.CHORISTER, self.singer_part)["has_run_sheet"]
        )
        self.assertNotIn(
            "Szczegółowy przebieg dnia",
            self._render(Audience.PRODUCTION, None),
        )

    def test_on_site_card_lists_only_what_was_recorded(self) -> None:
        """Where exactly, once the reader has found the address. A card whose
        whole content is the absence of three facts asks its reader to fix data
        they cannot reach — the report names the gap in its blockers instead."""
        self.assertEqual(
            self._build_context(Audience.CHORISTER, self.singer_part)["onsite_facts"],
            [],
        )

        self.project.entrance_note = "Wejście boczne od Rakowieckiej, brama nr 2"
        self.project.dressing_room_note = "Sala pod wieżą"
        self.project.save(update_fields=["entrance_note", "dressing_room_note"])

        facts = self._build_context(Audience.CHORISTER, self.singer_part)["onsite_facts"]
        self.assertEqual([fact["label"] for fact in facts], ["Wejście", "Garderoba"])
        self.assertIn("brama nr 2", self._render(Audience.CHORISTER, self.singer_part))

    def test_on_site_number_reaches_the_singer_and_the_crew_number_still_does_not(
        self,
    ) -> None:
        """The one contact a forty-voice choir may be handed: typed for this
        concert by the producer, not read off somebody's profile."""
        self.project.onsite_contact_name = "Anna Nowak"
        self.project.onsite_contact_phone = "+48 600 000 000"
        self.project.save(
            update_fields=["onsite_contact_name", "onsite_contact_phone"]
        )

        directory = self._build_context(Audience.CHORISTER, self.singer_part)[
            "contact_directory"
        ]
        self.assertEqual(directory[0]["name"], "Anna Nowak")
        self.assertEqual(directory[0]["phone"], "+48 600 000 000")

        html = self._render(Audience.CHORISTER, self.singer_part)
        self.assertIn("+48 600 000 000", html)
        self.assertNotIn("555999555", html)
        self.assertNotIn("600100100", html)

    def test_report_names_a_missing_on_site_number(self) -> None:
        """The worst thing a call sheet can do is abandon its reader."""
        blockers = [
            blocker["text"]
            for blocker in self._build_context(Audience.PRODUCTION, None)["blockers"]
        ]
        self.assertIn("Brak telefonu na miejscu", blockers)

        self.project.onsite_contact_phone = "+48 600 000 000"
        self.project.save(update_fields=["onsite_contact_phone"])
        blockers = [
            blocker["text"]
            for blocker in self._build_context(Audience.PRODUCTION, None)["blockers"]
        ]
        self.assertNotIn("Brak telefonu na miejscu", blockers)

    def test_performer_sheets_list_no_absent_resources(self) -> None:
        """"Playlista referencyjna — Brak" tells the one reader who can do
        nothing about it that something is missing."""
        self.assertEqual(
            self._build_context(Audience.CHORISTER, self.singer_part)["preparation_assets"],
            [],
        )
        # Management still gets the full coverage picture.
        self.assertTrue(
            self._build_context(Audience.PRODUCTION, None)["preparation_assets"]
        )

    def test_performer_sheets_drop_rehearsals_that_already_happened(self) -> None:
        self.reh_open.date_time = timezone.now() - timedelta(days=3)
        self.reh_open.save(update_fields=["date_time"])

        singer = self._build_context(Audience.CHORISTER, self.singer_part)
        self.assertEqual(len(singer["rehearsal_items"]), 1)
        self.assertEqual(singer["rehearsals_done"], 1)

        # The management sheet is a record and keeps them.
        self.assertEqual(
            len(self._build_context(Audience.PRODUCTION, None)["rehearsal_items"]), 2
        )

    def test_zero_crew_is_not_reported_as_confirmed_support(self) -> None:
        from .models import CrewAssignment

        CrewAssignment.objects.filter(project=self.project).delete()
        html = self._render(Audience.PRODUCTION, None)
        self.assertIn("Brak obsady technicznej", html)
        self.assertNotIn("Wsparcie potwierdzone", html)

    def test_overnight_tour_call_is_not_flagged_as_a_data_error(self) -> None:
        """An evening call for a late-morning concert is ordinary on tour, and
        `crosses_day` exists to print it correctly. A ceiling tight enough to
        flag it would contradict that; the ceiling is a full day."""
        self.project.date_time = self.project.date_time.replace(hour=9, minute=0)
        self.project.call_time = self.project.date_time - timedelta(hours=15)
        self.project.save(update_fields=["date_time", "call_time"])

        ctx = self._build_context(Audience.PRODUCTION, None)
        call_cell = next(
            fact for fact in ctx["masthead_facts"] if fact["label"] == "Zbiórka"
        )
        self.assertEqual(call_cell["note"], "inny dzień")
        self.assertEqual(ctx["call_window_warning"], "")
        self.assertEqual(ctx["call_buffer_label"], "15 h 00 min")

    # --- the split: one day, one report ---------------------------------- #

    def test_day_card_carries_no_report_content(self) -> None:
        """Coverage counters, the invitation queue and past rehearsals are the
        report's job. A day card that carries them makes its reader wade through
        a status report to find an arrival time."""
        Participation.objects.create(
            artist=Artist.objects.create(
                first_name="Cee", last_name="Pending", email="ds-pend@test.pl",
                voice_type=VoiceType.SOPRANO,
            ),
            project=self.project,
            status=Participation.Status.INVITED,
        )
        self.reh_open.date_time = timezone.now() - timedelta(days=3)
        self.reh_open.save(update_fields=["date_time"])

        for audience, recipient in (
            (Audience.CHORISTER, self.singer_part),
            (Audience.CONDUCTOR, None),
            (Audience.PRODUCTION, None),
        ):
            ctx = self._build_context(audience, recipient, DocumentKind.DAY_CARD)
            html = self._render(audience, recipient, DocumentKind.DAY_CARD)
            self.assertEqual(ctx["pending_sections"], [], audience)
            self.assertEqual(ctx["blockers"], [], audience)
            self.assertNotIn("Oczekujące potwierdzenia", html, audience)
            self.assertNotIn("Gotowość materiałów", html, audience)
            self.assertNotIn("Do zamknięcia", html, audience)
            # Only what is still ahead.
            self.assertTrue(all(not item["is_past"] for item in ctx["rehearsal_items"]))

    def test_report_opens_on_what_is_not_closed(self) -> None:
        """A status report exists to produce a blocker list; the audited sheet
        opened on four counters and never said what was missing."""
        Participation.objects.create(
            artist=Artist.objects.create(
                first_name="Cee", last_name="Pending", email="ds-pend@test.pl",
                voice_type=VoiceType.SOPRANO,
            ),
            project=self.project,
            status=Participation.Status.INVITED,
        )
        ctx = self._build_context(Audience.PRODUCTION, None)
        html = self._render(Audience.PRODUCTION, None)

        self.assertIn("Do zamknięcia", html)
        texts = " · ".join(b["text"] for b in ctx["blockers"])
        details = " · ".join(b["detail"] for b in ctx["blockers"])
        # The gap, and then whose it is — a count alone is not actionable.
        self.assertIn("1 zaproszenie bez odpowiedzi", texts)
        self.assertIn("Cee Pending", details)
        self.assertIn("utwory bez nut", texts)
        # The blocker list precedes the coverage band it replaces as an opener.
        self.assertLess(html.index("Do zamknięcia"), html.index("Pokrycie materiałów"))

    def test_coverage_is_one_grid_over_one_denominator(self) -> None:
        """Four counters over four denominators, standing in a row of equal
        boxes, were a matrix pretending to be tiles: the reader had to subtract
        them to find what was missing. Every column is now the same question
        over the programme, and an absent material is an empty cell."""
        coverage = self._build_context(Audience.PRODUCTION, None)["coverage"]
        assert coverage is not None

        self.assertEqual(coverage["labels"], ["Nuty", "Tracki", "Nagranie", "Casting"])
        self.assertEqual(coverage["total"], len(coverage["rows"]))
        self.assertTrue(
            all(len(row["cells"]) == len(coverage["labels"]) for row in coverage["rows"])
        )
        # A total is the column counted over the same rows the grid printed —
        # not a second census with its own idea of the denominator.
        self.assertEqual(
            coverage["totals"],
            [
                sum(1 for row in coverage["rows"] if row["cells"][index])
                for index in range(len(coverage["labels"]))
            ],
        )
        # It is the report's instrument; a day card never carries coverage.
        self.assertIsNone(
            self._build_context(Audience.CHORISTER, self.singer_part)["coverage"]
        )

    def test_printed_resources_are_named_never_drawn_as_buttons(self) -> None:
        """A rounded link-button is invisible on paper and an 8pt tap target on
        a phone. The resource is named, and a QR appears only where the target
        opens without a session — never on the login-gated score."""
        self.project.spotify_playlist_url = "https://open.spotify.com/playlist/test"
        self.project.save(update_fields=["spotify_playlist_url"])

        assets = {
            asset["label"]: asset
            for asset in self._build_context(Audience.PRODUCTION, None)["preparation_assets"]
        }
        self.assertTrue(assets["Playlista referencyjna"]["qr"].startswith("data:image/svg+xml"))
        self.assertEqual(assets["Pełny score projektu"]["qr"], "")

        html = self._render(Audience.PRODUCTION, None)
        self.assertNotIn('class="btn', html)

    def test_report_blocker_list_reports_a_broken_call_window(self) -> None:
        self._move_call_off_the_concert_day()
        texts = " · ".join(
            b["text"] for b in self._build_context(Audience.PRODUCTION, None)["blockers"]
        )
        self.assertIn("20 dni przed koncertem", texts)

    def test_a_singer_never_receives_a_report(self) -> None:
        """The report carries the invitation queue and the crew's private
        numbers. Asking for one on a singer's behalf must degrade to the day
        card — not just trim its section list."""
        ctx = self._build_context(
            Audience.CHORISTER, self.singer_part, DocumentKind.PRODUCTION_REPORT
        )
        self.assertEqual(ctx["kind"], DocumentKind.DAY_CARD.value)
        self.assertFalse(ctx["is_report"])
        self.assertEqual(ctx["blockers"], [])

        html = self._render(
            Audience.CHORISTER, self.singer_part, DocumentKind.PRODUCTION_REPORT
        )
        self.assertNotIn("555999555", html)
        self.assertNotIn("crew-secret@test.pl", html)

    def test_the_report_has_exactly_one_audience(self) -> None:
        """A conductor's report was configured for a stage that never gave it an
        endpoint, and unexercised configuration outlives the reason it was
        written. Asking for one degrades to the card he can actually request."""
        ctx = self._build_context(
            Audience.CONDUCTOR, None, DocumentKind.PRODUCTION_REPORT
        )
        self.assertEqual(ctx["kind"], DocumentKind.DAY_CARD.value)
        self.assertFalse(ctx["is_report"])
        self.assertEqual(ctx["blockers"], [])

    def test_duplicate_roster_name_is_flagged_only_where_it_can_be_merged(self) -> None:
        """Two roster rows under one name are two Artist records for one human.
        The report says so; the day card prints the name plainly, because its
        reader cannot merge a kartoteka and — if they really are two people —
        the repetition is the truth."""
        twin = Artist.objects.create(
            first_name="Ada", last_name="Lovelace", email="ds-twin@test.pl",
            voice_type=VoiceType.ALTO,
        )
        Participation.objects.create(
            artist=twin, project=self.project,
            status=Participation.Status.CONFIRMED,
        )

        report = self._build_context(Audience.PRODUCTION, None)
        alto = next(s for s in report["ensemble_sections"] if s["label"] == "Alt")
        self.assertIn("Ada Lovelace (2 wpisy)", alto["members"])
        self.assertIn(
            "nazwisko występuje", " · ".join(b["text"] for b in report["blockers"])
        )

        day = self._build_context(Audience.CHORISTER, self.singer_part)
        day_alto = next(s for s in day["ensemble_sections"] if s["label"] == "Alt")
        self.assertEqual(day_alto["members"].count("Ada Lovelace"), 2)
        self.assertNotIn("Ada Lovelace (2 wpisy)", day_alto["members"])

    def test_day_sheet_endpoint_serves_the_production_day_card_to_managers(self) -> None:
        """The stage manager runs the day from the day card, not the report."""
        self.client.force_authenticate(user=self.manager)
        with patch(
            "roster.views.DocumentGenerator.generate_call_sheet_pdf", return_value=b"%PDF-"
        ) as render_mock:
            resp = self.client.get(
                f"/api/projects/{self.project.id}/export_day_sheet/?audience=production"
            )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(render_mock.call_args.kwargs["kind"], DocumentKind.DAY_CARD)
        self.assertEqual(render_mock.call_args.kwargs["audience"], Audience.PRODUCTION)

    def test_day_sheet_production_shape_is_refused_to_a_singer(self) -> None:
        """The query parameter is a manager's shortcut, not a way around the
        audience resolver: a singer asking for it still gets their own sheet."""
        self.client.force_authenticate(user=self.singer_user)
        with patch(
            "roster.views.DocumentGenerator.generate_call_sheet_pdf", return_value=b"%PDF-"
        ) as render_mock:
            resp = self.client.get(
                f"/api/projects/{self.project.id}/export_day_sheet/?audience=production"
            )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(render_mock.call_args.kwargs["audience"], Audience.CHORISTER)

    def test_resolve_audience_maps_users(self) -> None:
        from .views import ProjectViewSet

        aud, rec = ProjectViewSet._resolve_day_sheet_audience(self.project, self.singer_user)
        self.assertEqual(aud, Audience.CHORISTER)
        assert rec is not None
        self.assertEqual(rec.id, self.singer_part.id)

        aud, rec = ProjectViewSet._resolve_day_sheet_audience(self.project, self.maestro_user)
        self.assertEqual(aud, Audience.CONDUCTOR)
        self.assertIsNone(rec)

        aud, rec = ProjectViewSet._resolve_day_sheet_audience(self.project, self.outsider_user)
        self.assertIsNone(aud)
        self.assertIsNone(rec)

    # --- i18n (Etap 5) --------------------------------------------------- #

    def _render_through_generator(
        self,
        audience: Audience,
        recipient: Participation | None,
        kind: DocumentKind,
        requester_language: str | None = None,
    ) -> str:
        """The HTML the generator actually hands WeasyPrint.

        Rendering through ``_build_call_sheet_context`` (as every test above
        does) skips the language override, which is the thing under test here —
        so this goes through the public entry point and intercepts the bytes.
        """
        from .views import ProjectViewSet

        parts, crew, program, reh, cast = ProjectViewSet._call_sheet_querysets(self.project)
        captured: dict[str, str] = {}

        def capture(html_string: str, base_url: str | None = None) -> bytes:
            captured["html"] = html_string
            return b"%PDF-"

        with patch(
            "roster.infrastructure.document_generator._render_pdf", side_effect=capture
        ):
            DocumentGenerator.generate_call_sheet_pdf(
                self.project, parts, crew, program, reh, cast,
                audience=audience, recipient=recipient,
                base_url="http://testserver/", kind=kind,
                requester_language=requester_language,
            )
        return captured["html"]

    def test_document_language_is_the_readers_not_the_servers(self) -> None:
        """The ensemble's own conductor is francophone. Before Etap 5 the sheet
        read `SCORE_BOOK_LANG`, so his card could only be French by making every
        singer's card French too."""
        from .infrastructure.document_generator import resolve_document_language

        self.maestro_user.profile.language = "fr"
        self.maestro_user.profile.save(update_fields=["language"])
        self.singer_user.profile.language = "en"
        self.singer_user.profile.save(update_fields=["language"])

        self.assertEqual(
            resolve_document_language(self.project, Audience.CONDUCTOR, None), "fr"
        )
        self.assertEqual(
            resolve_document_language(self.project, Audience.CHORISTER, self.singer_part),
            "en",
        )
        # No named reader: the sheet follows whoever asked for the export.
        self.assertEqual(
            resolve_document_language(
                self.project, Audience.PRODUCTION, None, requester_language="fr"
            ),
            "fr",
        )
        # And falls back to the site language rather than to nothing.
        self.assertEqual(
            resolve_document_language(self.project, Audience.PRODUCTION, None),
            settings.LANGUAGE_CODE,
        )
        # A regional tag is still its base language, not a reason to give up.
        self.assertEqual(
            resolve_document_language(
                self.project, Audience.PRODUCTION, None, requester_language="fr-CA"
            ),
            "fr",
        )

    def test_the_maestros_card_is_rendered_in_his_language(self) -> None:
        """End to end through the generator: the override has to wrap the
        context build too, since most of the wording is composed in Python."""
        self.maestro_user.profile.language = "fr"
        self.maestro_user.profile.save(update_fields=["language"])

        html = self._render_through_generator(
            Audience.CONDUCTOR, None, DocumentKind.DAY_CARD
        )
        self.assertIn('lang="fr"', html)
        self.assertIn("Feuille du chef", html)
        self.assertIn("Convocation", html)
        self.assertIn("Déroulé de la journée", html)
        # Composed in Python, so it only lands in French if the override wraps
        # the context build and not merely the template render.
        self.assertIn("Début du concert", html)
        self.assertNotIn("Przebieg dnia", html)
        self.assertNotIn("Zbiórka", html)

    def test_the_singers_card_is_rendered_in_her_language(self) -> None:
        self.singer_user.profile.language = "fr"
        self.singer_user.profile.save(update_fields=["language"])

        html = self._render_through_generator(
            Audience.CHORISTER, self.singer_part, DocumentKind.DAY_CARD
        )
        self.assertIn('lang="fr"', html)
        self.assertIn("Feuille du choriste", html)
        self.assertIn("Votre rôle", html)
        self.assertNotIn("Twoja rola dzisiaj", html)
        # The vocative is a Polish case, not a name: a French sentence takes the
        # nominative, and the one rule that knows lives in `core.greetings`.
        self.assertIn("Préparé pour vous", html)

    def test_a_polish_reader_still_gets_the_polish_sheet(self) -> None:
        """The catalogs carry the wording the sheet printed before Etap 5, so
        the default render is unchanged rather than newly English."""
        html = self._render_through_generator(
            Audience.PRODUCTION, None, DocumentKind.PRODUCTION_REPORT
        )
        self.assertIn('lang="pl"', html)
        for polish in (
            "Raport produkcji",
            "Do zamknięcia",
            "Pokrycie materiałów",
            "Przebieg dnia",
            "Obsada i podawanie dźwięku",
            "Kontakty",
        ):
            self.assertIn(polish, html)
        # A missing catalog entry surfaces as the English msgid on the page.
        for english in ("Production report", "To close", "Material coverage"):
            self.assertNotIn(english, html)

    def test_polish_numerals_take_all_three_forms(self) -> None:
        """Polish inflects a noun after a numeral three ways, and gettext only
        knows that from the pl catalog: an ngettext whose pl entry is missing
        falls back to the msgid's own two-form English rule and silently prints
        "5 utwory". This walks every plural the generator actually calls, so a
        new one cannot be added without its three forms."""
        import ast
        import inspect

        from django.utils.translation import ngettext

        from .infrastructure import document_generator

        source = inspect.getsource(document_generator)
        pairs: list[tuple[str, str]] = []
        for node in ast.walk(ast.parse(source)):
            if not isinstance(node, ast.Call):
                continue
            name = getattr(node.func, "id", None) or getattr(node.func, "attr", None)
            if name != "ngettext" or len(node.args) < 2:
                continue
            singular_arg, plural_arg = node.args[0], node.args[1]
            if not (
                isinstance(singular_arg, ast.Constant)
                and isinstance(plural_arg, ast.Constant)
            ):
                continue
            singular, plural = singular_arg.value, plural_arg.value
            if isinstance(singular, str) and isinstance(plural, str):
                pairs.append((singular, plural))

        self.assertGreater(len(pairs), 10, "the ngettext scan found almost nothing")
        with translation.override("pl"):
            for one, many in pairs:
                forms = {n: ngettext(one, many, n) for n in (1, 2, 5, 12, 22)}
                self.assertNotEqual(
                    forms[1], one,
                    f"{one!r} falls back to the English msgid at n=1 — no pl entry",
                )
                self.assertNotEqual(
                    forms[5], many,
                    f"{one!r} falls back to the English msgid at n=5 — no pl entry",
                )
                # And the three buckets are the Polish ones, not the English
                # two: 22 ends in 2 and takes the "few" form, while 12 looks
                # like it should and does not.
                self.assertEqual(forms[22], forms[2], f"{one!r}: n=22 is not 'few'")
                self.assertEqual(forms[12], forms[5], f"{one!r}: n=12 is not 'many'")

    def test_msgids_built_from_a_dict_are_in_the_catalog(self) -> None:
        """`_LANGUAGE_NAMES` and `_COVERAGE_COLUMNS` reach gettext through a
        variable, so no source scanner (`makemessages` included) can see them.
        Nothing but this test stands between them and an English word printed
        mid-sentence on a Polish sheet."""
        from django.utils.translation import pgettext

        from .infrastructure.document_generator import (
            _COVERAGE_COLUMNS,
            _LANGUAGE_NAMES,
        )

        # Spelled out rather than derived: "Casting" is a loanword and its
        # Polish is itself, so "translated differs from the msgid" cannot be the
        # test. A new column added without its catalog entry fails on the
        # lookup below, which is the same failure with a clearer message.
        expected_columns = {
            "Score": "Nuty",
            "Tracks": "Tracki",
            "Recording": "Nagranie",
            "Casting": "Casting",
        }
        with translation.override("pl"):
            for msgid in _LANGUAGE_NAMES.values():
                self.assertNotEqual(
                    pgettext("sung language", msgid), msgid,
                    f"sung language {msgid!r} has no pl entry",
                )
            for _key, msgid in _COVERAGE_COLUMNS:
                self.assertEqual(
                    pgettext("coverage column", msgid), expected_columns[msgid],
                    f"coverage column {msgid!r} has no pl entry",
                )

    def test_the_sung_language_context_keeps_the_metaline_lower_case(self) -> None:
        """The panel already translates "Polish" — as a capitalised label. In a
        piece's metaline that reads as a heading, which is why these msgids
        carry their own context rather than reusing that entry."""
        from .infrastructure.document_generator import DocumentGenerator

        with translation.override("pl"):
            self.assertEqual(
                DocumentGenerator._format_language("la-pl"), "łacina / polski"
            )
        with translation.override("fr"):
            self.assertEqual(
                DocumentGenerator._format_language("la-pl"), "latin / polonais"
            )


class DayTimelineContractTests(SimpleTestCase):
    """The printed day and the edited day must be the same day.

    The concert day is merged twice — here for the PDF, and in
    ``frontend/src/features/projects/lib/dayTimeline.ts`` for the live editor,
    which cannot call this one because it orders a list the user is still typing
    into. Both suites replay ``day_timeline_cases.json``, so the two can only
    drift apart through a red test on one side or the other.

    The fixture is narrower than either implementation on purpose: its points
    are ALREADY sorted and its times are zero-padded, because that is all the
    merge itself promises. Ordering stored rows belongs to
    :func:`normalize_run_sheet` (asserted separately, in the document suite);
    the editor sorts on commit instead, so that a half-typed time cannot yank
    the row under the cursor to the top of the day.
    """

    @staticmethod
    def _load_cases() -> list[dict]:
        import json
        from pathlib import Path

        fixture = (
            Path(__file__).resolve().parent / "domain" / "day_timeline_cases.json"
        )
        return json.loads(fixture.read_text(encoding="utf-8"))["cases"]

    @staticmethod
    def _to_datetime(value: str | None):
        import zoneinfo

        if not value:
            return None
        return datetime.fromisoformat(value).replace(
            tzinfo=zoneinfo.ZoneInfo("Europe/Warsaw")
        )

    def test_merge_matches_the_shared_fixture(self) -> None:
        from .domain.day_timeline import (
            RunSheetPoint,
            TimelineEntryKind,
            build_day_timeline,
            resolve_call_window,
        )

        cases = self._load_cases()
        self.assertGreater(len(cases), 0)

        for case in cases:
            with self.subTest(case=case["name"]):
                window = resolve_call_window(
                    self._to_datetime(case["callTime"]),
                    self._to_datetime(case["concertTime"]),
                    "Europe/Warsaw",
                )
                points = [
                    RunSheetPoint(
                        time=point.get("time", ""),
                        title=point["title"],
                        description="",
                        location_id="",
                        day=point.get("day", 0),
                    )
                    for point in case["points"]
                ]
                entries = build_day_timeline(points, window)
                self.assertEqual(
                    [
                        entry.point.title
                        if entry.kind is TimelineEntryKind.POINT and entry.point
                        else entry.kind.value
                        for entry in entries
                    ],
                    case["expected"],
                )


class TripPlanDomainTests(SimpleTestCase):
    """A plan that spans days: an out-of-town concert leaves the day before.

    Every point sits on a day counted from concert day, read out of
    unvalidated JSON, and the plan's ordering, placement and bounds all follow
    that day before the clock.
    """

    WARSAW = "Europe/Warsaw"

    @classmethod
    def _at(cls, year: int, month: int, day: int, hour: int, minute: int) -> datetime:
        import zoneinfo

        return datetime(
            year, month, day, hour, minute, tzinfo=zoneinfo.ZoneInfo(cls.WARSAW)
        )

    def test_day_is_an_integer_in_range_and_anything_else_is_concert_day(self) -> None:
        from .domain.day_timeline import normalize_run_sheet

        points = normalize_run_sheet([
            {"time": "10:00", "title": "in range", "day": -1},
            {"time": "10:00", "title": "upper edge", "day": 3},
            {"time": "10:00", "title": "boolean", "day": True},
            {"time": "10:00", "title": "string", "day": "-1"},
            {"time": "10:00", "title": "float", "day": -1.0},
            {"time": "10:00", "title": "below range", "day": -4},
            {"time": "10:00", "title": "above range", "day": 4},
            {"time": "10:00", "title": "missing"},
        ])
        self.assertEqual(
            {point.title: point.day for point in points},
            {
                "in range": -1,
                "upper edge": 3,
                "boolean": 0,
                "string": 0,
                "float": 0,
                "below range": 0,
                "above range": 0,
                "missing": 0,
            },
        )

    def test_travellers_only_is_read_only_from_a_real_true(self) -> None:
        from .domain.day_timeline import normalize_run_sheet

        points = normalize_run_sheet([
            {"time": "10:00", "title": "true", "travellers_only": True},
            {"time": "10:00", "title": "string", "travellers_only": "true"},
            {"time": "10:00", "title": "one", "travellers_only": 1},
            {"time": "10:00", "title": "missing"},
        ])
        self.assertEqual(
            {point.title: point.travellers_only for point in points},
            {"true": True, "string": False, "one": False, "missing": False},
        )

    def test_stored_points_order_by_day_then_clock(self) -> None:
        """An unreadable time sorts last within its own day, not after the
        whole trip: the day was picked from a list and is always meaningful."""
        from .domain.day_timeline import normalize_run_sheet

        points = normalize_run_sheet([
            {"time": "09:00", "title": "Śniadanie"},
            {"time": "po próbie", "title": "Kolacja", "day": -1},
            {"time": "8:00", "title": "Powrót", "day": 1},
            {"time": "20:00", "title": "Hotel", "day": -1},
            {"time": "14:00", "title": "Wyjazd", "day": -1},
        ])
        self.assertEqual(
            [point.title for point in points],
            ["Wyjazd", "Hotel", "Kolacja", "Śniadanie", "Powrót"],
        )

    def test_a_point_the_day_before_is_placed_among_that_days_anchors(self) -> None:
        from .domain.day_timeline import (
            TimelineEntryKind,
            build_day_timeline,
            normalize_run_sheet,
            resolve_call_window,
        )

        window = resolve_call_window(
            self._at(2026, 10, 10, 19, 0), self._at(2026, 10, 11, 13, 30), self.WARSAW
        )
        points = normalize_run_sheet([
            {"time": "14:00", "title": "Wyjazd", "day": -1},
            {"time": "21:00", "title": "Kolacja", "day": -1},
            {"time": "08:00", "title": "Śniadanie"},
        ])
        entries = build_day_timeline(points, window)
        self.assertEqual(
            [
                entry.point.title if entry.point else entry.kind.value
                for entry in entries
            ],
            ["Wyjazd", "call", "Kolacja", "Śniadanie", "concert"],
        )
        self.assertEqual(
            [entry.day_offset for entry in entries], [-1, -1, -1, 0, 0]
        )
        self.assertIs(entries[1].kind, TimelineEntryKind.CALL)

    def test_a_point_without_a_time_stays_on_its_own_day(self) -> None:
        """A time mid-edit inherits its predecessor's position, but never
        leaves its day: every surface heads the plan by day, and an entry on a
        neighbouring day would split its day's group in two."""
        from .domain.day_timeline import RunSheetPoint, build_day_timeline, resolve_call_window

        window = resolve_call_window(
            self._at(2026, 10, 10, 19, 0), self._at(2026, 10, 11, 13, 30), self.WARSAW
        )

        def point(title: str, time_value: str, day: int) -> RunSheetPoint:
            return RunSheetPoint(
                time=time_value, title=title, description="", location_id="", day=day
            )

        # The first point of the plan, on the day before, with no time yet:
        # it opens its own day rather than sliding to concert-day midnight.
        entries = build_day_timeline(
            [point("Zbiórka na dworcu", "", -1), point("Śniadanie", "08:00", 0)],
            window,
        )
        self.assertEqual(
            [entry.point.title if entry.point else entry.kind.value for entry in entries],
            ["Zbiórka na dworcu", "call", "Śniadanie", "concert"],
        )

        # The return the day after, not yet timed, follows a lunch before the
        # downbeat: it opens the day after instead of taking the lunch's hour
        # on concert day, which would print it before the concert.
        entries = build_day_timeline(
            [point("Obiad", "12:00", 0), point("Powrót", "", 1)], window
        )
        self.assertEqual(
            [entry.point.title if entry.point else entry.kind.value for entry in entries],
            ["call", "Obiad", "concert", "Powrót"],
        )

    def test_plan_bounds_follow_the_reader_across_a_dst_change(self) -> None:
        """Departure on Saturday 24.10.2026 (CEST), concert on Sunday 25.10.2026
        after the clocks go back (CET). Each wall-clock time takes the offset of
        its own date; the concert's offset applied to Saturday would move the
        departure by an hour."""
        from datetime import UTC

        from .domain.day_timeline import (
            DayWindow,
            normalize_run_sheet,
            plan_bounds,
            resolve_call_window,
        )

        window = resolve_call_window(
            self._at(2026, 10, 25, 12, 0), self._at(2026, 10, 25, 13, 30), self.WARSAW
        )
        points = normalize_run_sheet([
            {"time": "14:00", "title": "Wyjazd", "day": -1, "travellers_only": True},
            {"time": "22:30", "title": "Kolacja", "day": -1, "travellers_only": True},
            {"time": "", "title": "Hotel", "day": -1, "travellers_only": True},
            {"time": "18:00", "title": "Powrót", "travellers_only": True},
        ])
        day_windows = {
            "warmup": DayWindow(start=time(11, 0), end=time(11, 45), day=0),
            "soundcheck": DayWindow(start=time(19, 15), end=time(22, 0), day=-1),
        }

        traveller = plan_bounds(points, window, day_windows, include_travellers_only=True)
        assert traveller is not None
        self.assertEqual(traveller.start, datetime(2026, 10, 24, 12, 0, tzinfo=UTC))
        self.assertEqual(traveller.start.utcoffset(), timedelta(hours=2))
        assert traveller.end is not None
        self.assertEqual(traveller.end, datetime(2026, 10, 25, 17, 0, tzinfo=UTC))
        self.assertEqual(traveller.end.utcoffset(), timedelta(hours=1))
        # The bounds say what opens and closes the plan, so a surface that
        # states the hour can say what happens then.
        assert traveller.first.point is not None and traveller.last is not None
        self.assertEqual(traveller.first.point.title, "Wyjazd")
        self.assertEqual(traveller.first.day_offset, -1)
        self.assertTrue(traveller.opens_before_call)
        assert traveller.last.point is not None
        self.assertEqual(traveller.last.point.title, "Powrót")

        # A singer who joins on site starts at the acoustic rehearsal, and the
        # return is not theirs, so nothing is planned for them after the
        # downbeat and no end is invented.
        joiner = plan_bounds(points, window, day_windows, include_travellers_only=False)
        assert joiner is not None
        self.assertEqual(joiner.start, datetime(2026, 10, 24, 17, 15, tzinfo=UTC))
        self.assertEqual(joiner.first.window, "soundcheck")
        self.assertTrue(joiner.opens_before_call)
        self.assertIsNone(joiner.end)

    def test_plan_bounds_on_a_one_day_plan(self) -> None:
        from .domain.day_timeline import DayWindow, plan_bounds, resolve_call_window

        window = resolve_call_window(
            self._at(2026, 7, 13, 18, 30), self._at(2026, 7, 13, 20, 0), self.WARSAW
        )
        bounds = plan_bounds(
            [], window, {"soundcheck": DayWindow(start=None, end=None, day=-1)},
            include_travellers_only=False,
        )
        assert bounds is not None
        # An unplanned window counts for nothing, whatever its day column says.
        self.assertEqual(bounds.start, self._at(2026, 7, 13, 18, 30))
        self.assertIsNone(bounds.end)
        # The call opens the plan, so there is nothing before it to state.
        self.assertTrue(bounds.first.is_anchor)
        self.assertFalse(bounds.opens_before_call)

        no_concert = resolve_call_window(None, None, self.WARSAW)
        self.assertIsNone(plan_bounds([], no_concert, {}, include_travellers_only=True))

    def test_the_call_wins_a_tie_with_a_point_at_its_minute(self) -> None:
        """A one-day run sheet often opens with a point at the call's own
        minute ("18:30 Zbiórka i rozśpiewanie"). That is the call, not a plan
        that opens before it."""
        from .domain.day_timeline import normalize_run_sheet, plan_bounds, resolve_call_window

        window = resolve_call_window(
            self._at(2026, 7, 13, 18, 30), self._at(2026, 7, 13, 20, 0), self.WARSAW
        )
        points = normalize_run_sheet([
            {"time": "18:30", "title": "Zbiórka i rozśpiewanie"},
            {"time": "20:00", "title": "Wejście na scenę"},
        ])
        bounds = plan_bounds(points, window, {}, include_travellers_only=True)
        assert bounds is not None
        self.assertFalse(bounds.opens_before_call)
        # A point at the downbeat's minute does not end the plan after it.
        self.assertIsNone(bounds.last)

    def test_a_call_that_cannot_be_stated_does_not_bound_the_plan(self) -> None:
        """A call typed on the wrong date, or after the downbeat, is a fault the
        sheet already refuses to state; it must not open the plan weeks early
        or close it on an hour nobody planned."""
        from .domain.day_timeline import (
            CallWindowProblem,
            plan_bounds,
            resolve_call_window,
        )

        concert = self._at(2026, 10, 11, 13, 30)
        for call, problem in (
            (self._at(2026, 9, 20, 12, 0), CallWindowProblem.IMPLAUSIBLE),
            (self._at(2026, 10, 11, 21, 0), CallWindowProblem.NOT_BEFORE),
        ):
            with self.subTest(problem=problem):
                window = resolve_call_window(call, concert, self.WARSAW)
                self.assertIs(window.problem, problem)
                bounds = plan_bounds([], window, {}, include_travellers_only=True)
                assert bounds is not None
                self.assertEqual(bounds.start, concert)
                self.assertIsNone(bounds.end)


class ArtistDuplicateMergeTests(APITestCase):
    """
    Two `Artist` rows for one human: possible because uniqueness is on the
    e-mail column alone, and first observed on a printed call sheet, which
    listed one singer twice in a voice section and counted her as two. Detection
    reports candidates; the merge is what the roster was missing entirely.
    """

    def setUp(self) -> None:
        from archive.models import Composer, Piece
        from core.constants import VoiceLine

        self.voice_line = VoiceLine.ALTO_1

        User = get_user_model()
        self.manager = User.objects.create_user(
            username="mgr-merge", email="mgr-merge@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)

        self.primary = Artist.objects.create(
            first_name="Pia", last_name="Vućemilović",
            email="pia@example.com", voice_type=VoiceType.MEZZO,
            phone_number="+48 600 100 200",
        )
        self.twin = Artist.objects.create(
            first_name="Pia", last_name="Vucemilovic",
            email="pia.v@example.com", voice_type=VoiceType.MEZZO,
            phone_number="600 100 200",
        )

        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=7),
            timezone="Europe/Warsaw",
        )
        composer = Composer.objects.create(first_name="Wolfgang", last_name="Mozart")
        self.piece = Piece.objects.create(title="Lacrimosa", composer=composer)
        ProgramItem.objects.create(project=self.project, piece=self.piece, order=1)

        self.primary_part = Participation.objects.create(
            artist=self.primary, project=self.project,
            status=Participation.Status.INVITED,
        )
        self.twin_part = Participation.objects.create(
            artist=self.twin, project=self.project,
            status=Participation.Status.CONFIRMED,
        )
        self.twin_fee = price(self.project, participation=self.twin_part, amount="300")
        ProjectPieceCasting.objects.create(
            participation=self.twin_part, piece=self.piece,
            voice_line=self.voice_line, gives_pitch=True,
        )

        self.client.force_authenticate(user=self.manager)

    # --- detection ------------------------------------------------------ #

    def test_a_shared_number_is_found_across_a_stroked_letter(self) -> None:
        """`ł`/`ć` and a trunk prefix are the two ways one person becomes two
        rows that no comparison in the system can see through."""
        groups = find_duplicate_groups()
        self.assertEqual([group.signal for group in groups], [DuplicateSignal.PHONE])
        self.assertEqual(
            set(groups[0].artist_ids),
            {str(self.primary.pk), str(self.twin.pk)},
        )

    def test_one_pair_is_reported_once_under_its_strongest_signal(self) -> None:
        """The pair already collides on the phone; folding the names together
        must not report the same two rows a second time."""
        self.twin.last_name = "Vućemilović"
        self.twin.save(update_fields=["last_name"])

        groups = find_duplicate_groups()
        self.assertEqual(len(groups), 1)
        self.assertEqual(groups[0].signal, DuplicateSignal.PHONE)

    def test_an_archived_row_is_not_reported_again(self) -> None:
        """Archiving is how a resolved duplicate leaves the roster; re-reporting
        it forever would make the list impossible to bring to zero."""
        ArtistHRService.archive_artist(self.twin)
        self.assertEqual(find_duplicate_groups(), [])

    # --- merge ---------------------------------------------------------- #

    def test_merge_folds_a_project_both_rows_sing(self) -> None:
        """The normal case for a duplicate anyone notices: both rows invited to
        one concert, so the person is on the riser twice."""
        report = ArtistHRService.merge_artists(self.primary, self.twin)

        self.assertEqual(report.participations_folded, 1)
        self.assertEqual(report.participations_moved, 0)
        self.assertEqual(report.castings_moved, 1)

        self.assertEqual(
            Participation.objects.filter(project=self.project).count(), 1
        )
        surviving = Participation.objects.get(project=self.project)
        self.assertEqual(surviving.artist_id, self.primary.pk)
        # The answer given on either row is the person's answer.
        self.assertEqual(surviving.status, Participation.Status.CONFIRMED)
        self.assertEqual(report.statuses_upgraded, 1)
        # A fee the survivor never had is inherited rather than lost, and the
        # ledger logs which seat it moved from.
        self.assertEqual(CostItem.objects.get(participation=surviving).pk, self.twin_fee.pk)
        self.assertEqual(report.fee_conflicts, ())
        self.assertTrue(
            FinanceEvent.objects.filter(
                subject_id=self.twin_fee.pk, action=FinanceAction.DETAILS_CHANGED,
                before__participation=str(self.twin_part.pk),
            ).exists()
        )
        self.assertEqual(surviving.castings.count(), 1)

    def test_merge_moves_every_named_and_legacy_solo(self) -> None:
        ProjectPieceCasting.objects.create(
            participation=self.twin_part, piece=self.piece,
            voice_line='SOLO', notes='Legacy solo',
        )
        for position in range(2):
            ProjectSoloAssignment.objects.create(
                project=self.project, piece=self.piece,
                participation=self.twin_part, position=position,
                label=f'Passage {position}',
            )
        ArtistHRService.merge_artists(self.primary, self.twin)
        self.assertEqual(ProjectSoloAssignment.objects.filter(
            participation=self.primary_part
        ).count(), 2)
        self.assertTrue(ProjectPieceCasting.objects.filter(
            participation=self.primary_part, voice_line='SOLO', notes='Legacy solo'
        ).exists())

    def test_merge_reports_a_fee_it_refused_to_choose_between(self) -> None:
        """Money is not something a cleanup averages: the survivor keeps its own
        and the report says where to go and look."""
        own = price(self.project, participation=self.primary_part, amount="250")

        report = ArtistHRService.merge_artists(self.primary, self.twin)

        self.assertEqual(report.fee_conflicts, ("Requiem",))
        self.assertEqual(CostItem.objects.get(participation=self.primary_part).pk, own.pk)
        self.assertEqual(CostItem.objects.get(pk=self.twin_fee.pk).participation_id, self.twin_part.pk)

    def test_merge_leaves_a_fee_in_a_closed_budget_where_it_is(self) -> None:
        """A closed budget is settled history; the merge does not refuse, it
        leaves the fee on the folded seat and says where it is."""
        ProjectBudget.objects.filter(project=self.project).update(status=BudgetStatus.CLOSED)

        report = ArtistHRService.merge_artists(self.primary, self.twin)

        self.assertEqual(report.fee_conflicts, ("Requiem",))
        self.assertEqual(CostItem.objects.get(pk=self.twin_fee.pk).participation_id, self.twin_part.pk)

    def test_merge_moves_a_project_the_survivor_was_not_in(self) -> None:
        other = Project.objects.create(
            title="Vespers", date_time=timezone.now() + timedelta(days=20),
            timezone="Europe/Warsaw", conductor=self.twin,
        )
        Participation.objects.create(
            artist=self.twin, project=other, status=Participation.Status.CONFIRMED
        )

        report = ArtistHRService.merge_artists(self.primary, self.twin)

        self.assertEqual(report.participations_moved, 1)
        self.assertEqual(report.projects_conducted, 1)
        other.refresh_from_db()
        self.assertEqual(other.conductor_id, self.primary.pk)
        self.assertTrue(
            Participation.objects.filter(project=other, artist=self.primary).exists()
        )

    def test_merge_retires_the_absorbed_row_through_the_archive(self) -> None:
        """Nothing is deleted: the emptied row leaves by the same door as any
        departure, so its record survives and its account stops signing in."""
        user = get_user_model().objects.create_user(
            username="twin-acct", email="pia.v@example.com"
        )
        user.set_unusable_password()
        user.save(update_fields=["password"])
        self.twin.user = user
        self.twin.save(update_fields=["user"])

        ArtistHRService.merge_artists(self.primary, self.twin)

        twin = Artist.all_objects.get(pk=self.twin.pk)
        self.assertTrue(twin.is_deleted)
        self.assertFalse(twin.is_active)
        user.refresh_from_db()
        self.assertFalse(user.is_active)

    def test_merge_refuses_a_duplicate_somebody_has_signed_into(self) -> None:
        """A usable password means a human uses that login. Choosing which of
        two live accounts dies is an account decision, not a roster cleanup."""
        user = get_user_model().objects.create_user(
            username="twin-live", email="pia.v@example.com", password="real-pw-123"
        )
        self.twin.user = user
        self.twin.save(update_fields=["user"])

        with self.assertRaises(ActivatedArtistMergeException):
            ArtistHRService.merge_artists(self.primary, self.twin)

        self.assertFalse(Artist.all_objects.get(pk=self.twin.pk).is_deleted)

    def test_merge_refuses_to_absorb_into_an_archived_row(self) -> None:
        ArtistHRService.archive_artist(self.primary)
        with self.assertRaises(ArtistMergeException):
            ArtistHRService.merge_artists(
                Artist.all_objects.get(pk=self.primary.pk), self.twin
            )

    def test_the_sheet_stops_printing_one_singer_twice(self) -> None:
        """Where this thread started: the roster annotation and the blocker line
        exist because the document must not let a duplicate pass unnoticed —
        merging is what makes them go quiet."""
        from .views import ProjectViewSet

        for participation in (self.primary_part, self.twin_part):
            participation.status = Participation.Status.CONFIRMED
            participation.save(update_fields=["status"])
        self.twin.last_name = "Vućemilović"
        self.twin.save(update_fields=["last_name"])

        def report_context() -> dict:
            parts, crew, program, reh, cast = ProjectViewSet._call_sheet_querysets(
                self.project
            )
            return DocumentGenerator._build_call_sheet_context(
                project=self.project, participations=parts, crew=crew, program=program,
                rehearsals=reh, castings=cast, audience=Audience.PRODUCTION,
                recipient=None, base_url="http://testserver/",
                kind=DocumentKind.PRODUCTION_REPORT,
            )

        before = report_context()
        self.assertEqual(before["metrics"]["cast_confirmed"], 2)
        self.assertIn(
            "2 wpisy", before["ensemble_sections"][0]["members"][0]
        )

        ArtistHRService.merge_artists(self.primary, self.twin)

        after = report_context()
        self.assertEqual(after["metrics"]["cast_confirmed"], 1)
        self.assertEqual(after["ensemble_sections"][0]["members"], ["Pia Vućemilović"])
        self.assertNotIn(
            "Pia Vućemilović",
            " ".join(blocker["detail"] for blocker in after["blockers"]),
        )

    # --- API ------------------------------------------------------------ #

    def test_merge_endpoint_is_manager_only(self) -> None:
        singer_user = get_user_model().objects.create_user(
            username="singer-merge", email="singer-merge@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=singer_user, role=AppRole.ARTIST)
        self.client.force_authenticate(user=singer_user)

        resp = self.client.post(
            f"/api/artists/{self.primary.id}/merge/",
            {"duplicate_id": str(self.twin.id)},
            format="json",
        )
        self.assertEqual(resp.status_code, 403)

    def test_duplicates_endpoint_returns_the_rows_it_is_asking_about(self) -> None:
        resp = self.client.get("/api/artists/duplicates/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(len(resp.data), 1)
        self.assertEqual(resp.data[0]["signal"], "phone")
        self.assertEqual(
            {entry["id"] for entry in resp.data[0]["artists"]},
            {str(self.primary.id), str(self.twin.id)},
        )

    def test_merge_endpoint_reports_what_it_moved(self) -> None:
        resp = self.client.post(
            f"/api/artists/{self.primary.id}/merge/",
            {"duplicate_id": str(self.twin.id)},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.data["merged"]["participations_folded"], 1)
        self.assertEqual(resp.data["merged"]["castings_moved"], 1)
        self.assertEqual(resp.data["artist"]["id"], str(self.primary.id))

    def test_merge_endpoint_rejects_a_missing_duplicate(self) -> None:
        resp = self.client.post(
            f"/api/artists/{self.primary.id}/merge/", {}, format="json"
        )
        self.assertEqual(resp.status_code, 400)


class ArtistLifecycleStateTests(APITestCase):
    """
    Cover for the roster's active/archived state being a single fact rather than
    three flags that can disagree. `Artist.is_active` is what every roster surface
    renders, `is_deleted` is what the default manager filters on, and the account's
    `is_active` is the login gate — an artist shown as archived while still able to
    sign in is the outcome these guarantee against.
    """

    @patch(EMAIL_TASK)
    def setUp(self, _enqueue_mock) -> None:
        User = get_user_model()
        self.manager = User.objects.create_user(
            username="mgr-lifecycle", email="mgr-lifecycle@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)

        dto = ArtistCreateDTO(
            first_name="Grace", last_name="Hopper",
            email="grace-lifecycle@example.com", voice_type="ALT",
        )
        with self.captureOnCommitCallbacks(execute=True):
            self.artist = ArtistHRService.provision_artist(dto)

        # An activated singer: the login gate starts open, so revoking it is observable.
        assert self.artist.user is not None
        self.artist.user.set_password("activated-pw")
        self.artist.user.is_active = True
        self.artist.user.save(update_fields=["password", "is_active"])

        self.client.force_authenticate(user=self.manager)

    def _reload(self) -> Artist:
        artist = Artist.all_objects.get(pk=self.artist.pk)
        if artist.user is not None:
            artist.user.refresh_from_db()
        return artist

    def test_archive_moves_all_three_markers_together(self):
        ArtistHRService.archive_artist(self.artist)

        artist = self._reload()
        self.assertFalse(artist.is_active)
        self.assertTrue(artist.is_deleted)
        assert artist.user is not None
        self.assertFalse(artist.user.is_active)

    def test_restore_inverts_all_three_markers(self):
        ArtistHRService.archive_artist(self.artist)
        ArtistHRService.restore_artist(Artist.all_objects.get(pk=self.artist.pk))

        artist = self._reload()
        self.assertTrue(artist.is_active)
        self.assertFalse(artist.is_deleted)
        assert artist.user is not None
        self.assertTrue(artist.user.is_active)

    def test_patch_cannot_revoke_access_behind_the_services_back(self):
        """`is_active` is lifecycle state, not a profile field: a plain PATCH must
        not be able to present somebody as archived while their login stays open."""
        resp = self.client.patch(
            f"/api/artists/{self.artist.id}/", {"is_active": False}, format="json"
        )
        self.assertEqual(resp.status_code, 200)

        artist = self._reload()
        self.assertTrue(artist.is_active)
        assert artist.user is not None
        self.assertTrue(artist.user.is_active)

    def test_patch_cannot_soft_delete_bypassing_the_archive_service(self):
        resp = self.client.patch(
            f"/api/artists/{self.artist.id}/", {"is_deleted": True}, format="json"
        )
        self.assertEqual(resp.status_code, 200)
        self.assertFalse(self._reload().is_deleted)

    def test_patch_cannot_relink_the_identity(self):
        original_user_id = self.artist.user_id
        resp = self.client.patch(
            f"/api/artists/{self.artist.id}/", {"user": self.manager.id}, format="json"
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(self._reload().user_id, original_user_id)

    def test_patch_cannot_forge_the_invite_dispatch_trail(self):
        stamp = "2020-01-01T00:00:00Z"
        resp = self.client.patch(
            f"/api/artists/{self.artist.id}/",
            {"activation_email_sent_at": stamp}, format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.assertNotEqual(
            self._reload().activation_email_sent_at,
            datetime(2020, 1, 1, tzinfo=UTC),
        )

    def test_patch_still_writes_ordinary_profile_fields(self):
        """The lock-down must not cost the manager their actual editing job."""
        resp = self.client.patch(
            f"/api/artists/{self.artist.id}/",
            {"first_name": "Grazyna", "sight_reading_skill": 4}, format="json",
        )
        self.assertEqual(resp.status_code, 200)

        artist = self._reload()
        self.assertEqual(artist.first_name, "Grazyna")
        self.assertEqual(artist.sight_reading_skill, 4)

    def test_archived_artist_stays_editable(self):
        """Detail routes must reach archived records: correcting or inspecting
        somebody after they were archived is why the row is kept at all."""
        ArtistHRService.archive_artist(self.artist)

        resp = self.client.patch(
            f"/api/artists/{self.artist.id}/", {"first_name": "Grazyna"}, format="json"
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(self._reload().first_name, "Grazyna")

    def test_archived_artists_are_absent_from_the_default_list(self):
        """The default list feeds the pickers, where an archived singer must never
        be offered."""
        ArtistHRService.archive_artist(self.artist)

        resp = self.client.get("/api/artists/")
        self.assertEqual(resp.status_code, 200)
        self.assertNotIn(str(self.artist.id), [row["id"] for row in resp.data])

    def test_roster_can_opt_into_archived_artists(self):
        """Without this the restore action can never be aimed: an archived singer
        would be invisible on every surface."""
        ArtistHRService.archive_artist(self.artist)

        resp = self.client.get("/api/artists/?include_archived=true")
        self.assertEqual(resp.status_code, 200)
        rows = {row["id"]: row for row in resp.data}
        self.assertIn(str(self.artist.id), rows)
        self.assertFalse(rows[str(self.artist.id)]["is_active"])

    def test_non_manager_cannot_opt_into_archived_artists(self):
        ArtistHRService.archive_artist(self.artist)

        User = get_user_model()
        outsider = User.objects.create_user(
            username="outsider-lifecycle", email="outsider-lifecycle@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=outsider, role=AppRole.ARTIST)
        self.client.force_authenticate(user=outsider)

        resp = self.client.get("/api/artists/?include_archived=true")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(list(resp.data), [])

    @patch(EMAIL_TASK)
    def test_account_erasure_leaves_the_row_archived_like_archiving_does(self, _enqueue_mock):
        """Erasure soft-deletes the row; without `is_active` moving with it, the
        roster's archived view showed an erased singer as active."""
        from core.dtos import UserAccountDeletionDTO
        from core.services import UserIdentityService

        assert self.artist.user is not None
        with self.captureOnCommitCallbacks(execute=True):
            UserIdentityService.process_account_soft_deletion(
                self.artist.user, UserAccountDeletionDTO(current_password="activated-pw"),
            )

        artist = self._reload()
        self.assertFalse(artist.is_active)
        self.assertTrue(artist.is_deleted)


class ArtistPermanentDeletionTests(APITestCase):
    """
    The one place a roster entry leaves for good: the admin's delete, for a row
    that should not exist at all (a test entry, a demo, a person who wants no
    trace). Archiving remains the departure; this takes the seats, castings,
    attendance and conversations with it and erases the login.
    """

    @patch(EMAIL_TASK)
    def setUp(self, _enqueue_mock) -> None:
        from archive.models import Composer, Piece
        from core.constants import VoiceLine
        from messaging.models import Thread

        from .models import Attendance

        User = get_user_model()
        self.admin_user = User.objects.create_superuser(
            username="root-delete", email="root-delete@test.pl", password="pw123456"
        )

        dto = ArtistCreateDTO(
            first_name="Demo", last_name="Singer",
            email="demo-delete@example.com", voice_type="BAS",
        )
        with self.captureOnCommitCallbacks(execute=True):
            self.artist = ArtistHRService.provision_artist(dto)
        assert self.artist.user is not None
        self.user = self.artist.user
        self.user.set_password("activated-pw")
        self.user.is_active = True
        self.user.save(update_fields=["password", "is_active"])

        self.project = Project.objects.create(
            title="Gaudete", date_time=timezone.now() + timedelta(days=20),
            timezone="Europe/Warsaw",
        )
        composer = Composer.objects.create(first_name="Anton", last_name="Bruckner")
        piece = Piece.objects.create(title="Os justi", composer=composer)
        ProgramItem.objects.create(project=self.project, piece=piece, order=1)

        self.seat = Participation.objects.create(
            artist=self.artist, project=self.project,
            status=Participation.Status.CONFIRMED,
        )
        ProjectPieceCasting.objects.create(
            participation=self.seat, piece=piece, voice_line=VoiceLine.BASS_1,
        )
        rehearsal = Rehearsal.objects.create(
            project=self.project, date_time=timezone.now() + timedelta(days=5),
        )
        Attendance.objects.create(
            rehearsal=rehearsal, participation=self.seat, status=Attendance.Status.PRESENT,
        )
        self.solo = ProjectSoloAssignment.objects.create(
            project=self.project, piece=piece, position=0,
            label="Bass solo", participation=self.seat,
        )
        self.thread = Thread.objects.create(artist=self.artist, subject="Nuty")

    def _archive(self) -> None:
        ArtistHRService.archive_artist(Artist.all_objects.get(pk=self.artist.pk))
        self.artist = Artist.all_objects.select_related("user").get(pk=self.artist.pk)

    def test_a_login_that_still_signs_in_refuses_it(self):
        plan = ArtistHRService.plan_permanent_deletion(self.artist)
        self.assertTrue(any("demo-delete@example.com" in b for b in plan.blockers))

        with self.assertRaises(ArtistDeletionBlockedException):
            ArtistHRService.delete_artist_permanently(self.artist)
        self.assertTrue(Artist.all_objects.filter(pk=self.artist.pk).exists())

    def test_the_preview_changes_nothing(self):
        self._archive()

        plan = ArtistHRService.plan_permanent_deletion(self.artist)

        from django.db.models import Model
        from django.utils.text import capfirst

        from messaging.models import Thread

        from .models import Attendance

        def removed(model: type[Model]) -> int:
            return plan.removed.get(str(capfirst(model._meta.verbose_name_plural)), 0)

        self.assertEqual(plan.blockers, ())
        self.assertEqual(plan.solo_duties_released, 1)
        self.assertEqual(plan.account_email, "demo-delete@example.com")
        for model in (Artist, Participation, ProjectPieceCasting, Attendance, Thread):
            self.assertEqual(removed(model), 1, model.__name__)
        self.solo.refresh_from_db()
        self.assertEqual(self.solo.participation_id, self.seat.pk)
        self.assertTrue(Participation.all_objects.filter(pk=self.seat.pk).exists())

    @patch(EMAIL_TASK)
    def test_an_archived_entry_goes_with_everything_hanging_off_it(self, enqueue_mock):
        from messaging.models import Thread

        from .models import Attendance

        self._archive()

        with self.captureOnCommitCallbacks(execute=True):
            ArtistHRService.delete_artist_permanently(self.artist)

        self.assertFalse(Artist.all_objects.filter(pk=self.artist.pk).exists())
        self.assertFalse(Participation.all_objects.filter(artist_id=self.artist.pk).exists())
        self.assertFalse(ProjectPieceCasting.objects.filter(participation_id=self.seat.pk).exists())
        self.assertFalse(Attendance.objects.filter(participation_id=self.seat.pk).exists())
        self.assertFalse(Thread.all_objects.filter(pk=self.thread.pk).exists())
        # The duty belongs to the programme and stays in it, unassigned.
        self.solo.refresh_from_db()
        self.assertIsNone(self.solo.participation_id)
        # The login is erased, not left behind with the name and address on it.
        self.user.refresh_from_db()
        self.assertNotIn("demo-delete@example.com", self.user.email)
        self.assertFalse(self.user.is_active)
        # Nobody clicked "delete my account", so nobody is mailed about one.
        enqueue_mock.assert_not_called()

    def test_a_fee_on_a_seat_refuses_it(self):
        price(self.project, participation=self.seat, amount="300")
        self._archive()

        plan = ArtistHRService.plan_permanent_deletion(self.artist)
        self.assertNotEqual(plan.blockers, ())
        with self.assertRaises(ArtistDeletionBlockedException):
            ArtistHRService.delete_artist_permanently(self.artist)
        self.assertTrue(Artist.all_objects.filter(pk=self.artist.pk).exists())
        self.assertTrue(Participation.all_objects.filter(pk=self.seat.pk).exists())

    @patch(EMAIL_TASK)
    def test_the_admin_delete_confirms_the_plan_and_runs_it(self, _enqueue_mock):
        self._archive()
        self.client.force_login(self.admin_user)
        url = f"/admin/roster/artist/{self.artist.pk}/delete/"

        page = self.client.get(url)
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "demo-delete@example.com")

        with self.captureOnCommitCallbacks(execute=True):
            done = self.client.post(url, {"post": "yes"})
        self.assertEqual(done.status_code, 302)
        self.assertFalse(Artist.all_objects.filter(pk=self.artist.pk).exists())

    def test_the_admin_refuses_a_singer_who_can_still_sign_in(self):
        self.client.force_login(self.admin_user)
        url = f"/admin/roster/artist/{self.artist.pk}/delete/"

        self.client.post(url, {"post": "yes"})
        self.assertTrue(Artist.all_objects.filter(pk=self.artist.pk).exists())


class ArtistPiiSyncTests(TestCase):
    """
    Cover for the member's own settings being authoritative over the Artist row.
    The roster surfaces read the Artist copy, so a value the member removed must
    not survive there and resurface as if it were still theirs.
    """

    @patch(EMAIL_TASK)
    def setUp(self, _enqueue_mock) -> None:
        dto = ArtistCreateDTO(
            first_name="Ada", last_name="Lovelace",
            email="ada-pii@example.com", voice_type="SOP",
            phone_number="+48 600 100 100",
        )
        with self.captureOnCommitCallbacks(execute=True):
            self.artist = ArtistHRService.provision_artist(dto)
        assert self.artist.user is not None
        self.user = self.artist.user

    def _save_preferences(self, **overrides: object) -> None:
        from core.dtos import UserPreferencesUpdateDTO
        from core.services import UserPreferencesService

        payload: dict[str, object] = {
            "first_name": "Ada", "last_name": "Lovelace",
            "language": "pl", "timezone": "Europe/Warsaw", "salutation": "F",
        }
        payload.update(overrides)
        UserPreferencesService.update_user_preferences(
            self.user, UserPreferencesUpdateDTO(**payload)
        )

    def test_clearing_the_phone_number_propagates_to_the_artist(self):
        self._save_preferences(phone_number="+48 600 200 200")
        self.artist.refresh_from_db()
        self.assertEqual(self.artist.phone_number, "+48 600 200 200")

        self._save_preferences(phone_number="")
        self.artist.refresh_from_db()
        self.assertEqual(self.artist.phone_number, "")

    def test_phone_number_accepts_the_full_width_the_profile_allows(self):
        """Both columns must be the same width: this write bypasses serializer
        validation, so a narrower Artist column would fail it outright."""
        long_number = "+48 600 100 100 ext 1234"  # 24 chars — over the old 15 cap
        self._save_preferences(phone_number=long_number)

        self.artist.refresh_from_db()
        self.assertEqual(self.artist.phone_number, long_number)

    def test_names_accept_the_full_width_the_account_allows(self):
        """Same trap as the phone number, one column over: the account permits 150
        characters and this sync writes them straight through, so anything the
        account accepts has to fit here. Fails only on PostgreSQL — SQLite does
        not enforce varchar lengths — which is exactly why it is asserted."""
        long_first = "Maria" + "-Anna" * 20  # 105 chars — over the old 50 cap
        self._save_preferences(first_name=long_first)

        self.artist.refresh_from_db()
        self.assertEqual(self.artist.first_name, long_first)


class ArtistNameOwnershipTests(APITestCase):
    """
    Cover for the account owning a member's name and the roster row projecting it.

    The roster copy has to exist — GDPR erasure detaches the account and concert
    history still has to name whoever sang — but it is not a second place to edit.
    A rename applied there alone leaves the singer's own settings screen, their
    greetings and every e-mail addressing them by a name nobody uses any more.
    """

    ME_URL = "/api/users/me/"

    @patch(EMAIL_TASK)
    def setUp(self, _enqueue_mock) -> None:
        dto = ArtistCreateDTO(
            first_name="Ada", last_name="Lovelace",
            email="ada-names@example.com", voice_type="SOP",
            first_name_vocative="Ado", language="pl",
        )
        with self.captureOnCommitCallbacks(execute=True):
            self.artist = ArtistHRService.provision_artist(dto)
        assert self.artist.user is not None
        self.user = self.artist.user

        User = get_user_model()
        self.manager = User.objects.create_user(
            username="mgr-names", email="mgr-names@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)

    def test_provisioning_stores_the_vocative_on_the_account_profile(self):
        self.assertEqual(self.user.profile.first_name_vocative, "Ado")
        # And reads back through the roster row, which is what the form edits.
        self.assertEqual(self.artist.first_name_vocative, "Ado")

    def test_roster_rename_reaches_the_account(self):
        ArtistHRService.update_artist(
            self.artist, {"first_name": "Augusta", "last_name": "King"}
        )

        self.user.refresh_from_db()
        self.artist.refresh_from_db()
        self.assertEqual((self.user.first_name, self.user.last_name), ("Augusta", "King"))
        self.assertEqual((self.artist.first_name, self.artist.last_name), ("Augusta", "King"))

    def test_me_reports_the_renamed_account_without_backfill(self):
        """End-to-end proof that the two sides cannot disagree. Before the account
        became the owner this returned the stale name, and the serializer's
        Artist-backfill hid that for exactly as long as the account row was blank."""
        ArtistHRService.update_artist(self.artist, {"first_name": "Augusta"})

        self.user.refresh_from_db()
        self.client.force_authenticate(user=self.user)
        response = self.client.get(self.ME_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["first_name"], "Augusta")

    def test_roster_vocative_edit_lands_on_the_account_profile(self):
        ArtistHRService.update_artist(self.artist, {"first_name_vocative": "Augusto"})

        self.user.refresh_from_db()
        self.assertEqual(self.user.profile.first_name_vocative, "Augusto")

    def test_roster_patch_carries_a_name_and_vocative_end_to_end(self):
        """Through the endpoint, not just the service: the vocative is no longer a
        column here, so the serializer field and the read-through property have to
        agree with each other and with where the write actually lands."""
        self.client.force_authenticate(user=self.manager)

        response = self.client.patch(
            f"/api/artists/{self.artist.id}/",
            {"first_name": "Augusta", "first_name_vocative": "Augusto"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["first_name"], "Augusta")
        self.assertEqual(response.data["first_name_vocative"], "Augusto")

        self.user.refresh_from_db()
        self.assertEqual(self.user.first_name, "Augusta")
        self.assertEqual(self.user.profile.first_name_vocative, "Augusto")

    def test_detached_row_owns_its_own_archival_name(self):
        """The one case where this row is not a projection: erasure SET_NULLs the
        account, and the label left behind is all that keeps the history readable."""
        self.artist.user = None
        self.artist.save(update_fields=["user"])

        ArtistHRService.update_artist(self.artist, {"last_name": "Byron"})

        self.artist.refresh_from_db()
        self.assertEqual(self.artist.last_name, "Byron")
        self.assertEqual(self.artist.first_name_vocative, "")


class ArtistPreferenceOwnershipTests(APITestCase):
    """
    Cover for the language and the form of address on the roster form.

    Both live on the account profile. The manager reads them back, so a wrong
    choice made when adding somebody is visible, and corrects them until the
    member activates; from then on they are the member's, and a roster edit
    must not write over what the member chose in their own settings.
    """

    @patch(EMAIL_TASK)
    def setUp(self, _enqueue_mock) -> None:
        dto = ArtistCreateDTO(
            first_name="Ada", last_name="Lovelace",
            email="ada-prefs@example.com", voice_type="SOP",
            language="pl", salutation="F",
        )
        with self.captureOnCommitCallbacks(execute=True):
            self.artist = ArtistHRService.provision_artist(dto)
        assert self.artist.user is not None
        self.user = self.artist.user

        User = get_user_model()
        self.manager = User.objects.create_user(
            username="mgr-prefs", email="mgr-prefs@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        self.client.force_authenticate(user=self.manager)

    def _url(self) -> str:
        return f"/api/artists/{self.artist.id}/"

    def _activate(self) -> None:
        self.user.set_password("activated-pw")
        self.user.save(update_fields=["password"])

    def test_detail_reports_the_stored_preferences(self):
        response = self.client.get(self._url())

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["salutation"], "F")
        self.assertEqual(response.data["language"], "pl")

    def test_manager_corrects_them_before_activation(self):
        response = self.client.patch(
            self._url(), {"salutation": "M", "language": "fr"}, format="json"
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["salutation"], "M")
        self.assertEqual(response.data["language"], "fr")
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.salutation, "M")
        self.assertEqual(self.user.profile.language, "fr")

    def test_an_activated_member_keeps_their_own_choice(self):
        self._activate()

        response = self.client.patch(self._url(), {"salutation": "N"}, format="json")

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error_code"], "artist_preferences_locked")
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.salutation, "F")

    def test_an_unchanged_value_is_not_a_change(self):
        self._activate()

        response = self.client.patch(
            self._url(), {"salutation": "F", "last_name": "King"}, format="json"
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["last_name"], "King")

    def test_an_unknown_form_of_address_is_refused(self):
        response = self.client.patch(self._url(), {"salutation": "X"}, format="json")

        self.assertEqual(response.status_code, 400)
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.salutation, "F")


class ArtistEmailChangeTests(APITestCase):
    """
    Cover for a roster e-mail edit reaching the sign-in identity. Writing the
    Artist row alone would leave the member signing in — and receiving every
    notification, which key off `user.email` — at the old address, while the
    roster displays the new one and nobody notices until somebody asks why the
    mail stopped arriving.
    """

    @patch(EMAIL_TASK)
    def setUp(self, _enqueue_mock) -> None:
        User = get_user_model()
        self.manager = User.objects.create_user(
            username="mgr-email", email="mgr-email@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)

        dto = ArtistCreateDTO(
            first_name="Grace", last_name="Hopper",
            email="typo@example.com", voice_type="ALT",
        )
        with self.captureOnCommitCallbacks(execute=True):
            self.artist = ArtistHRService.provision_artist(dto)
        self.client.force_authenticate(user=self.manager)

    def _url(self) -> str:
        return f"/api/artists/{self.artist.id}/"

    def _activate(self) -> None:
        assert self.artist.user is not None
        self.artist.user.set_password("activated-pw")
        self.artist.user.is_active = True
        self.artist.user.save(update_fields=["password", "is_active"])

    @patch(EMAIL_TASK)
    def test_pending_invite_typo_is_corrected_on_both_sides(self, enqueue_mock):
        resp = self.client.patch(
            self._url(), {"email": "correct@example.com"}, format="json"
        )
        self.assertEqual(resp.status_code, 200)

        self.artist.refresh_from_db()
        assert self.artist.user is not None
        self.artist.user.refresh_from_db()
        self.assertEqual(self.artist.email, "correct@example.com")
        self.assertEqual(self.artist.user.email, "correct@example.com")

        # The old link is dead (the signed token hashes the address), so the
        # invite has to be re-issued or the member never receives one.
        enqueue_mock.assert_called_once()
        self.assertEqual(
            enqueue_mock.call_args.kwargs["recipient_email"], "correct@example.com"
        )
        self.assertIsNotNone(self.artist.activation_email_sent_at)

    @patch(EMAIL_TASK)
    def test_correction_clears_a_bounce_suppression(self, _enqueue_mock):
        """A correction is usually prompted by the old address bouncing; leaving
        the suppression set would silently drop every later notification."""
        assert self.artist.user is not None
        UserProfile.objects.filter(user=self.artist.user).update(email_undeliverable=True)

        self.client.patch(self._url(), {"email": "correct@example.com"}, format="json")

        self.artist.user.refresh_from_db()
        self.assertFalse(self.artist.user.profile.email_undeliverable)

    @patch(EMAIL_TASK)
    def test_activated_member_email_is_locked_to_its_owner(self, enqueue_mock):
        self._activate()

        resp = self.client.patch(
            self._url(), {"email": "hijack@example.com"}, format="json"
        )
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.data["error_code"], "artist_email_locked")

        self.artist.refresh_from_db()
        assert self.artist.user is not None
        self.artist.user.refresh_from_db()
        self.assertEqual(self.artist.email, "typo@example.com")
        self.assertEqual(self.artist.user.email, "typo@example.com")
        enqueue_mock.assert_not_called()

    @patch(EMAIL_TASK)
    def test_activated_member_can_still_have_other_fields_edited(self, _enqueue_mock):
        """The lock is on the credential, not on the record."""
        self._activate()

        resp = self.client.patch(self._url(), {"voice_type": "SOP"}, format="json")
        self.assertEqual(resp.status_code, 200)
        self.artist.refresh_from_db()
        self.assertEqual(self.artist.voice_type, "SOP")

    @patch(EMAIL_TASK)
    def test_resubmitting_the_unchanged_email_is_not_a_change(self, enqueue_mock):
        """The editor posts the whole form, so an untouched e-mail arrives on
        every save — it must not re-issue an invite each time, nor trip the lock
        for an activated member."""
        self._activate()

        resp = self.client.patch(
            self._url(), {"email": "TYPO@example.com", "first_name": "Grazyna"},
            format="json",
        )
        self.assertEqual(resp.status_code, 200)
        self.artist.refresh_from_db()
        self.assertEqual(self.artist.first_name, "Grazyna")
        enqueue_mock.assert_not_called()

    @patch(EMAIL_TASK)
    def test_collision_with_another_artist_is_rejected(self, _enqueue_mock):
        """Caught one layer earlier, by the serializer's own uniqueness check —
        which reports it as a field error on `email`, the same inline shape the
        client renders for the service-level rejection below."""
        other = ArtistCreateDTO(
            first_name="Ada", last_name="Lovelace",
            email="taken@example.com", voice_type="SOP",
        )
        with self.captureOnCommitCallbacks(execute=True):
            ArtistHRService.provision_artist(other)

        resp = self.client.patch(
            self._url(), {"email": "taken@example.com"}, format="json"
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn("email", resp.data["errors"])

        self.artist.refresh_from_db()
        self.assertEqual(self.artist.email, "typo@example.com")

    @patch(EMAIL_TASK)
    def test_collision_with_a_non_artist_account_is_rejected(self, _enqueue_mock):
        """A manager or crew account holds no Artist row, so the roster check
        alone would wave this through and produce two logins on one address."""
        resp = self.client.patch(
            self._url(), {"email": "mgr-email@test.pl"}, format="json"
        )
        self.assertEqual(resp.status_code, 400)
        self.assertEqual(resp.data["error_code"], "email_taken")

        self.artist.refresh_from_db()
        self.assertEqual(self.artist.email, "typo@example.com")

    @patch(EMAIL_TASK)
    def test_detached_artist_email_is_only_an_archival_label(self, enqueue_mock):
        """After GDPR erasure there is no sign-in identity behind the row, so the
        address is history and there is nothing to keep in step with it."""
        self.artist.user = None
        self.artist.save(update_fields=["user"])

        resp = self.client.patch(
            self._url(), {"email": "relabelled@example.com"}, format="json"
        )
        self.assertEqual(resp.status_code, 200)

        self.artist.refresh_from_db()
        self.assertEqual(self.artist.email, "relabelled@example.com")
        enqueue_mock.assert_not_called()


class AnnouncementNudgeTests(TestCase):
    """The safety net under the queue.

    Every other part of this feature is about sending *less*; this is the only one
    that guards against sending nothing. A queue nobody publishes is silence that
    looks like calm, and a choir that believes it knows the schedule is worse off
    than a spammed one — so a queue left sitting eventually says so, to the people
    who can actually publish it.
    """

    MANAGERS = "roster.services.send_bulk_notifications_task.delay"

    def setUp(self) -> None:
        User = get_user_model()
        self.manager_user = User.objects.create_user(
            username="an-mgr", email="anmgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager_user, role=AppRole.MANAGER)

        self.project = Project.objects.create(
            title="Requiem", date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.ACTIVE,
        )
        self.singer_user = User.objects.create_user(
            username="an-ada", email="anada@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.singer_user, role=AppRole.ARTIST)
        artist = Artist.objects.create(
            user=self.singer_user, first_name="Ada", last_name="Singer",
            email="anada@test.pl", voice_type=VoiceType.SOPRANO,
        )
        Participation.objects.create(
            artist=artist, project=self.project,
            status=Participation.Status.CONFIRMED,
        )

    # -- helpers ----------------------------------------------------------------

    def _queue(self, *, field: str = "location", old: str = "Sala A", new: str = "Sala B"):
        """Put one project field diff in the queue, exactly as an edit would."""
        from notifications.announcement_queue import AnnouncementQueue
        from notifications.models import AnnouncementKind, AnnouncementSubject

        return AnnouncementQueue.enqueue(
            project=self.project,
            subject_type=AnnouncementSubject.PROJECT,
            subject_id=str(self.project.id),
            kind=AnnouncementKind.CHANGED,
            notification_type=NotificationType.PROJECT_UPDATED,
            level=NotificationLevel.WARNING,
            metadata={
                "project_id": str(self.project.id),
                "project_name": self.project.title,
                "changes": [{"field": field, "old": old, "new": new}],
            },
        )

    def _age(self, hours: float) -> None:
        """Age the whole queue, preserving the order the edits were made in.
        `created_at` is auto_now_add, so shifting it afterwards is the only way to
        have an old queue in a test — and collapsing reads that order."""
        from notifications.models import PendingAnnouncement

        shift = timedelta(hours=hours)
        for row in PendingAnnouncement.objects.filter(project=self.project):
            PendingAnnouncement.objects.filter(pk=row.pk).update(
                created_at=row.created_at - shift
            )

    def _sweep(self):
        from .tasks import dispatch_announcement_nudges

        with patch(self.MANAGERS) as managers:
            result = dispatch_announcement_nudges()
        return result, managers

    # -- the fuse ---------------------------------------------------------------

    def test_a_fresh_queue_is_left_alone(self) -> None:
        """The queue is an editorial buffer, not a countdown. A conductor still
        working must not be nudged about the edit they made a minute ago."""
        self._queue()
        result, managers = self._sweep()

        self.assertEqual(result["nudged"], 0)
        managers.assert_not_called()

    def test_a_queue_past_its_fuse_names_what_is_waiting(self) -> None:
        self._queue()
        self._age(25)

        result, managers = self._sweep()

        self.assertEqual(result["nudged"], 1)
        managers.assert_called_once()
        kwargs = managers.call_args.kwargs
        self.assertEqual(
            kwargs["notification_type"], NotificationType.ANNOUNCEMENT_PENDING
        )
        # Addressed to whoever may publish — never to the cast, who already see the
        # saved data and would only be taught to distrust it.
        self.assertEqual(kwargs["recipient_ids"], [str(self.manager_user.id)])

        metadata = kwargs["metadata"]
        self.assertEqual(metadata["project_name"], "Requiem")
        # The same numbers the hub's pill and the review sheet show.
        self.assertEqual(metadata["change_count"], 1)
        self.assertEqual(metadata["recipient_count"], 1)
        self.assertGreaterEqual(metadata["waiting_hours"], 24)

    def test_the_same_queue_is_not_raised_twice_in_one_window(self) -> None:
        """A safety net that repeats hourly is the flood it was built to replace."""
        self._queue()
        self._age(25)

        first, _ = self._sweep()
        second, managers = self._sweep()

        self.assertEqual(first["nudged"], 1)
        self.assertEqual(second["nudged"], 0)
        managers.assert_not_called()

    @override_settings(ANNOUNCEMENT_NUDGE_HOURS=24, ANNOUNCEMENT_NUDGE_URGENT_HOURS=4)
    def test_a_reschedule_gets_the_short_fuse(self) -> None:
        """A change to when people have to be somewhere stops being useful the
        moment they have left for the old time, so it cannot wait out a full day."""
        self._queue(field="date_time", old="19:00", new="19:30")
        self._age(6)

        result, managers = self._sweep()

        self.assertEqual(result["nudged"], 1)
        self.assertEqual(managers.call_args.kwargs["level"], NotificationLevel.URGENT)

    @override_settings(ANNOUNCEMENT_NUDGE_HOURS=24, ANNOUNCEMENT_NUDGE_URGENT_HOURS=4)
    def test_a_calm_queue_of_the_same_age_stays_quiet(self) -> None:
        """The counterpart to the test above: six hours is past the urgent fuse but
        well inside the ordinary one, so urgency is the only thing separating them."""
        self._queue()
        self._age(6)

        result, _ = self._sweep()
        self.assertEqual(result["nudged"], 0)

    @override_settings(ANNOUNCEMENT_NUDGE_HOURS=24, ANNOUNCEMENT_NUDGE_URGENT_HOURS=4)
    def test_an_escalation_breaks_through_a_calm_cooldown(self) -> None:
        """The cooldown is the surviving level's own fuse, not a flat day —
        otherwise a calm nudge sent this morning would mute a reschedule queued at
        noon until tomorrow, which is exactly when the alarm matters most."""
        self._queue()
        self._age(25)
        first, _ = self._sweep()
        self.assertEqual(first["nudged"], 1)

        # A reschedule arrives afterwards, and five more hours pass with nobody
        # publishing. The morning's stamp is older than the urgent fuse, so it no
        # longer speaks for this queue.
        self._queue(field="date_time", old="19:00", new="19:30")
        self._age(5)
        Project.objects.filter(pk=self.project.pk).update(
            announcement_nudged_at=timezone.now() - timedelta(hours=5)
        )

        second, managers = self._sweep()
        self.assertEqual(second["nudged"], 1)
        self.assertEqual(managers.call_args.kwargs["level"], NotificationLevel.URGENT)

    # -- honesty ----------------------------------------------------------------

    def test_a_dead_row_does_not_age_the_news_beside_it(self) -> None:
        """The fuse dates the news, not the rows. A venue moved and moved back
        yesterday says nothing, so it must not start the clock on a dress code
        changed an hour ago — the queue would nudge about something nobody has
        been sitting on, and the hours it quoted would be about a different edit."""
        self._queue(field="location", old="Sala A", new="Sala B")
        self._queue(field="location", old="Sala B", new="Sala A")
        self._age(25)
        # Fresh, and the only thing that survives collapsing.
        self._queue(field="dress_code_male", old="Frak", new="Smoking")

        result, managers = self._sweep()

        self.assertEqual(result["nudged"], 0)
        managers.assert_not_called()

    def test_the_surviving_line_carries_its_own_age(self) -> None:
        """The counterpart: once the live change is itself past the fuse, the nudge
        fires and reports that line's age rather than the dead rows' — a number the
        conductor could otherwise not reconcile with anything they can see."""
        self._queue(field="location", old="Sala A", new="Sala B")
        self._queue(field="location", old="Sala B", new="Sala A")
        self._age(100)
        self._queue(field="dress_code_male", old="Frak", new="Smoking")
        from notifications.models import PendingAnnouncement
        PendingAnnouncement.objects.filter(
            project=self.project, change_field="dress_code_male"
        ).update(created_at=timezone.now() - timedelta(hours=26))

        result, managers = self._sweep()

        self.assertEqual(result["nudged"], 1)
        waiting = managers.call_args.kwargs["metadata"]["waiting_hours"]
        self.assertGreaterEqual(waiting, 25)
        self.assertLess(waiting, 30)

    def test_a_project_claimed_meanwhile_is_not_nudged_twice(self) -> None:
        """The claim re-states the cooldown as the condition of its own write, so
        two beats reading the queue at the same moment cannot both send. Simulated
        by stamping the project after the read that found it stale."""
        self._queue()
        self._age(25)

        from notifications.announcement_queue import AnnouncementQueue

        real_stale = AnnouncementQueue.stale

        def stale_then_claimed(now):
            found = real_stale(now)
            # Stands for the other beat, which got there first.
            Project.objects.filter(pk=self.project.pk).update(
                announcement_nudged_at=timezone.now()
            )
            return found

        with patch.object(AnnouncementQueue, "stale", side_effect=stale_then_claimed):
            result, managers = self._sweep()

        self.assertEqual(result["nudged"], 0)
        managers.assert_not_called()

    def test_a_queue_that_collapses_to_silence_is_never_raised(self) -> None:
        """Rows are not news. A value moved and moved back leaves the queue holding
        two rows and nothing to say — nudging about it would make the feature wrong
        about its own numbers, which is the one thing it cannot afford to be."""
        self._queue(old="Sala A", new="Sala B")
        self._queue(old="Sala B", new="Sala A")
        self._age(25)

        result, managers = self._sweep()

        self.assertEqual(result["nudged"], 0)
        managers.assert_not_called()

    def test_a_queue_nobody_would_receive_is_not_raised(self) -> None:
        """Everyone declined, so publication would send nothing. The rows are still
        there; there is simply no one left in the conversation to tell."""
        Participation.objects.filter(project=self.project).update(
            status=Participation.Status.DECLINED
        )
        self._queue()
        self._age(25)

        result, _ = self._sweep()
        self.assertEqual(result["nudged"], 0)

    def test_publishing_the_queue_ends_the_nudging(self) -> None:
        from notifications.announcement_queue import AnnouncementQueue

        self._queue()
        self._age(25)

        with patch("notifications.announcement_queue.send_bulk_notifications_task.delay"):
            AnnouncementQueue.publish(self.project)

        result, managers = self._sweep()
        self.assertEqual(result["nudged"], 0)
        managers.assert_not_called()

    def test_discarding_the_queue_ends_the_nudging(self) -> None:
        from notifications.announcement_queue import AnnouncementQueue

        self._queue()
        self._age(25)
        AnnouncementQueue.discard(self.project)

        result, _ = self._sweep()
        self.assertEqual(result["nudged"], 0)

    # -- the rows it leaves behind ------------------------------------------------

    def _nudge_row(self, project: Project | None = None):
        """A nudge already sitting unread in the manager's bell."""
        from notifications.models import Notification

        return Notification.objects.create(
            recipient=self.manager_user,
            notification_type=NotificationType.ANNOUNCEMENT_PENDING,
            metadata={"project_id": str((project or self.project).id), "change_count": 1},
        )

    def test_a_new_nudge_reads_the_one_it_restates(self) -> None:
        """Yesterday's row quoted yesterday's numbers; beside today's it would
        make two claims about one queue. Another project's nudge is left alone."""
        other = Project.objects.create(
            title="Magnificat", date_time=timezone.now() + timedelta(days=40),
            status=Project.Status.ACTIVE,
        )
        stale_row, unrelated = self._nudge_row(), self._nudge_row(other)
        self._queue()
        self._age(25)

        result, _ = self._sweep()

        self.assertEqual(result["nudged"], 1)
        stale_row.refresh_from_db()
        unrelated.refresh_from_db()
        self.assertTrue(stale_row.is_read)
        self.assertFalse(unrelated.is_read)

    def test_publishing_reads_the_nudges(self) -> None:
        from notifications.announcement_queue import AnnouncementQueue

        row = self._nudge_row()
        self._queue()
        with patch("notifications.announcement_queue.send_bulk_notifications_task.delay"):
            AnnouncementQueue.publish(self.project)

        row.refresh_from_db()
        self.assertTrue(row.is_read)

    def test_discarding_reads_the_nudges(self) -> None:
        from notifications.announcement_queue import AnnouncementQueue

        row = self._nudge_row()
        self._queue()
        AnnouncementQueue.discard(self.project)

        row.refresh_from_db()
        self.assertTrue(row.is_read)

    # -- what the sweep deliberately ignores ------------------------------------

    def test_a_concert_that_has_already_happened_is_not_raised(self) -> None:
        """After the concert a held rehearsal move is archaeology, and a project
        left ACTIVE would otherwise nag for as long as it existed."""
        self._queue()
        self._age(25)
        Project.objects.filter(pk=self.project.pk).update(
            date_time=timezone.now() - timedelta(days=1)
        )

        result, _ = self._sweep()
        self.assertEqual(result["nudged"], 0)

    def test_a_cancelled_project_is_not_raised(self) -> None:
        self._queue()
        self._age(25)
        Project.objects.filter(pk=self.project.pk).update(
            status=Project.Status.CANCELLED
        )

        result, _ = self._sweep()
        self.assertEqual(result["nudged"], 0)

    def test_a_completed_project_is_not_raised(self) -> None:
        self._queue()
        self._age(25)
        Project.objects.filter(pk=self.project.pk).update(
            status=Project.Status.COMPLETED
        )

        result, _ = self._sweep()
        self.assertEqual(result["nudged"], 0)


class BookingKeepsItsPersonTests(APITestCase):
    """A seat or a crew booking carries the fee ledger's row: it never moves to
    another person or project, which would carry a paid fee along with it."""

    def setUp(self):
        from finance.tests.factories import make_crew, make_project, make_seat, make_user

        self.client.force_authenticate(make_user())
        self.project = make_project()
        self.seat = make_seat(self.project, "Anna", "Nowak")
        self.crew = make_crew(self.project, "Jan", "Kowalski")
        self.other_seat = make_seat(make_project(), "Ewa", "Inna")
        self.other_crew = make_crew(make_project(), "Piotr", "Inny")

    def test_a_seat_keeps_its_artist_and_project(self):
        for change in ({"artist": str(self.other_seat.artist_id)}, {"project": str(self.other_seat.project_id)}):
            with self.subTest(change=change):
                response = self.client.patch(f"/api/participations/{self.seat.pk}/", change, format="json")
                self.assertEqual(response.status_code, 400)
        response = self.client.patch(f"/api/participations/{self.seat.pk}/", {"is_section_leader": True}, format="json")
        self.assertEqual(response.status_code, 200)

    def test_a_crew_booking_keeps_its_person_and_project(self):
        response = self.client.patch(
            f"/api/crew-assignments/{self.crew.pk}/", {"collaborator": str(self.other_crew.collaborator_id)},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        response = self.client.patch(
            f"/api/crew-assignments/{self.crew.pk}/", {"role_description": "Realizator"}, format="json",
        )
        self.assertEqual(response.status_code, 200)
