import io
import tempfile
from contextlib import contextmanager
from datetime import timedelta
from decimal import Decimal
from typing import TYPE_CHECKING, cast
from unittest.mock import patch
from uuid import uuid4

import requests
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.mail import EmailMultiAlternatives
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import IntegrityError
from django.template.loader import render_to_string
from django.test import (
    RequestFactory,
    SimpleTestCase,
    TestCase,
    TransactionTestCase,
    override_settings,
)
from django.utils import timezone
from PIL import Image
from pydantic import ValidationError
from rest_framework.test import APITestCase

from archive.models import (
    PERSONAL_ANNOTATION_LAYER,
    SHARED_ANNOTATION_LAYER,
    Annotation,
    AnnotationReadState,
    AnnotationType,
    Composer,
    Piece,
    ScoreEdition,
)
from documents.models import DocumentCategory
from payments.models import Donation, PatronLead
from roster.domain.day_timeline import HOURS_DASH

from .avatar_service import AVATAR_SIZE, THUMB_SIZE, AvatarService
from .constants import AppRole
from .dtos import UserPasswordChangeDTO, UserPreferencesUpdateDTO
from .exceptions import EmailAlreadyInUseException, InvalidImageException, format_pydantic_validation_errors
from .ical_service import ICalGeneratorService
from .management.commands.reset_test_data import Command as ResetTestData
from .models import FeedbackReport, UserProfile
from .permissions import IsManager, IsManagerOrReadOnly
from .services import FeedbackService, UserIdentityService, UserPreferencesService
from .tasks import ping_beat_heartbeat

# `get_user_model()` returns a runtime value mypy cannot use as a type. Bind the
# concrete model under TYPE_CHECKING so "User" annotations resolve, while keeping
# the dynamic swappable-model lookup at runtime.
if TYPE_CHECKING:
    from django.contrib.auth.models import User
else:
    User = get_user_model()

# The email task is dispatched through the service module, so it must be patched where
# it is *looked up* (core.services) — not where it is defined (notifications.email_tasks).
EMAIL_TASK = "core.services.send_transactional_email_task.delay"


def plan_day(project, *points: dict) -> None:
    """A project's day plan as the editor saves it: whole, in the plan's order,
    without telling the cast."""
    from roster.dtos import DayPlanPointDTO
    from roster.services import replace_day_plan

    replace_day_plan(project, [DayPlanPointDTO(**point) for point in points])


class PydanticDtoHardeningTests(SimpleTestCase):
    def test_preferences_dto_normalizes_text_boundaries(self):
        dto = UserPreferencesUpdateDTO(
            first_name="  Ada  ",
            last_name="  Lovelace  ",
            phone_number="   ",
            clothing_size=" M ",
            shoe_size=" 42 ",
        )

        self.assertEqual(dto.first_name, "Ada")
        self.assertEqual(dto.last_name, "Lovelace")
        self.assertIsNone(dto.phone_number)
        self.assertEqual(dto.clothing_size, "m")
        self.assertEqual(dto.shoe_size, "42")

    def test_validation_error_formatter_does_not_echo_submitted_values(self):
        with self.assertRaises(ValidationError) as error_context:
            UserPasswordChangeDTO(old_password="", new_password="short")

        errors = format_pydantic_validation_errors(error_context.exception)

        self.assertTrue(errors)
        self.assertNotIn("input", errors[0])
        self.assertEqual(set(errors[0]), {"field", "message", "type"})


class UserProvisioningServiceTests(TestCase):
    """The onboarding flow is service-driven; there is no post_save signal involved."""

    @patch(EMAIL_TASK)
    def test_provision_creates_inactive_user_with_profile(self, enqueue_mock):
        with self.captureOnCommitCallbacks(execute=True):
            user = UserIdentityService.provision_user_account(
                email="invitee@example.com",
                first_name="Ada",
                last_name="Lovelace",
            )

        self.assertFalse(user.is_active)
        self.assertFalse(user.has_usable_password())
        self.assertTrue(UserProfile.objects.filter(user=user).exists())

    @patch(EMAIL_TASK)
    def test_provision_queues_single_activation_email(self, enqueue_mock):
        with self.captureOnCommitCallbacks(execute=True):
            UserIdentityService.provision_user_account(
                email="invitee@example.com",
                first_name="Ada",
                last_name="Lovelace",
            )

        enqueue_mock.assert_called_once()
        self.assertEqual(enqueue_mock.call_args.kwargs["template_name"], "account_activation")

    @patch(EMAIL_TASK)
    def test_provision_passes_chosen_language_to_email_and_activation_link(self, enqueue_mock):
        with self.captureOnCommitCallbacks(execute=True):
            UserIdentityService.provision_user_account(
                email="amelie@example.com", first_name="Amelie", last_name="Poulain",
                language="fr",
            )
        kwargs = enqueue_mock.call_args.kwargs
        # The onboarding email renders in the invitee's chosen language…
        self.assertEqual(kwargs["fallback_language"], "fr")
        # …and the link carries it so the activation SCREEN matches (no English flash).
        self.assertIn("&lang=fr", kwargs["context"]["activation_link"])

    @patch(EMAIL_TASK)
    def test_provision_clamps_unsupported_language_to_pl(self, enqueue_mock):
        with self.captureOnCommitCallbacks(execute=True):
            user = UserIdentityService.provision_user_account(
                email="weird@example.com", first_name="X", last_name="Y", language="zz",
            )
        self.assertEqual(user.profile.language, "pl")
        self.assertIn("&lang=pl", enqueue_mock.call_args.kwargs["context"]["activation_link"])

    @patch(EMAIL_TASK)
    def test_provision_rejects_duplicate_email_case_insensitively(self, enqueue_mock):
        UserIdentityService.provision_user_account(
            email="dupe@example.com", first_name="Ada", last_name="Lovelace",
        )
        with self.assertRaises(EmailAlreadyInUseException):
            UserIdentityService.provision_user_account(
                email="DUPE@example.com", first_name="Grace", last_name="Hopper",
            )


class AccountActivationViewTests(APITestCase):
    ACTIVATE_URL = "/api/users/activate/"

    @patch(EMAIL_TASK)
    def test_activation_sets_password_activates_and_queues_welcome(self, enqueue_mock):
        with self.captureOnCommitCallbacks(execute=True):
            user = UserIdentityService.provision_user_account(
                email="activate@example.com", first_name="Grace", last_name="Hopper",
            )
        enqueue_mock.reset_mock()  # discard the activation email queued during provisioning
        payload = UserIdentityService.generate_activation_token_payload(user)

        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                self.ACTIVATE_URL,
                {
                    "uidb64": payload["uidb64"],
                    "token": payload["token"],
                    "new_password": "SecurePass123!",
                    "terms_version": "2026-07-09",
                },
                format="json",
            )

        user.refresh_from_db()
        self.assertEqual(response.status_code, 200)
        self.assertTrue(user.is_active)
        self.assertTrue(user.check_password("SecurePass123!"))
        self.assertEqual(user.profile.terms_accepted_version, "2026-07-09")
        self.assertIsNotNone(user.profile.terms_accepted_at)
        enqueue_mock.assert_called_once()
        self.assertEqual(enqueue_mock.call_args.kwargs["template_name"], "welcome_email")

    @patch(EMAIL_TASK)
    def test_activation_requires_terms_version(self, enqueue_mock):
        with self.captureOnCommitCallbacks(execute=True):
            user = UserIdentityService.provision_user_account(
                email="noterms@example.com", first_name="Alan", last_name="Turing",
            )
        payload = UserIdentityService.generate_activation_token_payload(user)

        response = self.client.post(
            self.ACTIVATE_URL,
            {
                "uidb64": payload["uidb64"],
                "token": payload["token"],
                "new_password": "SecurePass123!",
            },
            format="json",
        )

        user.refresh_from_db()
        self.assertEqual(response.status_code, 400)
        self.assertFalse(user.is_active)

    @patch(EMAIL_TASK)
    def test_activation_rejects_invalid_token(self, enqueue_mock):
        with self.captureOnCommitCallbacks(execute=True):
            user = UserIdentityService.provision_user_account(
                email="invalid@example.com", first_name="Ada", last_name="Lovelace",
            )
        payload = UserIdentityService.generate_activation_token_payload(user)

        response = self.client.post(
            self.ACTIVATE_URL,
            {
                "uidb64": payload["uidb64"],
                "token": "invalid-token",
                "new_password": "SecurePass123!",
                "terms_version": "2026-07-09",
            },
            format="json",
        )

        user.refresh_from_db()
        self.assertEqual(response.status_code, 403)
        self.assertFalse(user.is_active)


class GreetingResolutionTests(TestCase):
    """
    Cover for who gets addressed properly and in which language.

    The vocative used to live on the choral profile, so resolving it meant
    reaching from the account into the roster — and a manager or crew member,
    who has no row there, was silently greeted in the nominative. In Polish that
    is not a nuance: "Witaj Krystian" is simply wrong where "Krystianie" belongs.
    """

    def _account(self, first_name: str, vocative: str) -> "User":
        user = User.objects.create_user(
            username=str(uuid4()), email=f"{uuid4()}@example.com",
            password="pw12345678", first_name=first_name,
        )
        UserProfile.objects.create(
            user=user, role=AppRole.MANAGER, first_name_vocative=vocative
        )
        return user

    def test_account_without_a_choral_profile_is_greeted_in_the_vocative(self):
        from .greetings import resolve_vocative

        user = self._account("Krystian", "Krystianie")
        self.assertEqual(resolve_vocative(user, "pl"), "Krystianie")

    def test_non_polish_languages_are_addressed_in_the_nominative(self):
        """French and English have no vocative case; a stored Polish form there
        would read as a misspelling of the person's own name."""
        from .greetings import resolve_vocative

        user = self._account("Krystian", "Krystianie")
        self.assertEqual(resolve_vocative(user, "fr"), "Krystian")
        self.assertEqual(resolve_vocative(user, "en"), "Krystian")

    def test_missing_vocative_falls_back_to_the_first_name(self):
        from .greetings import resolve_vocative

        user = self._account("Krystian", "")
        self.assertEqual(resolve_vocative(user, "pl"), "Krystian")

    def test_account_without_a_profile_row_does_not_crash(self):
        """Provisioning always makes one, but fixtures and legacy rows may not —
        and a greeting is never worth a 500."""
        from .greetings import resolve_vocative

        user = User.objects.create_user(
            username=str(uuid4()), email=f"{uuid4()}@example.com",
            password="pw12345678", first_name="Krystian",
        )
        self.assertEqual(resolve_vocative(user, "pl"), "Krystian")


