"""
@file tests.py
@description API-level tests for the messaging domain: thread initiation by both
             parties, the hybrid ping-routing rule (directed assignee vs. management
             pool), thread reuse that keeps to the chosen recipient, queryset
             isolation (a manager who is a thread's artist sees it as its artist),
             unread accounting (bell rows read with their thread), manager-only
             triage, a message no account wrote, channel seats that
             close with their source (grant expiry, demotion), and erasure reaching
             the copies in other people's notifications.
             Notification emission is asserted by mocking NotificationService where
             it is *looked up* (messaging.services), keeping the suite decoupled from
             the email/push transport.
@module messaging/tests
"""
import json
from datetime import timedelta
from typing import Any
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from core.constants import AppRole
from core.models import UserProfile
from core.signals import account_soft_deleted
from notifications.models import Notification, NotificationType
from roster.models import Artist, Participation, Project, RehearsalDelegate, VoiceType

from .models import (
    ChannelMembership,
    ChannelMessage,
    ChannelRole,
    Message,
    ProjectChannel,
    Thread,
    ThreadReadState,
    ThreadStatus,
)
from .selectors import MESSAGE_PAGE_SIZE
from .services import ERASED_BODY, ChannelService, MessagingService

User = get_user_model()

# Patched where it is *looked up* (the service module), not where it is defined.
EMIT = "messaging.services.NotificationService.create_notification"
# The transport behind a real notification row, for tests that need the row itself.
ROUTE = "notifications.tasks.route_notification_task.delay"

THREADS = "/api/messaging/threads/"


