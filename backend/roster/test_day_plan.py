"""
@file test_day_plan.py
@description The day plan's rules: the time recipe shared with the panel's
    editor (``day_timeline_cases.json``), who a point is for and the bounds it
    gives each reader, the change keys the cast is told by, who is served the
    crew's points, the words the editor offers back, and the migration that
    carried the run sheets in.
@module roster/test_day_plan
"""

from __future__ import annotations

import importlib
import json
import uuid
import zoneinfo
from datetime import UTC, datetime, time, timedelta
from pathlib import Path
from typing import Any

from django.contrib.auth import get_user_model
from django.contrib.auth.models import User
from django.test import RequestFactory, SimpleTestCase, TestCase
from rest_framework.test import APITestCase

from core.constants import AppRole
from core.models import UserProfile

from .domain.day_plan import (
    DayPlanCalled,
    DayPlanKind,
    PlanReader,
    change_identity,
    change_key,
    default_called,
    point_calls,
)
from .domain.day_timeline import (
    HOURS_DASH,
    PlanPoint,
    build_day_timeline,
    order_points,
    place_points,
    plan_bounds,
    resolve_call_window,
)
from .dtos import DayPlanPointDTO
from .models import Artist, Participation, ProgramItem, Project, ProjectSoloAssignment, VoiceType
from .queries.day_plan_queries import seat_plan_readers
from .serializers import ProjectSerializer
from .services import replace_day_plan

WARSAW = zoneinfo.ZoneInfo("Europe/Warsaw")
CASES = json.loads(
    (Path(__file__).resolve().parent / "domain" / "day_timeline_cases.json").read_text(
        encoding="utf-8"
    )
)


def _fixture_point(raw: dict[str, Any]) -> PlanPoint:
    clock = raw["time"]
    return PlanPoint(
        kind="",
        label=raw["title"],
        day=raw.get("day", 0),
        starts_at=time.fromisoformat(clock) if clock else None,
        minutes=raw.get("minutes"),
    )


def _local(value: str | None) -> datetime | None:
    return datetime.fromisoformat(value).replace(tzinfo=WARSAW) if value else None


class DayTimelineContractTests(SimpleTestCase):
    """The printed day and the edited day must be the same day. The panel's
    ``dayTimeline.ts`` replays the same fixture, so the two can only drift
    apart through a red test on one side or the other."""

    def test_order_matches_the_shared_fixture(self) -> None:
        for case in CASES["order"]:
            with self.subTest(case["name"]):
                ordered = order_points([_fixture_point(raw) for raw in case["points"]])
                self.assertEqual([point.label for point in ordered], case["expected"])

    def test_clocks_match_the_shared_fixture(self) -> None:
        for case in CASES["clocks"]:
            with self.subTest(case["name"]):
                placed = place_points([_fixture_point(raw) for raw in case["points"]])
                self.assertEqual([point.hours for point in placed], case["hours"])
                self.assertEqual([point.derived for point in placed], case["derived"])
                self.assertEqual([point.overlaps for point in placed], case["overlaps"])

    def test_merge_matches_the_shared_fixture(self) -> None:
        for case in CASES["cases"]:
            with self.subTest(case["name"]):
                window = resolve_call_window(
                    _local(case["callTime"]), _local(case["concertTime"]), "Europe/Warsaw"
                )
                entries = build_day_timeline(
                    place_points([_fixture_point(raw) for raw in case["points"]]), window
                )
                tokens = [
                    entry.point.point.label if entry.point is not None else entry.kind.value
                    for entry in entries
                ]
                self.assertEqual(tokens, case["expected"])

    def test_the_fixture_dash_is_the_one_every_surface_prints(self) -> None:
        self.assertIn(HOURS_DASH, CASES["clocks"][0]["hours"][0])


