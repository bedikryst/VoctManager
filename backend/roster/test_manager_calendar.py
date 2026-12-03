"""A manager's Kalendarz across projects: Terminy's dates with each begun
evening's roll (`rehearsals/calendar`), Frekwencja's season register
(`rehearsals/season`), and the in-memory call rule both read
(`Rehearsal.called_among`), held to its queryset form.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APITestCase

from core.constants import AppRole
from core.models import UserProfile
from roster.models import (
    Artist,
    Attendance,
    Participation,
    Project,
    Rehearsal,
    RehearsalPlanItem,
    VoiceType,
)
from roster.queries.calendar_queries import season_of

WARSAW = ZoneInfo("Europe/Warsaw")


class ManagerCalendarTestBase(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        User = get_user_model()
        self.manager = User.objects.create_user("mgr-cal", "mgr-cal@test.pl", "pw123456")
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        self.singer_user = User.objects.create_user("singer-cal", "singer-cal@test.pl", "pw123456")
        UserProfile.objects.create(user=self.singer_user, role=AppRole.ARTIST)

        self.project = Project.objects.create(
            title="Lux Aeterna",
            date_time=timezone.now() + timedelta(days=20),
            status=Project.Status.ACTIVE,
        )
        self.seats: dict[str, Participation] = {}
        for handle, voice_type, status in (
            ("sopran", VoiceType.SOPRANO, Participation.Status.CONFIRMED),
            ("alt", VoiceType.ALTO, Participation.Status.CONFIRMED),
            ("tenor", VoiceType.TENOR, Participation.Status.CONFIRMED),
            ("bas", VoiceType.BASS, Participation.Status.CONFIRMED),
            ("odmowa", VoiceType.BASS, Participation.Status.DECLINED),
            ("organista", VoiceType.INSTRUMENTALIST, Participation.Status.CONFIRMED),
        ):
            self.seats[handle] = self._seat(handle, voice_type, status, self.project)

    def _seat(self, handle: str, voice_type: str, status: str, project: Project) -> Participation:
        artist = Artist.objects.filter(first_name=handle).first() or Artist.objects.create(
            first_name=handle, last_name="X", email=f"{handle}@test.pl", voice_type=voice_type,
        )
        return Participation.objects.create(artist=artist, project=project, status=status)

    def _evening(self, project: Project, at: datetime, **fields: object) -> Rehearsal:
        return Rehearsal.objects.create(
            project=project, date_time=at, timezone="Europe/Warsaw", duration_minutes=120, **fields,
        )


class CalledAmongTests(ManagerCalendarTestBase):
    def test_called_among_matches_called_participations(self) -> None:
        cast = list(
            Participation.objects.filter(project=self.project, is_deleted=False).select_related('artist')
        )
        evenings = [
            self._evening(self.project, timezone.now()),
            self._evening(self.project, timezone.now(), called_sections="SA"),
            self._evening(self.project, timezone.now(), calls_instrumentalists=True),
            self._evening(self.project, timezone.now(), called_sections="B", calls_instrumentalists=True),
        ]
        named = self._evening(self.project, timezone.now())
        named.invited_participations.add(self.seats["alt"], self.seats["bas"])
        evenings.append(named)

        for evening in evenings:
            invited = {seat.id for seat in evening.invited_participations.filter(is_deleted=False)}
            self.assertEqual(
                {seat.id for seat in evening.called_among(cast, invited)},
                set(evening.called_participations().values_list('id', flat=True)),
                evening,
            )


class CalendarEndpointTests(ManagerCalendarTestBase):
    url = "/api/rehearsals/calendar/"

    def test_a_singer_is_refused(self) -> None:
        self.client.force_authenticate(self.singer_user)
        self.assertEqual(self.client.get(self.url).status_code, 403)

    def test_a_begun_evening_carries_its_roll_and_a_coming_one_none(self) -> None:
        held = self._evening(self.project, timezone.now() - timedelta(days=2))
        Attendance.objects.create(rehearsal=held, participation=self.seats["sopran"], status="PRESENT")
        Attendance.objects.create(
            rehearsal=held, participation=self.seats["alt"], status="LATE", minutes_late=5,
        )
        Attendance.objects.create(rehearsal=held, participation=self.seats["tenor"], status="EXCUSED")
        coming = self._evening(self.project, timezone.now() + timedelta(days=3))
        RehearsalPlanItem.objects.create(rehearsal=coming, position=0, label="Rozśpiewanie", minutes=15)

        self.client.force_authenticate(self.manager)
        body = self.client.get(self.url).json()

        evenings = {row["id"]: row for row in body["evenings"]}
        # Tutti calls the four singers; the declined seat and the organist
        # (not called by a whole-cast evening) are not on the roll.
        self.assertEqual(
            evenings[str(held.id)]["roll"],
            {"called": 4, "entered": 3, "gaps": 1, "attended": 2, "late": 1, "excused": 1, "absent": 0},
        )
        self.assertFalse(evenings[str(held.id)]["has_plan"])
        self.assertIsNone(evenings[str(coming.id)]["roll"])
        self.assertTrue(evenings[str(coming.id)]["has_plan"])
        self.assertEqual([p["id"] for p in body["projects"]], [str(self.project.id)])

    def test_only_projects_in_preparation_are_listed(self) -> None:
        done = Project.objects.create(
            title="Zeszłoroczny", date_time=timezone.now() - timedelta(days=40),
            status=Project.Status.COMPLETED,
        )
        draft = Project.objects.create(
            title="Kolędy", date_time=timezone.now() + timedelta(days=60), status=Project.Status.DRAFT,
        )
        self._evening(done, timezone.now() - timedelta(days=45))
        self._evening(draft, timezone.now() + timedelta(days=50))

        self.client.force_authenticate(self.manager)
        body = self.client.get(self.url).json()

        listed = {p["id"] for p in body["projects"]}
        self.assertEqual(listed, {str(self.project.id), str(draft.id)})
        self.assertTrue(all(row["project"] in listed for row in body["evenings"]))


class SeasonEndpointTests(ManagerCalendarTestBase):
    url = "/api/rehearsals/season/"

    def test_a_singer_is_refused(self) -> None:
        self.client.force_authenticate(self.singer_user)
        self.assertEqual(self.client.get(self.url).status_code, 403)

    def test_a_season_that_is_no_year_is_refused(self) -> None:
        self.client.force_authenticate(self.manager)
        self.assertEqual(self.client.get(self.url, {"season": "dwa"}).status_code, 400)

    def test_the_register_marks_each_singer_across_the_season(self) -> None:
        # Last season, so every evening has begun and lies inside it whatever
        # the day the test runs.
        season = season_of(timezone.now()) - 1
        other = Project.objects.create(
            title="Msza", date_time=timezone.now() + timedelta(days=5), status=Project.Status.ACTIVE,
        )
        mass_seat = self._seat("sopran", VoiceType.SOPRANO, Participation.Status.CONFIRMED, other)

        lux_first = self._evening(self.project, datetime(season, 11, 3, 18, 30, tzinfo=WARSAW))
        mass = self._evening(other, datetime(season, 11, 4, 18, 30, tzinfo=WARSAW))
        sectional = self._evening(
            self.project, datetime(season, 11, 5, 18, 30, tzinfo=WARSAW), called_sections="TB",
        )
        self._evening(self.project, timezone.now() + timedelta(days=4))  # not begun: no column

        Attendance.objects.create(
            rehearsal=lux_first, participation=self.seats["sopran"], status="PRESENT", filled_in_bulk=True,
        )
        Attendance.objects.create(rehearsal=lux_first, participation=self.seats["alt"], status="ABSENT")
        Attendance.objects.create(rehearsal=mass, participation=mass_seat, status="EXCUSED")
        Attendance.objects.create(
            rehearsal=sectional, participation=self.seats["tenor"], status="LATE", minutes_late=10,
        )

        self.client.force_authenticate(self.manager)
        body = self.client.get(self.url, {"season": str(season)}).json()

        self.assertEqual(body["season"], season)
        self.assertEqual(body["seasons"], [season + 1, season])
        # A project is one run of columns, in the order the projects first met.
        self.assertEqual(
            [row["id"] for row in body["evenings"]],
            [str(lux_first.id), str(sectional.id), str(mass.id)],
        )
        singers = {row["first_name"]: row["marks"] for row in body["singers"]}
        self.assertNotIn("organista", singers)
        self.assertNotIn("odmowa", singers)

        sopran = singers["sopran"]
        self.assertEqual(sopran[0]["status"], "PRESENT")
        self.assertTrue(sopran[0]["filled_in_bulk"])
        self.assertIsNone(sopran[1])  # the sectional did not call her
        self.assertEqual(sopran[2]["status"], "EXCUSED")

        self.assertEqual(singers["alt"][0]["status"], "ABSENT")
        self.assertEqual(singers["tenor"][1], {
            "status": "LATE", "minutes_late": 10, "filled_in_bulk": False,
            "recorded_at": singers["tenor"][1]["recorded_at"],
        })
        self.assertEqual(singers["bas"][1], {"status": None})  # called, nobody entered him

    def test_a_draft_and_another_season_stay_out(self) -> None:
        draft = Project.objects.create(
            title="Kolędy", date_time=timezone.now() + timedelta(days=60), status=Project.Status.DRAFT,
        )
        self._evening(draft, timezone.now() - timedelta(days=1))
        season = season_of(timezone.now())
        self._evening(self.project, datetime(season - 1, 10, 1, 18, 30, tzinfo=WARSAW))

        self.client.force_authenticate(self.manager)
        body = self.client.get(self.url, {"season": str(season)}).json()

        self.assertEqual(body["evenings"], [])
        self.assertEqual(body["seasons"][-1], season - 1)