class ActivationPreviewViewTests(APITestCase):
    PREVIEW_URL = "/api/users/activate/preview/"

    @patch(EMAIL_TASK)
    def test_preview_returns_invitee_name_for_valid_link(self, _enqueue):
        with self.captureOnCommitCallbacks(execute=True):
            user = UserIdentityService.provision_user_account(
                email="preview@example.com", first_name="Ada", last_name="Lovelace",
            )
        payload = UserIdentityService.generate_activation_token_payload(user)

        response = self.client.get(
            self.PREVIEW_URL, {"uid": payload["uidb64"], "token": payload["token"]}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["first_name"], "Ada")
        self.assertIn("first_name_vocative", response.data)
        # The screen names the credential the member is about to secure, so the
        # login is known before the password exists rather than only after.
        self.assertEqual(response.data["email"], "preview@example.com")

    @patch(EMAIL_TASK)
    def test_preview_returns_invitee_language(self, _enqueue):
        """Authoritative confirmation of the link's ?lang= so the activation
        screen can adopt the invitee's language even if the link is tampered."""
        with self.captureOnCommitCallbacks(execute=True):
            user = UserIdentityService.provision_user_account(
                email="lang@example.com", first_name="Ada", last_name="Lovelace",
                language="fr",
            )
        payload = UserIdentityService.generate_activation_token_payload(user)

        response = self.client.get(
            self.PREVIEW_URL, {"uid": payload["uidb64"], "token": payload["token"]}
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["language"], "fr")

    @patch(EMAIL_TASK)
    def test_preview_rejects_invalid_token(self, _enqueue):
        with self.captureOnCommitCallbacks(execute=True):
            user = UserIdentityService.provision_user_account(
                email="preview-bad@example.com", first_name="Ada", last_name="Lovelace",
            )
        payload = UserIdentityService.generate_activation_token_payload(user)

        response = self.client.get(
            self.PREVIEW_URL, {"uid": payload["uidb64"], "token": "invalid-token"}
        )

        self.assertEqual(response.status_code, 403)

    def test_preview_requires_parameters(self):
        response = self.client.get(self.PREVIEW_URL)
        self.assertEqual(response.status_code, 400)


class ActivationEmailLanguageTests(TestCase):
    """The onboarding email BODY itself must render in the invitee's language,
    not just be flagged with it — proven end-to-end through the dispatcher."""

    def test_activation_email_renders_in_chosen_language(self):
        from django.core import mail

        from notifications.email_service import EmailDispatcherService, EmailType

        EmailDispatcherService.dispatch(
            recipient_email="fr@example.com",
            subject="s",
            template_name="account_activation",
            context={
                "first_name": "Amelie",
                "first_name_vocative": "Amelie",
                "activation_link": "https://example.test/activate?lang=fr",
            },
            fallback_language="fr",
            email_type=EmailType.OPERATIONAL,
        )

        self.assertEqual(len(mail.outbox), 1)
        html = str(cast(EmailMultiAlternatives, mail.outbox[0]).alternatives[0][0])
        self.assertIn("Bienvenue dans VoctManager", html)  # FR headline, not the EN msgid

    def test_greeting_is_gendered_by_salutation(self):
        """Optional `salutation` genders only the greeting; NEUTRAL stays genderless."""
        from django.core import mail

        from notifications.email_service import EmailDispatcherService, EmailType

        cases = {
            "F": ("pl", "Droga Maria,"),
            "M": ("pl", "Drogi Maria,"),
            "N": ("pl", "Witaj Maria,"),
        }
        for salutation, (lang, expected) in cases.items():
            mail.outbox.clear()
            EmailDispatcherService.dispatch(
                recipient_email="g@example.com",
                subject="s",
                template_name="account_activation",
                context={
                    "first_name": "Maria",
                    "first_name_vocative": "Maria",
                    "salutation": salutation,
                    "activation_link": "https://example.test/activate",
                },
                fallback_language=lang,
                email_type=EmailType.OPERATIONAL,
            )
            html = str(cast(EmailMultiAlternatives, mail.outbox[0]).alternatives[0][0])
            self.assertIn(expected, html, f"salutation={salutation}")
            # The inelegant "Drogi/a" slash must never appear.
            self.assertNotIn("Drogi/a", html)


class PasswordResetRequestViewTests(APITestCase):
    """The public request endpoint must be enumeration-safe and side-effect-free
    for anyone who is not an active member."""

    REQUEST_URL = "/api/users/password-reset/"

    def setUp(self):
        # Clear the throttle history so the scoped rate limit does not leak
        # across test methods sharing the in-memory cache.
        cache.clear()

    def _active_user(self, email: str) -> "User":
        user = User.objects.create(
            username=str(uuid4()), email=email, first_name="Ada", last_name="Lovelace", is_active=True,
        )
        user.set_password("OldPass123!")
        user.save()
        UserProfile.objects.create(user=user, language="en")
        return user

    @patch(EMAIL_TASK)
    def test_request_queues_reset_email_for_active_user(self, enqueue_mock):
        self._active_user("member@example.com")

        response = self.client.post(self.REQUEST_URL, {"email": "member@example.com"}, format="json")

        self.assertEqual(response.status_code, 200)
        enqueue_mock.assert_called_once()
        self.assertEqual(enqueue_mock.call_args.kwargs["template_name"], "password_reset")

    @patch(EMAIL_TASK)
    def test_request_matches_email_case_insensitively(self, enqueue_mock):
        self._active_user("member@example.com")

        response = self.client.post(self.REQUEST_URL, {"email": "MEMBER@EXAMPLE.COM"}, format="json")

        self.assertEqual(response.status_code, 200)
        enqueue_mock.assert_called_once()

    @patch(EMAIL_TASK)
    def test_request_is_silent_for_unknown_email(self, enqueue_mock):
        response = self.client.post(self.REQUEST_URL, {"email": "ghost@example.com"}, format="json")

        # Enumeration-safe: identical 200, but no e-mail is dispatched.
        self.assertEqual(response.status_code, 200)
        enqueue_mock.assert_not_called()

    @patch(EMAIL_TASK)
    def test_request_is_silent_for_inactive_invited_account(self, enqueue_mock):
        with self.captureOnCommitCallbacks(execute=True):
            UserIdentityService.provision_user_account(
                email="pending@example.com", first_name="Grace", last_name="Hopper",
            )
        enqueue_mock.reset_mock()  # discard the activation email from provisioning

        response = self.client.post(self.REQUEST_URL, {"email": "pending@example.com"}, format="json")

        self.assertEqual(response.status_code, 200)
        enqueue_mock.assert_not_called()


class PasswordResetConfirmViewTests(APITestCase):
    CONFIRM_URL = "/api/users/password-reset/confirm/"

    def setUp(self):
        cache.clear()

    def _active_user(self, email: str) -> "User":
        user = User.objects.create(
            username=str(uuid4()), email=email, first_name="Ada", last_name="Lovelace", is_active=True,
        )
        user.set_password("OldPass123!")
        user.save()
        UserProfile.objects.create(user=user, language="en")
        return user

    @patch(EMAIL_TASK)
    def test_confirm_sets_new_password_and_queues_alert(self, enqueue_mock):
        user = self._active_user("reset@example.com")
        payload = UserIdentityService.generate_activation_token_payload(user)

        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                self.CONFIRM_URL,
                {"uidb64": payload["uidb64"], "token": payload["token"], "new_password": "BrandNew456!"},
                format="json",
            )

        user.refresh_from_db()
        self.assertEqual(response.status_code, 200)
        self.assertTrue(user.check_password("BrandNew456!"))
        self.assertFalse(user.check_password("OldPass123!"))
        enqueue_mock.assert_called_once()
        self.assertEqual(enqueue_mock.call_args.kwargs["template_name"], "password_changed")

    @patch(EMAIL_TASK)
    def test_confirm_rejects_invalid_token(self, enqueue_mock):
        user = self._active_user("badtoken@example.com")
        payload = UserIdentityService.generate_activation_token_payload(user)

        response = self.client.post(
            self.CONFIRM_URL,
            {"uidb64": payload["uidb64"], "token": "not-a-real-token", "new_password": "BrandNew456!"},
            format="json",
        )

        user.refresh_from_db()
        self.assertEqual(response.status_code, 403)
        self.assertTrue(user.check_password("OldPass123!"))
        enqueue_mock.assert_not_called()

    @patch(EMAIL_TASK)
    def test_confirm_rejects_inactive_account(self, enqueue_mock):
        with self.captureOnCommitCallbacks(execute=True):
            user = UserIdentityService.provision_user_account(
                email="inactive@example.com", first_name="Grace", last_name="Hopper",
            )
        enqueue_mock.reset_mock()
        payload = UserIdentityService.generate_activation_token_payload(user)

        response = self.client.post(
            self.CONFIRM_URL,
            {"uidb64": payload["uidb64"], "token": payload["token"], "new_password": "BrandNew456!"},
            format="json",
        )

        self.assertEqual(response.status_code, 403)
        enqueue_mock.assert_not_called()

    @patch(EMAIL_TASK)
    def test_confirm_token_is_single_use(self, enqueue_mock):
        user = self._active_user("reuse@example.com")
        payload = UserIdentityService.generate_activation_token_payload(user)

        with self.captureOnCommitCallbacks(execute=True):
            first = self.client.post(
                self.CONFIRM_URL,
                {"uidb64": payload["uidb64"], "token": payload["token"], "new_password": "BrandNew456!"},
                format="json",
            )
        # The token hashes the old password hash, so rotating it invalidates reuse.
        second = self.client.post(
            self.CONFIRM_URL,
            {"uidb64": payload["uidb64"], "token": payload["token"], "new_password": "Another789!"},
            format="json",
        )

        user.refresh_from_db()
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 403)
        self.assertTrue(user.check_password("BrandNew456!"))


class RbacPermissionTests(TestCase):
    """Role-based access control on the shared permission classes."""

    def setUp(self):
        self.factory = RequestFactory()

    def _request(self, method, user):
        request = getattr(self.factory, method)("/")
        request.user = user
        return request

    def _user_with_role(self, role, *, is_staff=False):
        user = User.objects.create(
            username=str(uuid4()),
            email=f"{uuid4()}@example.com",
            is_staff=is_staff,
        )
        UserProfile.objects.create(user=user, role=role)
        return user

    def test_is_manager_grants_manager_role(self):
        request = self._request("get", self._user_with_role(AppRole.MANAGER))
        self.assertTrue(IsManager().has_permission(request, view=None))

    def test_is_manager_denies_artist_role(self):
        request = self._request("get", self._user_with_role(AppRole.ARTIST))
        self.assertFalse(IsManager().has_permission(request, view=None))

    def test_is_manager_grants_staff_override(self):
        request = self._request("get", self._user_with_role(AppRole.ARTIST, is_staff=True))
        self.assertTrue(IsManager().has_permission(request, view=None))

    def test_read_only_allows_any_authenticated_user_to_read(self):
        request = self._request("get", self._user_with_role(AppRole.ARTIST))
        self.assertTrue(IsManagerOrReadOnly().has_permission(request, view=None))

    def test_read_only_blocks_writes_for_non_managers(self):
        request = self._request("post", self._user_with_role(AppRole.ARTIST))
        self.assertFalse(IsManagerOrReadOnly().has_permission(request, view=None))

    def test_read_only_blocks_anonymous_reads(self):
        request = self._request("get", AnonymousUser())
        self.assertFalse(IsManagerOrReadOnly().has_permission(request, view=None))