class WhoAPointIsForTests(SimpleTestCase):
    SOPRANO = PlanReader(section_letters="S")
    MEZZO = PlanReader(section_letters="SA")
    JOINER = PlanReader(travels=False, section_letters="A")
    SOLOIST = PlanReader(section_letters="S", soloist=True)
    PLAYER = PlanReader(plays=True)

    def test_each_rule_answers_its_readers(self) -> None:
        cases = [
            ("", "ALL", "", self.PLAYER, True),
            ("", "TRAVELLERS", "", self.SOPRANO, True),
            ("", "TRAVELLERS", "", self.JOINER, False),
            ("", "SECTIONS", "SA", self.SOPRANO, True),
            ("", "SECTIONS", "TB", self.MEZZO, False),
            ("", "SECTIONS", "A", self.MEZZO, True),
            ("", "SECTIONS", "SA", self.PLAYER, False),
            ("", "SOLOISTS", "", self.SOLOIST, True),
            ("", "SOLOISTS", "", self.SOPRANO, False),
            ("", "PLAYERS", "", self.PLAYER, True),
            ("", "PLAYERS", "", self.SOPRANO, False),
            ("", "CREW", "", self.SOPRANO, False),
            ("", "CREW", "", self.PLAYER, False),
        ]
        for kind, called, sections, reader, expected in cases:
            with self.subTest(called=called, sections=sections, reader=reader):
                self.assertEqual(point_calls(kind, called, sections, reader), expected)

    def test_a_warm_up_calls_the_voices_whatever_it_says(self) -> None:
        self.assertFalse(point_calls(DayPlanKind.WARMUP, "ALL", "", self.PLAYER))
        self.assertFalse(point_calls(DayPlanKind.WARMUP, "PLAYERS", "", self.PLAYER))
        self.assertTrue(point_calls(DayPlanKind.WARMUP, "ALL", "", self.SOPRANO))

    def test_the_whole_plan_reads_every_point(self) -> None:
        self.assertTrue(point_calls(DayPlanKind.LOAD_IN, "CREW", "", None))

    def test_the_kind_presets_who(self) -> None:
        self.assertEqual(default_called(DayPlanKind.TRAVEL), DayPlanCalled.TRAVELLERS)
        self.assertEqual(default_called(DayPlanKind.LODGING), DayPlanCalled.TRAVELLERS)
        self.assertEqual(default_called(DayPlanKind.LOAD_IN), DayPlanCalled.CREW)
        self.assertEqual(default_called(DayPlanKind.WARMUP), DayPlanCalled.ALL)
        self.assertEqual(default_called(""), DayPlanCalled.ALL)

    def test_a_change_key_names_the_point_and_whom_it_is_for(self) -> None:
        self.assertEqual(change_key("WARMUP", 0, 1, "ALL", ""), "warmup")
        self.assertEqual(change_key("SOUNDCHECK", -1, 1, "ALL", ""), "soundcheck:-1")
        self.assertEqual(change_key("REHEARSAL", 0, 2, "ALL", ""), "rehearsal#2")
        self.assertEqual(change_key("WARMUP", 0, 1, "SECTIONS", "SA"), "warmup@SA")
        self.assertEqual(
            change_key("TRAVEL", -1, 2, "TRAVELLERS", ""), "travel:-1#2@travellers"
        )
        self.assertEqual(change_identity("travel:-1#2@travellers"), "travel:-1#2")
        self.assertEqual(change_identity("date_time"), "date_time")


