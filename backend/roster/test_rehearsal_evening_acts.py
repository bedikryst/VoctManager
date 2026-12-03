"""An evening's acts beyond the plan editor and the single tap: the roll's
bulk fill and its undo (`attendance/fill`), the carry-over of unfinished
points to the next evening (`plan/carry-over`, and the offer in the plan's
read), and a series of new evenings created as one act (`rehearsals/series`).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.contrib.auth.base_user import AbstractBaseUser
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APITestCase

from archive.models import Composer, Piece
from core.constants import AppRole
from core.models import UserProfile
from roster.models import (
    Artist,
    Attendance,
    Participation,
    ProgramItem,
    Project,
    Rehearsal,
    RehearsalDelegate,
    RehearsalPlanItem,
    VoiceType,
)

WARSAW = ZoneInfo("Europe/Warsaw")


class EveningActsTestBase(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        User = get_user_model()
        self.manager = User.objects.create_user("mgr-acts", "mgr-acts@test.pl", "pw123456")
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        self.project = Project.objects.create(
            title="Lux Aeterna",
            date_time=timezone.now() + timedelta(days=30),
            status=Project.Status.ACTIVE,
        )
        composer = Composer.objects.create(first_name="Morten", last_name="Lauridsen")
        self.pieces = {}
        for order, title in enumerate(("Introitus", "In te Domine", "O nata lux", "Veni"), start=1):
            piece = Piece.objects.create(title=title, composer=composer)
            ProgramItem.objects.create(project=self.project, piece=piece, order=order)
            self.pieces[title] = piece

        self.users: dict[str, AbstractBaseUser] = {}
        self.seats: dict[str, Participation] = {}
        for handle, voice_type, status in (
            ("sopran", VoiceType.SOPRANO, Participation.Status.CONFIRMED),
            ("alt", VoiceType.ALTO, Participation.Status.CONFIRMED),
            ("tenor", VoiceType.TENOR, Participation.Status.CONFIRMED),
            ("bas", VoiceType.BASS, Participation.Status.CONFIRMED),
            ("odmowa", VoiceType.BASS, Participation.Status.DECLINED),
        ):
            user, artist = self._person(handle, voice_type)
            self.users[handle] = user
            self.seats[handle] = Participation.objects.create(
                artist=artist, project=self.project, status=status,
            )
        self.leader_user, leader = self._person("asystent", VoiceType.ALTO)
        RehearsalDelegate.objects.create(project=self.project, artist=leader, granted_by=self.manager)

    def _person(self, handle: str, voice_type: str) -> tuple[AbstractBaseUser, Artist]:
        user = get_user_model().objects.create_user(
            handle, f"{handle}@test.pl", "pw123456", first_name=handle, last_name="X",
        )
        UserProfile.objects.create(user=user, role=AppRole.ARTIST)
        artist = Artist.objects.create(
            user=user, first_name=handle, last_name="X", email=f"{handle}@test.pl",
            voice_type=voice_type,
        )
        return user, artist

    def _evening(self, starts_in: timedelta, minutes: int = 120) -> Rehearsal:
        return Rehearsal.objects.create(
            project=self.project,
            date_time=timezone.now() + starts_in,
            timezone="Europe/Warsaw",
            duration_minutes=minutes,
        )


class BulkFillTests(EveningActsTestBase):
    def setUp(self) -> None:
        super().setUp()
        self.rehearsal = self._evening(-timedelta(hours=3))
        self.fill_url = f"/api/rehearsals/{self.rehearsal.id}/attendance/fill/"
        self.undo_url = f"{self.fill_url}undo/"

    def _row(self, handle: str, status: str, **extra) -> Attendance:
        return Attendance.objects.create(
            rehearsal=self.rehearsal, participation=self.seats[handle], status=status, **extra,
        )

    def test_fills_the_gaps_only_and_keeps_what_was_written(self) -> None:
        self._row("alt", Attendance.Status.EXCUSED, excuse_note="Chora")
        self._row("tenor", Attendance.Status.LATE, minutes_late=10)
        self.client.force_authenticate(user=self.manager)

        response = self.client.post(self.fill_url, {}, format="json")

        self.assertEqual(response.status_code, 200, response.content)
        filled = {row["participation"] for row in response.json()["attendances"]}
        self.assertEqual(filled, {str(self.seats["sopran"].id), str(self.seats["bas"].id)})
        rows = {row.participation_id: row for row in Attendance.objects.filter(rehearsal=self.rehearsal)}
        self.assertEqual(rows[self.seats["alt"].id].status, Attendance.Status.EXCUSED)
        self.assertEqual(rows[self.seats["tenor"].id].status, Attendance.Status.LATE)
        self.assertFalse(rows[self.seats["alt"].id].filled_in_bulk)
        self.assertTrue(rows[self.seats["sopran"].id].filled_in_bulk)
        self.assertIsNotNone(rows[self.seats["sopran"].id].recorded_at)
        # A seat that turned the project down is not on the roll.
        self.assertNotIn(self.seats["odmowa"].id, rows)

    def test_a_second_fill_finds_nothing(self) -> None:
        self.client.force_authenticate(user=self.manager)
        self.client.post(self.fill_url, {}, format="json")
        response = self.client.post(self.fill_url, {}, format="json")
        self.assertEqual(response.json()["attendances"], [])

    def test_the_register_opens_two_hours_before_the_start(self) -> None:
        Rehearsal.objects.filter(pk=self.rehearsal.pk).update(
            date_time=timezone.now() + timedelta(hours=3),
        )
        self.client.force_authenticate(user=self.manager)
        self.assertEqual(self.client.post(self.fill_url, {}, format="json").status_code, 400)
        Rehearsal.objects.filter(pk=self.rehearsal.pk).update(
            date_time=timezone.now() + timedelta(hours=1),
        )
        self.assertEqual(self.client.post(self.fill_url, {}, format="json").status_code, 200)

    def test_the_roll_call_leader_may_fill_and_a_singer_may_not(self) -> None:
        self.client.force_authenticate(user=self.users["sopran"])
        self.assertEqual(self.client.post(self.fill_url, {}, format="json").status_code, 404)
        self.client.force_authenticate(user=self.leader_user)
        self.assertEqual(self.client.post(self.fill_url, {}, format="json").status_code, 200)

    def test_the_undo_takes_back_only_rows_still_as_the_fill_wrote_them(self) -> None:
        self.client.force_authenticate(user=self.manager)
        written = self.client.post(self.fill_url, {}, format="json").json()["attendances"]
        ids = [row["id"] for row in written]
        by_seat = {row["participation"]: row["id"] for row in written}
        # Marked late by hand after the fill: the row is the manager's now.
        late_id = by_seat[str(self.seats["tenor"].id)]
        patched = self.client.patch(
            f"/api/attendances/{late_id}/", {"status": "LATE", "minutes_late": 5}, format="json",
        )
        self.assertEqual(patched.status_code, 200, patched.content)
        self.assertFalse(patched.json()["filled_in_bulk"])

        response = self.client.post(self.undo_url, {"ids": ids}, format="json")

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["removed"], len(ids) - 1)
        remaining = list(Attendance.objects.filter(rehearsal=self.rehearsal))
        self.assertEqual([row.id for row in remaining], [self.seats["tenor"].attendances.get().id])

    def test_a_tap_through_the_record_door_clears_the_flag(self) -> None:
        self.client.force_authenticate(user=self.manager)
        self.client.post(self.fill_url, {}, format="json")
        response = self.client.post(
            "/api/attendances/",
            {
                "rehearsal": str(self.rehearsal.id),
                "participation": str(self.seats["bas"].id),
                "status": "ABSENT",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        row = Attendance.objects.get(rehearsal=self.rehearsal, participation=self.seats["bas"])
        self.assertFalse(row.filled_in_bulk)

    def test_the_undo_needs_the_ids(self) -> None:
        self.client.force_authenticate(user=self.manager)
        self.assertEqual(self.client.post(self.undo_url, {"ids": []}, format="json").status_code, 400)


class CarryOverTests(EveningActsTestBase):
    def setUp(self) -> None:
        super().setUp()
        self.past = self._evening(-timedelta(days=1))
        self.next = self._evening(timedelta(days=3))
        stamp = timezone.now() - timedelta(hours=20)
        self._item(self.past, 1, "Introitus", done_at=stamp)
        self._item(self.past, 2, "In te Domine", skipped_at=stamp, note="t. 40 do końca")
        self._item(self.past, 3, None, label="Przerwa", is_break=True, minutes=10)
        self._item(self.past, 4, "O nata lux")
        self._item(self.past, 5, "Veni", is_reserve=True)
        self._item(self.next, 1, "Introitus")
        self._item(self.next, 2, None, label="Rozśpiewanie", is_reserve=True)
        self.plan_url = f"/api/rehearsals/{self.past.id}/plan/"
        self.carry_url = f"{self.plan_url}carry-over/"

    def _item(self, rehearsal: Rehearsal, position: int, title: str | None, **values) -> RehearsalPlanItem:
        return RehearsalPlanItem.objects.create(
            rehearsal=rehearsal,
            position=position,
            piece=self.pieces[title] if title else None,
            **values,
        )

    def test_the_read_offers_the_unfinished_points_and_where_they_go(self) -> None:
        self.client.force_authenticate(user=self.manager)
        offer = self.client.get(self.plan_url).json()["carry_over"]
        # Skipped in the debrief, and the reserve nobody ticked; an unticked
        # main row reads done once the evening is over, a break is no work.
        self.assertEqual(offer["rehearsal"], str(self.next.id))
        self.assertEqual(offer["titles"], ["In te Domine", "Veni"])

    def test_the_carry_appends_main_points_before_the_reserve_and_reserve_last(self) -> None:
        self.client.force_authenticate(user=self.manager)
        response = self.client.post(self.carry_url, {}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["carried"], 2)

        rows = list(self.next.plan_items.order_by('position'))
        self.assertEqual(
            [(row.title, row.is_reserve) for row in rows],
            [("Introitus", False), ("In te Domine", False), ("Rozśpiewanie", True), ("Veni", True)],
        )
        carried = rows[1]
        self.assertEqual(carried.note, "t. 40 do końca")
        self.assertIsNone(carried.skipped_at)
        self.next.refresh_from_db()
        self.assertIsNotNone(self.next.plan_changed_at)

    def test_a_second_carry_adds_nothing_and_the_offer_goes(self) -> None:
        self.client.force_authenticate(user=self.manager)
        self.client.post(self.carry_url, {}, format="json")
        again = self.client.post(self.carry_url, {}, format="json")
        self.assertEqual(again.json()["carried"], 0)
        self.assertIsNone(self.client.get(self.plan_url).json()["carry_over"])

    def test_after_the_last_rehearsal_there_is_nowhere_to_go(self) -> None:
        Rehearsal.objects.filter(pk=self.next.pk).update(
            date_time=self.project.date_time + timedelta(days=1),
        )
        self.client.force_authenticate(user=self.manager)
        self.assertIsNone(self.client.get(self.plan_url).json()["carry_over"])
        self.assertEqual(self.client.post(self.carry_url, {}, format="json").status_code, 400)

    def test_a_singer_neither_sees_the_offer_nor_carries(self) -> None:
        self.client.force_authenticate(user=self.users["sopran"])
        self.assertIsNone(self.client.get(self.plan_url).json()["carry_over"])
        self.assertEqual(self.client.post(self.carry_url, {}, format="json").status_code, 404)


class SeriesTests(EveningActsTestBase):
    url = "/api/rehearsals/series/"

    def _payload(self, *dates: datetime) -> dict:
        return {
            "project_id": str(self.project.id),
            "date_times": [moment.isoformat() for moment in dates],
            "duration_minutes": 150,
            "timezone": "Europe/Warsaw",
            "focus": "",
            "is_mandatory": True,
            "calls_instrumentalists": False,
            "called_sections": "",
            "invited_participations": [],
        }

    def _tuesdays(self, count: int) -> list[datetime]:
        first = (datetime.now(WARSAW) + timedelta(days=2)).replace(
            hour=18, minute=30, second=0, microsecond=0,
        )
        return [first + timedelta(weeks=week) for week in range(count)]

    def test_creates_one_evening_per_date(self) -> None:
        self.client.force_authenticate(user=self.manager)
        dates = self._tuesdays(3)
        response = self.client.post(self.url, self._payload(*dates), format="json")
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(len(response.json()), 3)
        created = list(Rehearsal.objects.filter(project=self.project).order_by('date_time'))
        self.assertEqual([row.date_time for row in created], dates)
        self.assertTrue(all(row.duration_minutes == 150 for row in created))

    def test_a_refused_series_creates_nothing(self) -> None:
        self.client.force_authenticate(user=self.manager)
        dates = self._tuesdays(2)
        payload = {**self._payload(*dates), "led_by_id": str(self._person("obcy", VoiceType.TENOR)[1].id)}
        response = self.client.post(self.url, payload, format="json")
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("0", response.json()["date_times"])
        self.assertFalse(Rehearsal.objects.filter(project=self.project).exists())

    def test_a_date_named_twice_is_refused(self) -> None:
        self.client.force_authenticate(user=self.manager)
        date = self._tuesdays(1)[0]
        response = self.client.post(self.url, self._payload(date, date), format="json")
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Rehearsal.objects.filter(project=self.project).exists())

    def test_a_singer_may_not_schedule(self) -> None:
        self.client.force_authenticate(user=self.users["sopran"])
        response = self.client.post(self.url, self._payload(*self._tuesdays(1)), format="json")
        self.assertEqual(response.status_code, 403)