def _png_upload(name="photo.png", size=(800, 400), color=(120, 80, 200)):
    """Build an in-memory, non-square PNG upload for avatar tests."""
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format="PNG")
    buffer.seek(0)
    return SimpleUploadedFile(name, buffer.read(), content_type="image/png")


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class AvatarServiceTests(TestCase):
    """The avatar pipeline must always re-encode to two square WebP renders."""

    def setUp(self):
        user = User.objects.create(username=str(uuid4()), email=f"{uuid4()}@example.com")
        self.profile = UserProfile.objects.create(user=user, role=AppRole.ARTIST)

    def test_set_avatar_produces_square_webp_renders(self):
        AvatarService.set_avatar(self.profile, _png_upload())
        self.profile.refresh_from_db()

        self.assertTrue(self.profile.avatar)
        self.assertTrue(self.profile.avatar_thumb)

        with Image.open(self.profile.avatar) as full:
            self.assertEqual(full.format, "WEBP")
            self.assertEqual(full.size, (AVATAR_SIZE, AVATAR_SIZE))
        with Image.open(self.profile.avatar_thumb) as thumb:
            self.assertEqual(thumb.size, (THUMB_SIZE, THUMB_SIZE))

    def test_replacing_avatar_purges_previous_files(self):
        AvatarService.set_avatar(self.profile, _png_upload())
        first_name = self.profile.avatar.name
        first_storage = self.profile.avatar.storage
        assert first_name is not None  # set_avatar always populates the field

        AvatarService.set_avatar(self.profile, _png_upload(color=(10, 10, 10)))
        self.profile.refresh_from_db()

        self.assertNotEqual(self.profile.avatar.name, first_name)
        self.assertFalse(first_storage.exists(first_name))

    def test_clear_avatar_removes_files_and_nulls_fields(self):
        AvatarService.set_avatar(self.profile, _png_upload())
        name, storage = self.profile.avatar.name, self.profile.avatar.storage
        assert name is not None  # set_avatar always populates the field

        AvatarService.clear_avatar(self.profile)
        self.profile.refresh_from_db()

        self.assertFalse(self.profile.avatar)
        self.assertFalse(self.profile.avatar_thumb)
        self.assertFalse(storage.exists(name))

    def test_non_image_payload_is_rejected(self):
        bogus = SimpleUploadedFile("evil.png", b"not-an-image", content_type="image/png")
        with self.assertRaises(InvalidImageException):
            AvatarService.set_avatar(self.profile, bogus)


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class AvatarViewTests(APITestCase):
    AVATAR_URL = "/api/users/me/avatar/"

    def setUp(self):
        self.user = User.objects.create(username=str(uuid4()), email=f"{uuid4()}@example.com")
        UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.client.force_authenticate(self.user)

    def test_upload_returns_absolute_avatar_urls(self):
        response = self.client.post(
            self.AVATAR_URL, {"avatar": _png_upload()}, format="multipart"
        )
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["avatar_url"])
        self.assertTrue(response.data["avatar_thumb_url"])

    def test_upload_without_file_is_rejected(self):
        response = self.client.post(self.AVATAR_URL, {}, format="multipart")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error_code"], "avatar_missing")

    def test_delete_clears_avatar(self):
        self.client.post(self.AVATAR_URL, {"avatar": _png_upload()}, format="multipart")
        response = self.client.delete(self.AVATAR_URL)
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.data["avatar_url"])


class MarkWelcomeSeenViewTests(APITestCase):
    SEEN_URL = "/api/users/me/seen-welcome/"
    ME_URL = "/api/users/me/"

    def setUp(self):
        self.user = User.objects.create(username=str(uuid4()), email=f"{uuid4()}@example.com")
        self.profile = UserProfile.objects.create(user=self.user, role=AppRole.ARTIST)
        self.client.force_authenticate(self.user)

    def test_first_call_stamps_welcome_seen(self):
        self.assertIsNone(self.profile.welcome_seen_at)
        response = self.client.post(self.SEEN_URL)
        self.assertEqual(response.status_code, 200)
        self.assertIsNotNone(response.data["welcome_seen_at"])
        self.profile.refresh_from_db()
        self.assertIsNotNone(self.profile.welcome_seen_at)

    def test_idempotent_keeps_original_timestamp(self):
        first = self.client.post(self.SEEN_URL).data["welcome_seen_at"]
        second = self.client.post(self.SEEN_URL).data["welcome_seen_at"]
        # Set once: a repeat call must not overwrite the original moment.
        self.assertEqual(first, second)

    def test_welcome_seen_at_is_read_only_via_profile_patch(self):
        # The flag is server-authoritative; a client cannot back-date or clear it
        # through the ordinary profile PATCH. It is read-only in the serializer AND
        # the preferences DTO rejects the unknown field outright (400) — either way
        # the value never takes effect.
        response = self.client.patch(
            self.ME_URL,
            {"profile": {"welcome_seen_at": "2000-01-01T00:00:00Z"}},
            format="json",
        )
        self.assertIn(response.status_code, (200, 400))
        self.profile.refresh_from_db()
        self.assertIsNone(self.profile.welcome_seen_at)

    def test_requires_authentication(self):
        self.client.force_authenticate(user=None)
        response = self.client.post(self.SEEN_URL)
        self.assertIn(response.status_code, (401, 403))


class PitchNotationPreferenceTests(APITestCase):
    """The reader's pitch notation rides the ordinary profile PATCH. The DTO
    forbids extra keys, so the field has to exist there or the whole request
    400s; and the view seeds it from the stored profile, so a PATCH about
    anything else keeps it."""

    ME_URL = "/api/users/me/"

    def setUp(self):
        self.user = User.objects.create(
            username=str(uuid4()), email=f"{uuid4()}@example.com",
            first_name="Anna", last_name="Nowak",
        )
        self.profile = UserProfile.objects.create(user=self.user, role=AppRole.MANAGER)
        self.client.force_authenticate(self.user)

    def _patch_profile(self, profile: dict):
        return self.client.patch(self.ME_URL, {"profile": profile}, format="json")

    def test_defaults_to_following_the_language(self):
        self.assertEqual(self.profile.pitch_notation, "")
        response = self.client.get(self.ME_URL)
        self.assertEqual(response.data["profile"]["pitch_notation"], "")

    def test_each_value_is_saved(self):
        for value in ("polish", "international", "french", ""):
            with self.subTest(value=value):
                response = self._patch_profile({"pitch_notation": value})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data["profile"]["pitch_notation"], value)
                self.profile.refresh_from_db()
                self.assertEqual(self.profile.pitch_notation, value)

    def test_unknown_value_is_refused(self):
        self.profile.pitch_notation = "french"
        self.profile.save(update_fields=["pitch_notation"])
        for value in ("german", "Polish", "helmholtz"):
            with self.subTest(value=value):
                response = self._patch_profile({"pitch_notation": value})
                self.assertEqual(response.status_code, 400)
                self.profile.refresh_from_db()
                self.assertEqual(self.profile.pitch_notation, "french")

    def test_patch_without_the_key_keeps_it(self):
        self.profile.pitch_notation = "international"
        self.profile.save(update_fields=["pitch_notation"])
        response = self._patch_profile({"language": "fr"})
        self.assertEqual(response.status_code, 200)
        # The response reports the saved row, not the one the view read first:
        # the panel adopts the language straight from it.
        self.assertEqual(response.data["profile"]["language"], "fr")
        self.assertEqual(response.data["profile"]["pitch_notation"], "international")
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.language, "fr")
        self.assertEqual(self.profile.pitch_notation, "international")


class ApiExceptionHandlerTests(SimpleTestCase):
    """The API error envelope is the contract the frontend parses. Every branch
    must carry a stable, machine-readable `error_code` (so the client maps it to
    curated, localized copy) and a non-empty `detail`."""

    def setUp(self):
        from .exceptions import api_exception_handler

        self.handle = api_exception_handler
        self.context = {"request": RequestFactory().get("/api/test/")}

    def _envelope(self, exc):
        response = self.handle(exc, self.context)
        self.assertIsNotNone(response)
        return response

    def test_domain_exception_uses_explicit_code_and_default_message(self):
        from .exceptions import EmailAlreadyInUseException

        response = self._envelope(EmailAlreadyInUseException())
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["error_code"], "email_taken")
        # Raised without a message → the class default backs `detail`.
        self.assertEqual(response.data["detail"], "This email is already in use.")

    def test_domain_exception_preserves_caller_message_and_derives_code(self):
        from roster.exceptions import ParticipationException

        response = self._envelope(
            ParticipationException("Cannot assign an unconfirmed participation.")
        )
        self.assertEqual(response.data["error_code"], "participation")
        self.assertEqual(
            response.data["detail"], "Cannot assign an unconfirmed participation."
        )

    def test_archive_domain_exception_derives_code_from_class_name(self):
        from archive.exceptions import PieceValidationException

        response = self._envelope(PieceValidationException())
        self.assertEqual(response.data["error_code"], "piece_validation")
        self.assertEqual(
            response.data["detail"], "This archive operation is not allowed."
        )

    def test_pydantic_validation_envelope(self):
        from pydantic import BaseModel, ValidationError

        class _Model(BaseModel):
            age: int

        try:
            _Model(age="not-a-number")
        except ValidationError as exc:
            response = self._envelope(exc)

        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.data["error_code"], "validation_error")
        self.assertEqual(response.data["validation_errors"][0]["field"], "age")

    def test_http_errors_map_to_stable_codes(self):
        from rest_framework.exceptions import (
            NotAuthenticated,
            NotFound,
            PermissionDenied,
            Throttled,
        )

        self.assertEqual(self._envelope(NotFound()).data["error_code"], "not_found")
        self.assertEqual(
            self._envelope(PermissionDenied()).data["error_code"], "forbidden"
        )
        self.assertEqual(
            self._envelope(NotAuthenticated()).data["error_code"], "unauthorized"
        )
        self.assertEqual(self._envelope(Throttled()).data["error_code"], "rate_limited")
        # The original DRF payload is preserved under `errors` for field detail.
        self.assertIn("errors", self._envelope(NotFound()).data)

    def test_unhandled_exception_is_not_swallowed(self):
        # A non-API exception yields None so Django renders its own 500 — the
        # handler must never mask a real server fault as a tidy 400.
        self.assertIsNone(self.handle(Exception("boom"), self.context))


class MakeErrorResponseEnvelopeTests(SimpleTestCase):
    """Hand-written view error responses (auth flows) must speak the same
    envelope as the global handler, and preserve the per-raise stable code the
    client branches on (e.g. `expired_reset_link`)."""

    def setUp(self):
        from .exceptions import make_error_response

        self.make = make_error_response
        self.request = RequestFactory().post("/api/users/password-reset/confirm/")

    def test_envelope_shape_and_message_alias(self):
        from .exceptions import InvalidCredentialsException

        exc = InvalidCredentialsException("expired_reset_link")
        response = self.make(
            self.request,
            status_code=403,
            error_code=str(exc) or exc.code,
            detail="Reset link is invalid or expired.",
        )
        self.assertEqual(response.status_code, 403)
        data = response.data
        self.assertEqual(data["error_code"], "expired_reset_link")
        self.assertEqual(data["detail"], "Reset link is invalid or expired.")
        self.assertEqual(data["message"], data["detail"])  # transitional alias
        self.assertEqual(data["status"], 403)
        self.assertEqual(data["title"], "Forbidden")
        self.assertEqual(data["instance"], "/api/users/password-reset/confirm/")
        self.assertEqual(data["type"], "/errors/expired-reset-link")

    def test_class_code_fallback_when_raised_without_message(self):
        from .exceptions import InvalidCredentialsException

        exc = InvalidCredentialsException()
        self.assertEqual(str(exc) or exc.code, "invalid_credentials")

    def test_validation_errors_passthrough(self):
        response = self.make(
            self.request,
            status_code=400,
            error_code="password_invalid",
            detail="The password does not meet the security requirements.",
            validation_errors={"new_password": ["Too short."]},
        )
        self.assertEqual(response.data["error_code"], "password_invalid")
        self.assertEqual(
            response.data["validation_errors"]["new_password"], ["Too short."]
        )


