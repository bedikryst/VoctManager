"""
The order a programme runs in — `/api/program-items/reorder/` and the filing
every other write of a programme ends in (`ProgrammeService`).

The book, the stand, the call sheet and the contract annexes read `order` and
nothing else, so these cases pin what makes it trustworthy: a programme is
written whole in one request, a piece's moment in the rite and its place in
the order cannot disagree, the encores stand after everything, and the
positions run 1..n with no gap a deletion left behind.
"""

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from archive.models import Composer, Piece
from core.constants import AppRole
from core.models import UserProfile

from .models import ProgramItem, Project

REORDER_URL = "/api/program-items/reorder/"
ITEMS_URL = "/api/program-items/"


class ProgrammeOrderTests(APITestCase):
    def setUp(self) -> None:
        User = get_user_model()
        self.manager = User.objects.create_user(
            username="prog-mgr", email="prog-mgr@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=self.manager, role=AppRole.MANAGER)
        self.composer = Composer.objects.create(first_name="Wolfgang", last_name="Mozart")
        self.client.force_authenticate(user=self.manager)

    def _programme(self, event_kind: str, *rows: tuple[str, str, bool]) -> tuple[Project, dict[str, ProgramItem]]:
        project = Project.objects.create(title=f"Program {event_kind}", event_kind=event_kind)
        items = {}
        for order, (title, slot, is_encore) in enumerate(rows, start=1):
            piece = Piece.objects.create(title=title, composer=self.composer)
            items[title] = ProgramItem.objects.create(
                project=project, piece=piece, order=order,
                liturgical_slot=slot, is_encore=is_encore,
            )
        return project, items

    def _stored(self, project: Project) -> list[tuple[int, str]]:
        return [
            (item.order, item.piece.title)
            for item in ProgramItem.objects.filter(project=project).select_related("piece").order_by("order")
        ]

    def test_a_concert_is_written_whole_with_its_encores_last(self) -> None:
        project, items = self._programme(
            Project.EventKind.CONCERT,
            ("Ave verum", "", False), ("Lacrimosa", "", False), ("Laudate", "", True),
        )
        response = self.client.post(REORDER_URL, {
            "project": str(project.id),
            "order": [
                {"id": str(items["Laudate"].id), "order": 1},
                {"id": str(items["Lacrimosa"].id), "order": 2},
                {"id": str(items["Ave verum"].id), "order": 3},
            ],
        }, format="json")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self._stored(project), [(1, "Lacrimosa"), (2, "Ave verum"), (3, "Laudate")],
        )
        self.assertEqual([row["order"] for row in response.data], [1, 2, 3])

    def test_a_new_moment_and_its_place_are_one_edit(self) -> None:
        project, items = self._programme(
            Project.EventKind.MASS,
            ("Introit", "entrance", False), ("Ave verum", "communion", False),
            ("Panis", "communion", False), ("Exsultate", "recessional", False),
        )
        response = self.client.post(REORDER_URL, {
            "project": str(project.id),
            "order": [
                {"id": str(items["Introit"].id), "order": 1},
                {"id": str(items["Panis"].id), "order": 2, "liturgical_slot": "offertory"},
                {"id": str(items["Ave verum"].id), "order": 3},
                {"id": str(items["Exsultate"].id), "order": 4},
            ],
        }, format="json")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            self._stored(project),
            [(1, "Introit"), (2, "Panis"), (3, "Ave verum"), (4, "Exsultate")],
        )
        items["Panis"].refresh_from_db()
        self.assertEqual(items["Panis"].liturgical_slot, "offertory")

    def test_an_order_against_the_rite_is_filed_by_the_moments(self) -> None:
        project, items = self._programme(
            Project.EventKind.MASS,
            ("Introit", "entrance", False), ("Sanctus", "sanctus", False), ("Gloria", "gloria", False),
        )
        self.client.post(REORDER_URL, {
            "project": str(project.id),
            "order": [
                {"id": str(items["Sanctus"].id), "order": 1},
                {"id": str(items["Introit"].id), "order": 2},
                {"id": str(items["Gloria"].id), "order": 3},
            ],
        }, format="json")

        self.assertEqual(
            self._stored(project), [(1, "Introit"), (2, "Gloria"), (3, "Sanctus")],
        )

    def test_an_encore_leaves_its_moment(self) -> None:
        project, items = self._programme(
            Project.EventKind.MASS,
            ("Introit", "entrance", False), ("Exsultate", "recessional", False),
        )
        self.client.post(REORDER_URL, {
            "project": str(project.id),
            "order": [
                {"id": str(items["Introit"].id), "order": 1, "is_encore": True},
                {"id": str(items["Exsultate"].id), "order": 2},
            ],
        }, format="json")

        items["Introit"].refresh_from_db()
        self.assertTrue(items["Introit"].is_encore)
        self.assertEqual(items["Introit"].liturgical_slot, "")
        self.assertEqual(self._stored(project), [(1, "Exsultate"), (2, "Introit")])

    def test_an_order_of_part_of_the_programme_is_refused(self) -> None:
        project, items = self._programme(
            Project.EventKind.CONCERT, ("Ave verum", "", False), ("Lacrimosa", "", False),
        )
        response = self.client.post(REORDER_URL, {
            "project": str(project.id),
            "order": [{"id": str(items["Lacrimosa"].id), "order": 1}],
        }, format="json")

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self._stored(project), [(1, "Ave verum"), (2, "Lacrimosa")])

    def test_a_piece_added_at_a_moment_stands_at_its_end_and_a_removal_leaves_no_gap(self) -> None:
        project, items = self._programme(
            Project.EventKind.MASS,
            ("Introit", "entrance", False), ("Ave verum", "communion", False),
            ("Exsultate", "recessional", False),
        )
        piece = Piece.objects.create(title="Panis", composer=self.composer)
        response = self.client.post(ITEMS_URL, {
            "project": str(project.id), "piece": str(piece.id), "order": 4,
            "is_encore": False, "liturgical_slot": "communion",
        }, format="json")

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["order"], 3)
        self.assertEqual(
            self._stored(project),
            [(1, "Introit"), (2, "Ave verum"), (3, "Panis"), (4, "Exsultate")],
        )

        self.client.delete(f"{ITEMS_URL}{items['Ave verum'].id}/")
        self.assertEqual(self._stored(project), [(1, "Introit"), (2, "Panis"), (3, "Exsultate")])

    def test_only_a_manager_orders_a_programme(self) -> None:
        project, items = self._programme(Project.EventKind.CONCERT, ("Ave verum", "", False))
        singer = get_user_model().objects.create_user(
            username="prog-singer", email="prog-singer@test.pl", password="pw123456"
        )
        UserProfile.objects.create(user=singer, role=AppRole.ARTIST)
        self.client.force_authenticate(user=singer)

        response = self.client.post(REORDER_URL, {
            "project": str(project.id),
            "order": [{"id": str(items["Ave verum"].id), "order": 1}],
        }, format="json")

        self.assertEqual(response.status_code, 403)