class PlanBoundsTests(SimpleTestCase):
    """Concert Sunday 11.10.2026 13:30 Warsaw, call 12:30."""

    def _window(self, call: datetime | None = datetime(2026, 10, 11, 12, 30, tzinfo=WARSAW)):
        return resolve_call_window(
            call, datetime(2026, 10, 11, 13, 30, tzinfo=WARSAW), "Europe/Warsaw"
        )

    def _bounds(self, reader: PlanReader | None, *points: PlanPoint, call=...):
        window = self._window() if call is ... else self._window(call)
        return plan_bounds(place_points(order_points(points)), window, reader)

    TRIP = (
        PlanPoint(kind="", label="Wyjazd", day=-1, starts_at=time(14, 0), called="TRAVELLERS"),
        PlanPoint(kind="SOUNDCHECK", label="", day=-1, starts_at=time(19, 20), minutes=60),
        PlanPoint(kind="", label="Powrót", day=1, starts_at=time(9, 0), called="TRAVELLERS"),
    )

    def test_a_traveller_and_a_joiner_bound_the_trip_differently(self) -> None:
        traveller = self._bounds(PlanReader(), *self.TRIP)
        joiner = self._bounds(PlanReader(travels=False), *self.TRIP)
        assert traveller is not None and joiner is not None

        self.assertEqual(traveller.start, datetime(2026, 10, 10, 14, 0, tzinfo=WARSAW))
        self.assertEqual(traveller.end, datetime(2026, 10, 12, 9, 0, tzinfo=WARSAW))
        self.assertEqual(traveller.first.point.label if traveller.first.point else "", "Wyjazd")
        self.assertEqual(joiner.start, datetime(2026, 10, 10, 19, 20, tzinfo=WARSAW))
        self.assertTrue(joiner.opens_before_call)
        # The sound check's end is the last moment the joiner is due before
        # the downbeat, which is not after it: no end of the plan.
        self.assertIsNone(joiner.end)

    def test_an_early_sectional_opens_only_its_sections_plan(self) -> None:
        sectional = PlanPoint(
            kind="WARMUP", label="", starts_at=time(11, 45), minutes=20,
            called="SECTIONS", called_sections="SA",
        )
        soprano = self._bounds(PlanReader(section_letters="S"), sectional)
        bass = self._bounds(PlanReader(section_letters="B"), sectional)
        assert soprano is not None and bass is not None

        self.assertEqual(soprano.start, datetime(2026, 10, 11, 11, 45, tzinfo=WARSAW))
        self.assertTrue(bass.first.is_anchor)
        self.assertEqual(bass.start, datetime(2026, 10, 11, 12, 30, tzinfo=WARSAW))

    def test_the_crew_and_the_warm_up_bound_nobody_they_do_not_call(self) -> None:
        load_in = PlanPoint(kind="LOAD_IN", label="", starts_at=time(8, 0), called="CREW")
        warmup = PlanPoint(kind="WARMUP", label="", starts_at=time(11, 0))

        singer = self._bounds(PlanReader(section_letters="A"), load_in, warmup)
        player = self._bounds(PlanReader(plays=True), load_in, warmup)
        whole = self._bounds(None, load_in, warmup)
        assert singer is not None and player is not None and whole is not None

        self.assertEqual(singer.start.time(), time(11, 0))
        self.assertTrue(player.first.is_anchor)
        self.assertEqual(whole.start.time(), time(8, 0))

    def test_a_points_end_closes_the_plan(self) -> None:
        reception = PlanPoint(kind="RECEPTION", label="", starts_at=time(15, 30), minutes=90)
        bounds = self._bounds(None, reception)
        assert bounds is not None
        self.assertEqual(bounds.end, datetime(2026, 10, 11, 17, 0, tzinfo=WARSAW))

    def test_a_derived_clock_counts_and_a_point_without_one_does_not(self) -> None:
        points = (
            PlanPoint(kind="SOUNDCHECK", label="", day=-1, starts_at=time(20, 0), minutes=60),
            PlanPoint(kind="BREAK", label="", day=-1, minutes=30),
            PlanPoint(kind="", label="Bez godziny", day=1),
        )
        bounds = self._bounds(None, *points)
        assert bounds is not None
        self.assertEqual(bounds.start, datetime(2026, 10, 10, 20, 0, tzinfo=WARSAW))
        self.assertIsNone(bounds.end)

    def test_the_call_wins_a_tie_with_a_point_at_its_minute(self) -> None:
        bounds = self._bounds(None, PlanPoint(kind="", label="Zbiórka", starts_at=time(12, 30)))
        assert bounds is not None
        self.assertTrue(bounds.first.is_anchor)
        self.assertFalse(bounds.opens_before_call)

    def test_a_call_that_cannot_be_stated_does_not_bound_the_plan(self) -> None:
        for call in (
            datetime(2026, 9, 20, 12, 30, tzinfo=WARSAW),
            datetime(2026, 10, 11, 14, 0, tzinfo=WARSAW),
        ):
            with self.subTest(call=call):
                bounds = self._bounds(None, call=call)
                assert bounds is not None
                self.assertEqual(bounds.start, datetime(2026, 10, 11, 13, 30, tzinfo=WARSAW))
                self.assertIsNone(bounds.end)

    def test_no_downbeat_no_bounds(self) -> None:
        window = resolve_call_window(None, None, "Europe/Warsaw")
        self.assertIsNone(plan_bounds([], window, None))

    def test_bounds_follow_the_clock_across_a_dst_change(self) -> None:
        """Summer time ends at 03:00 on 25.10.2026: the departure the day before
        is on CEST, the concert on CET, each at its own wall clock."""
        window = resolve_call_window(
            None, datetime(2026, 10, 25, 18, 0, tzinfo=WARSAW), "Europe/Warsaw"
        )
        departure = PlanPoint(kind="TRAVEL", label="", day=-1, starts_at=time(14, 0))
        bounds = plan_bounds(place_points([departure]), window, None)
        assert bounds is not None
        self.assertEqual(bounds.start.utcoffset(), timedelta(hours=2))
        self.assertEqual(bounds.start.astimezone(UTC), datetime(2026, 10, 24, 12, 0, tzinfo=UTC))