class AccountErasureTests(TestCase):
    """
    Cover for GDPR erasure actually removing the profile. `delete()` on an
    SoftDeleteModel is a soft delete, which would leave every preference row
    (phone number, height, sizes) intact and still reachable through
    `user.profile`, since the reverse relation resolves via the unfiltered base
    manager. Erasure has to remove the data, not flag it.
    """

    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username=str(uuid4()), email="erasure@example.com", password="pw12345678",
        )
        self.profile = UserProfile.objects.create(
            user=self.user, phone_number="+48 600 100 100", height_cm=180,
            clothing_size="l", shoe_size="42",
        )

    @patch(EMAIL_TASK)
    def test_erasure_removes_the_profile_row_entirely(self, _enqueue_mock):
        from .dtos import UserAccountDeletionDTO

        with self.captureOnCommitCallbacks(execute=True):
            UserIdentityService.process_account_soft_deletion(
                self.user, UserAccountDeletionDTO(current_password="pw12345678"),
            )

        # Not merely hidden by the default manager — gone from the table.
        self.assertFalse(
            UserProfile.all_objects.filter(pk=self.profile.pk).exists()
        )

    @patch(EMAIL_TASK)
    def test_erasure_anonymizes_the_core_identity(self, _enqueue_mock):
        from .dtos import UserAccountDeletionDTO

        with self.captureOnCommitCallbacks(execute=True):
            UserIdentityService.process_account_soft_deletion(
                self.user, UserAccountDeletionDTO(current_password="pw12345678"),
            )

        self.user.refresh_from_db()
        self.assertNotIn("erasure@example.com", self.user.email)
        self.assertFalse(self.user.is_active)

    @patch(EMAIL_TASK)
    def test_erasure_removes_personal_score_marks_and_keeps_the_choirs(self, _enqueue_mock):
        from .dtos import UserAccountDeletionDTO

        marks = _ScoreMarks(self.user)
        with self.captureOnCommitCallbacks(execute=True):
            UserIdentityService.process_account_soft_deletion(
                self.user, UserAccountDeletionDTO(current_password="pw12345678"),
            )

        # Erased ones too: a soft-deleted note on a score is still its text.
        self.assertFalse(
            Annotation.all_objects.filter(
                pk__in=[marks.note.pk, marks.erased.pk],
            ).exists()
        )
        self.assertTrue(Annotation.objects.filter(pk=marks.shared.pk).exists())

    @patch(EMAIL_TASK)
    def test_erasure_removes_how_far_they_read_each_score(self, _enqueue_mock):
        from .dtos import UserAccountDeletionDTO

        marks = _ScoreMarks(self.user)
        AnnotationReadState.objects.create(
            user=self.user, edition=marks.edition, seen_at=timezone.now(),
        )
        with self.captureOnCommitCallbacks(execute=True):
            UserIdentityService.process_account_soft_deletion(
                self.user, UserAccountDeletionDTO(current_password="pw12345678"),
            )

        self.assertFalse(AnnotationReadState.objects.filter(user=self.user).exists())


class _ScoreMarks:
    """One person's marks on one score: a personal note, a personal mark they
    erased, and a mark they put on the choir's layer."""

    def __init__(self, user: "User") -> None:
        composer = Composer.objects.create(first_name="Anton", last_name="Bruckner")
        piece = Piece.objects.create(title="Locus iste", composer=composer)
        self.edition = ScoreEdition.objects.create(
            piece=piece, original_filename="locus.pdf",
            page_count=2, is_default=True, sha256="e" * 64,
        )
        self.note = self._mark(
            user, PERSONAL_ANNOTATION_LAYER, AnnotationType.COMMENT,
            {"x": 0.5, "y": 0.5, "text": "Oddech przed Deo", "display": "pin", "scale": 1.0},
        )
        self.erased = self._mark(
            user, PERSONAL_ANNOTATION_LAYER, AnnotationType.FREEHAND,
            {"paths": [[[0.1, 0.1], [0.2, 0.2]]], "width": 0.004},
        )
        self.erased.delete()
        self.shared = self._mark(
            user, SHARED_ANNOTATION_LAYER, AnnotationType.STAMP,
            {"x": 0.3, "y": 0.3, "symbol": "breath", "scale": 1.0},
        )

    def _mark(self, user: "User", layer: str, kind: str, payload: dict) -> Annotation:
        return Annotation.objects.create(
            edition=self.edition, page_number=2, annotation_type=kind,
            payload=payload, layer_name=layer, created_by=user,
        )


class ScoreMarksExportTests(TestCase):
    """Portability hands back the marks a person drew, and what their notes say."""

    def setUp(self) -> None:
        self.user = User.objects.create_user(
            username=str(uuid4()), email="export@example.com", password="pw12345678",
        )
        self.marks = _ScoreMarks(self.user)

    def test_the_export_lists_live_marks_with_their_text(self) -> None:
        exported = UserPreferencesService.generate_gdpr_export(self.user, {})["score_marks"]
        note = next(row for row in exported if row["type"] == AnnotationType.COMMENT)
        self.assertEqual(note["text"], "Oddech przed Deo")
        self.assertEqual(note["piece"], "Locus iste")
        self.assertEqual(note["page"], 2)
        self.assertEqual(note["layer"], PERSONAL_ANNOTATION_LAYER)
        self.assertFalse(note["erased"])
        stamp = next(row for row in exported if row["type"] == AnnotationType.STAMP)
        self.assertIsNone(stamp["text"])

    def test_the_export_lists_erased_marks_the_database_still_holds(self) -> None:
        exported = UserPreferencesService.generate_gdpr_export(self.user, {})["score_marks"]
        self.assertEqual(len(exported), 3)
        erased = [row for row in exported if row["erased"]]
        self.assertEqual(len(erased), 1)
        self.assertEqual(erased[0]["type"], AnnotationType.FREEHAND)
        self.assertEqual(erased[0]["layer"], PERSONAL_ANNOTATION_LAYER)

    def test_the_export_leaves_out_other_peoples_marks(self) -> None:
        other = User.objects.create_user(
            username=str(uuid4()), email="other@example.com", password="pw12345678",
        )
        exported = UserPreferencesService.generate_gdpr_export(other, {})["score_marks"]
        self.assertEqual(exported, [])

    def test_the_export_lists_how_far_they_read_each_score(self) -> None:
        seen_at = timezone.now()
        AnnotationReadState.objects.create(
            user=self.user, edition=self.marks.edition, seen_at=seen_at,
        )
        exported = UserPreferencesService.generate_gdpr_export(self.user, {})["score_marks_seen"]
        self.assertEqual(
            exported,
            [{
                "edition": str(self.marks.edition.pk),
                "piece": "Locus iste",
                "seen_at": seen_at.isoformat(),
            }],
        )


class AccountEmailAuditCommandTests(TestCase):
    """
    Cover for the pre-flight that gates enforcing e-mail as a real identifier.
    It has to be trustworthy in both directions: silent when the data is clean,
    and refusing to pass when it is not — a false all-clear would send a
    uniqueness migration into a collision mid-deploy.
    """

    def _run(self, **kwargs) -> str:
        from io import StringIO

        from django.core.management import call_command

        out = StringIO()
        call_command("audit_account_emails", stdout=out, **kwargs)
        return out.getvalue()

    def _user(self, email: str):
        return User.objects.create_user(username=str(uuid4()), email=email, password="pw12345678")

    @contextmanager
    def _without_email_constraint(self):
        """
        Drops the case-insensitive unique index for the duration of the block.

        The command exists to inspect a database that does NOT yet have that
        index — it is the pre-flight run before the constraint is applied. Once
        the index exists, the duplicate state it reports can no longer be created
        through the ORM, so removing it is the only way to reach the detection
        path at all.

        Nothing is restored on exit, and nothing needs to be: both SQLite and
        PostgreSQL have transactional DDL, so this class's TestCase rollback
        undoes the drop along with the rows. Rebuilding it here would in fact
        fail — the duplicates are still present until that rollback.
        """
        from django.db import connection

        with connection.cursor() as cursor:
            cursor.execute("DROP INDEX IF EXISTS voct_user_email_ci_uniq;")
        yield

    def test_clean_data_passes(self):
        self._user("ada@example.com")
        self._user("grace@example.com")

        output = self._run()
        self.assertIn("will apply cleanly", output)

    def test_case_insensitive_duplicates_block_the_constraint(self):
        from django.core.management.base import CommandError

        with self._without_email_constraint():
            self._user("ada@example.com")
            self._user("ADA@example.com")

            with self.assertRaises(CommandError) as ctx:
                self._run()
        self.assertIn("duplicate address group", str(ctx.exception))

    @patch(EMAIL_TASK)
    def test_roster_drift_is_reported(self, _enqueue_mock):
        from roster.dtos import ArtistCreateDTO
        from roster.services import ArtistHRService

        with self.captureOnCommitCallbacks(execute=True):
            artist = ArtistHRService.provision_artist(
                ArtistCreateDTO(
                    first_name="Ada", last_name="Lovelace",
                    email="ada@example.com", voice_type="SOP",
                )
            )
        # Simulate the divergence a roster-side write used to create.
        artist.email = "stale@example.com"
        artist.save(update_fields=["email"])

        output = self._run()
        self.assertIn("stale@example.com", output)
        self.assertIn("ada@example.com", output)

    @patch(EMAIL_TASK)
    def test_fix_drift_realigns_the_roster_to_the_account(self, _enqueue_mock):
        from roster.dtos import ArtistCreateDTO
        from roster.models import Artist
        from roster.services import ArtistHRService

        with self.captureOnCommitCallbacks(execute=True):
            artist = ArtistHRService.provision_artist(
                ArtistCreateDTO(
                    first_name="Ada", last_name="Lovelace",
                    email="ada@example.com", voice_type="SOP",
                )
            )
        artist.email = "stale@example.com"
        artist.save(update_fields=["email"])

        self._run(fix_drift=True)

        artist.refresh_from_db()
        self.assertEqual(artist.email, "ada@example.com")
        self.assertEqual(Artist.all_objects.filter(email="stale@example.com").count(), 0)

    @patch(EMAIL_TASK)
    def test_fix_drift_leaves_duplicates_alone(self, _enqueue_mock):
        """Merging accounts decides who keeps the concert history — not a script's
        call. The command must still refuse even when asked to repair."""
        from django.core.management.base import CommandError

        with self._without_email_constraint():
            self._user("ada@example.com")
            self._user("ADA@example.com")

            with self.assertRaises(CommandError):
                self._run(fix_drift=True)
            self.assertEqual(User.objects.filter(email__iexact="ada@example.com").count(), 2)

    def test_blank_addresses_are_reported_but_not_duplicates(self):
        """Two blank addresses are not a collision to resolve by merging — they
        are accounts that simply cannot sign in, and must not mask the real
        duplicate report."""
        User.objects.create_user(username=str(uuid4()), email="", password="pw12345678")
        User.objects.create_user(username=str(uuid4()), email="", password="pw12345678")

        output = self._run()
        self.assertIn("blank address", output)
        self.assertIn("will apply cleanly", output)