class MessagingFlowTests(APITestCase):
    def setUp(self) -> None:
        self.manager = self._user("m1", "m1@test.pl", AppRole.MANAGER)
        self.manager2 = self._user("m2", "m2@test.pl", AppRole.MANAGER)

        self.artist_user = self._user("a1", "a1@test.pl", AppRole.ARTIST)
        self.artist = Artist.objects.create(
            user=self.artist_user, first_name="Ada", last_name="Lewandowska",
            email="a1@test.pl", voice_type=VoiceType.TENOR,
        )

        self.other_user = self._user("a2", "a2@test.pl", AppRole.ARTIST)
        self.other_artist = Artist.objects.create(
            user=self.other_user, first_name="Bo", last_name="Mazur",
            email="a2@test.pl", voice_type=VoiceType.BASS,
        )

    @staticmethod
    def _user(username: str, email: str, role: str):
        user = User.objects.create_user(username=username, email=email, password="pw123456")
        UserProfile.objects.create(user=user, role=role)
        return user

    # ------------------------------------------------------------------ #
    # Initiation + ping routing                                          #
    # ------------------------------------------------------------------ #

    def test_artist_opens_thread_directed_to_chosen_manager(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        with patch(EMIT) as emit, self.captureOnCommitCallbacks(execute=True):
            resp = self.client.post(
                THREADS,
                {"subject": "Spóźnię się", "body": "Będę 10 min później", "assignee_id": self.manager.id},
                format="json",
            )

        self.assertEqual(resp.status_code, 201)
        thread = Thread.objects.get()
        self.assertEqual(thread.assignee_id, self.manager.id)
        self.assertEqual(thread.status, ThreadStatus.OPEN)
        self.assertEqual(thread.artist_id, self.artist.id)

        self.assertEqual(emit.call_count, 1)
        dto = emit.call_args.args[0]
        self.assertEqual(dto.recipient_id, str(self.manager.id))
        self.assertEqual(dto.notification_type, NotificationType.MESSAGE_RECEIVED)

    def test_artist_opens_unassigned_thread_fans_out_to_all_managers(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        with patch(EMIT) as emit, self.captureOnCommitCallbacks(execute=True):
            resp = self.client.post(THREADS, {"subject": "Pytanie", "body": "Czy są nuty?"}, format="json")

        self.assertEqual(resp.status_code, 201)
        recipients = {c.args[0].recipient_id for c in emit.call_args_list}
        self.assertEqual(recipients, {str(self.manager.id), str(self.manager2.id)})

    def test_manager_reply_pings_only_the_artist(self) -> None:
        # Artist opens (no capture → its own on_commit emit does not fire).
        self.client.force_authenticate(user=self.artist_user)
        opened = self.client.post(
            THREADS, {"subject": "Cześć", "body": "wiadomość", "assignee_id": self.manager.id}, format="json"
        )
        thread_id = opened.json()["id"]

        self.client.force_authenticate(user=self.manager)
        with patch(EMIT) as emit, self.captureOnCommitCallbacks(execute=True):
            reply = self.client.post(f"{THREADS}{thread_id}/messages/", {"body": "Odpowiadam"}, format="json")

        self.assertEqual(reply.status_code, 201)
        self.assertEqual(emit.call_count, 1)
        self.assertEqual(emit.call_args.args[0].recipient_id, str(self.artist_user.id))

    # ------------------------------------------------------------------ #
    # Scoping, unread accounting, triage                                 #
    # ------------------------------------------------------------------ #

    def test_artist_cannot_see_other_artists_threads(self) -> None:
        self.client.force_authenticate(user=self.manager)
        self.client.post(THREADS, {"subject": "X", "body": "y", "artist_id": str(self.other_artist.id)}, format="json")

        self.client.force_authenticate(user=self.artist_user)
        resp = self.client.get(THREADS)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json(), [])

    def test_unread_count_drops_after_mark_read(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        self.client.post(THREADS, {"subject": "q", "body": "b", "assignee_id": self.manager.id}, format="json")
        thread_id = str(Thread.objects.get().id)

        self.client.force_authenticate(user=self.manager)
        self.assertEqual(self.client.get(f"{THREADS}unread-count/").json()["unread_count"], 1)

        self.assertEqual(self.client.post(f"{THREADS}{thread_id}/read/").status_code, 204)
        self.assertEqual(self.client.get(f"{THREADS}unread-count/").json()["unread_count"], 0)

    def test_reading_a_thread_reads_its_bell_rows(self) -> None:
        """One conversation is counted once: opening it reads the bell rows its
        messages wrote to this reader, and nobody else's, and no other thread's."""
        thread = Thread.objects.create(artist=self.artist, subject="Nuty", assignee=self.manager)
        other = Thread.objects.create(artist=self.other_artist, subject="Inne", assignee=self.manager)

        def row(recipient: Any, about: Thread) -> Notification:
            return Notification.objects.create(
                recipient=recipient,
                notification_type=NotificationType.MESSAGE_RECEIVED,
                metadata={"thread_id": str(about.id), "title": about.subject},
            )

        first, second = row(self.manager, thread), row(self.manager, thread)
        elsewhere = row(self.manager, other)
        someone_else = row(self.manager2, thread)

        self.client.force_authenticate(user=self.manager)
        self.assertEqual(self.client.post(f"{THREADS}{thread.id}/read/").status_code, 204)

        for notification in (first, second, elsewhere, someone_else):
            notification.refresh_from_db()
        self.assertTrue(first.is_read)
        self.assertTrue(second.is_read)
        self.assertFalse(elsewhere.is_read)
        self.assertFalse(someone_else.is_read)

    def test_replying_reads_the_rows_it_answers(self) -> None:
        """Answering is reading. A row written after the reply is still news."""
        thread = Thread.objects.create(artist=self.artist, subject="Nuty", assignee=self.manager)
        earlier = Notification.objects.create(
            recipient=self.manager,
            notification_type=NotificationType.MESSAGE_RECEIVED,
            metadata={"thread_id": str(thread.id)},
        )

        self.client.force_authenticate(user=self.manager)
        with patch(EMIT):
            self.client.post(f"{THREADS}{thread.id}/messages/", {"body": "Już patrzę"}, format="json")
        later = Notification.objects.create(
            recipient=self.manager,
            notification_type=NotificationType.MESSAGE_RECEIVED,
            metadata={"thread_id": str(thread.id)},
        )

        earlier.refresh_from_db()
        later.refresh_from_db()
        self.assertTrue(earlier.is_read)
        self.assertFalse(later.is_read)

    def test_triage_patch_is_manager_only(self) -> None:
        self.client.force_authenticate(user=self.manager)
        created = self.client.post(THREADS, {"subject": "X", "body": "y", "artist_id": str(self.artist.id)}, format="json")
        thread_id = created.json()["id"]

        self.client.force_authenticate(user=self.artist_user)
        denied = self.client.patch(f"{THREADS}{thread_id}/", {"status": ThreadStatus.RESOLVED}, format="json")
        self.assertEqual(denied.status_code, 403)

        self.client.force_authenticate(user=self.manager)
        ok = self.client.patch(f"{THREADS}{thread_id}/", {"status": ThreadStatus.RESOLVED}, format="json")
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(Thread.objects.get(id=thread_id).status, ThreadStatus.RESOLVED)

    def test_recipients_lists_managers_excluding_self(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        resp = self.client.get(f"{THREADS}recipients/")
        self.assertEqual(resp.status_code, 200)
        self.assertEqual({r["id"] for r in resp.json()}, {self.manager.id, self.manager2.id})

    # ------------------------------------------------------------------ #
    # Privacy: assignee gates manager visibility (no cross-manager peek)  #
    # ------------------------------------------------------------------ #

    def test_manager_cannot_see_peers_directed_thread(self) -> None:
        # Artist directs a thread to manager1 → private to artist + manager1.
        self.client.force_authenticate(user=self.artist_user)
        created = self.client.post(
            THREADS,
            {"subject": "Prywatne", "body": "tylko dla Ciebie", "assignee_id": self.manager.id},
            format="json",
        )
        thread_id = created.json()["id"]

        # A peer manager sees neither the row nor the detail.
        self.client.force_authenticate(user=self.manager2)
        self.assertEqual(self.client.get(THREADS).json(), [])
        self.assertEqual(self.client.get(f"{THREADS}{thread_id}/").status_code, 404)

        # The assignee does see it.
        self.client.force_authenticate(user=self.manager)
        self.assertIn(thread_id, {t["id"] for t in self.client.get(THREADS).json()})

    def test_unassigned_thread_is_visible_to_every_manager(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        created = self.client.post(THREADS, {"subject": "Do biura", "body": "pytanie"}, format="json")
        thread_id = created.json()["id"]

        for mgr in (self.manager, self.manager2):
            self.client.force_authenticate(user=mgr)
            self.assertIn(thread_id, {t["id"] for t in self.client.get(THREADS).json()})

    def test_manager_reply_claims_unassigned_thread(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        created = self.client.post(THREADS, {"subject": "Do biura", "body": "pytanie"}, format="json")
        thread_id = created.json()["id"]

        # manager1 replies to the queue thread → claims it.
        self.client.force_authenticate(user=self.manager)
        with patch(EMIT), self.captureOnCommitCallbacks(execute=True):
            reply = self.client.post(f"{THREADS}{thread_id}/messages/", {"body": "odpowiadam"}, format="json")
        self.assertEqual(reply.status_code, 201)
        self.assertEqual(Thread.objects.get(id=thread_id).assignee_id, self.manager.id)

        # It is now private: the peer no longer sees it.
        self.client.force_authenticate(user=self.manager2)
        self.assertEqual(self.client.get(f"{THREADS}{thread_id}/").status_code, 404)

    def test_manager_can_release_thread_back_to_queue(self) -> None:
        # Manager-initiated thread → assignee defaults to the creator (private).
        self.client.force_authenticate(user=self.manager)
        created = self.client.post(
            THREADS, {"subject": "X", "body": "y", "artist_id": str(self.artist.id)}, format="json"
        )
        thread_id = created.json()["id"]

        self.client.force_authenticate(user=self.manager2)
        self.assertEqual(self.client.get(f"{THREADS}{thread_id}/").status_code, 404)

        # Owner releases it (assignee → null) → back to the shared queue.
        self.client.force_authenticate(user=self.manager)
        released = self.client.patch(f"{THREADS}{thread_id}/", {"assignee_id": None}, format="json")
        self.assertEqual(released.status_code, 200)

        # The peer sees it again.
        self.client.force_authenticate(user=self.manager2)
        self.assertEqual(self.client.get(f"{THREADS}{thread_id}/").status_code, 200)

    # ------------------------------------------------------------------ #
    # Faza 3: dedup + GDPR erasure                                       #
    # ------------------------------------------------------------------ #

    def test_artist_undirected_general_threads_are_deduped(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        first = self.client.post(THREADS, {"subject": "Pytanie 1", "body": "a"}, format="json")
        self.assertEqual(first.status_code, 201)
        second = self.client.post(THREADS, {"subject": "Pytanie 2", "body": "b"}, format="json")
        self.assertEqual(second.status_code, 200)  # reused, not created
        self.assertEqual(Thread.objects.filter(artist=self.artist).count(), 1)
        self.assertEqual(first.json()["id"], second.json()["id"])

    def test_directed_general_thread_is_not_deduped(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        self.client.post(THREADS, {"subject": "Q1", "body": "a"}, format="json")
        directed = self.client.post(
            THREADS, {"subject": "Q2", "body": "b", "assignee_id": self.manager.id}, format="json"
        )
        self.assertEqual(directed.status_code, 201)
        self.assertEqual(Thread.objects.filter(artist=self.artist).count(), 2)

    def test_manager_project_threads_are_deduped_per_project(self) -> None:
        project = Project.objects.create(title="Lux Aeterna")
        self.client.force_authenticate(user=self.manager)
        first = self.client.post(
            THREADS,
            {"subject": "Solo", "body": "a", "artist_id": str(self.artist.id),
             "context_type": "PROJECT", "context_id": str(project.id)},
            format="json",
        )
        self.assertEqual(first.status_code, 201)
        second = self.client.post(
            THREADS,
            {"subject": "Strój", "body": "b", "artist_id": str(self.artist.id),
             "context_type": "PROJECT", "context_id": str(project.id)},
            format="json",
        )
        self.assertEqual(second.status_code, 200)  # reused, not duplicated
        self.assertEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(
            Thread.objects.filter(artist=self.artist, context_type="PROJECT").count(), 1
        )

        other = Project.objects.create(title="Miserere")
        third = self.client.post(
            THREADS,
            {"subject": "Inny", "body": "c", "artist_id": str(self.artist.id),
             "context_type": "PROJECT", "context_id": str(other.id)},
            format="json",
        )
        self.assertEqual(third.status_code, 201)  # different project → fresh thread
        self.assertEqual(
            Thread.objects.filter(artist=self.artist, context_type="PROJECT").count(), 2
        )

    # ------------------------------------------------------------------ #
    # Reuse keeps to the chosen recipient                                #
    # ------------------------------------------------------------------ #

    def test_undirected_question_never_lands_in_a_claimed_thread(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        first = self.client.post(THREADS, {"subject": "Q1", "body": "a"}, format="json")
        self.client.force_authenticate(user=self.manager)
        self.client.post(f"{THREADS}{first.json()['id']}/messages/", {"body": "biorę"}, format="json")

        self.client.force_authenticate(user=self.artist_user)
        with patch(EMIT) as emit, self.captureOnCommitCallbacks(execute=True):
            second = self.client.post(THREADS, {"subject": "Q2", "body": "b"}, format="json")

        self.assertEqual(second.status_code, 201)
        self.assertIsNone(Thread.objects.get(id=second.json()["id"]).assignee_id)
        recipients = {c.args[0].recipient_id for c in emit.call_args_list}
        self.assertEqual(recipients, {str(self.manager.id), str(self.manager2.id)})

    def test_undirected_question_never_lands_in_a_directed_thread(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        directed = self.client.post(
            THREADS, {"subject": "Q1", "body": "a", "assignee_id": self.manager.id}, format="json"
        )
        undirected = self.client.post(THREADS, {"subject": "Q2", "body": "b"}, format="json")
        self.assertEqual(undirected.status_code, 201)
        self.assertNotEqual(undirected.json()["id"], directed.json()["id"])
        self.assertIsNone(Thread.objects.get(id=undirected.json()["id"]).assignee_id)

    def test_artist_project_thread_reuse_follows_the_chosen_manager(self) -> None:
        project = Project.objects.create(title="Lux Aeterna")
        base = {"subject": "Strój", "context_type": "PROJECT", "context_id": str(project.id)}
        self.client.force_authenticate(user=self.artist_user)
        to_first = self.client.post(
            THREADS, {**base, "body": "a", "assignee_id": self.manager.id}, format="json"
        )

        with patch(EMIT) as emit, self.captureOnCommitCallbacks(execute=True):
            to_second = self.client.post(
                THREADS, {**base, "body": "b", "assignee_id": self.manager2.id}, format="json"
            )
        self.assertEqual(to_second.status_code, 201)
        self.assertEqual(Thread.objects.get(id=to_second.json()["id"]).assignee_id, self.manager2.id)
        self.assertEqual({c.args[0].recipient_id for c in emit.call_args_list}, {str(self.manager2.id)})

        again = self.client.post(
            THREADS, {**base, "body": "c", "assignee_id": self.manager.id}, format="json"
        )
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.json()["id"], to_first.json()["id"])

    def test_manager_addressing_a_colleague_never_writes_into_their_thread(self) -> None:
        project = Project.objects.create(title="Lux Aeterna")
        payload = {
            "subject": "Solo", "body": "tylko m2", "artist_id": str(self.artist.id),
            "context_type": "PROJECT", "context_id": str(project.id),
        }
        self.client.force_authenticate(user=self.manager2)
        private = self.client.post(THREADS, payload, format="json").json()["id"]

        self.client.force_authenticate(user=self.manager)
        handed = self.client.post(
            THREADS, {**payload, "body": "od m1", "assignee_id": self.manager2.id}, format="json"
        )

        self.assertEqual(handed.status_code, 201)
        self.assertNotEqual(handed.json()["id"], private)
        self.assertNotIn("tylko m2", [m["body"] for m in handed.json()["messages"]])
        self.assertEqual(Message.objects.filter(thread_id=private).count(), 1)
        self.assertEqual(Thread.objects.get(id=handed.json()["id"]).assignee_id, self.manager2.id)

    # ------------------------------------------------------------------ #
    # A named recipient is a manager, whoever names them                  #
    # ------------------------------------------------------------------ #

    def test_manager_cannot_hand_a_thread_to_a_non_manager(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post(
            THREADS,
            {"subject": "X", "body": "y", "artist_id": str(self.artist.id),
             "assignee_id": self.other_user.id},
            format="json",
        )
        self.assertEqual(resp.status_code, 400)
        self.assertFalse(Thread.objects.exists())

    def test_manager_can_hand_a_new_thread_to_a_colleague(self) -> None:
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post(
            THREADS,
            {"subject": "X", "body": "y", "artist_id": str(self.artist.id),
             "assignee_id": self.manager2.id},
            format="json",
        )
        self.assertEqual(resp.status_code, 201)
        self.assertEqual(Thread.objects.get(id=resp.json()["id"]).assignee_id, self.manager2.id)

    def test_reply_reopens_resolved_thread(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        opened = self.client.post(
            THREADS, {"subject": "Q", "body": "a", "assignee_id": self.manager.id}, format="json"
        )
        thread_id = opened.json()["id"]

        self.client.force_authenticate(user=self.manager)
        self.client.patch(f"{THREADS}{thread_id}/", {"status": ThreadStatus.RESOLVED}, format="json")
        self.assertEqual(Thread.objects.get(id=thread_id).status, ThreadStatus.RESOLVED)

        self.client.force_authenticate(user=self.artist_user)
        with patch(EMIT), self.captureOnCommitCallbacks(execute=True):
            reply = self.client.post(f"{THREADS}{thread_id}/messages/", {"body": "jeszcze coś"}, format="json")
        self.assertEqual(reply.status_code, 201)
        self.assertEqual(Thread.objects.get(id=thread_id).status, ThreadStatus.OPEN)

    def test_gdpr_erasure_blanks_messages_and_soft_deletes_threads(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        self.client.post(
            THREADS, {"subject": "Q", "body": "sekret", "assignee_id": self.manager.id}, format="json"
        )
        thread_id = Thread.objects.get().id

        account_soft_deleted.send(sender=self.__class__, user=self.artist_user)

        self.assertTrue(
            all(m.body == "[treść usunięta]" for m in Message.objects.filter(thread_id=thread_id))
        )
        self.assertFalse(Thread.objects.filter(id=thread_id).exists())  # soft-deleted
        self.assertTrue(Thread.all_objects.filter(id=thread_id).exists())

    def test_gdpr_erasure_blanks_the_copy_in_the_recipient_s_notifications(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        with patch(ROUTE), self.captureOnCommitCallbacks(execute=True):
            self.client.post(
                THREADS,
                {"subject": "Zwolnienie", "body": "sekret", "assignee_id": self.manager.id},
                format="json",
            )
        copy = Notification.objects.get(recipient=self.manager)
        self.assertEqual(copy.metadata["message"], "sekret")

        account_soft_deleted.send(sender=self.__class__, user=self.artist_user)

        copy.refresh_from_db()
        kept = json.dumps(copy.metadata, ensure_ascii=False)
        for trace in ("sekret", "Zwolnienie", "Lewandowska"):
            self.assertNotIn(trace, kept)
        self.assertEqual(copy.metadata["thread_id"], str(Thread.all_objects.get().id))

    def test_gdpr_erasure_finds_copies_written_before_they_named_their_sender(self) -> None:
        own = Thread.objects.create(artist=self.artist, subject="Stare", assignee=self.manager)
        Message.objects.create(thread=own, sender=self.artist_user, body="stary sekret")
        other = Thread.objects.create(artist=self.other_artist, subject="Cudze", assignee=self.manager)

        def legacy_copy(recipient: Any, thread: Thread, body: str) -> Notification:
            return Notification.objects.create(
                recipient=recipient,
                notification_type=NotificationType.MESSAGE_RECEIVED,
                metadata={"thread_id": str(thread.id), "title": thread.subject,
                          "sender_name": "someone", "message": body, "snippet": body},
            )

        to_manager = legacy_copy(self.manager, own, "stary sekret")
        to_artist = legacy_copy(self.artist_user, own, "odpowiedź")
        unrelated = legacy_copy(self.manager, other, "cudze")

        account_soft_deleted.send(sender=self.__class__, user=self.artist_user)

        for row in (to_manager, to_artist, unrelated):
            row.refresh_from_db()
        self.assertEqual(to_manager.metadata["message"], ERASED_BODY)
        self.assertEqual(to_manager.metadata["snippet"], ERASED_BODY)
        self.assertEqual(to_manager.metadata["sender_name"], "")
        self.assertEqual(to_manager.metadata["title"], ERASED_BODY)
        self.assertEqual(to_artist.metadata["message"], "odpowiedź")  # their own inbox
        self.assertEqual(unrelated.metadata["message"], "cudze")

    def test_gdpr_erasure_of_a_manager_keeps_the_artist_s_subject(self) -> None:
        self.client.force_authenticate(user=self.artist_user)
        opened = self.client.post(
            THREADS, {"subject": "Nuty", "body": "pytanie", "assignee_id": self.manager.id}, format="json"
        )
        self.client.force_authenticate(user=self.manager)
        with patch(ROUTE), self.captureOnCommitCallbacks(execute=True):
            self.client.post(
                f"{THREADS}{opened.json()['id']}/messages/", {"body": "poufna odpowiedź"}, format="json"
            )
        copy = Notification.objects.get(recipient=self.artist_user)

        account_soft_deleted.send(sender=self.__class__, user=self.manager)

        copy.refresh_from_db()
        self.assertEqual(copy.metadata["message"], ERASED_BODY)
        self.assertEqual(copy.metadata["snippet"], ERASED_BODY)
        self.assertEqual(copy.metadata["sender_name"], "")
        self.assertEqual(copy.metadata["title"], "Nuty")

    # ------------------------------------------------------------------ #
    # A manager who is a thread's artist; a message no account wrote     #
    # ------------------------------------------------------------------ #

    def _conductor(self) -> Artist:
        user = self._user("dyr", "dyr@test.pl", AppRole.MANAGER)
        return Artist.objects.create(
            user=user, first_name="Jan", last_name="Dyrygent", email="dyr@test.pl", voice_type=VoiceType.BASS,
        )

    def test_a_manager_who_is_the_artist_sees_and_loads_the_thread(self) -> None:
        conductor = self._conductor()
        self.client.force_authenticate(user=self.manager)
        opened = self.client.post(
            THREADS, {"subject": "Program", "body": "Pytanie", "artist_id": str(conductor.id)}, format="json"
        )
        thread_id = opened.json()["id"]
        self.assertFalse(opened.json()["viewer_is_party"])

        self.client.force_authenticate(user=conductor.user)
        listed = self.client.get(THREADS).json()
        self.assertEqual([row["id"] for row in listed], [thread_id])
        self.assertTrue(listed[0]["viewer_is_party"])
        self.assertEqual(self.client.get(f"{THREADS}{thread_id}/").status_code, 200)

        self.client.force_authenticate(user=self.manager2)
        self.assertEqual(self.client.get(THREADS).json(), [])
        self.assertEqual(self.client.get(f"{THREADS}{thread_id}/").status_code, 404)

    def test_the_artist_side_manager_neither_claims_nor_triages_the_thread(self) -> None:
        conductor = self._conductor()
        thread = Thread.objects.create(artist=conductor, subject="Z kolejki")
        self.client.force_authenticate(user=conductor.user)

        with patch(EMIT) as emit, self.captureOnCommitCallbacks(execute=True):
            reply = self.client.post(f"{THREADS}{thread.id}/messages/", {"body": "Dopisuję"}, format="json")
        patched = self.client.patch(f"{THREADS}{thread.id}/", {"status": ThreadStatus.RESOLVED}, format="json")

        self.assertEqual(reply.status_code, 201)
        thread.refresh_from_db()
        self.assertIsNone(thread.assignee_id)
        recipients = {c.args[0].recipient_id for c in emit.call_args_list}
        self.assertEqual(recipients, {str(self.manager.id), str(self.manager2.id)})
        self.assertEqual(patched.status_code, 403)
        self.assertEqual(thread.status, ThreadStatus.OPEN)

    def test_a_message_no_account_wrote_reaches_the_artist_alone_under_its_name(self) -> None:
        thread = Thread.objects.create(artist=self.artist, subject="Zgłoszenie", assignee=self.manager)

        with patch(ROUTE), self.captureOnCommitCallbacks(execute=True):
            MessagingService.post_authored_message(thread=thread, author_name="Asystent AI", body="Odpowiedź")

        copy = Notification.objects.get()
        self.assertEqual(copy.recipient_id, self.artist_user.id)
        self.assertEqual(copy.metadata["sender_name"], "Asystent AI")
        self.assertEqual(copy.metadata["sender_id"], "")
        self.assertFalse(ThreadReadState.objects.exists())

        self.client.force_authenticate(user=self.artist_user)
        shown = self.client.get(f"{THREADS}{thread.id}/").json()["messages"]
        self.assertEqual(
            [(m["sender"], m["author_name"], m["is_mine"]) for m in shown], [(None, "Asystent AI", False)],
        )


class ConversationWindowTests(APITestCase):
    """
    The conversation endpoint hands out ONE window of a history, not the history:
    it is polled every 10s and a thread accumulates across a season.
    """

    def setUp(self) -> None:
        self.manager = User.objects.create_user(username="wm", email="wm@test.pl", password="pw123456")
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        self.artist_user = User.objects.create_user(username="wa", email="wa@test.pl", password="pw123456")
        UserProfile.objects.create(user=self.artist_user, role=AppRole.ARTIST)
        self.artist = Artist.objects.create(
            user=self.artist_user, first_name="Wit", last_name="Nowak",
            email="wa@test.pl", voice_type=VoiceType.BASS,
        )
        self.thread = Thread.objects.create(
            artist=self.artist, subject="Długa rozmowa", assignee=self.manager
        )
        self.client.force_authenticate(user=self.artist_user)

    def _seed(self, count: int) -> list[Message]:
        """`created_at` is auto_now_add, so the spacing is stamped on afterwards."""
        base = timezone.now() - timedelta(minutes=count + 1)
        seeded = []
        for index in range(count):
            message = Message.objects.create(
                thread=self.thread, sender=self.artist_user, body=f"m{index}"
            )
            Message.objects.filter(pk=message.pk).update(created_at=base + timedelta(minutes=index))
            message.refresh_from_db()
            seeded.append(message)
        return seeded

    def _detail(self, **params) -> dict:
        response = self.client.get(f"{THREADS}{self.thread.id}/", params)
        self.assertEqual(response.status_code, 200)
        return response.json()

    def test_detail_serves_the_tail_window(self) -> None:
        seeded = self._seed(MESSAGE_PAGE_SIZE + 10)
        body = self._detail()
        self.assertEqual(len(body["messages"]), MESSAGE_PAGE_SIZE)
        self.assertEqual(body["messages"][-1]["id"], str(seeded[-1].id))
        self.assertEqual(body["messages"][0]["id"], str(seeded[10].id))
        self.assertTrue(body["messages_page"]["has_older"])
        self.assertFalse(body["messages_page"]["reset"])

    def test_short_conversation_reports_nothing_older(self) -> None:
        self._seed(3)
        body = self._detail()
        self.assertEqual(len(body["messages"]), 3)
        self.assertFalse(body["messages_page"]["has_older"])

    def test_before_cursor_walks_back_from_a_held_message(self) -> None:
        seeded = self._seed(MESSAGE_PAGE_SIZE + 10)
        response = self.client.get(
            f"{THREADS}{self.thread.id}/messages/", {"before": str(seeded[10].id)}
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual([m["id"] for m in body["messages"]], [str(m.id) for m in seeded[:10]])
        self.assertFalse(body["messages_page"]["has_older"])

    def test_unknown_before_cursor_answers_an_empty_window(self) -> None:
        self._seed(3)
        response = self.client.get(
            f"{THREADS}{self.thread.id}/messages/",
            {"before": "00000000-0000-0000-0000-000000000000"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["messages"], [])

    def test_since_carries_only_the_delta(self) -> None:
        seeded = self._seed(5)
        body = self._detail(since=seeded[2].created_at.isoformat())
        self.assertEqual([m["id"] for m in body["messages"]], [str(seeded[3].id), str(seeded[4].id)])
        self.assertFalse(body["messages_page"]["reset"])

    def test_since_with_nothing_new_carries_no_messages(self) -> None:
        seeded = self._seed(5)
        body = self._detail(since=seeded[-1].created_at.isoformat())
        self.assertEqual(body["messages"], [])
        # The head still travels: unread and triage state are what the poll is also for.
        self.assertEqual(body["subject"], "Długa rozmowa")

    def test_a_poll_too_far_behind_is_told_to_start_over(self) -> None:
        seeded = self._seed(MESSAGE_PAGE_SIZE + 10)
        body = self._detail(since=seeded[0].created_at.isoformat())
        self.assertTrue(body["messages_page"]["reset"])
        self.assertEqual(len(body["messages"]), MESSAGE_PAGE_SIZE)
        self.assertEqual(body["messages"][-1]["id"], str(seeded[-1].id))

    def test_malformed_cursors_are_rejected(self) -> None:
        self._seed(2)
        self.assertEqual(self.client.get(f"{THREADS}{self.thread.id}/", {"since": "wczoraj"}).status_code, 400)
        self.assertEqual(self.client.get(f"{THREADS}{self.thread.id}/", {"before": "nie-uuid"}).status_code, 400)

    def test_posting_a_reply_still_answers_with_the_message(self) -> None:
        self._seed(2)
        with patch(EMIT), self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                f"{THREADS}{self.thread.id}/messages/", {"body": "odpowiedź"}, format="json"
            )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["body"], "odpowiedź")


CHANNELS = "/api/messaging/channels/"
PUSH = "messaging.services.send_push_notification_task.delay"


class ProjectChannelTests(APITestCase):
    def setUp(self) -> None:
        self.manager = self._user("cm", "cm@test.pl", AppRole.MANAGER)
        self.artist_user = self._user("ca", "ca@test.pl", AppRole.ARTIST)
        self.artist = Artist.objects.create(
            user=self.artist_user, first_name="Ala", last_name="Kowal",
            email="ca@test.pl", voice_type=VoiceType.TENOR,
        )
        self.other_user = self._user("cb", "cb@test.pl", AppRole.ARTIST)
        self.other_artist = Artist.objects.create(
            user=self.other_user, first_name="Bo", last_name="Lis",
            email="cb@test.pl", voice_type=VoiceType.BASS,
        )
        self.project = Project.objects.create(title="Requiem")

    @staticmethod
    def _user(username: str, email: str, role: str):
        user = User.objects.create_user(username=username, email=email, password="pw123456")
        UserProfile.objects.create(user=user, role=role)
        return user

    def _confirm(self, artist, project=None):
        return Participation.objects.create(
            artist=artist, project=project or self.project, status=Participation.Status.CONFIRMED
        )

    # -- membership sync --------------------------------------------------- #

    def test_confirmed_participation_creates_membership(self) -> None:
        self._confirm(self.artist)
        channel = ProjectChannel.objects.get(project=self.project)
        self.assertTrue(ChannelMembership.objects.filter(channel=channel, user=self.artist_user).exists())

    def test_decline_removes_membership(self) -> None:
        participation = self._confirm(self.artist)
        channel = ProjectChannel.objects.get(project=self.project)
        self.assertTrue(ChannelMembership.objects.filter(channel=channel, user=self.artist_user).exists())
        participation.status = Participation.Status.DECLINED
        participation.save()
        self.assertFalse(ChannelMembership.objects.filter(channel=channel, user=self.artist_user).exists())

    # -- leadership seat --------------------------------------------------- #

    def _grant(self, artist=None, **overrides) -> RehearsalDelegate:
        return RehearsalDelegate.objects.create(
            project=self.project, artist=artist or self.artist,
            granted_by=self.manager, **overrides,
        )

    def _role_of(self, user) -> str | None:
        channel = ProjectChannel.objects.filter(project=self.project).first()
        if channel is None:
            return None
        row = ChannelMembership.objects.filter(channel=channel, user=user).first()
        return row.role if row else None

    def test_a_live_grant_seats_the_leader_without_a_place_in_the_cast(self) -> None:
        self._grant()
        self.assertEqual(self._role_of(self.artist_user), ChannelRole.LEADER)
        self.client.force_authenticate(user=self.artist_user)
        resp = self.client.get(CHANNELS)
        self.assertEqual({c["project_id"] for c in resp.json()}, {str(self.project.id)})

    def test_a_revoke_takes_the_leader_s_seat_back(self) -> None:
        grant = self._grant()
        grant.delete()
        self.assertIsNone(self._role_of(self.artist_user))

    def test_leaving_the_cast_does_not_take_a_leader_s_seat(self) -> None:
        participation = self._confirm(self.artist)
        self._grant()
        participation.status = Participation.Status.DECLINED
        participation.save()
        self.assertEqual(self._role_of(self.artist_user), ChannelRole.LEADER)

    def test_a_revoke_leaves_a_cast_member_in_as_a_member(self) -> None:
        self._confirm(self.artist)
        grant = self._grant()
        grant.delete()
        self.assertEqual(self._role_of(self.artist_user), ChannelRole.MEMBER)

    def test_a_seat_held_by_both_sources_survives_either_ending_first(self) -> None:
        grant = self._grant()
        participation = self._confirm(self.artist)
        self.assertEqual(self._role_of(self.artist_user), ChannelRole.LEADER)
        grant.delete()
        self.assertEqual(self._role_of(self.artist_user), ChannelRole.MEMBER)
        participation.status = Participation.Status.DECLINED
        participation.save()
        self.assertIsNone(self._role_of(self.artist_user))

    def test_a_grant_that_ran_out_opens_nothing(self) -> None:
        self._grant(expires_at=timezone.now() + timedelta(days=1))
        channel = ProjectChannel.objects.get(project=self.project)
        # The clock alone raises no signal, so the row stays — and must not open.
        RehearsalDelegate.objects.update(expires_at=timezone.now() - timedelta(hours=1))
        self.assertEqual(self._role_of(self.artist_user), ChannelRole.LEADER)
        self.client.force_authenticate(user=self.artist_user)
        self.assertEqual(self.client.get(CHANNELS).json(), [])
        self.assertEqual(self.client.get(f"{CHANNELS}{channel.id}/").status_code, 404)
        resp = self.client.post(f"{CHANNELS}{channel.id}/messages/", {"body": "x"}, format="json")
        self.assertEqual(resp.status_code, 404)

    def test_a_grant_that_ran_out_takes_no_push_and_counts_nothing_unread(self) -> None:
        self._grant(expires_at=timezone.now() + timedelta(days=1))
        self._confirm(self.other_artist)
        channel = ProjectChannel.objects.get(project=self.project)
        ChannelMembership.objects.filter(channel=channel, user=self.artist_user).update(push_enabled=True)

        def post_as_cast() -> set[str]:
            self.client.force_authenticate(user=self.other_user)
            with patch(PUSH) as push, self.captureOnCommitCallbacks(execute=True):
                resp = self.client.post(f"{CHANNELS}{channel.id}/messages/", {"body": "próba"}, format="json")
            self.assertEqual(resp.status_code, 201)
            return {c.kwargs["recipient_id"] for c in push.call_args_list}

        def leader_unread() -> int:
            self.client.force_authenticate(user=self.artist_user)
            return self.client.get(f"{THREADS}unread-count/").json()["unread_count"]

        self.assertEqual(post_as_cast(), {str(self.artist_user.id)})
        self.assertEqual(leader_unread(), 1)

        RehearsalDelegate.objects.update(expires_at=timezone.now() - timedelta(hours=1))

        self.assertEqual(post_as_cast(), set())
        self.assertEqual(leader_unread(), 0)

    def test_a_leader_posts_to_the_cast(self) -> None:
        self._grant()
        channel = ProjectChannel.objects.get(project=self.project)
        self.client.force_authenticate(user=self.artist_user)
        resp = self.client.post(f"{CHANNELS}{channel.id}/messages/", {"body": "Jutro Kyrie"}, format="json")
        self.assertEqual(resp.status_code, 201, resp.content)

    # -- manager seat follows the account's role --------------------------- #

    def _open_as_manager(self) -> ProjectChannel:
        self.client.force_authenticate(user=self.manager)
        self.assertEqual(self.client.get(f"{CHANNELS}by-project/{self.project.id}/").status_code, 200)
        return ProjectChannel.objects.get(project=self.project)

    def _demote(self) -> Any:
        profile = UserProfile.objects.get(user=self.manager)
        profile.role = AppRole.ARTIST
        profile.save()
        return User.objects.get(pk=self.manager.pk)

    def test_a_demoted_manager_loses_the_channels_they_opened(self) -> None:
        channel = self._open_as_manager()
        self.assertEqual(self._role_of(self.manager), ChannelRole.MANAGER)

        demoted = self._demote()
        self.client.force_authenticate(user=demoted)
        self.assertEqual(self.client.get(CHANNELS).json(), [])
        self.assertEqual(self.client.get(f"{CHANNELS}{channel.id}/").status_code, 404)
        resp = self.client.post(f"{CHANNELS}{channel.id}/messages/", {"body": "x"}, format="json")
        self.assertEqual(resp.status_code, 404)
        self.assertIsNone(self._role_of(self.manager))

    def test_a_demoted_manager_keeps_the_channel_of_the_cast_they_sing_in(self) -> None:
        self._open_as_manager()
        singer = Artist.objects.create(
            user=self.manager, first_name="Cez", last_name="Dyr",
            email="cm-singer@test.pl", voice_type=VoiceType.BASS,
        )
        self._confirm(singer)
        self.assertEqual(self._role_of(self.manager), ChannelRole.MANAGER)

        demoted = self._demote()
        self.assertEqual(self._role_of(self.manager), ChannelRole.MEMBER)
        self.client.force_authenticate(user=demoted)
        self.assertEqual({c["project_id"] for c in self.client.get(CHANNELS).json()}, {str(self.project.id)})

    def test_a_manager_seat_closes_even_when_the_demotion_raises_no_signal(self) -> None:
        self._confirm(self.artist)
        channel = self._open_as_manager()
        self.client.patch(f"{CHANNELS}{channel.id}/membership/", {"push_enabled": True}, format="json")

        def post_as_cast() -> set[str]:
            self.client.force_authenticate(user=self.artist_user)
            with patch(PUSH) as push, self.captureOnCommitCallbacks(execute=True):
                self.client.post(f"{CHANNELS}{channel.id}/messages/", {"body": "cześć"}, format="json")
            return {c.kwargs["recipient_id"] for c in push.call_args_list}

        self.assertEqual(post_as_cast(), {str(self.manager.id)})

        # A queryset update raises no signal, so the MANAGER row stays as it was.
        UserProfile.objects.filter(user=self.manager).update(role=AppRole.ARTIST)
        demoted = User.objects.get(pk=self.manager.pk)
        self.assertEqual(self._role_of(self.manager), ChannelRole.MANAGER)

        self.assertEqual(post_as_cast(), set())
        self.client.force_authenticate(user=demoted)
        self.assertEqual(self.client.get(CHANNELS).json(), [])
        self.assertEqual(self.client.get(f"{CHANNELS}{channel.id}/").status_code, 404)
        self.assertEqual(self.client.get(f"{THREADS}unread-count/").json()["unread_count"], 0)

    # -- access / listing -------------------------------------------------- #

    def test_artist_lists_only_member_channels(self) -> None:
        self._confirm(self.artist)
        other_project = Project.objects.create(title="Vespers")
        self._confirm(self.other_artist, other_project)

        self.client.force_authenticate(user=self.artist_user)
        resp = self.client.get(CHANNELS)
        self.assertEqual(resp.status_code, 200)
        self.assertEqual({c["project_id"] for c in resp.json()}, {str(self.project.id)})

    def test_a_channel_carries_its_project_s_state(self) -> None:
        # The inbox folds the channels of finished and cancelled projects under
        # one line, so the row has to say what state its project is in.
        self._confirm(self.artist)
        finished = Project.objects.create(title="Vespers", status=Project.Status.COMPLETED)
        self._confirm(self.other_artist, finished)

        self.client.force_authenticate(user=self.manager)
        listed = {c["project_id"]: c["project_status"] for c in self.client.get(CHANNELS).json()}
        self.assertEqual(listed[str(self.project.id)], Project.Status.DRAFT)
        self.assertEqual(listed[str(finished.id)], Project.Status.COMPLETED)

        channel = ProjectChannel.objects.get(project=finished)
        detail = self.client.get(f"{CHANNELS}{channel.id}/").json()
        self.assertEqual(detail["project_status"], Project.Status.COMPLETED)

    def test_non_member_cannot_post(self) -> None:
        self._confirm(self.artist)
        channel = ProjectChannel.objects.get(project=self.project)
        self.client.force_authenticate(user=self.other_user)  # not confirmed here
        resp = self.client.post(f"{CHANNELS}{channel.id}/messages/", {"body": "x"}, format="json")
        self.assertEqual(resp.status_code, 404)

    # -- delivery (push opt-in only) -------------------------------------- #

    def test_post_message_pushes_only_to_opted_in(self) -> None:
        self._confirm(self.artist)
        self._confirm(self.other_artist)
        channel = ProjectChannel.objects.get(project=self.project)
        ChannelMembership.objects.filter(channel=channel, user=self.other_user).update(push_enabled=True)

        self.client.force_authenticate(user=self.artist_user)
        with patch(PUSH) as push, self.captureOnCommitCallbacks(execute=True):
            resp = self.client.post(f"{CHANNELS}{channel.id}/messages/", {"body": "cześć"}, format="json")

        self.assertEqual(resp.status_code, 201)
        recipients = {c.kwargs["recipient_id"] for c in push.call_args_list}
        self.assertEqual(recipients, {str(self.other_user.id)})

    # -- pin / push toggle ------------------------------------------------- #

    def test_pin_is_manager_only(self) -> None:
        self._confirm(self.artist)
        channel = ProjectChannel.objects.get(project=self.project)
        self.client.force_authenticate(user=self.artist_user)
        message_id = self.client.post(
            f"{CHANNELS}{channel.id}/messages/", {"body": "ogłoszenie"}, format="json"
        ).json()["id"]

        denied = self.client.post(f"{CHANNELS}{channel.id}/messages/{message_id}/pin/", {"pinned": True}, format="json")
        self.assertEqual(denied.status_code, 403)

        self.client.force_authenticate(user=self.manager)
        ok = self.client.post(f"{CHANNELS}{channel.id}/messages/{message_id}/pin/", {"pinned": True}, format="json")
        self.assertEqual(ok.status_code, 200)
        self.assertTrue(ChannelMessage.objects.get(id=message_id).is_pinned)

    def test_an_announcement_is_posted_and_pinned_in_one_request(self) -> None:
        channel = ChannelService.get_or_create_for_project(self.project)
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post(
            f"{CHANNELS}{channel.id}/messages/", {"body": "Próba odwołana", "pinned": True}, format="json"
        )
        self.assertEqual(resp.status_code, 201)
        self.assertTrue(resp.json()["is_pinned"])
        self.assertTrue(ChannelMessage.objects.get(id=resp.json()["id"]).is_pinned)

    def test_a_plain_post_stays_unpinned(self) -> None:
        channel = ChannelService.get_or_create_for_project(self.project)
        self.client.force_authenticate(user=self.manager)
        resp = self.client.post(f"{CHANNELS}{channel.id}/messages/", {"body": "Dzień dobry"}, format="json")
        self.assertEqual(resp.status_code, 201)
        self.assertFalse(resp.json()["is_pinned"])

    def test_a_member_cannot_publish_a_pinned_post(self) -> None:
        self._confirm(self.artist)
        channel = ProjectChannel.objects.get(project=self.project)
        self.client.force_authenticate(user=self.artist_user)
        resp = self.client.post(
            f"{CHANNELS}{channel.id}/messages/", {"body": "Ważne!", "pinned": True}, format="json"
        )
        self.assertEqual(resp.status_code, 403)
        self.assertFalse(ChannelMessage.objects.filter(channel=channel).exists())

    def test_push_toggle(self) -> None:
        self._confirm(self.artist)
        channel = ProjectChannel.objects.get(project=self.project)
        self.client.force_authenticate(user=self.artist_user)
        resp = self.client.patch(f"{CHANNELS}{channel.id}/membership/", {"push_enabled": True}, format="json")
        self.assertEqual(resp.status_code, 200)
        self.assertTrue(ChannelMembership.objects.get(channel=channel, user=self.artist_user).push_enabled)

    # -- windowing --------------------------------------------------------- #

    def test_pinned_announcement_outlives_the_window_it_was_written_in(self) -> None:
        """The banner is exactly the case a tail-shaped payload would break."""
        self._confirm(self.artist)
        channel = ProjectChannel.objects.get(project=self.project)
        base = timezone.now() - timedelta(days=30)
        seeded = []
        for index in range(MESSAGE_PAGE_SIZE + 5):
            message = ChannelMessage.objects.create(
                channel=channel, sender=self.artist_user, body=f"c{index}"
            )
            ChannelMessage.objects.filter(pk=message.pk).update(
                created_at=base + timedelta(minutes=index)
            )
            seeded.append(message)
        ChannelMessage.objects.filter(pk=seeded[0].pk).update(is_pinned=True)

        self.client.force_authenticate(user=self.artist_user)
        body = self.client.get(f"{CHANNELS}{channel.id}/").json()

        self.assertEqual(len(body["messages"]), MESSAGE_PAGE_SIZE)
        self.assertNotIn(str(seeded[0].id), [m["id"] for m in body["messages"]])
        self.assertEqual([m["id"] for m in body["pinned_messages"]], [str(seeded[0].id)])
        self.assertTrue(body["messages_page"]["has_older"])

    # -- GDPR -------------------------------------------------------------- #

    def test_gdpr_blanks_channel_messages_and_drops_membership(self) -> None:
        self._confirm(self.artist)
        channel = ProjectChannel.objects.get(project=self.project)
        self.client.force_authenticate(user=self.artist_user)
        self.client.post(f"{CHANNELS}{channel.id}/messages/", {"body": "sekret"}, format="json")

        account_soft_deleted.send(sender=self.__class__, user=self.artist_user)

        self.assertTrue(all(m.body == "[treść usunięta]" for m in ChannelMessage.objects.filter(channel=channel)))
        self.assertFalse(ChannelMembership.objects.filter(channel=channel, user=self.artist_user).exists())