class SeatReaderTests(TestCase):
    def setUp(self) -> None:
        from archive.models import Composer, Piece

        self.project = Project.objects.create(
            title="Lux", date_time=datetime(2026, 10, 11, 19, 0, tzinfo=WARSAW),
            timezone="Europe/Warsaw", status=Project.Status.ACTIVE,
        )
        composer = Composer.objects.create(first_name="Ola", last_name="Gjeilo")
        self.sung = Piece.objects.create(title="Ubi caritas", composer=composer)
        self.dropped = Piece.objects.create(title="Northern Lights", composer=composer)
        ProgramItem.objects.create(project=self.project, piece=self.sung, order=1)

    def _seat(self, voice: str, **fields: Any) -> Participation:
        artist = Artist.objects.create(
            first_name="X", last_name=voice, email=f"{voice}-{uuid.uuid4().hex[:6]}@t.pl",
            voice_type=voice,
        )
        return Participation.objects.create(
            artist=artist, project=self.project, status=Participation.Status.CONFIRMED,
            **fields,
        )

    def test_a_seat_reads_the_plan_by_its_journey_sections_solos_and_instrument(self) -> None:
        soprano = self._seat(VoiceType.SOPRANO, joins_on_site=True)
        soloist = self._seat(VoiceType.ALTO)
        left_behind = self._seat(VoiceType.TENOR)
        organist = Artist.objects.create(
            first_name="Jan", last_name="Organy", email="organ@t.pl",
            voice_type=VoiceType.INSTRUMENTALIST, instrument="Organy",
        )
        player = Participation.objects.create(
            artist=organist, project=self.project, status=Participation.Status.CONFIRMED,
        )
        ProjectSoloAssignment.objects.create(
            project=self.project, piece=self.sung, position=1, label="Solo",
            participation=soloist,
        )
        # A solo on a piece that has left the programme makes nobody a soloist.
        ProjectSoloAssignment.objects.create(
            project=self.project, piece=self.dropped, position=1, label="Solo",
            participation=left_behind,
        )

        readers = seat_plan_readers(
            Participation.objects.filter(project=self.project).select_related("artist")
        )

        self.assertEqual(readers[soprano.id], PlanReader(travels=False, section_letters="S"))
        self.assertTrue(readers[soloist.id].soloist)
        self.assertFalse(readers[left_behind.id].soloist)
        self.assertEqual(readers[player.id], PlanReader(section_letters="", plays=True))

    def test_the_plan_is_stored_in_the_order_every_surface_reads(self) -> None:
        replace_day_plan(self.project, [
            DayPlanPointDTO(kind="SOUNDCHECK", starts_at=time(16, 30), minutes=60),
            DayPlanPointDTO(kind="BREAK", minutes=30),
            DayPlanPointDTO(kind="WARMUP", starts_at=time(15, 0), called="SECTIONS", called_sections="SA"),
            DayPlanPointDTO(kind="TRAVEL", starts_at=time(9, 0), day=-1),
        ])

        rows = list(self.project.day_plan_points.all())
        self.assertEqual(
            [(row.position, row.kind) for row in rows],
            [(0, "TRAVEL"), (1, "WARMUP"), (2, "SOUNDCHECK"), (3, "BREAK")],
        )
        self.assertEqual(rows[0].called, "TRAVELLERS")
        self.assertEqual(
            [placed.hours for placed in self.project.day_plan()],
            ["09:00", "15:00", f"16:30{HOURS_DASH}17:30", f"17:30{HOURS_DASH}18:00"],
        )