class AccountEmailUniquenessConstraintTests(TransactionTestCase):
    """
    Cover for the database actually refusing a duplicate address.

    Every application-side guard is a check-then-insert, so the only real
    enforcement is the index — and an index nobody exercises is an index that
    quietly stops existing after some future migration. TransactionTestCase
    because an IntegrityError marks the surrounding transaction unusable, which a
    single-transaction TestCase cannot recover from.
    """

    def _make(self, email: str):
        return User.objects.create_user(username=str(uuid4()), email=email, password="pw12345678")

    def test_exact_duplicate_is_refused(self):
        self._make("ada@example.com")
        with self.assertRaises(IntegrityError):
            self._make("ada@example.com")

    def test_case_variant_duplicate_is_refused(self):
        """Authentication looks accounts up with `email__iexact`, so a case
        variant is the same account as far as sign-in is concerned."""
        self._make("ada@example.com")
        with self.assertRaises(IntegrityError):
            self._make("ADA@Example.com")

    def test_blank_addresses_do_not_collide(self):
        """`AbstractUser.email` is blankable; several blank rows are accounts that
        cannot sign in, not a collision — the index is partial for this reason."""
        self._make("")
        self._make("")
        self.assertEqual(User.objects.filter(email="").count(), 2)

    @patch(EMAIL_TASK)
    def test_provisioning_reports_a_lost_race_as_a_domain_error(self, _enqueue_mock):
        """Simulates the window between the existence check and the insert: the
        caller must see the ordinary duplicate error, not a 500."""
        self._make("ada@example.com")

        with patch.object(User.objects, "filter") as guard:
            guard.return_value.exists.return_value = False
            with self.assertRaises(EmailAlreadyInUseException):
                UserIdentityService.provision_user_account(
                    email="ADA@example.com", first_name="Ada", last_name="Lovelace",
                )


class ReadinessProbeTests(TestCase):
    """The external uptime monitor branches on this endpoint's status code, so
    200-vs-503 is a production contract rather than cosmetics."""

    URL = "/api/health/ready/"

    def test_liveness_stays_dependency_free(self):
        """`/api/health/` backs the Docker healthcheck. If it ever grew a database
        call, a slow Postgres would start restarting the web container — and take
        celery down with it through `depends_on: service_healthy`."""
        with patch("config.health.connections") as connections_mock:
            response = self.client.get("/api/health/")

        self.assertEqual(response.status_code, 200)
        connections_mock.__getitem__.assert_not_called()

    def test_healthy_stack_reports_ok(self):
        response = self.client.get(self.URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(), {"status": "ok", "checks": {"database": "ok", "redis": "ok"}}
        )

    def test_unreachable_database_degrades_to_503(self):
        with patch("config.health.connections") as connections_mock:
            connections_mock.__getitem__.side_effect = RuntimeError("connection refused")
            with self.assertLogs("config.health", level="ERROR"):
                response = self.client.get(self.URL)

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["status"], "degraded")
        self.assertEqual(response.json()["checks"]["database"], "error")

    def test_unreachable_cache_degrades_to_503(self):
        """Redis backs the cache and the Celery broker alike, so losing it must not
        read as healthy merely because Django can still answer."""
        with (
            patch("config.health.cache.set", side_effect=RuntimeError("connection refused")),
            self.assertLogs("config.health", level="ERROR"),
        ):
            response = self.client.get(self.URL)

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["checks"]["redis"], "error")
        self.assertEqual(response.json()["checks"]["database"], "ok")

    def test_write_only_cache_does_not_pass_as_healthy(self):
        """A Redis at maxmemory under noeviction accepts the connection and answers
        PING happily while dropping writes. The probe does a round-trip, not a ping,
        precisely so that instance is reported degraded."""
        with (
            patch("config.health.cache.get", return_value=None),
            self.assertLogs("config.health", level="ERROR"),
        ):
            response = self.client.get(self.URL)

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["checks"]["redis"], "error")

    def test_driver_detail_never_reaches_an_anonymous_caller(self):
        """The endpoint is unauthenticated and the driver's error text carries
        hostnames and credential fragments; only the check name may travel."""
        secret = "redis://admin:hunter2@10.0.0.5:6379"
        with (
            patch("config.health.cache.set", side_effect=RuntimeError(secret)),
            self.assertLogs("config.health", level="ERROR"),
        ):
            response = self.client.get(self.URL)

        body = response.content.decode()
        self.assertNotIn("10.0.0.5", body)
        self.assertNotIn("hunter2", body)


class BeatHeartbeatTaskTests(SimpleTestCase):
    """Alerting depends on this ping ARRIVING, so the task must fail closed and
    quietly — never by raising into the worker it is meant to vouch for."""

    @override_settings(BEAT_HEARTBEAT_URL="")
    def test_no_monitor_configured_is_a_no_op(self):
        """Dev and CI run without a monitor; the absence must not look like a fault."""
        self.assertFalse(ping_beat_heartbeat())

    @override_settings(BEAT_HEARTBEAT_URL="https://hc-ping.invalid/uuid")
    @patch("core.tasks.requests.get")
    def test_ping_is_sent_when_configured(self, get_mock):
        self.assertTrue(ping_beat_heartbeat())
        get_mock.assert_called_once()
        self.assertEqual(get_mock.call_args.args[0], "https://hc-ping.invalid/uuid")

    @override_settings(BEAT_HEARTBEAT_URL="https://hc-ping.invalid/uuid")
    @patch("core.tasks.requests.get", side_effect=requests.RequestException("unreachable"))
    def test_unreachable_monitor_never_raises(self, _get_mock):
        """A flaky monitor must not generate alerts about itself or burn worker
        slots on retries — the real signal is the ping that never arrives."""
        with self.assertLogs("core.tasks", level="WARNING"):
            self.assertFalse(ping_beat_heartbeat())


class FeedbackReportAPITests(APITestCase):
    """
    The report endpoint's job is to never lose a report and never trust one.
    """

    def setUp(self):
        cache.clear()  # throttle state is cache-backed and leaks between tests
        self.user = User.objects.create_user(
            username=str(uuid4()), email="chorister@voct.test",
            password="pw12345678", first_name="Ala",
        )
        self.url = "/api/feedback/"

    def test_anonymous_cannot_report(self):
        """The reporter is resolved from the session, so there is no anonymous path."""
        response = self.client.post(self.url, {"kind": "BUG", "body": "x"}, format="json")
        self.assertEqual(response.status_code, 401)

    @patch("core.views.FeedbackService.notify_maintainer")
    def test_report_is_attributed_to_the_session_user(self, _notify):
        """A client-supplied reporter must be ignored, not honoured."""
        self.client.force_authenticate(user=self.user)
        other = User.objects.create_user(
            username=str(uuid4()), email="other@voct.test", password="pw12345678",
        )

        response = self.client.post(
            self.url,
            {"kind": "BUG", "body": "Nie mogę otworzyć nut.", "reporter": str(other.id)},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        report = FeedbackReport.objects.get()
        self.assertEqual(report.reporter, self.user)

    @patch("core.views.FeedbackService.notify_maintainer")
    def test_context_is_rebuilt_against_the_whitelist(self, _notify):
        """The blob is client-controlled: unknown keys are dropped and long
        values truncated, so neither storage nor the admin can be flooded."""
        self.client.force_authenticate(user=self.user)

        response = self.client.post(
            self.url,
            {
                "kind": "CONFUSING",
                "body": "Nie wiem, gdzie kliknąć.",
                "route": "/panel/materials",
                "context": {
                    "viewport": "390x844",
                    "online": True,
                    "last_error": "E" * 5000,
                    "cookies": "session=secret",  # not in the spec
                },
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        stored = FeedbackReport.objects.get().context
        self.assertEqual(stored["viewport"], "390x844")
        self.assertIs(stored["online"], True)
        self.assertEqual(len(stored["last_error"]), 2000)
        self.assertNotIn("cookies", stored)

    @patch("core.views.FeedbackService.notify_maintainer")
    def test_non_dict_context_is_discarded_not_rejected(self, _notify):
        """A malformed context must not cost the reporter their report."""
        self.client.force_authenticate(user=self.user)

        response = self.client.post(
            self.url,
            {"kind": "BUG", "body": "Coś nie gra.", "context": ["nope"]},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(FeedbackReport.objects.get().context, {})

    def test_blank_body_is_rejected(self):
        self.client.force_authenticate(user=self.user)
        response = self.client.post(self.url, {"kind": "BUG", "body": "   "}, format="json")
        self.assertEqual(response.status_code, 400)

    @patch(
        "core.views.FeedbackService.notify_maintainer",
        side_effect=RuntimeError("broker unreachable"),
    )
    def test_notification_failure_still_returns_success(self, _notify):
        """A down broker (or a forgotten `docker restart voct_celery`) must never
        tell a member their report failed — that is what stops them reporting."""
        self.client.force_authenticate(user=self.user)

        with self.assertLogs("core.views", level="ERROR"):
            response = self.client.post(
                self.url, {"kind": "BUG", "body": "Aplikacja zamarła."}, format="json"
            )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(FeedbackReport.objects.count(), 1)

    @patch("core.views.FeedbackService.notify_maintainer")
    def test_a_replayed_report_is_filed_once(self, notify):
        """The offline queue replays a report whose reply was lost (a 504 after
        the commit, a client timeout). The capture time minted on the device
        makes the replay recognisable: one row, one notification."""
        self.client.force_authenticate(user=self.user)
        report = {
            "kind": "BUG",
            "body": "Nuty się nie otwierają.",
            "context": {"captured_at": "2026-10-27T18:04:11.532Z"},
        }

        first = self.client.post(self.url, report, format="json")
        again = self.client.post(self.url, report, format="json")

        self.assertEqual(first.status_code, 201)
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.data["id"], first.data["id"])
        self.assertEqual(FeedbackReport.objects.count(), 1)
        notify.assert_called_once()

    @patch("core.views.FeedbackService.notify_maintainer")
    def test_two_reports_sharing_a_capture_time_are_both_filed(self, _notify):
        """Only the same text from the same reporter is a replay."""
        self.client.force_authenticate(user=self.user)
        other = User.objects.create_user(
            username=str(uuid4()), email="second@voct.test", password="pw12345678",
        )
        context = {"captured_at": "2026-10-27T18:04:11.532Z"}

        self.client.post(self.url, {"kind": "BUG", "body": "Pierwsze.", "context": context}, format="json")
        self.client.post(self.url, {"kind": "BUG", "body": "Drugie.", "context": context}, format="json")
        self.client.force_authenticate(user=other)
        self.client.post(self.url, {"kind": "BUG", "body": "Pierwsze.", "context": context}, format="json")

        self.assertEqual(FeedbackReport.objects.count(), 3)


class FeedbackNotificationTests(TestCase):
    """
    The notification is the whole point of the feature: the admin queue is where a
    report is worked, but the e-mail is what makes anyone look. It has to survive
    what members actually type.
    """

    def setUp(self):
        self.user = User.objects.create_user(
            username=str(uuid4()), email="chorister@voct.test",
            password="pw12345678", first_name="Ala", last_name="Kowalska",
        )

    def _report(self, **overrides) -> FeedbackReport:
        return FeedbackReport.objects.create(
            reporter=self.user,
            kind="BUG",
            body=overrides.pop("body", "Nuty się nie otwierają."),
            route=overrides.pop("route", "/panel/materials"),
            context=overrides.pop("context", {"viewport": "390x844", "online": True}),
            **overrides,
        )

    def test_multiline_body_yields_a_single_line_subject(self):
        """A subject is a mail header. A member pressing Enter mid-sentence used
        to make the send raise, losing the notification while the report stayed
        in the queue with nobody looking at it."""
        report = self._report(body="Kliknęłam w nuty\r\ni strona\nzostała pusta.")

        subject = FeedbackService.build_subject(report)

        self.assertNotIn("\n", subject)
        self.assertNotIn("\r", subject)
        self.assertIn("Kliknęłam w nuty i strona została pusta.", subject)

    def test_long_body_is_elided_not_cut_mid_air(self):
        report = self._report(body="a" * 400)

        subject = FeedbackService.build_subject(report)

        self.assertTrue(subject.endswith("…"))
        self.assertLess(len(subject), 120)

    @patch("core.services.send_transactional_email_task")
    def test_notification_renders_and_reaches_the_configured_inbox(self, task):
        """Renders both templates for real: a template fault would otherwise only
        surface inside the Celery worker, long after the reporter saw success."""
        report = self._report(body="Coś\nnie gra.")

        with self.settings(FEEDBACK_NOTIFICATION_EMAIL="maintainer@voct.test"):
            FeedbackService.notify_maintainer(report)

        kwargs = task.delay.call_args.kwargs
        self.assertEqual(kwargs["recipient_email"], "maintainer@voct.test")
        self.assertIn("Ala Kowalska", kwargs["context"]["reporter"])
        self.assertIn(str(report.id), kwargs["context"]["admin_url"])

        for suffix in ("html", "txt"):
            rendered = render_to_string(
                f"emails/{kwargs['template_name']}.{suffix}",
                {"lang": "pl", **kwargs["context"]},
            )
            self.assertIn("nie gra.", rendered)

    @patch("core.services.send_transactional_email_task")
    def test_boolean_context_reads_as_words_not_python(self, task):
        """`online` is a real bool in the snapshot, and `str(True)` puts Python's
        own repr in front of a human reading the mail on a phone."""
        report = self._report(context={"online": False, "viewport": "390x844"})

        FeedbackService.notify_maintainer(report)

        rows = {row["label"]: row["value"] for row in task.delay.call_args.kwargs["context"]["rows"]}
        self.assertEqual(rows["Online"], "Nie")
        self.assertEqual(rows["Viewport"], "390x844")

    @patch("core.services.send_transactional_email_task")
    def test_purged_reporter_does_not_break_the_notification(self, task):
        """SET_NULL keeps the report after a GDPR erasure; the e-mail must still
        be sendable — a defect outlives the account that found it."""
        report = self._report()
        FeedbackReport.objects.filter(pk=report.pk).update(reporter=None)
        report.refresh_from_db()

        FeedbackService.notify_maintainer(report)

        self.assertTrue(task.delay.called)


class ResetTestDataCommandTests(TransactionTestCase):
    """
    Guards the pre-test-round wipe. The interlocks matter more than the deletion
    itself: this command runs against production, where the cost of an over-broad
    table list is unrecoverable data rather than a failing assertion.

    TransactionTestCase because the command truncates. Postgres creates every
    Django foreign key DEFERRABLE INITIALLY DEFERRED, so rows written inside an
    open transaction leave pending trigger events, and it refuses to TRUNCATE a
    table that has them — a single-transaction TestCase would fixture itself out
    of the very statement under test. Committed fixtures are what the command
    meets in production anyway.
    """

    def setUp(self) -> None:
        self.superuser = User.objects.create_superuser(
            username="root", email="root@example.com", password="rootpass123"
        )
        self.member = User.objects.create_user(
            username="singer", email="singer@example.com", password="singerpass123"
        )
        # Created explicitly: no signal builds a profile, the service layer does.
        # Both are needed here — the superuser's must survive, the member's must
        # cascade away with the account.
        UserProfile.objects.create(user=self.superuser)
        UserProfile.objects.create(user=self.member)
        Donation.objects.create(email="donor@example.com", amount=Decimal("250.00"))
        PatronLead.objects.create(
            first_name="Anna", last_name="Kowalska", email="patron@example.com"
        )
        DocumentCategory.objects.create(name="Statut", slug="statut")
        Composer.objects.create(last_name="Bach", first_name="Johann Sebastian")
        FeedbackReport.objects.create(reporter=self.member, body="Coś nie działa.")

    def _run(self, **kwargs: object) -> None:
        call_command("reset_test_data", stdout=io.StringIO(), **kwargs)

    def test_wipe_list_never_contains_a_protected_table(self) -> None:
        command = ResetTestData()
        tables = set(command._resolve_tables())

        for table in (
            "payments_donation",
            "payments_patronlead",
            "documents_document",
            "documents_documentcategory",
            "core_user_profile",
            "auth_user",
        ):
            self.assertNotIn(table, tables, f"{table} must survive the wipe")

    def test_wipe_list_covers_implicit_m2m_through_tables(self) -> None:
        # A hand-maintained list is exactly what misses these, and their rows
        # outlive the wipe as dangling references if they are skipped.
        tables = set(ResetTestData()._resolve_tables())
        self.assertIn("roster_rehearsal_invited_participations", tables)

    def test_preserves_payments_documents_and_superuser(self) -> None:
        self._run(noinput=True, keep_media=True)

        self.assertEqual(Donation.objects.count(), 1)
        self.assertEqual(PatronLead.objects.count(), 1)
        self.assertEqual(DocumentCategory.objects.count(), 1)
        self.assertTrue(User.objects.filter(pk=self.superuser.pk).exists())
        self.assertTrue(UserProfile.objects.filter(user=self.superuser).exists())

    def test_wipes_operational_data_and_non_superuser_accounts(self) -> None:
        self._run(noinput=True, keep_media=True)

        self.assertEqual(Composer.all_objects.count(), 0)
        self.assertEqual(FeedbackReport.all_objects.count(), 0)
        self.assertFalse(User.objects.filter(pk=self.member.pk).exists())
        # Cascaded through the account rather than truncated, which is what lets
        # the superuser keep theirs.
        self.assertFalse(UserProfile.all_objects.filter(user_id=self.member.pk).exists())

    def test_soft_deleted_rows_are_removed_not_just_flagged(self) -> None:
        # The trap this command exists to avoid: `.delete()` on a soft-delete
        # queryset flips `is_deleted` and leaves the row, so a wipe that looks
        # clean through the ORM still collides on unique constraints later.
        Composer.objects.all().delete()
        self.assertEqual(Composer.all_objects.count(), 1)

        self._run(noinput=True, keep_media=True)

        self.assertEqual(Composer.all_objects.count(), 0)

    def test_dry_run_changes_nothing(self) -> None:
        self._run(dry_run=True, noinput=True)

        self.assertEqual(Composer.all_objects.count(), 1)
        self.assertTrue(User.objects.filter(pk=self.member.pk).exists())

    def test_refuses_to_run_without_a_surviving_superuser(self) -> None:
        User.objects.filter(is_superuser=True).delete()

        with self.assertRaises(CommandError):
            self._run(noinput=True, keep_media=True)

        self.assertEqual(Composer.all_objects.count(), 1)


class CalendarFeedTests(TestCase):
    """The subscribed .ics is a chorister-facing door like any other.

    It used to be the one that wrote its own visibility rule: three conditions
    typed by hand, of which the third disagreed with the panel. A DRAFT concert
    — absent from the schedule, never announced, still being planned — was
    published into the singer's calendar, where it survives in whatever client
    synced it.
    """

    def setUp(self) -> None:
        from roster.models import Artist, Participation, Project, Rehearsal

        self.Artist = Artist
        self.Participation = Participation
        self.Project = Project
        self.Rehearsal = Rehearsal

        user = get_user_model().objects.create_user(
            username="ics-ada", email="ics-ada@test.pl", password="pw123456"
        )
        # English so the assertions read the labels rather than a catalog.
        UserProfile.objects.create(user=user, role=AppRole.ARTIST, language="en")
        self.user = user
        self.artist = Artist.objects.create(
            user=user, first_name="Ada", last_name="Alto",
            email="ics-ada@test.pl", voice_type="A",
        )

    def _project(self, title: str, status: str):
        return self.Project.objects.create(
            title=title,
            date_time=timezone.now() + timedelta(days=20),
            status=status,
            timezone="Europe/Warsaw",
        )

    def _seat(self, project, status=None):
        return self.Participation.objects.create(
            artist=self.artist,
            project=project,
            status=status or self.Participation.Status.CONFIRMED,
        )

    def _feed(self) -> str:
        """Unfolded, because these tests are about what a subscriber reads.

        The wire format breaks every content line at 75 octets (RFC 5545 §3.1),
        which lands mid-word and mid-phone-number. Asserting against the raw
        text would be asserting where the fold falls; `test_no_content_line
        _exceeds_the_octet_ceiling` is the one place that reads the wire itself.
        """
        return ICalGeneratorService.generate_user_feed(self.user).replace("\r\n ", "")

    def test_the_endpoint_answers_a_client_that_asks_for_a_calendar(self) -> None:
        """Apple's calendar client sends `Accept: text/calendar` and nothing else.

        Against DRF's default renderers that header matches neither JSON nor the
        browsable HTML, so content negotiation refused the request with 406
        before the view ran — for weeks, while Google's `*/*` sailed through and
        made the endpoint look healthy.
        """
        # Throttle counters live in the shared cache and survive between tests
        # in a run, so a suite-wide sweep would otherwise answer 429 here.
        cache.clear()
        project = self._project("Requiem", self.Project.Status.ACTIVE)
        self._seat(project)
        url = f"/api/calendar/{self.user.profile.calendar_token}/feed.ics"

        for accept in (
            "text/calendar",
            "text/calendar, text/x-vcalendar",
            "*/*",
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        ):
            with self.subTest(accept=accept):
                response = self.client.get(url, headers={"accept": accept})

                self.assertEqual(response.status_code, 200)
                self.assertEqual(
                    response["Content-Type"], "text/calendar; charset=utf-8"
                )
                self.assertIn("BEGIN:VCALENDAR", response.content.decode("utf-8"))

    def test_a_reset_token_is_answered_by_the_status_code_alone(self) -> None:
        response = self.client.get(
            "/api/calendar/2a5f4a1e-0000-4000-8000-000000000000/feed.ics",
            headers={"accept": "text/calendar"},
        )

        self.assertEqual(response.status_code, 404)
        # The renderer above would otherwise stamp a Python repr of DRF's detail
        # dict with this feed's own content type.
        self.assertNotIn(b"ErrorDetail", response.content)

    def test_a_calendar_with_nothing_in_it_is_still_named(self) -> None:
        """An account with no artist profile behind it reaches the empty feed.

        That feed used to carry no name, and clients fall back to labelling the
        calendar with the subscription URL — token and all — in the member's
        calendar list.
        """
        nobody = get_user_model().objects.create_user(
            username="ics-nobody", email="ics-nobody@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=nobody, role=AppRole.MANAGER, language="pl")

        feed = ICalGeneratorService.generate_user_feed(nobody)

        self.assertIn("X-WR-CALNAME:VoctEnsemble", feed)
        self.assertIn("NAME:VoctEnsemble", feed)

    def test_no_content_line_exceeds_the_octet_ceiling(self) -> None:
        project = self._project("Wcielenie", self.Project.Status.ACTIVE)
        project.entrance_note = "Wejście od zakrystii, drzwi po lewej stronie prezbiterium"
        project.parking_note = "Parking przy plebanii, wjazd od ul. Rakowieckiej; miejsc mało"
        project.dress_code_female = "Czarna długa suknia, czarne buty na płaskim obcasie"
        project.save()
        self._seat(project)

        wire = ICalGeneratorService.generate_user_feed(self.user)

        # A filled Polish day card runs past 500 octets on one DESCRIPTION line.
        for line in wire.split("\r\n"):
            self.assertLessEqual(len(line.encode("utf-8")), 75, line)
        # The cut may never land inside a multi-byte character: the diacritics
        # have to survive unfolding intact.
        self.assertIn("prezbiterium", wire.replace("\r\n ", ""))
        self.assertIn("miejsc mało", wire.replace("\r\n ", ""))

    def test_a_draft_concert_never_reaches_the_calendar(self) -> None:
        live = self._project("Requiem", self.Project.Status.ACTIVE)
        draft = self._project("Coś, o czym nikt nie wie", self.Project.Status.DRAFT)
        self._seat(live)
        self._seat(draft)

        feed = self._feed()

        self.assertIn("Requiem", feed)
        self.assertNotIn("nikt nie wie", feed)

    def test_a_seat_the_singer_gave_up_takes_its_concert_with_it(self) -> None:
        declined = self._project("Nieszpory", self.Project.Status.ACTIVE)
        self._seat(declined, status=self.Participation.Status.DECLINED)

        self.assertNotIn("Nieszpory", self._feed())

    def test_a_sectional_for_other_voices_stays_out(self) -> None:
        project = self._project("Requiem", self.Project.Status.ACTIVE)
        seat = self._seat(project)

        self.Rehearsal.objects.create(
            project=project, date_time=timezone.now() + timedelta(days=5),
            focus="Tutti",
        )
        basses = self.Rehearsal.objects.create(
            project=project, date_time=timezone.now() + timedelta(days=6),
            focus="Tylko basy",
        )
        other_seat = self.Participation.objects.create(
            artist=self.Artist.objects.create(
                first_name="Bo", last_name="Bass", email="ics-bo@test.pl", voice_type="B",
            ),
            project=project,
            status=self.Participation.Status.CONFIRMED,
        )
        basses.invited_participations.add(other_seat)
        mine = self.Rehearsal.objects.create(
            project=project, date_time=timezone.now() + timedelta(days=7),
            focus="Alty",
        )
        mine.invited_participations.add(seat)

        deleted = self.Rehearsal.objects.create(
            project=project, date_time=timezone.now() + timedelta(days=8),
            focus="Odwołana",
        )
        deleted.is_deleted = True
        deleted.save(update_fields=["is_deleted"])

        feed = self._feed()

        self.assertIn("Tutti", feed)
        self.assertIn("Alty", feed)
        self.assertNotIn("Tylko basy", feed)
        self.assertNotIn("Odwołana", feed)

    def test_the_day_facts_travel_with_the_concert(self) -> None:
        project = self._project("Requiem", self.Project.Status.ACTIVE)
        project.call_time = project.date_time - timedelta(hours=2)
        project.entrance_note = "Wejście boczne, brama 2"
        project.parking_note = "Dziedziniec"
        project.onsite_contact_name = "Anna Nowak"
        project.onsite_contact_phone = "+48 600 000 000"
        project.save()
        plan_day(project, {"kind": "WARMUP", "starts_at": "18:40", "minutes": 30})
        self._seat(project)

        feed = self._feed()

        self.assertIn(f"Warm-up: 18:40{HOURS_DASH}19:10", feed)
        self.assertIn("Parking: Dziedziniec", feed)
        self.assertIn(r"On-site contact: Anna Nowak\, +48 600 000 000", feed)
        # Escaped exactly once: escaping a part and then the whole assembled
        # string doubled every backslash the first pass had written.
        self.assertIn(r"Entrance: Wejście boczne\, brama 2", feed)
        self.assertNotIn(r"\\,", feed)

    def test_a_point_off_concert_day_states_its_date(self) -> None:
        """The entry sits on concert day, so a bare "19:15" inside it reads as
        that day's evening; the acoustic rehearsal the evening before says so."""
        from core.ical_service import ICalGeneratorService
        from roster.domain.day_timeline import localize

        project = self._project("Requiem", self.Project.Status.ACTIVE)
        plan_day(
            project,
            {"kind": "WARMUP", "starts_at": "11:00"},
            {"kind": "SOUNDCHECK", "starts_at": "19:15", "minutes": 165, "day": -1},
        )

        concert_date = localize(project.date_time, project.timezone).date()
        evening_before = (concert_date - timedelta(days=1)).strftime("%d.%m.%Y")
        description = ICalGeneratorService._project_description(project)

        self.assertIn(
            f"Próba akustyczna: {evening_before} 19:15{HOURS_DASH}22:00", description
        )
        self.assertIn("Rozśpiewanie: 11:00", description.splitlines())

    def test_an_entry_lists_only_the_readers_own_points(self) -> None:
        """A seat's entry is its plan: the basses' sectional and the crew's
        set-up are not an alto's appointments."""
        project = self._project("Requiem", self.Project.Status.ACTIVE)
        plan_day(
            project,
            {"kind": "LOAD_IN", "starts_at": "15:00", "minutes": 60},
            {"kind": "WARMUP", "starts_at": "17:00", "called": "SECTIONS", "called_sections": "TB"},
            {"kind": "SOUNDCHECK", "starts_at": "18:00"},
        )
        self._seat(project)

        feed = self._feed()

        self.assertIn("Sound check: 18:00", feed)
        self.assertNotIn("Warm-up", feed)
        self.assertNotIn("Set-up", feed)

    def _trip(self):
        """Concert Sunday 11.10.2026 13:30 Warsaw with the call at 12:30; the
        acoustic rehearsal on Saturday at 19:20 for everyone; the departure on
        Saturday at 14:00 and the return on Monday at 09:00 for the travelling
        party only."""
        from datetime import UTC, datetime

        trip = self.Project.objects.create(
            title="Pochwała Stworzenia",
            date_time=datetime(2026, 10, 11, 11, 30, tzinfo=UTC),
            call_time=datetime(2026, 10, 11, 10, 30, tzinfo=UTC),
            status=self.Project.Status.ACTIVE,
            timezone="Europe/Warsaw",
        )
        plan_day(
            trip,
            {"starts_at": "14:00", "label": "Wyjazd", "day": -1, "called": "TRAVELLERS"},
            {"kind": "SOUNDCHECK", "starts_at": "19:20", "day": -1},
            {"starts_at": "09:00", "label": "Powrót", "day": 1, "called": "TRAVELLERS"},
        )
        return trip

    def test_a_traveller_entry_spans_the_trip(self) -> None:
        """An entry that opened at the on-site call would put the traveller in
        Warsaw on Sunday while the coach leaves Kraków on Saturday."""
        self._seat(self._trip())

        feed = self._feed()

        self.assertIn("DTSTART:20261010T120000Z", feed)
        self.assertIn("DTEND:20261012T070000Z", feed)
        # The entry says what 14:00 on Saturday is, and dates the downbeat,
        # which would otherwise read as that first day's hour.
        self.assertIn(r"DESCRIPTION:Plan starts: Wyjazd\, 10.10.2026 14:00\n", feed)
        self.assertIn(r"Concert: 11.10.2026 13:30", feed)

    def test_a_joiner_entry_opens_where_they_are_due(self) -> None:
        from roster.models import FALLBACK_EVENT_DURATION_MINUTES

        trip = self._trip()
        seat = self._seat(trip)
        seat.joins_on_site = True
        seat.save(update_fields=["joins_on_site"])

        feed = self._feed()

        self.assertIn("DTSTART:20261010T172000Z", feed)
        # The return is not theirs: the entry closes on the concert's reserved
        # block, not on Monday morning.
        reserved_end = trip.date_time + timedelta(minutes=FALLBACK_EVENT_DURATION_MINUTES)
        self.assertIn(f"DTEND:{reserved_end.strftime('%Y%m%dT%H%M%SZ')}", feed)
        self.assertIn(r"DESCRIPTION:Plan starts: Sound check\, 10.10.2026 19:20\n", feed)

    def test_a_one_day_entry_still_opens_at_the_call(self) -> None:
        project = self._project("Requiem", self.Project.Status.ACTIVE)
        project.call_time = project.date_time - timedelta(hours=2)
        project.save(update_fields=["call_time"])
        self._seat(project)

        feed = self._feed()

        self.assertIn(f"DTSTART:{project.call_time.strftime('%Y%m%dT%H%M%SZ')}", feed)
        self.assertNotIn("Plan starts", feed)

    def test_an_empty_fact_states_nothing(self) -> None:
        project = self._project("Requiem", self.Project.Status.ACTIVE)
        self._seat(project)

        feed = self._feed()

        # The old feed printed every label with an empty value after it.
        self.assertNotIn("Parking:", feed)
        self.assertNotIn("Dress Code (Male):", feed)


class CalendarFeedConductorTests(TestCase):
    """A conductor holds no seat, so the feed used to be empty of the very dates
    they are the reason for.

    The panel and the file deliberately disagree about drafts: `get_artist_schedule`
    hands a conductor their unpublished plans because they are the one assembling
    them, while this file leaves the panel for a calendar provider that mirrors and
    re-reads it on its own cadence. Both halves are asserted here so neither is
    "fixed" into agreement by accident.
    """

    def setUp(self) -> None:
        from roster.models import Artist, Project, Rehearsal

        self.Project = Project
        self.Rehearsal = Rehearsal

        user = get_user_model().objects.create_user(
            username="ics-maestro", email="ics-maestro@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=user, role=AppRole.ARTIST, language="en")
        self.user = user
        self.conductor = Artist.objects.create(
            user=user, first_name="Maria", last_name="Maestro",
            email="ics-maestro@test.pl", voice_type="DIR",
        )

    def _podium(self, title: str, status: str):
        return self.Project.objects.create(
            title=title,
            date_time=timezone.now() + timedelta(days=20),
            status=status,
            timezone="Europe/Warsaw",
            conductor=self.conductor,
        )

    def _feed(self) -> str:
        """Unfolded — see the note on the same helper in `CalendarFeedTests`."""
        return ICalGeneratorService.generate_user_feed(self.user).replace("\r\n ", "")

    def test_the_podium_reaches_the_calendar_with_every_rehearsal(self) -> None:
        project = self._podium("Requiem", self.Project.Status.ACTIVE)
        self.Rehearsal.objects.create(
            project=project, date_time=timezone.now() + timedelta(days=5),
            focus="Tutti",
        )
        # A sectional invites named singers, none of them the conductor — who
        # still runs it. The cast's rule would have dropped this row.
        from roster.models import Artist, Participation

        sectional = self.Rehearsal.objects.create(
            project=project, date_time=timezone.now() + timedelta(days=6),
            focus="Tylko basy",
        )
        sectional.invited_participations.add(
            Participation.objects.create(
                artist=Artist.objects.create(
                    first_name="Bo", last_name="Bass",
                    email="ics-bo2@test.pl", voice_type="BAS",
                ),
                project=project,
                status=Participation.Status.CONFIRMED,
            )
        )

        feed = self._feed()

        self.assertIn("Requiem", feed)
        self.assertIn("Tutti", feed)
        self.assertIn("Tylko basy", feed)

    def test_a_draft_stays_in_the_panel_and_out_of_the_file(self) -> None:
        from roster.queries.schedule_queries import get_artist_schedule

        draft = self._podium("Plan na maj", self.Project.Status.DRAFT)
        self.Rehearsal.objects.create(
            project=draft, date_time=timezone.now() + timedelta(days=5),
            focus="Czytanie",
        )

        schedule = get_artist_schedule(self.user)
        projects_qs, rehearsals_qs = schedule.projects, schedule.rehearsals

        # The panel keeps giving them the plan they are still making…
        self.assertIn(draft.id, {project.id for project in projects_qs})
        self.assertEqual(rehearsals_qs.count(), 1)
        # …and nothing of it is written into a file that syncs elsewhere.
        feed = self._feed()
        self.assertNotIn("Plan na maj", feed)
        self.assertNotIn("Czytanie", feed)

    def test_a_cancelled_podium_project_takes_its_rehearsals_with_it(self) -> None:
        cancelled = self._podium("Odwołany", self.Project.Status.CANCELLED)
        self.Rehearsal.objects.create(
            project=cancelled, date_time=timezone.now() + timedelta(days=5),
            focus="Nieaktualna",
        )

        feed = self._feed()

        self.assertNotIn("Odwołany", feed)
        self.assertNotIn("Nieaktualna", feed)

    def test_the_day_facts_travel_to_the_podium_too(self) -> None:
        project = self._podium("Requiem", self.Project.Status.ACTIVE)
        project.entrance_note = "Wejście od zakrystii"
        project.onsite_contact_phone = "+48 600 000 000"
        project.save()

        feed = self._feed()

        self.assertIn("Entrance: Wejście od zakrystii", feed)
        self.assertIn("On-site contact: +48 600 000 000", feed)


class SeasonCalendarFeedTests(TestCase):
    """The manager's second subscription: every published date the personal
    feed does not already carry, and nothing at all once the account stops
    being entitled to it."""

    def setUp(self) -> None:
        from roster.models import Artist, Participation, Project, Rehearsal

        self.Artist = Artist
        self.Participation = Participation
        self.Project = Project
        self.Rehearsal = Rehearsal

        user = get_user_model().objects.create_user(
            username="ics-office", email="ics-office@test.pl", password="pw123456"
        )
        UserProfile.objects.create(
            user=user, role=AppRole.MANAGER, language="en",
            season_calendar_enabled=True, season_calendar_token=uuid4(),
        )
        self.user = user

    def _project(self, title: str, status: str | None = None):
        return self.Project.objects.create(
            title=title,
            date_time=timezone.now() + timedelta(days=20),
            status=status or self.Project.Status.ACTIVE,
            timezone="Europe/Warsaw",
        )

    def _rehearsal(self, project, focus: str):
        return self.Rehearsal.objects.create(
            project=project, date_time=timezone.now() + timedelta(days=5), focus=focus,
        )

    def _season(self) -> str:
        """Unfolded — see the note on the same helper in `CalendarFeedTests`."""
        return ICalGeneratorService.generate_season_feed(self.user).replace("\r\n ", "")

    def test_a_manager_without_a_seat_gets_every_published_date(self) -> None:
        live = self._project("Requiem")
        self._rehearsal(live, "Tutti")
        gone = self._rehearsal(live, "Skreślona")
        gone.is_deleted = True
        gone.save(update_fields=["is_deleted"])
        draft = self._project("Plan na maj", self.Project.Status.DRAFT)
        self._rehearsal(draft, "Czytanie")
        cancelled = self._project("Odwołany", self.Project.Status.CANCELLED)
        self._rehearsal(cancelled, "Nieaktualna")

        feed = self._season()

        self.assertIn("Requiem", feed)
        self.assertIn("Tutti", feed)
        for absent in ("Skreślona", "Plan na maj", "Czytanie", "Odwołany", "Nieaktualna"):
            with self.subTest(absent=absent):
                self.assertNotIn(absent, feed)

    def test_a_season_entry_spans_the_whole_trip(self) -> None:
        """No seat stands behind a season date, so it opens at the travelling
        party's departure, whoever else joins on site."""
        from datetime import UTC, datetime

        trip = self.Project.objects.create(
            title="Pochwała Stworzenia",
            date_time=datetime(2026, 10, 11, 11, 30, tzinfo=UTC),
            status=self.Project.Status.ACTIVE,
            timezone="Europe/Warsaw",
        )
        plan_day(
            trip,
            {"starts_at": "14:00", "label": "Wyjazd", "day": -1, "called": "TRAVELLERS"},
        )

        self.assertIn("DTSTART:20261010T120000Z", self._season())

    def test_the_season_carries_only_what_the_own_feed_does_not(self) -> None:
        artist = self.Artist.objects.create(
            user=self.user, first_name="Olga", last_name="Office",
            email="ics-office@test.pl", voice_type="A",
        )
        sung = self._project("Requiem")
        self.Participation.objects.create(
            artist=artist, project=sung, status=self.Participation.Status.CONFIRMED,
        )
        tutti = self._rehearsal(sung, "Tutti")
        sectional = self._rehearsal(sung, "Tylko basy")
        sectional.invited_participations.add(
            self.Participation.objects.create(
                artist=self.Artist.objects.create(
                    first_name="Bo", last_name="Bass", email="ics-bo3@test.pl", voice_type="B",
                ),
                project=sung,
                status=self.Participation.Status.CONFIRMED,
            )
        )
        elsewhere = self._project("Nieszpory")

        own = ICalGeneratorService.generate_user_feed(self.user).replace("\r\n ", "")
        season = self._season()

        self.assertIn(f"UID:project_{sung.id}@", own)
        self.assertIn(f"UID:rehearsal_{tutti.id}@", own)
        self.assertNotIn(f"UID:project_{sung.id}@", season)
        self.assertNotIn(f"UID:rehearsal_{tutti.id}@", season)
        # The basses' sectional is not in the manager's own feed, so the season
        # is where it has to be.
        self.assertIn(f"UID:rehearsal_{sectional.id}@", season)
        self.assertIn(f"UID:project_{elsewhere.id}@", season)

    def test_the_season_calendar_is_named_apart_from_the_personal_one(self) -> None:
        feed = self._season()

        self.assertIn("X-WR-CALNAME:VoctEnsemble · Season", feed)
        self.assertNotIn("X-WR-CALNAME:VoctEnsemble\r\n", feed)

    def test_a_switched_off_feed_is_an_empty_calendar_and_not_an_error(self) -> None:
        self._project("Requiem")
        UserProfile.objects.filter(user=self.user).update(season_calendar_enabled=False)
        self.user.refresh_from_db()

        feed = self._season()

        self.assertNotIn("BEGIN:VEVENT", feed)
        self.assertIn("X-WR-CALNAME:VoctEnsemble · Season", feed)

    def test_the_address_outlives_the_role_but_not_the_season(self) -> None:
        self._project("Requiem")

        with self.subTest("demoted"):
            UserProfile.objects.filter(user=self.user).update(role=AppRole.ARTIST)
            self.user.refresh_from_db()
            self.assertNotIn("BEGIN:VEVENT", self._season())

        with self.subTest("switched off"):
            UserProfile.objects.filter(user=self.user).update(role=AppRole.MANAGER)
            self.user.is_active = False
            self.user.save(update_fields=["is_active"])
            self.user.refresh_from_db()
            self.assertNotIn("BEGIN:VEVENT", self._season())

    def test_staff_is_served_whatever_the_role(self) -> None:
        self._project("Requiem")
        UserProfile.objects.filter(user=self.user).update(role=AppRole.ARTIST)
        self.user.is_staff = True
        self.user.save(update_fields=["is_staff"])
        self.user.refresh_from_db()

        self.assertIn("Requiem", self._season())


class SeasonCalendarEndpointTests(APITestCase):
    def setUp(self) -> None:
        # Throttle counters live in the shared cache and survive between tests.
        cache.clear()
        self.manager = get_user_model().objects.create_user(
            username="season-mgr", email="season-mgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER, language="en")
        self.singer = get_user_model().objects.create_user(
            username="season-singer", email="season-singer@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.singer, role=AppRole.ARTIST, language="en")

    def _toggle(self, enabled: object):
        return self.client.post(
            "/api/users/me/season-calendar/", {"enabled": enabled}, format="json"
        )

    def _fetch(self, token: str):
        return self.client.get(
            f"/api/calendar/{token}/season.ics", headers={"accept": "text/calendar"}
        )

    def test_the_switch_is_offered_to_managers_only(self) -> None:
        self.client.force_authenticate(self.singer)
        self.assertIsNone(self.client.get("/api/users/me/").data["profile"]["season_calendar"])
        self.assertEqual(self._toggle(True).status_code, 403)

        self.client.force_authenticate(self.manager)
        self.assertEqual(
            self.client.get("/api/users/me/").data["profile"]["season_calendar"],
            {"enabled": False, "token": None},
        )

    def test_turning_it_off_keeps_the_address_and_empties_it(self) -> None:
        self.client.force_authenticate(self.manager)

        on = self._toggle(True)
        self.assertEqual(on.status_code, 200)
        token = on.data["season_calendar"]["token"]
        self.assertTrue(on.data["season_calendar"]["enabled"])
        self.assertEqual(self._fetch(token).status_code, 200)

        off = self._toggle(False)
        self.assertEqual(off.data["season_calendar"], {"enabled": False, "token": token})
        response = self._fetch(token)
        self.assertEqual(response.status_code, 200)
        self.assertNotIn(b"BEGIN:VEVENT", response.content)

        # Back on, same address: nothing on the phone has to be re-subscribed.
        self.assertEqual(self._toggle(True).data["season_calendar"]["token"], token)

    def test_a_reset_retires_the_old_address(self) -> None:
        self.client.force_authenticate(self.manager)
        old = self._toggle(True).data["season_calendar"]["token"]

        reset = self.client.post("/api/users/me/reset-season-calendar-token/")

        new = reset.data["season_calendar"]["token"]
        self.assertNotEqual(new, old)
        self.assertEqual(self._fetch(old).status_code, 404)
        self.assertEqual(self._fetch(new).status_code, 200)

    def test_the_personal_token_does_not_open_the_season(self) -> None:
        self.client.force_authenticate(self.manager)
        self._toggle(True)

        self.assertEqual(self._fetch(str(self.manager.profile.calendar_token)).status_code, 404)

    def test_only_a_json_boolean_flips_the_switch(self) -> None:
        self.client.force_authenticate(self.manager)

        self.assertEqual(self._toggle("true").status_code, 400)