class CrewPointsServedTests(TestCase):
    """The crew's points reach production and the project's conductor only.
    Anyone else, a member previewed by a manager included, is served the plan
    without them, so a note left for the crew never travels to the cast."""

    def setUp(self) -> None:
        self.project = Project.objects.create(
            title="Lux", date_time=datetime(2026, 10, 11, 19, 0, tzinfo=WARSAW),
            timezone="Europe/Warsaw", status=Project.Status.ACTIVE,
        )
        replace_day_plan(self.project, [
            DayPlanPointDTO(kind="LOAD_IN", starts_at=time(12, 0), note="Klucz u kościelnego"),
            DayPlanPointDTO(kind="WARMUP", starts_at=time(18, 0)),
        ])
        self.manager = self._user("crew-mgr", AppRole.MANAGER)
        self.singer = self._user("crew-singer", AppRole.ARTIST)
        self.conductor = self._user("crew-conductor", AppRole.ARTIST)
        self.project.conductor = Artist.objects.create(
            first_name="Florent", last_name="C", email="crew-conductor@t.pl",
            voice_type=VoiceType.CONDUCTOR, user=self.conductor,
        )
        self.project.save()

    @staticmethod
    def _user(username: str, role: str) -> User:
        user = User.objects.create_user(
            username=username, email=f"{username}@t.pl", password="pw123456"
        )
        UserProfile.objects.create(user=user, role=role)
        return user

    def _kinds(self, reader: User | None = None, **context: object) -> list[str]:
        if reader is not None:
            request = RequestFactory().get("/")
            request.user = reader
            context["request"] = request
        data = ProjectSerializer(self.project, context=context).data
        return [point["kind"] for point in data["day_plan"]]

    def test_production_and_the_conductor_read_every_point(self) -> None:
        self.assertEqual(self._kinds(self.manager), ["LOAD_IN", "WARMUP"])
        self.assertEqual(self._kinds(self.conductor), ["LOAD_IN", "WARMUP"])

    def test_the_cast_is_never_served_a_crew_point(self) -> None:
        self.assertEqual(self._kinds(self.singer), ["WARMUP"])
        self.assertEqual(self._kinds(), ["WARMUP"])

    def test_a_preview_reads_as_the_member_previewed(self) -> None:
        self.assertEqual(self._kinds(self.manager, day_plan_reader=self.singer), ["WARMUP"])


class DayPlanWordsTests(APITestCase):
    URL = "/api/projects/day-plan-words/"

    def setUp(self) -> None:
        User = get_user_model()
        self.manager = User.objects.create_user(
            username="dpw-mgr", email="dpw-mgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        self.singer = User.objects.create_user(
            username="dpw-singer", email="dpw-singer@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.singer, role=AppRole.ARTIST)

    def _project(self, *points: DayPlanPointDTO) -> None:
        project = Project.objects.create(
            title="P", date_time=datetime(2026, 10, 11, 19, 0, tzinfo=WARSAW),
            timezone="Europe/Warsaw",
        )
        replace_day_plan(project, list(points))

    def test_the_conductors_words_come_back_most_used_first(self) -> None:
        self._project(
            DayPlanPointDTO(kind="MEAL", label="Catering"),
            DayPlanPointDTO(label="Zejście ze sceny"),
            DayPlanPointDTO(kind="WARMUP"),
        )
        self._project(DayPlanPointDTO(kind="MEAL", label="Catering"))
        self.client.force_authenticate(user=self.manager)

        response = self.client.get(self.URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data,
            [
                {"kind": "MEAL", "label": "Catering"},
                {"kind": "", "label": "Zejście ze sceny"},
            ],
        )

    def test_the_words_are_the_managers(self) -> None:
        self.client.force_authenticate(user=self.singer)
        self.assertEqual(self.client.get(self.URL).status_code, 403)


class RunSheetCarryTests(SimpleTestCase):
    """DP7: the migration carries every run sheet and both windows, and cuts
    nothing. Its helpers are tested directly; they read the JSON with a frozen
    copy of the reader that left the code."""

    carry = importlib.import_module("roster.migrations.0077_carry_run_sheet_into_day_plan")

    def test_a_window_becomes_its_kind_with_minutes_from_its_end(self) -> None:
        point = self.carry._window_point("SOUNDCHECK", time(19, 15), time(22, 0), -1)
        self.assertEqual(
            (point["kind"], point["label"], point["minutes"], point["day"]),
            ("SOUNDCHECK", "", 165, -1),
        )
        self.assertIsNone(self.carry._window_point("WARMUP", time(18, 0), time(17, 0), 0)["minutes"])
        self.assertIsNone(self.carry._window_point("WARMUP", time(18, 0), None, 0)["minutes"])

    def test_a_row_becomes_a_point_and_a_kinds_polish_name_its_kind(self) -> None:
        venue, elsewhere = uuid.uuid4(), uuid.uuid4()
        known = {venue, elsewhere}
        departure = self.carry._row_point(
            {"time": "14:00", "title": "Wyjazd", "description": "Bagaż do luku",
             "location_id": str(elsewhere), "day": -1, "travellers_only": True},
            venue, known,
        )
        self.assertEqual(
            {key: departure[key] for key in ("kind", "label", "note", "day", "called")},
            {"kind": "", "label": "Wyjazd", "note": "Bagaż do luku", "day": -1,
             "called": "TRAVELLERS"},
        )
        self.assertEqual(departure["starts_at"], time(14, 0))
        self.assertEqual(departure["location_id"], elsewhere)

        warmup = self.carry._row_point({"time": "9:05", "title": " rozśpiewanie "}, venue, known)
        self.assertEqual((warmup["kind"], warmup["label"]), ("WARMUP", ""))
        self.assertEqual(warmup["starts_at"], time(9, 5))
        # `Obiad` is not `Posiłek`: a word stays a word.
        self.assertEqual(self.carry._row_point({"title": "Obiad"}, venue, known)["label"], "Obiad")
        # The event's own venue, and one that no longer exists, are no place.
        for location in (str(venue), str(uuid.uuid4()), "not-a-uuid"):
            with self.subTest(location=location):
                self.assertIsNone(
                    self.carry._row_point(
                        {"title": "Postój", "location_id": location}, venue, known
                    )["location_id"]
                )

    def test_nothing_is_cut(self) -> None:
        vague = self.carry._row_point(
            {"time": "ok. 18", "title": "Kolacja", "description": "W hotelu"}, None, set()
        )
        self.assertIsNone(vague["starts_at"])
        self.assertEqual(vague["note"], "ok. 18 · W hotelu")

        long_title = "Przejazd " * 20
        carried = self.carry._row_point({"title": long_title.strip()}, None, set())
        self.assertLessEqual(len(carried["label"]), 120)
        self.assertTrue(carried["label"].startswith("Przejazd Przejazd"))
        self.assertEqual(carried["note"], long_title.strip())

        legacy = self.carry._row_point({"label": "Otwarcie kościoła", "notes": "Boczne"}, None, set())
        self.assertEqual((legacy["label"], legacy["note"]), ("Otwarcie kościoła", "Boczne"))
        self.assertEqual(self.carry._row_point({}, None, set())["label"], "Punkt dnia")
        # A blank title would leave a point with neither kind nor word, which
        # the table refuses; a null clock is no clock, not the text "None".
        blank = self.carry._row_point({"time": None, "title": "  ", "label": "Kawa"}, None, set())
        self.assertEqual((blank["label"], blank["note"], blank["starts_at"]), ("Kawa", "", None))
        nameless = self.carry._row_point({"title": " ", "description": " "}, None, set())
        self.assertEqual((nameless["label"], nameless["note"]), ("Punkt dnia", ""))
        self.assertEqual(self.carry._row_point({"title": "X", "day": True}, None, set())["day"], 0)
